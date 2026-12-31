# Web visual recheck of PR #1766 at 49ca62a271d5f31ce4c63f522c16cd7b402e4cc8

FAIL. A normal double press on Review change moves another job's part before the review can be read.

Setup: Chromium 159.0.8154.112 headless, light theme, 320x720 and 1440x900. Input was Playwright's keyboard and mouse, and every logged press was `isTrusted`. Signed in as the fixture Planner. All data is invented. Batches used small sites with no storekeeper and reserved parts counted as kitted. The source job starts Ready and loses it. Every run had fresh jobs.

`first-reproduction.jsonl` ran on the dev server. Everything else ran on `vite build` output of the same head with a small proxy to the same server. `results/loaded/` holds earlier runs on an overloaded machine: the same outcome, unreliable timings, not in the table.

Times are in ms from the first key-down or mouse-down. "Painted" is the first task after the animation frame that held the review. `confirms` counts confirm requests; `before` and `after` are held quantities read from the server.

"refresh-key", "refresh-mouse", "lost-unapplied-three-enters" and "lost-unapplied-mouse" are three quick presses, because the button says Review change in between. Others are two.

| Case (results file) | 320 moved | 320 ms from paint to confirming press | 320 pressed before paint | 1440 moved | 1440 ms | 1440 before paint |
|---|---|---|---|---|---|---|
| lost-applied-key | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| lost-applied-mouse | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| lost-unapplied-mouse | 5 of 5 | 11 to 85 | 1 | 0 of 5 | - | 0 |
| lost-unapplied-three-enters | 5 of 5 | 20 to 105 | 0 | 4 of 5 | 38 to 109 | 0 |
| lost-unapplied-two-enters | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| previous-head-key | 0 of 10 | - | 0 | 0 of 10 | - | 0 |
| previous-head-mouse | 10 of 10 | 16 to 84 | 3 | 0 of 10 | - | 0 |
| refresh-key | 5 of 5 | 41 to 108 | 1 | 5 of 5 | 20 to 84 | 0 |
| refresh-key, paint at | 3 of 5 | 1 to 1 | 2 | 4 of 5 | 1 to 1 | 3 |
| refresh-key, paint after press | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| refresh-mouse | 5 of 5 | 11 to 81 | 1 | 0 of 5 | - | 0 |
| refresh-two-enters | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| review-change-double-click | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| review-change-key-delayed, paint at | 14 of 15 | - | 14 | 12 of 15 | - | 12 |
| review-change-key-delayed, paint after press | 0 of 15 | - | 0 | 0 of 15 | - | 0 |
| review-change-key-natural | 20 of 20 | 13 to 111 | 0 | 20 of 20 | 4 to 109 | 1 |
| review-change-mouse-delayed, paint at | 12 of 15 | - | 12 | 1 of 15 | - | 1 |
| review-change-mouse-delayed, paint after press | 0 of 15 | - | 0 | 0 of 15 | - | 0 |
| review-change-mouse-natural | 20 of 20 | 2 to 87 | 1 | 0 of 20 | - | 0 |
| stale-review-key | 10 of 10 | 16 to 108 | 1 | 10 of 10 | 6 to 92 | 0 |
| stale-review-key, paint at | 5 of 5 | - | 5 | 4 of 5 | - | 4 |
| stale-review-key, paint after press | 0 of 5 | - | 0 | 0 of 5 | - | 0 |
| stale-review-mouse | 10 of 10 | 18 to 87 | 3 | 0 of 10 | - | 0 |

Runs with more than one confirm request: 0

Rebuild the table with `node scripts/totals.mjs`. Scripts need a Hum started by verify-hum on ports 5867/4867 and Playwright.
