# Web visual review, final focused recheck

- PR #1773, head `d6f6acfebc48d735ea740ac2165b2d3d6dc8519b`, compared with `af3299cb3359e2f59be9eed0fb71b43d2cef828d`
- Verdict: **FAIL**. One blocker. Both blockers from the last round are fixed.
- Fresh Hum per head, `HUM_FIXTURE=meter-pms`, Chromium, invented data. "before" files are the old head, "after" files the new one.
- The pink dot in the late tap recordings marks each tap. It is mine, not Hum's.

## Blocker

**A feed's message follows the person to another site and contradicts the page there.** Dallas and Reno each have a feed named Packing line; names only have to be unique within a site. Turn it on at Dallas, then switch to Reno. Reno's page says "Packing line, Testing" and the toast says "Packing line is on.", with no site named.

- 1440x900, nothing queued: about 2.5 s. `blocker-other-site-1440x900.png`, `blocker-other-site-1440x900.mp4` from 0:04.
- 390x844, one message queued before it: "is on." first appears about 2 s after arriving at Reno and stays about 4 s. `blocker-other-site-390x844.png`, `blocker-other-site-390x844.mp4` from 0:06.
- Not new: the old head does it too. The last round rated the queue on another site as smaller, because it wasn't tried with the same name at both sites.
- Cause: `settleToasts` in `toast-line.ts` skips messages whose site isn't the open one, and nothing drops them when the site changes.
- Fix: drop feed messages when the open site changes, or name the site in them.
- The Reno feed was added in the database, because the fixture's integration has no role there. That is why its row carries a warning.

## Smaller findings

1. New: in very short windows `Close` lies where `Turn on` was. At 320x300 a late tap closes the notice before it can be read. Nothing is saved, and the page still shows the true state. At 390x280 a tap every 0.6 s closed the dialog, reopened it and turned the feed on. Normal phone sizes, 390x300 and landscape phones didn't write anything.
2. Not new: holding Enter on `Close` or `Keep testing` opens and closes the dialog over and over, because focus returns to the button that opened it. Pressing Enter twice reopens the question. Nothing is approved.
3. Not new: a double tap on the lowest button of a sheet at 390 px also presses `PMs` in the bottom bar.
4. A message still in line on People can be out of date if someone else changes the feed meanwhile. `after-stale-on-people.png`. A new message on People shows before older feed messages.
5. Not new: after Edit signal is refused, focus falls to the page.

## Passed

- Conflict, `Close` only, reopen, turn on: `feature-conflict-reopen-turn-on.mp4` 0:20 to 0:31, `feature-1` to `feature-5`.
- Late taps: `before-late-taps.mp4`, `after-late-taps.mp4`, `before-late-*`, `after-late-*`. 43 runs at 390x844, 36 at 1440x900 and 36 with keys: none wrote anything.
- Refused dialog in each state: `u-refused-*`, `after-refused-320x300.png`, `after-refused-dark-390x844.png`.
- Status toast at one site: `before-toast-390x844-after-turn-off.png`, `after-toast-390x844-after-turn-off.png`, `before-waiting-toast-390x844.mp4` 0:42, `after-waiting-toast-390x844.mp4` 0:43.
- Growing dialogs: `before-overlap-one-painted-frame.png`, `after-first-painted-frame.png`. The toast is painted magenta and the dialog's top edge green for measuring. The old head painted the overlap for a frame, the new one never did.
- Waiting toasts: `after-waiting-toast-320x300.mp4`.
- Remove: `after-remove-*`.
- People toast matches the old head: `before-people-*`, `after-people-*`.

## Not covered

A screen reader, a real phone, a real export and restore (the restored state was set in the database), a sender with no role, a person with a role only at another site, offline on first load.
