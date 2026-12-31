# Web visual review, PR #1773, third recheck

Head `54db41c0db6a0b1b474d9ec2b9ffefc55a8fd96b`, compared with `9cd41de0f97d197f7b80927ad5670e8e5c23b10f`. Verdict: **FAIL**.
`before-*` files are `9cd41de0`; `after-*` files are `54db41c0`. All data is invented.

The late repeated tap is a known blocker. Its guard is unchanged in this diff, and it wasn't tested again.

| Item | Result |
| --- | --- |
| A. Lost replies on turn on, turn off, turn on changes, remove | PASS, with two wording notes |
| B. Edited retry | FAIL (findings 1 and 2; both were there at `9cd41de0`) |
| C. Toast clearance | FAIL (finding 3, new here). Close and footer buttons are never under the toast |
| D. Discard `Close` | PASS |
| E. Scope and normal pass | PASS |

## Findings

1. **Edit signal drops the person's edit without a word.** Change °C to °F and save; the reply is lost and the read after it fails. Pick mm/s and save. The sheet goes back to °F with no message. Save again and it says "m.temp saved." Hum holds °F. Shots `after-edit-signal-1` to `-4`; `after-edited-retry.mp4` 0:12 to 0:17. Cause: the sheet's React key includes the mapping number, so it is rebuilt when the refusal's fresh read arrives, and the note goes with it.
2. **Rename blames someone else.** Rename a feed; the reply is lost and the read after it fails. Change the name and save. It says "Someone changed this feed." The only change was the person's own. `after-rename-blames-someone.png`; `after-edited-retry.mp4` 0:26.
3. **A long toast can't be scrolled.** `toast-clear.ts` listens for every scroll in the page, including the toast's own, and clears its style each time, so the toast jumps back to the top. By wheel and by finger it stayed at 0 of 72 px over Discard (2 of 6 lines can be read) and at 0 of 16 px over Remove at 320x300. With the toast's own scroll events kept from that listener, it scrolled to the end. `after-long-toast-discard-320x300.png`, `after-long-toast-remove-320x300.png`, `after-long-toast-320x300.mp4` 0:09.
4. **In a short window the toast hides the title.** At 320x300 a long toast covers all of the Remove title and its warning while `Remove` stays live. A short one covers the lower half of one-line titles. The build follows DESIGN.md, so the rule needs a decision. `after-long-toast-remove-320x300.png`, `after-turn-off-320x300-title.png`.
5. Minor: at 390x300 the toast above Remove is squeezed to 44 px and cuts off the bottom of `Dismiss`. `after-remove-390x300-dismiss-clipped.png`.
6. Minor: at 300 px tall the toast lies on the Rename field while it has focus; with a two-line toast it covers the whole field. `after-rename-320x300.png`.

## Recordings

- `after-lost-replies.mp4`: turn on 0:04, turn off that never arrived 0:12, turn on changes 0:19, remove 0:27, offline 0:33, back online 0:35. `before-lost-replies.mp4` is the same script at `9cd41de0`.
- `after-edited-retry.mp4`: Add feed 0:06, Edit signal 0:12, Rename 0:23.
- `after-toast-320x300.mp4`, `after-toast-390x844.mp4`, `before-toast-390x844.mp4`: Turn on 0:03, Remove 0:10, Discard 0:17.
- `after-long-toast-320x300.mp4`: a wheel over the long toast from about 0:09. The toast was kept on screen longer than its usual 4 seconds.

## Not covered

A screen reader, a real phone, and browser zoom itself (200% was a 640x400 window, the size a 1280x800 window has at that zoom).
