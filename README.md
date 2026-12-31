# PR 1774 native review, exact head 8d49473f2d74c5c0f8bd12e17b43c762b98760b3
iPhone 18 Pro 402 pt: **FAIL** (one blocker). Pixel 7, Android 15: **PASS**. Invented fixture data, exact-head JS in a reused native shell.
## iPhone blocker: the job opens late or never from a report stop
After both sheets close, the bare report shows before the job: just-linked 0.4, 1.8, 2.4, 2.9, 3.6, 3.9, 4.3, 4.7, 6.4 s; already-linked 0.4, 0.9, 2.3, 2.8, 3.1, 4.0 s. Once it never opened in over 10 s (ios/v02-linked-quiet.mp4); another linked row still showed the report 6 s after the tap. Reduce Motion on and off both do it. The earlier build took about 0.8 s in all (round 3 v32), so this is a regression.
The old freeze is gone: ios/v01-link-then-open.mp4, no "already presenting" lines, Back returns to Records. A tap while the link list fades is ignored safely. Double tap after Correct, Cancel opened the job once (about 5.5 s later).
## Android handoff: pass
Already-linked row: job opens in one change (android/h1-linked.mp4). Link then open: h2-fresh.mp4. Back returns to Records both times.
## Restart date: pass on both
No word or number splits. Clear empties date and time at normal and largest sizes.
iPhone: 3 lines beside Clear at normal size; stacked from extra-large; Clear goes under the date at the largest size.
Android: 411 dp 3 lines; 411 dp 1.1/1.15/1.3, 400 dp 1.3, 393, 360, 320 dp stacked, one line; 411 and 320 dp at 2x two lines beside Clear. Clear never needs to go under the date at Android sizes tested.
Not blocking: at 400 dp, 1.0 the date takes 4 lines (Wed / 30 / Dec / 2026), android/d-400-1x.png. 393 dp stacks and looks better.
## Limits
Spoken VoiceOver and TalkBack not run (milestone list, #1775). Trees read from snapshots only. Timings come from recordings on a busy Mac simulator; Android and the earlier iPhone build ran in the same setup without the delay. Unlink then open not run.
