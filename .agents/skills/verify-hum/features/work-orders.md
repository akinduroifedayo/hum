# Work orders

A Planner creates an order on an asset or location. Status history and the asset's open-work list show what happened to it.

## Sub-features

Create, search and edit orders; plan, schedule, start or complete work; close, reopen or cancel when the current role and status permit it.

## How to get to it (user POV)

Web: Priya opens `Work orders` from the sidebar or narrow navigation. iPhone and Pixel: open `Work` (under `More` if it is outside the tab bar). Use the shell’s add control and choose `Work order` if the `Add` sheet opens. Existing orders on an asset also appear in its `Open work` or `Work history` section.

## Driving it with the browser and native controls

Preconditions: Priya holds Planner at D02. The base fixture seeds the motor, sub-types and existing work orders. Use a unique title and record the code issued to the order you create.

1. Select `New work order`. Choose the asset `Drive Motor M-304`, work type Breakdown, sub-type `Electrical fault`, an urgency, and enter the title `Inspect motor terminal box`. Choose `Create work order` on web or `Create` on phone. Wait for a WO code; reopen by that code and verify the status, title and asset. The status reads To plan.
2. As Priya choose `Change status` → `Planned`. Check the new status and the dated To plan and Planned steps. Open the motor's `Open work` section and select the same order by its code. Cross-check it in `GET /api/assets/:id/work-orders` and inspect its Activity for the transition.
3. **Similar past fixes** (web): open an order whose asset, or another of its type at the site, has complete or closed work. The panel after `Machine` lists up to three. With AI off nothing in it mentions AI. With a loopback provider set up ([AI settings](ai-settings.md)) and `Similar past fixes` on, `AI` and one or two lines sit above the list, then `From` with the same codes as links and `Written today, HH:MM`. The lines need two earlier orders with the same cause, remedy or part, or about the same time. The stub answers with the facts to show, such as `{"show":["same_cause","usual_minutes"]}`, and Hum writes the lines: `The same cause was recorded on 2 of 3 work orders. Work usually took about 40 min.` Check each count and the usual time against the list. An answer in the provider's own words, or naming a fact Hum didn't send, shows no lines. Read the provider's received body: `data` holds whole numbers and nothing else, whatever people typed in titles, close-outs and part names. A guest's work order shows the same, from only the work assigned to them.
4. **A guest's link to work they can't open** (web): invite a contractor from an order's `Assign and schedule…` ([Milestone 2 journey](m2-journey.md), stages 4 and 6) and sign in as them. Open `/?work-order=<id>&site=<site id>` for an order not assigned to them, one at another site and an ID that doesn't exist. Each reads `You can’t open this work order`, `It may not be assigned to you, or the link may be wrong.` and one `Back to Today`, which has focus. There is no `Try again`, the address is `/`, and `GET /api/work-orders/<id>` answers 404 `{"error":"not_found"}` for all three. Press `Back to Today`: focus is on the `Today` heading. For access lost while open, have Priya unassign them from an order with an assigned bin count, then press `Count bin`. An assigned order's link still opens it. Offline with nothing loaded has no button and loads on reconnect; a server error keeps `Try again`.

## Gotchas

A company Admin alone cannot create a Planner's order. A newly created offline order gets its WO code after sync. To test closing, first move it through Scheduled, In progress and Complete with the permitted role, then use Sam’s Supervisor session to close it.
