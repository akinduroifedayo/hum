# PR #1773, Web visual recheck after the merge

- **Verdict: PASS** for Web at `fae2d55191c301bc0c7ccb31faec7073cb36d6bd`
- Compared with `48c24c971b8544740cec46c25f03ee76908f7788`, which passed the round before
- Reviewer: Claude Opus 5.6, working alone. It did not write this change.
- Hum ran from a fresh checkout, install and new database at exactly fae2d5519, with invented data. The database has migrations 0257, 0259 and 0260. Browser: headless Chromium. `pnpm build` was also run at this head: see "Build".

## What the merge changed

fae2d5519 is one merge commit. Its parents are 48c24c971 and d6ce2e88d. It brings in #1771 and #1763.

`git show --remerge-diff` lists nine files settled by hand, none under `apps/web/src` or any server source folder: `openapi.json`, `reference.html`, `docs/api-changelog.md`, `docs/restore-trigger-review.md` and five test files (`requests-upgrade-1475`, `restore-fixture`, `restore-states`, `import-upgrade`, `late-migration`). Text conflicts keep both sides. Counts are updated (972 triggers on 179 tables). I did not run those tests.

The claim I was asked to check, that no machine feeds, toast or `ui/` file changed and Shell.tsx changed by a few lines, is **true but not complete**:

| Files | 48c24c971 to fae2d5519 |
|---|---|
| Machine feeds web and server files, `Toast.tsx`, `ToastRegion.tsx`, `toast-*.ts`, `src/ui`, `shell.css`, `asset-types.css`, `parts.css`, tokens, lockfile | No change |
| `shell/Shell.tsx` | One import and one `staff` value for the asset report |
| `shell/WorkSheet.tsx` | Passes similar requests to the asset report |
| `asset-types/TypeDialogs.tsx` | **Holds the shared dialog that machine feeds uses.** Only its `Secondary` button changed: it takes an optional `ref` |
| `api-call.ts` | One more read-only POST path, for similar requests |
| `checklist.css`, `requests.css` | New rules only, all under `.cl-follow` and `.req-*` |

Because the dialog's button and the shared call code changed, the dialogs and sends were driven again, not carried over.

## Results

| Case | 390px | 1440px |
|---|---|---|
| 1. Stale turn off: unit, add, remove, each by pointer, Enter and Space | 9 of 9 | 9 of 9 |
| 2. Site notices | 9 of 9 | 9 of 9 |
| 3. Tight dialogs | 9 of 9 | 6 of 6 |
| 4. Live regions over 1 to 3 | Each message announced once, none from an old visit | Same |
| 5. Look, light and dark | Same as 48c24c971 | Same |
| 6. Toast on a work order checklist | Pass | Pass |

**1.** Eight presses sent one request, answered 409. The feed stayed on at v2. The dialog became "has changed" with only Close (and the header's x), with focus on the notice. Close put focus on the page's main feed button. Opened again, turn off answered 200. Logs: `a-new/`.

**2.** At each size:

| | 390 | 1440 |
|---|---|---|
| Showing | turn on, turn off, rename | turn on, remove signal, rename |
| Queued | turn on | turn off |
| Waiting | remove signal | rename |
| Answer after the switch | turn off | turn on |
| Answer after away and back | rename | remove signal |
| Admin role lost | turn off | rename |
| Role added | rename | turn on |

Nothing old was shown or announced. In every run but the two role-lost ones, a new action was then announced once. After losing the role the person can't act there, so Hum says only "Only an Admin at Dallas Plant 02 can set up machine feeds." Logs: `b-new/`.

**3.** Add signal, first shown after Add signal, Discard your changes?, Rename, Test an event, a dialog where the toast fits, and Turn off growing into the conflict. No painted frame had a toast on a dialog. Each toast was shown 4.01 to 4.12 s in all. At 390x844 the toast moved up as the conflict grew; at 390x480 it waited. Logs: `c-new/`.

**5.** Dialog positions and sizes are the same as at 48c24c971 in all 8 combinations of size, theme and name length. Pixel differences are in the text that must differ: time, address, key ending, and in one pair the last letter of the name (`pixel-compare.txt`). One conflict pair also differs because the toast was still showing in one capture. Lowest text contrast, measured again on this head: 5.36:1 in light and 6.59:1 in dark. See `side-by-side-390.png` and `side-by-side-1440.png`.

In the first run of one combination (390, light, long name) the page sat about 29px further down (`e-new/first-run-390-light-long/`). I ran the same steps 8 times on each head: the page stayed at 0 every time (`scroll-compare.txt`), and the repeat capture matches. I found no cause and nothing that ties it to the merge.

**6.** On a work order, a Planner answered a failed step with No action needed (new in #1771). "Reason saved." showed for about 4.05 s at both sizes, cleared, and left focus on the step. My log has the words twice. A closer look showed that the first card was added to the closing dialog and was out of the page in the same step; only the second was in the page (`shell/double-log-check.txt`). This is a DOM observation, not a screen reader run.

## Findings

Nothing blocks.

1. **Withdrawn from the last report:** "x is 28x28 and Dismiss 28px high at 390". That was measured with a mouse pointer. With touch emulated they are 44x44 and 73x44 (`targets-390.txt`, `e-new/targets-390-touch.png`).
2. **Still open, minor, carried over:** at 390px with 200% zoom and a long name, `Keep on` starts below the window's end and needs scrolling. Not run again; no file behind it changed. Correction: scroll only the dialog's text.

## Reused checks

| Check | Why the merge can't affect it |
|---|---|
| Defects reproduced on d6f6acf | That commit is unchanged |
| 200% zoom and 320px | The dialog's layout, its CSS, the toast and the tokens are unchanged |
| The other action and moment pairs of case 2 (23 per size before, 9 now) | `MachineFeedsPage.tsx`, `machine-feeds-desk.ts` and the toast files are unchanged |

## Not checked, and limits

- No screen reader, real phone or other browser. Live regions, focus and names are DOM observations.
- The full test suite was not run; CI does that. Phone app changes in the merge are outside this Web check.
- Similar requests (#1763) and linking work to a finding (#1771) were not reviewed as features.
- Held answers: the busy dialog blocks the site button, so those switches used a scripted click on the real control.
- Role added: one 403 was forged so the page read the session again. Role lost used only real answers.
- Queued and waiting at 1440 used a 1440x300 window, since a normal one has room for the toast. Discard, Rename and Test an event also used short windows.

## Recordings

Times are approximate. The sign-in part was cut.

| File in `rec/` | What to see |
|---|---|
| `stale-turn-off-fae2d5519-390.webm` | question 0:03, conflict 0:05, Close 0:08, opened again 0:10, off 0:12 |
| `stale-turn-off-fae2d5519-1440.webm` | question 0:02, conflict 0:04, Close 0:07, opened again 0:10, off 0:12 |
| `site-away-and-back-fae2d5519-390.webm` | toast 0:04, Reno 0:05, Dallas 0:06, new action speaks 0:12 |
| `site-away-and-back-fae2d5519-1440.webm` | toast 0:03, Reno 0:04, Dallas 0:06, new action speaks 0:12 |

## Build

`pnpm build` in the same checkout finished with exit 0 and left no change in tracked files. The browser runs used the dev server that the verify-hum launcher starts.
