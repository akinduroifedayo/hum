# Conflict Inbox

When two devices change the same field from one starting version, Hum lets a reviewer compare their values and decide which to keep.

## Sub-features

Compare clashing fields, keep a value, enter a correction, undo a recent choice, act on a refused change, or decide an approval on the web.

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
9. Raise an emergency, a planned Breakdown and a job under a rule that names a role. The emergency's foot says `Emergency work doesn’t wait.` until it starts, the Breakdown's says nobody can start it, and rejecting the emergency before its start holds it like any other.
10. As Ada open `Reassign…` on a rule for a person and one for a role: the last sentence says who the next one still goes to. Rename the rule and change its approver: the side column keeps who this approval asked, the dialog has the rule as it is now.
11. Take the approver's role away while their answer is on its way (hold the request, change the role, let it go). The facts go at once, one sentence says the answer wasn't recorded, focus is on it, and a typed reason can be copied. Do the same to an Admin who is reassigning and to a planner who presses `Submit again`.
12. Note the badge and `Waiting for you`: both show `approvals.count` from `/api/notifications/waiting`. Hold a read of that route, then approve one: the count drops by one with the answer, and the held read doesn't raise it. The age is right once the next read lands.
13. Leave the page open and set the session's `last_seen_at` two hours back. After two polls it hasn't moved; opening an item moves it. Set it 31 days back: the next poll signs the person out and no approval is left on screen.
14. Read the heading levels at 1440, 1024 and 390 px. Beside the queue the item's title is level 2 and its sections 3; pushed, 1 and 2. An item that went or didn't load has the title's level.

### Approvals after an upgrade

Rebuilds the upgrade from a Hum without approvals (#1481). Use a scratch database.

1. Export a commit from before approvals (`dbe357296`) with `git archive` and start it with `scripts/dev.mjs` on that database. As Priya schedule a $5,500 job for Dana. As Ada add the rule above and switch rules on. As Priya schedule jobs at $5,200, $6,000 and $7,000, one Emergency, and one at $2,000 that you then raise to $5,200. Schedule two more and start one as Dana, and put the other On hold before any start. Dana can start every one of them here.
2. Stop it, and start this version on the same database. The log says how many work orders now wait and how many had started.
3. As Dana start each: all but the $5,500 job and the Emergency are refused with `work_order_waiting_approval`. The started one carries on with no approval.
4. As Mei and as Sam open `Notifications`: one row, `Approvals`, says `6 work orders from before the upgrade wait for your approval.` It counts once in the unread number, and the jobs count in `Conflict Inbox`. Open it: `Approvals` lists all six. Approve one and go back: the row says 5. Priya and Ada have no row.
5. Restart the server: the log says nothing of approvals, and nobody gets another row.

## Gotchas

Edits to different fields or a phone edit that started after the browser write may both apply cleanly. If this happens, repeat from a newly confirmed common value. An empty Inbox verifies only its empty state. Requesters and Viewers cannot settle a clash.

## A start refused for a rejection, on a phone

Nobody has driven this on a device yet. The steps below the screens are proven: `apps/server/test/approval-phone-told-1523.test.ts` runs the phone's own store and sync engine against Hum's real server. There the person is told by opening the phone's Inbox feed, not a browser. The start and the resume, both made offline, are each refused, and the functions the card and the Inbox take their words from give the exact words. Taps, layout and `Discard` on a device are not proven.

Hum refuses it only when the phone still holds an old answer and Hum has told that person of the rejection. Preconditions: the approval rule from [Work orders](work-orders.md) is on, with approver Mei. Priya has two scheduled orders for Dana, both under the cost limit. Dana puts the second on hold on the phone without ever starting it, and the phone syncs.

1. Take Dana's phone offline. As Priya raise both estimated costs above the limit. As Mei reject both with a reason.
2. As Dana, the same person, open both orders in a browser. Each says `Rejected`. Opening them is what tells Dana. Skip this step and the start stands as `Started before approval`.
3. On the phone, still offline, press `Start work` on the first order and `Resume work` on the second. The phone's old answer lets both through. Reconnect and wait for `Needs review`.
4. Open each order on the phone. The first is back to Scheduled and the second is On hold. The card `Your change wasn’t applied` gives the reason `This work order was rejected. A planner has to submit it again before work can start.` The start's card says it moved to In progress; the resume's says only that you changed the order.
5. Open `Inbox` → `Conflicts and review`. Both items under `Not applied · yours` give the same reason. `Discard` on one clears it in both places.

A start refused while the approval still waits keeps its own words in both places: `It was waiting for approval when it reached Hum. Someone must approve it before work starts.` It takes a start made with signal on an old answer. A start made offline while the approval waits stands.
