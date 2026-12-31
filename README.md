# Web visual review: Work report, "Day by day" (#1707)

Verdict: **FAIL**, for head `15e947c1d3a246719b8b2030dd76f76ce0d4a763`.
Reviewer: Claude Opus 5.6, independent of the build. Merge base: `3af94971afeeb11d6ae7d43b099a3a06ad3f43e1`.

## Heads
Most report checks ran on `5cafa0d4e80f16d81a7fcba594f432bfe44e348d`, loading and failure states on `d8a9597a`, and the search text, Late list, return, focus, Overview link and recordings on `15e947c1`. Between them only `apps/web/src/reports/work/work-now.ts`, `apps/web/src/work-orders-model.ts` and tests changed: no CSS, layout, server or report-screen change.
Clock and count in a shot tell them apart: 34 unfinished is the first head, 43 the second, 45 the last.

## Method
Headless Chromium through Playwright against a running Hum (repo dev command, own PostgreSQL). Site clock: America/Chicago, Thu 31 Dec 2026, about 03:37 to 03:55. 200% zoom means a 720 CSS px viewport at device scale 2. Files named `sim-*` have network answers delayed or replaced in the browser. `text150-*` multiplies computed font sizes by 1.5. No screen reader was run.

## Seeding
All names are invented. 1,088 orders were created and moved with Hum's own `createRecord` and `updateRecord`, then their event, audit and order dates were set back in bulk in throwaway databases. `DOT ...` and `Replace seal` jobs were added later to test look-alike text.

## Findings
| | Where | Evidence |
| --- | --- | --- |
| F1 major | Back from a job loses row, scroll and focus after Show more, and focus in the drawer | `video/defects.mp4` 0:05 to 0:17, `images/return-*` |
| F2 | Start line strikes through Came in / Went out on narrow charts | `images/chart-year-390.png`, `chart-weeks84-390.png`, `chart-unknown-*.png`, `chart-p1-320.png` |
| F3 | Start and end figures printed on the data line | `images/chart-unknown-390.png`, `chart-p1-320.png`, `chart-week-390.png`, `chart-ended-390.png`, `chart-unknown-1440.png` |
| F4 | Start and end figures swap sides on a one-day choice | `images/chart-today-390.png`, `drag-limit-Start-1440.png` |
| F5 | "Work changed while loading." appears out of sight | `video/defects.mp4` 0:25 on, `images/sim-changed-as-pressed-*.png` |
| F6 | Keyboard focus lost after the first filter is picked | text report |
| F7 minor | Overview link 16px right of the card's other text (first noticed by the builder) | `images/link-indent-*.png` |

`video/journey.mp4` is the full journey, `video/dots.mp4` the search-text change, both on the final head. `scripts/` holds the seeding and Playwright scripts with machine paths replaced by placeholders; no passwords or sessions.
