# #296 Enamel plate: token table for `packages/tokens/src/tokens.ts`

DESIGN.md on branch `design/296-enamel-plate` is the source. This table maps today's names to Enamel plate values so the change is mostly a value swap. Contrast ratios are in `contrast-pairs.json` (41 pairs, all pass).

## Colour: semantic tokens (names kept)

| Token | Light old → new | Dark old → new | Role change |
|---|---|---|---|
| `bg-dock` | `#111317` → `violet-950 #1A1033` | `#0B0D11` → `night-1000 #0A0810` | Status bar, toasts, tooltips only (the dock is gone) |
| `bg-tray` | `#F2F3F6` → `mist-100 #F0EBE3` | `#0B0D11` → `night-925 #16121F` | **Now recess** (inputs, tiles, tracks, drop slots, skeleton, offline note). Tray backgrounds move to `bg-ground` |
| `bg-sheet` | `#FFFFFF` → `#FFFFFF` | `#151921` → `night-900 #1D1828` | White plate |
| `bg-ios-canvas` | `#F2F2F7` → `var(--bg-ground)` | `#0B0D11` → (follows `bg-ground`) | Alias of ground |
| `bg-elevated` | `#F8F9FB` → `#FFFFFF` | `#1C222D` → `night-850 #2C2638` | **Now raised only** (thumb, menus, drag). CAD tiles, AI diff panel, lock/info cards move to `bg-tray` |
| `text-primary` | `#111317` → `porcelain-950 #15121C` | `#F3F4F6` → `night-50 #F4F1F8` | — |
| `text-secondary` | `#4B5563` → `mist-700 #4A4458` | `#D1D5DB` → `night-200 #D2CBDD` | — |
| `text-muted` | `#636A75` → `mist-600 #645D70` | `#9CA3AF` → `night-300 #A69FB3` | — |
| `border-hairline` | `rgba(17, 19, 23, 0.08)` → `rgba(26, 16, 51, 0.08)` | `rgba(255, 255, 255, 0.08)` → `rgba(238, 228, 255, 0.1)` | Row dividers inside plates |
| `border-strong` | `rgba(17, 19, 23, 0.16)` → `rgba(26, 16, 51, 0.22)` | `rgba(255, 255, 255, 0.16)` → `rgba(238, 228, 255, 0.26)` | — |
| `signal-focus` | `#1D4ED8` (same) | `#60A5FA` (same; R9 carry-over) | — |
| `signal-focus-bg` | `#EFF6FF` (same) | `rgba(37, 99, 235, 0.16)` → `cobalt-950 #172554` | Opaque |
| `signal-clear` / `-text` / `-bg` | same | `-bg` `rgba(15, 138, 95, 0.16)` → `emerald-950 #0E2A20` | Opaque |
| `signal-amber` / `-text` / `-bg` | same | `-bg` `rgba(194, 109, 0, 0.18)` → `amber-950 #33240A` | Opaque |
| `signal-redline` / `-text` / `-bg` | same | `-bg` `rgba(217, 45, 32, 0.18)` → `crimson-950 #3A1518` | Opaque |
| `btn-primary-bg` | `#111317` → `marigold-300 #F5BD54` | `#2563EB` → `porcelain-50 #F7F3EC` | The one primary action |
| `btn-primary-fg` | `#FFFFFF` → `violet-950 #1A1033` | (same as light) | Tests that use it as "white" need `white` instead |
| `btn-ai-bg` | `var(--signal-focus)` (same) | `#2563EB` (same) | — |
| `interlock-bg` | `var(--bg-tray)` (now recess) | `#1C222D` override → **remove** (follows `bg-tray`) | — |
| `interlock-blocked-bg` / `-border` | same | same | — |

## Colour: new tokens

| Token | Light | Dark |
|---|---|---|
| `bg-ground` | `porcelain-50 #F7F3EC` | `night-950 #100D16` |
| `bg-plate-hero` | `violet-900 #22154F` | `violet-700 #3D2594` |
| `text-on-hero` | `#FFFFFF` | (same) |
| `text-on-hero-meta` | `violet-200 #D7BEFF` | `violet-100 #EEE4FF` |
| `border-control` (R9 carry-over) | `mist-500 #857D90` | `night-500 #7E7790` |
| `border-on-hero` | `rgba(215, 190, 255, 0.28)` | `rgba(238, 228, 255, 0.24)` |
| `signal-focus-on-hero` | `cobalt-400 #60A5FA` | (same) |
| `nav-current-bg` / `nav-current-fg` | `var(--bg-plate-hero)` / `var(--text-on-hero)` | (follow) |
| `capacity-over-a` / `capacity-over-b` | `crimson-200 #FBD5D0` / `crimson-100 #FDECEA` | `crimson-900 #4A1A1D` / `crimson-950 #3A1518` |

## Primitives

Remove: `obsidian-*`, `alabaster-100`, `ios-gray-100`, `slate-*`. Three web files still use them directly and must move to semantic tokens first: `apps/web/src/shell.css` (lines 201, 453, 723), `apps/web/src/asset-types.css` (line 6), `apps/web/src/locations.css` (line 251). Add: `violet-950/900/700/200/100`, `marigold-300`, `porcelain-50/950`, `mist-100/500/600/700`, `night-1000/950/925/900/850/500/300/200/50`, `cobalt-950`, `emerald-950`, `amber-950`, `crimson-950/900/200/100`. Keep `white` and the status primitives.

## Type (`fontFamilies`, `webType`, `nativeType`)

- Add `fontFamilies.display = "'Barlow Semi Condensed', Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"`. Load Barlow Semi Condensed 700 (OFL) on web and in Expo; load Geist in Expo too (phones drop SF/Roboto).
- `webType`: `title-page` display 31/700/1.2 · `title-section` display 20/700/1.3 · **new** `row-title` sans 16/600/1.375 · `body` sans 16/400/1.375 · `meta` sans 13/500/1.38 · **new** `pill` sans 13/600/1.54 · `telemetry` mono 13/500/1.34, letter-spacing 0 everywhere.
- `nativeType` (iOS and Android alike): `large-title` display 39/700 · `title-page` display 25/700 · `title-section` display 20/700 · `body` 16/400 · `body-large` 16/500 · `meta` 13/500 · `telemetry` mono 16/500; add `pill` 16/600 and `row-title` 16/600. Weight type must allow `700`.

## Shape, spacing, sizes

- `radius`: `xs 4 · sm 8 · md 12 · lg 16 · sheet 20 · xl 24 (new) · pill 9999`.
- `spacing`: add `page: 28`; the rest unchanged.
- `controlHeight.web`: all `40`. `controlHeight.native`: `button 56`, `buttonFloor 56`, `input 48`.
- New dimensions to tokenise: top bar `72`, nav plate `56` (items `44`), status bar `30`, web row `48`, phone row `64`, tab bar plate `64` (cells `64×56`, current `72×56`, inset `16`/`26`), `+` plate `64`, list plate `280`, planner slot `124×136`, page gutter `28` web / `16` phone, plate gap `16` web / `12` phone.

## Shadows and motion

`shadows` and `motion` values: see `motion-spec.json` (same numbers as DESIGN.md). `motion.easeInOut` becomes `cubic-bezier(0.65, 0, 0.35, 1)`; `reducedFadeDuration` becomes `200`; add `settle`, `sheet` and `drop` springs, `lift`, `openRecord` and the tempo set. `motionFor(true)` keeps 1:1 drag and returns `fadeDuration: 200`.

## Tests to update in the same PR

- `design-md.test.ts`: typography count is now 7; spacing/rounded gain `page` and `xl`.
- `contrast.test.ts`: the matrix now states 41 ratios; rebuild `pairs` from `contrast-pairs.json` (same order and scheme).
- Theme keys: the 22 documented keys are unchanged in name; add the new keys after them in `themeKeyToCssToken`.
