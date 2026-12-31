# PR 1782: Web visual review

**Verdict: PASS (Web)**

| | |
| --- | --- |
| Head reviewed | `477e56f7f35c07da09af38e57cd14cef8c9179b5` |
| Base compared | `ddcb9a6b326f0c0a3c914e52b8751a1a7de40be3` |
| Build | Two separate scratch checkouts, each with its own server and database, started and checked with the repo's `verify-hum` launcher. No code changes. Both were driven through the same steps. |
| Browser | Chromium 159.0.8154.112, headless |
| Viewports | 1280 x 800 and 390 x 844 |
| Themes | Light and dark |
| Text sizes | Normal; Chromium page zoom 200%; Chromium minimum font size 24 px |
| Motion | Normal and reduced |
| Data | Invented only: Ada Admin (Admin), Priya Nair (Planner, no site Audit trail), Vera Holt (Viewer), and an invented `orders.csv` with three work orders |

Every state was reached through the UI: import a file, open its work order as one person, undo the import as another. Only the delayed, failed and offline checks in item 8 changed browser requests.

## What changes on screen

When an import is undone, its work orders are hidden. If someone still has one open, Activity used to keep serving its history. Now Hum answers "not found", and Activity shows `Couldn't load activity.` with `Try again`. The page closes with `This work order isn't at this site any more.` when the order itself is next read, as before.

`before-after.png`, `before-after-390.png`, `head-journey.mp4`, `base-journey.mp4`

| Head recording | Moment |
| --- | --- |
| 0:04 | Priya has the Cancelled imported order open, Activity loaded |
| 0:10 | Ada undoes the import in a separate browser |
| 0:14 | Priya changes Kind: `Couldn't load activity.` |
| 0:15 | `Try again`: the same answer |
| 0:29 | Reload: `This work order isn't at this site any more.` |
| 0:39 | Ada imports the same file again |
| 0:44 | Reload: the order and all its Activity are back |

## Coverage

| # | Check | Result | What was seen | Files |
| --- | --- | --- | --- | --- |
| 1 | Visible orders | PASS | Ordinary, imported open and imported Cancelled orders, as Admin, Planner and Viewer: Activity text is the same on base and head, and every read answers 200. | `shots/01-*`, `logs/*-visible.txt` |
| 2 | Access changes while open | PASS | Left idle, the page doesn't change on either build. After a refused comment, a Kind change, `Try again` or reconnecting, base serves Activity (200) and head refuses it (404). A status change, a reload of a direct link and direct links close the page the same way on both. | `shots/02-*`, `logs/*-access-change.txt` |
| 3 | No stale data | PASS | Head never shows anything new after the undo. Entries already on screen stay until Kind changes, the page closes or it is reloaded (finding 2). | `shots/02-after-refused-comment.png`, `shots/03-comment-stays.png`, `logs/*-stale-and-trail.txt`, `logs/*-comments.txt` |
| 4 | Unavailable state and recovery | PASS | Message and button are readable and work. The list stays at 1280, and `Back to list` works at 390. Importing the file again brings the Cancelled order and its Activity back. | `shots/04-*`, `logs/*-closed-390.txt` |
| 5 | Admin Audit trail | PASS | The hidden orders' changes are still there and still export, the same on both builds. | `shots/05-admin-trail.png`, `logs/*-stale-and-trail.txt` |
| 6 | Keyboard and names | PASS | Every Activity control is reached in order, with a visible ring. Kind opens, chooses and gets focus back. The failure is an alert, and its button is named `Try again`. | `shots/06-*`, `logs/*-keyboard.txt` |
| 7 | Sizes, themes, text, motion | PASS | No sideways scroll, and nothing clipped or overlapping in the unavailable state, with a long title. Reduced motion: no animations running. | `shots/07-*`, `logs/*-sizes.txt` |
| 8 | Loading, failure, offline | PASS | On a visible order, base and head match: loading rows, failure with `Try again`, recovery, offline without `Try again`, and reload on reconnect. | `shots/08-*`, `logs/*-loading-failure-offline.txt` |

## Findings on the head

None blocks. All three appear only on a page left open after someone else undoes the import.

### 1. Minor: `Try again` can't succeed, and nothing says the order is gone

- **Steps:** open an imported work order. Have someone else undo its import. Change Kind, then press `Try again`.
- **Expected:** the page says the work order isn't at this site any more.
- **Observed:** `Couldn't load activity.` returns each time. Base showed `Removed by undoing an import` here.
- **Why it doesn't block:** `DESIGN.md` asks a panel that fails to say so with `Try again`. Parts, Checklist and Comments on this page already do that for a hidden order, and a reload gives the right message.
- **Files:** `before-after.png`, `shots/02-kind-viewer.png`, `shots/02-try-again.png`; head recording 0:14 to 0:29.
- **Correction:** when Activity answers "not found", read the work order again, so the page closes with its existing message. This can be a follow-up.

### 2. Minor: Activity loaded before the undo stays, with no note of its own

- **Steps:** as above, but send a comment instead of changing Kind.
- **Expected:** Activity says it is out of date, or the page closes.
- **Observed:** the comment fails and Comments says it couldn't load. The Activity entries stay, with nothing to say they weren't refreshed.
- **Files:** `shots/02-after-refused-comment.png`. Not in the recording.
- **Correction:** the same follow-up as finding 1.

### 3. Minor: two failures stack tightly

- **Steps:** as finding 2, then change Kind and go back to All.
- **Expected:** one message, or clear space between two.
- **Observed:** `Couldn't load comments` and `Couldn't load activity.` sit together, with their two `Try again` buttons about 3 px apart. They don't overlap.
- **Files:** `shots/07-both-failed-1280-light.png`, `shots/07-both-failed-390-light.png` and the dark pair. Not in the recording.
- **Correction:** the same follow-up as finding 1 removes this case.

## Problems the base already has

- A hidden order's open page stays open, with no notice, until the order is read again.
- Kind shows a count of 0 while Activity is loading or has failed.
- Focus drops to the page body after `Try again` and after the page closes. The next Tab still reaches a sensible control.
- A refused comment says `The change didn't reach Hum`, though Hum answered.
- Comments loaded before the undo stay on screen.
- `Kept, with its import undone` shows the time of the first undo on later undos.
- After the file is imported again, the closed page can show the order's title above `This work order isn't at this site any more.` until it is reloaded.
- At a 24 px minimum font size, navigation labels and Activity tools overlap or clip.
- Reloading an order opened from the list lands on Home.
- The import verification guide says a comment refuses an undo. For a Cancelled order that a later import refreshed, the undo is still offered.

## Not checked

- A spoken screen reader. Roles, names and focus were read from the browser.
- The Paper boards, which could not be opened here. The comparison used `DESIGN.md` and the shipped panels on the same page.
- Firefox and Safari.
- iOS and Android, which need their own reviews.
- A guest contractor's view, and Activity on other kinds of record.
- The full test suite, which CI runs.

## Reading the files

In each picture, base is on the left and head on the right, except `shots/06-try-again-focus-head.png`, which is head only because base has no such button. In `shots/02-try-again.png`, base shows `Try again` on Comments, the only one it has there. In the logs, record IDs are replaced with `ID` and local addresses are removed.
