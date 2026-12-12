# Figma Design Tracking System — Schema

> **Moved 2026-07-28: this catalog now lives in the `skai-ui` submodule**
> (`modules/skai-ui/figma-catalog/` from the Skai-Trading working copy). It used to sit at
> the Skai-Trading repo root.
>
> **★ The `implFiles`, `citedByFiles` and `route` values are MAIN-REPO relative
> (`src/...`), and this file no longer lives in that repo.** A path like
> `src/components/home-redesign/PortfolioScreen.tsx` resolves against **Skai-Trading**, not
> against skai-ui. Nothing in the toolchain resolves them — they are read by humans and
> agents — but do not "fix" them to be skai-ui-relative, and do not assume a file exists
> locally just because a row cites it.
>
> Every script here locates its own data via `path.dirname(fileURLToPath(import.meta.url))`,
> so they are location-independent and needed no path edits. Verified after the move: the
> rebuilt `registry.json` is byte-identical to the pre-move one apart from `generated`.
>
> **Updating the catalog is now two commits**: one in the skai-ui submodule, then a pointer
> bump in Skai-Trading. `registry.json` regenerates on every build, so expect that pair
> routinely.

Purpose: a durable, machine-readable registry of **every** Figma page, frame, and
component in the SKAI redesign, tied to its implementation in code — accurate
enough to **verify** or **implement** any part to 100% on demand.

File key: `3sSzw1KewMtUbeLAv7uW0r` (Skai-Web-App). Link template:
`https://www.figma.com/design/3sSzw1KewMtUbeLAv7uW0r/Skai-Web-App?node-id=<NODE>&m=dev`

**Multi-file (added 2026-07-23):** the catalog now spans more than one Figma
file. `registry.json` carries a top-level `fileKeys` map (`{key: displayName}`)
and `sectionFile` (`{section: fileKey}`); every frame records its own `fileKey`,
`fileName`, and bare `node`. Links are built per-frame, so a section can live in
a different file. Current files:

| File key | Name | Sections |
|----------|------|----------|
| `3sSzw1KewMtUbeLAv7uW0r` | Skai-Web-App | home, wallet, trade, predict, play, pwa, onboarding, legal, master-sheet |
| `M6r9FEn042UWTQD1zvy6GM` | Skai-Games | dice, crash, mines, blackjack, coinflip, skratch, missing-play-images |

**Bug-report-sourced sections (added 2026-07-27).** Every section above except
three is sourced from `~/Desktop/figma.txt`. The exceptions — `onboarding`,
`legal`, `master-sheet` — come from Figma URLs in Supabase `bug_reports`, for
frames figma.txt never listed. See [BUGREF_AUDIT.md](BUGREF_AUDIT.md) and
`bugref-aliases.tsv`, which maps deep-linked child node-ids back to the covering
catalog frame so audits don't re-flag them as gaps.

**`trade` = 692 frames, the whole Trade page (re-scoped 2026-07-27).**
figma.txt's `Trade (7/27 update):` section is now the sole approved truth for
Trade, superseding the earlier 219-node `Trade:` heading. Its 692 links
decompose exactly into the old trade 219 + 64 bug-report-only Trade frames +
284 of the 285 `trench` frames + 125 new frames (mostly the 375px mobile tier
for Swap/Margin/Bridge/Launch/Perps/Dashboard). **The `trench` and
`trade-bugrefs` sections are therefore RETIRED** — all three described the same
Figma page, so they are folded into `trade` rather than left overlapping. The
one trench frame absent from the 692 (`9695-96406`) no longer resolves in Figma
at all; it is recorded as `gone` in `bugref-aliases.tsv`, so a deleted-upstream
id is not reported as a permanent gap. Per-frame `status`/`verifiedAt` survived the fold because
`build-registry.mjs` preserves hand-set fields by node-id (120 verdicts carried
over, verified).

The committed copy of that link dump (`figma.txt`, retired 2026-08-05) and its
audit (`audit-figma-txt.mjs` / `.json`) were deleted on 2026-09-24. Nothing read
them: section node lists now change only through the live harvest
(`harvest.mjs` → `snapshot-to-nodes.mjs --write`). Git history keeps all three.

Node-ids are only unique *within* a file — the same bare id can name different
frames in two files (e.g. `6330-54594` is home scaffolding in Skai-Web-App and a
dice Breakpoint in Skai-Games). So frames from a **secondary** file are stored
under a **compound registry key** `"<fileKey>:<node>"` to avoid clobbering a
primary-file frame; the primary file keeps bare-node-id keys for back-compat.
`code-node-citations.json` is keyed by bare node-id and was built from the
primary file only, so secondary-file frames never inherit its citations.

The main file uses the `Skai > <Section> …` title convention; other files may
not (`sectionFile`→`NON_SKAI_SECTIONS` in `build-registry.mjs` drives a
per-file title grammar — e.g. Dice mixes `Skai > … > Dice [device]` device
frames with plain design-state names like `Desktop Full Game - Roll Over`).

## Files in `figma-catalog/`

| File | Content | Source | Needs Figma API |
|------|---------|--------|-----------------|
| `<section>.nodes.txt` | node-ids per section (home/wallet/trade/predict/play/dice) | parsed from `~/Desktop/figma.txt` | no |
| `<section>.titles.tsv` | `node-id <TAB> frame title` | `get_metadata` harvest (subagents) | yes |
| `code-node-citations.json` | which src files cite which node-ids (both directions) | grep of `src/` | no |
| `pages.json` | **live page inventory** for every tracked file: pageId, pageName, readiness, liveChildren, which sections cover it | `use_figma` harvest | yes |
| `registry.json` | **the master record** — one entry per frame (see below) | assembled from the above | no (assembly only) |
| `components.tsv` | Figma published/local components: `name <TAB> id <TAB> variantProps` | `use_figma` enumeration | yes |
| `bug-node-index.tsv` | **layer D** — every node-id referenced by an OPEN bug report, resolved to `{type, name, depth, owning screen, page, section}` | `getNodeByIdAsync` + parent walk | yes |
| `FILE_ROUTING.md` | which Figma FILE each page really lives in, and why the "old file / retry in the live file" rule is wrong for most sections | `figma.root.children` per file | yes |
| `TOKENS.md` | **layer E (started)** — Figma's radius scale vs the class we ship, with the conversion table | bound-variable read off 473 nodes | yes |
| `bp.mjs` | **the breakpoint dimension** — width constants, the verdict vocabulary, the column-6 parser, and the derived design-coverage helper. Imported by `apply-status.mjs` and `bp-report.mjs`; not runnable on its own | — | no |
| `vverify.<section>.tsv`, `vverify.<section>.<HQ-n>.tsv` | visual verdicts, `node-id <TAB> verdict <TAB> shot <TAB> note`: a section's shared table, and one batch's own table — see "vverify tables" below | hand/agent-authored | no |
| `vverify-tables.mjs` | which section a vverify table binds to and the order the tables apply in. Imported by `coverage.mjs` and `apply-verify.mjs`; not runnable on its own | — | no |
| `bp-report.mjs` | breakpoint coverage report **and** the column-6 validator. Exits 1 on a malformed cell. `--gaps` lists every actionable row, `--hygiene` lists orphan and duplicate rows | reads `status.*.tsv` + `registry.json` | no |
| `gaps.tsv` | **the public gap line** per open frame, shown under its page on skai.trade/status — see "gaps.tsv" below | hand/agent-authored; `gaps.mjs fold` writes it | no |
| `gaps.mjs` | checks `gaps.tsv` against the open frames `coverage.json` counts (a pipeline step), folds a writing pass's lines in, and exports the open-frame list `scripts/figma/emit-parity-json.mjs` publishes | reads `coverage.json` + `registry.json` + `gaps.tsv` | no |
| `design-requests.tsv` | flows that ship with **no board at all**, one row per flow: its states, the nearest boards it was styled on, where it is built, and the ruling that listed it (Casey, 2026-11-17). No script reads it; a row closes once its boards are drawn and harvested | hand-authored | no |

## registry.json — per-frame record

```jsonc
{
  "generated": "<iso8601>",
  "fileKey": "3sSzw1KewMtUbeLAv7uW0r",
  "frames": {
    "<node-id>": {
      "section": "home|wallet|trade|predict|play",
      "title": "Skai > Home - welcome - with CTA 1VH (1440 x 900px)",
      // parsed from title:
      "screen": "welcome",              // the function segment
      "variant": "with CTA",            // state/variant qualifier (nullable)
      "viewport": "1440x900",           // device size
      "device": "desktop|tablet|mobile",// derived from viewport width (1440=desktop, 768=tablet, 390ish=mobile)
      // implementation linkage:
      "page": "✅ Trade",               // the Figma PAGE this frame's section lives on (from pages.json); null if unmapped
      "readiness": "ready|wip|meta|unknown", // ready-for-dev, from the page-name emoji — see below
      "citedByFiles": ["src/..."],      // files whose comments cite this node-id (from code-node-citations.json)
      "implFiles": ["src/..."],         // hand-verified implementing file(s) — set during mapping pass
      "status": "done|partial|not-started|unknown",  // ⚠ carries NO width — see the breakpoint section
      "bpStatus": "unknown",             // the breakpoint verdict at THIS frame's own `device`
      "route": "/... or ?tab=...",      // where it renders in the app (if routed)
      "notes": "",                       // gaps, backend deps, deviations
      "verifiedAt": null                 // iso when last render-verified against Figma
    }
  },
  "breakpoints": {                       // family-level, written by apply-status.mjs
    "<section>/<family>": {
      "desktop": "renders", "tablet": "renders", "mobile": "missing",
      "worst": "missing",                // worst CODE verdict across the three
      "design": { "desktop": 46, "tablet": 64, "mobile": 108, "unplaced": 0 }, // DERIVED
      "designMissing": [],               // widths with zero frames — derived, not typed
      "at": "2026-08-20",                // provenance date of the verdicts
      "source": "route-overflow-sweep"   // which sweep produced them
    }
  }
}
```

## Title grammar (observed)

`Skai > <Section> - <screen function> [<state/variant>] (<W> x <H>px)`

- **Section**: Home / Wallet / Trade / Predict / Play (matches figma.txt sections)
- **screen function**: the surface — `welcome`, `sidebar normal`, `portfolio`, `spot - buy`, `market detail`, `casino lobby`, etc.
- **state/variant**: qualifiers like `with CTA`, `open - agentic support`, `empty`, `loading`, hover/active states
- **viewport**: `1440 x 900` (desktop 1VH), `768 x 1024` (tablet), mobile widths — the same screen recurs per device, which is why 1170 frames >> unique screens

## Readiness semantics (added 2026-07-28)

`readiness` answers *should this be built yet*; `status` answers *have we built it*.
They are independent — conflating them produces a worklist wrong in both directions.

Source is the **leading emoji of the Figma page name**, which is the convention the team
actually uses (Casey, 2026-07-28): ✅ → `ready`, 🚧 → `wip`, 📍/🌎 → `meta`.

Figma's own Dev Mode flag (`node.devStatus`, `READY_FOR_DEV|COMPLETED`) is **not readable
here**: the MCP plugin sandbox rejects the getter (`"devStatus" is not a supported API`)
and `get_metadata` omits it entirely. Only the REST API exposes it, and no Figma PAT exists
in this repo. Do not promise a devStatus-based sweep without one.

A section with no page entry gets `readiness: "unknown"` and is **reported**, never
defaulted to `wip` — an unmapped section must not masquerade as a deliberate WIP verdict.

## Why pages.json exists — the catalog cannot see what was never pasted

Section node lists are parsed from `~/Desktop/figma.txt`, a hand-maintained link dump. **Any
Figma page never pasted into it is structurally invisible to this catalog** — not
mis-catalogued, absent. That is the single root cause of the 2026-07-28 gaps: `🚧 Social`
(147 nodes), `🚧 Governance and Utilities` (155), `✅ Plinko` (20), `🚧 Hi-Lo` (16),
`🚧 Chicken` (5), `🚧 Towers` (117) had no section at all.

`pages.json` is the live inventory harvested straight from Figma, so `build-registry.mjs`
can diff itself against reality and **print any page no section covers**. The next page
David adds announces itself instead of silently missing.

Two counting rules it encodes, both learned the hard way:

- **`liveChildren` counts top-level children INCLUDING furniture** (`Directory`,
  `Breakpoint`, `Rectangle N`, `Vector N`), so it is an upper bound, not a target. Home
  looked 6 short and was 1; Mines and Blackjack looked 1 short and were complete.
- **Counting requires `setCurrentPageAsync` per page.** Pages load lazily and an unloaded
  page reports `children.length === 0` rather than throwing — a bulk read silently reports
  an empty file.

`rows > live` (Wallet is −8, Trade has 36) means some rows point at nodes that are not
top-level children of that page, which is why section-count subtraction understates gaps
and only an id diff settles them.

## Status semantics

**Revised 2026-08-26 (Casey's ruling).** Three statuses were added and `done` was
tightened. Until this date `done` had drifted in practice to mean "nobody spotted
a difference", which is how two `done` rows (coinflip, scratchers) came to be
taken against node sets that had since grown — the verdict was true when written
and nothing made it false when the frames changed.

- `done` — **MEASURED PARITY.** Geometry, type ramp and colour tokens were read
  off node data and compared against the rendered DOM at that frame's width. The
  row records the node id and the numbers. Not "looks right", not "implemented":
  a frame is `done` only when someone measured it and wrote down what they
  measured.
- `partial` — implemented, measured work remaining (name it in the reason)
- `not-started` — no implementing code
- `blocked-on-backend` — built or buildable, but **no source exists**. The row
  must name the exact missing relation or endpoint, because "buy an API key",
  "apply a migration", "backfill an index" and "this venue has no such concept"
  are different asks aimed at different people. 103 rows already use this.
- `frame-defect` — **the FRAME is wrong and the code is right.** Matching it
  would ship a bug. Deliberately distinct from `done` so the redraw stays
  visible to design, and distinct from `partial` so engineering is not blamed
  for a drawing error. Live examples: a paytable printing 60x/22x where the rail
  pays 50x/25x; a ladder labelling total-return as "Profit" (133% RTP if built);
  a legend advertising 500x against an 8x rail; GCB/GambleAware marks that are
  absent by design; fabricated winners sharing one bet amount. **Excluded from
  the parity denominator since Casey 2026-10-05 #2** and published as its own
  count: nothing is owed in code, so it is neither done nor open. `coverage.mjs`
  takes a frame out only when every row of its newest generation says
  `frame-defect` and one states the defect (40+ characters); a split generation
  or a visual verdict that resolves it elsewhere keeps it in. State the defect
  precisely (which node, what it prints, what is right), or the frame stays in.
- `furniture` — not spec at all: Directory banners, Breakpoint rulers, loose
  rectangles, FigJam stickies, one node its own author labelled "Unrecommended
  edit". Recorded so nobody re-discovers them, and **excluded from the parity
  denominator** — measured at 14–25% of nodes per page, so counting it makes a
  completion percentage permanently wrong.
- `unknown` — nobody has looked (default until the mapping pass runs)

⚠️ **An unrecognised status is now a LOUD ERROR, not a silent skip.** Until
2026-08-26 `apply-status.mjs` did `if (!VALID.has(row.status)) continue;`, which
discarded **140 of 1,931 rows (7%)** without a word — including every one of the
103 `blocked-on-backend` verdicts, the most carefully reasoned rows in the
catalog. The section then read as though nobody had audited it, which is exactly
the failure this file's own header describes for section discovery and refuses
for the breakpoint cell. Legacy spellings (`scaffolding`, `art-asset`,
`real-component`, `real-screen`) are mapped, not dropped.

Node-id citation in code (`citedByFiles`) is a *hint*, not proof of `done` — a frame
can be implemented without its node-id in a comment, and a cited node may be
aspirational. `status` is set only by the mapping pass, never inferred from citations alone.

## Breakpoint dimension (added 2026-08-20)

### The hole this closes

`status` above has **no width in it**. Measured across all 24 `status.*.tsv` on
2026-08-20: of **262 rows marked `done`, 223 said nothing about any viewport**,
and six sections — `governance`, `governance-account`, `governance-vaults`,
`social`, `wallet`, `play` — mentioned a width on **zero** rows.

So `status: done` meant *"done at whatever width the author happened to open"*,
overwhelmingly 1440. A responsive gap sitting behind a `done` row was invisible
to every report the catalog could produce, and therefore could never be
scheduled. It was not that the answer was wrong; there was no place to put one.

★ **`status` still carries no width, and must never be read as a desktop
verdict.** It is the legacy aggregate. The width answers live in their own
column, and they start at `unknown`.

### Two axes, and only one of them is typed

A width question has two independent halves. The old single column collapsed both:

| Axis | Question | Where it comes from |
|------|----------|---------------------|
| **DESIGN** | Is there a Figma frame at this width? | **DERIVED** from `registry.json` — every frame already stores a `device` parsed from its title's viewport |
| **CODE** | Does the implementation work at this width? | **Hand-authored**, column 6 of `status.<section>.tsv` |

Deriving the design axis is what makes this cheap: `governance`'s 114 desktop
frames / 0 tablet / 0 mobile becomes a `design-missing` verdict on ~70 rows with
**zero hand edits**, and it self-corrects the day those frames are drawn.
Nobody can typo it out of sync, and nobody has to re-type it.

⚠ **The derived counts are asymmetric in trustworthiness.** `section`, `family`
and `device` are all parsed from frame titles, and titles are labels, not
identities — roughly ten games carry a 375 frame *titled* as a different game
(`9442-17258` is titled Blackjack and is actually Darts). A **zero is strong
evidence** (nobody mistitles a frame into non-existence); a **nonzero count is a
hint**. Also count `kind === "screen"` only: `towers` has 67 frames of which 60
are furniture (`Rectangle N`, `Vector N`, `Screenshot …`).

### The breakpoints

`desktop 1440` · `tablet 768` · `mobile 375`. Confirmed from the catalogued
frame titles: 712 frames at 1440, 504 at 768, 578 at 375. Constants live in
`BP_WIDTHS` in `bp.mjs` — do not re-hardcode them.

### The column

`status.<section>.tsv` gains an **optional sixth column**:

```text
family <TAB> status <TAB> primaryFile <TAB> route <TAB> reason <TAB> bp
```

Grammar (whitespace-separated, order-independent):

```text
<width>=<verdict> [<width>=<verdict> …] [@<YYYY-MM-DD>[/<source-slug>]]

desktop=done tablet=renders mobile=broken @2026-08-20/games-375-sweep
```

**Why column 6 and not a sidecar file or three columns:**

- **Absent means `unknown`, so all 500+ existing rows default correctly with
  zero edits.** That was the hard requirement: 605 rows cannot be re-verified by
  hand, and a migration that made them *assert* something would be worse than
  the silence it replaced.
- Co-located with the row it qualifies, so it cannot drift and cannot orphan the
  way a parallel `bp.<section>.tsv` would.
- Column 5 (`reason`) used to absorb every remaining tab via `rest.join("\t")`.
  Verified before claiming column 6: **zero rows across all 24 files had more
  than five tab-separated fields**, so the slot was genuinely free. `reason` is
  now strictly column 5, and a row with a seventh field is **refused with an
  error**, not silently misparsed as a verdict.

### ★ The default is `unknown`, and it is NEVER inherited from `status`

A row with no column 6 reads `unknown` at all three widths. It does **not**
inherit column 2. If it did, every row someone marked `done` after checking 1440
would start asserting `done` at 375 — which is strictly worse than today's
silence, because it would *look verified*. `unknown` is the honest answer to a
question nobody asked, and it is what the coverage report counts as an
outstanding gap.

Likewise `apply-status.mjs` writes `bpStatus: "unknown"` onto every screen frame
**explicitly** rather than leaving the field absent, so a consumer cannot
mistake "no opinion" for "this build predates the field" and fall back to the
width-less `status`.

### The verdict vocabulary

| Verdict | Means |
|---------|-------|
| `unknown` | Nobody has looked at this width. **The default.** |
| `missing` | The surface does not render at this width **at all** — absent, not merely broken. |
| `renders` | Lays out at this width: no horizontal overflow, no clipped controls. **NOT compared to a Figma frame.** |
| `partial` | Usable at this width, named gaps remain — put them in the reason column. |
| `done` | Implemented **and** render-verified against the Figma frame at this width. |
| `broken` | Reachable but unusable — overflow, clipped controls, or the flow cannot be completed. |
| `not-started` | Verified that no responsive handling exists here (e.g. a fixed-width container). |
| `n-a` | This width is deliberately out of scope for this surface. **Never** use it to mean "not checked". |

Severity for worst-of rollups, worst first:
`missing` → `broken` → `not-started` → `partial` → `renders` → `done`.
`unknown` and `n-a` are excluded from that ordering on purpose — neither is a
code judgement, so neither may win a worst-of comparison and hide a real one.

`design-missing` is deliberately **not** in this list. It is derived, never typed.

#### `renders` is the rung an automated sweep is allowed to write

A Playwright pass that finds no horizontal overflow proves the page **lays
out**; it does not compare a single pixel to Figma. Writing `done` off such a
sweep is exactly the overclaim this dimension exists to stop. A later auditor
who actually compares the frame upgrades `renders` → `done`, and the coverage
report shows that climb happening.

#### ★ Worked example 1 — why `missing` is separate from `broken`

`/swap` measured **zero horizontal overflow at 375** on 2026-08-20. It passed
because there is no swap UI at 375 at all: the string "Swap" appears 6× at 1440,
6× at 768 and **0× at 375** — the route resolves to `/portfolio` and the panel
never mounts.

**"No overflow" and "the feature is there" are different facts, and one `status`
column cannot tell them apart.** Neither can an overflow number. `missing` is
the rung that separates them, and it ranks *worst of all*: a broken feature is
at least reachable and gets reported by its users, whereas an absent one looks
healthy from every automated angle.

#### ★ Worked example 2 — wired ≠ renders

`status.slide.tsv` says the Slide route is **"FULLY WIRED"**, and warns against
correcting it. True, and irrelevant: the route registers and the page then
throws into the error boundary (`DialogTitle` outside a `Dialog`) at 1440, 768
**and** 375. Seeding it `mobile=broken` with desktop passing would have been
wrong in the direction that hides an outage — hence `desktop=broken
tablet=broken mobile=broken`.

### Provenance tags — where the scope of a claim lives

The `@YYYY-MM-DD/source-slug` token is not decoration. **A verdict is bounded by
its tag**, which is what lets a weak rung like `renders` be applied in bulk
without overclaiming. Tags in use:

| Tag | Method, and what it does NOT cover |
|-----|------------------------------------|
| `@2026-08-20/route-overflow-sweep` | Route loaded in its **default state** at 1440/768/375 on real production DOM in a signed-in session. Measured `documentElement.scrollWidth − innerWidth`, every element whose box escapes the viewport **excluding** those inside an `overflow-x:auto/scroll/hidden` ancestor, and hard-clipped text. ⚠ **States reached by interaction were not entered**, and nothing was compared to Figma. |
| `@2026-08-20/games-375-sweep` | Whether a game's bet→settle flow is **completable** at 375. ⚠ Says nothing about Figma parity, and (except where a width is written explicitly) nothing about 1440/768. |
| `@2026-08-25/games-375-routing` | The seven modal-only casino games (keno, towers, bingo, video-poker, rps, fortune-wheel, roulette) after each was given a `/play/<slug>` route. Loaded each route at 375×812 in a signed-in dev session and measured, on the **mounted** game surface: the effective transform scale, the rendered box of every control (`getBoundingClientRect`, already post-transform), and **reachability** — for every control, whether a clipping ancestor puts it past the edge with no user-scrollable path to it. Bar: bet amount, currency toggle, primary action and result all reachable, no horizontal page scroll, primary CTA ≥ 44px. ⚠ Nothing compared to Figma — six of the seven have a mobile frame and none was opened. ⚠ Nothing measured at 1440/768. |

When you run a new sweep, add a row here. A tag with no entry is a verdict
nobody can audit.

### ★ Three traps that made this dimension lie, all found on 2026-08-25

Every one of them returned a **reassuring** answer, which is why none was
caught by review — nobody audits a green result. Any future sweep writing
column 6 should be checked against all three.

1. **Selecting a component by a class its parent contributes.** A sweep keyed
   off `.rounded-2xl.border.border-green-coal-100` found *nothing* on four
   games — because `cn` is tailwind-merge, so a child that passes its own
   `border-*` DROPS the parent's class. It fails as "surface not found", which
   reads like a broken route. **Never identify a component by a class the child
   can override.**
2. **`scrollLeft` writes succeed on `overflow:hidden`.** The value sticks, so a
   probe that writes and reads back reports a *clipped* container as
   scrollable. `hidden` gives the user no scrollbar, no wheel and no touch pan.
   Require a computed `overflow-x` of `auto`/`scroll` before counting anything
   as reachable — script-reachable is not user-reachable. (Related: a
   *synchronous* read after the write reports 0 even on a container that does
   scroll, because `scroll-behavior` is `smooth`. Force `auto`, write, wait a
   frame, then read.)
3. **A probe that measures an absent component finds no defects in it.** Zero
   and not-present are the same number. One run reported "all controls
   reachable" on four games because it measured before the game mounted and
   scored the app shell. **Every probe needs a positive control** — assert the
   subject is present, and emit a distinct `NOT-MOUNTED` outcome rather than a
   zero.

★ And the reason a clipped control survives a page-level check: an
`overflow-hidden` ancestor **swallows its own overflow**, so
`documentElement.scrollWidth − clientWidth` stays ≤ 0 while controls sit off the
edge of an inner panel. **Neither control size nor document overflow is
evidence of reachability.**

### How a future auditor records a per-width verdict

1. Open the row in `status.<section>.tsv` for the family you verified.
2. Append (or edit) column 6 — a real TAB, then the cell. Write **only** the
   widths you actually measured; leave the rest off, and they stay `unknown`.
   Serialising an `unknown` back out is not an error, it is just noise —
   `formatBpCell` omits them.
3. Stamp provenance: `@<the date you measured>/<sweep-slug>`, and add the slug
   to the tag table above if it is new.
4. Run `node figma-catalog/bp-report.mjs`. It **exits 1** on a malformed cell,
   so a typo cannot become a silent blind spot.
5. Re-run the pipeline below so `registry.json` picks it up.

Do **not** batch-fill widths you did not measure. A row left `unknown` shows up
as an outstanding gap in the coverage report, which is the entire point; an
invented verdict does not, which is the failure being fixed.

### Reading it back

- `registry.frames[<node>].bpStatus` — the verdict at **that frame's own
  `device`**. A frame whose title carried no parseable viewport gets `unknown`:
  that is a title-grammar gap, not a responsive gap.
- `registry.breakpoints["<section>/<family>"]` — the full triple, the `worst`
  rollup, the derived `design` counts, `designMissing`, and the provenance.
- `node figma-catalog/bp-report.mjs [--gaps] [--hygiene]` — the coverage table,
  the design gaps, and the actionable list.

`build-registry.mjs` carries `bpStatus` across a rebuild the same way it carries
`status`. It has to: a bare `build-registry` run would otherwise reset every
width verdict to `unknown`, which is the same shape of silent-wipe bug that
destroyed 920 `vverify` markers on 2026-07-28.

### Baseline, so drift is measurable

Immediately after the dimension was introduced (2026-08-20):

```text
COVERAGE: 116/595 rows (19%) carry a verdict at ≥1 width.
  desktop   97/595    96 renders, 1 broken
  tablet    98/595    96 renders, 2 broken
  mobile   116/595   104 renders, 10 broken, 2 missing
```

Compare, do not memorise — the denominator grows as sections are added. **The
number that must never fall is the count of rows carrying a verdict.**

## gaps.tsv — the public gap line per open frame (added 2026-11-13)

skai.trade/status lists, under each page, the frames still open on it, each with
one or two plain sentences on what differs from its board, so a tester can tell a
known gap from a new bug (Casey, 2026-11-13: public, plain UI gaps only; every
page, games first; a short line written from the notes and kept in the catalog).

| Column | Content |
|--------|---------|
| `fileKey` | the frame's Figma file |
| `node` | the frame's node id, dash form |
| `kind` | exactly the one the frame's status implies (`kindOfStatus`): `ui` for `partial` (the build differs from the board, or has not been compared with it yet), `backend` for `blocked-on-backend`, `not-built` for `not-started`, `unchecked` for a live frame no status row covers or any other status |
| `gap` | the public line: 1 to 240 characters. A `backend` line reads exactly `Waiting on backend work.`, and no other line opens with "Waiting on backend" |
| `notesSha` | the first 12 hex of sha1 over the frame's `registry.json` `notes` when the line was written |
| `writtenAt` | `YYYY-MM-DD` |

The kind follows the status so a fold that moves a frame's status has to move its
line too: a `partial` frame's line labelled `unchecked` is refused. (The first
writing pass labelled 88 partial frames never compared with the board
`unchecked`; they went in relabelled `ui`, which covers "not yet compared".)

**A line is plain** (`lineProblems` in `gaps.mjs`). It holds none of:

- an invisible character (zero-width, soft hyphen, direction marks);
- a path or file: `src/`, `modules/`, `supabase/`, `scripts/`, any `word/word/word`,
  a `/` followed by a file extension, or a code file name (`.ts`, `.tsx`, `.mjs`,
  `.json`, `.sql`, `.go`, `.sol`, `.svg`, `.yaml` and the rest of the list);
- a link or an address (`http://`, `www.`, `figma.com`, `name@host`);
- a hex run: `0x` and three or more hex digits, so an address cut short
  (`0x5B41...0002`) counts, while the `0x184` inside a size like `130x184` does
  not; or seven or more hex digits anywhere, glued to a word or not, that mix
  digits and letters (so `sha3423cec` is refused, and "defaced", "feedback" and
  the figure 1000000 pass);
- a node id: an optional `I` or `i` (an instance id), four or more digits
  (every node id in the three files starts at 2005 or above), a colon, dash or
  en dash (spaces allowed), digits; four or more digits on both sides of a
  slash; or three or more digits on both sides of a colon (a sub-node id like
  `976:357`). ISO dates and year ranges (`2024-2026`, two years from 19xx or
  20xx) are set aside first. `pays 3:2`, `16:9`, `35:1`, `100:1`, `0:30`,
  `1-10`, a score of `2-1`, `100-500 SKAI` and the board size `1440/900` pass;
- a code identifier: a word with a lower-case letter right before a capital
  (`MinesBetPanel`, `useBetCurrency`) or a `snake_case` word, unless it is on the
  allow-list of names the app prints (`sUSD`, `PnL`, `DeFi`, `TVL`, `NFT`,
  `Skaiscan`, `USD`, `USDC`, `BTC`, `ETH`, `MoonPay`, `DexScreener`, `CoinGecko`,
  `SkaiPay`, `OpenSea`, `TikTok`, `iPhone`, ...). The game names need no entry:
  none has a capital inside a word;
- a reference into the catalog's process: `HQ-` or `HQ` with a number, `wave`
  with any number, `round` with a number unless it reads "round N of M" with an M
  of one or two digits standing alone (so "round 27 of 2026-10-27" counts), `lane`
  with a number of two digits or more, a `w80` or `L149` id in either case,
  `P067` or `Q18`, an issue or report number of two digits or more (`#77`),
  `ruling` in any form, `commit`. A game word passes: a Crash round, Round 1 of 3,
  Rounds played, Plinko lanes, lane 3, a wave animation, a Nonce field, a #1
  rank;
- on any kind but `backend`, a backend part by name: relay, keeper, edge
  function, RLS, hot key, endpoint, contract address, smart contract, RPC,
  indexer, cron. "Contract" alone is a perps word (Hot contracts) and passes;
- a name from the team list, or a capitalised name followed by asked, said,
  wants, ruled, reported and the like.

A line that fails is refused, never trimmed.

**What fails `catalog:check`**: a malformed row, a line that is not plain, a kind
the frame's status does not imply, a second line for one frame, a line for a
frame the catalog does not hold. **What is only counted**, as warnings the
writing pass works down: open frames with no line, stale lines (`notesSha`
differs from the frame's notes now, so the line was written from notes that have
since moved), and lines for frames that are no longer open.

**Open** means what `figma-parity.json` counts as `open`, genuine minus done:
every in-scope `coverage.json` `frameStatuses` entry not `done`, plus every
`liveOnly` frame. `openFramesByPage` refuses a page whose list does not come to
that number, and the emitter imports it, so the catalog and the feed cannot
disagree on which frames are open.

**What ships.** Each page's `openFrames` in `figma-parity.json` holds only the open
frames with a line to show: the line `gaps.tsv` holds, or, for a frame blocked on
backend work with none, `Waiting on backend work.` (`autoLine`). The page's whole
open list is counted against its `open` first. A frame with neither ships
nothing; the page's `open` figure still counts it. Anything wrong with the gap
lines (a refused line, a count that does not agree, a catalog without
`gaps.mjs`) ships the feed without `openFrames` and a warning: the parity figure
never waits on the gap lines.

**Every fold rewrites the lines of the frames it touches.** A writing pass hands
over JSON items `{fileKey, node, kind, gap, notesSha, closedOnMain?}`:

```sh
node figma-catalog/gaps.mjs fold <lines.json>...                     # dry run: new, replacing, refused (with why)
node figma-catalog/gaps.mjs fold <lines.json>... --write --at 2026-11-13
npm run catalog:check
```

A refused item is listed with its reasons and left out; an accepted one replaces
the frame's existing line. An item with a non-empty `closedOnMain` is refused:
its writer found the residual already closed on main, so the frame wants a
re-check in the next catalog fold, not a public gap. Never name this table
`status.*.tsv`: three scripts read every file with that prefix as frame status
rows.

## Rebuild

`node modules/skai-ui/figma-catalog/build-registry.mjs` (from the Skai-Trading working
copy; `node figma-catalog/build-registry.mjs` from inside skai-ui) — merges section node lists + titles.tsv +
code-node-citations.json into registry.json. Idempotent; preserves any hand-set
`implFiles`/`status`/`notes`/`verifiedAt` from the prior registry (keyed by node-id).

## Full pipeline (regenerate everything)

Since 2026-09-09 the order is enforced by `pipeline.mjs`, which is what the skai-ui
npm scripts call. From inside `modules/skai-ui`:

```sh
npm run catalog          # node figma-catalog/pipeline.mjs         — regenerate every derived file
npm run catalog:check    # node figma-catalog/pipeline.mjs --check — same, exit 1 if any derived file was stale
npm run catalog:drift    # node figma-catalog/pipeline.mjs drift   — live/ → snapshot → validate → figma-drift
npm run catalog:harvest  # node figma-catalog/harvest.mjs          — the Figma harvest loop (README.md)
```

`pipeline.mjs` runs, in this order and stopping at the first non-zero exit:

```sh
coverage.mjs --check      # refuses a short harvest BEFORE anything is rebuilt
build-registry.mjs        # frames + titles + citations → registry.json (carries hand-set fields forward)
families.mjs              # roll frames → families.json (+ proposedStatus prior)
apply-status.mjs          # fold status.<section>.tsv → per-frame status/route/notes
apply-verify.mjs          # fold vverify.<section>.tsv → visual verdicts  ← MUST FOLLOW apply-status
catalog-view.mjs figma-frame-catalog.md   # the path is an ARGUMENT; `> file` writes nothing on Windows
bp-report.mjs             # breakpoint coverage; EXITS 1 on a malformed column 6
coverage.mjs              # where we are: live frames vs catalog rows → COVERAGE.md
```

Afterwards it compares every frame's hand-set fields against the registry it started
from and exits 2 if a surviving frame lost `implFiles` or `verifiedAt`. The order
matters: the committed registry on 2026-09-08 carried 163 frames as `done` whose own
vverify rows said `partial`, because apply-status had been the last step run.

The scripts can still be run one at a time from inside the repo (drop the
`modules/skai-ui/` prefix when doing so from Skai-Trading), but only in this order.

## coverage.mjs — the progress tracker (added 2026-08-26)

`node figma-catalog/coverage.mjs` writes **[COVERAGE.md](COVERAGE.md)** and
`coverage.json`: per Figma page, how many top-level nodes are live, how many are
furniture, how many genuine frames a catalog row covers, the status breakdown,
and **both drift directions**. It takes no hand-maintained input.

It exists because coverage was being read off row counts, and **row counts are
wrong in both directions at once** — one rollup row covers 30 frames (`status.dice.tsv`
is a single row naming 19 live ids), while 14–25% of the nodes on a page are
furniture that can never be built. The denominator is therefore LIVE GENUINE
FRAMES, and rows are matched onto them **by node id, never by title**.

Four things it refuses structurally:

- **A short harvest.** `live/_pages.json` records the authoritative live child
  count per page; the script exits 1 if any `live/*.tsv` does not have exactly
  that many rows. A lost chunk shrinks the denominator and *raises* the
  percentage — it fails in the flattering direction, which is the direction
  nobody reviews.
- **A title match.** Slide's desktop assembly is titled "Towers". Every match is
  by node id, scraped from anywhere in the row.
- **One drift direction.** Live-only and catalog-only are both always printed.
  Equal totals hide an equal-sized swap.
- **A guessed node id.** `points-game/index.ts:5542-5545` yields the token
  `5542-5545`, which is shaped exactly like a node id. Candidates are accepted
  only if the catalog already knows them or Figma confirms them
  (`live/_resolved.json`); everything else is counted and sampled, not silently
  dropped.

⚠ **`pages.json.liveChildren` is stale and must not be used for coverage.**
Measured 2026-08-26: Home 2 recorded 129 against a live 168, Governance 260
against 331, Home 1 227 against 254, Coinflip 37 against 45 — 13 pages wrong.
`live/_pages.json` supersedes it and records the harvest script that made it.

`bp-report.mjs` writes nothing, so its position is free — but run it after any
edit to `status.<section>.tsv`, because it is the only thing that validates
column 6 outside of `apply-status.mjs` itself.

### ⚠ `apply-verify` MUST run AFTER `apply-status`, and this list used to omit it

Both scripts write the **same** `status` and `notes` fields. `apply-status` rewrites `notes`
wholesale from `status.<section>.tsv`, so running it *after* `apply-verify` **strips every
`[vverify: …]` marker and overwrites the visual verdicts** — observed 2026-07-28: a bare
`apply-status` run removed **920** vverify markers and flipped `partial` → `done`, i.e. it
manufactured false "finished" verdicts on screens a screenshot pass had judged incomplete.

`apply-verify.mjs` was missing from this list entirely, so following the documented
pipeline after any verification sweep destroyed that sweep's output. **If you run
`apply-status`, you must re-run `apply-verify` behind it.**

**Canary — compare, do not memorise a number.** The check is that the marker count must
never DROP across a rebuild:

```sh
cp registry.json /tmp/reg.before.json     # before the pipeline
# …run build-registry → families → apply-status → apply-verify → catalog-view…
python -c "print(open('/tmp/reg.before.json',encoding='utf-8').read().count('vverify:'), \
                 open('registry.json',encoding='utf-8').read().count('vverify:'))"
```

Equal is correct; higher is fine (new frames matched existing verdicts); **a drop toward 0
is this bug** — `git checkout -- registry.json` and re-run in the right order. An absolute
figure rots: this doc said "expect ~920" and was already wrong by 2026-07-29 (930) simply
because the catalog had grown, which briefly looked like a defect and was not.

`catalog-view.mjs` writes to the stdout **stream** and also accepts an explicit output path
(`node … catalog-view.mjs out.md`). It previously wrote to the literal path `/dev/stdout`,
which throws `ENOENT C:\dev\stdout` on Windows — see `recurring-issues.md §271`.

- `status.<section>.tsv` (family <TAB> status <TAB> primaryFile <TAB> route <TAB> reason
  [<TAB> bp]) is the DURABLE source of verified status — hand/agent-authored per
  `VERIFY_BRIEF.md`. The optional sixth column carries the per-breakpoint
  verdicts; see **Breakpoint dimension** above. `reason` is now strictly column
  5 and **must not contain a TAB** — a seventh field is refused with an error
  rather than misparsed as a width verdict.
  `apply-status.mjs` is what writes authoritative `status` into registry.json;
  build-registry alone leaves frames `unknown` until apply-status runs.
- `families.json.proposedStatus` (likely-done/partial/not-started) is only a
  citation-count PRIOR for triage — never authoritative.

## vverify tables — one per section, and one per batch (added 2026-12-12)

A visual verdict is a line `node-id <TAB> verdict <TAB> shot <TAB> note` in a vverify
table. Two file names bind to a section:

- `vverify.<section>.tsv` — the section's shared table. Every lane and wave before
  2026-12-12 appended here.
- `vverify.<section>.<HQ-n>.tsv` — one batch's own table, named for the HQ item that
  wrote it (`HQ-` and a number from 1, no leading zero). It holds the lines the batch
  would otherwise have appended to the shared table, and only for its own frames.

Why the second form exists: every HQ batch of a section that wrote a verdict claimed
the shared table, and a claim is held until the work is live (10-18 h). So the batches
of one section ran one at a time, seven Wallet 2 batches over three to five days. A
batch's own table is claimed by that batch alone.

How a table binds (`vverify-tables.mjs`, read by `coverage.mjs` and `apply-verify.mjs`):

1. The whole name between `vverify.` and `.tsv` is tried as a section first, exactly as
   before, so no file that bound before binds differently.
2. Only if that is not a section, a trailing `.HQ-<n>` is split off and the rest must be
   a live section (`pages.json` `pages[].sections`) or a retired one
   (`retiredSections`). A retired section's batch table binds at the lowest precedence,
   as its shared table does, and like it reaches `coverage.json` but not `registry.json`.
3. Anything else, `vverify.wallet-2.HQ-012.tsv` or `vverify.nosuch.HQ-5.tsv` say, is
   reported as mapping to no page and is not applied.

Which line wins: a later line still replaces an earlier one. The shared tables apply
first, in the order they always did, and the batch tables after all of them, lowest HQ
number first. So a batch's line stands where appending it to the shared table would have
put it, and a later batch's line on a frame beats an earlier batch's. One consequence:
a line appended to the shared table later does **not** beat a batch table's line on the
same frame. To record a newer verdict for a frame a batch table names, write it in a
newer batch table, or fold the batch table into the shared one first (append its lines
at the end of `vverify.<section>.tsv` and delete the batch file; the result is the same).
So nobody has to remember this, `coverage.mjs` prints every frame a batch table decides
over a different verdict in its section's shared table, on stderr, one line a frame
(the batch file, the node, its verdict and the shared verdict it beat), and COVERAGE.md
names each such batch file with its count. A batch line that agrees with the shared
table's last line, or decides a frame no shared table names, is not reported.

`coverage.mjs --self-test` and `apply-verify.mjs --self-test` pin the binding and the
order.


## Two data sources that will mislead you (added 2026-08-27)

### `live/*.tsv` TRUNCATES the name column at 20 characters

The harvested node inventory is authoritative for **id, type, width, height and
visibility only**. Its `name` is capped at 20 chars.

`Skai > Play > Casino` is exactly 20 — so on the Play page and every game page,
**every screen frame collapses to one identical title.** Blackjack, Bingo,
Scratchers and Keno are indistinguishable in the cache.

Two things this has already caused:

- The `✅ Bingo` page holds a frame titled `Skai > Play > Casino > Scratchers
  (1440 x 900px)` and another titled `… > Blackjack (375 x 812px)`. Invisible in
  the cache; obvious in node data.
- A cached-vs-live drift run reported **1,631 RETITLED**, which is almost
  entirely this cap — a truncated title never equals its full counterpart.

★ **Never identify a frame from `live/*.tsv`'s name.** Read node data. And if a
whole page's frames appear to share one title, suspect the cap before suspecting
the designer.

Pages refreshed with full titles on 2026-08-27: `9003-112414` (blackjack),
`9390-18296` (bingo). **The other ~48 page files are still truncated.**

### `registry.status` is only as fresh as `code-node-citations.json`

`build-registry.mjs` derives `implFiles` — and therefore `not-started` — from
that index. It had **no regenerator** until 2026-08-27 and had gone five weeks
stale, so every surface built after 2026-07-21 read as unbuilt. A work list
selected on `status === "not-started"` sent lanes to rebuild **29 of 123 frames
that already existed**.

★ **Run `node figma-catalog/scan-citations.mjs` before sizing any wave off
`registry.status`**, then `build-registry.mjs` → `apply-status.mjs` →
`coverage.mjs`. Check the index's own `generated` field when in doubt.

The scan indexes a node id only when the catalog already carries that frame, so
it can confirm coverage but never invent it; id-shaped tokens with no frame
behind them are reported, not indexed. Dates are excluded explicitly — `\d+-\d+`
also matches `2026-08-27`, and a false citation is worse than a missing one
because it takes work off the schedule rather than adding it.
