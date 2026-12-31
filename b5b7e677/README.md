# Web visual recheck, PR #1764 (#1725), at b5b7e677

Revision: `b5b7e677f58b18fa24c7a15d87b48cd87b3dc187`. Evidence only, not for merging. Invented data.
Real guest page on a local Hum (verify-hum), Chromium. 1280x1700 light, and 390x844 dark. PNGs at 2x.

Requests were held before the server and answers were held after it, in the browser's network layer. Access was removed and restored on the server by a planner. The only made-up answers are the 503s and dropped connections marked `made_up` in the logs.

| File | Shows |
| --- | --- |
| `J1-final-refusal.png` | An older read reached Hum after access was lost: only the load error |
| `J3-complete.png` | Complete won over a later "In progress" answer |
| `J4-while-hidden.png`, `J4-restored.png` | Recheck held 2 s, then typing back |
| `J5-failed-recheck.png` | Recheck failed: job still hidden |
| `J6-complete-after-late-answer.png`, `J6-late-timer-after-final-refusal.png` | Late timer answers changed nothing |
| `J7-picker-open-before.png`, `-while-checking.png`, `J7-select-restored.png` | A list open before, during and after |
| `J7-count-restored.png` | Bin count dialog back with its typing |
| `J7-leave-question-while-checking.png` | The leave question stays up over the check; it names nothing of the job |
| `390-dark-checking.png`, `390-dark-error.png` | Phone width, dark |
| `finding-code-in-message-after-refusal.png` | FINDING: "WO-0051 marked Complete." stays after access is lost |
| `finding-same-at-b0f15a2e.png` | The same at `b0f15a2e` |
| `video-hidden-recheck-to-final-refusal.webm` | Typing, hidden recheck, restore, revoke, final refusal, later Retry |
| `video-late-timer-after-complete.webm` | J6: a late Stop answer after Complete |
| `a11y/` | Full accessibility trees (CDP) by open window and state. No screen reader was run |
| `logs/` | Per case. Each request has sent, reached, answered and delivered times in ms, plus changes seen by the per-frame watcher |

Notes on the logs:
- `J7leave.json` says `ok: false` because its checks count any open dialog. The dialog is the leave question, which holds no job words.
- `Toast.json` and `ToastOverlap.json` say `ok: true` only because they hold no pass or fail check. They record the finding.
- `focusHidden` can be true for the one frame in which the job is hidden, until the browser moves focus to the page.
- Quick, Back, Confirm and J10 are the J10 regressions and use the older log form.
