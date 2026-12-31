# Web visual recheck evidence, PR #1764 (#1725)

| Folder | Revision |
| --- | --- |
| this folder, `a11y/`, `logs/` | `b0f15a2e9cbbcfd3bfeea6e83c54a5d351b136d7` |
| `b5b7e677/` | `b5b7e677f58b18fa24c7a15d87b48cd87b3dc187` (its own README) |

What follows is for `b0f15a2e`. Evidence only, not for merging. Invented data.
Real guest page on a local Hum (verify-hum), Chromium 1280x1700, PNGs at 2x.

Answers were held or replaced only in the browser's network layer. Held answers are the server's own. Only the `Down` 503 was made up. Access was removed and restored on the server by a planner unassigning and reassigning the guest.

| File | Shows |
| --- | --- |
| `H1-error-after-late-answer.png` | Access lost; 3 s after the late good read, only the load error |
| `H2-job-after-retry.png` | Access restored, Try again: job back with Casing and the note |
| `H3-job-after-older-not-found.png` | An older real 404 landed after a newer good read: job stays |
| `G1-complete-while-timer-answer-held.png` | Complete done, Stop my timer answer still held |
| `G1-after-late-timer-answer.png` | 3 s after that answer landed: still Complete |
| `G1-after-page-reload.png` | Same after a page reload |
| `save-for-later-completed.png` | Save for later, leave, reopen, Complete |
| `confirm-all-ready-proposal.png`, `confirm-all-completed.png` | Draft proposal, then Confirm all and Complete |
| `failed-draft.png` | Failed draft before Try again |
| `staff-completed-after-reload.png` | Staff Complete with a component, after reload |
| `video-H1-to-H2.webm`, `video-G1.webm` | Continuous recordings |
| `a11y/` | Accessibility trees: load error and completed job (no screen reader was run) |
| `logs/` | Per scenario: events, request bodies, per-frame page states, server records, focus. Times in ms |
