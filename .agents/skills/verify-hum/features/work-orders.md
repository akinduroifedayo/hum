# Work orders

A Planner creates an order on an asset or location. Status history and the asset's open-work list show what happened to it.

## Sub-features

Create, search and edit orders; plan, schedule, start or complete work; wait for an approval; close, reopen or cancel when the current role and status permit it.

## How to get to it (user POV)

Web: Priya opens `Work orders` from the sidebar or narrow navigation. iPhone and Pixel: open `Work` (under `More` if it is outside the tab bar). Use the shell’s add control and choose `Work order` if the `Add` sheet opens. Existing orders on an asset also appear in its `Open work` or `Work history` section.

## Driving it with the browser and native controls

Preconditions: Priya holds Planner at D02. The base fixture seeds the motor, sub-types and existing work orders. Use a unique title and record the code issued to the order you create.

1. Select `New work order`. Choose the asset `Drive Motor M-304`, work type Breakdown, sub-type `Electrical fault`, an urgency, and enter the title `Inspect motor terminal box`. Choose `Create work order` on web or `Create` on phone. Wait for a WO code; reopen by that code and verify the status, title and asset. The status reads To plan.
2. As Priya choose `Change status` → `Planned`. Check the new status and the dated To plan and Planned steps. Open the motor's `Open work` section and select the same order by its code. Cross-check it in `GET /api/assets/:id/work-orders` and inspect its Activity for the transition.
3. **Similar past fixes** (web): open an order whose asset, or another of its type at the site, has complete or closed work. The panel after `Machine` lists up to three. With AI off nothing in it mentions AI. With a loopback provider set up ([AI settings](ai-settings.md)) and `Similar past fixes` on, `AI` and one or two lines sit above the list, then `From` with the same codes as links and `Written today, HH:MM`. The lines need two earlier orders with the same cause, remedy or part, or about the same time. The stub answers with the facts to show, such as `{"show":["same_cause","usual_minutes"]}`, and Hum writes the lines: `The same cause was recorded on 2 of 3 work orders. Work usually took about 40 min.` Check each count and the usual time against the list. An answer in the provider's own words, or naming a fact Hum didn't send, shows no lines. Read the provider's received body: `data` holds whole numbers and nothing else, whatever people typed in titles, close-outs and part names. A guest's work order shows the same, from only the work assigned to them.
4. To see an approval, sign in as Ada, open `Manage` → `Approval rules` (at 390, `More` → `Manage` → `Open settings`), switch on `Ask for approval at Dallas Plant 02` and add `Big jobs` for an estimated cost over $2,500, decided by Mei with Sam as backup. As Priya, set an `Estimated cost` over it on a scheduled order: the sheet says whom saving asks. It says so too for an order that was over the limit before the rule, once the cost changes, and says nothing for the same cost typed again or a new title. As Dana, open it: `Waiting for approval` follows the status, `Approval` is the first check and `Start work` is locked with the reason. Set the cost while Dana's page is open and press `Start work` to see the refusal. Switch the rule off as Ada: the dialog lists what waits, and the order can start.
5. To decide an approval on the web, see [Conflict Inbox](conflict-inbox.md); this step checks the API. As Ada switch the rule from step 4 back on. As Priya set an order's estimated cost to 4850. Mei finds it in `GET /api/sites/:id/work-order-approvals`, reads `facts_version` from `GET /api/work-order-approvals/:id`, and rejects it with a reason at `/decision`. Schedule the order: Dana's start answers 409 `work_order_approval_rejected`. Priya's `POST /api/work-orders/:id/submit-approval` answers `approval_nothing_changed` until she changes the cost, then `asked`. After Mei approves, Dana's start answers 200. Then `GET /api/sites/:id/audit?table=work_order&record=:id` has one entry each for asked, rejected, submitted again and approved.
6. To see why an approval was asked again, have Priya set a scheduled order's estimated cost to 3000, Mei approve it, and Priya set it to 2400 and then 4850. The `Approval` check reads `Asked again because the estimated cost went from $2,400 to $4,850.` after its line, for Priya and for Mei. Set 5000: the words stay. Approve it, set 2400, start it as Dana and set 4850: it carries on as `Started before approval` with no check, and Activity has `Asked again` with the same words. An order asked about for the first time shows no such sentence.

On a phone, for step 3, tap the `Similar past fixes` row to open the list. With the same provider set up, `AI`, the same lines, `From` with the codes as links and `Written today, HH:MM` sit above it. Turn on airplane mode: they stay, with when they were fetched, only if every work order they came from is on the offline list. With AI off, or after signing out and in with no new fetch, only the list shows.

## Gotchas

A company Admin alone cannot create a Planner's order. A newly created offline order gets its WO code after sync. To test closing, first move it through Scheduled, In progress and Complete with the permitted role, then use Sam’s Supervisor session to close it.
