# M6 visual review queue

Review the shipped journeys on a running Hum, starting at `40e20ba936215a17c1c48cd6f068d9f41ad2de9a`. This inventory covers all 40 first-parent merges after `b055414fb`. Follow the [visual review guide](../../.agents/skills/verify-hum/references/visual-review.md). The milestone coordinator owns this queue. Only close a row after recording the reviewer, tested SHA, verdict and evidence for every affected platform. Record any remaining issue and its owner. A new PR needs its own review even if its journey appears here.

| Journey | Merged PRs | Surfaces | State |
| --- | --- | --- | --- |
| File selection, correction, preview, report and Undo | #1615 #1624 #1629 | Web | Pilot |
| Earlier work, nested navigation and return | #1623 | iOS, Android | Pilot |
| Import Undo and stale records | #1624 | iOS, Android | Queued |
| Shared parts, typography and navigation | #1590 #1592 #1597 #1606 | Web, iOS, Android | Queued |
| Estimates, Back, approval rules and similar fixes | #1605 #1610 #1613 #1617 #1618 #1619 | Web, iOS, Android | Queued |
| Agent access, proposals, meter readings and comments | #1598 #1608 #1611 #1622 #1628 | Web, iOS, Android | Queued |
| Activity, audit, Inbox and PM compliance | #1594 #1602 #1607 #1609 | Web, iOS, Android | Queued |
| Triage, start and imported PM retirement | #1599 #1600 #1604 #1616 | Web, iOS, Android | Queued |
| Export settings, progress and download | #1603 | Web | Queued |
| API reference and rendered errors | #1601 #1612 #1614 | Web | Queued |

Check indirect effects during those journeys. The fixtures, model, benchmark, event storage, sync, index, backup and sample-data changes (#1591 #1593 #1595 #1596 #1620 #1621 #1625 #1626 #1627) have no standalone screen identified. Add any visible change found in them to the relevant row.

For each pilot, record observations from matched stills first. Then run the journey and watch the recording. Identify findings visible only over time, such as lost focus, double navigation or a jump after loading. Use the result to recommend how to capture and present evidence. Both forms remain required. Finish the queue before the M6 work check and retain the separate milestone design review.
