# Automation rules

A site's own rules, which the server follows by itself. It pauses one that runs more than 100 times in an hour, or whose author can no longer build rules there.

## Sub-features

Add a rule and switch it on, fill gaps on a work order, raise work from a meter reading, see which of two rules wins, pause and resume it, read why Hum paused one, and open the rules from Hum's notice.

## How to get to it (user POV)

Web: `Manage`, then `Manage` at the top of the page → `Automation rules`. The phone has no page for it yet.

Below 640 wide, a Planner's `Manage` has no way on to it: use Hum's pause notice, or widen the window. For ready-made rules, orders and previews in every state, see [the states for a visual review](automation-states.md).

## Driving it with the browser and native controls

Preconditions: Ada, Priya and Mei online. Mei holds only Manager at D02.

1. As Priya, choose `Add rule`. Name it `Every breakdown`, with `Work order created`, the condition `Work type` `Breakdown`, and `Add action` → `Tell people` for `Technician`. Choose `Save rule`, wait for the preview, then `Switch on`. As Mei, add `Seal watch` the same way for `Storekeeper`.
2. Raise a breakdown on a seeded asset. Within a few seconds Dana has one notification for it, and `GET /api/notifications` as Dana lists it once.
3. As Ada, change Mei's role at D02 from Manager to Technician ([People and roles](people-and-roles.md)). `Seal watch` reads `Paused by Hum` with `Mei Tanaka can’t build rules here any more.`
4. Raise breakdowns until `Every breakdown` has 101 runs in the hour. It reads `Paused by Hum` with `It ran more than 100 times in an hour.` The 101st tells nobody.
5. As Ada, open `Notifications` and select one of the two pauses. The rules page opens.
6. Choose `Review and resume` on each rule, then `Resume`. `Seal watch` is now by Ada; `Every breakdown` is still by Priya. Raise one more breakdown: each rule runs for that one only.
7. Compare with `GET /api/sites/:siteId/automation-rules`. For who made each change, use the audit recipe in [Evidence](../SKILL.md#4-evidence) with `table_name = 'automation_rule'`: Hum's pauses are by `system:automation`.

Filling gaps on a work order (web):

1. As Priya, save a checklist template from any order's checklist, such as `Belt restart check`. Add the rule `Line 3 breakdowns` with `Work order created` and `Work type` `Breakdown`. Under `Then`, `Add action` offers each action once: `Fill in the lead, crew or sub-type` (Marco, Crew B, `Mechanical failure`), `Choose readiness checks` and `Use a checklist`. The preview names what each past order would have been given, or `Nothing to fill in`. Save it and switch it on.
2. Raise a breakdown. The open order fills in by itself within a few seconds, and no check is met. `All activity` has `Crew B assigned by rule “Line 3 breakdowns”` and a line for each other gap. The rule's name is a button for Priya and plain text for Dana. From the keyboard it opens the rules, and browser Back puts focus on it again, here and in the Activity of the asset and its place.
3. Add `Planned work to Crew A` with `Work order status moved` and Crew A. On the order from step 2, set `No crew` in `Assign and schedule…`, then move it to Planned: the crew stays blank. An order whose crew nobody has touched gets Crew A.
4. For a locked week, give an untouched To plan order a day and shift, lock that week, then move the order to Planned. `Schedule changes` reads `Automation rule · Planned work to Crew A` with the time.
5. As Mei, start a rule on `Work order created` that fills in Crew A. Before it is saved it reads `Fills Crew on the same work as rule 1. Rule 1 is higher, so its crew is used.` `Move up` clears that and updates the preview; the order changes when the rule is saved. In the list, the warning is on the lower rule, and only while both are on.

Raising work from a reading (web):

1. On Drive Motor M-304 and Cooling Fan F-304, add a counter `Bearing temperature` in `°C`. As Priya, add the rule `Hot bearing` with `A meter reading is confirmed`, the condition `Reading`, and `Raise a work order` with a title, `Corrective` and `High`. The meter list has each kind with its unit first, then each meter with its asset's code. Choose the one on M-304, `is over`, `90`. The preview reads `Would have raised at least 1 work order. None was raised.` or `Would have raised no work order.` Save it and switch it on. Add a second rule by kind, `Any counter` in `°C`, the same way.
2. Record readings of 89, 90 and 94 on M-304. 89 and 90 raise nothing; 94 raises one work order for each rule. Record four more above 90: no more work is raised.
3. Open the rule's work order. `Problem` reads `Raised by rule “Hot bearing”, by Priya Nair`, then the reading with `limit 90 °C`, then `Matched again at …`, newest first, three lines and `Show all 4`. Change the rule's limit to 80: the work order still says `limit 90 °C`.
4. The rule's name is a button for Priya and plain text for Dana. From the keyboard it opens the rules, and browser Back puts focus on it again.
5. Type `90.` as a limit and choose `Save rule`: the field keeps it and says why. Choose `Location changed`: the reading and the raise row stay, each with `This doesn’t fit the event. Remove it, or choose another event.` Go back to the first event and both are as they were.

## Gotchas

A reading far above the last one is flagged and waits, and no rule runs until someone confirms it. As Sam, confirm it on the meter first. A rule Hum can't read is left out of the list; the others keep working.

`Switch on` and `Resume` wait for the preview. If the rule would have matched more than 100 times in one hour, its preview says so in amber, and it can still be switched on. Step 4 needs 100 breakdowns first; raise them with `POST /api/sites/:siteId/work-orders` from Priya's signed-in page and say so in the verdict. After Hum pauses a rule for this, its count starts again from none. Pausing and resuming it yourself doesn’t reset the count.
