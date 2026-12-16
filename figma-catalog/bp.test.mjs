// node --test figma-catalog/bp.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBpCell } from "./bp.mjs";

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
