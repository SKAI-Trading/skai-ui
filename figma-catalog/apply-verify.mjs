#!/usr/bin/env node
/**
 * apply-verify.mjs — fold figma-catalog/vverify.<section>.tsv (per-frame VISUAL
 * verification outcomes from the figma-match-100 screenshot loop) back into
 * registry.json at the FRAME level. Mirrors apply-status.mjs.
 *
 * This is distinct from the VERIFY_BRIEF.md scaffold, which records CODE-status
 * verification (done/partial by reading source). This records VISUAL fidelity
 * (a screenshot was compared to Figma).
 *
 * vverify line:  node-id <TAB> verdict <TAB> shotPath <TAB> note
 *   verdict ∈ match | partial | deferred | not-wired
 *
 * A batch may write its own table, vverify.<section>.<HQ-n>.tsv, instead of
 * appending to the section's shared one; it is read after the shared table
 * (vverify-tables.mjs, SCHEMA.md "vverify tables").
 *
 * `not-wired` (added 2026-07-25 for the all-sections wired-verification sweep):
 * a frame the visual/code pass confirmed has ZERO implementation in the app.
 * It folds a `[vverify: not-wired ...]` marker like the others, sets verifiedAt
 * (the frame HAS been assessed), and forces status→not-started (an over-optimistic
 * `done`/`partial` code-mapping is corrected down to the truth: nothing renders it).
 *
 * Write strategy (IMPORTANT): build-registry.mjs reconstructs each frame and
 * preserves ONLY {implFiles, status, route, notes, verifiedAt}. So verdict +
 * shot are folded into `notes` behind an idempotent `[vverify: ...]` marker
 * (re-running replaces the marker, never doubles it), and `verifiedAt` is set.
 * Both survive a build-registry rebuild. A non-`match` verdict on a `done`
 * frame downgrades status→partial (corrects an over-optimistic code-mapping).
 *
 * Ordering caveat: apply-status.mjs OVERWRITES `notes` from the status TSV
 * reason. Run apply-verify.mjs AFTER apply-status.mjs in the pipeline (or
 * re-run it after a full rebuild) so the marker is not clobbered.
 *
 * Usage: node figma-catalog/apply-verify.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import assert from "node:assert/strict";
import { bindTable, orderTables } from "./vverify-tables.mjs";
import { uncitedThatDecide } from "./uncited-that-decide.mjs";

const MARKER = /\s*\[vverify:[\s\S]*$/;

function shouldStampVerification(frame, marker) {
  const previousMarker = (frame.notes || "").match(MARKER)?.[0].trim();
  return !frame.verifiedAt || previousMarker !== marker;
}

/*
  The tables one registry section's verdicts are read from, in the order they
  apply (a later line wins): its shared table vverify.<section>.tsv when there
  is one, then each batch's own table vverify.<section>.<HQ-n>.tsv (added
  2026-12-12), lowest HQ number first, the order coverage.mjs applies them in.
  `names` is the folder listing and `sections` the registry's sections. A
  retired section is in neither the registry nor this list, so its batch tables,
  like its shared table, reach coverage.json and not registry.json.
*/
function sectionTables(sec, hasShared, names, sections) {
  const batches = [];
  for (const f of names) {
    const b = bindTable(f, (s) => sections.has(s));
    if (b && b.tag && b.section === sec) batches.push({ file: f, tag: b.tag });
  }
  return [...(hasShared ? [`vverify.${sec}.tsv`] : []), ...orderTables(batches).map((t) => t.file)];
}

if (process.argv.includes("--self-test")) {
  const marker = "[vverify: match | shot.png | measured]";
  const frame = { notes: `Updated build-status prose ${marker}`, verifiedAt: "2026-09-09" };
  assert.equal(shouldStampVerification(frame, marker), false);
  assert.equal(shouldStampVerification({ ...frame, notes: marker }, marker), false);
  assert.equal(shouldStampVerification({ ...frame, verifiedAt: undefined }, marker), true);
  assert.equal(shouldStampVerification(frame, "[vverify: partial | shot.png | measured]"), true);
  assert.equal(shouldStampVerification({ ...frame, notes: "No verdict yet" }, marker), true);
  const U = (key, uncited) => ({ key, uncited });
  assert.deepEqual(uncitedThatDecide([U("1-2", false), U("1-2", true)]), ["1-2"]);
  assert.deepEqual(uncitedThatDecide([U("1-2", true), U("1-2", false)]), []);
  assert.deepEqual(uncitedThatDecide([U("1-2", true), U("3-4", false)]), ["1-2"]);
  assert.deepEqual(uncitedThatDecide([U("1-2", true), U("1-2", true)]), ["1-2"], "a word-for-word repeat is reported once");
  console.log("apply-verify self-test: 5 verification timestamp cases passed");

  const secs = new Set(["wallet", "wallet-2", "trade"]);
  const names = [
    "vverify.wallet-2.HQ-20.tsv",
    "vverify.wallet-2.tsv",
    "vverify.wallet-2.HQ-3.tsv",
    "vverify.wallet.HQ-4.tsv",
    "vverify.trench.HQ-6.tsv",
    "vverify.wallet-2.HQ-07.tsv",
    "status.wallet-2.tsv",
  ];
  // The shared table first, then the section's batch tables by HQ number, never another section's.
  assert.deepEqual(sectionTables("wallet-2", true, names, secs), ["vverify.wallet-2.tsv", "vverify.wallet-2.HQ-3.tsv", "vverify.wallet-2.HQ-20.tsv"]);
  // A section with only a batch table still reads it.
  assert.deepEqual(sectionTables("wallet", false, names, secs), ["vverify.wallet.HQ-4.tsv"]);
  // A section with no batch table reads its shared table alone, as before.
  assert.deepEqual(sectionTables("trade", true, names, secs), ["vverify.trade.tsv"]);
  // A retired section's batch table is not read here, as its shared table is not.
  assert.deepEqual(sectionTables("trench", false, names, secs), []);
  console.log("apply-verify self-test: 4 batch-table cases passed");
  process.exit(0);
}

const DIR = path.dirname(fileURLToPath(import.meta.url));
const regPath = path.join(DIR, "registry.json");
const reg = JSON.parse(fs.readFileSync(regPath, "utf8"));
// Every section present in registry.json must be listed here, or a
// vverify.<section>.tsv for it is read, counted in the "lines loaded" tally, and
// then SILENTLY DISCARDED — no verifiedAt, no [vverify:] marker, no status
// downgrade. That failure is invisible unless you diff the registry afterwards.
// Derived from the registry itself so a new section can never be dropped again;
// the literal list is kept only as the fallback for a malformed registry.
const SECTION_FALLBACK = ["home", "wallet", "trade", "predict", "play", "dice", "pwa", "crash", "mines"];
const SECTIONS = (() => {
  const found = new Set();
  for (const f of Object.values(reg.frames ?? reg)) {
    if (f && typeof f.section === "string" && f.section) found.add(f.section);
  }
  return found.size ? [...found].sort() : SECTION_FALLBACK;
})();
// `ruled-out` (added 2026-09-22): the product decided the frame must never be
// implemented. It is the only verdict that touches neither the numerator nor
// the status — coverage.mjs removes the frame from the in-scope DENOMINATOR
// instead. Here it folds its marker and stamps verifiedAt, because the frame
// HAS been assessed, and deliberately leaves `status` alone: a ruled-out frame
// is neither done nor partial, and pulling it to `partial` is exactly what kept
// the five share-net-worth boards open across five waves. Applied only when the
// reason cites a ruling AND its date; otherwise refused, so the word alone can
// never take a frame out of the measurement.
const VALID = new Set(["match", "partial", "deferred", "not-wired", "ruled-out"]);
const RULING_WORD = /rul(?:ed|ing)/i;
const RULING_DATE = /\b\d{4}-\d{2}-\d{2}\b/;
const ruledOutUncited = [];
// Idempotent strip: the marker is ALWAYS appended last, so anchor from the
// first `[vverify:` to end-of-string. Using [^\]]* (stop at first `]`) breaks
// when a folded note itself contains `]` — it leaves a tail that accumulates on
// every re-run. [\s\S]*$ removes the whole marker regardless of inner brackets.
const now = new Date().toISOString();

// section/node -> {verdict, shot, note}
const byKey = {};
let loaded = 0;
// A verdict word outside VALID used to be dropped by a bare `continue`: no
// marker, no count, no line in any report. On 2026-09-20 that was 72 verdicts
// across the tree — somebody had opened the board, measured it and written the
// verdict down, and the frame still read as unverified. The skip stays, because
// guessing what an unrecognised word meant would be worse, but it is now LOUD.
const unknown = [];
// A batch's own table, vverify.<section>.<HQ-n>.tsv (added 2026-12-12), binds to
// its registry section as the shared table does, and is read after it (see
// sectionTables), so its line replaces the shared table's line on the same frame
// exactly as appending it there would have.
const SECTION_SET = new Set(SECTIONS);
const NAMES = fs.readdirSync(DIR);
for (const sec of SECTIONS) {
  const hasShared = fs.existsSync(path.join(DIR, `vverify.${sec}.tsv`));
  for (const file of sectionTables(sec, hasShared, NAMES, SECTION_SET)) {
    // A refused ruled-out line is reported only when no later line on the same
    // frame replaces it (uncited-that-decide.mjs, shared with coverage.mjs): an
    // older line a later one supersedes decides nothing. Position, not line text.
    const order = [];
    for (const line of fs.readFileSync(path.join(DIR, file), "utf8").split("\n")) {
      if (!line.trim() || line.startsWith("#")) continue;
      const [node, verdict, shot, ...rest] = line.split("\t");
      const v = (verdict || "").trim();
      // The header row names its own columns; it is not a dropped measurement.
      if (v === "verdict" && node.trim() === "node") continue;
      if (!VALID.has(v)) {
        unknown.push(`${file} ${node.trim()} -> "${v}"`);
        continue;
      }
      const note = rest.join("\t").trim();
      if (v === "ruled-out" && !(RULING_WORD.test(note) && RULING_DATE.test(note))) {
        order.push({ key: node.trim(), uncited: true });
        continue;
      }
      order.push({ key: node.trim(), uncited: false });
      byKey[`${sec}/${node.trim()}`] = {
        verdict: v,
        shot: (shot || "").trim(),
        note,
      };
      loaded++;
    }
    for (const node of uncitedThatDecide(order)) ruledOutUncited.push(`${file} ${node}`);
  }
}

let applied = 0;
// `component` frames are real designs that do not follow the "Skai > ..." screen
// title convention (see component-aliases.tsv) and CAN be visually verified, so
// they must be stamped too. Filtering on `kind !== "screen"` silently discarded
// their verdicts — a vverify row was read, counted in the "lines loaded" tally,
// and then dropped, which is precisely the invisible failure this file's header
// warns about for SECTIONS. Same shape, different axis. `scaffold` stays excluded:
// Directory / Notes / Breakpoint frames are canvas furniture with nothing to verify.
const VERIFIABLE_KINDS = new Set(["screen", "component"]);
for (const f of Object.values(reg.frames)) {
  if (!VERIFIABLE_KINDS.has(f.kind)) continue;
  const rec = byKey[`${f.section}/${f.node}`];
  if (!rec) {
    // A marker with no vverify row behind it is a leftover from a row that was
    // removed; the verdict it states no longer has evidence.
    if (MARKER.test(f.notes || "")) f.notes = f.notes.replace(MARKER, "").trim();
    continue;
  }
  const had = { notes: f.notes, verifiedAt: f.verifiedAt };
  // Fold verdict + shot (+ optional note) into notes behind an idempotent marker.
  // `-` is the "no shot" placeholder (mirrors apply-status.mjs route handling).
  // Strip `]` from free-text fields so the marker stays a single bracket token
  // and the end-anchored MARKER strip above round-trips cleanly.
  const base = (f.notes || "").replace(MARKER, "").trim();
  const shot = rec.shot && rec.shot !== "-" ? rec.shot.replace(/\]/g, ")") : "";
  const note = rec.note ? rec.note.replace(/\]/g, ")") : "";
  const marker = `[vverify: ${rec.verdict}${shot ? ` | ${shot}` : ""}${note ? ` | ${note}` : ""}]`;
  f.notes = base ? `${base} ${marker}` : marker;
  // A visual pass that finds scope-down corrects an over-optimistic code status.
  // `not-wired` is the strongest correction: nothing implements the frame, so
  // any prior done/partial is wrong — force it to not-started. A plain
  // non-match (partial/deferred) only downgrades an over-optimistic `done`.
  if (rec.verdict === "not-wired") f.status = "not-started";
  // `ruled-out` leaves status untouched on purpose: the frame is out of the
  // measurement entirely, so neither a promotion nor a downgrade says anything
  // true about it. Falling through to the downgrade below is what pinned the
  // share-net-worth boards at `partial` for five waves.
  else if (rec.verdict === "ruled-out") {
    /* no status change */
  } else if (rec.verdict !== "match" && f.status === "done") f.status = "partial";
  // verifiedAt is the date the verdict LANDED, not the date this script last
  // ran. Re-stamping every frame on every run rewrote 875 dates on 2026-09-09
  // with nothing verified, which hides the frames whose verdict really moved
  // and stops the pipeline from ever producing a clean second run. The marker
  // is the whole verdict, so it alone decides; `status` is compared against
  // what apply-status just wrote and would re-stamp every downgraded frame.
  if (shouldStampVerification(had, marker)) f.verifiedAt = now;
  applied++;
}

reg.generated = now;
fs.writeFileSync(regPath, JSON.stringify(reg, null, 2));

const byVerdict = {};
for (const f of Object.values(reg.frames)) {
  if (!VERIFIABLE_KINDS.has(f.kind) || !f.verifiedAt) continue;
  const m = (f.notes || "").match(/\[vverify:\s*(match|partial|deferred|not-wired)\b/);
  const v = m ? m[1] : "(verifiedAt set, no marker)";
  byVerdict[v] = (byVerdict[v] || 0) + 1;
}
console.log(`vverify lines loaded: ${loaded}; frames stamped: ${applied}`);
if (unknown.length) {
  console.warn(
    `[apply-verify] WARNING: ${unknown.length} verdict(s) outside {${[...VALID].join(", ")}} were NOT applied. ` +
      `A measurement that reaches no frame counts as unverified; either fix the word or decide the row.`,
  );
  for (const u of unknown.slice(0, 20)) console.warn(`  ${u}`);
  if (unknown.length > 20) console.warn(`  ... and ${unknown.length - 20} more`);
}
if (ruledOutUncited.length) {
  console.warn(
    `[apply-verify] WARNING: ${ruledOutUncited.length} \`ruled-out\` verdict(s) do not cite a ruling AND its date in the reason, ` +
      `and were NOT applied — the frame stays in the measurement. A verdict that shrinks the denominator has to show its warrant.`,
  );
  for (const u of ruledOutUncited) console.warn(`  ${u}`);
}
console.log("verified frames by verdict:", JSON.stringify(byVerdict));
