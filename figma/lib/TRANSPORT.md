# How a sync script's result gets out of Figma

`use_figma` returns whatever the script returns, as `JSON.stringify` text, and keeps only the first **20,480 UTF-8
bytes**. Anything longer is cut mid-JSON and `// truncated to 20kb` is appended. Measured on 2026-09-24: three cut
results were each 20,500 bytes long (20,480 plus the 20-byte marker) at 20,338, 20,455 and 20,500 characters, so the
limit counts bytes, and a non-ASCII name costs 2 to 4 of them.

A frame spec as plain JSON runs about 210 bytes a node. The Spot trading screen (`mhF3BkzlTaGiLzJ7kvpmVc` `7710:91527`,
1,645 nodes) would have taken 23 results that way, so it was parked. Extract results now carry each frame packed, in the
format below.

Hash results stay plain JSON. A hash pass is limited by time, not size: it builds about four frames a second, so a
25-second pass returns about 100 hashes, roughly 3 KB, far under the cut.

## Format z1

Each frame's record (its parts, flattened to the pre-order item list sync has always used: a `{_p, _h}` marker opens
each part, and every node carries its depth as `_d`) is packed on its own:

1. `text` is the `canonicalJson` of the item list (`lib/canonical.mjs`).
2. `bytes` is raw DEFLATE (RFC 1951) of the text's UTF-8, with the preset dictionary `ZDICT` in the window before
   the stream starts. A lone surrogate is 3 bytes, the way `fnv1a64` already reads it.
3. What travels is base64 of a byte range of that stream, cut into 2,048-character lines. Each line comes with
   the last 8 hex digits of its own FNV-1a 64.

The encoder is `zcodec` in `lib/transport.mjs`. It is pasted into the script as source, like the builder, so it uses
only core ECMAScript: its own UTF-8, DEFLATE and base64, and no `TextEncoder` or `CompressionStream`. The Plugin API
typings declare `figma.base64Encode` and nothing like `TextEncoder`, but a typings file does not list host globals,
so the codec assumes neither. The DEFLATE is LZ77 over a 32 KB window: hash chains 1,024 deep, lazy matching up to 258, and blocks of 16,384
symbols. Each block takes the cheaper of the fixed codes and dynamic codes. Dynamic code lengths come from
package-merge, which is optimal under DEFLATE's 15- and 7-bit limits and always gives a complete code, which zlib
insists on. Packing is deterministic: a given frame gives the same bytes in any engine. That is what lets one
frame's stream be carried across calls by byte offset.

The decoder is `node:zlib`, an implementation independent of the encoder. Where the encoder is wrong, zlib refuses
the stream rather than agreeing with the mistake.

### An extract result

```jsonc
{ "v": 1, "kind": "extract", "file": "<fileKey>", "nonce": "<from the script>",
  "enc": "z1", "dz": "<DICT_ID>",
  "segs": [ { "f": "7710:91527", "H": "<frame hash>", "pg": "<page>", "n": "<name>", "w": 1440, "h": 900,
              "T": 1645,            // items in the frame's list
              "R": 347000,          // UTF-8 bytes of its canonical JSON
              "Z": 36000,           // bytes of its packed stream
              "zh": "<fnv1a64 of the canonical JSON>",
              "o": 0,               // byte offset of this slice in the stream
              "z": ["<base64 line>", ...], "zc": ["<8 hex>", ...] } ],
  "missing": [], "errors": {}, "rest": [], "ms": [<loading pages>, <the rest>, <of that, packing>],
  "sum": "<fnv1a64 of the result's canonical JSON without sum>" }
```

A frame that fits goes out whole (`o` 0, every byte). If it does not fit, the part that does goes out and ends the
result, and later calls send the rest from that offset. Every slice but the last is a whole number of base64 groups (a
multiple of 3 bytes), so the slices' base64 simply joins. A frame that does not fit whole starts only when it is first,
or when a quarter of the budget is still free; otherwise it waits in `rest`.

### The budget

The driver measures the returned JSON in UTF-8 bytes as it builds it, and holds it under `ZRESULT_BUDGET`
(18,000, 2,480 under the cut). Before each frame it reserves the bytes for every id that could still end up in `rest`,
so a result that stops early still fits. A last check after `ms` is set drops a segment rather than send a result over
the budget; that check should never fire. `extract-script --budget <bytes>` changes the figure.

After the codec, the base script and the dictionary, an extract script is about 37,700 characters. That is under the
45,000 that `pack.mjs` allows and use_figma's 50,000.

Every script sync prints is printable ASCII (plus newlines) with no `\u` or `\x` escape in it. A copy of a script was
measured sending the builder's `…` as the character itself: the same JavaScript in other bytes, which the
nonce's code comparison then reports as a slip. So a character the scripts need that is not ASCII (the ellipsis a cut
text ends in, the control range canonical JSON escapes) is made from its code with `String.fromCharCode`, and the
dictionary is ASCII. The sync self-test holds every script it makes or runs to this.

## What makes it lossless, and what is checked where

| Check | Where | Catches |
|---|---|---|
| `sum` over the whole result | ingest, before anything is written | any change to the result after Figma returned it |
| a line's 8-digit check | ingest | names the line that was mis-copied, and refuses a result whose line checks disagree with its lines |
| `enc` and `dz` equal this checkout's | ingest | a result from another format or dictionary (it would decode wrongly or not at all) |
| slice continues the transfer on record (same `H`, `Z`, `zh`, `T`, offset = bytes held) | ingest | a slice from a different transfer, or from before an edit |
| zlib inflates the stream | ingest, last slice | a stream the encoder got wrong |
| `fnv1a64(text) === zh` | ingest, last slice | any byte of the stream wrong |
| `canonicalJson(JSON.parse(text)) === text` | ingest, last slice | text that would not hash as Figma hashed it |
| item count `=== T` | ingest, last slice | a stream holding a different list |
| every part's hash from its content, the first part is the frame, its hash is `H` | `storeFrame` (unchanged) | content that is not what Figma hashed |

So a stored spec is byte-for-byte the canonical JSON Figma built, and every stored hash is the hash it would have had
without packing. A refused result still counts its call: the ledger line is written first, as before.

### Saving a result

Save the returned JSON exactly as given. If it was mis-copied, the ingest says which lines no longer match their
checks, for example `segment 0 (7710:91527) line 4 of 9`. Copy those lines again from the output and re-ingest.
The call is already counted, so a second ingest of the same nonce writes `calls: 0`.

## A transfer part-way (`store/sync-state.json`)

In the z1 format a frame part-way through a transfer is recorded as:

```jsonc
"partial": { "<frame key>": { "enc": "z1", "dz": "<DICT_ID or DICT_NONE>", "H": "<frame hash>", "T": 1645, "R": 347000,
                              "Z": 36000, "zh": "<...>", "pg": "...", "n": "...", "w": 1440, "h": 900,
                              "z": "<the base64 received so far>", "got": 13002, "calls": 1, "oversize": false } }
```

`got` is the next byte offset to ask for, and `dz` the dictionary the stream was packed with. The next `extract-script`
continues the transfer first; its id in the job is `[node, got, H, dz]`. When the live frame has changed, its hash no
longer matches `H`: the script restarts at byte 0 in the same call, and the ingest replaces the transfer. The same
happens when the call cannot pack with the transfer's dictionary (see The dictionary). A transfer projected to need
more than 12 calls is parked as `oversize` and planned again only when named with `--nodes`. That projection is exact
after the first slice, because `Z` is known.

A partial left in the older plain format (`x`, an item list, no `enc`) cannot be joined to a packed stream, and one
packed with a dictionary this checkout does not have cannot be continued by a script made here. Either one's frame is
planned again from 0 and is no longer treated as parked.

## The dictionary

`ZDICT` (10,156 bytes) holds the token names in `tokens/` and one real item of each common node shape, taken from
the first live specs. It also holds a few templates for kinds those specs lack (line, group, gradient, image, shadow,
blur, component, text case). It is part of the format: `DICT_ID` is the first 8 hex digits of its FNV-1a 64, the
script sends it back as `dz`, and a result made with another dictionary is refused. Changing the dictionary costs only
the transfers part-way at the time: each is planned again from 0.

A script is pasted into use_figma by hand, and the dictionary is about a quarter of it. So the script first checks that
its own copy of the dictionary hashes to the `dz` it was given. If it does not, the copy was not exact: the script
packs with no dictionary and returns `dz` `cbf29ce4` (`DICT_NONE`, the id of the empty text), and the ingest decodes
that just as well.

A transfer keeps the dictionary it started with, because a slice of one stream cannot continue another; the ingest
refuses a slice whose `dz` is not its transfer's. A call packs with one dictionary: the job's `dz` is that of the first
transfer the batch continues, or this checkout's when it continues none. A continuation under the other dictionary
waits for a later call. What a slip costs:

- In a frame that fits in one call: some ratio.
- In the first script of a transfer that takes several calls: the transfer starts without the dictionary, and the
  scripts after it are made with `dz` `DICT_NONE`, so they pack without it too. Some ratio.
- In a continuation of a transfer that has the dictionary: the call cannot continue it, so the driver starts that frame
  over from byte 0 in the same call, and the ingest takes the slice as a new transfer without the dictionary. The call
  carries its full share, but the bytes the transfer already held are lost, which is the calls it had already taken.
  Keeping them and skipping the frame instead would waste the call, and would stall the transfer for as long as the
  slip repeated.

Held-out, a dictionary built from some specs made the other specs' streams 17 to 26% smaller. It matters most for the
small frames that fit in one call, and hardly at all past a stream's first 32 KB.

## Numbers

Real specs, packed bytes against the plain canonical JSON:

| Frame | Plain | Packed | Ratio |
|---|---|---|---|
| 9088:4795 CTA/button (Games) | 682 | 68 | 10.0x |
| 2745:3552 Input w/o voice | 3,506 | 429 | 8.2x |
| 9142:19454 LB With Header | 10,645 | 707 | 15.1x |
| 7710:91527, first 73 items | 15,233 | 1,248 | 12.2x |

Those four were in the dictionary's sample, so they flatter it. Without a dictionary, zlib -9 gets 1.7x, 3.7x, 7.8x
and 6.2x on the same four, and this encoder is within 0.5% of zlib -9 on each.

The whole Spot screen, live (2026-09-24, three calls): 1,645 nodes, 227,788 bytes of plain spec, 22,960 packed (9.9x),
sent as 13,098 bytes in the first result and 9,862 in the second (17,984 and 13,648 bytes of returned JSON). Each call
took about 12 s to load the page, 29 to 30 s to build the frame, and under 0.6 s to pack it. It is stored as its spec
and 11 split parts, and its hash equals the live hash a separate hash-only call returned.

That is about 138 bytes of plain spec and 14 packed bytes a node, so one result carries about 940 nodes. Before, a
result held about 16 KB of plain spec, or 73 nodes. A board of up to about 900 nodes now takes one call, and the Spot
screen takes two instead of 23. Many small frames still share a result, but a call spends about 30 s building 1,600
nodes cold, so the build time now limits a call about as much as the cut does.

Speed: a 357 KB spec packs in about 50 ms in V8 and 560 ms in V8 with the JIT off (`--jitless`, a stand-in for an
interpreter sandbox). In Figma it took 0.6 s for the Spot screen.

## Self-tests

`node figma/lib/transport.mjs --self-test` checks the codec on its own. `node figma/sync.mjs --self-test` runs those
checks too, then the whole path through the mocked Figma:

- Every fixture and stored file round-trips.
- 400 random values round-trip, with every JSON escape, every UTF-8 width and both lone surrogates, as do nesting
  300 deep, a 144,000-character string, and `__proto__`, empty and numeric keys.
- zlib inflates the packed bytes exactly across many blocks, a 300 KB run, a repeat exactly 32 KB back, and noise.
- Package-merge gives complete codes within the limit on Fibonacci and 300 random tables.
- The codec as pasted into the script packs the same bytes as the module.
- A 1,600-node board with CJK and emoji names, long text and a 70-deep chain arrives over several calls, every result
  at most 18,000 bytes, and is stored at its live hash.
- An old plain partial restarts, and a foreign dictionary, a mismatched continuation and a ragged slice are refused.
- A dictionary slip in the first script of a transfer over several calls, and one in a continuation, each end with the
  frame stored at its live hash and no slice refused. A batch continues transfers of one dictionary only, and a
  transfer under a dictionary this checkout lacks is planned from 0.

The mutations that were planted and killed are listed in the lane log. Worth trying if you want to break it:

- A frame whose packed stream is exactly a multiple of the slice size.
- Names that are all 4-byte characters under a tight `--budget`.
- An edit to the design between two slices.
- A result pasted with its line breaks re-flowed.

## Not tried

`figma.io.write(path, data)` is listed in the use_figma typings as writing "image/data to be returned in tool
response". It might return data outside the 20 KB cut. It is a write API, and trying it costs a call, so nothing here
uses it.

## The REST path (`figma/rest.mjs`)

Everything above is about use_figma, which costs one of the seat's 200 calls a day per script and cuts each result
at 20 KB. The REST path reads the same frames from Figma's REST API with a personal access token instead. It has no
result cut and no daily cap for a Dev or Full seat, and it needs no MCP connector session. It sits beside use_figma. It does
not replace it: a store can hold specs from both, and every reader reads them the same way.

```bash
FIGMA_TOKEN=... node figma/rest.mjs rest-fetch --frames frames.json      # [{"fileKey": "...", "node": "123:456"}, ...]
FIGMA_TOKEN=... node figma/rest.mjs rest-fetch --frames frames.json --recheck-rest
FIGMA_TOKEN=... node figma/rest.mjs rest-fetch --file <fileKey> --nodes 2745:3552,2745:3600
FIGMA_TOKEN=... node figma/rest.mjs rest-render --file <fileKey> --nodes 2745:3552
FIGMA_TOKEN=... node figma/rest.mjs rest-parity --sample 10 --out parity.md
```

`npm run figma:sync -- rest-fetch ...` runs the same code. The token is read from `FIGMA_TOKEN` and nowhere else. It
is sent in the `X-Figma-Token` header to `api.figma.com` only, and is never printed, logged or written: every line
the CLI prints passes through a filter that blanks it. Redirects are not followed, because fetch keeps a custom
header such as `X-Figma-Token` when it follows one to another host: a 3xx fails the call (it is not retried). The
token needs the `file_content:read` scope.

### rest-fetch

1. Frames are grouped by file and asked for 5 at a time: `GET /v1/files/<key>/nodes?ids=<a,b,c,d,e>`
   (`--per-call` changes the 5, up to 50). The response gives each node's `document`, with the `components`,
   `componentSets` and `styles` maps for it, and the file's `lastModified` and `version`.
2. `lib/rest-map.js` builds each frame. It does not write the store's short keys a second time. It presents each REST
   node through the Plugin API fields `lib/plugin-builder.js` reads, and runs that same `specBuilder` in Node. So the
   keys, the defaults left out, the rounding, the 60 KB split and the hash are the plugin path's by construction.
3. Token names: a style's name comes from the response's `styles` map. A variable's name comes from
   `tokens/variables.json`, matched by its alias id, or by the library key inside it (`VariableID:<key>/<n>`). A text
   style's values come from `tokens/text-styles.json`, matched by key and then by a unique name. A variable that
   `tokens/` does not hold is written as its id, as the plugin writes one it cannot resolve.
4. Each frame is stored by `sync.mjs storeFrame`, the writer `extract-ingest` uses: `store/<fileKey>/<node>.json`, its
   split parts, `store/index.json`. The spec header and the index entry also carry `"src": "rest"` and the file's
   `"lastModified"`. When `sync-state.json` holds a live plugin hash for the frame, the index entry also gets it as
   `"liveBase"` (see the stale check below). A transfer part-way for that frame is dropped, since the frame is now
   stored. `live` is left alone: a REST spec has no plugin hash to record there.
5. Each request writes one ledger line before its body is used, shaped as an extract line:
   `{"at", "day", "kind": "rest", "file", "calls": 1, "frames", "nonce", "ok", "note"}`. The note is `nodes`, `probe`,
   `images` or `parity`, plus the HTTP status when the call failed. The daily budget (`FIGMA_DAILY_BUDGET`) does not
   count `kind: "rest"` lines (`lib/ledger.mjs callsOn`). That budget models use_figma's daily cap, and Figma limits
   REST calls separately, per minute.

Which frames it skips (`--force` skips none):

- A frame with a plugin-built spec that is not stale stays as it is. The plugin hash pass is what checks those.
- A frame whose REST spec is not stale stays while its file's `lastModified` has not moved. One small call per file
  (`GET .../nodes?ids=<one frame>&depth=1`) reads the current `lastModified` before anything else is asked for. That
  call is made only when the run names such a frame. When `lastModified` has moved, those REST specs are marked
  `"stale": true` in the index first, then fetched again. Storing one writes a fresh entry without the flag, so a
  run that fails or is stopped part-way leaves the specs it did not reach marked stale for every reader and for
  `extract-script`.
- Every other frame is fetched: one with no spec, a stale one, or one whose spec file is missing.

`--recheck-rest` adds every REST-built spec already in the index to the frames named, so the rule above runs for
all of them: one probe per file, and the REST specs of a file that moved are fetched again. A run that names only
frames with no spec makes no check of the REST specs already stored. Without this flag, or a hash pass, they are
never checked.

The stale check, split by source. A REST spec's own hash comes from REST data, so `hash-ingest` never compares it
with the live plugin hash. It compares the live plugin hash with itself over time instead:

- `liveBase` is the live plugin hash on record when `rest-fetch` stored the spec. With none on record, it is the
  first one a hash pass sees afterwards.
- A later live hash unlike `liveBase` means the frame changed after the REST build. The entry is marked stale and
  listed in the pass's `stale`, as a plugin spec whose hash moved would be. `extract-script` then plans it, and
  `rest-fetch` fetches it again when named.
- A live hash equal to `liveBase`, or to the spec's own hash, leaves it fresh and clears an earlier flag.
- A live hash recorded before an edit that the REST build already holds can only mark the spec stale once too often.
  It cannot hide a change. With no hash on record at store time, a change made between the REST build and the next
  hash pass is missed until `lastModified` catches it.
- The pass counts such entries as `restSpecs`, and still marks one stale when its node is gone.

The hash pass covers only tracked frames (`registry.json`). The `lastModified` rule above covers every REST spec,
including frames that are live in Figma with no catalog row. `lastModified` moves on any edit anywhere in the file,
so it is coarse. One call fetches 5 frames, so a coarse check costs little.

Output: progress on stderr. The last stdout line is always one JSON object:
`{"fetched": n, "skipped": n, "failed": n, "calls": n}`. `fetched + skipped + failed` is the number of distinct
frames named, plus those `--recheck-rest` added. An entry of the `--frames` file that is not a frame (no `fileKey`,
not a file key, not a node id) is reported on stderr and counted failed, and the run goes on with the others.
`calls` counts every request to api.figma.com, including retries and probes.

| Exit | Meaning |
|---|---|
| 0 | the run finished; frames that failed (no such node, a malformed `--frames` entry, a 4xx or 5xx that outlasted its retries) are counted, not fatal |
| 1 | an error |
| 2 | usage: bad arguments, or a `--frames` file that is missing, is not JSON or is not an array |
| 3 | Figma answered 403: the token is invalid, expired or cannot read the file. The run stops at once with one line |
| 4 | `FIGMA_TOKEN` is not set (or cannot be a header value); nothing is called |
| 5 | stopped on a 429 it would not wait out: `X-Figma-Rate-Limit-Type: low` (a View or Collab seat, about 20 such calls a month), or a `Retry-After` past `--max-wait` |
| 6 | stopped after 3 calls in a row failed past their retries (5xx, network errors): Figma looks unreachable |

Exits 3 to 6 all mean the REST path cannot be used right now, and whoever runs it should fall back to use_figma
for that run. The frames not reached are counted failed in the summary line.

### Pacing

Figma counts a personal token's calls per user and per plan, with a leaky bucket. `GET file nodes` and `GET image` are
Tier 1: 10 a minute on Starter, 15 on Professional and 20 on Organization for a Dev or Full seat, and up to 20 a
month for View or Collab.

- A token bucket lets 10 calls a minute through, one every 6 s, burst 1. `--rate N` sets the rate a minute, and
  `--burst N` lets N go at once.
- A 429 waits `Retry-After` seconds and then calls again, up to 6 times in a row. With no `Retry-After`, it waits 60 s
  and doubles each time. `X-Figma-Rate-Limit-Type: low` stops the run at once (exit 5), as does a wait past
  `--max-wait` (default 900 s).
- A 5xx or a network error backs off 2, 4, 8, 16 and 32 s. A nodes call for several frames that still fails is
  asked for again once, one frame a call, so one heavy frame that keeps timing out fails alone. A single frame that
  still fails is counted failed and the run goes on. A 404 fails the rest of that file's frames without calling
  again for it.
- After 3 calls in a row fail past their retries, the run stops with exit 6. In an outage that comes after about
  3 minutes, not after the full backoff on every batch left.

At 10 a minute and 5 frames a call, 825 frames take 165 calls, about 17 minutes. Renders add 1 call per 20 frames.

### rest-render

`GET /v1/images/<key>?ids=<up to 20>&format=png&scale=1` (`--scale` 0.01 to 4) returns a link for each frame, or
null when nothing could be rendered. Each PNG is downloaded from its link without the token (the link carries its own
access, for 30 days). It is saved as `store/<fileKey>/png/<node>.png`, with `png/index.json` recording each render's
`lastModified`, `scale` and size. The folder holds a `.gitignore` of `*`. The renders are a local cache: night
commits take only `.json` files under `store/`, and a few hundred full-size PNGs do not belong in git. A render is
skipped while its file's `lastModified` and the scale are unchanged. Every run makes one `lastModified` call per file.
Its last stdout line is `{"rendered", "skipped", "failed", "calls"}`.

### rest-parity

`rest-parity (--frames <json> | --file K --nodes a,b | --sample N) --out <file>` builds each frame over REST in
memory and writes nothing to the store or the ledger: its calls are counted in its summary line only, so the
`--out` file is the one thing it writes. Run it from a clone or worktree anyway, not the shared checkout HQ reads,
and put `--out` outside `figma/`. Each frame is compared
field by field with the plugin-built spec already stored, split parts joined back in, nodes matched by id.
`--sample N` picks N stored plugin-built frames spread over the index. The report is JSON, or Markdown when `--out`
ends in `.md`, ready for a pull request. It gives counts by field (`tx.st`, `l.g`, `f`, ...), each differing node's
two values, nodes only one side has, and whether the two hashes agree. Its last stdout line is
`{"compared", "clean", "differing", "noPluginSpec", "failed", "calls"}`.

Run it on about 10 frames once a token exists, and before anything relies on REST specs. No token existed when this
was written, so it has not been run against Figma.

### Where REST can differ from the plugin

The fixtures in `figma/test/rest.test.mjs` hold two designs, each written once as REST JSON and once as Plugin API
nodes, covering auto-layout, styled and mixed text, bound variables, nested groups, instances with and without
overrides, gradients, an image fill, per-side strokes, a polygon and a hidden layer. Both paths build the same trees and
hashes from them. What REST reports differently, and so what the parity run should look at:

- **Letter spacing** comes in px only. Where a text style is applied and the px equals the style's (a `-4%` style at
  16 px is -0.64), the field is left out, as the plugin leaves it out. Text with no style, or that overrides its style,
  is written in px where the plugin might write `-4%`.
- **A text style `tokens/` does not hold** is taken to carry the run's own values, so no override is written for it.
- **Text overrides**: `characterStyleOverrides` is read by UTF-16 index. An override that changes the font drops the
  range's text style, since REST does not name a style per range. One that changes only the fill keeps it.
- **Rotated and flipped layers**: positions and sizes come from `absoluteBoundingBox`. REST sends `size` and
  `relativeTransform` only with `geometry=paths`, which is not asked for, since it adds every vector's path data.
  For a rotated layer the box is the rotated layer's bounding box, where the plugin reports the unrotated size and
  the transform's origin. For a flipped (mirrored) layer the plugin's x or y is the transform's origin, which is the
  far edge, where REST gives the near edge. Layers that are neither agree. These positions also feed the harvest
  fingerprint, so a REST spec of a frame with flipped icons can read as drifted. The parity run should include such
  frames.
- **Gradients**: the angle comes from `gradientHandlePositions`, turned back into the transform the plugin reports.
- **Style keys** on a node are read as `fill`, `stroke`, `effect` and `text`, in any case, with or without a
  trailing `s`.
- **The page name** is not in a nodes response. It comes from `figma-catalog/registry.json`, then from
  `coverage.json` for a frame that is live in Figma with no catalog row (`pages[].liveOnly`, under its page's
  `pageName`), then from the frame's index entry, and is null otherwise.
