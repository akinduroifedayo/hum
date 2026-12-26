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

## Gotchas

Edits to different fields or a phone edit that started after the browser write may both apply cleanly. If this happens, repeat from a newly confirmed common value. An empty Inbox verifies only its empty state. Requesters and Viewers cannot settle a clash.
