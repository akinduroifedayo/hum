# Web visual evidence for PR #1771 (issue #1701)

Evidence only: no product code, and not for merging. All people, plants and jobs shown are invented sample data.

| Build | Commit | Evidence |
|---|---|---|
| Before | `7fae63220a6949b814fc5ad11e170cb21a54fd4e` | `before/`, `recordings/15561aff/before-recording.mp4` |
| First head reviewed | `15561afffde2194868c13e66046d76ab0c345b03` | `after/15561aff/`, `sheets/15561aff/` (paired with Before), `recordings/15561aff/after-recording.mp4` |
| Second head reviewed | `9aa1b924508d4526871729ef5bae5e3911d91807` | `after/9aa1b924/`, `recordings/9aa1b924/new-head-recording.mp4` |
| Latest head reviewed | `ac96ecbb87125ff34ec79a2166c1e3bf2a32fb57` | `after/ac96ecbb/`, `recordings/ac96ecbb/recording.mp4` |

Files in `before/` say which head they are paired with.

## Latest head, ac96ecbb

This head merges main. The merge changes the page around the finding dialogs: the similar past fixes card is now also keyed by the recorded problem, so it can be replaced above the checklist. Every finding file is byte for byte the same as at 9aa1b924.

| Check, with rows in the card | Result |
|---|---|
| 1. Reply lost, then reconnect | closes as saved, focus on the step, one row |
| 2. Stale link after someone's reason | refused, choice kept, the reason stands |
| 3. Chosen job closed meanwhile | choice stays with why, pressing again sends nothing, another job links |
| 4. Linked job cancelled, then a reason | the reason stands after a reload |
| 5. Recorded problem changes under an open dialog | the card is replaced and reordered; the dialog, input and focus stay; after Save the focused step is in view |
| 6. Reports overview | opens with no console error or failed request |

| Before (7fae6322) | After (ac96ecbb) |
|---|---|
| ![Before: dialog stuck after the reply was lost](before/paired-with-15561aff-1-link-reply-lost-2reconnected.png) | ![After: closed as saved, focus on the step](after/ac96ecbb/1-link-reply-lost-reconnected.png) |
| ![Before: reason dialog stuck after the reply was lost](before/paired-with-15561aff-1-reason-reply-lost-2reconnected.png) | ![After: reason saved, focus on the step](after/ac96ecbb/1-reason-reply-lost-reconnected.png) |
| ![Before: a stale link replaced the reason](before/paired-with-15561aff-2a-stale-link-after-reason-pressed-first.png) | ![After: the stale link is refused](after/ac96ecbb/2-stale-link-after-reason.png) |

Item 5 has no Before, because the change comes from main. These are the same page before and after the problem changed:

| Dialog open | Problem changed behind it | Saved |
|---|---|---|
| ![Link dialog with a job chosen](after/ac96ecbb/5-link-1before-problem-changed.png) | ![The list now starts with Leaking; the choice is kept](after/ac96ecbb/5-link-2problem-changed-dialog-open.png) | ![Linked, with the step focused and in view](after/ac96ecbb/5-link-3saved.png) |

`recordings/ac96ecbb/recording.mp4`

- 00:00 Item 1: link, reply lost, reconnect
- 00:12 Item 1: reason, reply lost, reconnect
- 00:24 Item 2: stale link after someone else's reason
- 00:33 Item 3: chosen job closed meanwhile, then another chosen
- 00:47 Item 5: recorded problem changes while the dialog is open
- 01:01 end

## Results on the first two heads

**Web: PASS on all three heads.** The second head's `apps/web` and `packages/i18n` match the first head's by tree hash, so the width, theme, long title, access and 24-save focus checks on the first head carry over.

| Check | Before | 9aa1b924 |
|---|---|---|
| 1. Reply lost, then reconnect | stuck, says nothing is saved | closes as saved, one row |
| 2. Stale link after someone's reason | accepted over the reason | refused, the reason stands |
| 2. Stale reason or follow-up | see `steps.md` | refused, the first answer stands |
| 3. Linked or raised work cancelled, then answered | see `steps.md` | needs action, then the new answer stands after a reload |
| 4. Same millisecond, different microseconds | not run | page, API and database agree |
| 5. Reduced motion | not run | movement removed, short fades stay, nothing lost |
| 6. Accessibility tree and Tab order | not run | recorded in `steps.md` |

## Main pair, 9aa1b924

| Before (7fae6322) | After (9aa1b924) |
|---|---|
| ![Before: dialog stuck after the reply was lost](before/paired-with-9aa1b924-1-link-reply-lost-reconnected.png) | ![After: closed as saved, focus on the step](after/9aa1b924/1-link-reply-lost-reconnected.png) |
| ![Before: a stale link replaced the reason](before/paired-with-9aa1b924-2-stale-link-after-reason.png) | ![After: the stale link is refused](after/9aa1b924/2-stale-link-after-reason.png) |

## Time indexes, earlier heads

`recordings/9aa1b924/new-head-recording.mp4`

- 00:01 Item 1: link, reply lost, offline, reconnect
- 00:13 Item 1: reason, reply lost, offline, reconnect
- 00:25 Item 2: stale link after someone else's reason
- 00:37 Item 3: linked job cancelled, needs action again, reason given, stale link refused, reload
- 01:08 end

`recordings/15561aff/after-recording.mp4`

- 00:03 Item 1: link, reply lost, offline, reconnect
- 00:16 Item 1: reason, reply lost, offline, reconnect
- 00:28 Item 2: stale link after someone else's reason
- 00:39 Item 3: chosen job closed meanwhile, then another chosen
- 00:55 Item 4: focus after Save, by keyboard
- 01:01 Access removed with the dialog open, then Cancel
- 01:14 end

`recordings/15561aff/before-recording.mp4`

- 00:02 Item 1: link, reply lost, offline, reconnect
- 00:15 Item 1: reason, reply lost, offline, reconnect
- 00:28 Item 2: stale link after someone else's reason
- 00:37 Item 3: chosen job closed meanwhile, then another chosen
- 00:45 Item 4: focus after Save, by keyboard
- 00:52 Access removed with the dialog open, then Cancel
- 01:04 end

The black caption bar is the reviewer's, not Hum's.

## Limits

- Headless Chromium only. No other browser, no phone, no real screen reader.
- 200% zoom was emulated by halving the viewport.
- The Paper boards were not compared, and the full test suite was left to CI.
- Images are reduced to 256 colours. The recordings have the sign-in screen cut from the start.

`steps.md` has every case and how it was made. `SHA256SUMS` covers every other file.
