# Running-Hum evidence for #1473

Taken at `3d9bec477fbd234e6634100beab0f79e92d326e8` (the final head of `claude/issue-1467-implementation-md8mir`) with the verify-hum launcher, its invented fixture and Chromium. Desktop is 1280 by 900, the narrow size 390 by 844. `run.txt` holds what the script read at each step and `run/` the launcher's receipt.

| Step | Desktop | 390 |
| --- | --- | --- |
| New comment waiting, with who it tells | `01-…-desktop` | `01-…-390` |
| Confirmed, with Undo, before anything is posted | `02-…-desktop` | `02-…-390` |
| Editing before confirming | `03-…-desktop` | not taken |
| Posted after the wait | `04-…-desktop` | `04-…-390` |
| Posted after a person edited it | `05-…-desktop` | `05-…-390` |
| Edit proposal: until when, Confirm and Reject only | `06-…-desktop` | `06-…-390` |
| Edit confirmed, with Undo | `07-…-desktop` | not taken |
| Thread after the edit | `08-…-desktop` | not taken |
| Confirm refused because the comment was withdrawn | `09-…-desktop` | `09-…-390` |
| Withdrawn comment in the thread | `10-…-desktop` | `10-…-390` |
| Denied: a Viewer reads the proposal and can't decide it | `11-…-desktop` | `11-…-390` |
| Grant off, then on | `12-…`, `13-…` | `12-…`, `13-…` |
| Never granted, with the work order exception | `14-…-desktop` | `14-…-390` |
| Direct write under the grant | `15-…-desktop` | `15-…-390` |
| Mention notification | `16-…-desktop` | `16-…-390` |
| Audit trail | `17-…-desktop` | `17-…-390` |
| Last activity: why the edit closed | `12-…`, `13-…`, `14-…-desktop` | `18-…-390` |

`12-grant-off-desktop`, `13-grant-on-desktop`, `14-never-granted-desktop` and `18-last-activity-390` were taken again, with the same steps, at `fa070735a034e50a5145d70fab49187181fed297`, after Last activity stopped saying "Closed with the work order" for a withdrawn comment. `run-fa07073/` is that launcher's receipt. Everything else is from `3d9bec4`.
