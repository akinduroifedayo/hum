# Web visual review of PR #1774 (#1734) at 9eb749d6

`VERDICT: FAIL, Web, 9eb749d6943eeb9f44be565197a32f2ba7aaed74`

Compared with 93ab97a83ceb26b2695fed64fb212cb10d2b7ae9. Invented fixture data. No real screen reader was run.

## Blockers

1. **High. Losing the connection destroys an open downtime form on a machine with no stops yet.** Open such a machine, press `Record downtime`, fill the form in, drop the connection. Expected: the form stays with what was typed, as it does at BASE and as DESIGN.md asks. Observed: the form and the Downtime section vanish without a word, and on reconnect the form comes back by itself, blank. `06-offline-empty-asset-run1.webm`: filled at 6.5 s, gone at 7 s, blank at 9 s. Repeated in run 2, and as an assigned Technician (`06-HEAD-assigned-empty-offline.png` against `06-BASE-assigned-empty-save-offline.png`). Cause: `apps/web/src/work-orders/AssetStops.tsx` lines 105 to 122, where being offline makes `mayRecord` false and the early `return null` unmounts the open form. Fix: keep the section while a form is open, and keep "may record" apart from "online".
2. **Medium. On a narrow screen, an unsure running stop prints its start and its duration over each other.** The overlap is 4 px at 390, 19 px at 375, 34 px at 360 and 74 px at 320. `08-overlap.webm` from 7 s; `08-overlap-run1-*.png` and `08-overlap-run2-*.png` (two people, two machines). Cause: `apps/web/src/asset-record.css` lines 404 to 430. Fix: let the start wrap, or give the duration its own row.

## File groups

01 before and after, same Viewer. 02 permission and placement. 03 recording. 04 link, correct, unlink, hidden work order. 05 history and Back. 06 offline, failure, slow, loading. 07 keyboard and accessibility tree. 08 layout, themes, large text. 09 motion, normal and reduced. 10 work order page and report.

`04-supervisor-detail.png`, `04-technician-stop-detail.png` and the `10-*-assigned-form.png` pair were caught during the dialog's fade.
