/**
 * rest-map.js — a Figma REST node tree (GET /v1/files/:key/nodes) as the
 * store's frame spec.
 *
 * REST JSON is a different shape from the Plugin API that use_figma reads.
 * Rather than write the store's short keys a second time, this presents each
 * REST node through the Plugin API fields plugin-builder.js reads, and runs
 * that same specBuilder on it in Node. The keys, the defaults left out, the
 * rounding, the 60 KB split and the hash are therefore the plugin path's by
 * construction. What can still differ is what REST reports differently; each
 * such field is listed in lib/TRANSPORT.md (The REST path).
 *
 * Token names: a style's name comes from the response's own styles map; a
 * variable's name comes from tokens/variables.json, matched by the alias id or
 * by the library key inside it (VariableID:<key>/<n>). A variable tokens/ does
 * not hold is written as its id, as the plugin writes one it cannot resolve.
 */
import { canonicalJson, fnv1a64 } from "./canonical.mjs";
import { specBuilder } from "./plugin-builder.js";

/** Stands in for figma.mixed: a property whose value differs across a node's parts. */
export const MIXED = Symbol("figma.mixed");

/** Children of these are placed, in the Plugin API, relative to the group's own parent. */
const GROUPISH = { GROUP: 1, BOOLEAN_OPERATION: 1 };
/** REST type names that the Plugin API spells differently. */
const TYPE = { REGULAR_POLYGON: "POLYGON" };
/** TypeStyle fields that make a text override a different font, so the range no longer carries the node's text style. */
const FONT_KEYS = ["fontFamily", "fontStyle", "fontWeight", "italic", "fontSize", "lineHeightPx", "lineHeightUnit", "lineHeightPercentFontSize", "letterSpacing", "textCase", "textDecoration"];
const TEXT_BV = ["fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight"];
const NODE_BV = ["opacity", "itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius", ...TEXT_BV];
const CORNER_BV = {
  RECTANGLE_TOP_LEFT_CORNER_RADIUS: "topLeftRadius",
  RECTANGLE_TOP_RIGHT_CORNER_RADIUS: "topRightRadius",
  RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS: "bottomRightRadius",
  RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS: "bottomLeftRadius",
};
const SIDE_BV = { top: "strokeTopWeight", right: "strokeRightWeight", bottom: "strokeBottomWeight", left: "strokeLeftWeight" };
const LAYOUT = [
  "layoutMode",
  "itemSpacing",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "counterAxisAlignItems",
  "primaryAxisAlignItems",
  "layoutWrap",
  "gridRowGap",
  "gridColumnGap",
  "layoutSizingHorizontal",
  "layoutSizingVertical",
  "layoutPositioning",
];

// ── tokens ───────────────────────────────────────────────────────────────────

/**
 * Lookups over tokens/: { variables: <variables.json>, textStyles: <text-styles.json> }.
 * varName(aliasId) is the variable's name or null; textStyle(key, name) is the
 * text style's entry, by key first, then by name when that name is unique.
 */
export function tokenIndex(tokens = {}) {
  const vars = (tokens.variables && tokens.variables.variables) || {};
  const byId = new Map();
  const byKey = new Map();
  for (const k of Object.keys(vars)) {
    const v = vars[k] || {};
    const name = bareName(k, v, vars);
    if (v.id) byId.set(v.id, name);
    if (v.key) byKey.set(v.key, name);
  }
  const ts = tokens.textStyles || {};
  const textByKey = new Map();
  const textByName = new Map();
  const plain = new Map();
  for (const [k, s] of Object.entries(ts)) {
    if (!s || typeof s !== "object") continue;
    if (s.key) textByKey.set(s.key, s);
    textByName.set(k, s);
    const p = k.replace(/ #[0-9a-f]{6}$/, "");
    plain.set(p, (plain.get(p) || []).concat([s]));
  }
  for (const [p, list] of plain) if (list.length === 1 && !textByName.has(p)) textByName.set(p, list[0]);
  return {
    varName(id) {
      if (typeof id !== "string" || !id) return null;
      if (byId.has(id)) return byId.get(id);
      const m = /^VariableID:([^/]+)\//.exec(id);
      return m && byKey.has(m[1]) ? byKey.get(m[1]) : null;
    },
    textStyle(key, name) {
      return (key && textByKey.get(key)) || (name && textByName.get(name)) || null;
    },
  };
}

/** variables.json keys a name shared across collections as <collection>/<name>; a spec cites the bare name. */
function bareName(k, v, vars) {
  const c = v.collection;
  if (!c || !k.startsWith(`${c}/`)) return k;
  const rest = k.slice(c.length + 1);
  for (const o of Object.keys(vars)) {
    if (o === k) continue;
    const oc = vars[o] && vars[o].collection;
    if (o === rest || (oc && o === `${oc}/${rest}`)) return rest;
  }
  return k;
}

// ── paints and effects ───────────────────────────────────────────────────────

const z = (v) => (v === 0 ? 0 : v);

/**
 * The Plugin API's gradientTransform from REST's gradientHandlePositions. The
 * handles are the inverse transform applied to (0, 0.5), (1, 0.5) and (0, 1),
 * so the handles give that inverse and this returns its inverse.
 */
export function gradientTransformOf(h) {
  if (!Array.isArray(h) || h.length < 3 || !h.slice(0, 3).every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))) return undefined;
  const [p0, p1, p2] = h;
  const a = p1.x - p0.x;
  const d = p1.y - p0.y;
  const b = 2 * (p2.x - p0.x);
  const e = 2 * (p2.y - p0.y);
  const c = p0.x - b / 2;
  const f = p0.y - e / 2;
  const det = a * e - b * d;
  if (!det) return undefined;
  return [
    [z(e / det), z(-b / det), z((b * f - e * c) / det)],
    [z(-d / det), z(a / det), z((d * c - a * f) / det)],
  ];
}

/** A REST Paint as the Plugin API's Paint. */
function paint(p) {
  if (!p || typeof p !== "object") return p;
  const op = typeof p.opacity === "number" ? p.opacity : 1;
  const o = { type: p.type, visible: p.visible !== false, opacity: op };
  if (p.boundVariables) o.boundVariables = p.boundVariables;
  if (p.type === "SOLID") {
    // The Plugin API keeps a solid's alpha in the paint's opacity, not its colour.
    const a = p.color && typeof p.color.a === "number" ? p.color.a : 1;
    o.color = p.color;
    o.opacity = op * a;
  } else if (typeof p.type === "string" && p.type.indexOf("GRADIENT_") === 0) {
    o.gradientStops = Array.isArray(p.gradientStops) ? p.gradientStops : [];
    const t = gradientTransformOf(p.gradientHandlePositions);
    if (t) o.gradientTransform = t;
  } else if (p.type === "IMAGE") {
    o.imageHash = p.imageRef || null;
    o.scaleMode = p.scaleMode === "STRETCH" ? "CROP" : p.scaleMode;
  }
  return o;
}

function effect(e) {
  if (!e || typeof e !== "object") return e;
  const o = { type: e.type || (e.offset ? "INNER_SHADOW" : undefined), visible: e.visible !== false };
  if (e.color) o.color = e.color;
  if (e.offset) o.offset = e.offset;
  if (e.radius !== undefined) o.radius = e.radius;
  if (e.spread !== undefined) o.spread = e.spread;
  if (e.boundVariables) o.boundVariables = e.boundVariables;
  return o;
}

/** A node's style id for one kind (fill, stroke, effect, text), read in any case, with or without a trailing s. */
function styleRef(node, kind) {
  const s = node.styles;
  if (!s || typeof s !== "object") return "";
  for (const k of [kind, `${kind}s`, kind.toUpperCase(), `${kind.toUpperCase()}S`]) if (typeof s[k] === "string" && s[k]) return s[k];
  return "";
}

/** REST's boundVariables under the keys the builder reads. */
function boundOf(node) {
  const src = node.boundVariables;
  if (!src || typeof src !== "object") return undefined;
  const o = {};
  for (const k of NODE_BV) if (src[k]) o[k] = src[k];
  const rc = src.rectangleCornerRadii || {};
  for (const [k, to] of Object.entries(CORNER_BV)) if (rc[k] && !o[to]) o[to] = rc[k];
  const sw = src.individualStrokeWeights || {};
  for (const [k, to] of Object.entries(SIDE_BV)) if (sw[k]) o[to] = sw[k];
  const ids = ["top", "right", "bottom", "left"].map((k) => sw[k] && sw[k].id);
  if (ids[0] && ids.every((x) => x === ids[0])) o.strokeWeight = sw.top;
  return Object.keys(o).length ? o : undefined;
}

// ── text ─────────────────────────────────────────────────────────────────────

/** A TypeStyle's line height as the Plugin API's LineHeight. */
function lhOf(st) {
  const u = st.lineHeightUnit;
  if (u === "PIXELS") return { unit: "PIXELS", value: st.lineHeightPx };
  if (u === "FONT_SIZE_%") {
    const v = typeof st.lineHeightPercentFontSize === "number" ? st.lineHeightPercentFontSize : st.fontSize && typeof st.lineHeightPx === "number" ? (st.lineHeightPx / st.fontSize) * 100 : 100;
    return { unit: "PERCENT", value: v };
  }
  return { unit: "AUTO" };
}
const lsOf = (st) => ({ unit: "PIXELS", value: typeof st.letterSpacing === "number" ? st.letterSpacing : 0 });

/** tokens/text-styles.json's lh and ls as the Plugin API's objects. */
const tokLh = (v) => (v === "auto" || v === null || v === undefined ? { unit: "AUTO" } : typeof v === "string" && v.endsWith("%") ? { unit: "PERCENT", value: Number(v.slice(0, -1)) } : { unit: "PIXELS", value: Number(v) });
const tokLs = (v) => (typeof v === "string" && v.endsWith("%") ? { unit: "PERCENT", value: Number(v.slice(0, -1)) } : { unit: "PIXELS", value: Number(v) || 0 });
const px = (o, fs) => (o.unit === "PIXELS" ? o.value : o.unit === "PERCENT" ? (o.value * fs) / 100 : null);
/**
 * A line height the same as the style's: REST names its unit, so a unit other
 * than the style's is an override, as the plugin reads it.
 */
const sameLh = (a, b) => a.unit === b.unit && (a.unit === "AUTO" || (Number.isFinite(a.value) && Number.isFinite(b.value) && Math.abs(a.value - b.value) < 0.01));
/**
 * A letter spacing the same as the style's. REST gives letter spacing in px
 * only, so it is the same when it draws the same at this font size.
 */
function sameLs(a, b, fs) {
  const x = px(a, fs);
  const y = px(b, fs);
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 0.01;
}
function weightIs(eff, fw) {
  if (typeof fw === "number") return eff.fontWeight === fw && !eff.italic;
  const m = /^(\d+) italic$/.exec(String(fw));
  return m ? eff.fontWeight === Number(m[1]) && !!eff.italic : false;
}

/**
 * The text fields the builder reads for one run of characters. A run with a
 * text style gets a style object of its own (keyed by a made-up id the builder
 * only uses to look it up), holding the style's values from tokens/: wherever
 * the run matches its style (font by family and weight, line height by unit
 * and value, letter spacing by px at the run's size), the run is given the
 * style's own value, so the builder leaves that field out exactly as it does
 * for the plugin. A style tokens/ does not hold is taken to carry the run's
 * own values.
 */
function facets(env, eff, styleId, fills, fillStyleId, bv) {
  const fs = eff.fontSize;
  const own = {
    textStyleId: "",
    fontName: { family: eff.fontFamily, style: eff.fontStyle },
    fontSize: fs,
    fontWeight: eff.fontWeight,
    lineHeight: lhOf(eff),
    letterSpacing: lsOf(eff),
    fills,
    fillStyleId: fillStyleId || "",
    textCase: eff.textCase || "ORIGINAL",
    textDecoration: eff.textDecoration || "NONE",
    boundVariables: bv || {},
  };
  if (!styleId) return own;
  const meta = env.styles[styleId];
  if (!meta) {
    own.textStyleId = styleId;
    return own;
  }
  const tok = env.tokens.textStyle(meta.key, meta.name);
  let style;
  if (tok) {
    const sf = { family: tok.ff, style: `w${tok.fw}` };
    style = { name: meta.name, fontName: sf, fontSize: tok.fs, lineHeight: tokLh(tok.lh), letterSpacing: tokLs(tok.ls) };
    if (eff.fontFamily === tok.ff && weightIs(eff, tok.fw)) own.fontName = sf;
    if (sameLh(own.lineHeight, style.lineHeight)) own.lineHeight = style.lineHeight;
    if (sameLs(own.letterSpacing, style.letterSpacing, fs)) own.letterSpacing = style.letterSpacing;
  } else {
    style = { name: meta.name, fontName: own.fontName, fontSize: own.fontSize, lineHeight: own.lineHeight, letterSpacing: own.letterSpacing };
  }
  const id = `${styleId}\u0000${env.synth.size}`;
  env.synth.set(id, style);
  own.textStyleId = id;
  return own;
}

function textBv(...sources) {
  const o = {};
  for (const s of sources) if (s && typeof s === "object") for (const k of TEXT_BV) if (s[k] && !o[k]) o[k] = s[k];
  return o;
}

/** The TXT fields the builder checks for figma.mixed (plugin-builder.js TXT, less boundVariables). */
const TXT_FIELDS = ["textStyleId", "fontName", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "fills", "fillStyleId", "textCase", "textDecoration"];

/**
 * A TEXT node's fields. Runs of characters come from characterStyleOverrides
 * (indexed by UTF-16 code unit) and styleOverrideTable, merged over the node's
 * own style; adjacent runs that read the same are joined, as Figma's
 * getStyledTextSegments joins them.
 */
function textProps(node, env, o) {
  const base = node.style || {};
  const chars = typeof node.characters === "string" ? node.characters : "";
  o.characters = chars;
  o.textAlignHorizontal = base.textAlignHorizontal || "LEFT";
  const styleId = styleRef(node, "text");
  const fillStyle = styleRef(node, "fill");
  const restFills = Array.isArray(node.fills) ? node.fills : [];
  const table = node.styleOverrideTable || {};
  const cso = Array.isArray(node.characterStyleOverrides) ? node.characterStyleOverrides : [];
  const baseBv = textBv(base.boundVariables, node.boundVariables);
  const runOf = (ov) => {
    const entry = ov ? table[ov] || table[String(ov)] || {} : null;
    const changesFont = !!entry && FONT_KEYS.some((k) => k in entry);
    const hasFills = !!entry && Array.isArray(entry.fills);
    return {
      eff: entry ? { ...base, ...entry } : base,
      styleId: changesFont ? "" : styleId,
      fills: hasFills ? entry.fills : restFills,
      fillStyle: hasFills ? "" : fillStyle,
      bv: entry ? textBv(entry.boundVariables) : baseBv,
    };
  };
  const sigOf = (r) => canonicalJson([r.styleId, FONT_KEYS.map((k) => r.eff[k]), r.fills, r.fillStyle, r.bv]);
  const runs = [];
  for (let i = 0; i < chars.length; i++) {
    const r = runOf(cso[i] || 0);
    const sig = sigOf(r);
    const last = runs[runs.length - 1];
    if (last && last.sig === sig) last.end = i + 1;
    else runs.push({ ...r, sig, start: i, end: i + 1 });
  }
  if (!runs.length) runs.push({ ...runOf(0), start: 0, end: 0 });
  const segs = runs.map((r) => ({ c: chars.slice(r.start, r.end), f: facets(env, r.eff, r.styleId, r.fills.map(paint), r.fillStyle, r.bv) }));
  const plain = (f) => ({ ...f, textStyleId: f.textStyleId.split("\u0000")[0] });
  const mixed = segs.length > 1 && TXT_FIELDS.some((k) => segs.some((s) => canonicalJson(plain(s.f)[k]) !== canonicalJson(plain(segs[0].f)[k])));
  if (!mixed) {
    const { boundVariables: tbv, ...rest } = segs[0].f;
    Object.assign(o, rest);
    if (Object.keys(tbv).length) o.boundVariables = { ...(o.boundVariables || {}), ...tbv };
    return;
  }
  for (const k of TXT_FIELDS) o[k] = segs.every((s) => canonicalJson(plain(s.f)[k]) === canonicalJson(plain(segs[0].f)[k])) ? segs[0].f[k] : MIXED;
  o.getStyledTextSegments = (fields) => segs.map((s) => {
    const out = { characters: s.c };
    for (const k of fields) if (k in s.f) out[k] = s.f[k];
    return out;
  });
}

// ── nodes ────────────────────────────────────────────────────────────────────

/**
 * One REST node as the Plugin API node the builder reads. `container` is the
 * absolute box of the nearest ancestor that is not a group: the Plugin API
 * measures x and y from there, and the builder takes a group's own x and y
 * away for its children. REST sends `size` and `relativeTransform` only with
 * geometry=paths, which is not asked for (it adds every vector's path data),
 * so position and size come from absoluteBoundingBox. That equals the plugin's
 * for a layer that is neither rotated nor flipped (lib/TRANSPORT.md lists both).
 */
function adapt(node, env, container, isRoot) {
  const type = TYPE[node.type] || node.type;
  const box = node.absoluteBoundingBox || null;
  const o = { id: node.id, type, name: node.name };
  o.x = !isRoot && box && container ? box.x - container.x : 0;
  o.y = !isRoot && box && container ? box.y - container.y : 0;
  o.width = box ? box.width : 0;
  o.height = box ? box.height : 0;
  o.visible = node.visible !== false;
  o.opacity = typeof node.opacity === "number" ? node.opacity : 1;
  const bv = boundOf(node);
  if (bv) o.boundVariables = bv;
  for (const k of LAYOUT) if (node[k] !== undefined) o[k] = node[k];
  if (typeof node.clipsContent === "boolean") o.clipsContent = node.clipsContent;

  const radii = Array.isArray(node.rectangleCornerRadii) && node.rectangleCornerRadii.length === 4 ? node.rectangleCornerRadii : null;
  const cr = typeof node.cornerRadius === "number" ? node.cornerRadius : 0;
  const corners = radii || [cr, cr, cr, cr];
  o.cornerRadius = radii ? (radii.every((v) => v === radii[0]) ? radii[0] : MIXED) : cr;
  [o.topLeftRadius, o.topRightRadius, o.bottomRightRadius, o.bottomLeftRadius] = corners;

  if (Array.isArray(node.fills)) o.fills = node.fills.map(paint);
  o.fillStyleId = styleRef(node, "fill");
  if (Array.isArray(node.strokes)) o.strokes = node.strokes.map(paint);
  o.strokeStyleId = styleRef(node, "stroke");
  const sides = node.individualStrokeWeights;
  if (sides && typeof sides === "object") {
    const w = [sides.top, sides.right, sides.bottom, sides.left].map((v) => (typeof v === "number" ? v : 0));
    o.strokeWeight = w.every((v) => v === w[0]) ? w[0] : MIXED;
    [o.strokeTopWeight, o.strokeRightWeight, o.strokeBottomWeight, o.strokeLeftWeight] = w;
  } else if (typeof node.strokeWeight === "number") o.strokeWeight = node.strokeWeight;
  if (node.strokeAlign) o.strokeAlign = node.strokeAlign;
  if (Array.isArray(node.effects)) o.effects = node.effects.map(effect);
  o.effectStyleId = styleRef(node, "effect");

  if (type === "TEXT") textProps(node, env, o);
  if (type === "INSTANCE") {
    const comp = env.components[node.componentId];
    const set = comp && comp.componentSetId ? env.componentSets[comp.componentSetId] : null;
    const main = comp ? { key: comp.key, name: comp.name, parent: set ? { type: "COMPONENT_SET", name: set.name } : null } : null;
    o.getMainComponentAsync = async () => main;
    o.componentProperties = node.componentProperties || {};
    o.overrides = Array.isArray(node.overrides) ? node.overrides : [];
  }
  if (Array.isArray(node.children)) {
    const next = isRoot || !GROUPISH[type] ? box : container;
    o.children = node.children.map((k) => adapt(k, env, next, false));
  }
  return o;
}

/**
 * The frame record specBuilder makes ({node, page, name, w, h, hash, parts})
 * for one entry of a nodes response (its document, components, componentSets
 * and styles). `page` is the frame's page name, which a nodes response does not
 * carry; the caller takes it from the catalog.
 */
export async function buildRecord(entry, { tokens = null, page = null, split = null, minCut = null } = {}) {
  if (!entry || !entry.document) throw new Error("the nodes response holds no document for this frame");
  const env = { styles: entry.styles || {}, components: entry.components || {}, componentSets: entry.componentSets || {}, tokens: tokens || tokenIndex({}), synth: new Map() };
  const root = adapt(entry.document, env, null, true);
  root.parent = page ? { type: "PAGE", name: page, parent: null } : null;
  const figma = {
    mixed: MIXED,
    variables: {
      getVariableByIdAsync: async (id) => {
        const name = env.tokens.varName(id);
        return name ? { name } : null;
      },
    },
    getStyleByIdAsync: async (id) => env.synth.get(id) || (env.styles[id] ? { name: env.styles[id].name } : null),
  };
  const B = specBuilder(figma, { canonicalJson, fnv1a64 }, split ? { split, minCut: minCut || 1 } : null);
  return B.record(root);
}

/** A record's parts as the flat item list sync.mjs storeFrame takes, flattened as the extract driver does. */
export function flatItems(rec) {
  const x = [];
  const flat = (t, d) => {
    const o = {};
    for (const k of Object.keys(t)) if (k !== "c") o[k] = t[k];
    o._d = d;
    x.push(o);
    if (t.c) for (const ch of t.c) flat(ch, d + 1);
  };
  for (const p of rec.parts) {
    x.push({ _p: p.node, _h: p.hash });
    flat(p.tree, 0);
  }
  return x;
}

/** A split frame's parts joined back into one tree; a ref with no part is left in place. */
export function joinParts(parts) {
  const byNode = new Map(parts.map((p) => [p.node, p.tree]));
  const join = (t) => {
    if (t && t.ref !== undefined) {
      const sub = byNode.get(t.ref);
      return sub ? join(sub) : t;
    }
    return t && t.c ? { ...t, c: t.c.map(join) } : t;
  };
  return join(parts[0].tree);
}

// ── parity ───────────────────────────────────────────────────────────────────

/** Object fields compared key by key, so a diff names the sub-field (tx.st, l.g, ci.props). */
const DEEP = { l: 1, tx: 1, ci: 1 };

/**
 * Field-by-field differences between two spec trees of one frame, matched by
 * node id: { both, onlyA, onlyB, diffs: [{id, n, field, a, b}], byField }.
 * A child list in another order counts as field `c(order)`.
 */
export function diffSpecs(a, b) {
  const index = (t) => {
    const m = new Map();
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (n.id !== undefined) m.set(n.id, n);
      if (n.c) n.c.forEach(walk);
    };
    walk(t);
    return m;
  };
  const A = index(a);
  const B = index(b);
  const out = { both: 0, onlyA: [], onlyB: [], diffs: [], byField: {} };
  const add = (id, n, field, x, y) => {
    out.diffs.push({ id, n, field, a: x, b: y });
    out.byField[field] = (out.byField[field] || 0) + 1;
  };
  for (const [id, x] of A) {
    const y = B.get(id);
    if (!y) {
      out.onlyA.push(id);
      continue;
    }
    out.both++;
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => k !== "c" && k !== "id").sort();
    for (const k of keys) {
      if (DEEP[k] && x[k] && y[k] && typeof x[k] === "object" && typeof y[k] === "object") {
        for (const s of [...new Set([...Object.keys(x[k]), ...Object.keys(y[k])])].sort()) {
          if (canonicalJson(x[k][s]) !== canonicalJson(y[k][s])) add(id, x.n, `${k}.${s}`, x[k][s], y[k][s]);
        }
      } else if (canonicalJson(x[k]) !== canonicalJson(y[k])) add(id, x.n, k, x[k], y[k]);
    }
    const ka = (x.c || []).map((c) => c.id).filter((i) => B.has(i));
    const kb = (y.c || []).map((c) => c.id).filter((i) => A.has(i));
    if (ka.join("\n") !== kb.join("\n") && ka.length === kb.length && ka.every((i) => kb.includes(i))) add(id, x.n, "c(order)", ka, kb);
  }
  for (const id of B.keys()) if (!A.has(id)) out.onlyB.push(id);
  return out;
}
