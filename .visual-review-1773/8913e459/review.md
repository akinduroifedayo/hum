# Visual recheck, Web: PR 1773, machine feeds

**FAIL** for head `8913e459c9e4b1f5018843b2bfa121ddfba3fad6`, 2026-12-30. Earlier review: `764c328dbe681886db6b357463d0daef29e0ea95`. "Before" shots come from a fresh install at that earlier head, "after" from one at the new head. Invented data. The recording shows two Admins side by side: Ada on the left, Mei on the right.

## Blocker: a refused Turn on doesn't show what changed

Ada opens Turn on for a feed that is testing or off. Mei changes a signal's unit from °C to °F. Ada confirms and is rightly refused: "Someone changed this feed. It now shows as it is. Check it, then try again." The dialog reads the same as before and never names the signal or its unit, and it covers the unit on the page. Focus is on Turn on. A second press approves °F.

`s6-refused-unit-hidden-390.png`, `s6-now-approved-390.png`, `s4-r-refused.png`; `narrow.mp4` 0:18, `two-admins.mp4` 0:46.

Fix: after a refusal, list the signals as they are set up now, as Turn on changes does.

## Major: the dialog can offer changes that don't exist

If Mei changes the signal and also turns the feed on, Ada's refused dialog asks "Turn on the changes to Press line gateway?" with nothing listed, because nothing is waiting. Pressing Turn on writes nothing and says the feed is on. `s5-r-no-changes.png`; `two-admins.mp4` 0:58.

Fix: say it is already on, and offer only Close.

## Minor

- The From value has no "From:" label when rows stack, against DESIGN.md, Narrow and offline. The Result value in stacked events has none either.
- A feed removed while the dialog is open closes the dialog without saying why.

## Passed

The breadcrumb, the row padding, stale and replayed turn on and turn off, stale mappings at the server, focus, announcements, Escape and cancel, reduced motion and the normal pass.
