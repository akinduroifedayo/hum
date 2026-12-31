# Web visual review, fourth focused recheck

- PR #1773, head `af3299cb3359e2f59be9eed0fb71b43d2cef828d`, compared with `54db41c0db6a0b1b474d9ec2b9ffefc55a8fd96b`
- Verdict: **FAIL**. Two blockers: the late tap (known), and a message that says a feed is on just after it was turned off (new).
- Fresh Hum per head, `HUM_FIXTURE=meter-pms`, Chromium, invented data. "before" files are the old head, "after" files the new one.
- The bright pink dot in the late tap recording marks each tap. It is mine, not Hum's.

## Blockers

1. **A late tap still approves the changed question.** 390x844, touch, 250 ms added per request. `after-late-taps.mp4` 0:10 to 0:44. Known since `9cd41de0`, unchanged.

   | Question | A tap every 0.6 s | One late tap |
   | --- | --- | --- |
   | `Turn on` | turned on, 0.25 s after the notice showed | turned on at 0.16, 0.41 and 0.72 s |
   | `Turn off` | turned off, 0.30 s after | turned off at 0.18, 0.41 and 0.71 s |
   | `Turn on changes…` | turned on, 0.21 s after | turned on at 0.18, 0.41 and 0.72 s |

2. **A toast says a feed is on after it was turned off.** New at this head. 390x844: turn on, open and close `Add signal` while the toast shows, turn off. The page says "Off since…, turned off by Ada Admin" and the toast says "… is on." for about 3 s, then "… is off.". `after-toast-390x844-after-turn-off.png`, `after-waiting-toast-390x844.mp4` 0:36 to 0:45. The old head said "is off." at once: `before-toast-390x844-after-turn-off.png`. The same happens if someone else turns the feed off while the sheet is open: `after-toast-390x844-off-by-someone-else.png`.

## Smaller findings

3. New: a queue follows the person off Machine feeds. On another site: `after-queue-on-another-site.png`. On People a new message shows first and the older feed messages follow it: `after-queue-people-1-new-message.png`, `after-queue-people-2-older-follows.png`.
4. Not new: after Edit signal is refused, focus falls to the page instead of staying in the form. The note arrives together with its status region, so a screen reader may miss it (not tested with one).

## Passed

- Edit signal keeps the draft and tells the truth: `before-edit-signal-1..4`, `after-edit-signal-1..5`, `after-edited-retry.mp4` 0:09 to 0:21.
- Rename blames no one: `before-rename-edited-retry.png`, `after-rename-edited-retry.png`, `after-edited-retry.mp4` 0:23 to 0:29.
- Toasts never lie on a dialog: `before-toast-320x300-*`, `after-toast-320x300-*`, `after-waiting-toast-320x300.mp4`, `after-toast-320x260-long-remove.png`, `after-toast-390x844-dark-turn-on.png`, `after-page-discard-320x300.png`.
- Other pages match the old head: `before-shell-people.mp4`, `after-shell-people.mp4`, and the `*-shell-*` screenshots.
