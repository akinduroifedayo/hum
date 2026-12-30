// What every settings screen and sheet of #1361 said, in order, before it was
// redrawn: `[button]`, `# heading`, `field = value`, plain words, `? ask` for
// what the phone itself asks and `> PATCH …` for what was sent. Recorded from the
// screens as they were; `phone-settings-1361.test.ts` names what moved on purpose.
// A line in round brackets that names a part of `parts` stands for its lines.
// Android has its own block only where it says something else than the iPhone.

export const parts: Record<string, string> = {
  "the agent's last activity": `
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change
Proposed a change to WO-1042 · 08:12
Key last used
…7Q2m · 08:12
Recent
Wrote · Scheduled · WO-1051 · 08:12
Proposed · 2 fields · WO-1042 · 8 Dec
Confirmed by Priya Natarajan
`,
  "AI settings, an Admin": `
[Back to Manage]
# AI settings
AI is on
Every feature works with AI off. People can enter close-out fields by hand.
# Provider
AI at this site
[AI at this site] chosen
Provider in use, Sample AI, Own key, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
Sends the recording, selected close-out photo, work type, asset name and type, problem, cause and remedy lists, the site’s language, current comments linked to the work order, and close-out fields already typed.
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] chosen
Ask Hum
Sends the question asked and records, manual pages and readings it may cite.
[Ask Hum] chosen
Triage suggestions
Sends request text, request photos, and asset and location.
[Triage suggestions] chosen
PM drafts
Sends asset type and nameplate, manual pages, the words typed for the PM, the site’s language, and this site’s earlier PMs and corrections.
[PM drafts] chosen
PM interval proposals
Sends asset type, make and model, the PM’s title and interval, its completed cycles, its checks and their results, its readings and their limits, Breakdown work orders on its asset and their close-outs, and earlier proposals and their reasons.
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] chosen
Week drafts
Off. Sends nothing.
[Week drafts]
Purchase suggestions
Sends parts used, stock levels, and open orders.
[Purchase suggestions] chosen
Nameplate reading
Sends nameplate photo and asset type names and their fields.
[Nameplate reading] chosen
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
`,
  "Labour, down to other categories": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD]
[Default guest rate, Not set]
Find a person = (Find a person)
# Labour rates
[Luis Ortega, 52.00 USD from Mon 4 Jan 2027]
[Priya Natarajan, 42.00 USD]
[Riverside Electrical, Guest · contractor · No rate]
# Time categories
[Normal, × 1 · Default]
[Overtime, × 1.5]
[Call-out, × 2 · Retired]
[Add category]
# Other cost categories
`,
  "AI settings, no connection": `
[Back to Manage]
# AI settings
No connection
Connect to change AI settings. You can still read them here.
AI is on
Every feature works with AI off. People can enter close-out fields by hand.
# Provider
AI at this site
[AI at this site] chosen dimmed
Provider in use, Sample AI, Own key, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
Sends the recording, selected close-out photo, work type, asset name and type, problem, cause and remedy lists, the site’s language, current comments linked to the work order, and close-out fields already typed.
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] chosen dimmed
Ask Hum
Sends the question asked and records, manual pages and readings it may cite.
[Ask Hum] chosen dimmed
Triage suggestions
Sends request text, request photos, and asset and location.
[Triage suggestions] chosen dimmed
PM drafts
Sends asset type and nameplate, manual pages, the words typed for the PM, the site’s language, and this site’s earlier PMs and corrections.
[PM drafts] chosen dimmed
PM interval proposals
Sends asset type, make and model, the PM’s title and interval, its completed cycles, its checks and their results, its readings and their limits, Breakdown work orders on its asset and their close-outs, and earlier proposals and their reasons.
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] chosen dimmed
Week drafts
Off. Sends nothing.
[Week drafts] dimmed
Purchase suggestions
Sends parts used, stock levels, and open orders.
[Purchase suggestions] chosen dimmed
Nameplate reading
Sends nameplate photo and asset type names and their fields.
[Nameplate reading] chosen dimmed
`,
  "Plant Copilot, the page": `
Agent
# Plant Copilot
Service account · acts for nobody
# Roles
Viewer, Applies at every site
Dallas Plant 02, Planner, Storekeeper
Read-only
Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.
`,
  "four answers, B": `
B
Default Criticality B
Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.
Default answers apply only to new Conveyor assets that have no parent asset. Child assets start from their parent’s answers. Existing 180 Conveyor assets keep the answers they already have.
4 of 4 answered
# Safety
If it fails, could someone get hurt?
[Safety, 1]
[Safety, 2]
[Safety, 3] chosen
[Safety, 4]
[Safety, 5]
1 · No risk
5 · Serious injury possible
# Production
Sets the level
If it stops, how much output is lost?
[Production, 1]
[Production, 2]
[Production, 3]
[Production, 4] chosen
[Production, 5]
1 · None
5 · The line or plant stops
# Quality
If it runs badly, does product quality suffer?
[Quality, 1]
[Quality, 2] chosen
[Quality, 3]
[Quality, 4]
[Quality, 5]
1 · No effect
5 · Product scrapped or recalled
# Repair cost
How costly is a repair or replacement?
[Repair cost, 1]
[Repair cost, 2]
[Repair cost, 3] chosen
[Repair cost, 4]
[Repair cost, 5]
`,
  "the agent's key": `
# Key
1
Key ending in 7Q2m
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 08:12
`,
  "Labour, from the categories down": `
[Equipment hire]
[Permits, Retired]
[Add category]
# Who sees labour money
[Managers and Admins only]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
# Time sheets
[Export time sheets]
`,
  "what removing the field does": `
118 of 180 Conveyor assets have a saved value
AST-0300
1.8 m/s
AST-0114
1.4 m/s
and 116 more Conveyor assets
What happens to existing assets
• Belt speed stops showing on Conveyor forms and blank assets.
• On those 118 assets, saved values stay read-only under Removed fields on the asset page, in exports and in the audit trail.
• Nothing is deleted. Retired assets stay untouched.
• Adding a field with the same name later starts it as a new field.
`,
  "recordings, 90 days": `
# Recording retention
[For a set time] chosen
[Keep recordings]
[Delete once the draft is confirmed]
Voice notes on work orders. The transcript stays on the record.
Days kept = 90
1 to 3650 days
[Site language, English]
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
`,
  "Conveyor, no connection": `
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity]
No connection.
Asset types are read-only.
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
Changing this list changes no existing asset’s PMs
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
`,
  "AI settings, a Manager": `
[Back to Manage]
# AI settings
# Features
Structured close-out, On, 31 of 40 drafted fields confirmed unchanged, 78%, Last 28 days, 6 edited, 3 cleared
Ask Hum, On
Triage suggestions, On
PM drafts, On, Draft with Hum on New PM
PM interval proposals, On, Proposal card on the PM page, 4 of 6 proposals approved unchanged, 67%, Last 28 days, 2 dismissed
Week drafts, On
Purchase suggestions, On
Nameplate reading, On
Import matching, On
Report drafts, On
Similar past fixes, On
Rule drafts, On
First week suggestions, On
Approver’s brief, On, Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
Dallas Plant 02 · seen by Managers and Admins
`,
  "recordings, dimmed": `
# Recording retention
[For a set time] chosen dimmed
[Keep recordings] dimmed
[Delete once the draft is confirmed] dimmed
Voice notes on work orders. The transcript stays on the record.
Days kept = 90 dimmed
1 to 3650 days
[Site language, English] dimmed
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
[Save] dimmed
`,
  "the time sheet's people": `
[Back to Manage]
# Labour and cost
# People
[Everyone at Dallas Plant 02 (3)] chosen
[Luis Ortega]
[Priya Natarajan]
[Riverside Electrical, Guest · contractor]
`,
  "the tabs over four types": `
[All · 4] chosen
[Starter · 2]
[Custom · 2]
Find type or field = (Find type or field)
[Most used]
`,
  "the four types": `
[Conveyor, 3 fields · 142 assets, Crit B]
[Mixer, 0 fields · 6 assets · Custom, Not scored]
[Motor, 0 fields · 300 assets, Crit B]
[Washdown station, 0 fields · 0 assets · Custom, Not scored]
[Archived types · 1]
`,
  "Lubricator, archived": `
Archived
Custom type · 0 assets · Hidden from pickers
[Details] chosen
[Activity · 2]
Archived on 2 Dec 2026
Hidden from asset type lists and pickers. Nothing was deleted; bring it back any time.
`,
  "what an edited PM changes": `
Repeats every, days = 30
Work order opens, days before = 3
[Steps, 2]
What this changes
Conveyor assets added from now on get this PM as saved here, switched off.
Copies already on the 180 Conveyor assets across Northfield Foods keep their own title, timing and steps.
`,
  "the agent's name, iPhone": `
[Back to People & roles]
# Agent
Agent
# Plant Copilot
Service account · acts for nobody
`,
  "a new PM, filled in": `
PM title = Weekly wipe down
Repeats every, days = 7
Work order opens, days before = 1
[Steps, 0]
What this changes
Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.
The 180 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.
`,
  "Conveyor, read only": `
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
Read-only · Company-level Manager or Admin can edit
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
`,
  "the agent's last activity, no key": `
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change
Proposed a change to WO-1042 · 08:12
Recent
Wrote · Scheduled · WO-1051 · 08:12
Proposed · 2 fields · WO-1042 · 8 Dec
Confirmed by Priya Natarajan
[Open in audit trail]
`,
  "CIP skid's two PMs": `
# Default PMs · 2
New CIP skid assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
`,
  "the agent's name, Android": `
[Back to People & roles]
Agent
# Plant Copilot
Service account · acts for nobody
`,
  "the category Sunday": `
[Back to Manage]
# Labour and cost
Edit Sunday
Category name = Sunday
Multiplier = 1.5
# Status
[Available] chosen
[Retired, Not offered for new entries. Entries that already use it keep it.]
`,
  "the type's rows": `
Changing this list changes no existing asset’s PMs · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
`,
  "the agent's roles": `
# Roles
Viewer, Applies at every site
Dallas Plant 02, Planner, Storekeeper
Read-only
Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.
`,
  "remove the PM, the sheet": `
# Remove “Monthly belt and guard check” from the Conveyor defaults?
Every 30 days · 2 steps · Shared across Northfield Foods
What this changes
Conveyor assets added from now on no longer get this PM.
Copies already on the 180 Conveyor assets across Northfield Foods stay as they are, switched on or off. No work order is closed or removed.
[Remove default PM]
[Keep default PM]
`,
  "the rate's foot": `
[Applies from, Wed 9 Dec 2026]
Costs already recorded never change. Pick today or a later date in the site’s time zone.
[Save rate]
[Cancel]
`,
  "a new type's foot": `
[Extra fields, Start blank]
[Icon, Generic icon]
Generic icon
Default criticality starts as Not scored. Set it on the type page.
Goes in the audit trail.
`,
  "the top of Asset types, iPhone": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
[All · 4] chosen
[Starter · 2]
[Custom · 2]
`,
  "the new field's foot": `
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing Conveyor assets (180)
Existing 180 Conveyor assets start with this field blank. Nothing else changes.
Goes in the audit trail.
`,
  "the agent's roles, for a Manager": `
# Roles
Viewer, Applies at every site
Dallas Plant 02, Planner, Storekeeper
Only an Admin at DP02 and 1 site you can’t see can change Plant Copilot’s key and read-only. You’re Admin at FW1.
Read-only
Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.
`,
  "the time categories": `
# Time categories
[Normal, × 1 · Default]
[Overtime, × 1.5]
[Call-out, × 2 · Retired]
[Add category]
# Other cost categories
`,
  "Labour, no connection": `
[Back to Manage]
# Labour and cost
No connection
Connect to Hum to load settings, save changes or export.
`,
};

export const today: Record<string, string> = {
  "Asset types": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
(the tabs over four types)
(the four types)
[New asset type]
`,
  "Asset types, Android": `
[Back to Manage]
# Asset types
(the tabs over four types)
Northfield Foods · 2 starter, 2 custom
(the four types)
[New asset type]
`,
  "Asset types, reader": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
(the tabs over four types)
Read-only · Company-level Manager or Admin can edit
(the four types)
`,
  "Asset types, reader, Android": `
[Back to Manage]
# Asset types
(the tabs over four types)
Northfield Foods · 2 starter, 2 custom
Read-only · Company-level Manager or Admin can edit
(the four types)
`,
  "Asset types, loading": `
[Back to Manage]
# Asset types
Loading…
`,
  "Asset types, not loaded": `
[Back to Manage]
# Asset types
No connection.
Asset types are read-only.
# Asset types haven’t loaded yet
Connect to the internet once to see your organisation’s asset types on this phone.
[Try again]
`,
  "Asset types, not refreshed": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
No connection.
Asset types are read-only.
(the tabs over four types)
(the four types)
`,
  "Asset types, not refreshed, Android": `
[Back to Manage]
# Asset types
No connection.
Asset types are read-only.
(the tabs over four types)
Northfield Foods · 2 starter, 2 custom
(the four types)
`,
  "Asset types, no signal": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
No connection.
Asset types are read-only.
(the tabs over four types)
(the four types)
`,
  "Asset types, no signal, Android": `
[Back to Manage]
# Asset types
No connection.
Asset types are read-only.
(the tabs over four types)
Northfield Foods · 2 starter, 2 custom
(the four types)
`,
  "Asset types, no signal, reader": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
No connection.
Asset types are read-only.
(the tabs over four types)
Read-only · Company-level Manager or Admin can edit
(the four types)
`,
  "Asset types, no signal, reader, Android": `
[Back to Manage]
# Asset types
No connection.
Asset types are read-only.
(the tabs over four types)
Northfield Foods · 2 starter, 2 custom
Read-only · Company-level Manager or Admin can edit
(the four types)
`,
  "Asset types, no signal, nothing saved": `
[Back to Manage]
# Asset types
No connection.
Asset types are read-only.
# Asset types haven’t loaded yet
Connect to the internet once to see your organisation’s asset types on this phone.
[Try again]
`,
  "Asset types, none yet": `
[Back to Manage]
# Asset types
Northfield Foods · 0 starter, 0 custom
[All · 0] chosen
[Starter · 0]
[Custom · 0]
Find type or field = (Find type or field)
[New asset type]
`,
  "Asset types, none yet, Android": `
[Back to Manage]
# Asset types
[All · 0] chosen
[Starter · 0]
[Custom · 0]
Find type or field = (Find type or field)
Northfield Foods · 0 starter, 0 custom
[New asset type]
`,
  "Asset types, none yet, reader": `
[Back to Manage]
# Asset types
Northfield Foods · 0 starter, 0 custom
[All · 0] chosen
[Starter · 0]
[Custom · 0]
Find type or field = (Find type or field)
Read-only · Company-level Manager or Admin can edit
`,
  "Asset types, none yet, reader, Android": `
[Back to Manage]
# Asset types
[All · 0] chosen
[Starter · 0]
[Custom · 0]
Find type or field = (Find type or field)
Northfield Foods · 0 starter, 0 custom
Read-only · Company-level Manager or Admin can edit
`,
  "Asset types, starter only": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
[All · 4]
[Starter · 2] chosen
[Custom · 2]
Find type or field = (Find type or field)
[Most used]
[Conveyor, 3 fields · 142 assets, Crit B]
[Motor, 0 fields · 300 assets, Crit B]
[Archived types · 1]
[New asset type]
`,
  "Asset types, starter only, Android": `
[Back to Manage]
# Asset types
[All · 4]
[Starter · 2] chosen
[Custom · 2]
Find type or field = (Find type or field)
[Most used]
Northfield Foods · 2 starter, 2 custom
[Conveyor, 3 fields · 142 assets, Crit B]
[Motor, 0 fields · 300 assets, Crit B]
[Archived types · 1]
[New asset type]
`,
  "Asset types, custom only": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 2 custom
[All · 4]
[Starter · 2]
[Custom · 2] chosen
Find type or field = (Find type or field)
[Most used]
[Mixer, 0 fields · 6 assets · Custom, Not scored]
[Washdown station, 0 fields · 0 assets · Custom, Not scored]
[Archived types · 1]
[New asset type]
`,
  "Asset types, custom only, Android": `
[Back to Manage]
# Asset types
[All · 4]
[Starter · 2]
[Custom · 2] chosen
Find type or field = (Find type or field)
[Most used]
Northfield Foods · 2 starter, 2 custom
[Mixer, 0 fields · 6 assets · Custom, Not scored]
[Washdown station, 0 fields · 0 assets · Custom, Not scored]
[Archived types · 1]
[New asset type]
`,
  "Asset types, no custom yet": `
[Back to Manage]
# Asset types
Northfield Foods · 2 starter, 0 custom
[All · 2]
[Starter · 2]
[Custom · 0] chosen
Find type or field = (Find type or field)
[Most used]
# No custom asset types yet
Custom types are shared across your organisation, alongside the 34 starter types.
[New asset type]
[New asset type]
`,
  "Asset types, no custom yet, Android": `
[Back to Manage]
# Asset types
[All · 2]
[Starter · 2]
[Custom · 0] chosen
Find type or field = (Find type or field)
[Most used]
Northfield Foods · 2 starter, 0 custom
# No custom asset types yet
Custom types are shared across your organisation, alongside the 34 starter types.
[New asset type]
[New asset type]
`,
  "Asset types, most used": `
(the top of Asset types, iPhone)
Find type or field = (Find type or field)
[Most used] chosen
[Motor, 0 fields · 300 assets, Crit B]
[Conveyor, 3 fields · 142 assets, Crit B]
[Mixer, 0 fields · 6 assets · Custom, Not scored]
[Washdown station, 0 fields · 0 assets · Custom, Not scored]
[Archived types · 1]
[New asset type]
`,
  "Asset types, most used, Android": `
[Back to Manage]
# Asset types
[All · 4] chosen
[Starter · 2]
[Custom · 2]
Find type or field = (Find type or field)
[Most used] chosen
Northfield Foods · 2 starter, 2 custom
[Motor, 0 fields · 300 assets, Crit B]
[Conveyor, 3 fields · 142 assets, Crit B]
[Mixer, 0 fields · 6 assets · Custom, Not scored]
[Washdown station, 0 fields · 0 assets · Custom, Not scored]
[Archived types · 1]
[New asset type]
`,
  "Asset types, found by a field": `
(the top of Asset types, iPhone)
Find type or field = speed
[Clear search]
[Most used]
[Conveyor, Belt speed, 3 fields · 142 assets, Crit B]
[Archived types · 1]
[New asset type]
`,
  "Asset types, found by a field, Android": `
[Back to Manage]
# Asset types
[All · 4] chosen
[Starter · 2]
[Custom · 2]
Find type or field = speed
[Clear search]
[Most used]
Northfield Foods · 2 starter, 2 custom
[Conveyor, Belt speed, 3 fields · 142 assets, Crit B]
[Archived types · 1]
[New asset type]
`,
  "Asset types, nothing found": `
(the top of Asset types, iPhone)
Find type or field = press
[Clear search]
[Most used]
No asset types match “press”
Check the spelling, or reset the search.
[Reset search]
[New type “press”]
[Archived types · 1]
[New asset type]
`,
  "Asset types, nothing found, Android": `
[Back to Manage]
# Asset types
[All · 4] chosen
[Starter · 2]
[Custom · 2]
Find type or field = press
[Clear search]
[Most used]
Northfield Foods · 2 starter, 2 custom
No asset types match “press”
Check the spelling, or reset the search.
[Reset search]
[New type “press”]
[Archived types · 1]
[New asset type]
`,
  "Asset types, nothing found, reader": `
(the top of Asset types, iPhone)
Find type or field = press
[Clear search]
[Most used]
Read-only · Company-level Manager or Admin can edit
No asset types match “press”
Check the spelling, or reset the search.
[Reset search]
[Archived types · 1]
`,
  "Asset types, nothing found, reader, Android": `
[Back to Manage]
# Asset types
[All · 4] chosen
[Starter · 2]
[Custom · 2]
Find type or field = press
[Clear search]
[Most used]
Northfield Foods · 2 starter, 2 custom
Read-only · Company-level Manager or Admin can edit
No asset types match “press”
Check the spelling, or reset the search.
[Reset search]
[Archived types · 1]
`,
  "Asset types, archived": `
[Back to Asset types]
# Archived
Archived types are hidden from lists and pickers. Nothing was deleted.
[CIP skid, 3 fields · 0 assets · Custom, Archived]
`,
  Type: `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
[+ Add default PM]
(the type's rows)
[Edit type]
[New asset type]
`,
  "Type, Android": `
[Back to Asset types]
[More actions]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Actions for Monthly belt and guard check]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
[Actions for Quarterly roller and bearing check]
[+ Add default PM]
(the type's rows)
`,
  "Type, reader": `
[Back to Asset types]
(Conveyor, read only)
(the type's rows)
`,
  "Type, reader, Android": `
[Back to Asset types]
Asset types
(Conveyor, read only)
Tap a PM to read its steps · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
`,
  "Type, custom, nothing on it yet": `
[Back to Asset types]
[More actions]
# Washdown station
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs. Add one here and every new Washdown station asset gets a copy, switched off.
[+ Add default PM]
[Extra fields, 0]
[Default criticality answers, Not scored]
[Details]
[Edit type]
[New asset type]
`,
  "Type, custom, nothing on it yet, Android": `
[Back to Asset types]
[More actions]
Asset types
# Washdown station
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs. Add one here and every new Washdown station asset gets a copy, switched off.
[+ Add default PM]
[Extra fields, 0]
[Default criticality answers, Not scored]
[Details]
`,
  "Type, custom, nothing on it yet, reader": `
[Back to Asset types]
# Washdown station
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
Read-only · Company-level Manager or Admin can edit
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs.
[Extra fields, 0]
[Default criticality answers, Not scored]
[Details]
`,
  "Type, custom, nothing on it yet, reader, Android": `
[Back to Asset types]
Asset types
# Washdown station
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
Read-only · Company-level Manager or Admin can edit
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs.
[Extra fields, 0]
[Default criticality answers, Not scored]
[Details]
`,
  "Type, no default PMs, checked often": `
[Back to Asset types]
# Motor
Starter type · 300 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 0
No default PMs yet
New Motor assets start with no PMs. Add one here and every new Motor asset gets a copy, switched off.
Daily, per-shift or weekly checks may also be required for this type. Set these up for your site.
[+ Add default PM]
[Extra fields, 0]
[Default criticality answers, Crit B]
[Details]
[Edit type]
[New asset type]
`,
  "Type, no default PMs, checked often, Android": `
[Back to Asset types]
[More actions]
Asset types
# Motor
Starter type · 300 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 0
No default PMs yet
New Motor assets start with no PMs. Add one here and every new Motor asset gets a copy, switched off.
Daily, per-shift or weekly checks may also be required for this type. Set these up for your site.
[+ Add default PM]
[Extra fields, 0]
[Default criticality answers, Crit B]
[Details]
`,
  "Type, archived": `
[Back to Asset types]
# CIP skid
(Lubricator, archived)
(CIP skid's two PMs)
Changing this list changes no existing asset’s PMs · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
[Bring back]
`,
  "Type, archived, Android": `
[Back to Asset types]
Asset types
# CIP skid
(Lubricator, archived)
(CIP skid's two PMs)
Tap a PM to read its steps · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
[Bring back]
`,
  "Type, archived, reader": `
[Back to Asset types]
# CIP skid
(Lubricator, archived)
Read-only · Company-level Manager or Admin can edit
(CIP skid's two PMs)
Changing this list changes no existing asset’s PMs · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
`,
  "Type, archived, reader, Android": `
[Back to Asset types]
Asset types
# CIP skid
(Lubricator, archived)
Read-only · Company-level Manager or Admin can edit
(CIP skid's two PMs)
Tap a PM to read its steps · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
`,
  "Type, loading": `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity]
# Default PMs
Loading…
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
[Edit type]
[New asset type]
`,
  "Type, loading, Android": `
[Back to Asset types]
[More actions]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity]
# Default PMs
Loading…
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
`,
  "Type, loading, not in the list": `
[Back to Asset types]
# Asset types
Loading…
`,
  "Type, not loaded": `
[Back to Asset types]
(Conveyor, no connection)
`,
  "Type, not loaded, Android": `
[Back to Asset types]
Asset types
(Conveyor, no connection)
`,
  "Type, no signal": `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
No connection.
Asset types are read-only.
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
(the type's rows)
`,
  "Type, no signal, Android": `
[Back to Asset types]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
No connection.
Asset types are read-only.
# Default PMs · 2
New Conveyor assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
(the type's rows)
`,
  "Type, no signal, reader": `
[Back to Asset types]
(Conveyor, read only)
(the type's rows)
`,
  "Type, no signal, reader, Android": `
[Back to Asset types]
Asset types
(Conveyor, read only)
Tap a PM to read its steps · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Default criticality answers, Crit B]
[Details]
`,
  "Type, no signal, page not saved": `
[Back to Asset types]
(Conveyor, no connection)
`,
  "Type, no signal, page not saved, Android": `
[Back to Asset types]
Asset types
(Conveyor, no connection)
`,
  "Type, no signal, nothing saved": `
[Back to Asset types]
# Asset types
No connection.
This type opens on this phone once it has been seen with a connection.
`,
  "Type, activity": `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity · 2] chosen
Changed the name or drawing, 2 Dec 2026, 09:00, Priya Natarajan, Name: “Belt conveyor” to “Conveyor”
Created the type, 20 Nov 2026, 09:00, system:migration, Started with 0 extra fields
[Edit type]
[New asset type]
`,
  "Type, activity, Android": `
[Back to Asset types]
[More actions]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity · 2] chosen
Changed the name or drawing, 2 Dec 2026, 09:00, Priya Natarajan, Name: “Belt conveyor” to “Conveyor”
Created the type, 20 Nov 2026, 09:00, system:migration, Started with 0 extra fields
`,
  "Type, no activity": `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity · 0] chosen
No changes yet.
[Edit type]
[New asset type]
`,
  "Type, no activity, Android": `
[Back to Asset types]
[More actions]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity · 0] chosen
No changes yet.
`,
  "Type, activity, page not saved": `
[Back to Asset types]
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity] chosen
No connection.
Asset types are read-only.
Activity shows once this phone has opened the type with a connection.
`,
  "Type, activity, page not saved, Android": `
[Back to Asset types]
Asset types
# Conveyor
Starter type · 142 assets at Dallas Plant 02
[Details]
[Activity] chosen
No connection.
Asset types are read-only.
Activity shows once this phone has opened the type with a connection.
`,
  "Extra fields": `
[Back to Conveyor]
# Extra fields
# Conveyor extra fields · 3
[Belt width, Number (mm) · Required, 142 of 180 assets have a value]
[Belt speed, Number (m/s), 118 of 180 assets have a value]
[Drive, Choice, 0 of 180 assets have a value]
[Add field]
Every asset also has Make, Model, Serial number and Installed. Tap a field to rename, reorder or remove it.
[Removed fields, 1]
[Belt colour, Text · Removed on 1 Dec 2026 by Priya Natarajan · 3 assets keep saved values] dimmed
Removed fields no longer show on Conveyor forms. Assets with a saved value keep it read-only, in exports and in the audit trail.
`,
  "Extra fields, Android": `
[Back to Conveyor]
# Extra fields
# Extra fields · 3
[+ Add field]
[Belt width, Number (mm) · Required, 142 of 180 assets have a value] dimmed
[Belt width, More actions]
[Belt speed, Number (m/s), 118 of 180 assets have a value] dimmed
[Belt speed, More actions]
[Drive, Choice, 0 of 180 assets have a value] dimmed
[Drive, More actions]
Every asset also has Make, Model, Serial number and Installed.
[Removed fields, 1]
[Belt colour, Text · Removed on 1 Dec 2026 by Priya Natarajan · 3 assets keep saved values] dimmed
Removed fields no longer show on Conveyor forms. Assets with a saved value keep it read-only, in exports and in the audit trail.
`,
  "Extra fields, reader": `
[Back to Conveyor]
# Extra fields
Read-only · Company-level Manager or Admin can edit
# Conveyor extra fields · 3
[Belt width, Number (mm) · Required, 142 of 180 assets have a value] dimmed
[Belt speed, Number (m/s), 118 of 180 assets have a value] dimmed
[Drive, Choice, 0 of 180 assets have a value] dimmed
Every asset also has Make, Model, Serial number and Installed.
[Removed fields, 1]
[Belt colour, Text · Removed on 1 Dec 2026 by Priya Natarajan · 3 assets keep saved values] dimmed
Removed fields no longer show on Conveyor forms. Assets with a saved value keep it read-only, in exports and in the audit trail.
`,
  "Extra fields, reader, Android": `
[Back to Conveyor]
# Extra fields
Read-only · Company-level Manager or Admin can edit
# Extra fields · 3
[Belt width, Number (mm) · Required, 142 of 180 assets have a value] dimmed
[Belt speed, Number (m/s), 118 of 180 assets have a value] dimmed
[Drive, Choice, 0 of 180 assets have a value] dimmed
Every asset also has Make, Model, Serial number and Installed.
[Removed fields, 1]
[Belt colour, Text · Removed on 1 Dec 2026 by Priya Natarajan · 3 assets keep saved values] dimmed
Removed fields no longer show on Conveyor forms. Assets with a saved value keep it read-only, in exports and in the audit trail.
`,
  "Extra fields, removed ones folded": `
[Back to Conveyor]
# Extra fields
# Conveyor extra fields · 3
[Belt width, Number (mm) · Required, 142 of 180 assets have a value]
[Belt speed, Number (m/s), 118 of 180 assets have a value]
[Drive, Choice, 0 of 180 assets have a value]
[Add field]
Every asset also has Make, Model, Serial number and Installed. Tap a field to rename, reorder or remove it.
[Removed fields, 1]
`,
  "Extra fields, removed ones folded, Android": `
[Back to Conveyor]
# Extra fields
# Extra fields · 3
[+ Add field]
[Belt width, Number (mm) · Required, 142 of 180 assets have a value] dimmed
[Belt width, More actions]
[Belt speed, Number (m/s), 118 of 180 assets have a value] dimmed
[Belt speed, More actions]
[Drive, Choice, 0 of 180 assets have a value] dimmed
[Drive, More actions]
Every asset also has Make, Model, Serial number and Installed.
[Removed fields, 1]
`,
  "Extra fields, none": `
[Back to Washdown station]
# Extra fields
# Washdown station extra fields · 0
[No extra fields yet.] dimmed
[Add field]
Every asset also has Make, Model, Serial number and Installed. Tap a field to rename, reorder or remove it.
`,
  "Extra fields, none, Android": `
[Back to Washdown station]
# Extra fields
# Extra fields · 0
[+ Add field]
[No extra fields yet.] dimmed
Every asset also has Make, Model, Serial number and Installed.
`,
  "Extra fields, none, reader": `
[Back to Washdown station]
# Extra fields
Read-only · Company-level Manager or Admin can edit
# Washdown station extra fields · 0
[No extra fields yet.] dimmed
Every asset also has Make, Model, Serial number and Installed.
`,
  "Extra fields, none, reader, Android": `
[Back to Washdown station]
# Extra fields
Read-only · Company-level Manager or Admin can edit
# Extra fields · 0
[No extra fields yet.] dimmed
Every asset also has Make, Model, Serial number and Installed.
`,
  "Criticality of a type": `
[Back to Conveyor]
# Criticality
# Default criticality
[Default criticality, Production 4]
Used for new Conveyor assets with no parent asset. Child assets start from their parent’s answers.
Safety, 3 of 5
Production, 4 of 5, Sets the level
Quality, 2 of 5
Repair cost, 3 of 5
`,
  "Criticality of a type, Android": `
[Back to Conveyor]
# Criticality
# Default criticality
[Edit defaults]
B
Conveyor
Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.
Safety, 3 of 5
Production, 4 of 5, Sets the level
Quality, 2 of 5
Repair cost, 3 of 5
`,
  "Criticality of a type, reader": `
[Back to Conveyor]
# Criticality
Read-only · Company-level Manager or Admin can edit
# Default criticality
[Default criticality, Production 4] dimmed
Used for new Conveyor assets with no parent asset. Child assets start from their parent’s answers.
Safety, 3 of 5
Production, 4 of 5, Sets the level
Quality, 2 of 5
Repair cost, 3 of 5
`,
  "Criticality of a type, reader, Android": `
[Back to Conveyor]
# Criticality
Read-only · Company-level Manager or Admin can edit
# Default criticality
B
Conveyor
Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.
Safety, 3 of 5
Production, 4 of 5, Sets the level
Quality, 2 of 5
Repair cost, 3 of 5
`,
  "Criticality of a type, not scored": `
[Back to Washdown station]
# Criticality
# Default criticality
No default criticality answers
New Washdown station assets with no parent asset start as Not scored and are treated as C for priority.
[Set defaults]
`,
  "Criticality of a type, not scored, Android": `
[Back to Washdown station]
# Criticality
# Default criticality
[Edit defaults]
No default criticality answers
New Washdown station assets with no parent asset start as Not scored and are treated as C for priority.
`,
  "Criticality of a type, not scored, reader": `
[Back to Washdown station]
# Criticality
Read-only · Company-level Manager or Admin can edit
# Default criticality
No default criticality answers
New Washdown station assets with no parent asset start as Not scored and are treated as C for priority.
`,
  "Details of a type": `
[Back to Conveyor]
# Details
[About this type]
[Icon, Conveyor] dimmed
[Source, Built-in Hum library · Cannot be archived] dimmed
[Scope, Shared across Northfield Foods · Company-level Manager or Admin can edit] dimmed
[Assets using this type, 142 assets at Dallas Plant 02 · 180 across all sites] dimmed
[Last updated, 2 Dec 2026] dimmed
<DocumentsEntry>
`,
  "Details of a type, reader": `
[Back to Conveyor]
# Details
Read-only · Company-level Manager or Admin can edit
[About this type]
[Icon, Conveyor] dimmed
[Source, Built-in Hum library · Cannot be archived] dimmed
[Scope, Shared across Northfield Foods · Company-level Manager or Admin can edit] dimmed
[Assets using this type, 142 assets at Dallas Plant 02 · 180 across all sites] dimmed
[Last updated, 2 Dec 2026] dimmed
<DocumentsEntry>
`,
  "Details of a type, no icon": `
[Back to Washdown station]
# Details
# Icon
[Icon, Generic icon] dimmed
[About this type]
[Source, Custom type] dimmed
[Scope, Shared across Northfield Foods · Company-level Manager or Admin can edit] dimmed
[Assets using this type, 0 assets at Dallas Plant 02 · 0 across all sites] dimmed
[Last updated, 2 Dec 2026] dimmed
<DocumentsEntry>
`,
  "Details of a type, no icon, Android": `
[Back to Washdown station]
# Details
[Icon, Generic icon] dimmed
[About this type]
[Source, Custom type] dimmed
[Scope, Shared across Northfield Foods · Company-level Manager or Admin can edit] dimmed
[Assets using this type, 0 assets at Dallas Plant 02 · 0 across all sites] dimmed
[Last updated, 2 Dec 2026] dimmed
<DocumentsEntry>
`,
  "Details of a type, archived": `
[Back to CIP skid]
# Details
Archived on 2 Dec 2026
Hidden from asset type lists and pickers. Nothing was deleted; bring it back any time.
[About this type]
[Source, Custom type] dimmed
[Scope, Shared across Northfield Foods · Company-level Manager or Admin can edit] dimmed
[Assets using this type, 0 assets at Dallas Plant 02 · 0 across all sites] dimmed
[Last updated, 2 Dec 2026] dimmed
`,
  "New default PM": `
[Cancel]
# Add a default PM
For the Conveyor type · Shared across Northfield Foods
PM title = (For example, Monthly check)
Repeats every, days = ()
Work order opens, days before = ()
[Steps, 0]
What this changes
Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.
The 180 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.
[Add default PM]
`,
  "New default PM, Android": `
[Cancel]
# Add a default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
PM title = (For example, Monthly check)
Repeats every, days = ()
Work order opens, days before = ()
[Steps, 0]
What this changes
Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.
The 180 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.
`,
  "New default PM, sent empty": `
[Cancel]
# Add a default PM
For the Conveyor type · Shared across Northfield Foods
3 things to fix: PM title, Repeats every, Work order opens
Enter a PM title Enter a whole number of days, 1 or more. Enter a whole number of days, 0 or more.
PM title = (For example, Monthly check)
Enter a PM title
Repeats every, days = ()
Enter a whole number of days, 1 or more.
Work order opens, days before = ()
Enter a whole number of days, 0 or more.
[Steps, 0]
What this changes
Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.
The 180 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.
[Add default PM]
`,
  "New default PM, sent empty, Android": `
[Cancel]
# Add a default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
3 things to fix: PM title, Repeats every, Work order opens
Enter a PM title Enter a whole number of days, 1 or more. Enter a whole number of days, 0 or more.
PM title = (For example, Monthly check)
Enter a PM title
Repeats every, days = ()
Enter a whole number of days, 1 or more.
Work order opens, days before = ()
Enter a whole number of days, 0 or more.
[Steps, 0]
What this changes
Every Conveyor asset added from now on gets a copy of this PM, switched off. Nothing is due until a planner switches it on.
The 180 Conveyor assets across Northfield Foods keep the PMs they have. Nothing is added to them.
`,
  "New default PM, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-default-pm","pm":{"title":"Weekly wipe down","interval_days":7,"lead_days":1,"steps":[]}}}
`,
  "New default PM, not saved": `
[Cancel]
# Add a default PM
For the Conveyor type · Shared across Northfield Foods
Hum couldn’t read that change. Reload and try again.
[Try again]
(a new PM, filled in)
[Add default PM]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-default-pm","pm":{"title":"Weekly wipe down","interval_days":7,"lead_days":1,"steps":[]}}}
`,
  "New default PM, not saved, Android": `
[Cancel]
# Add a default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
Hum couldn’t read that change. Reload and try again.
[Try again]
(a new PM, filled in)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-default-pm","pm":{"title":"Weekly wipe down","interval_days":7,"lead_days":1,"steps":[]}}}
`,
  "New default PM, no answer": `
[Cancel]
# Add a default PM
For the Conveyor type · Shared across Northfield Foods
No connection · Connect to save this default PM
What you typed stays in this form until you are back online.
(a new PM, filled in)
[Connect to save] dimmed
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-default-pm","pm":{"title":"Weekly wipe down","interval_days":7,"lead_days":1,"steps":[]}}}
`,
  "New default PM, no answer, Android": `
[Cancel]
# Add a default PM
[Save] dimmed
For the Conveyor type · Shared across Northfield Foods
No connection · Connect to save this default PM
What you typed stays in this form until you are back online.
(a new PM, filled in)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-default-pm","pm":{"title":"Weekly wipe down","interval_days":7,"lead_days":1,"steps":[]}}}
`,
  "New default PM, no signal": `
[Cancel]
# Add a default PM
For the Conveyor type · Shared across Northfield Foods
No connection · Connect to save this default PM
What you typed stays in this form until you are back online.
(a new PM, filled in)
[Connect to save] dimmed
`,
  "New default PM, no signal, Android": `
[Cancel]
# Add a default PM
[Save] dimmed
For the Conveyor type · Shared across Northfield Foods
No connection · Connect to save this default PM
What you typed stays in this form until you are back online.
(a new PM, filled in)
`,
  "Default PM": `
[Cancel]
# Edit default PM
[Remove]
For the Conveyor type · Shared across Northfield Foods
PM title = Monthly belt and guard check
(what an edited PM changes)
[Save changes]
`,
  "Default PM, Android": `
[Cancel]
# Edit default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
PM title = Monthly belt and guard check
(what an edited PM changes)
[Remove default PM]
`,
  "Default PM, reader": `
[Close]
# Monthly belt and guard check
Repeats every, 30 days
Work order opens, 3 days before it is due
# Steps · 2
Step 1, Check belt tension
Step 2, Check guard fixings
`,
  "Default PM, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-default-pm","defaultPmId":"p-belt","pm":{"title":"Monthly belt check","interval_days":30,"lead_days":3,"steps":["Check belt tension","Check guard fixings"]}}}
`,
  "Default PM, changed by someone else": `
[Cancel]
# Edit default PM
[Remove]
For the Conveyor type · Shared across Northfield Foods
Someone else changed this type a moment ago. Hum loaded their version; check it and try again.
Monthly belt and guard check / Every 30 days · Opens 5 days before · 2 steps / Step 1 · Check belt tension / Step 2 · Check guard fixings
PM title = Monthly belt check
(what an edited PM changes)
[Save changes]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-default-pm","defaultPmId":"p-belt","pm":{"title":"Monthly belt check","interval_days":30,"lead_days":3,"steps":["Check belt tension","Check guard fixings"]}}}
`,
  "Default PM, changed by someone else, Android": `
[Cancel]
# Edit default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
Someone else changed this type a moment ago. Hum loaded their version; check it and try again.
Monthly belt and guard check / Every 30 days · Opens 5 days before · 2 steps / Step 1 · Check belt tension / Step 2 · Check guard fixings
PM title = Monthly belt check
(what an edited PM changes)
[Remove default PM]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-default-pm","defaultPmId":"p-belt","pm":{"title":"Monthly belt check","interval_days":30,"lead_days":3,"steps":["Check belt tension","Check guard fixings"]}}}
`,
  "Default PM, role changed": `
[Cancel]
# Edit default PM
[Remove]
For the Conveyor type · Shared across Northfield Foods
Only a company-level Manager or Admin can change asset types. The page now shows what you can do.
[Try again]
PM title = Monthly belt check
(what an edited PM changes)
[Save changes]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-default-pm","defaultPmId":"p-belt","pm":{"title":"Monthly belt check","interval_days":30,"lead_days":3,"steps":["Check belt tension","Check guard fixings"]}}}
`,
  "Default PM, role changed, Android": `
[Cancel]
# Edit default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
Only a company-level Manager or Admin can change asset types. The page now shows what you can do.
[Try again]
PM title = Monthly belt check
(what an edited PM changes)
[Remove default PM]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-default-pm","defaultPmId":"p-belt","pm":{"title":"Monthly belt check","interval_days":30,"lead_days":3,"steps":["Check belt tension","Check guard fixings"]}}}
`,
  "Default PM, its steps": `
[Back to Edit default PM]
# Steps
Step 1 = Check belt tension
[Actions for Step 1]
Step 2 = Check guard fixings
[Actions for Step 2]
[Add step]
`,
  "Default PM, a step added": `
[Back to Edit default PM]
# Steps
Step 1 = Check belt tension
[Actions for Step 1]
Step 2 = Check guard fixings
[Actions for Step 2]
Step 3 = ()
[Actions for Step 3]
[Add step]
`,
  "Default PM, a step's menu": `
[Back to Edit default PM]
# Steps
Step 1 = Check belt tension
[Actions for Step 1]
Step 2 = Check guard fixings
[Actions for Step 2]
[Add step]
? Step 1: Move down | Remove step | Cancel
`,
  "Default PM, a step's menu, Android": `
[]
# Step 1
[Move down]
[Remove step]
`,
  "Default PM, left with changes": `
[Cancel]
# Edit default PM
[Remove]
For the Conveyor type · Shared across Northfield Foods
PM title = Monthly belt check
(what an edited PM changes)
[Save changes]
? Discard your changes? · This PM keeps its saved setup.: Keep editing | Discard
`,
  "Default PM, left with changes, Android": `
[Cancel]
# Edit default PM
[Save]
For the Conveyor type · Shared across Northfield Foods
PM title = Monthly belt check
(what an edited PM changes)
[Remove default PM]
? Discard your changes? · This PM keeps its saved setup.: Keep editing | Discard
`,
  "Remove default PM": `
[Cancel]
# Remove default PM
(remove the PM, the sheet)
`,
  "Remove default PM, Android": `
[]
(remove the PM, the sheet)
`,
  "Remove default PM, no signal": `
[Cancel]
# Remove default PM
# Remove “Monthly belt and guard check” from the Conveyor defaults?
Every 30 days · 2 steps · Shared across Northfield Foods
No connection. Changing a type needs a connection.
What this changes
Conveyor assets added from now on no longer get this PM.
Copies already on the 180 Conveyor assets across Northfield Foods stay as they are, switched on or off. No work order is closed or removed.
[Remove default PM] dimmed
[Keep default PM]
`,
  "Remove default PM, no signal, Android": `
[]
# Remove “Monthly belt and guard check” from the Conveyor defaults?
Every 30 days · 2 steps · Shared across Northfield Foods
No connection. Changing a type needs a connection.
What this changes
Conveyor assets added from now on no longer get this PM.
Copies already on the 180 Conveyor assets across Northfield Foods stay as they are, switched on or off. No work order is closed or removed.
[Remove default PM] dimmed
[Keep default PM]
`,
  "Remove default PM, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-default-pm","defaultPmId":"p-belt"}}
`,
  "Remove default PM, sent, Android": `
[]
(remove the PM, the sheet)
`,
  "Remove default PM, not saved": `
[Cancel]
# Remove default PM
# Remove “Monthly belt and guard check” from the Conveyor defaults?
Every 30 days · 2 steps · Shared across Northfield Foods
Hum couldn’t read that change. Reload and try again.
What this changes
Conveyor assets added from now on no longer get this PM.
Copies already on the 180 Conveyor assets across Northfield Foods stay as they are, switched on or off. No work order is closed or removed.
[Remove default PM]
[Keep default PM]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-default-pm","defaultPmId":"p-belt"}}
`,
  "Remove default PM, not saved, Android": `
[]
(remove the PM, the sheet)
`,
  "New extra field": `
[Cancel]
# Add extra field
[Add] dimmed
Conveyor · Northfield Foods
Field name = ()
Shown on Conveyor assets, forms and exports.
[Field type, Text]
(the new field's foot)
`,
  "New extra field, its kinds": `
[]
# Field type
[Text] chosen
[Number]
[Date]
[Choice]
[Yes / No]
[Cancel]
`,
  "New extra field, a number": `
[Cancel]
# Add extra field
[Add] dimmed
Conveyor · Northfield Foods
Field name = ()
Shown on Conveyor assets, forms and exports.
[Field type, Number]
Unit = ()
Optional. For example mm, kW or psi.
(the new field's foot)
`,
  "New extra field, a choice": `
[Cancel]
# Add extra field
[Add] dimmed
Conveyor · Northfield Foods
Field name = ()
Shown on Conveyor assets, forms and exports.
[Field type, Choice]
Choices = ()
Separate choices with commas.
(the new field's foot)
`,
  "New extra field, same name": `
[Cancel]
# Add extra field
[Add]
Conveyor · Northfield Foods
Fix 1 thing to save.
This type already has a field with this name.
Field name = Belt speed
This type already has a field with this name.
[Field type, Text]
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing Conveyor assets (180)
Existing 180 Conveyor assets start with Belt speed blank. Nothing else changes.
Goes in the audit trail.
`,
  "New extra field, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-field","field":{"name":"Drive power","kind":"text","required":true}}}
`,
  "New extra field, not saved": `
[Cancel]
# Add extra field
[Add]
Conveyor · Northfield Foods
Hum couldn’t read that change. Reload and try again.
Field name = Drive power
Shown on Conveyor assets, forms and exports.
[Field type, Text]
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing Conveyor assets (180)
Existing 180 Conveyor assets start with Drive power blank. Nothing else changes.
Goes in the audit trail.
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"add-field","field":{"name":"Drive power","kind":"text","required":false}}}
`,
  "New extra field, no signal": `
[Cancel]
# Add extra field
[Add] dimmed
Conveyor · Northfield Foods
No connection. Changing a type needs a connection.
Field name = ()
Shown on Conveyor assets, forms and exports.
[Field type, Text]
(the new field's foot)
`,
  "Extra field, its menu": `
[Cancel]
# Rename or edit field
[Save]
Conveyor · Northfield Foods
Field name = Belt speed
Was “Belt speed”
[Field type, Number]
Locked because 118 Conveyor assets already have saved values here.
Unit = m/s
Optional. For example mm, kW or psi.
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing assets
Renaming updates the label on all 180 Conveyor assets right away. All 118 saved values stay intact — nothing is cleared. The previous name stays in the audit trail.
Goes in the audit trail.
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
`,
  "Extra field, its menu, Android": `
[Close]
# Rename or edit field
[Save]
Conveyor · Northfield Foods
Field name = Belt speed
Was “Belt speed”
[Field type, Number]
Locked because 118 Conveyor assets already have saved values here.
Unit = m/s
Optional. For example mm, kW or psi.
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing assets
Renaming updates the label on all 180 Conveyor assets right away. All 118 saved values stay intact — nothing is cleared. The previous name stays in the audit trail.
Goes in the audit trail.
`,
  "Extra field, a choice": `
[Cancel]
# Rename or edit field
[Save]
Conveyor · Northfield Foods
Field name = Drive
Was “Drive”
[Field type, Choice]
Choices
Existing choices keep their saved values when renamed.
Choice 1 = Chain
[Move choice 1 down]
[Remove choice 1]
Choice 2 = Belt
[Move choice 2 up]
[Remove choice 2]
[Add choice]
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing assets
Renaming updates the label on all 180 Conveyor assets right away. All 0 saved values stay intact — nothing is cleared. The previous name stays in the audit trail.
Goes in the audit trail.
? Drive: Rename or edit | Move up | Remove field | Cancel
`,
  "Extra field, a choice, Android": `
[Close]
# Rename or edit field
[Save]
Conveyor · Northfield Foods
Field name = Drive
Was “Drive”
[Field type, Choice]
Choices
Existing choices keep their saved values when renamed.
Choice 1 = Chain
[Move choice 1 down]
[Remove choice 1]
Choice 2 = Belt
[Move choice 2 up]
[Remove choice 2]
[Add choice]
Required on new assets
Asked when creating or editing a Conveyor.
[Required on new assets]
What happens to existing assets
Renaming updates the label on all 180 Conveyor assets right away. All 0 saved values stay intact — nothing is cleared. The previous name stays in the audit trail.
Goes in the audit trail.
`,
  "Extra field, moved up": `
(no sheet)
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"move-field","fieldId":"f-speed","direction":"up"}}
`,
  "Extra field, moved up, Android": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"move-field","fieldId":"f-speed","direction":"up"}}
`,
  "Extra field, removed": `
[Cancel]
# Remove field
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
(what removing the field does)
[Remove field]
[Keep field]
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
`,
  "Extra field, removed, Android": `
[]
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
(what removing the field does)
[Remove field]
[Keep field]
`,
  "Extra field, removed, never used": `
[Cancel]
# Remove field
# Remove “Drive” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
No Conveyor assets have a saved value for this field.
What happens to existing assets
• Drive stops showing on Conveyor forms and blank assets.
• Nothing is deleted. Retired assets stay untouched.
• Adding a field with the same name later starts it as a new field.
[Remove field]
[Keep field]
? Drive: Rename or edit | Move up | Remove field | Cancel
`,
  "Extra field, removed, never used, Android": `
[]
# Remove “Drive” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
No Conveyor assets have a saved value for this field.
What happens to existing assets
• Drive stops showing on Conveyor forms and blank assets.
• Nothing is deleted. Retired assets stay untouched.
• Adding a field with the same name later starts it as a new field.
[Remove field]
[Keep field]
`,
  "Extra field, removed, no signal": `
[Cancel]
# Remove field
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
No connection. Changing a type needs a connection.
(what removing the field does)
[Remove field] dimmed
[Keep field]
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
`,
  "Extra field, removed, no signal, Android": `
[]
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
No connection. Changing a type needs a connection.
(what removing the field does)
[Remove field] dimmed
[Keep field]
`,
  "Extra field, removed, sent": `
(no sheet)
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-field","fieldId":"f-speed"}}
`,
  "Extra field, removed, sent, Android": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-field","fieldId":"f-speed"}}
`,
  "Extra field, removed, not saved": `
[Cancel]
# Remove field
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
Hum couldn’t read that change. Reload and try again.
(what removing the field does)
[Remove field]
[Keep field]
? Belt speed: Rename or edit | Move up | Move down | Remove field | Cancel
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-field","fieldId":"f-speed"}}
`,
  "Extra field, removed, not saved, Android": `
[]
# Remove “Belt speed” from Conveyor?
Changes apply across Northfield Foods and go in the audit trail.
Hum couldn’t read that change. Reload and try again.
(what removing the field does)
[Remove field]
[Keep field]
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"remove-field","fieldId":"f-speed"}}
`,
  "Criticality answers": `
[Cancel]
# Default criticality
[Save]
(four answers, B)
1 · Minor
5 · Major expense
`,
  "Criticality answers, none yet": `
[Cancel]
# Default criticality
[Save] dimmed
Not scored yet
Answer all four questions to set a default level.
Default answers apply only to new Washdown station assets that have no parent asset. Child assets start from their parent’s answers. Existing 0 Washdown station assets keep the answers they already have.
0 of 4 answered
# Safety
If it fails, could someone get hurt?
[Safety, 1]
[Safety, 2]
[Safety, 3]
[Safety, 4]
[Safety, 5]
1 · No risk
5 · Serious injury possible
# Production
If it stops, how much output is lost?
[Production, 1]
[Production, 2]
[Production, 3]
[Production, 4]
[Production, 5]
1 · None
5 · The line or plant stops
# Quality
If it runs badly, does product quality suffer?
[Quality, 1]
[Quality, 2]
[Quality, 3]
[Quality, 4]
[Quality, 5]
1 · No effect
5 · Product scrapped or recalled
# Repair cost
How costly is a repair or replacement?
[Repair cost, 1]
[Repair cost, 2]
[Repair cost, 3]
[Repair cost, 4]
[Repair cost, 5]
1 · Minor
5 · Major expense
`,
  "Criticality answers, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"set-defaults","defaults":{"safety":3,"production":4,"quality":2,"repairCost":3}}}
`,
  "Criticality answers, one changed": `
[Cancel]
# Default criticality
[Save]
A
Default Criticality A
Set by the highest answer: Safety 5. 5 is A, 4 is B, 3 is C, 1 or 2 is D.
Default answers apply only to new Conveyor assets that have no parent asset. Child assets start from their parent’s answers. Existing 180 Conveyor assets keep the answers they already have.
4 of 4 answered
# Safety
Sets the level
If it fails, could someone get hurt?
[Safety, 1]
[Safety, 2]
[Safety, 3]
[Safety, 4]
[Safety, 5] chosen
1 · No risk
5 · Serious injury possible
# Production
If it stops, how much output is lost?
[Production, 1]
[Production, 2]
[Production, 3]
[Production, 4] chosen
[Production, 5]
1 · None
5 · The line or plant stops
# Quality
If it runs badly, does product quality suffer?
[Quality, 1]
[Quality, 2] chosen
[Quality, 3]
[Quality, 4]
[Quality, 5]
1 · No effect
5 · Product scrapped or recalled
# Repair cost
How costly is a repair or replacement?
[Repair cost, 1]
[Repair cost, 2]
[Repair cost, 3] chosen
[Repair cost, 4]
[Repair cost, 5]
1 · Minor
5 · Major expense
`,
  "Criticality answers, not saved": `
[Cancel]
# Default criticality
[Save]
Hum couldn’t read that change. Reload and try again.
(four answers, B)
1 · Minor
5 · Major expense
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"set-defaults","defaults":{"safety":3,"production":4,"quality":2,"repairCost":3}}}
`,
  "Criticality answers, no signal": `
[Cancel]
# Default criticality
[Save] dimmed
No connection. Changing a type needs a connection.
(four answers, B)
1 · Minor
5 · Major expense
`,
  "New asset type": `
[Cancel]
# New asset type
[Create] dimmed
Asset type name = (For example, Washdown station)
Shared across Northfield Foods. Must be unique.
(a new type's foot)
`,
  "New asset type, same name": `
[Cancel]
# New asset type
[Create]
Asset type name = Press
Another asset type already has this name.
(a new type's foot)
> POST /api/sites/s-1/asset-types {"name":"Press","drawing":null}
`,
  "New asset type, fields to copy": `
[]
# Copy extra fields from
[Start blank] chosen
[Conveyor, 3 fields]
[Motor, 0 fields]
[Cancel]
`,
  "New asset type, its icon": `
# Icon
[Cancel]
[Generic icon] chosen
[Motor]
[Pump]
[Gearbox]
[Conveyor]
[Compressor]
[Fan or blower]
[Valve]
[Actuator]
[Heat exchanger]
[Boiler]
[Chiller]
[Cooling tower]
[Air handling unit]
[Tank or vessel]
[Piping section]
[Filter]
[Mixer or agitator]
[Electrical panel]
[Transformer]
[Variable speed drive]
[Generator]
[UPS or battery system]
[Sensor or instrument]
[Control system (PLC)]
[Robot]
[Machine tool]
[Press]
[Packaging machine]
[Crane or hoist]
[Forklift]
[Vehicle]
[Dock door or leveller]
[Fire protection system]
[Building or roof]
`,
  "New asset type, sent": `
(no sheet)
> POST /api/sites/s-1/asset-types {"name":"Press","drawing":null}
`,
  "New asset type, not saved": `
[Cancel]
# New asset type
[Create]
Hum couldn’t read that change. Reload and try again.
Asset type name = Press
Shared across Northfield Foods. Must be unique.
(a new type's foot)
> POST /api/sites/s-1/asset-types {"name":"Press","drawing":null}
`,
  "New asset type, no signal": `
[Cancel]
# New asset type
[Create] dimmed
No connection. Changing a type needs a connection.
Asset type name = (For example, Washdown station)
Shared across Northfield Foods. Must be unique.
(a new type's foot)
`,
  "New asset type from a search": `
[Cancel]
# New asset type
[Create]
Asset type name = Press
Shared across Northfield Foods. Must be unique.
(a new type's foot)
`,
  "Edit type": `
[Cancel]
# Edit type
[Save]
Asset type name = Conveyor
Shared across Northfield Foods. Must be unique.
[Icon, Conveyor]
Conveyor
Goes in the audit trail.
`,
  "Edit type, sent": `
(no sheet)
> PATCH /api/sites/s-1/asset-types/t-conveyor {"version":3,"command":{"kind":"edit-type","name":"Belt conveyor","drawing":"04"}}
`,
  "Archive a type": `
(no sheet)
? Washdown station: Archive | Cancel
? Archive “Washdown station”? · Washdown station has no assets across Northfield Foods. Archiving hides Washdown station from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.: Keep active | Archive type
`,
  "Archive a type, Android": `
(no sheet)
? Archive “Washdown station”? · Washdown station has no assets across Northfield Foods. Archiving hides Washdown station from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.: Keep active | Archive type
`,
  "Archive a type in use": `
(no sheet)
? Mixer: Archive | Cancel
? Can’t archive “Mixer” · 6 assets at Northfield Foods still use Mixer. Only a custom type with no assets can be archived. Change those assets to another type first.: Close
`,
  "Archive a type in use, Android": `
(no sheet)
? Can’t archive “Mixer” · 6 assets at Northfield Foods still use Mixer. Only a custom type with no assets can be archived. Change those assets to another type first.: Close
`,
  "Archive a type, sent": `
[Back to Asset types]
# Washdown station
(Lubricator, archived)
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs.
[Extra fields, 0]
[Details]
[Bring back]
? Washdown station: Archive | Cancel
? Archive “Washdown station”? · Washdown station has no assets across Northfield Foods. Archiving hides Washdown station from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.: Keep active | Archive type
> PATCH /api/sites/s-1/asset-types/t-wash {"version":1,"command":{"kind":"archive"}}
`,
  "Archive a type, sent, Android": `
[Back to Asset types]
Asset types
# Washdown station
(Lubricator, archived)
# Default PMs · 0
No default PMs yet
New Washdown station assets start with no PMs.
[Extra fields, 0]
[Details]
[Bring back]
? Archive “Washdown station”? · Washdown station has no assets across Northfield Foods. Archiving hides Washdown station from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.: Keep active | Archive type
> PATCH /api/sites/s-1/asset-types/t-wash {"version":1,"command":{"kind":"archive"}}
`,
  "Bring back a type, sent": `
[Back to Asset types]
[More actions]
# CIP skid
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
(CIP skid's two PMs)
[+ Add default PM]
(the type's rows)
[Edit type]
[New asset type]
> PATCH /api/sites/s-1/asset-types/t-cip {"version":3,"command":{"kind":"restore"}}
`,
  "Bring back a type, sent, Android": `
[Back to Asset types]
[More actions]
Asset types
# CIP skid
Custom type · 0 assets at Dallas Plant 02
[Details] chosen
[Activity · 2]
# Default PMs · 2
New CIP skid assets get a copy, switched off.
Optional. Planners set the maker’s schedule before switching each PM on.
[Monthly belt and guard check, Every 30 days · Opens 3 days before · 2 steps]
[Actions for Monthly belt and guard check]
[Quarterly roller and bearing check, Every 90 days · Opens 7 days before · No steps]
[Actions for Quarterly roller and bearing check]
[+ Add default PM]
(the type's rows)
> PATCH /api/sites/s-1/asset-types/t-cip {"version":3,"command":{"kind":"restore"}}
`,
  "Bring back a type, not saved": `
[Back to Asset types]
# CIP skid
(Lubricator, archived)
Hum couldn’t read that change. Reload and try again.
[Try again]
(CIP skid's two PMs)
Changing this list changes no existing asset’s PMs · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
[Bring back]
> PATCH /api/sites/s-1/asset-types/t-cip {"version":3,"command":{"kind":"restore"}}
`,
  "Bring back a type, not saved, Android": `
[Back to Asset types]
Asset types
# CIP skid
(Lubricator, archived)
Hum couldn’t read that change. Reload and try again.
[Try again]
(CIP skid's two PMs)
Tap a PM to read its steps · Last changed 2 Dec 2026 by Priya Natarajan
[Extra fields, 3]
[Details]
[Bring back]
> PATCH /api/sites/s-1/asset-types/t-cip {"version":3,"command":{"kind":"restore"}}
`,
  Agent: `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
# Key
2
Key ending in 7Q2m
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 08:12
[Revoke key]
Key ending in x4Tz
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Not used yet
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change
Proposed a change to WO-1042 · 08:12
Key last used
…7Q2m · 08:12
…x4Tz · Not used yet
Recent
Wrote · Scheduled · WO-1051 · 08:12
Proposed · 2 fields · WO-1042 · 8 Dec
Confirmed by Priya Natarajan
[Open in audit trail]
`,
  "Agent, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
# Key
2
Key ending in 7Q2m
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 08:12
[Revoke key]
Key ending in x4Tz
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Not used yet
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change
Proposed a change to WO-1042 · 08:12
Key last used
…7Q2m · 08:12
…x4Tz · Not used yet
Recent
Wrote · Scheduled · WO-1051 · 08:12
Proposed · 2 fields · WO-1042 · 8 Dec
Confirmed by Priya Natarajan
[Open in audit trail]
`,
  "Agent, an Admin who may not act": `
(the agent's name, Android)
(the agent's roles, for a Manager)
(the agent's key)
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, an Admin who may not act, Android": `
(the agent's name, iPhone)
(the agent's roles, for a Manager)
(the agent's key)
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, read-only on": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only] chosen
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, read-only on, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only] chosen
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, read-only on, may not act": `
(the agent's name, Android)
(the agent's roles, for a Manager)
Read-only
(the agent's key)
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, read-only on, may not act, Android": `
(the agent's name, iPhone)
(the agent's roles, for a Manager)
Read-only
(the agent's key)
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, acts for someone": `
[Back to People & roles]
Agent
# Plant Copilot
Acts for Lena Ortiz · own key
(the agent's roles)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, acts for someone, Android": `
[Back to People & roles]
# Agent
Agent
# Plant Copilot
Acts for Lena Ortiz · own key
(the agent's roles)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, its person's access ended": `
[Back to People & roles]
Agent
# Plant Copilot
Acts for Lena Ortiz · own key
Key off: Lena Ortiz’s access ended 7 Dec
Calls from Plant Copilot are refused. The same key works again if an Admin restores Lena’s access.
(the agent's roles)
[Read-only]
# Key
1
Key ending in 7Q2m
Off until Lena’s access is restored
Issued 2 Dec by Priya Natarajan · no expiry · Last used 08:12
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, its person's access ended, Android": `
[Back to People & roles]
# Agent
Agent
# Plant Copilot
Acts for Lena Ortiz · own key
Key off: Lena Ortiz’s access ended 7 Dec
Calls from Plant Copilot are refused. The same key works again if an Admin restores Lena’s access.
(the agent's roles)
[Read-only]
# Key
1
Key ending in 7Q2m
Off until Lena’s access is restored
Issued 2 Dec by Priya Natarajan · no expiry · Last used 08:12
[Revoke key]
(the agent's last activity)
[Open in audit trail]
`,
  "Agent, key revoked": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
# Key
0
Key revoked · Priya Natarajan · 08:52 · its calls are refused.
(the agent's last activity, no key)
`,
  "Agent, key revoked, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
# Key
0
Key revoked · Priya Natarajan · 08:52 · its calls are refused.
(the agent's last activity, no key)
`,
  "Agent, no roles and nothing done yet": `
(the agent's name, Android)
# Roles
None
Read-only
Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.
[Read-only]
# Key
1
Key ending in x4Tz
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Not used yet
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change: none yet
Key last used
…x4Tz · Not used yet
`,
  "Agent, no roles and nothing done yet, Android": `
(the agent's name, iPhone)
# Roles
None
Read-only
Stops every write and every new proposal. Grants are paused and come back when you switch this off. Proposals already waiting stay for a person to decide.
[Read-only]
# Key
1
Key ending in x4Tz
Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Not used yet
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Last change: none yet
Key last used
…x4Tz · Not used yet
`,
  "Agent, from an older server": `
(the agent's name, Android)
# Roles
Viewer, Applies at every site
Dallas Plant 02, Planner, Storekeeper
(the agent's key)
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Key last used
…7Q2m · 08:12
`,
  "Agent, from an older server, Android": `
(the agent's name, iPhone)
# Roles
Viewer, Applies at every site
Dallas Plant 02, Planner, Storekeeper
(the agent's key)
[Revoke key]
Agents, integrations, grants and new keys are set on the web.
# Last activity
Key last used
…7Q2m · 08:12
`,
  "Agent, for a reader without the trail": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
`,
  "Agent, for a reader without the trail, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
`,
  "Agent, loading": `
(the agent's name, Android)
Loading agent
`,
  "Agent, loading, Android": `
(the agent's name, iPhone)
Loading agent
`,
  "Agent, not loaded": `
(the agent's name, Android)
Couldn’t load this agent.
[Try again]
`,
  "Agent, not loaded, Android": `
(the agent's name, iPhone)
Couldn’t load this agent.
[Try again]
`,
  "Agent, no signal": `
(the agent's name, Android)
No connection
(the agent's roles)
[Read-only] dimmed
(the agent's key)
[Revoke key] dimmed
(the agent's last activity)
`,
  "Agent, no signal, Android": `
(the agent's name, iPhone)
No connection
(the agent's roles)
[Read-only] dimmed
(the agent's key)
[Revoke key] dimmed
(the agent's last activity)
`,
  "Agent, no signal, nothing saved": `
(the agent's name, Android)
No connection
Loading agent
`,
  "Agent, no signal, nothing saved, Android": `
(the agent's name, iPhone)
No connection
Loading agent
`,
  "Agent, access lost": `
(the agent's name, Android)
Loading agent
> onLost ["session_ended"]
`,
  "Agent, access lost, Android": `
(the agent's name, iPhone)
Loading agent
> onLost ["session_ended"]
`,
  "Agent, revoke asked and kept": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
`,
  "Agent, revoke asked and kept, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
`,
  "Agent, revoked now": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
# Key
0
Key revoked · Sam Whitaker · 09:00 · its calls are refused.
(the agent's last activity, no key)
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onChanged []
`,
  "Agent, revoked now, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
# Key
0
Key revoked · Sam Whitaker · 09:00 · its calls are refused.
(the agent's last activity, no key)
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onChanged []
`,
  "Agent, being revoked": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key] dimmed
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
`,
  "Agent, being revoked, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key] dimmed
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
`,
  "Agent, revoke refused": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onRefused ["revoke this agent’s key"]
`,
  "Agent, revoke refused, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onRefused ["revoke this agent’s key"]
`,
  "Agent, revoke with no answer": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onUnreachable []
`,
  "Agent, revoke with no answer, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
? Revoke Plant Copilot’s key? · Its next call is refused, on the API and the MCP server. You can issue a new key later.: Revoke key | Keep key
> revoke ["a-1","k-1"]
> onUnreachable []
`,
  "Agent, read-only switched on": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only] chosen
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
> readOnly ["a-1",true]
> onChanged []
`,
  "Agent, read-only switched on, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only] chosen
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
> readOnly ["a-1",true]
> onChanged []
`,
  "Agent, read-only not saved": `
[Back to People & roles]
(Plant Copilot, the page)
[Read-only]
Hum couldn’t save that. Try again.
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
> readOnly ["a-1",true]
`,
  "Agent, read-only not saved, Android": `
[Back to People & roles]
# Agent
(Plant Copilot, the page)
[Read-only]
Hum couldn’t save that. Try again.
(the agent's key)
[Revoke key]
(the agent's last activity)
[Open in audit trail]
> readOnly ["a-1",true]
`,
  "Agents in People, one": `
[Agent, Plant Copilot, Service account · acts for nobody, Planner · Viewer · Every site, 2 direct-write grants, …7Q2m]
`,
  "Agents in People, an integration": `
[Integration, Line Watch, Service account · acts for nobody, Planner · Viewer · Every site, 2 direct-write grants, …7Q2m]
`,
  "Agents in People, read-only": `
[Agent, Plant Copilot, Service account · acts for nobody, Planner · Viewer · Every site, Read-only, …7Q2m]
`,
  "Agents in People, key off": `
[Agent, Plant Copilot, Acts for Lena Ortiz · access ended 7 Dec, Planner · Viewer · Every site, Key off, …7Q2m]
`,
  "Agents in People, key revoked": `
[Agent, Plant Copilot, Service account · acts for nobody, Planner · Viewer · Every site, Key revoked]
`,
  "Agents in People, can't be opened": `
Agent, Plant Copilot, Service account, acts for nobody, Planner, Viewer, Every site, 2 direct-write grants, …7Q2m
`,
  "Agents in People, none": `
# No agents or integrations connected
Add one to give it a role and a key. It can read what that role can and propose changes for a person to confirm.
Agents and integrations are added on the web.
`,
  "AI settings": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
`,
  "AI settings, off": `
[Back to Manage]
# AI settings
AI is off for this site
Every feature works with AI off. People can enter close-out fields by hand.
# Provider
AI at this site
[AI at this site]
Provider in use, None, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] dimmed
Ask Hum
[Ask Hum] dimmed
Triage suggestions
[Triage suggestions] dimmed
PM drafts
[PM drafts] dimmed
PM interval proposals
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] dimmed
Week drafts
[Week drafts] dimmed
Purchase suggestions
[Purchase suggestions] dimmed
Nameplate reading
[Nameplate reading] dimmed
Import matching
Sends nothing while AI is off at this site. When on, it sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] dimmed
Report drafts
[Report drafts] dimmed
Similar past fixes
[Similar past fixes] dimmed
Rule drafts
[Rule drafts] dimmed
First week suggestions
[First week suggestions] dimmed
Approver’s brief
[Approver’s brief] dimmed
Sends nothing while AI is off at this site. Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
`,
  "AI settings, import matching off": `
[Back to Manage]
# AI settings
AI is on
Every feature works with AI off. People can enter close-out fields by hand.
# Provider
AI at this site
[AI at this site] chosen
Provider in use, Sample AI, Own key, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
Sends the recording, selected close-out photo, work type, asset name and type, problem, cause and remedy lists, the site’s language, current comments linked to the work order, and close-out fields already typed.
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] chosen
Ask Hum
Sends the question asked and records, manual pages and readings it may cite.
[Ask Hum] chosen
Triage suggestions
Sends request text, request photos, and asset and location.
[Triage suggestions] chosen
PM drafts
Sends asset type and nameplate, manual pages, the words typed for the PM, the site’s language, and this site’s earlier PMs and corrections.
[PM drafts] chosen
PM interval proposals
Sends asset type, make and model, the PM’s title and interval, its completed cycles, its checks and their results, its readings and their limits, Breakdown work orders on its asset and their close-outs, and earlier proposals and their reasons.
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] chosen
Week drafts
Off. Sends nothing.
[Week drafts]
Purchase suggestions
Sends parts used, stock levels, and open orders.
[Purchase suggestions] chosen
Nameplate reading
Sends nameplate photo and asset type names and their fields.
[Nameplate reading] chosen
Import matching
Off. Sends nothing. When on, it sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching]
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
`,
  "AI settings, provider not reached": `
[Back to Manage]
# AI settings
AI provider couldn’t be reached
Close-out and other work are still available by hand.
[Try again]
# Provider
AI at this site
[AI at this site] chosen
Provider in use, Sample AI, Own key, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
Sends nothing while the provider is unavailable.
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] chosen
Ask Hum
Sends nothing while the provider is unavailable.
[Ask Hum] chosen
Triage suggestions
Sends nothing while the provider is unavailable.
[Triage suggestions] chosen
PM drafts
Sends nothing while the provider is unavailable.
[PM drafts] chosen
PM interval proposals
Sends nothing while the provider is unavailable.
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] chosen
Week drafts
Off. Sends nothing.
[Week drafts]
Purchase suggestions
Sends nothing while the provider is unavailable.
[Purchase suggestions] chosen
Nameplate reading
Sends nothing while the provider is unavailable.
[Nameplate reading] chosen
Import matching
Sends nothing while the provider is unavailable.
[Import matching] chosen
Report drafts
Sends nothing while the provider is unavailable.
[Report drafts] chosen
Similar past fixes
Sends nothing while the provider is unavailable.
[Similar past fixes] chosen
Rule drafts
Sends nothing while the provider is unavailable.
[Rule drafts] chosen
First week suggestions
Sends nothing while the provider is unavailable.
[First week suggestions] chosen
Approver’s brief
Sends nothing while the provider is unavailable.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
`,
  "AI settings, loading": `
[Back to Manage]
# AI settings
Loading AI settings
(recordings, dimmed)
`,
  "AI settings, not loaded": `
[Back to Manage]
# AI settings
No connection
Connect to load AI settings.
[Try again]
(recordings, dimmed)
`,
  "AI settings, no signal": `
[Back to Manage]
# AI settings
No connection
Connect to load AI settings.
[Try again]
`,
  "AI settings, signal lost": `
(AI settings, no connection)
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen dimmed
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen dimmed
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen dimmed
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen dimmed
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen dimmed
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen dimmed
Dallas Plant 02 · seen by Managers and Admins
(recordings, dimmed)
`,
  "AI settings, role changed": `
[Back to Manage]
# AI settings
Your role changed
You no longer manage AI settings at Dallas Plant 02. Ask an Admin there if you need access.
`,
  "AI settings, recordings not loaded": `
(AI settings, no connection)
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen dimmed
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen dimmed
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen dimmed
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen dimmed
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen dimmed
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen dimmed
Dallas Plant 02 · seen by Managers and Admins
`,
  "AI settings, recordings kept until confirmed": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save]
`,
  "AI settings, a site they may not edit": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
`,
  "AI settings, a feature turned off": `
[Back to Manage]
# AI settings
AI is on
Every feature works with AI off. People can enter close-out fields by hand.
Ask Hum turned off.
# Provider
AI at this site
[AI at this site] chosen
Provider in use, Sample AI, Own key, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
Sends the recording, selected close-out photo, work type, asset name and type, problem, cause and remedy lists, the site’s language, current comments linked to the work order, and close-out fields already typed.
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] chosen
Ask Hum
Off. Sends nothing.
[Ask Hum]
Triage suggestions
Sends request text, request photos, and asset and location.
[Triage suggestions] chosen
PM drafts
Sends asset type and nameplate, manual pages, the words typed for the PM, the site’s language, and this site’s earlier PMs and corrections.
[PM drafts] chosen
PM interval proposals
Sends asset type, make and model, the PM’s title and interval, its completed cycles, its checks and their results, its readings and their limits, Breakdown work orders on its asset and their close-outs, and earlier proposals and their reasons.
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] chosen
Week drafts
Off. Sends nothing.
[Week drafts]
Purchase suggestions
Sends parts used, stock levels, and open orders.
[Purchase suggestions] chosen
Nameplate reading
Sends nameplate photo and asset type names and their fields.
[Nameplate reading] chosen
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
> PATCH /api/sites/s-1/ai/features {"feature":"ask_hum","on":false}
`,
  "AI settings, a feature not saved": `
(AI settings, no connection)
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen dimmed
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen dimmed
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen dimmed
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen dimmed
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen dimmed
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen dimmed
Dallas Plant 02 · seen by Managers and Admins
(recordings, dimmed)
> PATCH /api/sites/s-1/ai/features {"feature":"ask_hum","on":false}
`,
  "AI settings, turned off": `
[Back to Manage]
# AI settings
AI is off for this site
Every feature works with AI off. People can enter close-out fields by hand.
AI turned off at this site.
# Provider
AI at this site
[AI at this site]
Provider in use, None, Customer data is never used for model training.
Provider setup is on the web. Open Hum in a browser to choose or change the provider.
# Features
Structured close-out
31 of 40 drafted fields confirmed unchanged · 78%
Last 28 days · 6 edited · 3 cleared
[Structured close-out] dimmed
Ask Hum
[Ask Hum] dimmed
Triage suggestions
[Triage suggestions] dimmed
PM drafts
[PM drafts] dimmed
PM interval proposals
4 of 6 proposals approved unchanged · 67%
Last 28 days · 2 dismissed
[PM interval proposals] dimmed
Week drafts
[Week drafts] dimmed
Purchase suggestions
[Purchase suggestions] dimmed
Nameplate reading
[Nameplate reading] dimmed
Import matching
Sends nothing while AI is off at this site. When on, it sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] dimmed
Report drafts
[Report drafts] dimmed
Similar past fixes
[Similar past fixes] dimmed
Rule drafts
[Rule drafts] dimmed
First week suggestions
[First week suggestions] dimmed
Approver’s brief
[Approver’s brief] dimmed
Sends nothing while AI is off at this site. Dallas Plant 02 · seen by Managers and Admins
(recordings, 90 days)
[Save] dimmed
> POST /api/sites/s-1/ai/provider {"version":3,"mode":"off"}
`,
  "AI settings, changed by someone else": `
(AI settings, no connection)
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen dimmed
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen dimmed
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen dimmed
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen dimmed
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen dimmed
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen dimmed
Dallas Plant 02 · seen by Managers and Admins
(recordings, dimmed)
> POST /api/sites/s-1/ai/provider {"version":3,"mode":"off"}
`,
  "AI settings, new days": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
# Recording retention
[For a set time] chosen
[Keep recordings]
[Delete once the draft is confirmed]
Voice notes on work orders. The transcript stays on the record.
Days kept = 30
1 to 3650 days
[Site language, English]
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
[Save]
`,
  "AI settings, wrong days": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
# Recording retention
[For a set time] chosen
[Keep recordings]
[Delete once the draft is confirmed]
Voice notes on work orders. The transcript stays on the record.
Days kept = 0
Enter whole days from 1 to 3650.
[Site language, English]
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
[Save]
`,
  "AI settings, days saved": `
(AI settings, an Admin)
[Report drafts] chosen
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen
Dallas Plant 02 · seen by Managers and Admins
# Recording retention
[For a set time] chosen
[Keep recordings]
[Delete once the draft is confirmed]
Voice notes on work orders. The transcript stays on the record.
Days kept = 30
1 to 3650 days
[Site language, English]
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
[Save] dimmed
Recording settings saved for Dallas Plant 02.
> PATCH /api/sites/s-1 {"recording_keep_days":30}
`,
  "AI settings, days not saved": `
(AI settings, no connection)
Import matching
Sends column names Hum recognises and their place in the files, choices from Hum’s list such as statuses and units, the shape of codes, numbers and dates with their letters and digits hidden, the kinds of record Hum can import, the names of Hum’s fields, the names of other maintenance systems a file may come from, the names of Hum’s own asset types, words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names, and the units and schedules Hum knows.
[Import matching] chosen dimmed
Report drafts
Sends the words typed for the chart, what was asked earlier about it, the chart’s settings, answers to Hum’s questions, the measures Hum offers, names of the site’s equipment types, and the site’s language.
[Report drafts] chosen dimmed
Similar past fixes
Sends the number of earlier work orders, how many share a cause, how many share a remedy, how many share a part, how many are on the same asset, and their usual time.
[Similar past fixes] chosen dimmed
Rule drafts
Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.
[Rule drafts] chosen dimmed
First week suggestions
Sends which setup step is next, that step’s counts, and counts of unlabelled assets or switched-off PMs, critical ones separately.
[First week suggestions] chosen dimmed
Approver’s brief
Sends the work type, any action word Hum recognises at the start of the title, and fault words it recognises in the description.
[Approver’s brief] chosen dimmed
Dallas Plant 02 · seen by Managers and Admins
# Recording retention
[For a set time] chosen dimmed
[Keep recordings] dimmed
[Delete once the draft is confirmed] dimmed
Voice notes on work orders. The transcript stays on the record.
Days kept = 30 dimmed
1 to 3650 days
[Site language, English] dimmed
Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.
[Save] dimmed
> PATCH /api/sites/s-1 {"recording_keep_days":30}
`,
  "AI settings, site language": `
Site language
[Nederlands (Dutch)]
[English] chosen
[Français (French)]
[Deutsch (German)]
[Italiano (Italian)]
[Polski (Polish)]
[Português (Portuguese)]
[Español (Spanish)]
`,
  "AI features, for a Manager": `
(AI settings, a Manager)
`,
  "AI features, for a Manager, off": `
(AI settings, a Manager)
`,
  "AI features, for a Manager, loading": `
(AI settings, a Manager)
`,
  "AI features, for a Manager, not loaded": `
(AI settings, a Manager)
`,
  "AI features, for a Manager, no signal": `
[Back to Manage]
# AI settings
No connection
Connect to load AI settings.
`,
  "Labour and cost": `
(Labour, down to other categories)
(Labour, from the categories down)
`,
  "Labour and cost, reader": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD] dimmed
[Default guest rate, Not set] dimmed
Find a person = (Find a person)
# Labour rates
[Luis Ortega, 52.00 USD from Mon 4 Jan 2027] dimmed
[Priya Natarajan, 42.00 USD] dimmed
[Riverside Electrical, Guest · contractor · 0.00 USD] dimmed
# Time categories
[Normal, × 1 · Default] dimmed
[Overtime, × 1.5] dimmed
[Call-out, × 2 · Retired] dimmed
# Time sheets
[Export time sheets]
`,
  "Labour and cost, reader, nothing opens": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD] dimmed
[Default guest rate, Not set] dimmed
Find a person = (Find a person)
# Labour rates
[Luis Ortega, 52.00 USD from Mon 4 Jan 2027] dimmed
[Priya Natarajan, 42.00 USD] dimmed
[Riverside Electrical, Guest · contractor · 0.00 USD] dimmed
# Time categories
[Normal, × 1 · Default] dimmed
[Overtime, × 1.5] dimmed
[Call-out, × 2 · Retired] dimmed
# Time sheets
[Export time sheets]
`,
  "Labour and cost, everyone sees it": `
(Labour, down to other categories)
[Equipment hire]
[Permits, Retired]
[Add category]
# Who sees labour money
[Everyone who can read this site]
Site readers can see labour cost. Rates and time sheet exports are limited to Managers and Admins.
# Time sheets
[Export time sheets]
`,
  "Labour and cost, nobody yet": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, Not set]
[Default guest rate, Not set]
# Labour rates
[There are no people or guests listed at this site.] dimmed
(the time categories)
(Labour, from the categories down)
`,
  "Labour and cost, one found": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD]
[Default guest rate, Not set]
Find a person = luis
[Clear search]
# Labour rates
[Luis Ortega, 52.00 USD from Mon 4 Jan 2027]
(the time categories)
(Labour, from the categories down)
`,
  "Labour and cost, nobody found": `
[Back to Manage]
# Labour and cost
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD]
[Default guest rate, Not set]
Find a person = zz
[Clear search]
# Labour rates
[No matching people] dimmed
(the time categories)
(Labour, from the categories down)
`,
  "Labour and cost, loading": `
[Back to Manage]
# Labour and cost
Loading…
`,
  "Labour and cost, not loaded": `
[Back to Manage]
# Labour and cost
Hum couldn’t complete the request. Try again.
[Try again]
`,
  "Labour and cost, no answer": `
(Labour, no connection)
[Try again]
`,
  "Labour and cost, no signal": `
(Labour, no connection)
`,
  "Labour and cost, signal lost": `
(Labour, no connection)
# Dallas Plant 02 · USD
[Site default rate, 42.00 USD]
[Default guest rate, Not set]
Find a person = (Find a person)
# Labour rates
[Luis Ortega, 52.00 USD from Mon 4 Jan 2027]
[Priya Natarajan, 42.00 USD]
[Riverside Electrical, Guest · contractor · No rate]
(the time categories)
[Equipment hire]
[Permits, Retired]
[Add category]
# Who sees labour money
[Managers and Admins only]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
# Time sheets
[Export time sheets, Connect to Hum to export] dimmed
`,
  "Labour and cost, role changed": `
[Back to Manage]
# Labour and cost
Labour and cost is unavailable with your current access at this site.
`,
  "Labour and cost, other costs loading": `
(Labour, down to other categories)
[Loading…] dimmed
# Who sees labour money
[Managers and Admins only]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
# Time sheets
[Export time sheets]
`,
  "Labour and cost, other costs not loaded": `
(Labour, down to other categories)
[Hum couldn’t complete the request. Try again., Try again]
# Who sees labour money
[Managers and Admins only]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
# Time sheets
[Export time sheets]
`,
  "Labour and cost, other costs with no answer": `
(Labour, down to other categories)
[No connection. Connect to Hum to load settings, save changes or export., Try again]
# Who sees labour money
[Managers and Admins only]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
# Time sheets
[Export time sheets]
`,
  "A person's rate": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 48.50
(the rate's foot)
`,
  "The site's default rate": `
[Back to Manage]
# Labour and cost
Site default rate
Rate per hour = 42.00
(the rate's foot)
`,
  "The guests' default rate": `
[Back to Manage]
# Labour and cost
Default guest rate
Rate per hour = (Use default rate)
(the rate's foot)
`,
  "A person's rate, its day": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 48.50
[Applies from, Wed 9 Dec 2026]
<calendar>
Costs already recorded never change. Pick today or a later date in the site’s time zone.
[Save rate]
[Cancel]
`,
  "A person's rate, its day, Android": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 48.50
(the rate's foot)
`,
  "A person's rate, a wrong one": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = lots
Enter an hourly rate with up to two decimal places.
(the rate's foot)
`,
  "A person's rate, saved": `
(Labour, down to other categories)
(Labour, from the categories down)
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":"50","from":"2026-12-09"}
`,
  "A person's rate, back to the default": `
(Labour, down to other categories)
(Labour, from the categories down)
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":null,"from":"2026-12-09"}
`,
  "A person's rate, being saved": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 50 dimmed
[Applies from, Wed 9 Dec 2026] dimmed
Costs already recorded never change. Pick today or a later date in the site’s time zone.
[Saving…] dimmed
[Cancel]
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":"50","from":"2026-12-09"}
`,
  "A person's rate, refused": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 50
Choose today or a later date in the site’s time zone.
(the rate's foot)
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":"50","from":"2026-12-09"}
`,
  "A person's rate, no answer": `
[Back to Manage]
# Labour and cost
Luis Ortega
Rate per hour = 50
No connection. Connect to Hum to load settings, save changes or export.
(the rate's foot)
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":"50","from":"2026-12-09"}
`,
  "A person's rate, role changed": `
[Back to Manage]
# Labour and cost
Labour and cost is unavailable with your current access at this site.
> POST /api/sites/s-1/labour-rates {"target":{"kind":"person","person_id":"00000000-0000-4000-8000-000000000002"},"rate":"50","from":"2026-12-09"}
`,
  "A person's rate, no signal": `
(Labour, no connection)
Luis Ortega
Rate per hour = 48.50
[Applies from, Wed 9 Dec 2026]
Costs already recorded never change. Pick today or a later date in the site’s time zone.
[Save rate] dimmed
[Cancel]
`,
  "A person's rate, cancelled": `
(Labour, down to other categories)
(Labour, from the categories down)
`,
  "A time category": `
[Back to Manage]
# Labour and cost
Edit Overtime
Category name = Overtime
Multiplier = 1.5
# Status
[Available] chosen
[Retired, Not offered for new entries. Entries that already use it keep it.]
[Save]
[Cancel]
`,
  "A time category, saved": `
(Labour, down to other categories)
(Labour, from the categories down)
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, retired": `
(Labour, down to other categories)
(Labour, from the categories down)
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Overtime","multiplier":"1.5","retired":true},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, no name": `
[Back to Manage]
# Labour and cost
Edit
Category name =
Multiplier = 1.5
# Status
[Available] chosen
[Retired, Not offered for new entries. Entries that already use it keep it.]
Enter a category name of up to 120 characters. Time multipliers must be above 0 and at most 10, with up to two decimal places.
[Save]
[Cancel]
`,
  "A time category, same name": `
(the category Sunday)
A category already uses that name. Pick a different name.
[Save]
[Cancel]
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, no answer": `
(the category Sunday)
No connection. Connect to Hum to load settings, save changes or export.
[Save]
[Cancel]
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, changed by someone else": `
(the category Sunday)
These settings changed while you were editing. Reload the saved settings and reopen the edit.
[Reload settings]
[Save] dimmed
[Cancel]
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, reloaded": `
(the category Sunday)
These settings changed while you were editing. Reload the saved settings and reopen the edit.
[Reload settings]
[Save] dimmed
[Cancel]
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, role changed": `
[Back to Manage]
# Labour and cost
Labour and cost is unavailable with your current access at this site.
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":false,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Sunday","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "A time category, no signal": `
(Labour, no connection)
Edit Overtime
Category name = Overtime
Multiplier = 1.5
# Status
[Available] chosen
[Retired, Not offered for new entries. Entries that already use it keep it.]
[Save] dimmed
[Cancel]
`,
  "The time category that stays": `
[Back to Manage]
# Labour and cost
Edit Normal
Category name = Normal
Multiplier = 1
Normal is the default time category and always stays available.
[Save]
[Cancel]
`,
  "A new time category": `
[Back to Manage]
# Labour and cost
Add category
Category name = ()
Multiplier = 1
[Save]
[Cancel]
`,
  "Another cost": `
[Back to Manage]
# Labour and cost
Edit Equipment hire
Category name = Equipment hire
# Status
[Available] chosen
[Retired, Not offered for new entries. Entries that already use it keep it.]
[Save]
[Cancel]
`,
  "Another cost, saved": `
(Labour, down to other categories)
(Labour, from the categories down)
> PUT /api/sites/s-1/other-cost-categories {"version":1,"categories":[{"key":"equipment_hire","name":"Hired machines","retired":false},{"key":"permit","name":"Permits","retired":true}]}
`,
  "A new other cost": `
[Back to Manage]
# Labour and cost
Add category
Category name = ()
[Save]
[Cancel]
`,
  "Who sees labour money": `
[Back to Manage]
# Labour and cost
Who sees labour money
# Open labour cost to everyone who can read this site
[Managers and Admins only] chosen
[Everyone who can read this site]
Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.
[Save]
[Cancel]
`,
  "Who sees labour money, saved": `
(Labour, down to other categories)
(Labour, from the categories down)
> PUT /api/sites/s-1/labour {"version":2,"labour_cost_open":true,"categories":[{"key":"normal","name":"Normal","multiplier":"1","retired":false},{"key":"overtime","name":"Overtime","multiplier":"1.5","retired":false},{"key":"callout","name":"Call-out","multiplier":"2","retired":true}]}
`,
  "Time sheets": `
(the time sheet's people)
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, for a reader": `
(the time sheet's people)
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, one person's, shared": `
[Back to Manage]
# Labour and cost
# People
[Everyone at Dallas Plant 02 (3)]
[Luis Ortega] chosen
[Priya Natarajan]
[Riverside Electrical, Guest · contractor]
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
> share hum-time-sheet-2026-12-01-2026-12-09.csv "day\\r\\n9 Dec\\r\\n"
`,
  "Time sheets, being made": `
(the time sheet's people)
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Preparing…] dimmed
[Cancel]
`,
  "Time sheets, nothing in them": `
(the time sheet's people)
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
There are no finished time entries for this scope. Change the people or dates and try again.
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, a wrong period": `
(the time sheet's people)
[From, Sun 20 Dec 2026]
<calendar>
[Through, Wed 9 Dec 2026]
Choose a valid start and end date no more than 366 days apart.
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, a wrong period, Android": `
(the time sheet's people)
[From, Sun 20 Dec 2026]
[Through, Wed 9 Dec 2026]
Choose a valid start and end date no more than 366 days apart.
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, no answer": `
(the time sheet's people)
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
No connection. Connect to Hum to load settings, save changes or export.
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV]
[Cancel]
`,
  "Time sheets, no signal": `
(Labour, no connection)
# People
[Everyone at Dallas Plant 02 (3)] chosen
[Luis Ortega]
[Priya Natarajan]
[Riverside Electrical, Guest · contractor]
[From, Tue 1 Dec 2026]
[Through, Wed 9 Dec 2026]
CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.
[Share CSV] dimmed
[Cancel]
`,
  "Time sheets, role changed": `
[Back to Manage]
# Labour and cost
Labour and cost is unavailable with your current access at this site.
`,
};
