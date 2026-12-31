# PR 1776 native review, exact head b42b863dc35d0e341b8fed73e596d8da2daee00f
**iPhone PASS. Android PASS.** Before is the PR's base, e08094a3842d799b5eb0fe39b0c270587430d436. Both app builds ran the same steps against the same Hum (the PR's server), a stub AI on this Mac and invented data. No new screen: no Reading desk, sources, page or single job.

| No signal, after Hum stopped supporting the line | Before | After |
|:--|:--|:--|
| Android | ![Before](./android-before-4-offline-after.png) | ![After](./android-after-4-offline-after.png) |
| iPhone | ![Before](./ios-before-4-offline-after.png) | ![After](./ios-after-4-offline-after.png) |

| No signal, nothing changed (kept in both) | Before | After |
|:--|:--|:--|
| Android | ![Before](./android-before-2-offline-kept.png) | ![After](./android-after-2-offline-kept.png) |
| iPhone | ![Before](./ios-before-2-offline-kept.png) | ![After](./ios-after-2-offline-kept.png) |

## Steps
1. Three finished belt-slip orders with one cause. Open Similar past fixes with signal: AI lines show. Lose signal: they stay, with written and fetched times.
2. Correct one order's cause from another session, stop the stub, open the list with signal: no lines.
3. Put the cause back, sync without opening the list, lose signal, open it. Before: the old line returns. After: it doesn't.

Android also: signal lost while the list loads leaves the line (k2, k3); AI off removes it, also with no signal (n3).
## Accessibility
The AI lines are one item, "AI. The same cause was recorded on ...", then links to each source; each earlier fix is one button with its details (tree-*.txt). When the line goes, no empty item is left. Largest text wraps whole: 320 dp at 2.0 and iPhone at 3.1x (o1, o2).
## Not blocking, not this PR
Android 320 dp at 2.0, no signal: the shared header's "No connection" chip overlaps the site code.
## Limits
The iPhone simulator has no airplane mode, so its route to Hum was cut and the app relaunched. Android used airplane mode. Loss while loading and AI off were run on Android only. Spoken VoiceOver and TalkBack not run (milestone list). Dark theme not checked.
