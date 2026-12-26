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
3. **Similar past fixes** (web): open an order whose asset, or another of its type at the site, has complete or closed work. The panel after `Machine` lists up to three. With AI off nothing in it mentions AI. With a loopback provider set up ([AI settings](ai-settings.md)) and `Similar past fixes` on, `AI` and one or two lines sit above the list, then `From` with the same codes as links and `Written today, HH:MM`. The stub answers with a choice such as `{"fix":0,"cause":true,"remedy":true,"part":null}`, and Hum writes the lines: `Cause (3 of 3): Worn belt.` Check each count and the usual time against the list. An answer in the provider's own words shows no lines. Read the provider's received body: it holds nothing from Hum's cost and rate fields, no typed clause that names money or a labour rate, and no digit but in a measurement such as `45 Nm` or an identifier such as `B-52`. A part typed as `Bearing 6208` isn't sent, and the list still shows it. A guest's work order shows the same, from only the work assigned to them.

On a phone, for step 3, tap the `Similar past fixes` row to open the list. With the same provider set up, `AI`, the same lines, `From` with the codes as links and `Written today, HH:MM` sit above it. Turn on airplane mode: they stay, with when they were fetched, only if every work order they came from is on the offline list. With AI off, or after signing out and in with no new fetch, only the list shows.

## Gotchas

A company Admin alone cannot create a Planner's order. A newly created offline order gets its WO code after sync. To test closing, first move it through Scheduled, In progress and Complete with the permitted role, then use Sam’s Supervisor session to close it.
