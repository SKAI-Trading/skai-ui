/**
 * vverify-tables.mjs — which section a vverify table belongs to, and the order
 * its lines apply in. Imported by coverage.mjs and apply-verify.mjs, the two
 * readers of these tables, so they cannot bind a file two different ways. Not
 * runnable on its own; coverage.mjs --self-test pins it.
 *
 * Two names bind to a section:
 *
 *   vverify.<section>.tsv          the section's shared table
 *   vverify.<section>.<tag>.tsv    one batch's own table, where <tag> is the HQ
 *                                  item that wrote it (HQ-<n>, n from 1, no
 *                                  leading zero)
 *
 * The full name between `vverify.` and `.tsv` is tried as a section first, so
 * every file that bound before still binds the same way. Only when it is not a
 * section is a trailing `.<tag>` split off, and the rest must then be a section
 * itself. Anything else keeps its full name and the caller reports it as
 * mapping to no section, as before.
 *
 * Why batches get their own table: every HQ batch of a section used to append
 * to the section's one table, so each claimed that file and held the claim
 * until its work went live (10-18 h), and the batches of one section ran one at
 * a time. A batch writes only its own frames, so its own table holds the same
 * lines it would have appended, with nothing to share.
 *
 * Order (see orderTables): a later line still replaces an earlier one, the rule
 * coverage.mjs mergeVerdicts and apply-verify have always applied. The shared
 * tables keep the order they are given in, exactly as before, and every batch
 * table comes after them, lowest HQ number first. So a batch's line stands
 * where it would have stood had the batch appended it to the shared table, and
 * a later batch's line on the same frame wins over an earlier batch's. The
 * cost: a line appended to the shared table later does not beat a batch's line
 * on the same frame. batchOverrides lists each frame where that can bite, and
 * coverage.mjs prints them.
 */

/** The tag a batch's table carries: the HQ item that wrote it. */
export const BATCH_TAG = /^HQ-[1-9][0-9]*$/;

const TABLE = /^vverify\.(.+)\.tsv$/;

/**
 * The section a file binds to. Returns null for a file that is not a vverify
 * table at all, else { section, tag }: tag is the batch's HQ id, or null for a
 * section's shared table. When neither the full name nor a batch name binds,
 * section is the full name and tag is null, so `isSection(section)` is false
 * and the caller reports the file exactly as it reported it before.
 */
export function bindTable(file, isSection) {
  const m = TABLE.exec(file);
  if (!m) return null;
  const stem = m[1];
  if (isSection(stem)) return { section: stem, tag: null };
  const dot = stem.lastIndexOf(".");
  if (dot > 0) {
    const base = stem.slice(0, dot);
    const tag = stem.slice(dot + 1);
    if (BATCH_TAG.test(tag) && isSection(base)) return { section: base, tag };
  }
  return { section: stem, tag: null };
}

const tagNumber = (tag) => Number(tag.slice(3));

/**
 * The order lines apply in, later winning. `tables` is any array of objects
 * with a `tag` (null for a shared table) and a `file`. Shared tables come first
 * in the order given; batch tables follow, by HQ number, then by file name.
 * Returns a new array.
 */
export function orderTables(tables) {
  const shared = tables.filter((t) => !t.tag);
  const batches = tables
    .filter((t) => t.tag)
    .sort((a, b) => tagNumber(a.tag) - tagNumber(b.tag) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return [...shared, ...batches];
}

/**
 * The frames a batch's table decides over a different verdict in a live shared
 * table: the one place the order above departs from "the later line wins". A
 * line appended to the shared table after the batch's table was written still
 * loses to the batch's line, so coverage.mjs reports every such frame and
 * nobody has to remember the rule.
 *
 * `tables` are the tables in the order they applied, each { file, tag,
 * retired, lines: [[key, verdict], ...] }; `merged` maps each key to the
 * { verdict, file } that won (coverage.mjs mergeVerdicts). Returns one entry
 * per batch table that decides any such frame, in table order: { file, frames:
 * [{ key, verdict, shared, sharedFile }] }, where `shared` is the frame's last
 * verdict in a live shared table. A retired table's line, which only ever
 * fills, is no override, nor is a batch line that agrees with the shared one.
 */
export function batchOverrides(tables, merged) {
  const lastShared = new Map();
  for (const t of tables)
    if (!t.tag && !t.retired) for (const [key, verdict] of t.lines) lastShared.set(key, { verdict, file: t.file });
  const byFile = new Map(tables.filter((t) => t.tag).map((t) => [t.file, []]));
  for (const [key, rec] of merged) {
    const frames = byFile.get(rec.file);
    const shared = lastShared.get(key);
    if (frames && shared && shared.verdict !== rec.verdict)
      frames.push({ key, verdict: rec.verdict, shared: shared.verdict, sharedFile: shared.file });
  }
  return [...byFile].filter(([, frames]) => frames.length > 0).map(([file, frames]) => ({ file, frames }));
}
