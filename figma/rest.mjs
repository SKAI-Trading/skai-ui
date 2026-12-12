#!/usr/bin/env node
/**
 * rest.mjs — the design store's REST path: frame specs and reference renders
 * read from Figma's REST API with a personal access token, beside the
 * use_figma path in sync.mjs. lib/TRANSPORT.md (The REST path) is the guide.
 *
 *   rest-fetch  (--frames <json> | --file <key> --nodes a,b) [--recheck-rest]
 *       GET /v1/files/<key>/nodes, 5 frames a call; each frame built by
 *       lib/rest-map.js and stored through sync.mjs's own writer, with
 *       src "rest" and the file's lastModified. --recheck-rest also names
 *       every REST-built spec already stored, so each file's lastModified is
 *       read once and the REST specs of a file that moved are fetched again.
 *   rest-render (--frames <json> | --file <key> --nodes a,b) [--scale S]
 *       GET /v1/images/<key>, 20 frames a call, PNGs saved under
 *       store/<fileKey>/png/ (a local cache that git ignores).
 *   rest-parity (--frames <json> | --file <key> --nodes a,b | --sample N) --out <file>
 *       fetches the frames into memory, writes nothing to the store or the
 *       ledger, and diffs each field by field against the plugin-built spec
 *       already stored.
 *
 * --frames names a JSON file holding [{"fileKey": "...", "node": "123:456"}, ...].
 * An entry in it that is not a frame is reported on stderr and counted failed;
 * the others still run.
 * Pacing: --rate N calls a minute (default 10), --burst N (default 1),
 * --per-call N frames a nodes call (default 5), --max-wait S seconds a 429 may
 * ask for before the run stops instead (default 900). --force fetches or
 * renders a frame the skip rules would skip.
 *
 * The token is read from FIGMA_TOKEN only. It is sent in the X-Figma-Token
 * header to api.figma.com and nowhere else: redirects are not followed, since
 * fetch would carry a custom header on to another host. It is never printed,
 * logged or written; any text this prints passes through a filter that blanks it.
 *
 * Output: progress on stderr; the last stdout line is one JSON object, for
 * rest-fetch {"fetched":n,"skipped":n,"failed":n,"calls":n}.
 * Exit: 0 done (failed frames are counted, not fatal) · 1 error · 2 usage ·
 * 3 Figma answered 403 · 4 FIGMA_TOKEN missing · 5 stopped on a 429 it would
 * not wait out (a View or Collab seat, or Retry-After past --max-wait) ·
 * 6 stopped after 3 calls in a row failed past their retries (Figma unreachable).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as sync from "./sync.mjs";
import * as ledger from "./lib/ledger.mjs";
import * as pack from "./lib/pack.mjs";
import { buildRecord, diffSpecs, flatItems, joinParts, tokenIndex } from "./lib/rest-map.js";

export const API = "https://api.figma.com";
export const NODES_PER_CALL = 5;
export const IMAGES_PER_CALL = 20;
export const DEFAULT_RATE = 10;
export const DEFAULT_MAX_WAIT_S = 900;
/** Retries of a call that failed with a 5xx or a network error; waits 2, 4, 8, 16, 32 s. */
export const MAX_RETRIES = 5;
/** 429s in a row on one call before the run stops. */
export const MAX_RATE_RETRIES = 6;
/** Calls in a row that fail past their retries (5xx, network) before the run stops with exit 6. */
export const BREAKER = 3;
export const EXIT = { ok: 0, error: 1, usage: 2, forbidden: 3, noToken: 4, rateLimited: 5, unreachable: 6 };

const FILE_KEY = /^[0-9A-Za-z]{22,128}$/;
const NODE_ID = /^I?\d+:\d+(;\d+:\d+)*$/;

export class UsageError extends Error {}
export class ForbiddenError extends Error {}
export class RateLimitStop extends Error {}
export class UnreachableStop extends Error {}
/** A call that failed; `transient` when it was a 5xx, a network error or a broken body that outlasted its retries. */
export class HttpError extends Error {
  constructor(message, status, transient = false) {
    super(message);
    this.status = status;
    this.transient = transient;
  }
}

// ── pacing ───────────────────────────────────────────────────────────────────

/**
 * A token bucket of `burst` tokens refilled at `rate` a minute, kept as the
 * time the next token is due (GCRA), so the waits are whole milliseconds on
 * any clock. take() resolves when a call may go; hold(t) lets none go before t.
 */
export function tokenBucket({ rate = DEFAULT_RATE, burst = 1, now, sleep }) {
  const interval = 60000 / rate;
  let tat = now();
  return {
    interval,
    async take() {
      let t = now();
      const earliest = tat - (burst - 1) * interval;
      if (t < earliest) {
        await sleep(Math.ceil(earliest - t));
        t = now();
      }
      tat = Math.max(tat, t) + interval;
    },
    hold(t) {
      tat = Math.max(tat, t);
    },
  };
}

/**
 * GET against api.figma.com, paced by the bucket. A 429 waits Retry-After
 * seconds, or 60 s doubling each time when it carries none (and stops when
 * that is past maxWaitMs, or when X-Figma-Rate-Limit-Type says the seat is a
 * low-limit one); a 5xx or a network error backs off 2, 4, 8, 16, 32 s; a 403
 * throws ForbiddenError at once. A redirect is not followed (fetch would send
 * X-Figma-Token on to the other host) and fails the call. onCall({status, ok})
 * runs after every request, before its body is used.
 */
export function restClient({ token, fetch, now, sleep, rate = DEFAULT_RATE, burst = 1, maxWaitMs = DEFAULT_MAX_WAIT_S * 1000, onCall = () => {} }) {
  const bucket = tokenBucket({ rate, burst, now, sleep });
  const errText = async (res) => {
    try {
      const j = await res.json();
      return j && (j.err || j.message) ? String(j.err || j.message).slice(0, 200) : "";
    } catch {
      return "";
    }
  };
  return {
    bucket,
    async get(url, what) {
      let fails = 0;
      let limits = 0;
      for (;;) {
        await bucket.take();
        let res = null;
        let status = 0;
        let netErr = null;
        try {
          res = await fetch(API + url, { headers: { "X-Figma-Token": token }, redirect: "manual" });
          status = res.status;
        } catch (e) {
          netErr = e;
        }
        // A 200 whose body does not arrive whole is retried like a 5xx.
        let body;
        let bodyErr = null;
        if (status === 200) {
          try {
            body = await res.json();
          } catch (e) {
            bodyErr = e;
          }
        }
        onCall({ status, ok: status === 200 && !bodyErr });
        if (status === 200 && !bodyErr) return body;
        if (res && (res.type === "opaqueredirect" || (status >= 300 && status < 400))) {
          throw new HttpError(`Figma answered ${status || "a redirect"} to ${what}; redirects are not followed, so the token goes to api.figma.com only`, status);
        }
        if (status === 403) {
          const why = await errText(res);
          throw new ForbiddenError(`Figma answered 403 to ${what}${why ? ` (${why})` : ""}: the token is invalid, expired, or cannot read this file (it needs file_content:read). Stopping.`);
        }
        if (status === 429) {
          const type = (res.headers.get("x-figma-rate-limit-type") || "").toLowerCase();
          // Headers.get gives null for a missing header, and Number(null) and Number("") are 0, so read the raw text.
          const raw = res.headers.get("retry-after");
          const ra = raw === null || raw.trim() === "" ? NaN : Number(raw);
          if (type === "low") {
            throw new RateLimitStop(`Figma answered 429 to ${what} with X-Figma-Rate-Limit-Type low: this seat (View or Collab) allows about 20 such calls a month, so the REST path cannot run. Stopping.`);
          }
          const waitMs = Number.isFinite(ra) && ra >= 0 ? ra * 1000 : 60000 * 2 ** limits;
          limits++;
          if (waitMs > maxWaitMs || limits > MAX_RATE_RETRIES) {
            throw new RateLimitStop(`Figma answered 429 to ${what} and asked for ${Math.round(waitMs / 1000)} s (429 number ${limits} in a row), past what this run waits (--max-wait ${Math.round(maxWaitMs / 1000)} s). Stopping.`);
          }
          await sleep(waitMs);
          bucket.hold(now());
          continue;
        }
        if (status === 0 || status >= 500 || bodyErr) {
          if (fails >= MAX_RETRIES) {
            const why = bodyErr ? `a body that would not parse: ${bodyErr.message}` : status ? `HTTP ${status}` : `network error: ${netErr && netErr.message}`;
            throw new HttpError(`${what} failed ${fails + 1} times (${why})`, status, true);
          }
          await sleep(2000 * 2 ** fails);
          fails++;
          continue;
        }
        const why = await errText(res);
        throw new HttpError(`Figma answered ${status} to ${what}${why ? ` (${why})` : ""}`, status);
      }
    },
  };
}

// ── inputs ───────────────────────────────────────────────────────────────────

const argOf = (args, flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const numOf = (args, flag, dflt, { min = 0, int = false } = {}) => {
  const raw = argOf(args, flag);
  if (raw === undefined) return dflt;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= min || (int && !Number.isInteger(n))) throw new UsageError(`${flag} needs a number above ${min}${int ? " (whole)" : ""}, got ${JSON.stringify(raw)}`);
  return n;
};

/**
 * The frames a run names, deduplicated, as [{fileKey, node, key}] in the order given.
 * With onBad, an entry of the --frames file that is not a frame is handed to
 * onBad(message) and left out, so one bad entry does not stop the others; without
 * it, and for --file/--nodes typed by hand, it is a usage error.
 */
export function framesFrom(args, { allowNone = false, onBad = null } = {}) {
  const list = [];
  let bad = 0;
  const reject = (fromFile, message) => {
    if (!fromFile || !onBad) throw new UsageError(message);
    bad++;
    onBad(message);
  };
  const file = argOf(args, "--frames");
  if (file) {
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new UsageError(`--frames ${file}: ${e.code === "ENOENT" ? "no such file" : `not JSON (${e.message})`}`);
    }
    if (!Array.isArray(doc)) throw new UsageError(`--frames ${file} must hold a JSON array of {"fileKey", "node"}`);
    doc.forEach((f, i) => {
      if (!f || typeof f.fileKey !== "string" || (typeof f.node !== "string" && typeof f.node !== "number")) return reject(true, `--frames ${file}: entry ${i} is not {"fileKey": string, "node": string}`);
      list.push({ fileKey: f.fileKey, node: String(f.node), where: `--frames ${file}: entry ${i}` });
    });
  }
  if (argOf(args, "--file") || argOf(args, "--nodes")) {
    const fk = argOf(args, "--file");
    const nodes = (argOf(args, "--nodes") || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!fk || !nodes.length) throw new UsageError("--file needs --nodes, and --nodes needs --file");
    for (const node of nodes) list.push({ fileKey: fk, node, where: null });
  }
  if (!list.length && !bad && !allowNone) throw new UsageError("name the frames: --frames <json> or --file <key> --nodes a,b");
  const seen = new Set();
  const out = [];
  for (const f of list) {
    const node = pack.colonId(f.node);
    const at = f.where ? `${f.where}: ` : "";
    if (!FILE_KEY.test(f.fileKey)) {
      reject(!!f.where, `${at}not a Figma file key: ${JSON.stringify(f.fileKey)}`);
      continue;
    }
    if (!NODE_ID.test(node)) {
      reject(!!f.where, `${at}not a Figma node id: ${JSON.stringify(f.node)}`);
      continue;
    }
    const key = pack.frameKey(f.fileKey, node);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ fileKey: f.fileKey, node, key });
  }
  return out;
}

const byFile = (frames) => {
  const m = new Map();
  for (const f of frames) m.set(f.fileKey, (m.get(f.fileKey) || []).concat([f]));
  return m;
};
const chunks = (list, n) => {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};
const idsParam = (frames) => frames.map((f) => encodeURIComponent(f.node)).join(",");

function readJsonOr(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** tokens/ as rest-map.js reads it. */
export function loadTokens(ctx) {
  const dir = path.join(ctx.figmaDir, "tokens");
  return tokenIndex({ variables: readJsonOr(path.join(dir, "variables.json"), {}), textStyles: readJsonOr(path.join(dir, "text-styles.json"), {}) });
}

/**
 * Each frame's page name: from the catalog registry, else from coverage.json's
 * frames that are live in Figma with no catalog row (pages[].liveOnly, under
 * their page's pageName), else from its index entry. A nodes response names no page.
 */
export function pageOf(ctx, idx) {
  let catalog = null;
  try {
    catalog = sync.loadCatalog(ctx);
  } catch {
    catalog = null;
  }
  const pages = new Map();
  for (const f of Object.values((catalog && catalog.registry && catalog.registry.frames) || {})) {
    if (f && f.fileKey && f.node && f.page) pages.set(pack.frameKey(f.fileKey, f.node), f.page);
  }
  const covPages = catalog && catalog.coverage && Array.isArray(catalog.coverage.pages) ? catalog.coverage.pages : [];
  for (const p of covPages) {
    if (!p || typeof p.fileKey !== "string" || typeof p.pageName !== "string" || !Array.isArray(p.liveOnly)) continue;
    for (const f of p.liveOnly) {
      if (!f || (typeof f.id !== "string" && typeof f.id !== "number")) continue;
      const key = pack.frameKey(p.fileKey, f.id);
      if (!pages.has(key)) pages.set(key, p.pageName);
    }
  }
  return (key) => pages.get(key) || (idx.frames[key] && idx.frames[key].page) || null;
}

const specOnDisk = (ctx, e) => !!e && typeof e.path === "string" && fs.existsSync(path.join(ctx.figmaDir, e.path));

/** Every REST-built frame spec in the index (not split parts), as [{fileKey, node, key}]. */
export function storedRestFrames(ctx) {
  const idx = sync.loadIndex(ctx);
  return Object.keys(idx.frames)
    .filter((k) => {
      const e = idx.frames[k];
      return e && e.src === "rest" && !e.partOf && !k.includes("/");
    })
    .sort()
    .map((key) => {
      const fileKey = key.slice(0, key.indexOf(":"));
      return { fileKey, node: key.slice(fileKey.length + 1), key };
    });
}

// ── the run ──────────────────────────────────────────────────────────────────

/**
 * What one run shares: the store context, the client, the summary, the
 * breaker and the output, with every line filtered so the token cannot appear
 * in it. With writeLedger false (rest-parity) calls are counted in the summary only.
 */
function session(ctx, d, summary, { writeLedger = true } = {}) {
  const redact = (s) => String(s).split(d.token).join("[FIGMA_TOKEN]");
  const err = (s) => d.stderr(redact(s));
  // Each request's ledger line, written before its body is read: kind "rest", so the daily use_figma budget
  // does not count it (lib/ledger.mjs callsOn).
  const call = (file, frames, note) => ({ status, ok }) => {
    summary.calls++;
    if (!writeLedger) return;
    const at = ctx.now().toISOString();
    ledger.appendLine(ctx.ledgerFile, { at, day: at.slice(0, 10), kind: "rest", file, calls: 1, frames, nonce: pack.newNonce(), ok, note: ok ? note : `${note}: ${status === 200 ? "body did not parse" : status ? `http ${status}` : "network error"}` });
  };
  // Calls in a row that failed past their retries; at BREAKER the run stops (exit 6) so whoever runs it can fall
  // back in time, instead of paying the full backoff on every batch left.
  let streak = 0;
  const breaker = {
    ok() {
      streak = 0;
    },
    fail(e) {
      if (!(e instanceof HttpError) || !e.transient) return;
      streak++;
      if (streak >= BREAKER) throw new UnreachableStop(`${streak} calls in a row failed past their retries (the last: ${e.message}), so Figma looks unreachable. Stopping.`);
    },
  };
  return { ctx, deps: d, client: callingClient(d), summary, err, redact, call, breaker };
}

/** A client whose get(url, what, onCall) reports each request it makes, retries included, to onCall. */
function callingClient(d) {
  let current = () => {};
  const client = restClient({ token: d.token, fetch: d.fetch, now: d.clock, sleep: d.sleep, rate: d.rate, burst: d.burst, maxWaitMs: d.maxWaitMs, onCall: (r) => current(r) });
  return {
    bucket: client.bucket,
    async get(url, what, onCall) {
      current = onCall || (() => {});
      try {
        return await client.get(url, what);
      } finally {
        current = () => {};
      }
    },
  };
}

/** The file's lastModified, read with one small nodes call (depth 1 on one frame of it). */
async function probe(s, fileKey, node) {
  const j = await s.client.get(`/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(node)}&depth=1`, `the lastModified probe of ${fileKey}`, s.call(fileKey, 0, "probe"));
  s.breaker.ok();
  return j && typeof j.lastModified === "string" ? j.lastModified : null;
}

/** A failed call's error: a 403 or a 429 stop goes on up; one past its retries counts toward the breaker. */
function settle(s, e) {
  if (e instanceof ForbiddenError || e instanceof RateLimitStop) throw e;
  s.breaker.fail(e);
}

/**
 * Why a frame is not fetched, or null to fetch it. A plugin-built spec that is
 * not stale stays (the plugin hash pass checks those); a REST spec stays while
 * its file's lastModified has not moved.
 */
function skipWhy(ctx, e, lastModified, force) {
  if (force || !e || e.partOf || e.stale || !specOnDisk(ctx, e)) return null;
  if (e.src !== "rest") return "plugin-built spec, not stale";
  if (lastModified && e.lastModified === lastModified) return "unchanged since its lastModified";
  return null;
}

export async function restFetch(s, frames, { perCall = NODES_PER_CALL, force = false } = {}) {
  const { ctx, summary } = s;
  const idx = sync.loadIndex(ctx);
  const st = sync.loadState(ctx);
  const tokens = loadTokens(ctx);
  const page = pageOf(ctx, idx);
  const left = new Set(frames.map((f) => f.key));
  const fail = (list) => {
    summary.failed += list.length;
    list.forEach((f) => left.delete(f.key));
  };
  try {
    for (const [fileKey, list] of byFile(frames)) {
      const restFresh = list.filter((f) => {
        const e = idx.frames[f.key];
        return !force && e && e.src === "rest" && !e.stale && specOnDisk(ctx, e);
      });
      let lastModified = null;
      if (restFresh.length) {
        try {
          lastModified = await probe(s, fileKey, restFresh[0].node);
        } catch (e) {
          settle(s, e);
          s.err(`${fileKey}: ${e.message}; its REST specs are fetched again`);
        }
      }
      // The lastModified stale check: a REST spec of a file that has moved since it was built is flagged stale
      // before it is asked for again, so a run that fails or is stopped part-way leaves it marked for every reader
      // (and for extract-script). Storing it again writes a fresh entry without the flag.
      const moved = lastModified ? restFresh.filter((f) => idx.frames[f.key].lastModified !== lastModified) : [];
      if (moved.length) {
        for (const f of moved) idx.frames[f.key].stale = true;
        sync.writeIndex(ctx, idx);
        s.err(`${fileKey}: lastModified is now ${lastModified}; ${moved.length} REST spec(s) built before it marked stale and fetched again`);
      }
      const todo = [];
      for (const f of list) {
        const why = skipWhy(ctx, idx.frames[f.key], lastModified, force);
        if (why) {
          summary.skipped++;
          left.delete(f.key);
        } else todo.push(f);
      }
      s.err(`${fileKey}: ${list.length} frame(s), ${list.length - todo.length} skipped, ${todo.length} to fetch in ${Math.ceil(todo.length / perCall)} call(s)`);
      let fileGone = false;
      const queue = chunks(todo, perCall);
      for (let qi = 0; qi < queue.length; qi++) {
        const batch = queue[qi];
        if (fileGone) {
          fail(batch);
          continue;
        }
        let json;
        try {
          json = await s.client.get(`/v1/files/${fileKey}/nodes?ids=${idsParam(batch)}`, `the nodes call for ${batch.length} frame(s) of ${fileKey}`, s.call(fileKey, batch.length, "nodes"));
          s.breaker.ok();
        } catch (e) {
          settle(s, e);
          // A batch that outlasted its retries is asked for again one frame a call, once, so one heavy frame that
          // keeps timing out does not sink the others with it.
          if (e.transient && batch.length > 1) {
            s.err(`${fileKey}: ${e.message}; asking for its ${batch.length} frame(s) one a call`);
            queue.splice(qi + 1, 0, ...batch.map((f) => [f]));
            continue;
          }
          fail(batch);
          s.err(`${fileKey}: ${e.message}; ${batch.length} frame(s) not fetched`);
          if (e.status === 404) fileGone = true;
          continue;
        }
        const at = ctx.now().toISOString();
        let stored = 0;
        for (const f of batch) {
          left.delete(f.key);
          const entry = json && json.nodes ? json.nodes[f.node] : null;
          if (!entry || !entry.document) {
            summary.failed++;
            s.err(`${f.key}: Figma has no such node in this file`);
            continue;
          }
          try {
            const rec = await buildRecord(entry, { tokens, page: page(f.key) });
            const r = sync.storeFrame(ctx, idx, fileKey, f.key, { x: flatItems(rec), H: rec.hash, pg: rec.page, n: rec.name, w: rec.w, h: rec.h }, at, { src: "rest", lastModified: json.lastModified });
            if (r.error) throw new Error(r.error);
            // The plugin hash on record, if any, as the base hash-ingest compares later live hashes with: one unlike
            // it means the frame changed after this build. A hash taken before an edit this build already holds
            // can only flag the spec stale once too often, never miss a change.
            const live = st.live[f.key];
            if (live && typeof live.h === "string") idx.frames[f.key].liveBase = live.h;
            delete st.partial[f.key];
            stored++;
            summary.fetched++;
          } catch (e) {
            summary.failed++;
            s.err(`${f.key}: not stored: ${e.message}`);
          }
        }
        if (stored) {
          idx.syncedAt = at;
          sync.writeIndex(ctx, idx);
          sync.writeState(ctx, st);
        }
      }
    }
  } finally {
    summary.failed += left.size;
  }
  return summary;
}

/** store/<fileKey>/png/: the renders, their manifest, and a .gitignore that keeps the folder out of git. */
function pngDir(ctx, fileKey) {
  const dir = path.join(ctx.storeDir, fileKey, "png");
  fs.mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, ".gitignore");
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "# Reference renders from rest-render: a local cache, not committed.\n*\n");
  return dir;
}

export async function restRender(s, frames, { scale = 1, force = false } = {}) {
  const { ctx, summary } = s;
  const left = new Set(frames.map((f) => f.key));
  try {
    for (const [fileKey, list] of byFile(frames)) {
      const lastModified = await probe(s, fileKey, list[0].node).catch((e) => {
        settle(s, e);
        s.err(`${fileKey}: ${e.message}; rendering without a lastModified`);
        return null;
      });
      const dir = pngDir(ctx, fileKey);
      const manifestFile = path.join(dir, "index.json");
      const manifest = readJsonOr(manifestFile, { v: 1, frames: {} });
      manifest.frames ||= {};
      const todo = list.filter((f) => {
        const m = manifest.frames[f.node];
        const keep = !force && m && lastModified && m.lastModified === lastModified && m.scale === scale && fs.existsSync(path.join(dir, `${pack.nodeFile(f.node)}.png`));
        if (keep) {
          summary.skipped++;
          left.delete(f.key);
        }
        return !keep;
      });
      s.err(`${fileKey}: ${list.length} frame(s), ${list.length - todo.length} skipped, ${todo.length} to render in ${Math.ceil(todo.length / IMAGES_PER_CALL)} call(s)`);
      for (const batch of chunks(todo, IMAGES_PER_CALL)) {
        let json;
        try {
          json = await s.client.get(`/v1/images/${fileKey}?ids=${idsParam(batch)}&format=png&scale=${scale}`, `the images call for ${batch.length} frame(s) of ${fileKey}`, s.call(fileKey, batch.length, "images"));
          s.breaker.ok();
        } catch (e) {
          settle(s, e);
          summary.failed += batch.length;
          batch.forEach((f) => left.delete(f.key));
          s.err(`${fileKey}: ${e.message}; ${batch.length} frame(s) not rendered`);
          continue;
        }
        for (const f of batch) {
          left.delete(f.key);
          const url = json && json.images ? json.images[f.node] : null;
          if (typeof url !== "string" || !url.startsWith("https://")) {
            summary.failed++;
            s.err(`${f.key}: Figma rendered nothing (no such node, or nothing visible)`);
            continue;
          }
          try {
            const bytes = await download(s, url);
            fs.writeFileSync(path.join(dir, `${pack.nodeFile(f.node)}.png`), bytes);
            manifest.frames[f.node] = { lastModified, scale, bytes: bytes.length, at: ctx.now().toISOString() };
            summary.rendered++;
          } catch (e) {
            summary.failed++;
            s.err(`${f.key}: the render did not download: ${e.message}`);
          }
        }
        fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + "\n");
      }
    }
  } finally {
    summary.failed += left.size;
  }
  return summary;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A render's PNG from the link Figma gave. No token goes with it: the link carries its own access. */
async function download(s, url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const res = await s.deps.fetch(url);
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length < 8 || !bytes.subarray(0, 8).equals(PNG_SIG)) throw new Error("not a PNG");
      return bytes;
    } catch (e) {
      if (i + 1 >= tries) throw e;
      await s.deps.sleep(2000 * 2 ** i);
    }
  }
}

/** A stored spec's tree with its split parts joined back in, or null when it is not stored. */
function storedTree(ctx, idx, key) {
  const e = idx.frames[key];
  if (!specOnDisk(ctx, e)) return null;
  const spec = JSON.parse(fs.readFileSync(path.join(ctx.figmaDir, e.path), "utf8"));
  const parts = [{ node: spec.node, tree: spec.tree }];
  for (const [k, p] of Object.entries(idx.frames)) {
    if (p.partOf !== key || !specOnDisk(ctx, p)) continue;
    const ps = JSON.parse(fs.readFileSync(path.join(ctx.figmaDir, p.path), "utf8"));
    parts.push({ node: ps.node || k.slice(key.length + 1), tree: ps.tree });
  }
  return { tree: joinParts(parts), hash: spec.hash };
}

/** N stored plugin-built frames, spread evenly over the index's keys. */
export function sampleFrames(ctx, n) {
  const idx = sync.loadIndex(ctx);
  const keys = Object.keys(idx.frames)
    .filter((k) => {
      const e = idx.frames[k];
      return !e.partOf && !k.includes("/") && e.src !== "rest" && !e.stale && specOnDisk(ctx, e);
    })
    .sort();
  const pick = [];
  for (let i = 0; i < Math.min(n, keys.length); i++) pick.push(keys[Math.floor((i * keys.length) / Math.min(n, keys.length))]);
  return [...new Set(pick)].map((key) => {
    const fileKey = key.slice(0, key.indexOf(":"));
    return { fileKey, node: key.slice(fileKey.length + 1), key };
  });
}

export async function restParity(s, frames, { perCall = NODES_PER_CALL } = {}) {
  const { ctx, summary } = s;
  const idx = sync.loadIndex(ctx);
  const tokens = loadTokens(ctx);
  const page = pageOf(ctx, idx);
  const report = { v: 1, at: ctx.now().toISOString(), frames: [], byField: {} };
  const left = new Set(frames.map((f) => f.key));
  try {
    for (const [fileKey, list] of byFile(frames)) {
      for (const batch of chunks(list, perCall)) {
        let json;
        try {
          json = await s.client.get(`/v1/files/${fileKey}/nodes?ids=${idsParam(batch)}`, `the nodes call for ${batch.length} frame(s) of ${fileKey}`, s.call(fileKey, batch.length, "parity"));
          s.breaker.ok();
        } catch (e) {
          settle(s, e);
          for (const f of batch) {
            left.delete(f.key);
            summary.failed++;
            report.frames.push({ key: f.key, status: "failed", error: e.message });
          }
          continue;
        }
        for (const f of batch) {
          left.delete(f.key);
          const entry = json && json.nodes ? json.nodes[f.node] : null;
          if (!entry || !entry.document) {
            summary.failed++;
            report.frames.push({ key: f.key, status: "failed", error: "Figma has no such node in this file" });
            continue;
          }
          let rec;
          let restTree;
          let stored;
          try {
            rec = await buildRecord(entry, { tokens, page: page(f.key) });
            restTree = joinParts(rec.parts);
            const e = idx.frames[f.key];
            stored = e && e.src !== "rest" ? storedTree(ctx, idx, f.key) : null;
          } catch (err) {
            summary.failed++;
            report.frames.push({ key: f.key, status: "failed", error: `not built: ${err.message}` });
            continue;
          }
          if (!stored) {
            summary.noPluginSpec++;
            report.frames.push({ key: f.key, status: "no-plugin-spec", restHash: rec.hash });
            continue;
          }
          const d = diffSpecs(stored.tree, restTree);
          const clean = !d.diffs.length && !d.onlyA.length && !d.onlyB.length;
          summary.compared++;
          summary[clean ? "clean" : "differing"]++;
          for (const [k, v] of Object.entries(d.byField)) report.byField[k] = (report.byField[k] || 0) + v;
          if (d.onlyA.length) report.byField["(node only in plugin spec)"] = (report.byField["(node only in plugin spec)"] || 0) + d.onlyA.length;
          if (d.onlyB.length) report.byField["(node only in REST spec)"] = (report.byField["(node only in REST spec)"] || 0) + d.onlyB.length;
          report.frames.push({
            key: f.key,
            status: clean ? "clean" : "differs",
            hash: { plugin: stored.hash, rest: rec.hash, equal: stored.hash === rec.hash },
            nodes: { both: d.both, onlyPlugin: d.onlyA.slice(0, 50), onlyRest: d.onlyB.slice(0, 50), onlyPluginCount: d.onlyA.length, onlyRestCount: d.onlyB.length },
            byField: d.byField,
            diffs: d.diffs.slice(0, 200).map((x) => ({ id: x.id, n: x.n, field: x.field, plugin: x.a, rest: x.b })),
            diffCount: d.diffs.length,
          });
        }
      }
    }
  } finally {
    summary.failed += left.size;
  }
  report.summary = { ...summary };
  return report;
}

/** The parity report as Markdown, for a pull request. */
export function parityMarkdown(r) {
  const cell = (v) => (v === undefined ? "(none)" : JSON.stringify(v)).replace(/\|/g, "\\|").slice(0, 120);
  const lines = [`# REST spec parity, ${r.at}`, "", `Compared ${r.summary.compared} frame(s): ${r.summary.clean} clean, ${r.summary.differing} differing; ${r.summary.noPluginSpec} with no plugin-built spec to compare; ${r.summary.failed} failed; ${r.summary.calls} call(s).`, ""];
  const fields = Object.entries(r.byField).sort((a, b) => b[1] - a[1]);
  if (fields.length) {
    lines.push("| field | differences |", "|---|---|", ...fields.map(([k, v]) => `| ${k} | ${v} |`), "");
  }
  for (const f of r.frames) {
    lines.push(`## ${f.key}: ${f.status}`, "");
    if (f.error) lines.push(f.error, "");
    if (!f.diffs) continue;
    lines.push(`hash equal: ${f.hash.equal} · nodes in both ${f.nodes.both} · only plugin ${f.nodes.onlyPluginCount} · only REST ${f.nodes.onlyRestCount} · ${f.diffCount} field difference(s)`, "");
    if (f.diffs.length) lines.push("| node | name | field | plugin | REST |", "|---|---|---|---|---|", ...f.diffs.map((x) => `| ${x.id} | ${cell(x.n)} | ${x.field} | ${cell(x.plugin)} | ${cell(x.rest)} |`), "");
  }
  return lines.join("\n") + "\n";
}

// ── CLI ──────────────────────────────────────────────────────────────────────

const SUMMARY = {
  "rest-fetch": () => ({ fetched: 0, skipped: 0, failed: 0, calls: 0 }),
  "rest-render": () => ({ rendered: 0, skipped: 0, failed: 0, calls: 0 }),
  "rest-parity": () => ({ compared: 0, clean: 0, differing: 0, noPluginSpec: 0, failed: 0, calls: 0 }),
};

/**
 * Run one subcommand; resolves to its exit code. deps are the seams the tests
 * use: env, fetch, clock (ms), sleep, stdout, stderr, ctx (sync.mjs context).
 */
export async function main(argv, deps = {}) {
  const [cmd, ...args] = argv;
  const env = deps.env || process.env;
  const stdout = deps.stdout || ((s) => process.stdout.write(`${s}\n`));
  const stderr = deps.stderr || ((s) => process.stderr.write(`${s}\n`));
  if (!SUMMARY[cmd]) {
    stderr("usage: node figma/rest.mjs rest-fetch | rest-render | rest-parity (--frames <json> | --file <key> --nodes a,b) [--rate N] [--burst N] [--per-call N] [--max-wait S] [--force]; rest-fetch also takes --recheck-rest; rest-parity also takes --sample N and needs --out <file>");
    return EXIT.usage;
  }
  const summary = SUMMARY[cmd]();
  const raw = typeof env.FIGMA_TOKEN === "string" ? env.FIGMA_TOKEN.trim() : "";
  const redact = (s) => (raw ? String(s).split(raw).join("[FIGMA_TOKEN]") : String(s));
  const done = (code) => {
    stdout(redact(JSON.stringify(summary)));
    return code;
  };
  if (!raw) {
    stderr("FIGMA_TOKEN is not set: the REST path needs a Figma personal access token (file_content:read) in that variable.");
    return done(EXIT.noToken);
  }
  if (!/^[\x21-\x7e]+$/.test(raw)) {
    stderr("FIGMA_TOKEN holds characters a header cannot carry (spaces or non-ASCII), so it is not a token; set it again.");
    return done(EXIT.noToken);
  }
  let s;
  try {
    const ctx = deps.ctx || sync.context({ env });
    const opts = {
      rate: numOf(args, "--rate", DEFAULT_RATE),
      burst: numOf(args, "--burst", 1, { int: true }),
      perCall: numOf(args, "--per-call", NODES_PER_CALL, { int: true }),
      maxWaitMs: numOf(args, "--max-wait", DEFAULT_MAX_WAIT_S, { min: -1 }) * 1000,
      scale: numOf(args, "--scale", 1),
      force: args.includes("--force"),
    };
    if (opts.perCall > 50) throw new UsageError("--per-call is at most 50");
    if (opts.scale < 0.01 || opts.scale > 4) throw new UsageError("--scale is 0.01 to 4");
    const sample = cmd === "rest-parity" ? numOf(args, "--sample", 0, { min: -1, int: true }) : 0;
    const recheck = cmd === "rest-fetch" && args.includes("--recheck-rest");
    const outFile = argOf(args, "--out");
    if (cmd === "rest-parity" && !outFile) throw new UsageError("rest-parity needs --out <file> for its report");
    const bad = [];
    let frames = framesFrom(args, { allowNone: sample > 0 || recheck, onBad: (m) => bad.push(m) });
    for (const m of bad) stderr(redact(`${m}; counted failed`));
    summary.failed += bad.length;
    if (recheck) {
      const named = new Set(frames.map((f) => f.key));
      const more = storedRestFrames(ctx).filter((f) => !named.has(f.key));
      stderr(`--recheck-rest: ${more.length} stored REST spec(s) added to the run`);
      frames = frames.concat(more);
    }
    const fullDeps = {
      token: raw,
      fetch: deps.fetch || globalThis.fetch,
      clock: deps.clock || Date.now,
      sleep: deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))),
      stderr,
      rate: opts.rate,
      burst: opts.burst,
      maxWaitMs: opts.maxWaitMs,
    };
    // rest-parity writes only its report: its calls are counted in the summary, not appended to the ledger.
    s = session(ctx, fullDeps, summary, { writeLedger: cmd !== "rest-parity" });
    if (cmd === "rest-fetch") await restFetch(s, frames, opts);
    else if (cmd === "rest-render") await restRender(s, frames, opts);
    else {
      if (!frames.length && sample > 0) frames = sampleFrames(ctx, sample);
      if (!frames.length && !bad.length) throw new UsageError("--sample found no stored plugin-built spec to compare");
      const report = await restParity(s, frames, opts);
      fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
      fs.writeFileSync(outFile, redact(outFile.endsWith(".md") ? parityMarkdown(report) : JSON.stringify(report, null, 1) + "\n"));
      stderr(`parity report: ${outFile}`);
    }
    return done(EXIT.ok);
  } catch (e) {
    const say = (m) => stderr(redact(m));
    if (e instanceof UsageError) {
      say(e.message);
      return done(EXIT.usage);
    }
    if (e instanceof ForbiddenError) {
      say(e.message);
      return done(EXIT.forbidden);
    }
    if (e instanceof RateLimitStop) {
      say(e.message);
      return done(EXIT.rateLimited);
    }
    if (e instanceof UnreachableStop) {
      say(e.message);
      return done(EXIT.unreachable);
    }
    say(`rest: ${e && e.message ? e.message : e}`);
    return done(EXIT.error);
  }
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
