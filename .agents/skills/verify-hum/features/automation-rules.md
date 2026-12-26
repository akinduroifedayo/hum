# Automation rules

A site's own rules, which the server follows by itself. It pauses one that runs more than 100 times in an hour, or whose author can no longer build rules there.

## Sub-features

Add a rule and switch it on, fill gaps on a work order, see which of two rules wins, pause and resume it, read why Hum paused one, open the rules from Hum's notice, show what a rule did, and remove one.

## How to get to it (user POV)

Web: `Manage`, then `Manage` at the top of the page → `Automation rules`. Priya, who has no other settings, lands on it directly. On a narrow window, `Manage` is in the `More` menu and then beside `Asset types`. The phone has no page for it yet (#1518): it shows the notices.

## Driving it with the browser and native controls

Preconditions: Ada, Priya and Mei online. Mei holds only Manager at D02.

1. As Priya, choose `Add rule`. Name it `Every breakdown`, with `Work order created`, the condition `Work type` `Breakdown`, and `Add action` → `Tell people` for `Technician`. Choose `Save rule`, wait for the preview, then `Switch on`. As Mei, add `Seal watch` the same way for `Storekeeper`.
2. Raise a breakdown on a seeded asset. Within a few seconds Dana has one notification for it, and `GET /api/notifications` as Dana lists it once.
3. As Ada, change Mei's role at D02 from Manager to Technician ([People and roles](people-and-roles.md)). `Seal watch` reads `Paused by Hum` with `Mei Tanaka can’t build rules here any more.`
4. Raise breakdowns until `Every breakdown` has 101 runs in the hour. It reads `Paused by Hum` with `It ran more than 100 times in an hour.` The 101st tells nobody.
5. As Ada, rename `Seal watch`, then open `Notifications`. The pause still says `Hum paused “Seal watch”.` under the rule's new name. Select one of the two pauses. That rule opens, with `Resume` at its foot.
6. Choose `Review and resume` on each rule, then `Resume`. `Seal watch` is now by Ada; `Every breakdown` is still by Priya. Raise one more breakdown: each rule runs for that one only.
7. Compare with `GET /api/sites/:siteId/automation-rules`. For who made each change, open `Audit trail` and set `Source` to `Hum`: it lists both pauses with their reasons.
8. Under `More` for `Every breakdown`, `Show what it did` lists its newest records. `Remove` `Seal watch`: its pause leaves Ada's notifications, and the audit trail keeps every entry.

## Every state, ready to look at

For [visual review](../references/visual-review.md). Start the launcher from a clean checkout with `HUM_FIXTURE=automation` in its environment ([SKILL.md](../SKILL.md), or [cloud.md](../references/cloud.md) in a container). [dev-fixture-automation.mjs](../../../../scripts/dev-fixture-automation.mjs) then adds ten rules through Hum's own API, starts them with ordinary work, and waits until the server has run them. Nothing is sent outside Hum.

| State | Sign in as | Where |
| --- | --- | --- |
| No rules yet | Priya | A second run, without `HUM_FIXTURE` |
| On, with runs | Priya | `Line 3 breakdowns`. `More` → `Show what it did` lists two runs |
| Never switched on | Priya | `Emergencies` |
| Paused by a person | Priya | `Finished work` |
| Paused by Hum, too many runs | Priya | `Wash Yard changes`. `Review and resume` opens it; its preview warns about the busy hour |
| Paused by Hum, author can’t build rules | Priya or Ada | `Seal watch`, by Lena Okafor, now a Viewer |
| Something it names is gone | Priya | `Night cover`: Crew C was archived |
| Long names | Priya, Dana | The second rule has a name of 100 characters, and Dana a notice from it |
| Rule notices | Dana, on web, iPhone and Android | `Notifications` has six: three work orders, an asset, a location and a PM. Each opens its record |
| Pause notices | Ada (two), Priya (one), on web, iPhone and Android | Web opens the rule. A phone marks the notice read and opens nothing |
| No permission | Dana | `Manage` has no `Automation rules` |
| After a restore | Ada, then Priya | Last, because it can’t be undone: run the step below, then reload. Ada has `Review and switch on`; Priya reads `An Admin can switch it on.` Phones download the site again |

```sh
HUM_URL=<endpoints.api> DATABASE_URL=<endpoints.database> node scripts/dev-fixture-automation.mjs restored   # both from run.json
```

Loading, failed and offline come from the browser. In Playwright, sign in as Priya, then before opening `Automation rules`:

- **Loading:** `await page.route("**/api/sites/*/automation-rules", () => {})`
- **Failed:** `await page.route("**/api/sites/*/automation-rules", (route) => route.fulfill({ status: 503, body: "{}" }))`. For `Try again`, `await page.unroute("**/api/sites/*/automation-rules")` first.
- **Offline:** open the page first, then `await page.context().setOffline(true)`

By hand, use the network panel of the browser’s developer tools: block the request, or choose Offline.

Filling gaps on a work order (web):

1. As Priya, save a checklist template from any order's checklist, such as `Belt restart check`. Add the rule `Line 3 breakdowns` with `Work order created` and `Work type` `Breakdown`. Under `Then`, `Add action` offers each action once: `Fill in the lead, crew or sub-type` (Marco, Crew B, `Mechanical failure`), `Choose readiness checks` and `Use a checklist`. The preview names what each past order would have been given, or `Nothing to fill in`. Save it and switch it on.
2. Raise a breakdown. The open order fills in by itself within a few seconds, and no check is met. `All activity` has `Crew B assigned by rule “Line 3 breakdowns”` and a line for each other gap. The rule's name is a button for Priya and plain text for Dana. From the keyboard it opens the rules, and browser Back puts focus on it again, here and in the Activity of the asset and its place.
3. Add `Planned work to Crew A` with `Work order status moved` and Crew A. On the order from step 2, set `No crew` in `Assign and schedule…`, then move it to Planned: the crew stays blank. An order whose crew nobody has touched gets Crew A.
4. For a locked week, give an untouched To plan order a day and shift, lock that week, then move the order to Planned. `Schedule changes` reads `Automation rule · Planned work to Crew A` with the time.
5. As Mei, start a rule on `Work order created` that fills in Crew A. Before it is saved it reads `Fills Crew on the same work as rule 1. Rule 1 is higher, so its crew is used.` `Move up` clears that and updates the preview; the order changes when the rule is saved. In the list, the warning is on the lower rule, and only while both are on.

## Gotchas

`Switch on` and `Resume` wait for the preview. Step 4 needs 100 breakdowns first; raise them with `POST /api/sites/:siteId/work-orders` from Priya's signed-in page and say so in the verdict. After Hum pauses a rule for this, its count starts again from none. Pausing and resuming it yourself doesn’t reset the count. `Find by code or name` in the audit trail finds no rule by its name; `GET /api/sites/:siteId/audit?record=<rule id>` gives one rule’s history. The notifications badge catches up with a removal at its next refresh.
