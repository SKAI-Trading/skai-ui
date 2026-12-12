#!/usr/bin/env node
/**
 * coverage.mjs — the catalog's progress tracker.
 *
 * Answers, per Figma page and with NO hand-maintained input:
 *   - how many top-level nodes are LIVE
 *   - how many of those are FURNITURE (never a build target) vs GENUINE spec
 *   - how many genuine frames have a catalog row, matched BY NODE ID
 *   - the status breakdown of those rows
 *   - BOTH drift directions: live-only (nobody has a row) and catalog-only
 *     (a row pointing at a node that is not a live top-level child)
 * then rolls the in-scope pages up into one percentage.
 *
 *   node figma-catalog/coverage.mjs            # writes COVERAGE.md + coverage.json
 *   node figma-catalog/coverage.mjs --check    # verify inputs only, write nothing
 *   node figma-catalog/coverage.mjs --markdown # print COVERAGE.md to stdout, write nothing
 *
 * ---------------------------------------------------------------------------
 * WHY IT LOOKS LIKE THIS — five things that have already made this measurement
 * lie, each of which this script refuses structurally rather than by convention.
 *
 * 1. ROW COUNTS ARE NOT COVERAGE, IN EITHER DIRECTION. One rollup row can cover
 *    30 frames (`status.dice.tsv` has ONE row naming 22 node ids in its prose),
 *    and 14-25% of the nodes on a page are furniture that can never be built.
 *    Counting rows therefore both over- and under-states at once. So the
 *    denominator here is LIVE GENUINE FRAMES, and rows are matched onto them.
 *
 * 2. TITLES ARE NOT IDENTITIES. Slide's desktop assembly is titled "Towers";
 *    Chicken's frames are filed as "Hi-Lo Start" and "Blackjack"; 14 titles
 *    repeat verbatim on one page. `apply-status.mjs` folds rows onto frames by
 *    `section/family`, which is parsed from the title — fine for populating the
 *    registry, useless as evidence of coverage. **Every match here is by node
 *    id**, scanned out of the whole row (column 1 bracket form `[13008-110719]`,
 *    a leading `13006:247883.` in the reason, or `node 11400-91695` mid-prose).
 *
 * 3. AN UNLOADED FIGMA PAGE REPORTS `children.length === 0`. Not an error — a
 *    plausible zero. Predict once read 0 minutes after measuring 284. So the
 *    live harvest is a separate, explicit artifact (`live/`), and this script
 *    REFUSES TO RUN if any page's node list is missing or does not have exactly
 *    the row count `live/_pages.json` recorded. A short harvest shrinks the
 *    denominator and RAISES the percentage — it fails in the flattering
 *    direction, which is the direction nobody reviews.
 *
 * 4. EQUAL COUNTS HIDE AN EQUAL-SIZED SWAP. Dice measured 36 live and 36
 *    catalog with a 2-for-2 swap inside it. Both drift sets are therefore
 *    always printed, and "no drift" means BOTH are empty — never that the
 *    totals agree.
 *
 * 5. A TOKEN THAT LOOKS LIKE A NODE ID USUALLY ISN'T. `2026-08-20` and `03:21`
 *    match every plausible node-id regex. Rather than guess, a candidate token
 *    is only accepted if it appears in the catalog's own id universe (registry
 *    frames, `*.nodes.txt`, `*.titles.tsv`, the bug indexes) or in the live
 *    harvest. Everything else is counted and sampled as `unrecognised` so the
 *    filter is auditable instead of invisible.
 *
 * ---------------------------------------------------------------------------
 * INPUTS (all machine-generated; nothing here is typed by hand)
 *   live/_pages.json                   page manifest + authoritative live counts
 *   live/<fileKey>__<pageId>.tsv       nodeId, name, type, w, h, visible
 *   status.<section>.tsv               the catalog rows (54 files, 1,931 rows)
 *   registry.json, *.nodes.txt, *.titles.tsv, bug-node-index.tsv,
 *   bugref-aliases.tsv                 the known-id universe, for token filtering
 *
 * To refresh the live half, re-run the harvest recorded in `live/_pages.json`.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { batchOverrides, bindTable, orderTables } from "./vverify-tables.mjs";
import { uncitedThatDecide } from "./uncited-that-decide.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const LIVE = path.join(DIR, "live");
// `--histogram` prints the full in-scope rollup and the per-page table as JSON
// on stdout and writes NOTHING. WAVE5-BRIEF §9 forbids regenerating
// coverage.json mid-wave — it races twenty concurrent lanes — while the
// integrity lane still has to read the histogram to compute the wave
// percentage. Both drift lanes hit this contradiction in wave 5 and worked
// around it by reading the stale file. This flag removes the need to choose.
const HISTOGRAM = process.argv.includes("--histogram");
/*
  `--frames` — one TSV row per matched genuine frame: id, page, scope, resolved
  status. Read-only, like `--histogram`: it is in CHECK_ONLY below so it never
  writes COVERAGE.md or coverage.json.

  It exists so promotions and demotions can be reported SEPARATELY without any
  tool recomputing this file's resolution rule. See the note at the push site.
*/
const FRAMES = process.argv.includes("--frames");
/*
  `--markdown` — the exact COVERAGE.md text on stdout, and nothing written.
  `pipeline.mjs --self-test` runs it twice under two different clocks and
  requires the same bytes, which is what keeps a run date out of this file.
*/
const MARKDOWN = process.argv.includes("--markdown");
const CHECK_ONLY = process.argv.includes("--check") || HISTOGRAM || FRAMES || MARKDOWN;

const fail = (msg) => {
  console.error(`coverage.mjs REFUSING TO REPORT — ${msg}`);
  process.exit(1);
};

/** Node ids are written with ':' by the Figma API and '-' by every catalog file. */
const normId = (s) => String(s).trim().replace(":", "-");

/*
  ONE definition of "this line is a comment", used by every read site in this
  file.

  It was three sites and two answers. The status-row reader tolerated leading
  whitespace (`line.trimStart().startsWith("#")`), matching `apply-status.mjs`
  and `validate-wave7.mjs`; the two auxiliary readers — for `*.titles.tsv`,
  `bug-node-index.tsv` and `bugref-aliases.tsv` — tested `startsWith("#")` at
  column 0 only. So an indented `#` was a comment to three readers and a data
  row to two.

  ⚠️ SAY WHAT THIS IS AND IS NOT. Measured 2026-09-01: **zero** indented `#`
  lines exist across 171 status files, 39 `*.titles.tsv` and the two index
  files, and both strict sites feed their value through a `^\d+-\d+$` test that
  no line beginning with `#` can pass. So this divergence has never produced a
  wrong number and is not a defect being fixed — it is a latent one being
  removed. A future auxiliary reader without that second gate is what it costs.
*/
const isCommentLine = (l) => l.trimStart().startsWith("#");

/*
  ★ WHICH VERDICT A FRAME CARRIES WHEN TWO vverify TABLES NAME IT. Decided here,
  once, instead of by the order readdirSync happens to return the files in.

  `tables` is [{ file, retired, lines: [[fileKey|node, verdict], ...] }]. Live
  sections' tables apply first, in the order given, a later line replacing an
  earlier one exactly as before. A RETIRED section's table (pages.json
  `retiredSections`) applies second and only FILLS: it never replaces a verdict
  a live section's table holds. Its section was folded into another, so nothing
  is measured into it any more and it is the oldest evidence there is. That is
  the rule figma-apply-retargets.mjs already uses for hand-set fields: a value
  on the live row is newer and always wins.

  Until 2026-09-24 the order was readdir's. `vverify.trench.tsv` sorts after
  `vverify.trade-2.tsv`, so a July trench line revived in place would have
  overwritten twelve September `match` verdicts on the same Trade 2 frames.
*/
function mergeVerdicts(tables) {
  const out = new Map();
  for (const t of tables)
    if (!t.retired) for (const [key, verdict] of t.lines) out.set(key, { verdict, file: t.file, retired: false });
  for (const t of tables)
    if (t.retired)
      for (const [key, verdict] of t.lines)
        if (!out.has(key) || out.get(key).retired) out.set(key, { verdict, file: t.file, retired: true });
  return out;
}

/*
  ★ AUTHOR-REJECTED BOARDS (applied in section 2). SCHEMA.md files as furniture
  "one node its own author labelled 'Unrecommended edit'": the drawing says of
  itself that it is not the spec. "Truncated ALT - NOT recommended"
  (11345:146431, Governance) says the same in other words. A HOLD is not a
  rejection: "Play Carousel - not to be used immediately" (11151:81849) is
  finished work its author is holding back, and stays genuine. Measured
  2026-09-24 across every live page: these two patterns match exactly those two
  boards, and nothing else.
*/
const AUTHOR_REJECTED = [/^Unrecommended/i, /\bnot recommended\b/i];

/*
  ★ FURNITURE THE NAME AND TYPE RULE CANNOT SEE — furniture-overrides.tsv.

  live/*.tsv carries a node's type, size, visibility and name, never its
  children or text, so a 1080-wide cover poster with no UI text, a 113-part
  vector illustration or an empty 195x277 frame all read as genuine frames.
  Earlier lanes read those nodes and filed them `furniture` in the status rows;
  this table lets coverage agree with them, one node per row, with the evidence
  cited. It moves the DENOMINATOR, so it fails closed the way `ruled-out` does:
    - a row needs a fileKey, a node id, a date, and evidence that cites a
      checkable place — a `file:line` (the status row that recorded the node
      read) or a commit sha. Anything else is refused and the node stays in;
    - it applies only while that node's own newest-generation status row still
      says `furniture`. If a later lane re-files the node, the override stops
      applying and the run reports it, so this table can never outvote the
      record.
*/
const OVERRIDE_CITES = [/\b[\w./-]+\.(?:tsv|tsx|ts|jsx|js|mjs|md|json):\d+/, /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/];
function parseFurnitureOverrides(text) {
  const rows = [];
  const refused = [];
  String(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim() || isCommentLine(line)) return;
      const [fileKey = "", node = "", date = "", ...rest] = line.split("\t");
      const evidence = rest.join(" ").trim();
      const at = `furniture-overrides.tsv:${i + 1}`;
      const id = normId(node);
      let why = "";
      if (!/^[A-Za-z0-9]{22}$/.test(fileKey.trim())) why = "column 1 is not a Figma file key";
      else if (!/^\d+-\d+$/.test(id)) why = "column 2 is not a node id";
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) why = "column 3 is not a YYYY-MM-DD date";
      else if (!OVERRIDE_CITES.some((re) => re.test(evidence))) why = "the evidence cites no file:line and no commit";
      if (why) refused.push(`${at}: ${why}`);
      else rows.push({ at, fileKey: fileKey.trim(), node: id, date: date.trim(), evidence });
    });
  return { rows, refused };
}
/** An override applies only while the node's own record calls it furniture. */
const overrideApplies = (newestStatus) => newestStatus === "furniture";

/** The claim as the tally counts it: a visual verdict corrects it, as apply-verify.mjs does. */
function resolveStatus(claimed, verdict) {
  if (verdict === "not-wired") return "not-started";
  if (verdict && verdict !== "match" && claimed === "done") return "partial";
  return claimed;
}

/*
  ★ A `frame-defect` FRAME LEAVES THE DENOMINATOR (Casey 2026-10-05 #2), the
  same way a `ruled-out` one does, and is published as its own count.

  A frame-defect row says the FRAME is wrong and the code is right: matching it
  would ship the bug. Engineering is finished and design owns the redraw, so the
  frame is neither work completed nor work outstanding. Counted in, 203 such
  frames sat in the denominator as permanent misses (measured 2026-10-05).

  It fails closed, like `ruled-out`, because a word that shrinks the
  denominator raises the percentage:
    - every row of the frame's newest generation must say frame-defect. A split
      generation stays in, and is still reported as a conflict below;
    - one of those rows must state the defect in its reason. The key column
      already says which node; the reason says what the frame prints and what
      is right. A reason under FRAME_DEFECT_MIN_REASON characters ("frame is
      wrong") is reported and the frame stays in. Measured 2026-10-05, the
      shortest of the 203 is 71 characters ("same 60x / 22x paytable"), so the
      bar refuses an excuse and no real defect. Requiring a node id in the
      reason was tried first and wrongly kept 58 of them in;
    - a visual verdict that resolves the frame to anything else keeps it in.
  `newestRows` is the frame's newest generation (newestRowsOf, section 4b).
*/
const FRAME_DEFECT_MIN_REASON = 40;
function frameDefectWarrant(newestRows, verdict) {
  if (!newestRows || !newestRows.length) return "none";
  if (newestRows.some((r) => r.status !== "frame-defect")) return "none";
  if (resolveStatus("frame-defect", verdict) !== "frame-defect") return "none";
  return newestRows.some((r) => r.reason.trim().length >= FRAME_DEFECT_MIN_REASON) ? "cited" : "uncited";
}

/*
  `--self-test` runs before any file is read, so it can never touch the tree.
  It pins the comment rule, which is the kind of one-character predicate that
  drifts silently: nothing downstream fails loudly when two readers disagree
  about a line, they just disagree. It also pins the verdict precedence above.
*/
if (process.argv.includes("--self-test")) {
  const cases = [
    ["a bare `#` at column 0 is a comment", "# key\tstatus", true],
    ["an INDENTED `#` is a comment too", "   # key\tstatus", true],
    ["a TAB-indented `#` is a comment too", "\t# key\tstatus", true],
    ["a data row is not a comment", "Some Screen [9003-117337]\tdone", false],
    ["a row whose reason mentions `#` is not a comment", "X [1-2]\tdone\t-\t-\tcolour #17F9B4", false],
    ["an empty line is not a comment", "", false],
  ];
  let ok = 0;
  for (const [label, line, want] of cases) {
    const got = isCommentLine(line);
    if (got === want) ok++;
    console.log(`  ${got === want ? "PASS" : "FAIL"}  ${label}`);
    if (got !== want) console.log(`      isCommentLine(${JSON.stringify(line)}) === ${got}, wanted ${want}`);
  }
  console.log(`\nself-test: ${ok}/${cases.length} comment-recognition cases.`);

  const live = (file, lines) => ({ file, retired: false, lines });
  const retired = (file, lines) => ({ file, retired: true, lines });
  const winner = (tables, key) => mergeVerdicts(tables).get(key)?.verdict;
  const precedence = [
    [
      "a retired table never replaces a live table's verdict on the same frame",
      winner([live("vverify.trade-2.tsv", [["F|1-2", "match"]]), retired("vverify.trench.tsv", [["F|1-2", "deferred"]])], "F|1-2") === "match",
    ],
    [
      "...whichever order the tables arrive in",
      winner([retired("vverify.trench.tsv", [["F|1-2", "deferred"]]), live("vverify.trade-2.tsv", [["F|1-2", "match"]])], "F|1-2") === "match",
    ],
    [
      "a retired table fills a frame no live table names",
      winner([live("vverify.trade-2.tsv", [["F|1-2", "match"]]), retired("vverify.trench.tsv", [["F|3-4", "partial"]])], "F|3-4") === "partial",
    ],
    [
      "between live tables the later line still wins, as it did before",
      winner([live("vverify.a.tsv", [["F|1-2", "partial"]]), live("vverify.b.tsv", [["F|1-2", "match"]])], "F|1-2") === "match",
    ],
    [
      "a verdict is keyed by file too: the same node in another file is another frame",
      winner([live("vverify.a.tsv", [["F|1-2", "match"]]), retired("vverify.r.tsv", [["G|1-2", "deferred"]])], "G|1-2") === "deferred",
    ],
    [
      "an uncited ruled-out line that is its frame's last line is reported",
      uncitedThatDecide([{ key: "1-2", uncited: false }, { key: "1-2", uncited: true }]).join() === "1-2",
    ],
    [
      "...and one a later line on the same frame replaces is not",
      uncitedThatDecide([{ key: "1-2", uncited: true }, { key: "1-2", uncited: false }]).length === 0,
    ],
    [
      "...while a later line on ANOTHER frame does not hide it",
      uncitedThatDecide([{ key: "1-2", uncited: true }, { key: "3-4", uncited: false }]).join() === "1-2",
    ],
  ];
  let pok = 0;
  for (const [label, got] of precedence) {
    if (got) pok++;
    console.log(`  ${got ? "PASS" : "FAIL"}  ${label}`);
  }
  console.log(`self-test: ${pok}/${precedence.length} verdict-precedence cases.`);

  // A batch's own table (vverify.<section>.<HQ-n>.tsv) binds like the shared one
  // and applies after it. `isSec` stands in for pages.json: wallet-2 is live,
  // trench is retired, and "odd.HQ-5" is a section whose own name ends like a tag.
  const LIVE_SECS = new Set(["wallet-2", "trade-2", "odd.HQ-5", "odd"]);
  const RETIRED_SECS = new Set(["trench"]);
  const isSec = (s) => LIVE_SECS.has(s) || RETIRED_SECS.has(s);
  const bind = (f) => bindTable(f, isSec);
  const binds = (f, section, tag) => {
    const b = bind(f);
    return !!b && b.section === section && b.tag === tag && isSec(b.section);
  };
  const unmapped = (f) => {
    const b = bind(f);
    return !!b && !isSec(b.section) && b.tag === null;
  };
  // A table as the readdir loop builds it: bound, then ordered, then merged.
  const table = (file, lines) => {
    const b = bind(file);
    return { file, tag: b.tag, retired: !LIVE_SECS.has(b.section) && RETIRED_SECS.has(b.section), lines };
  };
  const merged = (files, key) => mergeVerdicts(orderTables(files)).get(key)?.verdict;
  // What batchOverrides reports for these tables, as "<batch file> <key> <verdict>><shared verdict>@<shared file>" lines.
  const overrides = (files) => {
    const ordered = orderTables(files);
    return batchOverrides(ordered, mergeVerdicts(ordered))
      .flatMap((o) => o.frames.map((fr) => `${o.file} ${fr.key} ${fr.verdict}>${fr.shared}@${fr.sharedFile}`))
      .join("\n");
  };
  const batches = [
    ["a section's shared table binds as before", binds("vverify.wallet-2.tsv", "wallet-2", null)],
    ["a batch's table binds to its section", binds("vverify.wallet-2.HQ-1911.tsv", "wallet-2", "HQ-1911")],
    ["...a retired section's batch table too", binds("vverify.trench.HQ-7.tsv", "trench", "HQ-7")],
    ["the full name is tried first: a section named like a tag keeps its table", binds("vverify.odd.HQ-5.tsv", "odd.HQ-5", null)],
    ["a tag with a leading zero does not bind", unmapped("vverify.wallet-2.HQ-012.tsv")],
    ["...nor HQ-0", unmapped("vverify.wallet-2.HQ-0.tsv")],
    ["...nor a lower-case tag", unmapped("vverify.wallet-2.hq-12.tsv")],
    ["...nor a tag with letters after the number", unmapped("vverify.wallet-2.HQ-12a.tsv")],
    ["...nor a tag that is not HQ-<n>", unmapped("vverify.wallet-2.W-12.tsv")],
    ["a batch table for no section is reported, not bound", unmapped("vverify.nosuch.HQ-5.tsv")],
    ["a name that is no section and carries no tag is reported as before", unmapped("vverify.nosuch.tsv")],
    ["a status file is not a vverify table", bind("status.wallet-2.tsv") === null],
    ["...nor a backup of one", bind("vverify.wallet-2.tsv.bak") === null],
    [
      "with no batch table the order is the order given, so nothing that binds today moves",
      orderTables([table("vverify.trench.tsv", []), table("vverify.wallet-2.tsv", []), table("vverify.trade-2.tsv", [])])
        .map((t) => t.file)
        .join(",") === "vverify.trench.tsv,vverify.wallet-2.tsv,vverify.trade-2.tsv",
    ],
    [
      "batch tables follow every shared table, by HQ number and not by spelling",
      orderTables([
        table("vverify.wallet-2.HQ-20.tsv", []),
        table("vverify.wallet-2.tsv", []),
        table("vverify.trade-2.HQ-3.tsv", []),
        table("vverify.trade-2.tsv", []),
      ])
        .map((t) => t.file)
        .join(",") === "vverify.wallet-2.tsv,vverify.trade-2.tsv,vverify.trade-2.HQ-3.tsv,vverify.wallet-2.HQ-20.tsv",
    ],
    [
      "a batch's line beats the shared table's on the same frame, though its file sorts first",
      merged([table("vverify.wallet-2.HQ-1911.tsv", [["W|1-2", "match"]]), table("vverify.wallet-2.tsv", [["W|1-2", "partial"]])], "W|1-2") === "match",
    ],
    [
      "...and the shared table still decides the frames no batch names",
      merged([table("vverify.wallet-2.HQ-1911.tsv", [["W|1-2", "match"]]), table("vverify.wallet-2.tsv", [["W|3-4", "partial"]])], "W|3-4") === "partial",
    ],
    [
      "a later batch beats an earlier one on the same frame",
      merged([table("vverify.wallet-2.HQ-30.tsv", [["W|1-2", "partial"]]), table("vverify.wallet-2.HQ-1911.tsv", [["W|1-2", "match"]])], "W|1-2") === "match",
    ],
    [
      "a retired section's batch table only fills, as its shared table does",
      merged([table("vverify.trench.HQ-9.tsv", [["W|1-2", "deferred"]]), table("vverify.trade-2.tsv", [["W|1-2", "match"]])], "W|1-2") === "match" &&
        merged([table("vverify.trench.HQ-9.tsv", [["W|5-6", "deferred"]]), table("vverify.trade-2.tsv", [["W|1-2", "match"]])], "W|5-6") === "deferred",
    ],
    [
      "a batch line over a different shared verdict is reported, with both verdicts",
      overrides([table("vverify.wallet-2.HQ-1911.tsv", [["W|1-2", "match"]]), table("vverify.wallet-2.tsv", [["W|1-2", "match"], ["W|1-2", "partial"]])]) ===
        "vverify.wallet-2.HQ-1911.tsv W|1-2 match>partial@vverify.wallet-2.tsv",
    ],
    [
      "...not when it agrees with the shared table's last line",
      overrides([table("vverify.wallet-2.HQ-1911.tsv", [["W|1-2", "partial"]]), table("vverify.wallet-2.tsv", [["W|1-2", "match"], ["W|1-2", "partial"]])]) === "",
    ],
    [
      "...nor for a frame no shared table names, nor one a later batch decides",
      overrides([
        table("vverify.wallet-2.HQ-30.tsv", [["W|1-2", "partial"], ["W|3-4", "match"]]),
        table("vverify.wallet-2.HQ-40.tsv", [["W|1-2", "match"]]),
        table("vverify.wallet-2.tsv", [["W|1-2", "match"]]),
      ]) === "",
    ],
    [
      "...nor over a retired table's line, which only ever fills",
      overrides([table("vverify.wallet-2.HQ-5.tsv", [["W|1-2", "match"]]), table("vverify.trench.tsv", [["W|1-2", "partial"]])]) === "",
    ],
    [
      "...and with no batch table there is nothing to report",
      overrides([table("vverify.wallet-2.tsv", [["W|1-2", "partial"]]), table("vverify.trade-2.tsv", [["W|1-2", "match"]])]) === "",
    ],
  ];
  let bok = 0;
  for (const [label, got] of batches) {
    if (got) bok++;
    console.log(`  ${got ? "PASS" : "FAIL"}  ${label}`);
  }
  console.log(`self-test: ${bok}/${batches.length} batch-table cases.`);

  const rejected = (name) => AUTHOR_REJECTED.some((re) => re.test(name));
  const KEY = "M6r9FEn042UWTQD1zvy6GM";
  const parse1 = (line) => parseFurnitureOverrides(line);
  const furniture = [
    ["an author's own `NOT recommended` label rejects the board", rejected("Truncated ALT - NOT recommended")],
    ["...as `Unrecommended` does, the case SCHEMA.md names", rejected("Unrecommended edit")],
    ["a HOLD is not a rejection", !rejected("Play Carousel - not to be used immediately")],
    ["a name that merely contains `recommended` is not one", !rejected("Recommended markets")],
    ["an override row citing the status row that read the node is accepted", parse1(`${KEY}\t9163-8804\t2026-09-24\tstatus.wave7.furniture.tsv:21 FRAME 1080x1350, zero text`).rows.length === 1],
    ["...and one citing a commit", parse1(`${KEY}\t9163:8804\t2026-09-24\tread in 91f834d4`).rows.length === 1],
    ["an override that cites nothing checkable is refused", parse1(`${KEY}\t9163-8804\t2026-09-24\tclearly a poster`).refused.length === 1],
    ["an override without a date is refused", parse1(`${KEY}\t9163-8804\t\tstatus.wave7.furniture.tsv:21`).refused.length === 1],
    ["an override naming no node id is refused", parse1(`${KEY}\tposter\t2026-09-24\tstatus.wave7.furniture.tsv:21`).refused.length === 1],
    ["an override without a file key is refused", parse1(`\t9163-8804\t2026-09-24\tstatus.wave7.furniture.tsv:21`).refused.length === 1],
    ["an override applies while the node's newest status row says furniture", overrideApplies("furniture")],
    ["...and not once a later row re-files it", !overrideApplies("partial") && !overrideApplies("done")],
    ["...nor when no row keys the node at all", !overrideApplies(undefined)],
  ];
  let fok = 0;
  for (const [label, got] of furniture) {
    if (got) fok++;
    console.log(`  ${got ? "PASS" : "FAIL"}  ${label}`);
  }
  console.log(`self-test: ${fok}/${furniture.length} furniture cases.`);

  const fd = (status, reason, file = "status.wave76.P1.tsv") => ({ file, status, reason });
  const STATED = "RE-READ LIVE: 954x621, unchanged, same 60x / 22x paytable. Same ruling.";
  const warrant = (rows, verdict = null) => frameDefectWarrant(rows, verdict);
  const defects = [
    ["a frame-defect row stating its defect leaves the denominator", warrant([fd("frame-defect", STATED)]) === "cited"],
    ["...one stated row is enough when its twin is terse", warrant([fd("frame-defect", "same"), fd("frame-defect", STATED)]) === "cited"],
    ["a bare excuse stays in", warrant([fd("frame-defect", "the frame is wrong")]) === "uncited"],
    ["an empty reason stays in", warrant([fd("frame-defect", "   ")]) === "uncited"],
    ["a newest generation split with partial stays in", warrant([fd("frame-defect", STATED), fd("partial", STATED)]) === "none"],
    ["...and split with done", warrant([fd("frame-defect", STATED), fd("done", "")]) === "none"],
    ["a not-wired verdict keeps the frame in", warrant([fd("frame-defect", STATED)], "not-wired") === "none"],
    ["a frame with no rows is not a frame defect", warrant([]) === "none"],
    ["resolveStatus pulls a done claim to partial on a partial verdict", resolveStatus("done", "partial") === "partial"],
    ["...and leaves it on match", resolveStatus("done", "match") === "done"],
  ];
  let dok = 0;
  for (const [label, got] of defects) {
    if (got) dok++;
    console.log(`  ${got ? "PASS" : "FAIL"}  ${label}`);
  }
  console.log(`self-test: ${dok}/${defects.length} frame-defect cases.`);
  process.exit(
    ok === cases.length && pok === precedence.length && bok === batches.length && fok === furniture.length && dok === defects.length ? 0 : 1,
  );
}

// ---------------------------------------------------------------------------
// 1. LIVE HALF
// ---------------------------------------------------------------------------
if (!fs.existsSync(path.join(LIVE, "_pages.json")))
  fail(`no live/_pages.json — run the harvest recorded in that file's _comment first`);
const manifest = JSON.parse(fs.readFileSync(path.join(LIVE, "_pages.json"), "utf8"));

const pages = [];
const problems = [];
/** Pages whose harvest is LONGER than the manifest — reported, never silent. */
const staleManifest = [];
for (const p of manifest.pages) {
  const file = path.join(LIVE, `${p.fileKey}__${p.pageId.replace(":", "-")}.tsv`);
  if (!fs.existsSync(file)) {
    if (p.n === 0) {
      pages.push({ ...p, nodes: [] });
      continue; // a genuinely empty page (the "----------" separator) needs no file
    }
    problems.push(`missing node list for ${p.pageName} (${p.pageId}) — expected ${file}`);
    continue;
  }
  const nodes = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      const [id, name, type, w, h, visible] = l.split("\t");
      return { id: normId(id), name: name ?? "", type: type ?? "", w: +w || 0, h: +h || 0, visible: visible !== "0" };
    });
  // ★ THE LOUD GUARD. See header note 3.
  //
  // ⚠️ SPLIT BY DIRECTION 2026-08-31. It used to refuse on ANY inequality, and
  // that bricked the whole report for every page and every lane the moment a
  // page was legitimately RE-HARVESTED. That is not hypothetical: commit
  // `9cd5648` re-harvested the blackjack and bingo pages for full titles and
  // picked up 4 top-level nodes the original wave-4 harvest had MISSED (3 on
  // blackjack, 1 on bingo) without updating `_pages.json`. From then until this
  // change `coverage.mjs` exited 1 on every invocation — nobody could compute a
  // wave percentage at all.
  //
  // The two directions are not symmetric, and note 3 says exactly why:
  //   harvest < manifest   the harvest is SHORT. It shrinks the denominator and
  //                        RAISES the percentage. Flattering, unreviewed — stays
  //                        a hard refusal.
  //   harvest > manifest   the manifest is STALE behind a re-harvest. Using the
  //                        harvest ENLARGES the denominator and LOWERS the
  //                        percentage. It cannot flatter, so it is reported
  //                        loudly and the run proceeds on the harvest.
  //
  // Verified against live Figma before this was relaxed, by ID SET and not by
  // count (WAVE5-BRIEF §2): the blackjack page really has 23 direct children and
  // bingo really has 17, matching the harvest exactly with zero ids on either
  // side. The manifest's 20/16 are the stale numbers.
  //
  // This is a report, not a fix. `live/_pages.json` still has to be reconciled;
  // `staleManifest` is surfaced in the output so it cannot be forgotten.
  if (nodes.length < p.n)
    problems.push(
      `${p.pageName} (${p.pageId}): harvest has ${nodes.length} rows, manifest measured ${p.n} live children` +
        ` — a short harvest inflates the completion percentage, so this is refused, not warned about`,
    );
  else if (nodes.length > p.n)
    staleManifest.push(
      `${p.pageName} (${p.pageId}): harvest has ${nodes.length} rows, manifest records ${p.n}` +
        ` — manifest is stale behind a re-harvest; proceeding on the LARGER harvest (lowers the percentage, cannot flatter). Reconcile live/_pages.json to n=${nodes.length}.`,
    );
  const bad = nodes.filter((n) => !/^\d+-\d+$/.test(n.id));
  if (bad.length) problems.push(`${p.pageName}: ${bad.length} row(s) whose first field is not a node id, e.g. "${bad[0].id}"`);
  pages.push({ ...p, nodes });
}
if (problems.length) fail(`${problems.length} input problem(s):\n  ` + problems.join("\n  "));
if (staleManifest.length) {
  console.error(`coverage.mjs — ${staleManifest.length} page(s) with a STALE MANIFEST (reported, run continues):`);
  for (const s of staleManifest) console.error(`  ${s}`);
}

// ---------------------------------------------------------------------------
// 2. FURNITURE RULE — derived from live node data, never hand-maintained.
//
// SCHEMA.md: furniture is "not spec at all: Directory banners, Breakpoint
// rulers, loose rectangles, FigJam stickies", and it is EXCLUDED FROM THE
// PARITY DENOMINATOR because counting it makes a completion percentage
// permanently wrong. Two independent signals, plus visibility:
//
//   a) TYPE. A top-level node that is not a FRAME / COMPONENT / COMPONENT_SET /
//      SECTION is not a screen. That catches every RECTANGLE ("Rectangle 155",
//      the pasted "Screenshot 2026-07-28 at 6.05.34 PM"), every VECTOR, every
//      loose TEXT annotation ("Skai's Start game buttons are massive, l..."),
//      every WIDGET (the FigJam "Notes" stickies), and every loose INSTANCE
//      (`CTA/button`, `logos/others`) — a library instance dropped on the canvas
//      is a design-system fragment, not a surface to build.
//   b) NAME. `Directory` and `Breakpoint` are FRAMEs, so type alone misses them;
//      they are the canvas chrome the team lays out with. Same for `Scroll bar`.
//      The list is deliberately only the KNOWN canvas-chrome vocabulary. It does
//      NOT include `Group N` / `Frame N`: a default name is evidence that nobody
//      named the node, not evidence that it holds nothing — `Group 316` on Price
//      Grid is 1410x900, i.e. a desktop-sized composition. Those count as
//      genuine and are disclosed under `defaultNamed` instead, because a rule
//      that guesses intent from a default name would quietly shrink the
//      denominator and raise the percentage.
//   c) HIDDEN. The lane brief is explicit: hidden nodes are not spec. Counted
//      as its own bucket so the rule stays visible rather than folded away.
//   d) AUTHOR-REJECTED. The board's own name says it is not the spec
//      (AUTHOR_REJECTED, above the self-test). Its own bucket since 2026-09-24;
//      `Unrecommended edit` used to be counted as canvas chrome.
//   e) OVERRIDE. A node read recorded in the status rows shows it holds no spec
//      (furniture-overrides.tsv, above the self-test), applied in section 5
//      while the node's own record still says `furniture`.
//
// Anything else is GENUINE and lands in the denominator, including the
// component/state fragments (`Up - long`, `Bet slip - empty`, `dropdown-market`)
// — those are real, catalogued design work even though they are not screens.
// ---------------------------------------------------------------------------
const SPEC_TYPES = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "SECTION", "GROUP"]);
const FURNITURE_NAME = [
  /^Directory\b/i,
  /^Breakpoint\b/i,
  /^Scroll bar\b/i,
  /^Rectangle \d+$/i,
  /^Vector \d+$/i,
  /^Ellipse \d+$/i,
  /^Line \d+$/i,
  /^Screenshot\b/i,
  /^Screen Shot\b/i,
  /^Slice\b/i,
  /^Image \d+$/i,
  /^Notes$/i,
];

function classify(n) {
  if (!n.visible) return { furniture: true, why: "hidden" };
  if (AUTHOR_REJECTED.some((re) => re.test(n.name))) return { furniture: true, why: "author-rejected" };
  if (FURNITURE_NAME.some((re) => re.test(n.name))) return { furniture: true, why: "canvas-chrome" };
  if (!SPEC_TYPES.has(n.type)) return { furniture: true, why: `loose-${n.type.toLowerCase()}` };
  return { furniture: false, why: "" };
}

// ---------------------------------------------------------------------------
// 3. THE KNOWN-ID UNIVERSE — the filter that keeps dates out of the drift sets.
// ---------------------------------------------------------------------------
const known = new Set();
const addIfId = (s) => {
  const v = normId(s);
  if (/^\d+-\d+$/.test(v)) known.add(v);
};
for (const p of pages) for (const n of p.nodes) known.add(n.id);
{
  const reg = JSON.parse(fs.readFileSync(path.join(DIR, "registry.json"), "utf8"));
  for (const k of Object.keys(reg.frames)) addIfId(k.includes(":") ? k.slice(k.indexOf(":") + 1) : k);
}
for (const f of fs.readdirSync(DIR)) {
  const full = path.join(DIR, f);
  if (/\.nodes\.txt$/.test(f)) {
    for (const l of fs.readFileSync(full, "utf8").split(/\r?\n/)) addIfId(l);
  } else if (/\.titles\.tsv$/.test(f) || f === "bug-node-index.tsv" || f === "bugref-aliases.tsv") {
    for (const l of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
      if (isCommentLine(l)) continue;
      addIfId(l.split("\t")[0]);
    }
  }
}

// OPTIONAL SECOND PASS — `live/_resolved.json`. The known-id universe above
// cannot settle a token the catalog has never harvested, and the ambiguity is
// real in both directions: `9758-6724` is a genuine TEXT node nested inside a
// Video Poker frame, while `5542-5545` is the line range in
// `points-game/index.ts:5542-5545`. Both match every plausible node-id regex.
// So the plausible-shaped unknowns were put to Figma itself
// (`getNodeByIdAsync` in each of the three files, after loading every page) and
// the answers recorded. Without this file the script still runs; Drift B is
// then a LOWER BOUND and says so.
const resolved = fs.existsSync(path.join(LIVE, "_resolved.json"))
  ? JSON.parse(fs.readFileSync(path.join(LIVE, "_resolved.json"), "utf8"))
  : null;
const resolvedFound = new Map();
if (resolved)
  for (const [id, v] of Object.entries(resolved.found || {})) {
    const first = Array.isArray(v) ? v[0] : v;
    resolvedFound.set(normId(id), first);
    known.add(normId(id));
  }

// Nodes that are known to be DEEP LINKS (a descendant of a catalogued frame, or
// a whole-page link from a bug report). A catalog row pointing at one of these
// is not drift — it is a report linking below the frame level.
const deepLinked = new Set();
for (const f of ["bugref-aliases.tsv", "bug-node-index.tsv"]) {
  const full = path.join(DIR, f);
  if (!fs.existsSync(full)) continue;
  for (const l of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
    if (isCommentLine(l) || !l.trim()) continue;
    const v = normId(l.split("\t")[0]);
    if (/^\d+-\d+$/.test(v)) deepLinked.add(v);
  }
}

// ---------------------------------------------------------------------------
// 4. CATALOG HALF — every status row, indexed by every node id it mentions.
// ---------------------------------------------------------------------------
const STATUS_ALIASES = new Map([
  ["scaffolding", "furniture"],
  ["art-asset", "furniture"],
  ["real-component", "partial"],
  ["real-screen", "partial"],
]);
// Worst-first, so a node claimed by two rows reports the LESS complete verdict.
// `furniture` and `unknown` are not completeness judgements and are ranked last
// on purpose — neither may win a worst-of and hide a real gap.
const SEVERITY = ["not-started", "blocked-on-backend", "partial", "frame-defect", "done", "furniture", "unknown"];
const sev = (s) => {
  const i = SEVERITY.indexOf(s);
  return i === -1 ? SEVERITY.length : i;
};

const ID_TOKEN = /\b\d{1,7}[-:]\d{1,7}\b/g;
const rowsByFile = {};
const rowIndex = new Map(); // normalised id -> [row, ...]  — rows that KEY this frame (column 1)
// Rows that merely CITE the frame in a route or reason. Kept separate so a
// citation can never masquerade as a verdict — see the note at the index loop.
const mentionIndex = new Map(); // normalised id -> [row, ...]
let totalRows = 0,
  rowsNamingNoId = 0,
  unrecognisedTokens = 0;
const unrecognisedSample = new Set();
const allRows = [];

for (const f of fs.readdirSync(DIR).filter((x) => /^status\..+\.tsv$/.test(x)).sort()) {
  const lines = fs.readFileSync(path.join(DIR, f), "utf8").split(/\r?\n/);
  rowsByFile[f] = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || isCommentLine(line)) continue;
    const cols = line.split("\t");
    let status = (cols[1] || "").trim();
    if (STATUS_ALIASES.has(status)) status = STATUS_ALIASES.get(status);
    const row = {
      file: f,
      line: i + 1,
      family: cols[0] || "",
      status,
      bpCell: (cols[5] || "").trim(),
      reason: cols[4] || "",
      ids: new Set(),
    };
    totalRows++;
    rowsByFile[f]++;
    allRows.push(row);
    /*
      ★ A row that KEYS a frame and a row that MENTIONS one are not the same
      claim, and conflating them manufactured every conflict this report found.

      This loop used to scan the WHOLE LINE for id tokens, so a reason saying
      "same shape as 9058-4372, which is NOT Scratchers" indexed as a verdict ON
      9058-4372 — a disclaimer counted as a claim of ownership. Measured
      2026-08-26: of 193 reported conflicts, **98 had no row that keyed the
      frame at all** and 33 more paired one keyed row against pure prose. The
      worst-of resolution was therefore systematically pessimistic, because the
      losing row was usually a citation.

      Column 1 is the key. Everything else is context:
        - column 4 (route) is where `status.trade-2.components.tsv` parked a
          PARENT SCREEN id on 151 of its 189 rows — one frame collected 30
          "verdicts" that way;
        - column 5 (reason) is prose, and prose cites precedent, contrast and
          explicit disclaimers.
    */
    const keyedIds = new Set();
    const mentionedIds = new Set();
    for (const tok of (cols[0] || "").match(ID_TOKEN) || []) {
      const id = normId(tok);
      if (known.has(id)) keyedIds.add(id);
    }
    for (const tok of line.match(ID_TOKEN) || []) {
      const id = normId(tok);
      if (known.has(id)) {
        if (!keyedIds.has(id)) mentionedIds.add(id);
        row.ids.add(id);
      } else {
        unrecognisedTokens++;
        if (unrecognisedSample.size < 20) unrecognisedSample.add(tok);
      }
    }
    row.keyedIds = keyedIds;
    row.mentionedIds = mentionedIds;
    if (!row.ids.size) rowsNamingNoId++;
    // Only a KEYED row is indexed as a verdict on the frame. A mention still
    // counts toward coverage awareness but must never contradict a real one.
    for (const id of keyedIds) {
      if (!rowIndex.has(id)) rowIndex.set(id, []);
      rowIndex.get(id).push(row);
    }
    for (const id of mentionedIds) {
      if (!mentionIndex.has(id)) mentionIndex.set(id, []);
      mentionIndex.get(id).push(row);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. MATCH, PER PAGE
// ---------------------------------------------------------------------------
const liveIds = new Set();
// A node id is unique only WITHIN a Figma file (SCHEMA.md: `6330-54594` is home
// scaffolding in Skai-Web-App and a dice Breakpoint in Skai-Games). Skai-Web-App-2
// began as a copy of Skai-Web-App, so a large block of ids exists in both. Status
// rows do not record a fileKey, so a row's id can legitimately match a frame in
// two files and this script cannot tell which was meant. Counted, disclosed, and
// left alone — inventing a file for a row would be worse than naming the doubt.
const filesPerId = new Map();
for (const p of pages)
  for (const n of p.nodes) {
    liveIds.add(n.id);
    if (!filesPerId.has(n.id)) filesPerId.set(n.id, new Set());
    filesPerId.get(n.id).add(p.fileKey);
  }
const ambiguousIds = new Set([...filesPerId].filter(([, s]) => s.size > 1).map(([id]) => id));
// id -> the scope of every page that matched a row on it, so caveat 7 can say whether one row is
// counted on two in-scope pages (it would then count twice in the headline) or on one at most.
const ambiguousMatchedOn = new Map();

// ---------------------------------------------------------------------------
// 4b. VISUAL VERDICTS — vverify.<section>.tsv, the only evidence in this
// catalog that a frame was LOOKED AT against Figma. apply-verify.mjs folds them
// into registry.json (match keeps the status; partial/deferred downgrade an
// over-optimistic done; not-wired forces not-started), but this script tallies
// from status.*.tsv directly, so until 2026-09-09 the published percentage
// ignored them: 28 of the 601 counted-done frames carried a visual verdict that
// said otherwise, and 427 carried none. The same rule is applied here, per
// frame, so the registry and the published number cannot disagree on a frame,
// and `verified` counts the done frames a verdict of match actually stands
// behind. Keyed by (fileKey, node) through pages.json's section -> page map. A
// RETIRED section (pages.json `retiredSections`: trade-bugrefs and trench, both
// folded into trade on 2026-07-27) binds through the fileKey recorded there, at
// the lowest precedence (see mergeVerdicts). A vverify file whose section is in
// neither is reported and skipped rather than guessed at. A batch's own table,
// vverify.<section>.<HQ-n>.tsv (added 2026-12-12), binds to <section> exactly as
// the shared table does and applies after every shared table (vverify-tables.mjs).
//
// ⚠ apply-verify.mjs binds by REGISTRY section and reads no retired table, so an
// active line in one reaches this tally and not registry.json. Every line in
// both is settled as a comment (2026-09-24); the run says so loudly if one is
// ever re-opened and wins a frame.
// ---------------------------------------------------------------------------
/*
  ★ `ruled-out` (added 2026-09-22) IS THE ONLY VERDICT THAT MOVES THE
  DENOMINATOR RATHER THAN THE NUMERATOR.

  Until it existed, only `match` could sustain a `done` claim: `partial` and
  `deferred` pulled it down, `not-wired` pushed it to not-started. So a frame
  the PRODUCT has decided must never be implemented could not be closed by any
  word in the vocabulary. Five share-net-worth frames (7491-148345, 7709-10525,
  7713-13706, 7774-62886, 7774-63646) were opened by five waves and closed by
  none: the 2026-09-04 ruling retires that home-skin-2 family in favour of the
  13008 one, ShareCard.tsx draws the 13008 family, and a lane that wrote `match`
  there would have been claiming a whole-frame match on a board nobody may
  build. The lane refused, correctly, and the row stayed open forever.

  The fix is NOT a verdict that counts a ruled-out frame as done — nothing was
  built, and calling it done makes the numerator mean something other than
  "this exists in the app". A frame the product decided against is not work
  outstanding and it is not work completed; it is not in the measurement. So it
  leaves the in-scope denominator entirely, the same treatment a page-level
  `excluded` scope already gets, applied per frame.
*/
const VVERIFY_VALID = new Set(["match", "partial", "deferred", "not-wired", "ruled-out"]);
/*
  A verdict that shrinks the denominator has to show its warrant, or the
  percentage becomes raisable by writing a word. `ruled-out` is applied ONLY
  when the reason names a ruling AND carries its date. A line that does not is
  reported and LEFT IN SCOPE — it fails closed, so a malformed or speculative
  line can never quietly remove a frame from the measurement.
*/
const RULING_WORD = /rul(?:ed|ing)/i;
const RULING_DATE = /\b\d{4}-\d{2}-\d{2}\b/;
const ruledOutIds = new Set();
const ruledOutUncited = [];
const visual = new Map();
const visualUnmapped = [];
/** Per retired table: how many active lines it holds, and how many frames it won. */
const visualRetired = [];
/** Per batch table: the frames it decides over a different verdict in a live shared table (vverify-tables.mjs batchOverrides). */
const visualBatchOverrides = [];
{
  const pagesJson = JSON.parse(fs.readFileSync(path.join(DIR, "pages.json"), "utf8"));
  const sectionFile = new Map();
  for (const pg of pagesJson.pages || []) for (const s of pg.sections || []) sectionFile.set(s, pg.fileKey);
  const retiredFile = new Map();
  for (const [s, r] of Object.entries(pagesJson.retiredSections || {}))
    if (!s.startsWith("_") && r && typeof r.fileKey === "string") retiredFile.set(s, r.fileKey);
  const tables = [];
  // A section's shared table and each batch's own table (vverify.<section>.<HQ-n>.tsv)
  // bind the same way; vverify-tables.mjs says how, and puts the batch tables after
  // the shared ones so a batch's line stands where appending it would have put it.
  const bound = [];
  for (const f of fs.readdirSync(DIR)) {
    const b = bindTable(f, (s) => sectionFile.has(s) || retiredFile.has(s));
    if (!b) continue;
    if (!sectionFile.has(b.section) && !retiredFile.has(b.section)) {
      visualUnmapped.push(f);
      continue;
    }
    bound.push({ file: f, tag: b.tag, section: b.section });
  }
  for (const { file: f, section, tag } of orderTables(bound)) {
    // A live section wins the name: a section listed on a page is never retired.
    const retired = !sectionFile.has(section) && retiredFile.has(section);
    const fk = sectionFile.get(section) || retiredFile.get(section);
    const lines = [];
    // Every valid line in file order, refused or not, so a refusal is reported
    // only when no later line on the same frame replaces it (uncitedThatDecide).
    const order = [];
    for (const line of fs.readFileSync(path.join(DIR, f), "utf8").split(/\r?\n/)) {
      if (!line.trim() || isCommentLine(line)) continue;
      const cols = line.split("\t");
      const [node, verdict] = cols;
      const v = (verdict || "").trim();
      if (!VVERIFY_VALID.has(v)) continue;
      if (v === "ruled-out") {
        // Columns are node / verdict / shot / reason; the ruling lives in the reason.
        const reason = cols.slice(3).join(" ");
        if (!(RULING_WORD.test(reason) && RULING_DATE.test(reason))) {
          order.push({ key: normId(node), uncited: true });
          continue;
        }
      }
      order.push({ key: normId(node), uncited: false });
      lines.push([`${fk}|${normId(node)}`, v]);
    }
    for (const node of uncitedThatDecide(order)) ruledOutUncited.push(`${f} ${node}`);
    tables.push({ file: f, tag, retired, lines });
  }
  const merged = mergeVerdicts(tables);
  for (const [key, rec] of merged) {
    visual.set(key, rec.verdict);
    if (rec.verdict === "ruled-out") ruledOutIds.add(key);
  }
  for (const t of tables.filter((x) => x.retired)) {
    const won = [...merged.values()].filter((rec) => rec.file === t.file).length;
    visualRetired.push({ file: t.file, activeLines: t.lines.length, framesWon: won });
    if (won)
      console.error(
        `coverage.mjs — ${t.file} is a RETIRED section's table and holds ${t.lines.length} active line(s) that decide ${won} frame(s). ` +
          `They count here, but apply-verify.mjs reads no retired table, so registry.json does not carry them. ` +
          `Move each re-opened line into the live frame's own vverify table.`,
      );
  }
  // A batch's table applies after every shared table, so a line appended to the
  // shared table later does not beat it. Say so for every frame where that
  // decides the verdict, rather than leave anyone to remember it.
  visualBatchOverrides.push(...batchOverrides(tables, merged));
  if (visualBatchOverrides.length) {
    const n = visualBatchOverrides.reduce((a, o) => a + o.frames.length, 0);
    console.error(
      `coverage.mjs — ${n} frame(s) take their visual verdict from a batch's own table over a different verdict in their section's shared table. ` +
        `A batch's table applies after every shared table, so a line appended to the shared table later does NOT change these frames. ` +
        `To correct one, write the line in a newer batch's table, or append the batch table's lines to the end of the shared table and ` +
        `delete the batch table (SCHEMA.md, "vverify tables"):`,
    );
    for (const o of visualBatchOverrides)
      for (const fr of o.frames)
        console.error(`  ${o.file} ${fr.key.split("|")[1]}: ${fr.verdict}, over ${fr.shared} in ${fr.sharedFile}`);
  }
}

/*
  The status a frame's rows CLAIM: the newest generation first, then worst-of
  within it. The reasoning is at its use in section 5 below; it is defined
  once, here, because the furniture override needs the answer the tally uses.
  A letter after the wave number (wave15b) ranks just above the run it resumes.
*/
const genOf = (file) => {
  const m = /^status\.wave(\d+)([a-z]*)\./.exec(file);
  if (!m) return 0;
  const suffix = m[2] ? m[2].charCodeAt(0) - 96 : 0;
  return Number(m[1]) * 100 + suffix;
};
function newestRowsOf(rows) {
  const newestGen = Math.max(...rows.map((r) => genOf(r.file)));
  return rows.filter((r) => genOf(r.file) === newestGen);
}
function claimOf(rows) {
  if (!rows || !rows.length) return undefined;
  return newestRowsOf(rows).slice().sort((a, b) => sev(a.status) - sev(b.status))[0].status || "unknown";
}

// furniture-overrides.tsv (see its note above the self-test).
const furnitureOverrides = (() => {
  const p = path.join(DIR, "furniture-overrides.tsv");
  return parseFurnitureOverrides(fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "");
})();
const overrideByKey = new Map(furnitureOverrides.rows.map((r) => [`${r.fileKey}|${r.node}`, r]));
const overrideSeen = new Set();
const overrideApplied = [];
const overrideRefusedByRecord = [];
/** In-scope frames whose rows agree on frame-defect but state no defect: they stay in. */
const frameDefectUncited = [];

const report = [];
const conflictList = [];
// Frames where a later wave re-verified an earlier row. Not a conflict - the
// system working. Tracked separately so the health signal does not worsen as
// the catalog gets more honest.
const supersededList = [];
/** `--frames`: one row per matched genuine frame, carrying its resolved verdict. */
const frameStatuses = [];
for (const p of pages) {
  const furniture = [];
  const genuine = [];
  // Frames a ruling took out of the measurement. Held separately from both
  // furniture and genuine so the four sum back to `live` and nothing is hidden.
  const ruledOut = [];
  const frameDefects = [];
  const whyCounts = {};
  for (const n of p.nodes) {
    let c = classify(n);
    const ov = overrideByKey.get(`${p.fileKey}|${n.id}`);
    if (ov) {
      overrideSeen.add(ov.at);
      if (!c.furniture) {
        const claim = claimOf(rowIndex.get(n.id));
        if (overrideApplies(claim)) {
          c = { furniture: true, why: "override" };
          overrideApplied.push(ov.at);
        } else overrideRefusedByRecord.push(`${ov.at} ${n.id} (its newest status row says ${claim || "nothing"})`);
      }
    }
    if (c.furniture) {
      furniture.push(n);
      whyCounts[c.why] = (whyCounts[c.why] || 0) + 1;
    } else if (ruledOutIds.has(`${p.fileKey}|${n.id}`)) ruledOut.push(n);
    else {
      const rows = rowIndex.get(n.id);
      const verdict = visual.get(`${p.fileKey}|${n.id}`) || null;
      const warrant = frameDefectWarrant(rows && rows.length ? newestRowsOf(rows) : [], verdict);
      if (warrant === "cited") frameDefects.push(n);
      else {
        if (warrant === "uncited" && p.scope === "in-scope") frameDefectUncited.push(`${p.pageName} ${n.id}`);
        genuine.push(n);
      }
    }
  }
  const byStatus = {};
  const liveOnly = [];
  let matched = 0;
  // A frame whose ONLY covering row is a rollup — a row that names 8 or more
  // node ids — is covered by a verdict taken over a whole family at once, not
  // by anyone looking at that frame. `status.dice.tsv` is a single row naming 22
  // ids. This is the mechanism behind "a rollup row can cover 30 frames", and it
  // is the difference between a frame being COUNTED and a frame being ASSESSED.
  let rollupOnly = 0;
  let defaultNamed = 0;
  let ambiguous = 0;
  let conflicts = 0;
  let superseded = 0;
  // Done frames a visual verdict of `match` stands behind, and frames whose
  // claimed status a visual verdict pulled down. Both per page, both rolled up.
  let verified = 0;
  let visuallyDowngraded = 0;
  for (const n of genuine) {
    if (/^(Frame|Group) \d+$/i.test(n.name)) defaultNamed++;
    const rows = rowIndex.get(n.id);
    if (!rows || !rows.length) {
      liveOnly.push(n);
      continue;
    }
    matched++;
    if (ambiguousIds.has(n.id)) {
      ambiguous++;
      if (!ambiguousMatchedOn.has(n.id)) ambiguousMatchedOn.set(n.id, []);
      ambiguousMatchedOn.get(n.id).push(p.scope);
    }
    if (rows.every((r) => r.ids.size >= 8)) rollupOnly++;
    /*
      ★ THE HEADLINE NUMBER IS TALLIED FROM THE NEWEST GENERATION, NOT FROM ALL
      ROWS — and getting that wrong is how the ledger reported a re-verify that
      had already happened as though it never had.

      Two rules answer "what is this frame's status?", and until 2026-08-26 they
      disagreed silently. `byStatus` used worst-of across EVERY row, while the
      supersession block below correctly resolves a later wave over an earlier
      one. Worst-of ranks `unknown` LAST on purpose (see sev(): it is not a
      completeness judgement), so a wave-4 lane demoting a frame to `unknown`
      because nobody had actually measured it LOST to the wave-0 row still
      calling it `done`.

      Measured on frame 13008-114693: `status.home-2.tsv` says done,
      `status.wave3.verify-home2.tsv` says unknown, `status.wave4.home-2-reverify
      .tsv` says unknown — and the ledger counted it done. Across Home 2 that is
      65 `done` reported where the re-verify had left 3. The re-verify's entire
      job was to stop unmeasured frames reading as measured, and the tally undid
      it.

      Same shape as the RTP band that could not see a catch-0 payout: a
      resolution rule that ranks the honest verdict last cannot report it, no
      matter how many lanes write it down.

      So: newest generation first, THEN worst-of within that generation. The
      second half still matters — two lanes of the same wave disagreeing should
      resolve conservatively rather than flatter — and `unknown` staying last
      within a generation is right, because a lane that measured beats a lane
      that did not look.
    */
    /*
      A wave that resumes a killed run carries a letter — wave15b continues
      wave15 — and it is NEWER than the run it continues. Ranking multiplies the
      number so the letter can never outrank it: wave15 is 1500, wave15b 1502,
      wave18b 1802. A file with no wave in its name stays 0, which is correct —
      the pre-wave surface files are the oldest generation there is.

      The letter is not optional to parse. Requiring a dot straight after the
      digits sent every suffixed file to generation 0, where it lost to every
      other wave's row for the same frame; 87 measured rows across two waves were
      counted and then discarded on that character.

      Both halves live in genOf / claimOf above this loop since 2026-09-24, so
      the furniture override asks the record the same question this tally does.
    */
    const claimed = claimOf(rows);
    // The visual verdict, where one exists, is applied exactly as
    // apply-verify.mjs applies it to the registry (see 4b above). A status row
    // is a claim; a verdict is somebody having looked.
    const verdict = visual.get(`${p.fileKey}|${n.id}`) || null;
    const worst = resolveStatus(claimed, verdict);
    if (worst !== claimed) visuallyDowngraded++;
    if (worst === "done" && verdict === "match") verified++;
    byStatus[worst] = (byStatus[worst] || 0) + 1;
    /*
      ★ THE SAME `worst` THE PERCENTAGE IS TALLIED FROM, RECORDED PER FRAME.

      A wave's rollup delta is a NET: "+24 done" is consistent with 24 promotions
      and no re-verification, and equally with 40 promotions and 16 demotions.
      WAVE8-BRIEF §3 asks for the two separately because a wave whose `done` only
      increases is a wave re-verifying nothing — and a net cannot answer it.

      Nothing else in this file consumed a per-frame verdict, so the only way to
      split them was to recompute the resolution somewhere else. That is the
      second-copy-of-a-rule defect this catalog keeps paying for: `bp-report.mjs`
      kept its own STATUS_VALID and discarded 154 rows, and the newest-generation
      rule right above this line is subtle enough that a copy would drift within
      a wave. So the value is captured HERE, off the same variable, and emitted
      only under `--frames`. It changes no existing output and no computation.
    */
    frameStatuses.push({ id: n.id, page: p.pageName, scope: p.scope, status: worst, claimed, verdict });
    // Two rows, two lanes, one frame, two different verdicts. The worst-of above
    // resolves it conservatively so the number cannot flatter — but a resolution
    // is not an agreement, and a `done`/`not-started` pair on one frame means one
    // of the two lanes is simply wrong. Surfaced rather than smoothed over.
    const distinct = new Set(rows.map((r) => r.status));
    if (distinct.size > 1) {
      /*
        ★ SUPERSESSION IS NOT DISAGREEMENT.

        Most "conflicts" are one wave re-verifying an earlier wave's row. When
        `done` was tightened to measured parity on 2026-08-26, wave-3 lanes
        demoted rows the base files still call `done` — that pair is the system
        working, not two lanes contradicting each other. Counting it as conflict
        made the number climb precisely BECAUSE the catalog was getting more
        honest, which is the wrong direction for a health signal.

        A row from a later wave supersedes an earlier one on the same frame.
        Only rows of the SAME generation that disagree are a real conflict — and
        those are the ones where somebody has to be wrong.
      */
      const gen = (file) => {
        const m = /^status\.wave(\d+)\./.exec(file);
        return m ? Number(m[1]) : 0;
      };
      const newest = Math.max(...rows.map((r) => gen(r.file)));
      const newestRows = rows.filter((r) => gen(r.file) === newest);
      const newestDistinct = new Set(newestRows.map((r) => r.status));
      if (newestDistinct.size > 1) {
        conflicts++;
        conflictList.push({
          id: n.id,
          page: p.pageName,
          name: n.name,
          statuses: [...newestDistinct].sort(),
          rows: newestRows.map((r) => `${r.file}:${r.line}`),
          kind: "same-generation",
        });
      } else {
        superseded++;
        supersededList.push({
          id: n.id,
          page: p.pageName,
          from: [...distinct].filter((s) => !newestDistinct.has(s)).sort(),
          to: [...newestDistinct][0],
          by: newestRows.map((r) => `${r.file}:${r.line}`),
        });
      }
    }
  }
  report.push({
    ...p,
    nodes: undefined,
    live: p.nodes.length,
    furniture: furniture.length,
    furnitureWhy: whyCounts,
    ruledOut: ruledOut.length,
    ruledOutIds: ruledOut.map((n) => n.id),
    frameDefects: frameDefects.length,
    frameDefectIds: frameDefects.map((n) => n.id),
    genuine: genuine.length,
    matched,
    rollupOnly,
    defaultNamed,
    ambiguous,
    conflicts,
    verified,
    visuallyDowngraded,
    byStatus,
    liveOnly: liveOnly.map((n) => ({ id: n.id, name: n.name, type: n.type, w: n.w, h: n.h })),
  });
}

// CATALOG-ONLY DRIFT: an id a row points at that is not a live top-level child
// of any page in any tracked file. Split, because the two halves are different
// asks: a deep link is a report pointing below frame level and needs no action;
// an unaccounted id is a row describing something that no longer exists.
// Four outcomes, and only the last is a row describing something that is gone:
//   page-ref   the row cites a PAGE id, not a frame — common in the wave3 rows
//   nested     a node inside a frame that IS a live top-level child (a deep link)
//   bug-link   listed in bug-node-index / bugref-aliases as a known deep link
//   gone       neither live, nor nested under anything live, nor a known link
const catalogOnly = [];
for (const [id, rows] of rowIndex) {
  if (liveIds.has(id)) continue;
  const r = resolvedFound.get(id);
  let cls;
  if (r && r.type === "PAGE") cls = "page-ref";
  else if (r && r.topLevelId && liveIds.has(normId(r.topLevelId))) cls = "nested";
  else if (deepLinked.has(id)) cls = "bug-link";
  else cls = "gone";
  catalogOnly.push({
    id,
    cls,
    resolved: r ? { type: r.type, name: r.name, depth: r.depth, pageName: r.pageName } : null,
    rows: rows.map((x) => `${x.file}:${x.line}`),
    status: rows.slice().sort((a, b) => sev(a.status) - sev(b.status))[0].status,
  });
}
catalogOnly.sort((a, b) => a.id.localeCompare(b.id));

// ---------------------------------------------------------------------------
// 6. ROLL-UP
// ---------------------------------------------------------------------------
const bucket = (scope) => report.filter((r) => r.scope === scope);
const sum = (rows, k) => rows.reduce((a, r) => a + (typeof k === "function" ? k(r) : r[k]), 0);
const statusSum = (rows, s) => rows.reduce((a, r) => a + (r.byStatus[s] || 0), 0);

const inScope = bucket("in-scope");
const rollup = {
  pages: inScope.length,
  live: sum(inScope, "live"),
  furniture: sum(inScope, "furniture"),
  genuine: sum(inScope, "genuine"),
  // The denominator the other way round: what it would be if the ruled-out
  // frames were still counted. Published so nobody has to reconstruct it, and
  // so a shrinking denominator can never be mistaken for frames being closed.
  ruledOut: sum(inScope, "ruledOut"),
  genuineWithRuledOut: sum(inScope, "genuine") + sum(inScope, "ruledOut"),
  ruledOutUncited,
  // Out of the denominator since Casey 2026-10-05 #2, and published on their
  // own so they can never read as done.
  frameDefectsOut: sum(inScope, "frameDefects"),
  genuineWithFrameDefects: sum(inScope, "genuine") + sum(inScope, "frameDefects"),
  frameDefectUncited,
  matched: sum(inScope, "matched"),
  done: statusSum(inScope, "done"),
  verified: sum(inScope, "verified"),
  visuallyDowngraded: sum(inScope, "visuallyDowngraded"),
  visualUnmapped,
  visualRetired,
  // Across ALL scopes, like the table they count; the in-scope share is the
  // `override` line of the furniture breakdown.
  furnitureOverrides: {
    rows: furnitureOverrides.rows.length,
    applied: overrideApplied.length,
    refused: furnitureOverrides.refused,
    refusedByRecord: overrideRefusedByRecord,
    stale: furnitureOverrides.rows.filter((r) => !overrideSeen.has(r.at)).map((r) => `${r.at} ${r.node}`),
  },
  partial: statusSum(inScope, "partial"),
  notStarted: statusSum(inScope, "not-started"),
  blocked: statusSum(inScope, "blocked-on-backend"),
  frameDefect: statusSum(inScope, "frame-defect"),
  catalogFurniture: statusSum(inScope, "furniture"),
  unknown: statusSum(inScope, "unknown"),
  liveOnly: sum(inScope, (r) => r.liveOnly.length),
  rollupOnly: sum(inScope, "rollupOnly"),
  defaultNamed: sum(inScope, "defaultNamed"),
  ambiguous: sum(inScope, "ambiguous"),
  conflicts: sum(inScope, "conflicts"),
};
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) : "0.0");

// How much of the `done` population is measured parity under the 2026-08-26
// definition? The only per-row evidence of a MEASUREMENT in this catalog is a
// column-6 breakpoint cell, which carries an `@date/sweep-slug` provenance tag.
// Counted, not assumed — see the caveat section of COVERAGE.md.
const doneRows = allRows.filter((r) => r.status === "done");
const doneWithBp = doneRows.filter((r) => r.bpCell).length;
const doneWithId = doneRows.filter((r) => r.ids.size).length;
const doneSayingFurniture = doneRows.filter((r) => /\bFURNITURE\b/.test(r.reason)).length;

// Per status file: can its rows be attributed to a frame at all? A row naming
// no LIVE id is invisible to every id-keyed report, however careful it is.
const fileStats = Object.keys(rowsByFile)
  .sort()
  .map((file) => {
    const rs = allRows.filter((r) => r.file === file);
    const ids = new Set();
    let withLiveId = 0;
    for (const r of rs) {
      let any = false;
      for (const id of r.ids)
        if (liveIds.has(id)) {
          ids.add(id);
          any = true;
        }
      if (any) withLiveId++;
    }
    return { file, rows: rs.length, withLiveId, ids: ids.size };
  });
const rowsUnmatchable = fileStats.reduce((a, s) => a + (s.rows - s.withLiveId), 0);

// ---------------------------------------------------------------------------
// 7. OUTPUT
// ---------------------------------------------------------------------------
const md = [];
const P = (s = "") => md.push(s);
/*
  ★ NO RUN CLOCK IN THIS FILE. Every date below is read off an input.

  The title used to say `measured <today>`. `pipeline.mjs --check` compares each
  derived file with its timestamp lines removed, and a bare date is not a
  timestamp, so COVERAGE.md came out stale on every new calendar day with no
  input changed — measured 2026-09-24, it was the only stale file. A check that
  always fails cannot show the day a file really is stale. The run's own instant
  still exists, as `generated` in coverage.json (emit-parity-json.mjs publishes
  it), and the harvest's age in days is printed by pipeline.mjs on every run.
*/
const pageStamps = manifest.pages.map((p) => p.harvestedAt).filter(Boolean).sort();

P(`# Catalog coverage — live half harvested ${manifest.harvestedAt}`);
P();
P(`Generated by \`node figma-catalog/coverage.mjs\`. Do not hand-edit; re-run it.`);
P(`Live half harvested ${manifest.harvestedAt} (${manifest.method}).`);
P(
  pageStamps.length
    ? `Pages last read or hash-checked in Figma between ${pageStamps[0]} and ${pageStamps[pageStamps.length - 1]} (per-page \`harvestedAt\`, live/_pages.json).`
    : `No page in live/_pages.json records its own \`harvestedAt\`.`,
);
P(`This file carries no run date, so it is byte-identical whenever its inputs are. The run's own instant is \`generated\` in coverage.json; \`pipeline.mjs\` prints how many days old the harvest is.`);
P();
P(`## Roll-up — in-scope pages only`);
P();
P(`| | |`);
P(`|---|---:|`);
P(`| In-scope pages | ${rollup.pages} |`);
P(`| Live top-level nodes | ${rollup.live} |`);
P(`| — furniture (excluded from the denominator) | ${rollup.furniture} (${pct(rollup.furniture, rollup.live)}%) |`);
P(`| **Genuine frames — the denominator** | **${rollup.genuine}** |`);
P(
  `| Ruled out of the measurement (\`ruled-out\` verdict, product decided against) | ${rollup.ruledOut} |`,
);
P(`| Denominator if those were still counted | ${rollup.genuineWithRuledOut} |`);
P(`| Frame defects out of the measurement (\`frame-defect\`, design owns the redraw) | ${rollup.frameDefectsOut} |`);
P(`| Denominator if those were still counted | ${rollup.genuineWithFrameDefects} |`);
P(`| Genuine frames with a catalog row (matched by node id) | ${rollup.matched} (${pct(rollup.matched, rollup.genuine)}%) |`);
P(`| — of those, covered ONLY by a rollup row (a row naming ≥8 ids) | ${rollup.rollupOnly} (${pct(rollup.rollupOnly, rollup.matched)}% of matched) |`);
P(`| Genuine frames with NO row — live-only drift | ${rollup.liveOnly} (${pct(rollup.liveOnly, rollup.genuine)}%) |`);
P();
P(`| Status of the matched frames | count | % of genuine |`);
P(`|---|---:|---:|`);
for (const [label, n] of [
  ["`done`", rollup.done],
  ["`partial`", rollup.partial],
  ["`not-started`", rollup.notStarted],
  ["`blocked-on-backend`", rollup.blocked],
  ["`frame-defect`", rollup.frameDefect],
  ["`furniture` (catalog says furniture, this script says genuine)", rollup.catalogFurniture],
  ["`unknown`", rollup.unknown],
])
  P(`| ${label} | ${n} | ${pct(n, rollup.genuine)}% |`);
P();
P(`### Why ${rollup.furniture} nodes were excluded — the whole rule, so it can be argued with`);
P();
{
  const agg = {};
  for (const r of inScope) for (const [k, v] of Object.entries(r.furnitureWhy || {})) agg[k] = (agg[k] || 0) + v;
  const LABEL = {
    "canvas-chrome": "named canvas chrome — `Directory`, `Breakpoint`, `Scroll bar`, `Notes`, `Screenshot …`",
    hidden: "`visible === false` — hidden nodes are not spec",
    "loose-instance": "a library component instance dropped on the canvas (`CTA/button`, `logos/others`)",
    "loose-text": "a loose TEXT annotation at page level",
    "loose-rectangle": "a loose RECTANGLE — pasted screenshots and colour swatches",
    "loose-ellipse": "a loose ELLIPSE",
    "loose-vector": "a loose VECTOR",
    "author-rejected": "the board's own name rejects it — `Unrecommended …`, `… NOT recommended`",
    override:
      "a recorded node read shows no spec (`furniture-overrides.tsv`: one row per node citing the read, applied only while the node's own newest status row says `furniture`)",
  };
  P(`| reason | nodes |`);
  P(`|---|---:|`);
  for (const [k, v] of Object.entries(agg).sort((a, b) => b[1] - a[1])) P(`| ${LABEL[k] || k} | ${v} |`);
  P();
  P(`That is ${pct(rollup.furniture, rollup.live)}% of in-scope live nodes, inside the 14–25% band SCHEMA.md predicted. Nothing is excluded on a guess about intent: default-named \`Frame N\` / \`Group N\` nodes count as GENUINE (see caveat 8), because \`Group 316\` on Price Grid is 1410x900.`);
  const fo = rollup.furnitureOverrides;
  if (fo.rows || fo.refused.length) {
    P();
    P(
      `\`furniture-overrides.tsv\` holds ${fo.rows} row(s); ${fo.applied} applied across all scopes (${agg.override || 0} of them in scope).` +
        (fo.refused.length ? ` ${fo.refused.length} refused as malformed or uncited, and the node stays in: ${fo.refused.join("; ")}.` : "") +
        (fo.refusedByRecord.length ? ` ${fo.refusedByRecord.length} not applied because the node's own record no longer calls it furniture: ${fo.refusedByRecord.join("; ")}.` : "") +
        (fo.stale.length ? ` ${fo.stale.length} name no live node in that file: ${fo.stale.join("; ")}.` : ""),
    );
  }
  P();
}
P(`### The headline number`);
P();
P(`**${rollup.done} of ${rollup.genuine} in-scope genuine frames (${pct(rollup.done, rollup.genuine)}%) are covered by a row marked \`done\`.**`);
P();
P(`Read the caveat section before quoting that. It is not ${pct(rollup.done, rollup.genuine)}% measured parity.`);
if (rollup.ruledOut) {
  P("");
  P(
    `**${rollup.ruledOut} frame(s) carry a \`ruled-out\` verdict and are NOT in that denominator.** A ruled-out frame is one the product decided against: nothing was built and nothing is owed, so it is neither work completed nor work outstanding and it leaves the measurement, exactly as a page-level \`excluded\` scope does. Counted in, the denominator is ${rollup.genuineWithRuledOut} and the figure reads ${pct(rollup.done, rollup.genuineWithRuledOut)}%; counted out it is ${rollup.genuine} and reads ${pct(rollup.done, rollup.genuine)}%. **The difference is the denominator shrinking, not frames being closed** — the \`done\` count is identical either way. Each such verdict must cite its ruling by date in the reason or it is refused and the frame stays in scope.${rollup.ruledOutUncited.length ? ` ${rollup.ruledOutUncited.length} line(s) claimed \`ruled-out\` WITHOUT citing a dated ruling and were refused: ${rollup.ruledOutUncited.join(", ")}.` : ""}`,
  );
}
if (rollup.frameDefectsOut || rollup.frameDefectUncited.length) {
  P("");
  P(
    `**${rollup.frameDefectsOut} frame(s) are frame defects and are NOT in that denominator either (Casey 2026-10-05 #2).** The frame is wrong and the code is right, so design owns the redraw and nothing is owed in code. Counted in, the denominator is ${rollup.genuineWithFrameDefects} and the figure reads ${pct(rollup.done, rollup.genuineWithFrameDefects)}%. A frame leaves only when every row of its newest generation says \`frame-defect\` and one of them states the defect in its reason (${FRAME_DEFECT_MIN_REASON} characters or more); a split generation, or a visual verdict that resolves it elsewhere, keeps it in.${rollup.frameDefectUncited.length ? ` ${rollup.frameDefectUncited.length} frame(s) agree on \`frame-defect\` but state no defect, and stay in: ${rollup.frameDefectUncited.join(", ")}.` : ""}`,
  );
}
P();
P(`**${rollup.verified} of those ${rollup.done} (${pct(rollup.verified, rollup.genuine)}% of scope) carry a visual verdict of \`match\` from a vverify.<section>.tsv row — somebody compared the build to the Figma frame.** The other ${rollup.done - rollup.verified} are \`done\` by a status row alone, which is a claim about code mapping, not a measurement. ${rollup.visuallyDowngraded} frames whose status rows claimed more than their visual verdict supports are counted at the verdict, the same rule apply-verify.mjs applies to registry.json (partial/deferred pulls \`done\` to \`partial\`; not-wired forces \`not-started\`). Until 2026-09-09 this tally ignored the verdicts entirely${rollup.visualUnmapped.length ? `; ${rollup.visualUnmapped.map((f) => "`" + f + "`").join(", ")} map to no page in pages.json and are not applied` : ""}${rollup.visualRetired.length ? `; ${rollup.visualRetired.map((r) => "`" + r.file + "`").join(", ")} belong to retired sections and bind through pages.json \`retiredSections\` at the lowest precedence — ${rollup.visualRetired.reduce((a, r) => a + r.activeLines, 0)} active line(s) between them, deciding ${rollup.visualRetired.reduce((a, r) => a + r.framesWon, 0)} frame(s)` : ""}${visualBatchOverrides.length ? `; ${visualBatchOverrides.reduce((a, o) => a + o.frames.length, 0)} frame(s) take their verdict from a batch's own table over a different verdict in their section's shared table (${visualBatchOverrides.map((o) => "`" + o.file + "` " + o.frames.length).join(", ")}): a batch's table applies after every shared table, so a line appended to the shared table later does not change them (SCHEMA.md, "vverify tables")` : ""}.`);
P();

P(`## Out of the roll-up`);
P();
P(`| Bucket | Pages | Live | Furniture | Genuine | Matched | \`done\` | Live-only |`);
P(`|---|---:|---:|---:|---:|---:|---:|---:|`);
for (const [scope, label] of [
  ["held", "held (Governance — Casey)"],
  ["excluded", "standing exclusion (Onboarding)"],
  ["v1-superseded", "v1, superseded by v2"],
  ["tombstone", "tombstone (body moved)"],
  ["meta", "meta"],
  ["wip", "wip / no section"],
  // A page harvest.mjs added that nobody has ruled on yet. Reported here so it
  // cannot hide; never counted, so it cannot move the headline.
  ["unscoped", "unscoped — NEW page awaiting a scope ruling"],
]) {
  const b = bucket(scope);
  if (!b.length) continue;
  P(
    `| ${label} | ${b.length} | ${sum(b, "live")} | ${sum(b, "furniture")} | ${sum(b, "genuine")} | ${sum(b, "matched")} | ${statusSum(b, "done")} | ${sum(b, (r) => r.liveOnly.length)} |`,
  );
}
P();

P(`## Per page`);
P();
P(`\`furn\` = furniture. \`gen\` = genuine frames (the denominator). \`row\` = genuine frames a status row names by node id. \`only\` = live-only drift.`);
P();
P(`| Page | Scope | Live | furn | gen | row | ${"`done`"} | ${"`part`"} | ${"`n/s`"} | ${"`blk`"} | only | cov |`);
P(`|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
const order = { "in-scope": 0, unscoped: 1, held: 2, excluded: 3, "v1-superseded": 4, tombstone: 5, wip: 6, meta: 7 };
for (const r of report.slice().sort((a, b) => (order[a.scope] - order[b.scope]) || b.genuine - a.genuine)) {
  P(
    `| ${r.pageName} | ${r.scope} | ${r.live} | ${r.furniture} | ${r.genuine} | ${r.matched} | ` +
      `${r.byStatus.done || 0} | ${r.byStatus.partial || 0} | ${r.byStatus["not-started"] || 0} | ${r.byStatus["blocked-on-backend"] || 0} | ` +
      `${r.liveOnly.length} | ${r.genuine ? pct(r.matched, r.genuine) + "%" : "—"} |`,
  );
}
P();

P(`## Drift A — live-only (a genuine frame nobody has a row for)`);
P();
P(`Ranked by count. These are the unassessed frames.`);
P();
for (const r of report.slice().sort((a, b) => b.liveOnly.length - a.liveOnly.length)) {
  if (!r.liveOnly.length) continue;
  P(`### ${r.pageName} — ${r.liveOnly.length} live-only of ${r.genuine} genuine  _(${r.scope})_`);
  P();
  P("```");
  for (const n of r.liveOnly) P(`${n.id}\t${n.w}x${n.h}\t${n.name}`);
  P("```");
  P();
}

P(`## Drift B — catalog-only (a row pointing at a node that is not a live top-level child)`);
P();
const co = catalogOnly.filter((c) => c.cls === "gone");
const byCls = {};
for (const c of catalogOnly) byCls[c.cls] = (byCls[c.cls] || 0) + 1;
P(`${catalogOnly.length} node ids are named by a row but are not a live top-level child of any page. They are not all drift:`);
P();
P(`| outcome | count | is it drift? |`);
P(`|---|---:|---|`);
P(`| \`nested\` — a node inside a frame that IS live | ${byCls.nested || 0} | no, a deep link |`);
P(`| \`bug-link\` — listed in the bug node indexes | ${byCls["bug-link"] || 0} | no, a deep link |`);
P(`| \`page-ref\` — the row cites a Figma PAGE id, not a frame | ${byCls["page-ref"] || 0} | no |`);
P(`| **\`gone\`** — not live, not nested under anything live, not a known link | **${byCls.gone || 0}** | **yes** |`);
P();
P(`★ Report both directions. Equal counts hide an equal-sized swap: Dice measured 36 live and 36 catalog with a 2-for-2 swap inside it.`);
P();
if (!resolved) P(`⚠ \`live/_resolved.json\` is absent, so \`gone\` here is a LOWER BOUND — an id the catalog never harvested cannot be told apart from a source-code line range without asking Figma.`);
P();
if (co.length) {
  P("```");
  for (const c of co.slice(0, 400)) P(`${c.id}\t${c.status}\t${c.rows.slice(0, 3).join(" ")}`);
  if (co.length > 400) P(`… ${co.length - 400} more`);
  P("```");
  P();
}

P(`## Drift D — one frame, two lanes, two different verdicts`);
P();
{
  const all = conflictList;
  const ins = all.filter((c) => (report.find((r) => r.pageName === c.page) || {}).scope === "in-scope");
  P(`**${ins.length} of the ${rollup.matched} in-scope matched frames (${pct(ins.length, rollup.matched)}%) are named by two or more rows that DISAGREE on status** — ${all.length} across all scopes. The tables above resolve each one to its worst verdict so no number can flatter, but a resolution is not an agreement: a \`done\`/\`not-started\` pair on a single frame means one of the two lanes is wrong, and nothing in the catalog currently says which.`);
  P();
  const pairs = {};
  for (const c of all) {
    const k = c.statuses.join(" + ");
    pairs[k] = (pairs[k] || 0) + 1;
  }
  P(`| the disagreement | frames |`);
  P(`|---|---:|`);
  for (const [k, v] of Object.entries(pairs).sort((a, b) => b[1] - a[1])) P(`| \`${k}\` | ${v} |`);
  P();
  const flat = all.filter((c) => c.statuses.includes("done") && (c.statuses.includes("not-started") || c.statuses.includes("blocked-on-backend")));
  if (flat.length) {
    P(`The ${flat.length} sharpest — one row says \`done\`, another says the surface does not exist or has no data source:`);
    P();
    P("```");
    for (const c of flat.slice(0, 60)) P(`${c.id}\t${c.statuses.join("+")}\t${c.rows.slice(0, 4).join(" ")}`);
    if (flat.length > 60) P(`… ${flat.length - 60} more`);
    P("```");
    P();
  }
}

P(`## Drift C — rows that cannot be matched to any live frame`);
P();
P(`Not drift in the frame sense: these rows may describe real, finished work. But they name no live node id, so **no report can attribute them to a frame** and they contribute nothing to the coverage above. Coverage on the pages they describe is understated by exactly this much, and the fix is to add the node id to the row — not to fall back to a title match.`);
P();
P(`| status file | rows | rows naming a live node id | distinct live ids named |`);
P(`|---|---:|---:|---:|`);
for (const s of fileStats.filter((s) => s.withLiveId < s.rows).sort((a, b) => (a.withLiveId / a.rows) - (b.withLiveId / b.rows) || b.rows - a.rows))
  P(`| \`${s.file}\` | ${s.rows} | ${s.withLiveId}${s.withLiveId === 0 ? " ← none" : ""} | ${s.ids} |`);
P();

P(`## What this number does NOT mean`);
P();
P(`**1. A \`done\` row is not measured parity.** SCHEMA.md tightened \`done\` on 2026-08-26 to mean geometry, type ramp and colour tokens read off node data and compared against the rendered DOM, with the numbers written down. Every row that predates that ruling was written under the old reading — "nobody spotted a difference". **${doneRows.length} rows currently carry \`done\`**, and only **${doneWithBp}** of them (${pct(doneWithBp, doneRows.length)}%) carry any provenance-tagged measurement at all (a column-6 breakpoint cell with an \`@date/sweep-slug\`). The other ${doneRows.length - doneWithBp} assert completion with nothing behind them that a later auditor can re-check.`);
P();
P(`**2. \`done\` is silent about width.** Column 2 carries no viewport and must never be read as a desktop verdict. The width answers live in column 6 and start at \`unknown\`.`);
P();
P(`**3. Coverage is not correctness.** "A row names this node id" is all the matched column claims. It does not mean anyone opened the frame.`);
P();
P(`**4. Coverage is understated wherever rows carry no node id.** ${rowsNamingNoId} of ${totalRows} status rows (${pct(rowsNamingNoId, totalRows)}%) name no node id at all, and ${rowsUnmatchable} (${pct(rowsUnmatchable, totalRows)}%) name none that is a live top-level child — so they cannot be attributed to a frame and contribute nothing to the matched counts above. \`apply-status.mjs\` folds those rows onto frames by TITLE instead, which is why the registry looks better covered than this report does. Titles are not identities in this library, so the fix is to put node ids in the rows, not to trust the title match. Drift C lists every file, worst first.`);
P();
P(`**5. ${doneSayingFurniture} \`done\` rows say FURNITURE in their own reason.** They are Directory strips and Breakpoint rulers filed as finished work because the vocabulary had no better slot at the time. They should be re-filed as \`furniture\`, which SCHEMA.md now excludes from the parity denominator. This script already excludes them on the live side, so they inflate no percentage here — but they do inflate any count taken from the rows.`);
P();
P(`**6. Node-id tokens are filtered, and the filter is measured rather than guessed.** ${unrecognisedTokens} id-shaped token occurrences across the status files matched no node id and were discarded. Most are source-code line ranges — \`points-game/index.ts:5542-5545\` yields \`5542-5545\`, which is indistinguishable by shape from a real node id — plus dates (\`2026-08\`) and file:line refs (\`3:2\`). Sample: ${[...unrecognisedSample].slice(0, 8).map((s) => "`" + s + "`").join(", ")}. ${resolved ? `The ${resolved.candidatesChecked} plausible-shaped unknowns were put to Figma directly (\`getNodeByIdAsync\` in each of the three files); ${resolvedFound.size} resolved to a real node and are now classified in Drift B, and the rest are confirmed noise.` : `They were NOT put to Figma, so Drift B is a lower bound.`}`);
P();
P(`**7. A node id is unique only within a Figma file, and status rows do not record one.** ${ambiguousIds.size} live ids exist in more than one of the ${new Set(pages.map((p) => p.fileKey)).size} tracked files — Skai-Web-App-2 began as a copy of Skai-Web-App, so a whole block of ids is duplicated, and SCHEMA.md already records \`6330-54594\` as home scaffolding in one file and a dice Breakpoint in another. **${rollup.ambiguous} of the ${rollup.matched} in-scope matches are on such an id.** ${(() => {
  const a = report.filter((r) => r.ambiguous);
  if (!a.length) return "No page is affected.";
  const fmt = (r) => `${r.pageName} ${r.ambiguous}/${r.matched}`;
  const inside = a.filter((r) => r.scope === "in-scope");
  const outside = a.filter((r) => r.scope !== "in-scope");
  const twice = [...ambiguousMatchedOn.values()].filter((scopes) => scopes.filter((s) => s === "in-scope").length > 1).length;
  return (
    `Inside the roll-up: ${inside.map(fmt).join(", ") || "none"}. Outside it: ${outside.map((r) => `${fmt(r)} (${r.scope})`).join(", ") || "none"}. ` +
    (twice
      ? `${twice} such id(s) are matched on two in-scope pages, so their rows count twice in the headline.`
      : "No such id is matched on two in-scope pages, so no row counts twice in the headline: each page outside the roll-up is credited with the same rows as the in-scope page whose ids it shares, and only that in-scope page is counted.")
  );
})()} The fix is a fileKey column on the row; guessing one here would be worse than naming the doubt.`);
P();
P(`**8. ${rollup.defaultNamed} in-scope genuine frames still carry a default \`Frame N\` / \`Group N\` name.** They cannot be identified from their name at all, by a person or a script — which is its own reason not to trust title matching, and the reason they are counted as genuine rather than assumed empty.`);
P();
P(`**9. The live half is a snapshot.** \`pages.json.liveChildren\` was stale on 13 pages when this ran — Home 2 recorded 129 against a measured 168, Governance 260 against 331, Home 1 227 against 254. Re-harvest before quoting these numbers in a new week.`);
P();

const out = md.join("\n");
const json = {
  generated: new Date().toISOString(),
  harvestedAt: manifest.harvestedAt,
  rollup,
  doneRows: { total: doneRows.length, withBreakpointProvenance: doneWithBp, namingANodeId: doneWithId, sayingFurniture: doneSayingFurniture },
  rows: { total: totalRows, namingNoNodeId: rowsNamingNoId, namingNoLiveNodeId: rowsUnmatchable, unrecognisedTokens },
  statusFiles: fileStats,
  pages: report,
  catalogOnly,
  conflicts: conflictList,
  // The same per-frame `worst` the percentage is tallied from, so an audit can
  // join each counted verdict to its evidence (registry verifiedAt / vverify
  // marker) instead of re-deriving the resolution and hoping it matches.
  frameStatuses,
};

if (FRAMES) {
  // stdout is a TSV and nothing else, for the same reason --histogram's stdout
  // is JSON and nothing else: the summary line below goes to stderr.
  for (const f of frameStatuses) console.log(`${f.id}\t${f.page}\t${f.scope}\t${f.status}`);
} else if (HISTOGRAM) {
  console.log(
    JSON.stringify(
      {
        rollup,
        staleManifest,
        doneRows: json.doneRows,
        rows: json.rows,
        pages: report
          .filter((r) => r.scope === "in-scope")
          .map((r) => ({
            page: r.pageName,
            genuine: r.genuine,
            furniture: r.furniture,
            frameDefects: r.frameDefects,
            matched: r.matched,
            liveOnly: r.liveOnly.length,
            byStatus: r.byStatus,
          })),
      },
      null,
      2,
    ),
  );
} else if (MARKDOWN) {
  // Exactly the bytes the default mode writes to COVERAGE.md.
  process.stdout.write(out + "\n");
} else if (CHECK_ONLY) {
  console.log(`inputs OK — ${pages.length} pages, ${sum(report, "live")} live nodes, ${totalRows} status rows`);
} else {
  fs.writeFileSync(path.join(DIR, "COVERAGE.md"), out + "\n");
  fs.writeFileSync(path.join(DIR, "coverage.json"), JSON.stringify(json, null, 2));
}

// In histogram mode stdout is a JSON document and nothing else may land on it —
// a trailing human summary made the output unparseable. Same for --markdown.
(HISTOGRAM || MARKDOWN ? console.error : console.log)(
  `in-scope: ${rollup.genuine} genuine frames of ${rollup.live} live (${rollup.furniture} furniture` +
    `${rollup.ruledOut ? `, ${rollup.ruledOut} ruled out — denominator ${rollup.genuineWithRuledOut} with them, ${rollup.genuine} without` : ""}` +
    `${rollup.frameDefectsOut ? `, ${rollup.frameDefectsOut} frame defects out — ${rollup.genuineWithFrameDefects} with them` : ""}); ` +
    `${rollup.matched} have a row (${pct(rollup.matched, rollup.genuine)}%); ` +
    `${rollup.done} done (${pct(rollup.done, rollup.genuine)}%), ${rollup.verified} of them visually verified (${pct(rollup.verified, rollup.genuine)}%), ` +
    `${rollup.visuallyDowngraded} claimed statuses pulled down by a visual verdict; ` +
    `drift: ${rollup.liveOnly} live-only, ${co.length} catalog-only`,
);
