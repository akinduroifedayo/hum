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

### A refused follow-up with work on it (#1701)

1. On two phones with no signal, raise a follow-up from the same failed step. On the later one also log time and attach a photo to it. Sync the first, then the second, and restart the second.
2. On the second open Inbox → the refused follow-up. `What you entered` has the form’s labels and no ids, `What you recorded on it` lists the time and the photo, and the button names the job Hum kept. In the list, the time and photo rows say what each is. Discard the follow-up and restart: both entries are still in the Inbox with the same choice.
3. Move them. The kept job has one time entry and one photo with the first times and author, and the Inbox is empty. Repeat with the kept job closed, cancelled, and at a site the person has lost: closed and cancelled go to the Review queue, and the lost one names nothing and keeps the entries. Move them without discarding first and with no signal: the follow-up’s item says nothing yet. Back online, it says which job took them once Hum has both, then waits for Discard. When someone marked the step `No action needed` first, the item and each entry offer `Choose a work order` instead. It lists open and Complete jobs at the site, nearest first, without the inspection, and `Move` waits for a choice. Leave the sheet: nothing changed. Close the chosen job from the web with the sheet open: it stays in view with why, and `Move` is locked. Choose another and move both: it has one time entry and the whole photo, with the first times and author, and the step still reads `No action needed` with no job. The refused follow-up shows at the step until it is discarded and never answers it: the reason, its author and the missing buttons stay the same throughout.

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
15. Open an approval on an asset with closed work that recorded time, parts and labour rates. `Similar past fixes` follows `Why it’s needed`, and each row's time ends `in all` for Mei. For an approver who is only a Supervisor it ends `in parts`, unless the site lets Supervisors see labour cost. Nothing on the page mentions AI with AI off.
16. With a loopback provider ([AI settings](ai-settings.md)) and `Approver’s brief` on, `Brief` and `AI` sit between the title and the facts: `Title` and `Why it’s needed` with the whole title and selected observations in quotes, what similar work took and cost, then `From` with links to this order and each past one that contributed time or cost. Try `Replace press seal` with `The seal weeps at full pressure. It stopped the line twice last week. Parts are on the shelf.` The stub receives `{"feature":"approver_brief","data":{"work_type":"corrective","sentences":["replace","weeps pressure","stopped",""]}}` for Corrective work. Reply with `{"work":0,"why":[1]}` for the first observation or `{"work":0,"why":[2,1]}` for both in source order. Restart Hum between replies to clear the saved picks. With `{"work":0,"why":[]}` the whole description stays together. Without a description the same reply still gives the title, figures and links. With `The line is under pressure. Press the stuck valve.` picking the second sentence keeps both together. Stop the stub and restart Hum, then switch the feature off: each time `Brief` goes, and the list and the buttons work as before.

### Phone approvals and earlier work (#1524)

Repeat steps 15 and 16 on iOS and Android through Inbox → Approvals. Use fresh waiting orders. With both observations selected, check for two quotes under one `Why it’s needed` heading. Include an earlier fix with no recorded time or cost. It stays in the list and has no link under `From`. Open each linked code and each earlier fix, then go Back to the approval. Check large text, the AI mark, the time written and the fixed decision bar. Delay the stub beyond three seconds and approve while it waits. Repeat with Reject and a reason. No brief should appear after leaving. Switch accounts or sites with a reply pending and check again.

Disconnect after reading an item. Check the fetch time and that the decision buttons disappear. Repeat with the first similar work read held back. Only earlier work held on the phone should appear, with no price. Reconnect, close labour visibility for the Supervisor and sync. Check the same approval and one opened earlier, including offline.

### Approvals after an upgrade

Rebuilds the upgrade from a Hum without approvals (#1481). Use a scratch database.

1. Export a commit from before approvals (`dbe357296`) with `git archive` and start it with `scripts/dev.mjs` on that database. As Priya schedule a $5,500 job for Dana. As Ada add the rule above and switch rules on. As Priya schedule jobs at $5,200, $6,000 and $7,000, one Emergency, and one at $2,000 that you then raise to $5,200. Schedule two more and start one as Dana, and put the other On hold before any start. Dana can start every one of them here.
2. Stop it, and start this version on the same database. The log says how many work orders now wait and how many had started.
3. As Dana start each: all but the $5,500 job and the Emergency are refused with `work_order_waiting_approval`. The started one carries on with no approval.
4. As Mei and as Sam open `Notifications`: one row, `Approvals`, says `6 work orders from before the upgrade wait for your approval.` It counts once in the unread number, and the jobs count in `Conflict Inbox`. Toggle `6 work orders` with Enter and Space. Check the six codes and titles against the jobs that wait. Opening and closing the list leaves one unread. Open one link and check the matching work order and the read mark. Open the row itself for `Approvals`. Approve one and go back. Five remain and the decided link is gone. At one, check `1 work order from before the upgrade waits for your approval.` and `1 work order`. At zero the row goes. Priya and Ada have no row.
5. Compare the links with Approvals, oldest request first. Include a tie across pages and check ascending approval ID within the tie. Open a later link by keyboard. Use both the app and browser Back from the order. The same panel or page reopens the summary with fresh links and focus on that order. Reassign it while away and return. Focus moves to the count. Swap two assignments without changing the total and check the new links. At zero check that the row stays gone and focus lands safely. Collapse the list, visit another page, switch sites and back, or change roles. No previous list should reopen.
6. Restart the server while work still waits. Nobody gets another row. Repeat with more than 25 jobs and use `Load more work orders` to reach the last. Switch sites and people with the list open. Each sees only their own work. Compare the panel and narrow page in light and dark.

## Gotchas

Edits to different fields or a phone edit that started after the browser write may both apply cleanly. If this happens, repeat from a newly confirmed common value. An empty Inbox verifies only its empty state. Requesters and Viewers cannot settle a clash.

## A start refused for a rejection, on a phone

No device has run this journey. Below the screens, `apps/server/test/approval-phone-told-1523.test.ts` exercises the phone store, sync engine and transports against Hum and PostgreSQL. Both opening the Inbox feed and reporting a visible card stop a later offline first start or resume with the exact words below. The tests cover restart, retry and a lost push answer. `approval-visible-1523.test.ts` checks the visibility decision. Native measurements, window focus, taps and Discard still need a device.

Opening the card counts only when the rejection heading and the start of its reason are visible on the active, focused record (Ife, 2026-12-26). Background sync never counts. On Android, check visibility only when the card opens with that rejection, the person touches or scrolls the page, or a cover closes, while iOS also checks on return to the foreground. Hum records an offline look after earlier queued work on that order. As with the opened Inbox feed, a look on phone A and an offline start on phone B are ordered only by which reaches Hum first. A start that wins stands and work already started can still resume.

Preconditions: the approval rule from [Work orders](work-orders.md) is on, with approver Mei. Priya has two scheduled orders for Dana, both under the cost limit. Dana puts the second on hold on the phone without ever starting it, and the phone syncs.

1. Take Dana's phone offline. As Priya raise both estimated costs above the limit. As Mei reject both with a reason.
2. On a second phone signed in as Dana, sync without opening the Inbox feed. From Work orders, open each card. Scroll until the rejection heading and first line of the reason clear both bars. Wait for Hum to record both looks. Repeat on fresh orders with the card first seen offline, restart and reconnect. In a control run leave the cards unopened and the feed closed. The offline start then stands as `Started before approval`.
3. On the phone, still offline, press `Start work` on the first order and `Resume work` on the second. The phone's old answer lets both through. Reconnect and wait for `Needs review`.
4. Open each order on the phone. The first is back to Scheduled and the second is On hold. The card `Your change wasn’t applied` gives the reason `This work order was rejected. A planner has to submit it again before work can start.` The start's card says it moved to In progress; the resume's says only that you changed the order.
5. Open `Inbox` → `Conflicts and review`. Both items under `Not applied · yours` give the same reason. `Discard` on one clears it in both places.

A start refused while the approval still waits keeps its own words in both places: `It was waiting for approval when it reached Hum. Someone must approve it before work starts.` It takes a start made with signal on an old answer. A start made offline while the approval waits stands.

Repeat on iOS first, then Android. Keep the panel below the fold, under a sheet, behind Activity or another record, or on a locked phone while a rejection arrives. On Android also pull down the notification shade. Check that no row for Dana appears in `work_order_approval_told` until scrolling, dismissing the cover or returning to the foreground reveals the words. Check Android Back from the record and a sheet. Hold and resume the control job. After discarding a refusal have Priya edit the order and submit again, have Mei approve and sync Dana’s phone. Start should work.

## A refused stop, answer or correction on a phone (#1736, Paper Pa1T)

Use invented site data and two people. The SQLite and rendered screen cases in `apps/mobile/test/stop-review-1736.test.ts` also cover payloads from clients that send more or fewer answers. They do not verify a physical device.

1. Queue a new stop offline with a site reason and component. Retire the choice before sync. Repeat with a late answer after someone else answered, and a Supervisor correction after the stop or a failure answer in view changed. Reopen after sync and a restart. Check the author's Needs review count and the action title on list and detail. Another person must see none of these items. Keep notifications, requests, links and restarts working.
2. Check the refusal above the asset and the original site time. Rename a choice and check the original words. Compare planned and failed independently. Try Before, reopening, Unknown, Unknown reason, a blank new answer, a cleared correction, and an older payload missing fields. Check the quiet list of unchanged classifications and the exact correction reason. For answers in view try absent, empty and two. Expect no row, None and 2 respectively. Never expose identities, revisions or raw keys.
3. Pull a different value. Only confirmed differing subject fields belong in Already in Hum. Check that a hidden order, an unavailable stop and site loss reveal no protected details. Site loss removes the asset row. Check a Technician gets Supervisor guidance for an answer conflict. A Supervisor can open the asset to correct it. With lost rights or retirement check Discard alone, including the overflow. Opening leaves the item in review. Discard clears it and keeps the confirmed stop. No path resends.
4. Check iOS and Android in both appearances and at largest text. Check native back and overflow, triangle and words, reading order with VoiceOver or TalkBack, wrapping headings and names, no tile at large text, labels above values, scrolling through the privacy line and Open asset above Discard. Compare with Pa1T and Hum’s look in DESIGN.md.
