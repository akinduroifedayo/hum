# PR #1773, final scoped Web recheck

- **Verdict: PASS** for Web at `bf9c7b3cd809cf904f66f4621324115588ba9b4e`. No verdict for iOS or Android: neither was run.
- Compared with `fae2d55191c301bc0c7ccb31faec7073cb36d6bd` (passed before) and, for the Roles table, `main` at `affeff95982095df6f6c77599763979ca45eb1aa`
- Reviewer: Claude Opus 5.6, working alone. It did not write this change.
- Hum ran from fresh checkouts of the head and of main, each with its own install and new database, with invented data. The head's database has `machine_feed` (0259) and `pm_coverage_exception` (0261). Browser: headless Chromium.

## 1. Equivalence with fae2d5519

History: merge 0eb91c5fe (parents fae2d5519 and affeff959), then 0dac7c6 adds four pictures in `.pr-1735/` and bf9c7b3 removes them.

**No change** (empty diff): all of `apps/web`, the lockfile, every `package.json`, the workspace and tsconfig files, `apps/server/src/machine*`, `packages/session/src/machine-feeds.ts`, `roles.ts`, `role-matrix.ts`, and `packages/tokens`. The shared UI parts are inside `apps/web`.

**Changed files that web or the feed routes load:**

| File | Change | Can it affect these screens? |
|---|---|---|
| session `index.ts`, `pm-coverage.ts` | Exports a new module | No. Web never uses it; the build keeps only one unused `Intl.Collator` from it |
| session `import.ts` | One more kind in the undo list | No. Import undo only |
| session `similar-fixes.ts` | Reads optional sources, claims and same problem | Not these screens. It is loaded on work orders, for similar past fixes |
| i18n `web.ts` | One import undo phrase | No |
| i18n `server.ts` | Four audit phrases for coverage exceptions | No |
| server `app.ts` | Mounts coverage routes; similar fixes answer | No feed route is touched |
| server `index.ts` | Builds the coverage service; shares one PDF reader | No |
| server `permissions.ts` | Four coverage routes and their rule | No. The feed rule and its 15 routes are unchanged, and were checked live below |
| server `audit.ts`, `audit-columns.ts` | Adds the coverage table to the audit trail lists | No feed entry changes |
| migration 0261 | New table with its own triggers | No. It changes no existing table |

**Merge conflicts settled by hand** (`git show --remerge-diff 0eb91c5fe`): six files, all tests or docs: `restore-fixture.ts`, `restore-imports.test.ts`, `restore-states.test.ts`, `restore-trigger-review.md`, `comments-from-keys-order-1473.test.ts` and `late-migration.test.ts` keep both sides, with counts updated to 978 triggers on 180 tables. No source file is among them. I did not run those tests.

**Builds:** I built the web app at both commits. 31 files each. The CSS is byte-identical (`index-0IgMqf0Y.css`), and so are 20 of the 31 files. The main script grew by 1,838 bytes. Nine chart files and `index.html` differ only in the hashed names they refer to. I built both again without minifying to read the difference in full: it is exactly the rows above (`build-unminified.diff`, 109 lines). File hashes: `build-files-*.txt`.

## 2a. The Roles row

Where: Manage, People & roles, Roles. The table is "What each role may do".

| Check | 390 | 1440 |
|---|---|---|
| In People and sites, after Set up webhooks, before Set up approval rules | Yes | Yes |
| Cells: Not allowed for eight roles, Allowed for Admin, as `roles.ts` says | Yes | Yes |
| Name wraps on 3 lines, nothing clipped | Yes, 81px high | Yes, 69px high |
| Head row and name column stay in place while the table scrolls | Yes | Yes |
| Light and dark | Pass | Pass |
| Keyboard: Tab reaches the group buttons, Enter hides and shows the row, arrows scroll the table | Yes | Yes |
| Accessibility tree: table, 10 column headers, row header with the full words, 9 named cells | Yes | Yes |
| 200% zoom | Finding 1 | Row name and cells readable with sideways scroll |

- **Against main:** the head has 83 rows and main 82. The only difference is this row, and the group count goes from 10 to 11. All other rows are the same, in the same order (`roles/table-compare.txt`). In the before and after images the Admin count in the list differs because my test data on the head has a second Admin.
- **Against the server:** I called all 15 feed routes as each of the eight other roles. Viewer, Technician, Team lead, Planner, Storekeeper, Supervisor and Manager got 403 `role_refused` every time. Requester got 404, which hides the site. Admin could read, create and turn on (`server-roles.txt`). The table and the server agree.
- **Also shown** on a person's page: under May for an Admin, under May not for a Planner. Searching "machine feeds" finds only this row.

## 2b and 2c

| Case | 390 | 1440 |
|---|---|---|
| Stale turn off: unit, add and remove, each by pointer, Enter and Space | 9 of 9 | 9 of 9 |
| Site away and back with a notice showing | 1 of 1 | 1 of 1 |
| Conflict, light and dark | Same as fae2d5519 | Same |

Each stale turn off: eight presses sent one request, answered 409. The feed stayed on. The dialog offered only Close (and the header's x). Close put focus on the page's main feed button. Opened again, turn off answered 200, and "is off" was announced once. Logs: `a-fin/`, `b-fin/`. Dialog positions, sizes and contrast match fae2d5519 in all 8 combinations of size, theme and name length (`e-fin/log.md`).

## Findings

None blocks. Both are in the Roles table **on main already**, in files this PR does not change. They also apply to the new row.

1. **At 390px with 200% zoom the table shows no role cells.** Open Roles at 195x422. Expected: a person can see who may do each action. Observed: the pinned name column is 285px wide and the table's window 163px, so 0 of 9 cells can be seen, at either end of the scroll. Same on main. The words are still in the accessibility tree. Correction: don't pin the name column, or narrow it, when it takes most of the window. Pictures: `roles/*-390-zoom200-light-3-row-right.png`; numbers: `roles/zoom200-390.txt`. Not recorded.
2. **At narrow widths the page around the table scrolls into empty space.** Open Roles at 390px and scroll right past the table's end, or down. Expected: only the table scrolls. Observed: the page also scrolls 527px sideways and about 4,200px down. The same on main, less this row's 81px. Cause: the hidden "Allowed" and "Not allowed" words are not placed inside the table's scroll area. Correction: `position: relative` on `.people-role-matrix-scroll`; tried in the browser only, it removed all of it at 390. Picture: `roles/bf9c7b3c-390-light-3-row-right.png`; numbers: `roles/page-scroll-and-person.txt`. Not recorded.

At 390px (100%) only about one role column fits beside the names, also as on main.

## 3. Reused checks

Earlier evidence: [fae2d5519 report](https://raw.githubusercontent.com/akinduroifedayo/hum/baa48ecadca10d7bcdb6a4c0d08b83547562fe30/pr-1773-visual-recheck/report.md) (A) and [48c24c971 report](https://raw.githubusercontent.com/akinduroifedayo/hum/368ad528965bd1eeff55ca554eda49105d1d7f98/pr-1773-visual-recheck/report.md) (B).

| Check | Evidence | Why it still holds |
|---|---|---|
| Queued, waiting and held notices, role change | A, `b-new/` | No change in `apps/web`, feed server files or the session's feed code |
| Tight dialogs | A, `c-new/` | Same; the built CSS is byte-identical |
| Dialog at 200% zoom, and 320px | B, `e-head/` | Same as above. The dialog and toast files are also unchanged from 48c24c971, but for one optional button `ref` checked in A |
| Contrast | A, `e-new/`; also measured again here | Same CSS |
| Defects reproduced on d6f6acf | B, `a-base/`, `b-base/` | That commit is unchanged |

The open minor point from A stays: at 390px, 200% zoom and a long name, `Keep on` needs scrolling.

## Not checked, and limits

- iOS, Android, a screen reader, a real phone, other browsers. Accessibility results are DOM and accessibility tree observations.
- The full test suite; CI runs it.
- #1776 and #1778 as features.
- 200% zoom is half the window at double density, not the browser's own zoom control.
- The browser runs used the dev server that the verify-hum launcher starts; the builds were compared as files.

## Recordings

| File in `rec/` | What to see (approximate) |
|---|---|
| `stale-turn-off-bf9c7b3c-390.webm` | question 0:03, conflict 0:06, Close 0:08, opened again 0:11, off 0:13 |
| `stale-turn-off-bf9c7b3c-1440.webm` | question 0:03, conflict 0:06, Close 0:09, opened again 0:11, off 0:14 |
| `roles-row-bf9c7b3c-390.webm` | Roles 0:05, row 0:06, Admin cell 0:09, search 0:12 |
| `roles-row-bf9c7b3c-1440.webm` | Roles 0:03, row 0:05, search 0:09 |
