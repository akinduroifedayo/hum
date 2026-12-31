# Web visual evidence for PR #1771 (issue #1701), head 80b0cc20

Evidence only: no product code, and not for merging. All people, plants and jobs are invented sample data.

| Build | Commit | Evidence |
|---|---|---|
| Before | `ac96ecbb87125ff34ec79a2166c1e3bf2a32fb57` | `before/`, captured by this review |
| Head reviewed | `80b0cc20f10d8b74bb8a84875d209efb49554825` | `after/`, `cases/`, `similar/`, `recording/` |
| Main | `072fc00cd55851abc50f02f50d362d6e7b89f06e` | `main/` |

**Web: PASS.** The merge changes nothing a person sees or does on the finding step or its two dialogs.

| Before (ac96ecbb) | After (80b0cc20) |
|---|---|
| ![Before: step](before/1440-light-1-step.png) | ![After: step](after/1440-light-1-step.png) |
| ![Before: link](before/1440-light-2-link.png) | ![After: link](after/1440-light-2-link.png) |
| ![Before: reason](before/1440-light-3-reason.png) | ![After: reason](after/1440-light-3-reason.png) |

| Main (072fc00c), without the finding actions | After (80b0cc20) |
|---|---|
| ![Main: step](main/1440-light-1-step.png) | ![After: step](after/1440-light-1-step.png) |

| Reply lost, offline | Reconnected | Stale link refused |
|---|---|---|
| ![](cases/1440-light-priya/3-link-lost-offline.png) | ![](cases/1440-light-priya/3-link-reconnected-after.png) | ![](cases/1440-light-priya/4-stale-refused.png) |

## Recording: `recording/rec.mp4`, Priya Nair, 1440x900 light

- 00:03 1. Link existing work order
- 00:13 2. No action needed: blank refused, then a reason
- 00:22 3. Reply lost, offline, reconnect: link
- 00:35 3. Reply lost, offline, reconnect: no action
- 00:47 4. Stale link after Sam's reason, then Cancel
- 00:59 5. Cancel both dialogs
- 01:06 end

The black caption bar is the reviewer's, not Hum's. The session was signed in before recording, so there is no sign-in to cut.

`steps.md` has the method and every result. `SHA256SUMS` covers the other files.
