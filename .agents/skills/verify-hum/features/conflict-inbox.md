# Conflict Inbox

When two devices change the same field from one starting version, Hum lets a reviewer compare their values and decide which to keep.

## Sub-features

Compare clashing fields, keep a value, enter a correction, undo a recent choice, or act on a refused change.

## How to get to it (user POV)

Web: open `Conflict Inbox` in the dock, or follow a record's `Needs review` link. iPhone and Pixel: open `Inbox` or the affected record's review banner. Sam (Supervisor) can settle a site clash.

## Driving it with the native controls and browser

Preconditions: fresh fixtures contain no pending clash. Have two signed-in sessions open the [motor](assets.md) with the same confirmed Model. Keep the phone disconnected from Hum during the next two edits.

1. As Priya, change Model to `Motor phone` offline and save. As Sam in the browser set the same field to `Motor web` and save. Reconnect the phone and wait for Needs review.
2. As Sam open the clash, verify both values and their origins, and choose `Keep device`. Allow the Undo period to finish. Reopen the motor on both clients after sync and confirm `Motor phone`. Inspect the record’s Activity for the choice. Restore the original Model.

## Gotchas

Edits to different fields or a phone edit that started after the browser write may both apply cleanly. If this happens, repeat from a newly confirmed common value. An empty Inbox verifies only its empty state. Requesters and Viewers cannot settle a clash.

## A start refused for a rejection, on a phone

Nobody has driven this on a device yet.

Hum refuses it only when the phone still holds an old answer and Hum has told that person of the rejection. Preconditions: the approval rule from [Work orders](work-orders.md) is on, with approver Mei. Priya has two scheduled orders for Dana, both under the cost limit. Dana puts the second on hold on the phone without ever starting it, and the phone syncs.

1. Take Dana's phone offline. As Priya raise both estimated costs above the limit. As Mei reject both with a reason.
2. As Dana, the same person, open both orders in a browser. Each says `Rejected`. Opening them is what tells Dana. Skip this step and the start stands as `Started before approval`.
3. On the phone, still offline, press `Start work` on the first order and `Resume work` on the second. The phone's old answer lets both through. Reconnect and wait for `Needs review`.
4. Open each order on the phone. The first is back to Scheduled and the second is On hold. The card `Your change wasn’t applied` gives the reason `This work order was rejected. A planner has to submit it again before work can start.` The start's card says it moved to In progress; the resume's says only that you changed the order.
5. Open `Inbox` → `Conflicts and review`. Both items under `Not applied · yours` give the same reason. `Discard` on one clears it in both places.

A start refused while the approval still waits keeps its own words in both places: `It was waiting for approval when it reached Hum. Someone must approve it before work starts.` It takes a start made with signal on an old answer. A start made offline while the approval waits stands.
