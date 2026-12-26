# Conflict Inbox

When two devices change the same field from one starting version, Hum lets a reviewer compare their values and decide which to keep.

## Sub-features

Compare clashing fields, keep a value, enter a correction, undo a recent choice, act on a refused change, or decide an approval.

## How to get to it (user POV)

Web: open `Conflict Inbox` in the dock, or follow a record's `Needs review` link. iPhone and Pixel: open `Inbox` or the affected record's review banner. Sam (Supervisor) can settle a site clash.

## Driving it with the native controls and browser

Preconditions: fresh fixtures contain no pending clash. Have two signed-in sessions open the [motor](assets.md) with the same confirmed Model. Keep the phone disconnected from Hum during the next two edits.

1. As Priya, change Model to `Motor phone` offline and save. As Sam in the browser set the same field to `Motor web` and save. Reconnect the phone and wait for Needs review.
2. As Sam open the clash, verify both values and their origins, and choose `Keep device`. Allow the Undo period to finish. Reopen the motor on both clients after sync and confirm `Motor phone`. Inspect the record’s Activity for the choice. Restore the original Model.

### Approvals, on the web

Preconditions: Ada switches approvals on at the site and adds a rule with an estimated cost limit, approver Mei and backup Sam. Priya raises two work orders above it.

1. As Mei open `Conflict Inbox` → `Approvals`. Both wait, and the Inbox count is neutral, never red. As Sam open the first one too, choose `Reject…` and type a reason without sending it.
2. As Mei approve the first. Focus goes to the second item's title. Within 15 seconds Sam's dialog closes, the foot names Mei, and Sam can copy the reason. Nothing was sent for Sam.
3. As Mei reject the second with a reason. As Priya open that work order: the rejection leads the record and `Submit again` stays locked until Priya changes the estimate. Submit it, and Mei is asked again.
4. As Priya confirm there is no `Approvals` in the Inbox. As Ada switch to `Waiting for: everyone` and reassign one.
5. The side column says what the rule matched when it asked, from the saved values: change the estimate and it stays. `Before it can start` lists the readiness checks. Marking one as another person changes that list on the next read, with no `changed` line and the buttons still there.
6. Open an approval, then its work order, then the Inbox from the dock, and go Back and Forward: Needs review shows, not the approval. Switch site with an approval open: nothing from the first site shows.
7. Give Mei the Admin role, choose `Waiting for: everyone`, then take the role away as Ada. Within 15 seconds the switch and the others' rows go, and Mei's own queue stays.
8. Change the estimate as Priya while Mei has the item open, block the item's read, and approve: `Your answer wasn’t recorded.` shows with `Check again` alone. Unblock it and check again: the change shows and the buttons come back.
9. `Similar past fixes` (#1492): finish two work orders on an asset with time, a rate and a priced part, then raise a third above the limit there. Mei (Manager) reads `3 h 20 min, $386 in all`; Sam (Supervisor, labour closed) reads `$186 in parts`. With a service or another cost in it, Sam reads `excluding labour`. A missing price is said, and nothing priced shows no cost. On an asset with none: `No similar work finished yet`.
10. `Brief`: point the site's AI at a fake provider on loopback. The page reads `AI`, `Brief`, the lines, `From` with their sources, then when it was written. Open a source and a fix, and go Back each time: the same approval shows. A Ctrl or Cmd press opens a work order in a new tab.
11. Make the provider hang, then fail, then add a key it wasn't asked for. Two still bars hold the place for three seconds at most, then the page is the same without `Brief`, and a later answer doesn't come in. Approve, reject and reassign while it hangs: each goes through at once, and the foot never moves. Switch the feature off: no brief request is sent.
12. With an item open and the network log showing, wait for the 15-second refresh: the item and the evidence are read again with `x-hum-automatic-read`, and the brief isn't. Change the estimate: both leave with the old figure. Make Mei a Supervisor: the labour cost and the brief written beside it go on the next refresh. End Mei's access: the item goes too. Sign out and in as Sam in the same tab: nothing of Mei's shows.
13. Block only `/evidence`: `Couldn’t look for similar work` shows in that panel with `Try again`, and Approve still works.

### Approvals, on a phone

Preconditions: as on the web, with step 9's finished work and step 10's fake provider. Mei is signed in on the phone. Work through it on an iPhone and a Pixel.

1. Open `Inbox` → `Approvals` and an item. `Brief` comes first with its `AI` mark and sources, then the facts, then `Similar past fixes`. Open a source and a past fix, and go back each time: the same approval shows.
2. Make the provider hang: the facts and the similar work can be read and Approve works at once. After three seconds the placeholder goes, and a late answer doesn't come in. Switch the feature off: the page is the same without `Brief`.
3. Open labour cost at the site and read two approvals as Sam (Supervisor), the second on an asset with no similar work. With the second open, close labour cost as Ada and wait for the phone's next sync. Turn on airplane mode and open the first: its labour cost, totals and brief are gone, and the work this phone holds shows in their place, with no cost. Mei (Manager) keeps hers. Then take the Manager role from Mei, leaving Supervisor: after the next sync hers go too.
4. Turn on airplane mode with the item open: the similar work and the brief stay with the time they were fetched. Open an item never opened online, on an asset with finished work on this phone: `Similar past fixes` lists that work under `Showing earlier work on this conveyor that this phone holds. Work on others like it needs a connection.`, with no cost and no brief. Open a row and go back: the same approval shows. With no finished work on that asset it says `No earlier work on this conveyor is on this phone.`, and with the work order itself not on the phone, that nothing was fetched. Turn airplane mode off: the lookup goes and Hum's own answer comes in.
5. Change the estimate as Priya, then sign out and in as Sam: neither the old brief nor anything of Mei's shows.
6. Set text to 200%: nothing is cut off, and a screen reader reads each fix as one button.
7. Close Hum and send the phone an approval, on Android and on an iPhone whose build has the current notification extension. Press the push: that approval opens, with its evidence and brief. Hum's request log has the reads of the opening without `x-hum-automatic-read`; each 15-second refresh, and the reads after a sync or a reconnect, have it as `1`. A push about anything else opens its work order.
8. Press a push for one site while another is open: the push's site opens, then its approval, and nothing of the first site shows, with signal or without. Do it again with a rejection half typed: Hum asks first, and `Keep editing` keeps the words and the open approval.
9. Note the count on the `Approvals` row, then approve one item: the row, the tab's badge and the list agree. Take away every role that approves while the Inbox shows: after the next sync the row and its part of the badge go, without a second sync.
10. Send an approval push, end that person's access to its site, and press it after the next sync: the top of the Inbox shows, with nothing of the approval, and Hum's request log has no read of it. Give the access back: the approval doesn't open by itself.

## Gotchas

Edits to different fields or a phone edit that started after the browser write may both apply cleanly. If this happens, repeat from a newly confirmed common value. An empty Inbox verifies only its empty state. Requesters and Viewers cannot settle a clash.
