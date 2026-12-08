#!/usr/bin/env node
/**
 * Baseline-ratchet typecheck gate for skai-ui (HQ-1596).
 *
 * `npm run typecheck` (`tsc --noEmit`) stays as it is for interactive use. This
 * gate runs the same check, the program tsconfig.json describes, with the
 * diagnostics `tsc --noEmit` reports, and then does two things `tsc` does not:
 *
 *  - It compares the errors against a recorded baseline and fails only on an
 *    error that is not in it, or on a baselined error whose count went up. Keys
 *    are `file|code|message` with no line or column, so an edit that only moves
 *    lines does not produce a "new" error. Fixing errors always passes; run
 *    --update to lock in the lower count.
 *  - It prints the machine-readable result line every typecheck gate in the
 *    Skai-Trading tree prints (see result() below).
 *
 * skai-ui was clean when this gate was added (0 errors at 4f37d67), so the
 * recorded baseline is empty and every error it ever reports is new.
 *
 * tsconfig.json includes all of `src`, so test files are checked too. That
 * matters: `npm run build` (tsup) only follows the four entry points, and a test
 * file is not in that import graph.
 *
 * Siblings: Skai-Trading's scripts/typecheck/gate.mjs and
 * modules/skai-gaming/scripts/typecheck/gate.mjs. They are separate copies, not
 * links. The result line is a contract shared by all of them.
 *
 *   npm run typecheck:gate            # fail on new errors
 *   npm run typecheck:gate:update     # re-record the baseline after a burndown
 *   npm run typecheck:gate:summary    # print counts, never fail
 */
import ts from "typescript";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const TSCONFIG = join(root, "tsconfig.json");
const BASELINE = join(here, "baseline.json");

const args = new Set(process.argv.slice(2));
const UPDATE = args.has("--update");
const SUMMARY = args.has("--summary");

// Same exclusion as the other gates: TS2589 is the checker's depth budget
// running out, and it comes and goes between runs with no code change.
const IGNORE_CODES = new Set([2589]);

// Callers read this line rather than the human summary or the exit code: it is
// ASCII, so a console codepage cannot mangle it, and it is printed on every path
// that ends the run. infra/cicd (via infra/cicd/bin/gate.mjs),
// scripts/aws/lib/TypecheckGate.ps1 and SKAI HQ (engine/gates/judge.ts) all read
// it, and a run that prints no result line is judged a FAILURE. A change to the
// line, its fields, or its statuses has to be made in every copy at once.
function result(status, fields) {
  const parts = Object.entries(fields).map(([k, v]) => `${k}=${v}`);
  console.log(`typecheck-gate: result=${status} ${parts.join(" ")}`);
}

function fail(message) {
  console.error(`[typecheck:gate] ${message}`);
  result("fail", { new: "?", total: "?", baseline: "?" });
  process.exit(2);
}

const rel = (file) => relative(root, file).replace(/\\/g, "/");

// A message quoting a type from another file prints it as `import("<abs path>")`.
// Rewrite those paths relative to this package, so the baseline does not depend
// on where the repository is checked out or on the drive letter's case.
const literal = (s) => s.replace(/\\/g, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OWN_PATH = new RegExp(`${literal(root)}/`, "gi");

// Union members print in the order the checker created their types, which
// depends on what it happened to check first. Sort the top-level members of
// each quoted union so a key does not depend on check order.
const QUOTED = /'([^']*)'/g;
function unionMembers(type) {
  const members = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < type.length; i++) {
    const c = type[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "`") {
      quote = c;
    } else if ("([{<".includes(c)) {
      depth++;
    } else if (")]}".includes(c) || (c === ">" && type[i - 1] !== "=")) {
      depth--;
    } else if (depth === 0 && type.startsWith(" | ", i)) {
      members.push(type.slice(start, i));
      start = i + 3;
      i += 2;
    }
  }
  members.push(type.slice(start));
  return members;
}

// A long union prints abbreviated, `"a" | "b" | ... 653 more ... | "z"`, and the
// members shown depend on creation order. Drop the whole quoted type; the file,
// the code and the argument still identify the error.
const ELIDED = /'[^']*\.\.\. \d+ more \.\.\..*$/;

function stableMessage(diagnostic) {
  const firstLine = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n").split("\n")[0];
  return firstLine
    .replace(OWN_PATH, "")
    .replace(ELIDED, "'<elided union>'")
    .replace(QUOTED, (_, type) => `'${unionMembers(type).sort().join(" | ")}'`);
}

function check() {
  const parsed = ts.getParsedCommandLineOfConfigFile(TSCONFIG, undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) =>
      fail(`cannot read ${rel(TSCONFIG)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`),
  });
  if (parsed.fileNames.length === 0) fail(`${rel(TSCONFIG)} matched no files, so there is nothing to check`);

  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    projectReferences: parsed.projectReferences,
    configFileParsingDiagnostics: parsed.errors,
  });

  // The diagnostics `tsc --noEmit` reports for this program.
  const diagnostics = ts.getPreEmitDiagnostics(program);

  const counts = new Map();
  const where = new Map();
  for (const d of diagnostics) {
    if (d.category !== ts.DiagnosticCategory.Error || IGNORE_CODES.has(d.code)) continue;
    const file = d.file ? rel(d.file.fileName) : "(global)";
    const key = `${file}|TS${d.code}|${stableMessage(d)}`;
    counts.set(key, (counts.get(key) || 0) + 1);
    if (d.file && d.start !== undefined) {
      const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
      where.set(key, [...(where.get(key) || []), `${line + 1}:${character + 1}`]);
    }
  }
  return { counts, where, fileCount: parsed.fileNames.length };
}

function loadBaseline() {
  if (!existsSync(BASELINE)) fail(`no baseline at ${rel(BASELINE)}; run npm run typecheck:gate:update to record one`);
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(BASELINE, "utf8"))));
  } catch (e) {
    fail(`cannot read ${rel(BASELINE)}: ${e.message}`);
  }
}

function saveBaseline(counts) {
  const obj = {};
  for (const k of [...counts.keys()].sort()) obj[k] = counts.get(k);
  writeFileSync(BASELINE, JSON.stringify(obj, null, 2) + "\n");
}

const sum = (map) => [...map.values()].reduce((a, b) => a + b, 0);

const started = Date.now();
let checked;
try {
  checked = check();
} catch (e) {
  fail(`the compiler threw, so nothing was checked: ${e?.stack || e}`);
}
const { counts: current, where, fileCount } = checked;
const total = sum(current);
const took = `${fileCount} files in ${Math.round((Date.now() - started) / 1000)}s`;

if (UPDATE) {
  saveBaseline(current);
  console.log(`[typecheck:gate] baseline updated: ${total} known errors across ${current.size} keys (${took}).`);
  result("pass", { new: 0, total, baseline: total });
  process.exit(0);
}

const baseline = loadBaseline();
const baseTotal = sum(baseline);

if (SUMMARY) {
  console.log(`[typecheck:gate] current=${total}  baseline=${baseTotal}  net=${total - baseTotal}  (${took})`);
  result("summary", { new: "?", total, baseline: baseTotal });
  process.exit(0);
}

const regressions = [];
for (const [key, n] of current) {
  const allowed = baseline.get(key) || 0;
  if (n > allowed) regressions.push({ key, was: allowed, now: n });
}
const fixed = baseTotal - [...current].reduce((s, [k, n]) => s + Math.min(n, baseline.get(k) || 0), 0);

if (regressions.length) {
  console.error(`\n[typecheck:gate] ${regressions.length} new type error(s) beyond the baseline:\n`);
  for (const r of regressions.slice(0, 60)) {
    // Split on the first two bars only: a message quoting a union has more.
    const [file, code] = r.key.split("|", 2);
    const message = r.key.slice(file.length + code.length + 2);
    const at = where.get(r.key) ? `:${where.get(r.key).join(",")}` : "";
    console.error(`  ${file}${at}: ${code}: ${message}${r.was ? `  (${r.was} -> ${r.now})` : ""}`);
  }
  if (regressions.length > 60) console.error(`  ...and ${regressions.length - 60} more.`);
  console.error(`\nFix the new error(s). If the baseline itself should change, run: npm run typecheck:gate:update\n`);
  result("fail", { new: regressions.reduce((a, r) => a + (r.now - r.was), 0), total, baseline: baseTotal });
  process.exit(1);
}

console.log(
  `[typecheck:gate] no new type errors. ${total} known baseline error(s)` +
    `${fixed > 0 ? `; ${fixed} fewer than the baseline, run typecheck:gate:update to ratchet down` : ""} (${took}).`,
);
result("pass", { new: 0, total, baseline: baseTotal });
process.exit(0);
