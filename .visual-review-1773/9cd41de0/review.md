# Second visual recheck, Web: PR 1773, machine feeds

**FAIL** for head `9cd41de0f97d197f7b80927ad5670e8e5c23b10f`, 2026-12-30. "Before" shots come from a fresh install at `8913e459c9e4b1f5018843b2bfa121ddfba3fad6`. Invented data. In the two-person recordings Ada is on the left and Mei on the right.

## Blocker: on a phone, a late second tap still approves what the admin hasn't read

At 390 px, Ada taps Turn on over a slow connection (250 ms added to each request). Mei has changed °C to °F. Ada taps again every 0.6 s because nothing seems to happen. The changed dialog appears with Turn on in the same place, and the tap that lands 311 ms later approves °F. Turn off (362 ms) and Turn on changes (382 ms) do the same. Single late taps 67 ms, 321 ms and 458 ms after the change also approve.

The guard only ignores a click the browser counts as part of a double click, and that count restarts after about half a second. On desktop the button moved away in every case tried.

`narrow-late-tap.mp4`: Turn on refused 0:02, approved 0:03; Turn off 0:08, 0:09; Turn on changes 0:13, 0:14. `late-touch-*.png` show the feed afterwards.

Fix: after the question changes, ignore the confirm button for a moment whatever the click count, or move it.

## Major: "Not saved" when it was saved

When Ada's turn on or off succeeds but the answer is lost, the dialog says "Not saved. You're offline." The feed is already on or off, and Ada is online. The next try says so correctly. `i3-lost.png`, `i3-again-Turnon-lost.png`, `nothing-left.mp4` 0:20. The words are older than this change.

## Minor

- If Ada removes a feed and the answer is lost, Hum says "Someone removed ...". `i7-lostremove.png`
- At 390 px the last success message covers the confirm button of a dialog opened straight after it. The earlier head does this too. `toast-over-dialog-before-390.png`, `toast-over-dialog-after-390.png`

## Passed

Unseen mapping changes in all three dialogs, double and triple clicks, keyboard presses, the Close-only dialogs, stacked labels, removed feeds, the changed dialog's layout and focus, the shared button, and the normal pass.
