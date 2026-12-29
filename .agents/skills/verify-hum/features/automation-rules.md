# Automation rules

A site's own rules, which the server follows by itself. It pauses one that runs more than 100 times in an hour, or whose author can no longer build rules there.

## Sub-features

Add a rule and switch it on, pause and resume it, read why Hum paused one, open the rules from Hum's notice, show what a rule did, and remove one.

## How to get to it (user POV)

Web: `Manage`, then `Manage` at the top of the page → `Automation rules`. Priya, who has no other settings, lands on it directly. On a narrow window, `Manage` is in the `More` menu and then beside `Asset types`, or beside `Labour and cost` for a Manager. Phones (Planner, Manager and Admin): open the site sheet → `Automation rules`. It lists every rule with its state, and a rule’s page has `Pause` or `Resume`. Rules are built, edited, first switched on and removed on the web only.

## Driving it with the browser and native controls

Preconditions: Ada, Priya and Mei online. Mei holds only Manager at D02.

1. As Priya, choose `Add rule`. Name it `Every breakdown`, with `Work order created`, the condition `Work type` `Breakdown`, and `Tell people` for `Technician`. Choose `Save rule`, wait for the preview, then `Switch on`. As Mei, add `Seal watch` the same way for `Storekeeper`.
2. Raise a breakdown on a seeded asset. Within a few seconds Dana has one notification for it, and `GET /api/notifications` as Dana lists it once.
3. As Ada, change Mei's role at D02 from Manager to Technician ([People and roles](people-and-roles.md)). `Seal watch` reads `Paused by Hum` with `Mei Tanaka can’t build rules here any more.`
4. Raise breakdowns until `Every breakdown` has 101 runs in the hour. It reads `Paused by Hum` with `It ran more than 100 times in an hour.` The 101st tells nobody.
5. As Ada, rename `Seal watch`, then open `Notifications`. The pause still says `Hum paused “Seal watch”.` under the rule's new name. Select one of the two pauses. That rule opens, with `Resume` at its foot.
6. Choose `Review and resume` on each rule, then `Resume`. `Seal watch` is now by Ada; `Every breakdown` is still by Priya. Raise one more breakdown: each rule runs for that one only.
7. Compare with `GET /api/sites/:siteId/automation-rules`. For who made each change, open `Audit trail` and set `Source` to `Hum`: it lists both pauses with their reasons.
8. Under `More` for `Every breakdown`, `Show what it did` lists its newest records. `Remove` `Seal watch`: its pause leaves Ada's notifications, and the audit trail keeps every entry.
9. As Priya, add a rule that starts from `Waiting for approval` and one from `Meter reading confirmed`, each telling `Technician`. Save work that an approval rule holds, then record an ordinary reading as Mei. Dana has one notification for each: the first opens the work order, the second the reading's asset.
10. As Priya, add rules that start from `Assigned to someone or to a crew`, `Day or shift changed` and `Work order short of parts`, each telling `Storekeeper`. Give a work order a lead, plan it on a day and shift, then reserve more of a part than there is. Luis reads each in those words, never `Assigned to you`, and each rule's `Show what it did` lists the work order once. Move that reservation to a second work order with a rule on `Part reservation moved`: it runs once for each of the two. `Due today or overdue` runs once for each of the lead's shifts, when Hum finds the work due: at the start, partway through, or after the shift ended. It runs once more when the work turns overdue during one. Two events start no rule: what is bought for a work order, which Hum raises only to tell a lead, and parts reserved, which it raises even when none could be held.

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
| Rules on a phone | Priya, on iPhone and Android | The same rules, order and states as the web. One Hum can’t read keeps its place and opens nothing. A rule off or restored has no button. With no signal the list says `As it was at` and the button can’t be pressed |
| Pause notices | Ada (two), Priya (one), on web, iPhone and Android | Web opens the rule. A phone marks the notice read and opens nothing |
| No permission | Dana | `Manage` has no `Automation rules` |
| After a restore | Ada, then Priya | Last, because it can’t be undone: run the step below, then reload. It gives Hum a new identity and brings back no package, so `Full export` has no list of what is left. Ada has `Review and switch on`; Priya reads `An Admin can switch it on.` Phones download the site again |

```sh
HUM_URL=<endpoints.api> DATABASE_URL=<endpoints.database> node scripts/dev-fixture-automation.mjs restored   # both from run.json
```

Loading, failed and offline come from the browser. In Playwright, sign in as Priya, then before opening `Automation rules`:

- **Loading:** `await page.route("**/api/sites/*/automation-rules", () => {})`
- **Failed:** `await page.route("**/api/sites/*/automation-rules", (route) => route.fulfill({ status: 503, body: "{}" }))`. For `Try again`, `await page.unroute("**/api/sites/*/automation-rules")` first.
- **Offline:** open the page first, then `await page.context().setOffline(true)`

By hand, use the network panel of the browser’s developer tools: block the request, or choose Offline.

## Gotchas

`Switch on` and `Resume` wait for the preview. Step 4 needs 100 breakdowns first; raise them with `POST /api/sites/:siteId/work-orders` from Priya's signed-in page and say so in the verdict. After Hum pauses a rule for this, its count starts again from none. Pausing and resuming it yourself doesn’t reset the count. `Find by code or name` in the audit trail finds no rule by its name; `GET /api/sites/:siteId/audit?record=<rule id>` gives one rule’s history. The notifications badge catches up with a removal at its next refresh.

## Unreadable rule on web (#1504)

Use a fresh local automation fixture. Before opening the list, simulate a rule from a newer Hum in that fixture only. Run this against its receipt’s database with psql.

```sql
BEGIN;
SET LOCAL hum.actor = 'system:fixture';
UPDATE automation_rule SET actions = '[{"kind":"future"}]' WHERE position = 2;
COMMIT;
```

As Priya, open Automation rules. At wide and narrow widths in light and dark, check that the long second name wraps above `Hum can’t read this rule`. Its only control is More with just Remove. Compare the list response with the page. Before a restore, the unavailable row carries only id, name, position and version. Check that the adjacent rules still open.

With the keyboard, choose Remove and press Escape. Focus returns to that row’s More. Repeat and confirm Remove rule. The next rule takes its place and its More gets focus. Reload to verify the removal. As Ada Admin, check the Audit trail for Priya’s removal by action and actor. The entry belongs to the site. Priya cannot read the trail (403). Dana still has no Automation rules page.

For the pause link, use the same fixture SQL with `WHERE name = 'Wash Yard changes'`. As Priya, open the pause from Notifications with Enter at 390px and enlarged text. The rule’s More comes into view with focus. Escape from its menu returns there. If someone removed it before the link opened, the list explains that it is gone. Dana cannot open the rule.

After the restore step above, confirm that the unavailable row includes `restored_on` with the same site date as the other restored rules, or null if the date is unavailable. Check that the notice stays above the list even when every remaining restored rule is unreadable. Remove the last one and check that the notice goes away.
