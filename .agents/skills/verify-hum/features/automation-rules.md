# Automation rules

A site's own rules, which the server follows by itself. It pauses one that runs more than 100 times in an hour, or whose author can no longer build rules there.

## Sub-features

Add a rule and switch it on, fill gaps on a work order, raise work from a meter reading, see which of two rules wins, pause and resume it, read why Hum paused one, open the rules from Hum's notice, show what a rule did, suggest a purchase request, call a webhook, and remove one.

## How to get to it (user POV)

Web: `Manage`, then `Manage` at the top of the page → `Automation rules`. Priya, who has no other settings, lands on it directly. On a narrow window, `Manage` is in the `More` menu and then beside `Asset types`, or beside `Labour and cost` for a Manager. Phones (Planner, Manager and Admin): open the site sheet → `Automation rules`. It lists every rule with its state, and a rule’s page has `Pause` or `Resume`. Rules are built, edited, first switched on and removed on the web only. The phone also shows the notices. One about a paused rule opens that rule, and a purchase suggestion opens in the request form.

## Driving it with the browser and native controls

Preconditions: Ada, Priya and Mei online. Mei holds only Manager at D02.

1. As Priya, choose `Add rule`. Name it `Every breakdown`, with `Work order created`, the condition `Work type` `Breakdown`, and `Add action` → `Tell people` for `Technician`. Choose `Save rule`, wait for the preview, then `Switch on`. As Mei, add `Seal watch` the same way for `Storekeeper`.
2. Raise a breakdown on a seeded asset. Within a few seconds Dana has one notification for it, and `GET /api/notifications` as Dana lists it once.
3. As Ada, change Mei's role at D02 from Manager to Technician ([People and roles](people-and-roles.md)). `Seal watch` reads `Paused by Hum` with `Mei Tanaka can’t build rules here any more.`
4. Raise breakdowns until `Every breakdown` has 101 runs in the hour. It reads `Paused by Hum` with `It ran more than 100 times in an hour.` The 101st tells nobody.
5. As Ada, rename `Seal watch`, then open `Notifications`. The pause still says `Hum paused “Seal watch”.` under the rule's new name. Select one of the two pauses. That rule opens, with `Resume` at its foot. On iPhone and Android, select each of the two in `Inbox`: its own rule opens with the reason and `Resume`, and Back returns to `Inbox`.
6. Choose `Review and resume` on each rule, then `Resume`. `Seal watch` is now by Ada; `Every breakdown` is still by Priya. Raise one more breakdown: each rule runs for that one only.
7. Compare with `GET /api/sites/:siteId/automation-rules`. For who made each change, open `Audit trail` and set `Source` to `Hum`: it lists both pauses with their reasons.
8. Under `More` for `Every breakdown`, `Show what it did` lists its newest records. `Remove` `Seal watch`: its pause leaves Ada's notifications, and the audit trail keeps every entry.
9. As Priya, add a rule that starts from `Waiting for approval` and one from `A meter reading is confirmed`, each telling `Technician`. Save work that an approval rule holds, then record an ordinary reading as Mei. Dana has one notification for each: the first opens the work order, the second the reading's asset.
10. As Priya, add rules that start from `Assigned to someone or to a crew`, `Day or shift changed` and `Work order short of parts`, each telling `Storekeeper`. Give a work order a lead, plan it on a day and shift, then reserve more of a part than there is. Luis reads each in those words, never `Assigned to you`, and each rule's `Show what it did` lists the work order once. Move that reservation to a second work order with a rule on `Part reservation moved`: it runs once for each of the two. `Due today or overdue` runs once for each of the lead's shifts, when Hum finds the work due: at the start, partway through, or after the shift ended. It runs once more when the work turns overdue during one. Two events start no rule: what is bought for a work order, which Hum raises only to tell a lead, and parts reserved, which it raises even when none could be held.
11. For a purchase suggestion, first set up a part with two vendors and a bin ([Purchasing](purchasing.md)). As Priya, add a rule from `Work order created`, choose `Add action` → `Suggest a purchase request`, the part and a quantity of 7. The preview says `Nothing was requested.` Switch it on and raise a work order. Luis has one notification, `Purchase request suggested · rule “…”`, and `Purchases` has no new request.
12. As Luis, open it. `New request` has the part locked, 7 units, and no bin or vendor chosen, under `Suggested by rule “…”, by Priya Nair`. Choose both and `Submit request`. Open the notification again: it leads to the saved request. As Mei, approve it. Luis is its requester, stock is unchanged and no order exists yet.
13. For the phone, raise another work order that the rule matches and open its notification as Luis in `Inbox`. The same form opens with the part locked and 7 units. With no signal it says to reconnect and submits nothing. After `Submit request` it shows the saved request, as does opening the notification again.
14. As Ada, add a webhook `Line board` at D02 with no events ([Webhooks](webhooks.md)). As Priya, add a rule from `Work order created`, then `Add action` → `Call a webhook` and `Line board, on`. The preview says `Would have called Line board … Nothing was sent.` Switch it on and raise a breakdown. Its Activity reads `Call to Line board queued by rule “…”`, and Dana reads `Webhook call queued by rule “…”`. As Ada, pause `Line board` and raise another: `Line board wasn’t called: it is paused.` It stays so after `Line board` is on again.

## Every state, ready to look at

For [visual review](../references/visual-review.md). Start the launcher from a clean checkout with `HUM_FIXTURE=automation` in its environment ([SKILL.md](../SKILL.md), or [cloud.md](../references/cloud.md) in a container). [dev-fixture-automation.mjs](../../../../scripts/dev-fixture-automation.mjs) then adds 25 rules through Hum's own API, starts them with ordinary work, and waits until the server has run them. It refuses any `HUM_URL` or `DATABASE_URL` that isn't on this computer, and any database but the fixture company's. It prints the code of each work order a rule raised. Everything is dated today, because a preview counts the events Hum itself recorded. Nothing is sent outside Hum.

The task to judge: a Planner makes a rule that raises work when a reading passes a limit, sees what it would have done, switches it on, and a Technician can tell from the work order why it is there. Compare with `DESIGN.md` › *Automation rules (#412)*, which has no boards, the shipped *Work order approvals* page for the rows, and a request's origin on a work order for `Raised by rule`. The phones draw nothing about the rule on a work order (`apps/mobile` doesn't read `raised_by_rule`), so only their `Automation rules` screen and their Inbox need a look.

All are at D02 unless the row says otherwise. Ada chooses a site after signing in. For every web row: light and dark, 1440, 900 and 390 wide, and 200% page zoom.

| State | Sign in as | Where |
| --- | --- | --- |
| No rules yet | Priya | A second run, without `HUM_FIXTURE` |
| On, with runs | Priya | `Line 3 breakdowns`. `More` → `Show what it did` lists two runs |
| Never switched on | Priya | `Emergencies` |
| Paused by a person | Priya | `Finished work` |
| Paused by Hum, too many runs | Priya | `Wash Yard changes`. `Review and resume` opens it; its preview warns about the busy hour |
| Paused by Hum, author can’t build rules | Priya or Ada | `Seal watch`, by Lena Okafor, now a Viewer |
| Something it names is gone | Priya | `Night cover`: Crew C was archived |
| Long names | Priya, Dana | `Combustion air blower RTO-2…` and its order: everything wraps, and only the page’s path is cut short, over the whole name in the heading. `Tell the technician about every breakdown…` has a name of 100 characters, and Dana a notice from it |
| Rule notices | Dana, on web, iPhone and Android | `Notifications` has seven: four work orders, an asset, a location and a PM. Each opens its record |
| Rules on a phone | Priya, on iPhone and Android | The same rules, order and states as the web. One Hum can’t read keeps its place and opens nothing. A rule off or restored has no button. With no signal the list says `As it was at` and the button can’t be pressed |
| Pause notices | Ada (three), Priya (two), on web, iPhone and Android | Each opens its own rule, and a phone’s Back returns to `Inbox`. On a phone the row says the whole reason, also under a long name and at the largest text. With no signal the rule’s page says `Needs a connection.` and opens the rule when it is back |
| Fills in planning, and another rule on the same gap | Priya | `Mixer breakdowns`, and `Mixer paddle jams on start`, which it filled in: Marco, Crew B, a sub-type, two checks and a checklist. `Mixer work to Crew A` is lower and warns that the first rule's crew is used |
| Rule for one meter, limit changed since | Priya | `Hot bearing on M-304` says `over 95 °C`. Its order `Check the hot bearing on M-304` still says `limit 90 °C`, and `Matched again at 97 °C` |
| Rule for a kind of meter | Priya | `Air pressure too high`: `any counter over 6 bar` |
| Matched once | Dana | The order on Case Erector CE-1: the reading that raised it and no `Matched again` |
| Matched again once, three times | Dana | The orders on Tray Sealer TS-4 and Bag Sealer BS-4: one line, then three; no button |
| Matched again more than three times | Dana | The order a rule raised on Ribbon Mixer MX-2: three lines and `Show all 5` |
| Emergency work | Dana | `Find and stop the ammonia leak`: `Priority 1`, and the rule as its origin |
| Fills, raises and tells | Priya | `Labeller breakdowns`: the breakdown has Crew B, and the order the rule raised names the rule and no reading |
| Flagged reading waiting | Sam | Assets › `Readings to check` › Glue Pot GP-1 › `Meters` › `Glue temperature`: 120 °C waits and `Glue pot too cold` has raised nothing. Confirm it: one order within a few seconds. This uses the state up |
| Preview, no matches | Priya | `Preview: no matches`: `Would not have matched anything.` with what to do |
| Preview, a few, one voided since | Priya | `Preview: a few, one voided since`: four matches; 88 °C says `voided since` |
| Preview, more than 100 in one hour | Priya | `Preview: more than 100 in one hour`, in amber: `Would have run 130 times in one hour on <today>. Hum pauses a rule at 100.` `Switch on` works. Type 2.385 as the limit for 101 and 2.395 for 100: the line goes, and nothing else moves out of place |
| Meter gone | Priya | `Gearbox oil too hot`, in amber on the row and under the field: it was removed, choose another |
| Asset taken back by an import undo | Priya | `Tray washer changed`, in amber: `Tray Washer TW-9 was retired or removed. Choose another asset.` No matches |
| A raised order, and Back | Priya | `Hot bearing on M-304` › `More` › `Show what it did` › the first line opens the order. Browser Back opens the rule |
| Site with no meters, no rules | Ada, at Waco Depot 1 | `No automation rules yet`. In `Add the first rule`, a `Reading`’s meter list says `No results` |
| No permission | Dana | `Manage` has no `Automation rules`. On a raised order the rule’s name is plain text |
| After a restore | Ada, then Priya | Last, because it can’t be undone: run the step below, then reload. It gives Hum a new identity and brings back no package, so `Full export` has no list of what is left. Ada has `Review and switch on`; Priya reads `An Admin can switch it on.` Phones download the site again |

```sh
HUM_URL=<endpoints.api> DATABASE_URL=<endpoints.database> node scripts/dev-fixture-automation.mjs restored   # both from run.json
```

Loading, failed and offline come from the browser. In Playwright, sign in as Priya, then before opening `Automation rules`:

- **Loading:** `await page.route("**/api/sites/*/automation-rules", () => {})`
- **Failed:** `await page.route("**/api/sites/*/automation-rules", (route) => route.fulfill({ status: 503, body: "{}" }))`. For `Try again`, `await page.unroute("**/api/sites/*/automation-rules")` first.
- **Offline:** open the page first, then `await page.context().setOffline(true)`

By hand, use the network panel of the browser’s developer tools: block the request, or choose Offline.

In the editor, delay `POST …/preview` and the last answer stays, with `Working it out…`. Fail it: `Couldn’t work this out` and `Try again`; `Switch on` waits and `Save rule` doesn’t. Offline, the words stay and the foot says why it can’t save.

**Permission lost.** Do this late: it pauses the rules Priya built. As Ada, change Priya from Planner to Technician while Priya has a change unsaved, then press `Save rule`: the page turns to plain words, with `You can’t build rules here` and focus on the rule’s name. The unsaved words can be selected and copied, and only `Close` is left, which asks before it drops them. A changed limit does the same as its preview is refused. Make Priya a Planner again and load the page: the rules say `Paused by Hum`, why, and `Review and resume`.

**Keyboard, screen reader and touch.** Tab goes field by field, then `Close` and `Switch on`. The preview’s answer and its amber line are one polite region: a change to either reads both. On web below 768 the rule’s name on an order is 44px tall, so its line is taller.

Filling gaps on a work order (web):

1. As Priya, save a checklist template from any order's checklist, such as `Belt restart check`. Add the rule `Line 3 breakdowns` with `Work order created` and `Work type` `Breakdown`. Under `Then`, `Add action` offers each action once: `Fill in the lead, crew or sub-type` (Marco, Crew B, `Mechanical failure`), `Choose readiness checks` and `Use a checklist`. The preview names what each past order would have been given, or `Nothing to fill in`. Save it and switch it on.
2. Raise a breakdown. The open order fills in by itself within a few seconds, and no check is met. `All activity` has `Crew B assigned by rule “Line 3 breakdowns”` and a line for each other gap. The rule's name is a link for Priya and plain text for Dana. From the keyboard it opens the rule, and browser Back puts focus on it again, here and in the Activity of the asset and its place.
3. Add `Planned work to Crew A` with `Work order status moved` and Crew A. On the order from step 2, set `No crew` in `Assign and schedule…`, then move it to Planned: the crew stays blank. An order whose crew nobody has touched gets Crew A.
4. For a locked week, give an untouched To plan order a day and shift, lock that week, then move the order to Planned. `Schedule changes` reads `Automation rule · Planned work to Crew A` with the time.
5. As Mei, start a rule on `Work order created` that fills in Crew A. Before it is saved it reads `Fills Crew on the same work as rule 1. Rule 1 is higher, so its crew is used.` `Move up` clears that and updates the preview; the order changes when the rule is saved. In the list, the warning is on the lower rule, and only while both are on.

Raising work from a reading (web):

1. On Drive Motor M-304 and Cooling Fan F-304, add a counter `Bearing temperature` in `°C`. As Priya, add the rule `Hot bearing` with `A meter reading is confirmed`, the condition `Reading`, and `Raise a work order` with a title, `Corrective` and `High`. The meter list has each kind with its unit first, then each meter with its asset's code. Choose the one on M-304, `is over`, `90`. The preview reads `Would have raised at least 1 work order. None was raised.` or `Would have raised no work order.` Save it and switch it on. Add a second rule by kind, `Any counter` in `°C`, the same way.
2. Record readings of 89, 90 and 94 on M-304. 89 and 90 raise nothing; 94 raises one work order for each rule. Record four more above 90: no more work is raised.
3. Open the rule's work order. `Problem` reads `Raised by rule “Hot bearing”, by Priya Nair`, then the reading with `limit 90 °C`, then `Matched again at …`, newest first, three lines and `Show all 4`. Change the rule's limit to 80: the work order still says `limit 90 °C`.
4. The rule's name is a link for Priya and plain text for Dana. From the keyboard it opens the rule, and browser Back puts focus on it again.
5. Type `90.` as a limit and choose `Save rule`: the field keeps it and says why. Choose `Location changed`: the reading and the raise row stay, each with `This doesn’t fit the event. Remove it, or choose another event.` Go back to the first event and both are as they were.

## Gotchas

A reading far above the last one is flagged and waits, and no rule runs until someone confirms it. As Sam, confirm it on the meter first.

`Switch on` and `Resume` wait for the preview. If the rule would have matched more than 100 times in one hour, its preview says so in amber, and it can still be switched on. Step 4 needs 100 breakdowns first; raise them with `POST /api/sites/:siteId/work-orders` from Priya's signed-in page and say so in the verdict. After Hum pauses a rule for this, its count starts again from none. Pausing and resuming it yourself doesn’t reset the count. `Find by code or name` in the audit trail finds no rule by its name; `GET /api/sites/:siteId/audit?record=<rule id>` gives one rule’s history. The notifications badge catches up with a removal at its next refresh.

## Unreadable rule on web (#1504)

Use a fresh local automation fixture. Before opening the list, simulate a rule from a newer Hum in that fixture only. Run this against its receipt’s database with psql.

```sql
BEGIN;
SET LOCAL hum.actor = 'system:fixture';
UPDATE automation_rule SET actions = '[{"kind":"future"}]' WHERE name LIKE 'Tell the technician about every breakdown%';
COMMIT;
```

As Priya, open Automation rules. At wide and narrow widths in light and dark, check that the rule’s long name wraps above `Hum can’t read this rule`. Its only control is More with just Remove. Compare the list response with the page. Before a restore, the unavailable row carries only id, name, position and version. Check that the adjacent rules still open.

With the keyboard, choose Remove and press Escape. Focus returns to that row’s More. Repeat and confirm Remove rule. The next rule takes its place and its More gets focus. Reload to verify the removal. As Ada Admin, check the Audit trail for Priya’s removal by action and actor. The entry belongs to the site. Priya cannot read the trail (403). Dana still has no Automation rules page.

For the pause link, use the same fixture SQL with `WHERE name = 'Wash Yard changes'`. As Priya, open the pause from Notifications with Enter at 390px and enlarged text. The rule’s More comes into view with focus. Escape from its menu returns there. If someone removed it before the link opened, the list explains that it is gone. Dana cannot open the rule. On iPhone and Android the same notice opens the list with `Hum can’t read “Wash Yard changes”.` on top. For one removed since, it says `This rule isn’t here any more. This is the list now.` Back returns to `Inbox` from both. Last, change Priya to Technician and let the phone sync: the pause leaves `Inbox`, and stays away with no signal. For someone who builds rules at two sites, open a pause at one and then remove their role there: the rule closes to `Inbox` at the other site, not to its list. A push for the first site, tapped after that, opens `Inbox` too.

After the restore step above, confirm that the unavailable row includes `restored_on` with the same site date as the other restored rules, or null if the date is unavailable. Check that the notice stays above the list even when every remaining restored rule is unreadable. Remove the last one and check that the notice goes away.
