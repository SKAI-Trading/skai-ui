// node --test figma-catalog/bp.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { bpKeyOfPx, parseBpCell } from "./bp.mjs";

test("a lone dash reads as an empty cell: all unknown, no error, not present", () => {
  for (const cell of ["-", " - ", ""]) {
    const r = parseBpCell(cell);
    assert.deepEqual(r.errors, [], JSON.stringify(cell));
    assert.equal(r.present, false, JSON.stringify(cell));
    assert.ok(Object.values(r.verdicts).every((v) => v === "unknown"), JSON.stringify(cell));
  }
});

test("a dash among real tokens is still an error, so a typo never reads as unknown", () => {
  assert.deepEqual(parseBpCell("1440=done -").errors, ['token "-" is not <width>=<verdict>']);
  assert.deepEqual(parseBpCell("--").errors, ['token "--" is not <width>=<verdict>']);
});

test("a measured cell still parses, by pixel width and with provenance", () => {
  const r = parseBpCell("1440=done 768=partial @2026-12-16/wallet-boards-match");
  assert.deepEqual(r.errors, []);
  assert.equal(r.verdicts.desktop, "done");
  assert.equal(r.verdicts.tablet, "partial");
  assert.equal(r.at, "2026-12-16");
  assert.equal(r.source, "wallet-boards-match");
});

test("a board's own pixel width is read by its band, so a 343, 737 or 1318 board never freezes the catalog", () => {
  assert.deepEqual(parseBpCell("737=partial @2026-12-13/HQ-1883").verdicts, { desktop: "unknown", tablet: "partial", mobile: "unknown" });
  assert.deepEqual(parseBpCell("343=partial 1318=done").verdicts, { desktop: "done", tablet: "unknown", mobile: "partial" });
  assert.deepEqual(parseBpCell("479=done 1023=broken 1024=renders").verdicts, { desktop: "renders", tablet: "broken", mobile: "done" });
  // Two widths in one band are one breakpoint given twice, which is still an error.
  assert.deepEqual(parseBpCell("708=partial 737=partial").errors, ['width "tablet" given twice']);
  assert.deepEqual([bpKeyOfPx("479"), bpKeyOfPx("480"), bpKeyOfPx("1023"), bpKeyOfPx("1024"), bpKeyOfPx("0"), bpKeyOfPx("x1"), bpKeyOfPx("12.5")],
    ["mobile", "tablet", "tablet", "desktop", null, null, null]);
  // A word that is no width is still refused, as before.
  assert.deepEqual(parseBpCell("wide=done").errors, ['unknown width "wide" (want desktop | tablet | mobile)']);
});
