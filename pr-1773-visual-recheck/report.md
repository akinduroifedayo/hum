# PR #1773, Web integration recheck

- **Verdict: PASS** for Web at `ef58f4a6c53690d5c4fa3fa16c6d86b91510d670`. No verdict for iOS or Android: neither was run.
- Compared with `bf9c7b3cd809cf904f66f4621324115588ba9b4e` (passed before) and `main` at `0dfe67f9c3a15b45f5fae4e342c3f90cfe4eee02`.
- Reviewer: Claude Opus 5.6, working alone. It did not write this change.
- Hum ran from fresh checkouts of both commits, each with its own install and new database, with invented data. The feed readings are real calls to the running server with an integration's key. Browser: headless Chromium.
- Read first: DESIGN.md, *Machine feeds (#1735)* and the *Downtime (150-29-30, #1734)* parts.

## What changed since bf9c7b3cd

Your reading is right.

- **Unchanged** (empty diff): `apps/web/src/machine-feeds/` and its model, API and CSS files, `Toast.tsx`, `ToastRegion.tsx`, `toast-line.ts`, `toast-clear.ts`, `TypeDialogs.tsx`, `ui/`, `shell.css`, `packages/tokens`, the server's `machine*` files, `packages/session/src/machine-feeds.ts` and the lockfile. The feed permission rules are unchanged too.
- **Changed, and shared with this PR's screens:** `asset-record.css`, `AssetPage.tsx` (one line: which stop makes the head say Stopped), `AssetWork.tsx`, new `AssetStops.tsx`, `AssetDowntime.tsx`, `people-model.ts`, `PersonPage.tsx`, `roles.ts`, `role-matrix.ts`, and `Shell.tsx` (it passes one more permission to the asset page). Every new rule in `asset-record.css` is under `.asset-page .stops-table` or `.asset-page .stops-show-all`, so none can reach Machine signals.
- **Also changed on the web:** report records and builder, monitor reads, work order dialogs, audit words. No feed screen uses them.
- **Head against main, web:** apart from this PR's own feed and toast files, only one or a few lines in shell, sites and session files. The Downtime, asset and people files are the same as main's.

**Files settled by hand** (`git show --remerge-diff`):

| Merge | Files |
|---|---|
| 4c1e828b0 | `openapi.json`, `reference.html`, `docs/api-changelog.md`, `docs/restore-trigger-review.md`, `requests-upgrade-1475.test.ts`, `restore-fixture.ts`, `restore-states.test.ts`, `people-screens-1361.json` (expected text for a web test), `comments-from-keys-order-1473.test.ts`, `import-upgrade.test.ts`, `late-migration.test.ts` |
| b607d7a88 | `openapi.json`, `reference.html`, `docs/api-changelog.md` |
| ef58f4a6c | the same three |

All are tests, docs or the generated API reference. No app source file was settled by hand. I did not run those tests.

## 1. Roles table and person page

Images: `roles-main-and-head-390.png`, `roles-main-and-head-1440.png`.

| Check | 390 | 1440 |
|---|---|---|
| Machine feeds row in People and sites (11 rows, main 10), between webhooks and approval rules | Pass | Pass |
| Stop rows in Work orders and requests (21 on both) | Pass | Pass |
| Cells as `roles.ts` says | Pass | Pass |
| Wrapping, pinned head and name column | Pass | Pass |
| Light and dark | Pass | Pass |
| Person page switch, and May and May not before and after | Pass | Pass |

- **Against main:** 85 rows on the head, 84 on main. Only the machine feeds row differs. All others are the same, in the same order (`roles/table-compare.txt`). The Admin count in the list beside the table differs because my test data on the head has a second Admin.
- **Cells:** machine feeds: Admin only. Record downtime without a work order: Not allowed for all nine, with "Set for each person at a site, not by role" under the name. Link downtime: Technician, Team lead, Planner, Supervisor.
- **Accessibility tree:** both changes are rows with a named row header and nine cells. The line "Set for each person…" is part of the row header's name (`roles/aria-*.txt`).
- **Switch:** off at first. Turned on by pointer in light and by Space in dark, then saved. The permission moved from May not to May, and each count moved by one. Turned off again, it moved back. "Link downtime" and "Set up machine feeds" stayed where the person's roles put them (`person/`).
- At 390px with 200% zoom the table is below the fold in the pictures. It was measured, not photographed.

## 2. Machine signals and Downtime on one asset

Downtime is on the **Maintenance** tab, Machine signals at the end of the **Meters** tab. They are never on screen together. Images: `asset-signals-and-stops-390.png`, `asset-signals-and-stops-1440.png`; more in `asset/`.

| State | Admin | Technician | Viewer with the permission |
|---|---|---|---|
| No stop | No Downtime section, as designed: nothing to show, and no right to record | Record downtime | Record downtime |
| Stop running | Stopped in the head and section, no button | Record restart | Record restart |
| Six past stops, two unsure, one with a work order | List, Show all 6 stops | Record downtime | Record downtime |

Each cell passed at 390 and 1440 in light; the Admin's also in dark. Machine signals showed all three readings every time. No section overlaps another, no text lies on other text, and nothing is cut off or pushes the page sideways (`asset/measure.json`; its few hits at narrow widths are the table heads kept for screen readers only).

- **Long names** (asset, signals, fault text, work order), with a stop running and unsure starts: 320, 390, 768, 830, 899 and 1440px, and 200% zoom of 390 and 1440. All pass. At 768px the signals stack while the stops stay a table; from 830px both are tables.
- **Same as main:** the Downtime section on the same data at 320, 390, 830 and 1440px has 50 elements, and none differs in position, size, font, colour or padding (`downtime-main-compare/`).
- **A feed can't make a stop:** the feed sent "stopped", and Machine signals said Stopped. Hum recorded no stop, the asset kept its version, and the head did not say Stopped. With a stop running, the feed sent "running": the stop and its version stayed the same.
- **A stop can't change a signal:** recording one (Technician, 1440), restarting it (Technician, 390) and recording an unsure one (Viewer, 1440) left all three signals as they were. All three were done in the page.
- **Focus and scroll:** Escape or Cancel in a dialog puts focus back on the button or stop that opened it, and the page does not move. After saving, focus is on the button that takes its place. Arrow keys move between the tabs. The head keeps Stopped on both tabs.

## 3. Refused Turn off, and 5. site switch

| Case | 390 | 1440 |
|---|---|---|
| Signal edited, added, removed, each by pointer, Enter and Space | 9 of 9 | 9 of 9 |
| Site away and back with a notice showing | 1 of 1 | 1 of 1 |

Each time, eight presses sent one request, answered 409. The feed stayed on, and the dialog offered only Close (and the header's x). Focus went to the notice, then after Close to the feed's main button. Opened again, turn off answered 200. "Is off" was announced once. After a site switch the old notice was not shown or announced again, and a new one was announced once. Logs with every announcement: `stale-turn-off/`, `site-switch/`. The dialog's position, size and contrast (lowest 5.36:1 light) match bf9c7b3cd in 8 combinations of size, theme and name length (`dialogs-light-dark/log.md`).

## 4. Cramped windows

A long feed name, with "… is on." showing when the dialog opened. Each size by pointer (light) and by keyboard (dark). Images: `refused-dialog-cramped-narrow.png`, `refused-dialog-cramped-1440x300.png`; hit tests: `cramped/log.md`, `cramped/log-walk.md`.

| Window | Notice in the refused dialog | Toast | Close | Page warning after Close |
|---|---|---|---|---|
| 390x480 | All of it, at once | Waits | Reachable both ways | Partly under the toast, clear when scrolled or after 4 s |
| 320x568 | All of it, at once | Waits | Reachable both ways | Clear |
| 195x422 | 3 of 11 lines at once; all 11 by wheel or arrow keys | Waits | Always in view | Wholly under the toast for its 4 s, then clear |
| 1440x300 | All of it, at once | Waits | Reachable both ways | Partly under the toast, clear when scrolled or after 4 s |
| 390x844, 1440x900 | All of it, at once | Beside or above the dialog | Reachable both ways | Clear |

No toast was ever painted on the refused dialog. Its footer ends the scrolling part and covers nothing that can't be scrolled into view. The page warning is page content, not a dialog. The toast passes over it in its ordinary place, and DESIGN.md doesn't forbid that. It can be dismissed.

**Red still-stopped note in the downtime dialog:** readable in full, with Cancel and Save downtime reachable by pointer and keyboard, at all four sizes. At 195x422 it takes scrolling. A toast can lie on it: see note 1.

## Findings

**None against this PR.** Notes, each the same on main:

1. On the asset page a toast can lie on the red note in the downtime dialog for up to 4 seconds. At 390x480 it hides all of it, at 320x568 part. It never covers the buttons. DESIGN.md's rule that a toast waits is for the Machine feeds page only. A feed's own "… is on." does the same if you go to the asset within its 4 seconds. Pictures: `cramped-downtime/*-390x480-1-toast.png` for both commits.
2. After saving a person's roles, focus falls back to the page's start. `PersonPage.tsx` is the same file on main; I saw it on the head only.
3. The two Roles table notes from my last report stay: no role cells in view at 390px with 200% zoom, and blank page scroll at narrow widths.

## 6. Reused checks

| Check | Evidence | Why it still holds |
|---|---|---|
| Feed permissions: 15 routes, each role | [bf9c7b3cd](https://raw.githubusercontent.com/akinduroifedayo/hum/01b82ac4d23e45540e9ae44a201ffcd148484792/pr-1773-visual-recheck/report.md) | The feed rules and server files are unchanged |
| Queued, waiting and held notices, role change, tight dialogs | [fae2d5519](https://raw.githubusercontent.com/akinduroifedayo/hum/baa48ecadca10d7bcdb6a4c0d08b83547562fe30/pr-1773-visual-recheck/report.md) | Feed, toast and dialog files are unchanged. Shell.tsx changed only by one permission passed to the asset page |
| Turn off question at 200% zoom and 320px; defects reproduced on d6f6acf | [48c24c971](https://raw.githubusercontent.com/akinduroifedayo/hum/368ad528965bd1eeff55ca554eda49105d1d7f98/pr-1773-visual-recheck/report.md) | Same; the last is an unchanged commit |

Repeated because the diff touches them: Roles table, person page, asset page. Repeated because you asked: refused Turn off, cramped sizes, site switch.

## Not checked, and limits

- iOS, Android, a screen reader, a real phone, other browsers. Accessibility results are DOM, focus and accessibility tree observations.
- The full test suite and the merges' tests; CI runs them.
- #1774, #1777, #1779, #1780 and #1781 as features.
- 200% zoom is half the window at double density, not the browser's own zoom control.
- In the cramped tests the first presses of Turn on and Turn off were scripted, so that the toast was still up. Reading, scrolling and Close used real wheel, pointer and keys.
- Correcting, linking and unlinking a stop in the page were not run. The linked work orders on the long asset were set through the API.
- The browser runs used the dev server that the verify-hum launcher starts.

## Recordings

| File in `rec/` | What to see (approximate) |
|---|---|
| `stale-turn-off-ef58f4a6-390.webm`, `-1440.webm` | After a few seconds of start-up and sign-in: question, conflict, Close, opened again, off |
| `asset-downtime-and-signals-ef58f4a6-390.webm`, `-1440.webm` | Downtime with a stop running, restart dialog and Cancel, Meters, back by arrow key, the stop opened and closed, Meters. The sign-in was cut from the start |
