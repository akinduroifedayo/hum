# Automation rules

A site's own rules, which the server follows by itself. It pauses one that runs more than 100 times in an hour, or whose author can no longer build rules there.

## Sub-features

Add a rule and switch it on, pause and resume it, read why Hum paused one, open the rules from Hum's notice, show what a rule did, and remove one.

## How to get to it (user POV)

Web: `Manage`, then `Manage` at the top of the page → `Automation rules`. Priya, who has no other settings, lands on it directly. The phone has no page for it yet.

## Driving it with the browser and native controls

Preconditions: Ada, Priya and Mei online. Mei holds only Manager at D02.

1. As Priya, choose `Add rule`. Name it `Every breakdown`, with `Work order created`, the condition `Work type` `Breakdown`, and `Tell people` for `Technician`. Choose `Save rule`, wait for the preview, then `Switch on`. As Mei, add `Seal watch` the same way for `Storekeeper`.
2. Raise a breakdown on a seeded asset. Within a few seconds Dana has one notification for it, and `GET /api/notifications` as Dana lists it once.
3. As Ada, change Mei's role at D02 from Manager to Technician ([People and roles](people-and-roles.md)). `Seal watch` reads `Paused by Hum` with `Mei Tanaka can’t build rules here any more.`
4. Raise breakdowns until `Every breakdown` has 101 runs in the hour. It reads `Paused by Hum` with `It ran more than 100 times in an hour.` The 101st tells nobody.
5. As Ada, rename `Seal watch`, then open `Notifications`. The pause still says `Hum paused “Seal watch”.` under the rule's new name. Select one of the two pauses. The rules page opens.
6. Choose `Review and resume` on each rule, then `Resume`. `Seal watch` is now by Ada; `Every breakdown` is still by Priya. Raise one more breakdown: each rule runs for that one only.
7. Compare with `GET /api/sites/:siteId/automation-rules`. For who made each change, open `Audit trail` and set `Source` to `Hum`: it lists both pauses with their reasons.
8. Under `More` for `Every breakdown`, `Show what it did` lists its newest records. `Remove` `Seal watch`: its pause leaves Ada's notifications, and the audit trail keeps every entry.

## Gotchas

`Switch on` and `Resume` wait for the preview. Step 4 needs 100 breakdowns first; raise them with `POST /api/sites/:siteId/work-orders` from Priya's signed-in page and say so in the verdict. After Hum pauses a rule for this, its count starts again from none. Pausing and resuming it yourself doesn’t reset the count. `Find by code or name` in the audit trail finds no rule by its name; `GET /api/sites/:siteId/audit?record=<rule id>` gives one rule’s history. The notifications badge catches up with a removal at its next refresh.
