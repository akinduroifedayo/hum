# PR 1771 native review, exact head 80b0cc20f10d8b74bb8a84875d209efb49554825
**iPhone PASS. Android PASS.** Targeted recheck after main 072fc00cd was merged onto ac96ecbb, which passed on both phones. Exact-head JS in reused native shells, tree equal to the commit, invented data.
## Android 15, Pixel 7
- Reader order Close, heading, confirm, body at 411, 346 and 320 dp at 1.0, and 320 dp at 2.0 (tree-android-*.txt).
- 320 dp at exactly 2.0, real keyboard: eight lines typed, the caret line and Save reason stay visible, one tap saves and returns to the answered step (android-v01-320-2x.mp4).
- Close asks first; Keep editing keeps the text. Linking an existing work order shows it under the step (android-e4-linked.png).
## iPhone 18 Pro, iOS 27.2
- Reason opens with the field focused; six lines, Cancel, Keep editing, Save, back at the step (ios-v01-reason.mp4).
- Largest text: lines 1 to 5 stay visible, Save works (ios-v02-xxxl.mp4). Link sheet saves (ios-j3-linked.png).
## Not blocking
1. Android: Discard after typing moves the job page, leaving the step half behind the action bar (android-v03-discard.mp4). Seen three times here and also at ac96ecbb, where the earlier review missed it. Not from the merge. Closing without typing does not move it.
2. iPhone at the largest text: line 6 falls behind the keyboard. Same as ac96ecbb; older forms do it too.
3. iPhone reads the confirm before the heading; Android at 2.0 left-aligns a two-line confirm. Both as before.
## Limits
Spoken VoiceOver and TalkBack not run (milestone list). Carried from ac96ecbb, not replayed: German-length words, 346 dp at 2.0. Dark theme not checked. Focus after closing was not read from the tree.
