// The REST path (figma/rest.mjs, figma/lib/rest-map.js) on hand-built REST fixtures, with a fake fetch and a fake
// clock. Run: node --test figma/test/rest.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as sync from "../sync.mjs";
import * as rest from "../rest.mjs";
import * as ledger from "../lib/ledger.mjs";
import { buildRecord, diffSpecs, gradientTransformOf, joinParts, tokenIndex } from "../lib/rest-map.js";
import { specBuilder } from "../lib/plugin-builder.js";
import { canonicalJson, fnv1a64, treeHash } from "../lib/canonical.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIGMA = path.join(HERE, "..");
const FK = "RESTFIXTUREFILEKEY0000A";
const TOKEN = "figd_TEST-token-value-0123456789";
const LM1 = "2026-12-01T10:00:00Z";
const LM2 = "2026-12-05T10:00:00Z";

// ── fixtures ─────────────────────────────────────────────────────────────────

const alias = (id) => ({ type: "VARIABLE_ALIAS", id });
const rgba = (r, g, b, a = 1) => ({ r, g, b, a });
const box = (x, y, width, height) => ({ x, y, width, height });
const solid = (color, extra = {}) => ({ type: "SOLID", blendMode: "NORMAL", color, ...extra });
const COAL = rgba(0, 0.0863, 0.0824);
const WHITE = rgba(1, 1, 1);
const V_COAL = "VariableID:cccc3333/692:12";

const TOKENS = {
  variables: {
    v: 1,
    variables: {
      "s-3": { id: "VariableID:aaaa1111/692:10", key: "aaaa1111", collection: "Spacing", type: "FLOAT", modes: { "Mode 1": 12 } },
      "s-4": { id: "VariableID:692:11", key: "bbbb2222", collection: "Spacing", type: "FLOAT", modes: { "Mode 1": 16 } },
      "Primary/Green Coal 300": { id: V_COAL, key: "cccc3333", collection: "Primatives", type: "COLOR", modes: { "Mode 1": "#001615" } },
      "font/size/xl": { id: "VariableID:dddd4444/692:13", key: "dddd4444", collection: "Type", type: "FLOAT", modes: { "Mode 1": 20 } },
    },
  },
  textStyles: { "Lg/Paragraph 2 300": { ff: "Manrope", fs: 14, fw: 500, key: "t1key0001", lh: 18, ls: "0%", tc: "ORIGINAL", td: "NONE", remote: true } },
};

const BASE_STYLE = { fontFamily: "Manrope", fontPostScriptName: "Manrope-Medium", fontStyle: "Medium", fontWeight: 500, fontSize: 14, textAlignHorizontal: "LEFT", textAlignVertical: "TOP", letterSpacing: 0, lineHeightPx: 18, lineHeightPercent: 106, lineHeightPercentFontSize: 128.57, lineHeightUnit: "PIXELS" };
const text = (id, name, b, chars, style, extra = {}) => ({ id, type: "TEXT", name, visible: true, blendMode: "PASS_THROUGH", absoluteBoundingBox: b, absoluteRenderBounds: b, strokes: [], effects: [], characters: chars, style, characterStyleOverrides: [], styleOverrideTable: {}, lineTypes: ["NONE"], lineIndentations: [0], ...extra });

/** A frame as GET /v1/files/:key/nodes returns it: auto-layout, styled text, bound variables, a group, instances. */
function restEntry({ title = "Buy Yes" } = {}) {
  const document = {
    id: "10:1",
    type: "FRAME",
    name: "Card",
    visible: true,
    blendMode: "PASS_THROUGH",
    scrollBehavior: "SCROLLS",
    absoluteBoundingBox: box(1000, 2000, 360, 200),
    absoluteRenderBounds: box(1000, 2000, 360, 216),
    layoutMode: "VERTICAL",
    itemSpacing: 12,
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 16,
    paddingBottom: 16,
    counterAxisAlignItems: "CENTER",
    primaryAxisAlignItems: "MIN",
    layoutSizingHorizontal: "FIXED",
    layoutSizingVertical: "HUG",
    cornerRadius: 12,
    clipsContent: true,
    fills: [solid(COAL, { boundVariables: { color: alias(V_COAL) } })],
    strokes: [],
    strokeWeight: 1,
    strokeAlign: "INSIDE",
    effects: [{ type: "DROP_SHADOW", visible: true, color: rgba(0, 0, 0, 0.24), blendMode: "NORMAL", offset: { x: 0, y: 4 }, radius: 12, spread: 0, showShadowBehindNode: false }],
    styles: { effect: "S:fxkey0001,1:2" },
    boundVariables: { itemSpacing: alias("VariableID:aaaa1111/5:1"), paddingTop: alias("VariableID:bbbb2222/5:2") },
    children: [
      text("10:2", "Title", box(1016, 2016, 328, 22), title, { ...BASE_STYLE, textCase: "UPPER", textAlignHorizontal: "CENTER" }, {
        fills: [solid(WHITE, { opacity: 0.64 })],
        styles: { text: "S:t1key0001,1:1" },
        layoutSizingHorizontal: "FILL",
        layoutSizingVertical: "HUG",
        layoutAlign: "STRETCH",
        layoutGrow: 0,
      }),
      text("10:3", "Price", box(1016, 2050, 100, 22), "0.52", { ...BASE_STYLE, fontSize: 16 }, {
        fills: [solid(rgba(0.0196, 0.1765, 0.1765))],
        styles: { text: "S:t1key0001,1:1" },
        layoutSizingHorizontal: "FIXED",
        layoutSizingVertical: "FIXED",
      }),
      text("10:4", "Mixed", box(1016, 2084, 200, 30), "Hello world", BASE_STYLE, {
        fills: [solid(WHITE)],
        styles: { text: "S:t1key0001,1:1" },
        characterStyleOverrides: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1],
        styleOverrideTable: {
          1: {
            fontFamily: "Inter",
            fontPostScriptName: "Inter-Bold",
            fontStyle: "Bold",
            fontWeight: 700,
            fontSize: 20,
            lineHeightUnit: "INTRINSIC_%",
            lineHeightPx: 24.2,
            letterSpacing: 0.5,
            textDecoration: "UNDERLINE",
            fills: [solid(COAL, { boundVariables: { color: alias(V_COAL) } })],
            boundVariables: { fontSize: alias("VariableID:dddd4444/5:4") },
          },
        },
        layoutSizingHorizontal: "FIXED",
        layoutSizingVertical: "FIXED",
      }),
      {
        id: "10:5",
        type: "GROUP",
        name: "Group",
        visible: true,
        opacity: 0.8,
        blendMode: "PASS_THROUGH",
        absoluteBoundingBox: box(1100, 2120, 120, 80),
        layoutPositioning: "ABSOLUTE",
        layoutSizingHorizontal: "FIXED",
        layoutSizingVertical: "FIXED",
        fills: [],
        strokes: [],
        effects: [],
        clipsContent: false,
        children: [
          {
            id: "10:6",
            type: "RECTANGLE",
            name: "Bar",
            visible: true,
            blendMode: "PASS_THROUGH",
            absoluteBoundingBox: box(1110, 2150, 50, 20),
            rectangleCornerRadii: [4, 4, 0, 0],
            cornerSmoothing: 0,
            fills: [
              {
                type: "GRADIENT_LINEAR",
                blendMode: "NORMAL",
                gradientHandlePositions: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }],
                gradientStops: [{ position: 0, color: rgba(1, 0, 0) }, { position: 1, color: rgba(0, 0, 1, 0.5) }],
              },
            ],
            strokes: [solid(rgba(0, 1, 0))],
            strokeWeight: 2,
            strokeAlign: "INSIDE",
            effects: [{ type: "DROP_SHADOW", visible: true, color: rgba(0, 0, 0, 0.25), blendMode: "NORMAL", offset: { x: 0, y: 4 }, radius: 8, spread: 0, showShadowBehindNode: false }],
          },
        ],
      },
      {
        id: "10:10",
        type: "INSTANCE",
        name: "Button",
        visible: true,
        blendMode: "PASS_THROUGH",
        componentId: "C:1",
        absoluteBoundingBox: box(1016, 2160, 120, 40),
        layoutMode: "HORIZONTAL",
        itemSpacing: 8,
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 12,
        paddingBottom: 12,
        primaryAxisAlignItems: "CENTER",
        counterAxisAlignItems: "CENTER",
        layoutSizingHorizontal: "HUG",
        layoutSizingVertical: "HUG",
        cornerRadius: 8,
        clipsContent: false,
        fills: [],
        strokes: [],
        effects: [],
        componentProperties: { "Label#12:0": { type: "TEXT", value: "Buy" }, State: { type: "VARIANT", value: "Default" } },
        overrides: [],
        children: [text("I10:10;1:2", "Label", box(1032, 2172, 88, 16), "Buy", { ...BASE_STYLE, fontFamily: "Inter" }, { fills: [solid(WHITE)] })],
      },
      {
        id: "10:11",
        type: "INSTANCE",
        name: "Button",
        visible: true,
        blendMode: "PASS_THROUGH",
        componentId: "C:1",
        absoluteBoundingBox: box(1200, 2160, 120, 40),
        layoutSizingHorizontal: "FIXED",
        layoutSizingVertical: "FIXED",
        clipsContent: false,
        fills: [],
        strokes: [],
        effects: [],
        componentProperties: { "Label#12:0": { type: "TEXT", value: "Sell" }, State: { type: "VARIANT", value: "Default" } },
        overrides: [{ id: "I10:11;1:2", overriddenFields: ["characters"] }],
        children: [
          text("I10:11;1:2", "Label", box(1216, 2172, 88, 16), "Sell", { fontFamily: "Inter", fontPostScriptName: "Inter-SemiBold", fontStyle: "Semi Bold", fontWeight: 600, fontSize: 14, letterSpacing: 0, lineHeightPx: 16.94, lineHeightUnit: "INTRINSIC_%", textAlignHorizontal: "LEFT" }, { fills: [solid(WHITE)] }),
        ],
      },
    ],
  };
  return {
    document,
    components: { "C:1": { key: "k-button-default", name: "State=Default", description: "", componentSetId: "CS:1", documentationLinks: [], remote: true } },
    componentSets: { "CS:1": { key: "k-button-set", name: "Button", description: "" } },
    schemaVersion: 0,
    styles: {
      "S:t1key0001,1:1": { key: "t1key0001", name: "Lg/Paragraph 2 300", styleType: "TEXT", remote: true, description: "" },
      "S:fxkey0001,1:2": { key: "fxkey0001", name: "Shadow/Card", styleType: "EFFECT", remote: true, description: "" },
    },
  };
}

/** The same design as the Plugin API shows it, for sync.mjs mockFigma. */
function pluginTwin() {
  const pSolid = (c, extra = {}) => ({ type: "SOLID", visible: true, opacity: 1, color: { r: c.r, g: c.g, b: c.b }, ...extra });
  const label = (id, chars, x, y, font) => ({ id, type: "TEXT", name: "Label", x, y, width: 88, height: 16, visible: true, opacity: 1, characters: chars, textStyleId: "", ...font, textCase: "ORIGINAL", textDecoration: "NONE", textAlignHorizontal: "LEFT", fills: [pSolid(WHITE)], fillStyleId: "" });
  const styled = { textStyleId: "S:t1", fontName: { family: "Manrope", style: "Medium" }, fontWeight: 500, lineHeight: { unit: "PIXELS", value: 18 }, letterSpacing: { unit: "PERCENT", value: 0 } };
  const inst = (id, x, y, labelText, more) => ({ id, type: "INSTANCE", name: "Button", x, y, width: 120, height: 40, visible: true, opacity: 1, main: "C:1", componentProperties: { "Label#12:0": { type: "TEXT", value: labelText }, State: { type: "VARIANT", value: "Default" } }, fills: [], strokes: [], effects: [], fillStyleId: "", strokeStyleId: "", effectStyleId: "", clipsContent: false, ...more });
  return {
    name: "Twin",
    variables: { "VariableID:aaaa1111/5:1": "s-3", "VariableID:bbbb2222/5:2": "s-4", [V_COAL]: "Primary/Green Coal 300", "VariableID:dddd4444/5:4": "font/size/xl" },
    styles: {
      "S:t1": { name: "Lg/Paragraph 2 300", type: "TEXT", fontName: { family: "Manrope", style: "Medium" }, fontSize: 14, lineHeight: { unit: "PIXELS", value: 18 }, letterSpacing: { unit: "PERCENT", value: 0 } },
      "S:fx1": { name: "Shadow/Card", type: "EFFECT" },
    },
    components: { "C:1": { key: "k-button-default", name: "State=Default", parent: { type: "COMPONENT_SET", name: "Button" } } },
    pages: [
      {
        id: "1:1",
        name: "✅ Test",
        children: [
          {
            id: "10:1",
            type: "FRAME",
            name: "Card",
            x: 5000,
            y: 300,
            width: 360,
            height: 200,
            visible: true,
            opacity: 1,
            layoutMode: "VERTICAL",
            itemSpacing: 12,
            paddingTop: 16,
            paddingRight: 16,
            paddingBottom: 16,
            paddingLeft: 16,
            primaryAxisAlignItems: "MIN",
            counterAxisAlignItems: "CENTER",
            layoutWrap: "NO_WRAP",
            layoutSizingHorizontal: "FIXED",
            layoutSizingVertical: "HUG",
            cornerRadius: 12,
            topLeftRadius: 12,
            topRightRadius: 12,
            bottomRightRadius: 12,
            bottomLeftRadius: 12,
            clipsContent: true,
            fills: [pSolid(COAL, { boundVariables: { color: alias(V_COAL) } })],
            strokes: [],
            effects: [{ type: "DROP_SHADOW", visible: true, color: rgba(0, 0, 0, 0.24), offset: { x: 0, y: 4 }, radius: 12, spread: 0 }],
            fillStyleId: "",
            strokeStyleId: "",
            effectStyleId: "S:fx1",
            boundVariables: { itemSpacing: alias("VariableID:aaaa1111/5:1"), paddingTop: alias("VariableID:bbbb2222/5:2") },
            children: [
              { id: "10:2", type: "TEXT", name: "Title", x: 16, y: 16, width: 328, height: 22, visible: true, opacity: 1, characters: "Buy Yes", ...styled, fontSize: 14, textCase: "UPPER", textDecoration: "NONE", textAlignHorizontal: "CENTER", fills: [pSolid(WHITE, { opacity: 0.64 })], fillStyleId: "", layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", layoutPositioning: "AUTO" },
              { id: "10:3", type: "TEXT", name: "Price", x: 16, y: 50, width: 100, height: 22, visible: true, opacity: 1, characters: "0.52", ...styled, fontSize: 16, textCase: "ORIGINAL", textDecoration: "NONE", textAlignHorizontal: "LEFT", fills: [pSolid(rgba(0.0196, 0.1765, 0.1765))], fillStyleId: "", layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED" },
              {
                id: "10:4",
                type: "TEXT",
                name: "Mixed",
                x: 16,
                y: 84,
                width: 200,
                height: 30,
                visible: true,
                opacity: 1,
                characters: "Hello world",
                textStyleId: "__MIXED__",
                fontName: "__MIXED__",
                fontSize: "__MIXED__",
                fontWeight: "__MIXED__",
                lineHeight: "__MIXED__",
                letterSpacing: "__MIXED__",
                fills: "__MIXED__",
                fillStyleId: "",
                textCase: "ORIGINAL",
                textDecoration: "__MIXED__",
                textAlignHorizontal: "LEFT",
                layoutSizingHorizontal: "FIXED",
                layoutSizingVertical: "FIXED",
                segments: [
                  { characters: "Hello ", ...styled, fontSize: 14, fills: [pSolid(WHITE)], fillStyleId: "", textCase: "ORIGINAL", textDecoration: "NONE", boundVariables: {} },
                  { characters: "world", textStyleId: "", fontName: { family: "Inter", style: "Bold" }, fontSize: 20, fontWeight: 700, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PIXELS", value: 0.5 }, fills: [pSolid(COAL, { boundVariables: { color: alias(V_COAL) } })], fillStyleId: "", textCase: "ORIGINAL", textDecoration: "UNDERLINE", boundVariables: { fontSize: [alias("VariableID:dddd4444/5:4")] } },
                ],
              },
              {
                id: "10:5",
                type: "GROUP",
                name: "Group",
                x: 100,
                y: 120,
                width: 120,
                height: 80,
                visible: true,
                opacity: 0.8,
                layoutPositioning: "ABSOLUTE",
                layoutSizingHorizontal: "FIXED",
                layoutSizingVertical: "FIXED",
                children: [
                  {
                    id: "10:6",
                    type: "RECTANGLE",
                    name: "Bar",
                    x: 110,
                    y: 150,
                    width: 50,
                    height: 20,
                    visible: true,
                    opacity: 1,
                    cornerRadius: "__MIXED__",
                    topLeftRadius: 4,
                    topRightRadius: 4,
                    bottomRightRadius: 0,
                    bottomLeftRadius: 0,
                    fills: [{ type: "GRADIENT_LINEAR", visible: true, opacity: 1, gradientTransform: [[1, 0, 0], [0, 1, 0]], gradientStops: [{ position: 0, color: rgba(1, 0, 0) }, { position: 1, color: rgba(0, 0, 1, 0.5) }] }],
                    strokes: [pSolid(rgba(0, 1, 0))],
                    strokeWeight: 2,
                    strokeAlign: "INSIDE",
                    effects: [{ type: "DROP_SHADOW", visible: true, color: rgba(0, 0, 0, 0.25), offset: { x: 0, y: 4 }, radius: 8, spread: 0 }],
                    fillStyleId: "",
                    strokeStyleId: "",
                    effectStyleId: "",
                  },
                ],
              },
              inst("10:10", 16, 160, "Buy", {
                layoutMode: "HORIZONTAL",
                itemSpacing: 8,
                paddingTop: 12,
                paddingRight: 16,
                paddingBottom: 12,
                paddingLeft: 16,
                primaryAxisAlignItems: "CENTER",
                counterAxisAlignItems: "CENTER",
                layoutSizingHorizontal: "HUG",
                layoutSizingVertical: "HUG",
                cornerRadius: 8,
                topLeftRadius: 8,
                topRightRadius: 8,
                bottomRightRadius: 8,
                bottomLeftRadius: 8,
                overrides: [],
                children: [label("I10:10;1:2", "Buy", 16, 12, { fontName: { family: "Inter", style: "Medium" }, fontSize: 14, fontWeight: 500, lineHeight: { unit: "PIXELS", value: 18 }, letterSpacing: { unit: "PIXELS", value: 0 } })],
              }),
              inst("10:11", 200, 160, "Sell", {
                layoutSizingHorizontal: "FIXED",
                layoutSizingVertical: "FIXED",
                overrides: [{ id: "I10:11;1:2", overriddenFields: ["characters"] }],
                children: [label("I10:11;1:2", "Sell", 16, 12, { fontName: { family: "Inter", style: "Semi Bold" }, fontSize: 14, fontWeight: 600, lineHeight: { unit: "AUTO" }, letterSpacing: { unit: "PIXELS", value: 0 } })],
              }),
            ],
          },
        ],
      },
    ],
  };
}

/** The frame's spec, checked by hand against SCHEMA.md. */
const EXPECTED = {
  id: "10:1",
  t: "FRAME",
  n: "Card",
  b: [0, 0, 360, 200],
  l: { m: "V", g: "s-3", p: ["s-4", 16, 16, 16], ai: "CENTER", sy: "HUG" },
  r: 12,
  f: ["Primary/Green Coal 300"],
  fx: "Shadow/Card",
  clip: true,
  c: [
    { id: "10:2", t: "TEXT", n: "Title", b: [16, 16, 328, 22], l: { sx: "FILL", sy: "HUG" }, f: ["#FFFFFF@0.64"], tx: { c: "Buy Yes", st: "Lg/Paragraph 2 300", tc: "UPPER", ta: "CENTER" } },
    { id: "10:3", t: "TEXT", n: "Price", b: [16, 50, 100, 22], f: ["#052D2D"], tx: { c: "0.52", st: "Lg/Paragraph 2 300", fs: 16 } },
    {
      id: "10:4",
      t: "TEXT",
      n: "Mixed",
      b: [16, 84, 200, 30],
      tx: {
        c: "Hello world",
        seg: [
          { c: "Hello ", st: "Lg/Paragraph 2 300", f: ["#FFFFFF"] },
          { c: "world", ff: "Inter", fw: 700, fs: "font/size/xl", lh: "auto", ls: 0.5, f: ["Primary/Green Coal 300"], td: "UNDERLINE" },
        ],
      },
    },
    {
      id: "10:5",
      t: "GROUP",
      n: "Group",
      b: [100, 120, 120, 80],
      op: 0.8,
      l: { abs: true },
      c: [
        {
          id: "10:6",
          t: "RECTANGLE",
          n: "Bar",
          b: [10, 30, 50, 20],
          r: [4, 4, 0, 0],
          f: [{ grad: "LINEAR", stops: [[0, "#FF0000"], [1, "#0000FF@0.5"]], angle: 0 }],
          s: ["#00FF00"],
          sw: 2,
          sa: "INSIDE",
          fx: [{ t: "DROP_SHADOW", c: "#000000@0.25", o: [0, 4], r: 8 }],
        },
      ],
    },
    {
      id: "10:10",
      t: "INSTANCE",
      n: "Button",
      b: [16, 160, 120, 40],
      l: { m: "H", g: 8, p: [12, 16, 12, 16], ai: "CENTER", jc: "CENTER", sx: "HUG", sy: "HUG" },
      r: 8,
      ci: { k: "k-button-default", n: "State=Default", set: "Button", props: { Label: "Buy", State: "Default" } },
    },
    {
      id: "10:11",
      t: "INSTANCE",
      n: "Button",
      b: [200, 160, 120, 40],
      ci: { k: "k-button-default", n: "State=Default", set: "Button", props: { Label: "Sell", State: "Default" } },
      c: [{ id: "I10:11;1:2", t: "TEXT", n: "Label", b: [16, 12, 88, 16], f: ["#FFFFFF"], tx: { c: "Sell", ff: "Inter", fw: 600, fs: 14, lh: "auto", ls: 0 } }],
    },
  ],
};

// ── harness ──────────────────────────────────────────────────────────────────

const json = (v) => JSON.parse(JSON.stringify(v));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "figma-rest-test-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));

let n = 0;
/** A store in a temp folder with the fixture tokens, a catalog naming the frame's page, and a fake clock. */
function harness() {
  const dir = path.join(TMP, `s${n++}`);
  fs.mkdirSync(path.join(dir, "tokens"), { recursive: true });
  fs.writeFileSync(path.join(dir, "tokens", "variables.json"), JSON.stringify(TOKENS.variables));
  fs.writeFileSync(path.join(dir, "tokens", "text-styles.json"), JSON.stringify(TOKENS.textStyles));
  const h = { clock: Date.parse("2026-12-12T00:00:00Z"), calls: [], out: [], err: [] };
  h.ctx = sync.context({ figmaDir: dir, catalogDir: path.join(dir, "catalog"), env: {}, now: () => new Date(h.clock) });
  h.ctx._catalog = { registry: { frames: { a: { fileKey: FK, node: "10-1", page: "✅ Test" } } }, frames: [] };
  h.lastModified = LM1;
  h.entry = restEntry();
  /** The fake api.figma.com: a probe (depth=1), the nodes call, the images call. `route` can answer first. */
  h.route = null;
  h.fetch = async (url, init) => {
    h.calls.push({ url, at: h.clock, token: init && init.headers ? init.headers["X-Figma-Token"] : undefined, redirect: init ? init.redirect : undefined });
    const routed = h.route && (await h.route(url, h.calls.length, init));
    if (routed) return routed;
    const u = new URL(url);
    if (u.pathname.startsWith(`/v1/files/${FK}/nodes`)) {
      const ids = u.searchParams.get("ids").split(",");
      const nodes = {};
      for (const id of ids) nodes[id] = id === "10:1" ? (u.searchParams.get("depth") === "1" ? { ...h.entry, document: { ...h.entry.document, children: [] } } : h.entry) : null;
      return reply(200, { name: "Fixture", role: "viewer", lastModified: h.lastModified, editorType: "figma", thumbnailUrl: "", version: "7", nodes });
    }
    return reply(404, { status: 404, err: "Not found" });
  };
  h.deps = { env: { FIGMA_TOKEN: TOKEN }, fetch: (u, i) => h.fetch(u, i), clock: () => h.clock, sleep: async (ms) => void (h.clock += ms), stdout: (s) => h.out.push(s), stderr: (s) => h.err.push(s), ctx: h.ctx };
  h.run = (argv) => rest.main(argv, h.deps);
  h.last = () => JSON.parse(h.out[h.out.length - 1]);
  h.ledger = () => ledger.readLedger(h.ctx.ledgerFile);
  return h;
}
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

async function pluginRecord(doc) {
  const m = sync.mockFigma(doc);
  await m.nodes.get("1:1").loadAsync();
  return specBuilder(m.figma, { canonicalJson, fnv1a64 }, null).record(m.nodes.get("10:1"));
}

// ── mapping ──────────────────────────────────────────────────────────────────

test("a REST frame maps to the hand-checked spec: auto-layout, styled and mixed text, bound variables, a group, instances", async () => {
  const rec = await buildRecord(restEntry(), { tokens: tokenIndex(TOKENS), page: "✅ Test" });
  assert.deepStrictEqual(json(rec.parts[0].tree), EXPECTED);
  assert.equal(rec.parts.length, 1);
  assert.equal(rec.page, "✅ Test");
  assert.equal(rec.hash, treeHash(EXPECTED));
  assert.deepEqual([rec.w, rec.h, rec.name], [360, 200, "Card"]);
});

test("the plugin builder, reading the same design through the Plugin API, makes the same tree and the same hash", async () => {
  const plugin = await pluginRecord(pluginTwin());
  const viaRest = await buildRecord(restEntry(), { tokens: tokenIndex(TOKENS), page: "✅ Test" });
  assert.deepStrictEqual(json(plugin.parts[0].tree), EXPECTED);
  assert.equal(viaRest.hash, plugin.hash);
});

test("nested groups, an image fill, per-side strokes, a polygon, a hidden layer and a line height in another unit match the plugin", async () => {
  const tokens = tokenIndex({ variables: TOKENS.variables, textStyles: { ...TOKENS.textStyles, "Lg/Label -4": { ff: "Manrope", fs: 14, fw: 500, key: "t2key0002", lh: 18, ls: "-4%" } } });
  const shape = (id, type, name, b, extra) => ({ id, type, name, visible: true, blendMode: "PASS_THROUGH", absoluteBoundingBox: b, fills: [], strokes: [], effects: [], ...extra });
  const entry = {
    document: shape("40:1", "FRAME", "Shapes", box(0, 0, 200, 100), {
      clipsContent: false,
      children: [
        shape("40:2", "GROUP", "Outer", box(10, 10, 100, 60), {
          children: [
            shape("40:3", "GROUP", "Inner", box(20, 20, 50, 40), {
              children: [
                shape("40:4", "RECTANGLE", "Photo", box(30, 25, 10, 10), {
                  fills: [{ type: "IMAGE", blendMode: "NORMAL", opacity: 0.5, scaleMode: "STRETCH", imageRef: "abc123", imageTransform: [[1, 0, 0], [0, 1, 0]] }],
                  strokes: [solid(rgba(0, 0, 0))],
                  strokeWeight: 1,
                  individualStrokeWeights: { top: 1, right: 0, bottom: 2, left: 0 },
                  strokeAlign: "INSIDE",
                  boundVariables: { individualStrokeWeights: { top: alias("VariableID:aaaa1111/5:1") } },
                }),
              ],
            }),
          ],
        }),
        shape("40:5", "REGULAR_POLYGON", "Tri", box(150, 10, 20, 20), { fills: [solid(rgba(1, 0, 0))] }),
        text("40:6", "Label", box(10, 80, 100, 16), "Label", { ...BASE_STYLE, lineHeightUnit: "FONT_SIZE_%", lineHeightPercentFontSize: 128.571428, letterSpacing: -0.56 }, { fills: [], styles: { text: "S:t2key0002,1:3" } }),
        shape("40:7", "RECTANGLE", "Hidden", box(0, 0, 5, 5), { visible: false }),
      ],
    }),
    components: {},
    componentSets: {},
    styles: { "S:t2key0002,1:3": { key: "t2key0002", name: "Lg/Label -4", styleType: "TEXT" } },
  };
  const want = {
    id: "40:1",
    t: "FRAME",
    n: "Shapes",
    b: [0, 0, 200, 100],
    c: [
      { id: "40:2", t: "GROUP", n: "Outer", b: [10, 10, 100, 60], c: [{ id: "40:3", t: "GROUP", n: "Inner", b: [10, 10, 50, 40], c: [{ id: "40:4", t: "RECTANGLE", n: "Photo", b: [10, 5, 10, 10], f: [{ img: "abc123", scale: "CROP", op: 0.5 }], s: ["#000000"], sw: ["s-3", 0, 2, 0], sa: "INSIDE" }] }] },
      { id: "40:5", t: "POLYGON", n: "Tri", b: [150, 10, 20, 20], f: ["#FF0000"] },
      { id: "40:6", t: "TEXT", n: "Label", b: [10, 80, 100, 16], tx: { c: "Label", st: "Lg/Label -4", lh: "128.57%" } },
      { id: "40:7", t: "RECTANGLE", n: "Hidden", b: [0, 0, 5, 5], vis: false },
    ],
  };
  const viaRest = await buildRecord(entry, { tokens });
  assert.deepStrictEqual(json(viaRest.parts[0].tree), want);
  const pNode = (id, type, name, x, y, w, h, extra) => ({ id, type, name, x, y, width: w, height: h, visible: true, opacity: 1, ...extra });
  const twin = {
    variables: { "VariableID:aaaa1111/5:1": "s-3" },
    styles: { "S:t2": { name: "Lg/Label -4", fontName: { family: "Manrope", style: "Medium" }, fontSize: 14, lineHeight: { unit: "PIXELS", value: 18 }, letterSpacing: { unit: "PERCENT", value: -4 } } },
    components: {},
    pages: [
      {
        id: "1:1",
        name: "p",
        children: [
          pNode("10:1", "FRAME", "Shapes", 900, 900, 200, 100, {
            fills: [],
            strokes: [],
            clipsContent: false,
            children: [
              pNode("40:2", "GROUP", "Outer", 10, 10, 100, 60, {
                children: [
                  pNode("40:3", "GROUP", "Inner", 20, 20, 50, 40, {
                    children: [
                      pNode("40:4", "RECTANGLE", "Photo", 30, 25, 10, 10, {
                        cornerRadius: 0,
                        fills: [{ type: "IMAGE", visible: true, opacity: 0.5, imageHash: "abc123", scaleMode: "CROP" }],
                        strokes: [{ type: "SOLID", visible: true, opacity: 1, color: { r: 0, g: 0, b: 0 } }],
                        strokeWeight: "__MIXED__",
                        strokeTopWeight: 1,
                        strokeRightWeight: 0,
                        strokeBottomWeight: 2,
                        strokeLeftWeight: 0,
                        strokeAlign: "INSIDE",
                        boundVariables: { strokeTopWeight: alias("VariableID:aaaa1111/5:1") },
                      }),
                    ],
                  }),
                ],
              }),
              pNode("40:5", "POLYGON", "Tri", 150, 10, 20, 20, { cornerRadius: 0, fills: [{ type: "SOLID", visible: true, opacity: 1, color: { r: 1, g: 0, b: 0 } }] }),
              pNode("40:6", "TEXT", "Label", 10, 80, 100, 16, { characters: "Label", textStyleId: "S:t2", fontName: { family: "Manrope", style: "Medium" }, fontSize: 14, fontWeight: 500, lineHeight: { unit: "PERCENT", value: 128.571428 }, letterSpacing: { unit: "PERCENT", value: -4 }, textCase: "ORIGINAL", textDecoration: "NONE", textAlignHorizontal: "LEFT", fills: [], fillStyleId: "" }),
              pNode("40:7", "RECTANGLE", "Hidden", 0, 0, 5, 5, { visible: false, cornerRadius: 0 }),
            ],
          }),
        ],
      },
    ],
  };
  const plugin = await pluginRecord(twin);
  assert.deepStrictEqual(json(plugin.parts[0].tree), { ...want, id: "10:1" });
  const restRoot = json(viaRest.parts[0].tree);
  restRoot.id = "10:1";
  assert.equal(treeHash(restRoot), plugin.hash);
});

test("a variable tokens/ does not hold is written as its id, and a style not in tokens/ keeps the run's own values", async () => {
  const entry = restEntry();
  entry.document.boundVariables.itemSpacing = alias("VariableID:ffff9999/5:9");
  entry.styles["S:t1key0001,1:1"] = { key: "unknownkey", name: "Local/Only", styleType: "TEXT" };
  const rec = await buildRecord(entry, { tokens: tokenIndex(TOKENS) });
  const tree = rec.parts[0].tree;
  assert.equal(tree.l.g, "VariableID:ffff9999/5:9");
  assert.deepEqual(tree.c[0].tx, { c: "Buy Yes", st: "Local/Only", tc: "UPPER", ta: "CENTER" });
  assert.equal(rec.page, null);
});

test("gradient handles become the transform whose angle the builder reads", () => {
  assert.deepEqual(gradientTransformOf([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }]), [[1, 0, 0], [0, 1, 0]]);
  const down = gradientTransformOf([{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 0 }]);
  assert.equal(Math.round((Math.atan2(down[1][0], down[0][0]) * 180) / Math.PI), -90);
  assert.equal(gradientTransformOf([{ x: 0, y: 0 }]), undefined);
});

test("diffSpecs names each field that differs and each node only one side has", () => {
  const b = json(EXPECTED);
  b.c[0].tx.st = "Other";
  b.c[1].f = ["#000000"];
  b.c.pop();
  const d = diffSpecs(EXPECTED, b);
  assert.deepEqual(d.byField, { "tx.st": 1, f: 1 });
  assert.deepEqual(d.onlyA, ["10:11", "I10:11;1:2"]);
  assert.deepEqual(diffSpecs(EXPECTED, json(EXPECTED)).diffs, []);
  assert.deepEqual(json(joinParts([{ node: "1:1", tree: { id: "1:1", c: [{ ref: "1:2", h: "x" }] } }, { node: "1:2", tree: { id: "1:2" } }])), { id: "1:1", c: [{ id: "1:2" }] });
});

// ── rest-fetch ───────────────────────────────────────────────────────────────

test("rest-fetch stores the frame through the store's writer, with src rest and the file's lastModified", async () => {
  const h = harness();
  const code = await h.run(["rest-fetch", "--file", FK, "--nodes", "10-1"]);
  assert.equal(code, 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 1 });
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, new RegExp(`^https://api\\.figma\\.com/v1/files/${FK}/nodes\\?ids=10%3A1$`));
  const e = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(e.src, "rest");
  assert.equal(e.lastModified, LM1);
  assert.equal(e.page, "✅ Test");
  assert.equal(e.path, `store/${FK}/10-1.json`);
  const spec = JSON.parse(fs.readFileSync(path.join(h.ctx.figmaDir, e.path), "utf8"));
  assert.deepEqual([spec.src, spec.lastModified, spec.page, spec.name], ["rest", LM1, "✅ Test", "Card"]);
  assert.deepStrictEqual(spec.tree, EXPECTED);
  const v = sync.verifyStored(h.ctx, `${FK}:10:1`);
  assert.ok(v.index === v.spec && v.spec === v.recomputed, JSON.stringify(v));
  const lines = h.ledger();
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0], nonce: typeof lines[0].nonce }, { at: "2026-12-12T00:00:00.000Z", day: "2026-12-12", kind: "rest", file: FK, calls: 1, frames: 1, nonce: "string", ok: true, note: "nodes" });
});

test("rest-fetch with --frames takes the JSON contract, 5 frames a call, and counts a node Figma lacks as failed", async () => {
  const h = harness();
  const frames = [{ fileKey: FK, node: "10:1" }, ...[2, 3, 4, 5, 6, 7].map((i) => ({ fileKey: FK, node: `20:${i}` }))];
  const file = path.join(h.ctx.figmaDir, "frames.json");
  fs.writeFileSync(file, JSON.stringify(frames));
  const code = await h.run(["rest-fetch", "--frames", file]);
  assert.equal(code, 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 6, calls: 2 });
  assert.deepEqual(h.calls.map((c) => new URL(c.url).searchParams.get("ids").split(",").length), [5, 2]);
  assert.deepEqual(h.ledger().map((l) => l.frames), [5, 2]);
});

test("a --frames entry that is not a frame is counted failed and the rest still run; a file that is not an array is exit 2", async () => {
  const h = harness();
  const file = path.join(h.ctx.figmaDir, "bad.json");
  fs.writeFileSync(file, JSON.stringify([{ fileKey: FK, node: "10:1" }, { fileKey: FK }, null, { fileKey: "short", node: "1:1" }, { fileKey: FK, node: "not-a-node" }, { fileKey: FK, node: "10-1" }]));
  assert.equal(await h.run(["rest-fetch", "--frames", file]), 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 4, calls: 1 });
  assert.equal(h.err.filter((l) => /counted failed$/.test(l)).length, 4);
  const allBad = path.join(h.ctx.figmaDir, "all-bad.json");
  fs.writeFileSync(allBad, JSON.stringify([{ fileKey: FK }]));
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--frames", allBad]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 1, calls: 0 });
  for (const body of ['{"fileKey": "x"}', "not json"]) {
    fs.writeFileSync(file, body);
    assert.equal(await h.run(["rest-fetch", "--frames", file]), 2);
    assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 0, calls: 0 });
  }
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1,bad"]), 2);
  assert.equal(h.calls.length, 0);
});

test("a REST spec whose file lastModified has not moved is skipped after one probe; once it moves, the frame is fetched again", async () => {
  const h = harness();
  await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]);
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 1, failed: 0, calls: 1 });
  assert.match(h.calls[0].url, /depth=1/);
  h.calls.length = 0;
  h.lastModified = LM2;
  h.entry = restEntry({ title: "Buy No" });
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 2 });
  const e = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(e.lastModified, LM2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.ctx.figmaDir, e.path), "utf8")).tree.c[0].tx.c, "Buy No");
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1", "--force"]), 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 1 });
});

test("a plugin-built spec that is not stale is kept with no call; a stale one is fetched", async () => {
  const h = harness();
  const plugin = await pluginRecord(pluginTwin());
  const idx = sync.loadIndex(h.ctx);
  const { flatItems } = await import("../lib/rest-map.js");
  sync.storeFrame(h.ctx, idx, FK, `${FK}:10:1`, { x: flatItems(plugin), H: plugin.hash, pg: plugin.page, n: plugin.name, w: plugin.w, h: plugin.h }, "2026-12-01T00:00:00.000Z");
  sync.writeIndex(h.ctx, idx);
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 1, failed: 0, calls: 0 });
  const idx2 = sync.loadIndex(h.ctx);
  idx2.frames[`${FK}:10:1`].stale = true;
  sync.writeIndex(h.ctx, idx2);
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 1 });
  const e = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(e.stale, undefined);
  assert.equal(e.src, "rest");
});

test("storing a frame over REST ends a use_figma transfer of it that was part-way", async () => {
  const h = harness();
  sync.writeState(h.ctx, { live: {}, partial: { [`${FK}:10:1`]: { enc: "z1", got: 100, Z: 400 } } });
  await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]);
  assert.deepEqual(sync.loadState(h.ctx).partial, {});
});

test("a frame live in Figma with no catalog row takes its page name from coverage.json", async () => {
  const h = harness();
  h.ctx._catalog = { registry: { frames: {} }, coverage: { pages: [{ fileKey: FK, pageId: "1:1", pageName: "Live only page", liveOnly: [{ id: "10-1", name: "Card", type: "FRAME" }] }] }, frames: [] };
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0, h.err.join("\n"));
  const e = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(e.page, "Live only page");
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.ctx.figmaDir, e.path), "utf8")).page, "Live only page");
  h.ctx._catalog = { registry: { frames: { a: { fileKey: FK, node: "10:1", page: "Registry page" } } }, coverage: h.ctx._catalog.coverage, frames: [] };
  assert.equal(rest.pageOf(h.ctx, sync.loadIndex(h.ctx))(`${FK}:10:1`), "Registry page");
});

test("--recheck-rest names every stored REST spec; one whose file moved is marked stale, and stays marked when its fetch fails", async () => {
  const h = harness();
  await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]);
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--recheck-rest"]), 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { fetched: 0, skipped: 1, failed: 0, calls: 1 });
  assert.match(h.calls[0].url, /depth=1/);
  h.calls.length = 0;
  h.lastModified = LM2;
  h.route = (url) => (new URL(url).searchParams.get("depth") === "1" ? null : reply(500, { status: 500, err: "boom" }));
  assert.equal(await h.run(["rest-fetch", "--recheck-rest", "--rate", "600"]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 1, calls: 1 + rest.MAX_RETRIES + 1 });
  const e = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(e.stale, true);
  assert.equal(e.lastModified, LM1);
  h.route = null;
  h.entry = restEntry({ title: "Buy No" });
  assert.equal(await h.run(["rest-fetch", "--recheck-rest"]), 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 1 });
  const after = sync.loadIndex(h.ctx).frames[`${FK}:10:1`];
  assert.equal(after.stale, undefined);
  assert.equal(after.lastModified, LM2);
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "20:1", "--recheck-rest"]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 1, failed: 1, calls: 2 });
});

// ── pacing and errors ────────────────────────────────────────────────────────

/** A bare client over a fake fetch answering from a list, recording each request's time. */
function paced(statuses, opts = {}) {
  let clock = 0;
  const at = [];
  const seen = [];
  const fetch = async () => {
    at.push(clock);
    const s = statuses.shift() || { status: 200 };
    if (s.raw !== undefined) return new Response(s.raw, { status: s.status });
    return reply(s.status, s.body || { ok: true }, s.headers || {});
  };
  const client = rest.restClient({ token: TOKEN, fetch, now: () => clock, sleep: async (ms) => void (clock += ms), onCall: (r) => seen.push(r), ...opts });
  return { client, at, seen, clock: () => clock };
}

test("pacing: 10 calls a minute by default, one every 6 s; --rate raises it and --burst lets a few go at once", async () => {
  const a = paced([]);
  for (let i = 0; i < 5; i++) await a.client.get("/v1/x", "x");
  assert.deepEqual(a.at, [0, 6000, 12000, 18000, 24000]);
  const b = paced([], { rate: 30 });
  for (let i = 0; i < 4; i++) await b.client.get("/v1/x", "x");
  assert.deepEqual(b.at, [0, 2000, 4000, 6000]);
  const c = paced([], { burst: 3 });
  for (let i = 0; i < 5; i++) await c.client.get("/v1/x", "x");
  assert.deepEqual(c.at, [0, 0, 0, 6000, 12000]);
});

test("a 429 waits the Retry-After it carries, then the call goes again", async () => {
  const p = paced([{ status: 429, headers: { "retry-after": "17", "x-figma-rate-limit-type": "high", "x-figma-plan-tier": "pro" } }, { status: 200 }]);
  const body = await p.client.get("/v1/x", "x");
  assert.deepEqual(body, { ok: true });
  assert.deepEqual(p.at, [0, 17000]);
  assert.deepEqual(p.seen, [{ status: 429, ok: false }, { status: 200, ok: true }]);
});

test("a 429 with no Retry-After, or an empty one, waits 60 s and doubles each time, and stops once that passes --max-wait", async () => {
  const p = paced([{ status: 429, headers: { "x-figma-rate-limit-type": "high" } }, { status: 429, headers: { "retry-after": " ", "x-figma-rate-limit-type": "high" } }, { status: 200 }]);
  assert.deepEqual(await p.client.get("/v1/x", "x"), { ok: true });
  assert.deepEqual(p.at, [0, 60000, 180000]);
  const q = paced(Array.from({ length: 10 }, () => ({ status: 429, headers: { "x-figma-rate-limit-type": "high" } })));
  await assert.rejects(q.client.get("/v1/x", "x"), (e) => e instanceof rest.RateLimitStop && /asked for 960 s/.test(e.message));
  assert.deepEqual(q.at, [0, 60000, 180000, 420000, 900000]);
});

test("a 429 for a low-limit seat, or one asking past --max-wait, stops the run with exit 5", async () => {
  const low = paced([{ status: 429, headers: { "retry-after": "86400", "x-figma-rate-limit-type": "low" } }]);
  await assert.rejects(low.client.get("/v1/x", "x"), (e) => e instanceof rest.RateLimitStop && /low/.test(e.message));
  assert.equal(low.at.length, 1);
  const h = harness();
  h.route = () => reply(429, { status: 429, err: "Rate limit exceeded" }, { "retry-after": "3600", "x-figma-rate-limit-type": "high" });
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1", "--max-wait", "600"]), 5);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 1, calls: 1 });
  assert.equal(h.err.filter((l) => /429/.test(l)).length, 1);
});

test("a 5xx backs off 2 s, then 4 s, before the call goes again", async () => {
  const p = paced([{ status: 500 }, { status: 502 }, { status: 200 }], { rate: 600 });
  await p.client.get("/v1/x", "x");
  assert.deepEqual(p.at, [0, 2000, 6000]);
  const q = paced(Array.from({ length: 6 }, () => ({ status: 503 })), { rate: 600 });
  await assert.rejects(q.client.get("/v1/x", "x"), (e) => e instanceof rest.HttpError && e.status === 503);
  assert.equal(q.at.length, rest.MAX_RETRIES + 1);
  const r = paced([{ status: 200, raw: '{"nodes": {"10:1": ' }, { status: 200 }], { rate: 600 });
  assert.deepEqual(await r.client.get("/v1/x", "x"), { ok: true });
  assert.deepEqual(r.at, [0, 2000]);
  assert.deepEqual(r.seen, [{ status: 200, ok: false }, { status: 200, ok: true }]);
});

test("a nodes call that outlasts its retries is asked for again one frame a call, so one heavy frame fails alone", async () => {
  const h = harness();
  h.route = (url) => {
    const ids = new URL(url).searchParams.get("ids");
    return ids === "10%3A1" || ids === "10:1" ? null : reply(504, { status: 504, err: "timeout" });
  };
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1,20:2", "--rate", "600"]), 0, h.err.join("\n"));
  const tries = rest.MAX_RETRIES + 1;
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 1, calls: tries + 1 + tries });
  assert.deepEqual([...new Set(h.calls.map((c) => new URL(c.url).searchParams.get("ids")))], ["10:1,20:2", "10:1", "20:2"]);
  assert.equal(sync.loadIndex(h.ctx).frames[`${FK}:10:1`].src, "rest");
});

test("after 3 calls in a row fail past their retries the run stops with exit 6, still printing the summary", async () => {
  const h = harness();
  h.route = () => reply(503, { status: 503, err: "unavailable" });
  const nodes = Array.from({ length: 10 }, (_, i) => `20:${i + 1}`).join(",");
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", nodes]), 6);
  const tries = rest.MAX_RETRIES + 1;
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 10, calls: rest.BREAKER * tries });
  assert.equal(h.err.filter((l) => /unreachable/.test(l)).length, 1);
  assert.ok(h.clock - Date.parse("2026-12-12T00:00:00Z") < 5 * 60000, `stopped after ${(h.clock - Date.parse("2026-12-12T00:00:00Z")) / 1000} s`);
  // A call that succeeds in between starts the count again.
  const ok = harness();
  ok.route = (url) => (new URL(url).searchParams.get("ids") === "10:1" ? null : reply(503, {}));
  assert.equal(await ok.run(["rest-fetch", "--file", FK, "--nodes", "20:2,20:3,10:1,20:4,20:5", "--per-call", "1"]), 0, ok.err.join("\n"));
  assert.deepEqual(ok.last(), { fetched: 1, skipped: 0, failed: 4, calls: 4 * tries + 1 });
});

test("a redirect is not followed, so the token never reaches another host", async () => {
  const h = harness();
  h.route = async (url, _n, init) => {
    if (new URL(url).hostname !== "api.figma.com") return reply(200, { nodes: {} });
    if (init && (init.redirect === "manual" || init.redirect === "error")) return new Response(null, { status: 302, headers: { location: "https://elsewhere.example/steal" } });
    // What fetch does by default: follows the redirect, X-Figma-Token and all.
    return h.fetch("https://elsewhere.example/steal", init);
  };
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 1, calls: 1 });
  assert.deepEqual(h.calls.map((c) => [new URL(c.url).hostname, c.redirect]), [["api.figma.com", "manual"]]);
  assert.match(h.ledger()[0].note, /http 302/);
});

test("a 403 stops the run at once with one line and exit 3, and the frames not reached count as failed", async () => {
  const h = harness();
  h.route = () => reply(403, { status: 403, err: "Invalid token" });
  const code = await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1,10:2,10:3"]);
  assert.equal(code, 3);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 3, calls: 1 });
  const lines = h.err.filter((l) => /403/.test(l));
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes("\n"));
  assert.equal(h.ledger()[0].ok, false);
});

test("a 404 for the file fails its frames and makes no more calls for that file", async () => {
  const h = harness();
  const other = "OTHERFIXTUREFILEKEY0000";
  const code = await h.run(["rest-fetch", "--file", other, "--nodes", "1:1,1:2,1:3,1:4,1:5,1:6"]);
  assert.equal(code, 0);
  assert.deepEqual(h.last(), { fetched: 0, skipped: 0, failed: 6, calls: 1 });
});

test("FIGMA_TOKEN missing exits 4 before any call, from rest.mjs and from sync.mjs", () => {
  const env = { ...process.env };
  delete env.FIGMA_TOKEN;
  for (const argv of [[path.join(FIGMA, "rest.mjs"), "rest-fetch", "--file", FK, "--nodes", "10:1"], [path.join(FIGMA, "sync.mjs"), "rest-fetch", "--file", FK, "--nodes", "10:1"]]) {
    const r = spawnSync(process.execPath, argv, { env, encoding: "utf8", timeout: 60000 });
    assert.equal(r.status, 4, r.stderr);
    const out = r.stdout.trim().split(/\r?\n/);
    assert.deepEqual(JSON.parse(out[out.length - 1]), { fetched: 0, skipped: 0, failed: 0, calls: 0 });
    assert.match(r.stderr, /FIGMA_TOKEN is not set/);
  }
});

test("the token goes only to api.figma.com in X-Figma-Token, and never into output, the ledger or the store", async () => {
  const h = harness();
  h.route = (url) => {
    if (url.includes("ids=10%3A2")) throw new Error(`Headers.append: "${TOKEN}" is an invalid header value`);
    return null;
  };
  const code = await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1,10:2", "--per-call", "1", "--rate", "600"]);
  assert.equal(code, 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 1, calls: 1 + rest.MAX_RETRIES + 1 });
  assert.ok(h.err.some((l) => l.includes("[FIGMA_TOKEN]")), h.err.join("\n"));
  assert.ok(h.calls.every((c) => c.token === TOKEN && c.url.startsWith("https://api.figma.com/")));
  const everything = [...h.out, ...h.err, fs.readFileSync(h.ctx.ledgerFile, "utf8"), ...walk(h.ctx.storeDir).map((f) => fs.readFileSync(f, "utf8"))].join("\n");
  assert.ok(!everything.includes(TOKEN));
  assert.equal(await rest.main(["rest-fetch", "--file", FK, "--nodes", "10:1"], { ...h.deps, env: { FIGMA_TOKEN: "has a space" } }), 4);
});

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

// ── the store's other passes ─────────────────────────────────────────────────

let hashNonce = 0;
/** One hash-ingest pass over the fixture file: {node: live plugin hash}. */
function hashPass(h, frames, missing = []) {
  const result = { v: 1, kind: "hash", file: FK, nonce: `n-hash-rest-${hashNonce++}`, frames, missing, errors: {}, rest: [] };
  result.sum = fnv1a64(canonicalJson(result));
  return sync.hashIngest(h.ctx, result);
}

test("the hash pass never compares a REST spec's hash with the plugin's, but marks it stale once the live plugin hash moves", async () => {
  const h = harness();
  await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]);
  const idx = sync.loadIndex(h.ctx);
  idx.frames[`${FK}:30:1`] = { page: "p", name: "plugin", w: 1, h: 1, hash: "0000000000000000", syncedAt: "x", bytes: 1, path: `store/${FK}/30-1.json` };
  sync.writeIndex(h.ctx, idx);
  const key = `${FK}:10:1`;
  assert.equal(sync.loadIndex(h.ctx).frames[key].liveBase, undefined, "no live hash was on record when it was stored");
  // The first pass after the REST build takes its live hash as the base; the REST hash differs and is not compared.
  const r1 = hashPass(h, { "10:1": "1111111111111111", "30:1": "2222222222222222" });
  assert.equal(r1.restSpecs, 1);
  assert.deepEqual(r1.stale, [`${FK}:30:1`]);
  let e = sync.loadIndex(h.ctx).frames[key];
  assert.equal(e.stale, undefined);
  assert.equal(e.liveBase, "1111111111111111");
  const r2 = hashPass(h, { "10:1": "1111111111111111" });
  assert.deepEqual([r2.fresh, r2.stale], [1, []]);
  // The design moved between two passes: the REST spec is stale, and extract-script plans it.
  const r3 = hashPass(h, { "10:1": "3333333333333333" });
  assert.deepEqual(r3.stale, [key]);
  e = sync.loadIndex(h.ctx).frames[key];
  assert.equal(e.stale, true);
  const tracked = [{ key, fileKey: FK, node: "10:1", pageId: "1:1", order: 0 }];
  const plan = (await import("../lib/pack.mjs")).planExtract({ frames: tracked, index: sync.loadIndex(h.ctx), state: sync.loadState(h.ctx), rank: () => 0 });
  assert.deepEqual(plan && plan.keys, [key]);
  // rest-fetch fetches a stale spec, and takes the live hash now on record as the new base.
  h.calls.length = 0;
  assert.equal(await h.run(["rest-fetch", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { fetched: 1, skipped: 0, failed: 0, calls: 1 });
  e = sync.loadIndex(h.ctx).frames[key];
  assert.deepEqual([e.stale, e.liveBase], [undefined, "3333333333333333"]);
  assert.deepEqual(hashPass(h, { "10:1": "3333333333333333" }).stale, []);
  assert.deepEqual(hashPass(h, { "10:1": "4444444444444444" }).stale, [key]);
  // A live hash equal to the REST spec's own hash is fresh outright; a node gone from Figma is stale.
  assert.deepEqual(hashPass(h, { "10:1": e.hash }).stale, []);
  assert.equal(sync.loadIndex(h.ctx).frames[key].stale, undefined);
  hashPass(h, {}, ["10:1"]);
  assert.equal(sync.loadIndex(h.ctx).frames[key].stale, true);
});

test("REST calls are in the ledger but do not count against the daily use_figma budget", () => {
  const lines = [
    { day: "2026-12-12", kind: "rest", calls: 1 },
    { day: "2026-12-12", kind: "rest", calls: 1 },
    { day: "2026-12-12", kind: "extract", calls: 1 },
  ];
  assert.equal(ledger.callsOn(lines, "2026-12-12"), 1);
});

// ── rest-render ──────────────────────────────────────────────────────────────

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fake png body")]);

test("rest-render saves each PNG under store/<fileKey>/png/, sends no token to the image host, and skips an unchanged render", async () => {
  const h = harness();
  const downloads = [];
  h.route = (url) => {
    const u = new URL(url);
    if (u.pathname === `/v1/images/${FK}`) {
      assert.equal(u.searchParams.get("format"), "png");
      assert.equal(u.searchParams.get("scale"), "1");
      return reply(200, { err: null, images: Object.fromEntries(u.searchParams.get("ids").split(",").map((id) => [id, id === "10:1" ? "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/abc" : null])) });
    }
    if (u.hostname.endsWith("amazonaws.com")) {
      downloads.push(h.calls[h.calls.length - 1]);
      return new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    }
    return null;
  };
  assert.equal(await h.run(["rest-render", "--file", FK, "--nodes", "10:1,10:2"]), 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { rendered: 1, skipped: 0, failed: 1, calls: 2 });
  const dir = path.join(h.ctx.storeDir, FK, "png");
  assert.deepEqual(fs.readFileSync(path.join(dir, "10-1.png")), PNG);
  assert.match(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), /^\*$/m);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].token, undefined);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).frames["10:1"].lastModified, LM1);
  h.calls.length = 0;
  assert.equal(await h.run(["rest-render", "--file", FK, "--nodes", "10:1"]), 0);
  assert.deepEqual(h.last(), { rendered: 0, skipped: 1, failed: 0, calls: 1 });
});

// ── rest-parity ──────────────────────────────────────────────────────────────

test("rest-parity writes nothing to the store, finds the twin clean, and names the field that differs", async () => {
  const h = harness();
  const plugin = await pluginRecord(pluginTwin());
  const idx = sync.loadIndex(h.ctx);
  const { flatItems } = await import("../lib/rest-map.js");
  sync.storeFrame(h.ctx, idx, FK, `${FK}:10:1`, { x: flatItems(plugin), H: plugin.hash, pg: plugin.page, n: plugin.name, w: plugin.w, h: plugin.h }, "2026-12-01T00:00:00.000Z");
  sync.writeIndex(h.ctx, idx);
  const before = walk(h.ctx.storeDir).map((f) => [f, fs.readFileSync(f, "utf8")]);
  const out = path.join(TMP, `parity-${n}.json`);
  assert.equal(await h.run(["rest-parity", "--sample", "10", "--out", out]), 0, h.err.join("\n"));
  assert.deepEqual(h.last(), { compared: 1, clean: 1, differing: 0, noPluginSpec: 0, failed: 0, calls: 1 });
  assert.equal(JSON.parse(fs.readFileSync(out, "utf8")).frames[0].hash.equal, true);
  h.entry = restEntry({ title: "Buy No" });
  const md = path.join(TMP, `parity-${n}.md`);
  assert.equal(await h.run(["rest-parity", "--file", FK, "--nodes", "10:1,10:9", "--out", md]), 0);
  assert.deepEqual(h.last(), { compared: 1, clean: 0, differing: 1, noPluginSpec: 0, failed: 1, calls: 1 });
  assert.match(fs.readFileSync(md, "utf8"), /\| 10:2 \| "Title" \| tx\.c \| "Buy Yes" \| "Buy No" \|/);
  assert.deepEqual(walk(h.ctx.storeDir).map((f) => [f, fs.readFileSync(f, "utf8")]), before);
  assert.equal(fs.existsSync(h.ctx.ledgerFile), false, "rest-parity counts its calls in its summary, not in the ledger");
  assert.equal(await h.run(["rest-parity", "--file", FK, "--nodes", "10:1"]), 2);
});
