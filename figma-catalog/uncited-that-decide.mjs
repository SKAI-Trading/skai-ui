/*
  A refused `ruled-out` line (one citing no dated ruling) matters only while it
  is the frame's LAST line in its table: a later line on the same frame replaces
  it anyway, refused or not. Measured 2026-12-11: all six lines reported as
  refused were older lines a later line on the same frame had already
  superseded (four by a ruled-out line citing its ruling, two by match and
  partial verdicts), so the report named six refusals that decided nothing.

  Shared by coverage.mjs and apply-verify.mjs so the two reports cannot drift
  apart (both --self-test runs exercise it).

  `lines` is one table's [{ key, uncited }] in file order, where `uncited` marks
  a ruled-out line without its ruling. "Last" is decided by position in the
  list, never by comparing line text, so a refused line repeated word for word
  is reported once. The result is the uncited keys nothing after them replaces.
*/
export function uncitedThatDecide(lines) {
  const last = new Map();
  lines.forEach((l, i) => last.set(l.key, i));
  const seen = new Set();
  const out = [];
  lines.forEach((l, i) => {
    if (l.uncited && last.get(l.key) === i && !seen.has(l.key)) {
      seen.add(l.key);
      out.push(l.key);
    }
  });
  return out;
}
