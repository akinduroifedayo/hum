# Hum

Hum is a maintenance management system (CMMS): it records the equipment a company runs and the work done to keep it running. This glossary fixes the words the product, the spec and the team use.

## Language

### Requests and work orders

**Request**:
A report from anyone that something needs attention. It is its own record, not a work order.
_Avoid_: Ticket, work request, call

**Triage**:
A planner's decision on a request: approve it into a new work order, merge it into an existing one, or reject it with a reason the requester sees.

**Request state**:
What the requester sees on their request: Sent (waiting for triage), Approved (a work order was made from it), Merged (added to an existing work order or request), or Rejected (with the reason). Separate from a work order's status.
_Avoid_: Open, pending, closed (for requests)

**Work order**:
One job of maintenance work on one asset or location, with its own history, people, time and parts.
_Avoid_: Job (in the product), task, WO in user-facing text

**On-the-spot work order**:
A Breakdown or Safety work order that a technician creates and starts in one move, skipping triage. It is always flagged as unplanned.

**Follow-up work order**:
A new work order raised from inside another and linked to it, for extra work found during the job.
_Avoid_: Sub-task, child job

**Work type**:
One of a fixed set that every work order carries: Breakdown, Corrective, Preventive, Inspection, Safety, Improvement. Companies add their own sub-types beneath each.
_Avoid_: Category

**Work mix**:
The distribution by work type of distinct jobs with labour or a completion in the selected period, and of labour hours worked in that period. Each share has its own total.
_Avoid_: Schedule compliance

**Status**:
Where a work order is in its life: Requested, To plan, Planned, Scheduled, In progress, On hold, Complete, Closed, Cancelled. Each change of status keeps its own date.

**To plan**:
The status of a work order that triage has accepted and a planner has not yet planned. It was named Approved until 2026-12-24.
_Avoid_: Approved (for a work order's status; that word is for a request's state and for an approval)

**Cancelled**:
A work order stopped for good before Complete, with a reason. It is locked, kept, and no longer open. Skipping a PM cycle cancels its work order.
_Avoid_: Stage, state

**Readiness**:
Whether a work order can start, judged separately from its status. A work order is Ready when every readiness check that applies to it is met.
_Avoid_: "Parts ready" as a status

**Readiness check**:
One condition for starting: parts kitted, machine available, permit or lockout in place, tools or contractor booked. Each is switched on only for work orders that need it. Non-stock items count under parts kitted; bought services count under tools or contractor booked.

**On hold**:
Work is paused for a stated reason, before or after it has started. Time on hold is counted separately from working time.

**Hold reason**:
The required reason a work order is on hold, picked from a list that ships with defaults and that an admin can change.

**Complete**:
The technician has finished and recorded the work. Still editable until Closed.
_Avoid_: Done, finished

**Closed**:
A supervisor has reviewed a Complete work order, or its work type closes automatically. Closed work orders are locked.

**Reopen**:
A supervisor unlocking a Closed work order to correct it, with a reason kept in its history.

**Close-out**:
What a technician records to mark a work order Complete. For Breakdown and Corrective work: problem, cause, remedy, time worked and parts used.

**Problem, cause, remedy**:
The three parts of a failure record: what failed, why, and what was done.
_Avoid_: Failure code (alone), notes

**Temporary fix**:
A repair intended to last only until further work is done. The original work order can be complete while the lasting repair is still outstanding.
_Avoid_: Incomplete work order

**Cause unknown**:
An explicit statement that the person recording the repair could not establish the cause. An empty answer gives no such information.
_Avoid_: Other

**Checklist**:
Steps on a work order (pass or fail, a reading with limits, or a note), grouped in sections. Any step can be required.
_Avoid_: Procedure (for the checklist itself), form

**Checklist template**:
A checklist a Planner saved at a site for reuse. Applying it copies it into a work order; later changes to the template do not change that copy.
_Avoid_: Library item, master checklist

**Sign-off**:
The confirmation by the person who completed a checklist that these are the results they recorded. Hum records their name and the time.
_Avoid_: Signature, approval (for a checklist)

### Priority and planning

**Criticality**:
How much an asset matters to the operation, as a level from A to D set by its criticality score.

**Urgency**:
How soon a particular problem needs attention, set on the request or work order: Emergency, High, Normal or Low.

**Priority**:
A level from 1 to 4 with a target finish time, read from the site's priority table of criticality against urgency. A planner can override it with a reason.

**Lead**:
The one technician accountable for a work order. Others may be assigned alongside. Not the same as the Team lead role.
_Avoid_: Owner, assignee (singular)

**Crew**:
A named group of technicians that work can be assigned to.
_Avoid_: Team (reserved for a site's whole maintenance team)

**Shift**:
A named working period on a day. Work orders are scheduled to a day and shift, not to the minute.

**Capacity**:
The hours a crew or shift has available, shown against the hours planned into it.

**Backlog**:
Count To plan and Planned work orders and Scheduled orders missing a day or shift. Exclude all other statuses. Count each order once.

**Planned crew size**:
How many people a work order needs, as a whole number a planner enters. It doesn't depend on who is assigned.

**Labour hours**:
A work order's estimated duration times its planned crew size, or the hours a planner sets instead. Without either it is a missing estimate, never zero. Not the same as time worked or capacity.

**Pre-start estimate**:
The last estimate of total labour hours before work first began on a job. Later revisions leave this value intact.
_Avoid_: Latest estimate

**Estimated cost**:
One figure for what a whole work order is expected to cost, typed by a person who may edit its estimate. Everyone who can open the work order sees it. Hum may suggest the cost of the reserved parts, and never works a labour rate or a labour cost into it. Without a figure there is none, never zero.

**Unlocked week**:
A week whose schedule has not been locked. Break-in work and schedule compliance are not counted.

**Locked week**:
A week's plan the planner has frozen so results can be measured against it. Changes after locking are allowed and recorded.

**Schedule compliance**:
The share of a locked week's planned work that was actually completed in that week.

**Break-in work**:
Work done in a locked week that was not in its plan.
_Avoid_: Unplanned work (which means Breakdown and on-the-spot work orders)

**Draft week**:
A week's schedule proposed by Hum for the planner to edit and accept. Nothing is scheduled until the planner accepts it.

### Preventive maintenance

**PM**:
A preventive maintenance plan: the tasks, the parts and the trigger that makes it come due. An asset PM belongs to one asset; a route belongs to a location. A PM never has more than one open work order. On a fixed PM, a cycle that falls due while the last work order is still open is recorded as overdue instead of creating another, unless the asset is paused, in which case it is recorded as paused.
_Avoid_: Schedule (alone), recurring work order

**Route**:
A PM that belongs to a location and walks many assets in order, with one work order and a checkpoint for each asset. Compliance is scored per checkpoint. Time trigger only in V1.
_Avoid_: Round, tour

**Trigger**:
What makes a PM come due: a time interval, a meter reading, or whichever comes first.

**Condition trigger**:
An automation rule that raises a work order when a reading crosses a limit, whether a person typed the reading, took it on a route or a sensor sent it. It is not a PM.

**Meter**:
A running count on an asset, such as run-hours or cycles, fed by typed, scanned, route or sensor readings.

**Fixed schedule**:
When a cycle ends, the trigger's start point moves on by exactly one interval, whenever the work was done. On a whichever-comes-first PM this applies to the governing trigger; the other restarts from where the cycle ended. The default for new PMs.

**Floating schedule**:
The next due point counts from the last completion: its date for a time trigger, the meter reading at completion for a meter trigger. After a skip it counts from the skipped cycle's due point or the skip itself, whichever is later.

**Due point**:
A trigger's start point plus one interval: a date for time, a reading for a meter.

**Governing trigger**:
On a whichever-comes-first PM, the trigger further through its interval when a cycle ends. A tie goes to time.

**Lead time**:
How far ahead of the due point a PM's work order is created: days for a time trigger, a share of the interval for a meter trigger. Always shorter than the interval.

**Tolerance window**:
The period on each side of a due point within which a PM counts as on time. Default 10% of the interval each side. A time trigger of 7 days or longer gets at least one day each side, unless the share is 0%. Before it is early, after it is late.

**Skipped**:
A PM cycle a team lead, planner or supervisor chose not to do, with a reason. It counts as missed. Cancelling a PM work order skips its cycle.

**Overdue**:
A cycle of a fixed PM whose due point arrived while the previous work order was still open, so no work order was made for it. Recorded once per cycle. It counts as missed. A work order finished after its own window is late, not overdue. One still open when its window passes counts as late from then, once, while each later due point is overdue. A floating PM is never overdue.

**Paused**:
A PM cycle that fell due while its asset was Out of service or In storage. No work order is made and it is left out of PM compliance. Paused wins over overdue and over Switched off. A cycle already late stays late while its work order is open when its asset is then taken Out of service or put In storage, and so does a route stop left out after its window passed. A cycle that already has a work order is also recorded as paused when the planner skips it because the asset is not in service, when the asset is Retired, or when Hum cancels a route's work order because every asset on it is paused, even if it was already late.

**Switched off**:
A PM that a planner, supervisor, manager or admin turned off by hand, with a reason. It makes no work orders, and its cycles are left out of PM compliance but listed beside it with who, when and why. Paused comes from the asset's state; Switched off comes from a person, except on imported PMs and on copies of an asset type's default PMs, which Hum starts Switched off until someone with the PM build role switches each on.

**Open (PM work order)**:
Not yet Complete and not Cancelled.

**PM compliance**:
The share of due PM cycles completed inside their tolerance window. Early, late, skipped and overdue cycles do not count as on time; paused and switched-off cycles are left out. A work order still open when its window passes counts as due and late from then, once; completing it later does not count the cycle again. A route counts each stop against its own asset, by the day it was done, and while the work order is open past its window only stops not yet done count late. A cycle counts for the crew that was the PM's default when it fell due.

**Preventive coverage**:
How many of the machines In service now have an active PM or an active route stopping at them. Each machine counts once however many cover it. A PM that is paused, switched off or ended does not cover. Machines In storage or Out of service are listed apart, outside the count, and Retired ones are left out. It says nothing about whether work was on time; that is PM compliance.

**Coverage exception**:
A Supervisor's reason for leaving a machine without preventive coverage, kept with their name and the time until someone withdraws it. The machine stays in the count and is not covered. If it gains cover, it counts as covered.

**Out of service**:
An asset state that pauses its PMs until the asset returns to In service. In storage pauses them too.

### Reports and targets

**Home layout**:
A named arrangement of widgets on Home. The starting layout is the one a person opens with. Choosing a different starting layout is separate from arranging widgets for a phone.

**Insight**:
An optional observation about a change in permitted data. Dismissing it leaves the records and mandatory warnings visible.

**Ask Hum**:
The conversation a person opens to ask about Hum data. Its scope identifies the site, source, period and filters the question covers.

**Handover**:
One person's private summary of a report for the next shift. Its summary lines each show a figure from the report, checked again every time it opens. Its commentary and any note beside a line are the person's own words, which Hum doesn't check against the report.

**Target**:
One value an Admin sets for one report number at one site, such as "PM compliance at least 95%". Hum fixes the direction, at least or at most. A downtime or cost target is entered as a rate, hours a week or an amount a month. A target belongs to the whole site's number, so a number for part of the site, such as one line or one asset, shows none. Say "metric target" where it could be mistaken for a priority's target finish time.
_Avoid_: Goal, KPI, threshold, benchmark

**Scaled target**:
A downtime or cost target worked out for the date range on screen: one seventh of the weekly target for each day, or each day's share of its calendar month's target. It is the value the screen shows and judges against.

**On target**:
The state of a number that has a target and meets it. A number that has a target and fails it is Off target, which a screen may word as "Below target" or "Over target".

**No target set**:
The state of a whole-site number that could take a target when no Admin has set one. Hum never marks such a number good or bad.

**Time to repair**:
The average full duration of recorded stops restored in the selected period after merging overlaps on each machine. Includes stops without a failure.
_Avoid_: Failure restoration time, labour time

**Time between stops**:
The mean calendar gap from restart to the next stop on the same asset for complete gaps ending in the period.
_Avoid_: Measured MTBF, runtime

### Sync

**Sync state**:
Where a record stands between the device and the server. One of the five below. The states that need attention are always visible: Saved on device, Queued, Uploading and Needs review. Synced never shows as an indicator in a header. Having no connection is always visible too; it is the state of the device, not a sync state.

**Saved on device**:
The entry is safely stored on the phone or browser and has not been sent yet.

**Queued**:
Waiting to be sent when there is a connection.

**Uploading**:
Being sent now.

**Synced**:
Confirmed on the server.

**Needs review**:
The same field of the same record was changed to two different values from the same starting value, by anyone, including one person on two devices. A person must choose in the Conflict Inbox. It also covers a change the server could not accept (for example a value that is not valid, or a field the person may not change): the device keeps showing what the person entered, marked Needs review, until a person deals with it.

**Conflict Inbox**:
Where clashing edits wait for a person to keep one, the other, or enter a corrected value. Nothing is overwritten silently. Meter readings and other add-only entries never appear here. Outside agents' proposals wait here too, in the Agent proposals tab, for a person who could make the change to confirm, edit or reject.

**Late entry**:
An offline entry that arrived after its work order was Closed, Cancelled or marked Complete by someone else, after its asset was Retired, or after the author's guest access ended. It is kept and waits in the review queue; stock and meter readings are updated at once.

**Technical document**:
A file that describes equipment: an assembly drawing, manual, wiring diagram, parts list or data sheet. Attached to an asset, an asset type, a location or a part.
_Avoid_: Attachment (too vague), drawing (only one kind)

**Work instruction**:
Step-by-step directions for doing a job, attached to a PM or a work order. A work order keeps the version it was issued with.
_Avoid_: SOP, procedure document

**Safety procedure**:
A work instruction marked as safety, such as lockout. It needs a supervisor's approval before it shows on work, and AI never changes it. A PM drafted by AI can link one that another PM owns, word for word.

**Review queue**:
Where late entries wait for a supervisor to accept them or reject them with a reason. Accepting one on a Closed work order is recorded as a reopen.

### Assets and downtime

**Equipment flag**:
A note from someone on the floor that equipment exists with no record in Hum: a name, a location, and an optional photo and note. It is not an asset. A person who may add assets turns it into one or dismisses it with a reason.
_Avoid_: Draft asset, pending asset, asset request

**Downtime**:
A recorded interval between an asset stopping and restarting, or an ongoing stop. A work order can be linked, but it is optional. It is planned, unplanned or unknown, and its start can be marked as not exactly known.
_Avoid_: Job duration

**Stop reason**:
Why a machine stopped, picked from the site's own list. A stop keeps the words the reason had when it was recorded. Unknown reason means someone said nobody knows, and differs from no reason recorded. A reason never says whether the machine failed.
_Avoid_: Failure code, downtime code

**Equipment failure**:
A confirmed loss of the asset’s own intended function. An upstream stoppage alone does not establish failure. Only a person's answer to "Did this machine fail?" confirms one, never that the stop was unplanned, its reason, a fault, a spare or a repair.

**Disputed failure**:
An outage that one person recorded as a failure of the machine and another didn't. A Supervisor's correction settles it. Two corrections that disagree, each made without the other in view, leave it disputed until they agree or one is made knowing of the other. It is never a confirmed failure, nor a No.

**Scheduled time lost**:
The portion of recorded downtime that overlaps the asset’s scheduled operating time.

**Measured mean time between failures**:
Verified operating hours divided by confirmed failure episodes for the same asset and period.
_Avoid_: Time between stops

**Time to restore after failure**:
The average elapsed duration of completed failure stops restored in the selected period.
_Avoid_: Labour hours

**Signal gap**:
A period when expected machine evidence is unavailable or unreliable.
_Avoid_: Confirmed stop, confirmed uptime

**Machine signal**:
An observed state, fault code, counter or condition value associated with a machine and an observation time.
_Avoid_: Machine command

**Parts wait**:
Time a job spends on hold for parts. A wait can occur while stock is on hand, for example when it is reserved for another job.
_Avoid_: Stockout duration

### Parts and purchasing

**Part**:
A stocked item used in maintenance, with counts in one or more bins.
_Avoid_: Item, material, SKU

**Stock unit**:
The unit in which a part is counted and issued, such as one filter.

**Vendor pack**:
A quantity a vendor sells as one unit, such as a box of 12 filters.

**Storeroom**:
A place at a site where parts are kept, such as a main store, a line-side cabinet or a van.
_Avoid_: Warehouse, stockroom

**Bin**:
A named spot inside a storeroom with its own count of a part.

**On hand**:
How many of a part are physically in a bin.

**Reserved**:
How many of a part are held for work orders that have not taken them yet. A reservation never takes more than is available when it is made.

**Shortage**:
The part of a work order's need that could not be reserved because nothing was available.

**Available**:
On hand minus reserved.

**On order**:
The outstanding quantity on purchase orders, including expected replacements. Requests awaiting approval are excluded.

**Issue**:
Taking a part out of stock and charging it to a work order, or to an asset or cost centre with a reason.

**Return**:
Putting an unused issued part back into stock.

**Kit**:
The parts for one work order, picked to a staging spot and marked ready. Picked parts belong to that kit only.

**Pick list**:
The list of reserved parts and bins a storekeeper picks to make a kit.

**Minimum and maximum**:
The available stock level below which a part needs replenishing and the target level for that part in the storeroom.
_Avoid_: Reorder point (alone)

**Purchase request**:
A request to buy parts, non-stock items or services, waiting for approval.
_Avoid_: Requisition

**Purchase order**:
An approved order to one vendor. It can be received in parts.

**Receipt**:
A record of goods accepted against a purchase order. Damaged units refused and extras awaiting a decision are excluded.

**Opening stock**:
The initial quantity of a part and its value when a site starts keeping stock records in Hum.

**Non-stock item**:
Something bought straight to a work order that never enters a storeroom. Until received, it keeps the parts kitted check unmet.

**Stock ledger**:
The one place Hum changes a part's on hand and its value at a site. Issues, returns, receipts, transfers, counts, opening stock and released spares all post through it, so every change is costed and checked the same way.
_Avoid_: Inventory engine, stock service

**Cost variance**:
The cost difference recorded on a part when units issued below zero are later received at another price, or when a cycle count finds more or fewer than the books show.

**Pending charge**:
The cost of a late parts issue waiting in the review queue. It counts in the books until accepted or re-charged.

**Cycle count**:
A small, scheduled count of some parts, done on a phone.

**Adjustment**:
A correction to a count, with a reason and a name.

**Transfer**:
Moving stock between storerooms or sites, in transit until received.

**Spare parts list**:
The parts that fit an asset.
_Avoid_: BOM

**Serialised part**:
A part tracked one by one by serial number, including through repair.

**Stock release**:
The step that makes a repaired spare available again after it passes inspection.

**Vendor**:
A company parts or services are bought from.
_Avoid_: Supplier

### Assets, roles and sites

**Location**:
A place where assets sit, such as a site, area or line. Locations nest to any depth.
_Avoid_: Functional location

**Asset**:
A physical thing that is maintained. It sits in a location and can have child assets and components.
_Avoid_: Equipment, machine (as the general word)

**Component**:
A child asset inside another asset, such as a motor on a conveyor.

**Failed component**:
The part of the machine identified as having failed. It can be recorded by name even when it has no individual asset record.
_Avoid_: Part issued

**Asset type**:
A kind of asset, such as Motor or Pump, with its own fields, default PMs, spare parts list and default criticality answers.

**Asset state**:
In service, Out of service, In storage or Retired.

**Retired**:
An asset that has left use for good. Its record is read-only and is never deleted.

**Criticality score**:
The answers to four questions (safety, production, quality, repair cost), each 1 to 5, that set an asset's criticality level from A to D. The highest single answer sets the level: 5 is A, 4 is B, 3 is C, 1 or 2 is D.

**Role**:
A named set of things a person may do. Hum ships nine: Requester, Viewer, Technician, Team lead, Planner, Storekeeper, Supervisor, Manager, Admin. An admin can copy and change them.

**Viewer**:
A role that can read everything at a site, except labour rates and labour cost, and change nothing. Free on every plan.

**Team lead**:
The role of a technician who also runs a crew. Not the same as the lead on a work order.

**Requester**:
Anyone who reports a problem. No account is needed.

**Guest**:
A contractor with a login limited to the work orders assigned to them, for a limited time. A kind of login, not a role.

**Organisation**:
The company using Hum. It has one or more sites.
_Avoid_: Tenant, account

**Site**:
One plant or facility, with its own assets, storerooms, crews, shifts, time zone and currency.

**Site group**:
A named set of sites used for reports and access.
_Avoid_: Region (as a fixed level)

**Audit trail**:
The record of every change: who, when, and the value before and after.

### AI

**Proposal**:
A change drafted by Hum's AI, an agent or an integration that does nothing until a person confirms it.
_Avoid_: Suggestion (for something that will change a record), auto-fill

**Confirm**:
A person accepting a proposal, with or without edits. The person, not the AI, is recorded as making the change.

**Source**:
A record, manual page or reading that an AI answer links to as its support.

**Agent**:
An outside AI program connected through the API or MCP server, acting as a named user or service account with a role. Its changes are proposals unless an admin has granted it direct writes.

**Direct-write grant**:
An admin's recorded permission for one named agent or integration to make one kind of change without a person confirming each time.
_Avoid_: Bot

**Service account**:
A non-person user with a role, used by an agent, an integration or a webhook.

**Integration**:
An outside program that is not AI, connected through the API with an API key. It follows the same rules as an agent.
_Avoid_: Connector (that word is for the ERP connectors)

**Machine feed**:
What one integration sends from machines at a site. An Admin at the site tests it, then turns it on. Nothing it sends changes a meter or records a stop.

**Machine signal**:
One named value in a machine feed: which machine it is from, what it means (state, fault, hours, cycles or condition) and its unit. A changed signal waits for an Admin to turn it on.

**Machine event**:
One value a machine feed sent, with when it happened and when it reached Hum. Hum accepts it, holds it when in doubt, or rejects it, by the signal's setup when it arrives. What it counts as in the history is its evidence.

**Evidence** (of a machine event):
What a machine event shows, read with the setup an Admin had approved for the time it happened. Its sender can be told that an event was accepted though it is no evidence: it is not eligible when no approved setup is known for its time, or when it came more than 7 days late.

**Live event**, **late event**:
A machine event that is good evidence is live when it reached Hum within 5 minutes of happening, and nothing newer had come from its signal. Any other is late: it repairs the history and never starts an action.

**Heartbeat**:
What a machine feed's sender sends to show that it is there, apart from anything a machine says. An Admin sets the longest time between two. A feed with current heartbeats and no events is quiet, not lost, and one with no heartbeat expected is unknown.
_Avoid_: Ping, machine status

**Feed coverage**:
The time for which Hum has evidence that a machine feed's sender was there and sent everything. The rest is a signal gap. A gap can still be filled, once the sender has sent its late data and says so, or is lost for good. Coverage says nothing about whether a machine ran.

**API key**:
What an agent or an integration signs in with. It acts as a named user or service account, limited to that role and to the grants an admin gave it.

**Similar past fixes**:
Up to three earlier work orders most like the one a person has open, shown with what fixed them. The list is plain matching; a summary on top of it is AI.

**Approver's brief**:
The short AI summary on top of the approver's screen, with links to its sources. It decides nothing.

**First week list**:
The short list of setup steps the first Admin sees after first run, titled "Your first week". A step is done when the real thing has happened in Hum.
_Avoid_: Onboarding, wizard, tour

### Plans and licence

**Self-host**:
Running Hum on your own servers. Every feature is free.

**Cloud**:
Hum hosted by us, paid per site.

**Standard plan**:
The cloud plan with the whole product apart from the four Enterprise items.

**Enterprise plan**:
The cloud plan that adds single sign-on and provisioning, big-ERP connectors (built after V1), company-wide control and custom roles.

**User provisioning**:
People and their site roles created, changed and removed automatically from the company's identity system.

**Approval chain**:
An approval rule with two or more approvers in order. Not in Launch 1; considered after it. Enterprise on the cloud once built.

**Pushed policy**:
A setting a company-level admin sets once and locks for every site.

**Headcount band**:
The size step that sets a site's cloud price, counted in people who do the work: technicians, team leads, planners and storekeepers. A service account never counts (#552); whether an agent acting for a person counts is not decided yet.
_Avoid_: Seat, licence (for a person)

**Contributor agreement**:
What an outside contributor signs so the company may relicense their contribution.

**Condition signal**:
A live indication of how an asset is running right now: Normal, Warning (a reading is near or past a limit) or Stopped (downtime is being recorded). It is separate from the asset state.
_Avoid_: Status (for an asset), health

### Approvals

**Approval rule**:
A condition an admin switches on that makes a matching work order wait for one approver before work can start, for example by work type, estimated cost, site, or an asset or location. It has one step, with a backup. None are on by default.

**Approval**:
Where a work order stands against an approval rule, shown beside its status: Waiting for approval, Approved, Rejected or Started before approval. A work order no rule matches has none.

**Approver**:
The person an approval rule names to decide, or any one holder of the role it names.

**Backup approver**:
The person an approval rule names to decide when the approver has not.

**Started before approval**:
Recorded on work that was under way while its approval was waiting: emergency work or work done offline that began before the decision, and work that had already started when an edit reopened its approval. Emergency work is a work order with urgency Emergency, or an on-the-spot Breakdown or Safety work order.

### Notifications and comments

**Notification**:
A message telling a person that something happened to a record they are involved in. It reaches them in their notification inbox, and by push or email if they chose that. It is not an audit entry.
_Avoid_: Alert (for the record itself), ping

**Notification inbox**:
The list of a person's notifications on web and phone. It keeps every notification, whatever the person chose for push and email. Queue items waiting for the person (requests to triage, conflicts and review) show above it as counts and leave once settled. Requesters have none; see rule 1.

**Quiet hours**:
Hours when a person gets no pushes. Held pushes wait in the notification inbox. For a person in a crew, any time when none of their crews at that site is on shift counts as quiet hours too.

**Event**:
Something that happens to a record that notifications, webhooks and automation rules can respond to, such as a work order being assigned or a part falling below its minimum. A webhook can take any event except the three notices about automation rules that only people get. An automation rule cannot start from one caused by a rule, an import or a restore.
_Avoid_: Trigger (that word is for PMs and condition triggers)

**Webhook**:
A standing setup by an admin: an address outside Hum and the events to send to it. It runs as a service account and sends only what that role may see. It can be paused, and is switched off after repeated failures. One send is a webhook delivery.

**Webhook delivery**:
One send of one event to one webhook, with its result. Retries of it share one delivery ID.
_Avoid_: Delivery on its own (notifications have deliveries too)

**Webhook delivery log**:
The list of a site's webhook deliveries and their results, kept 30 days, from which an admin can send one again. Not the notification delivery log, which is kept 90 days.

**Comment**:
A note a person adds to a record's discussion. It is only ever added, never changes the record, and is never deleted; its author can edit it for a short time or withdraw it.
_Avoid_: Note (close-out has its own note), chat, message (except a message to the requester)

**Mention**:
Naming a person or crew in a comment so that they are notified.

**Message to the requester**:
A comment on a request that a Planner marks for the requester. It shows on the request's status page. Every other comment is internal.

### Labour and other cost

**Labour rate**:
What one hour of a person's work costs at a site, set by an Admin and applying from a chosen date.

**Time category**:
The kind of time logged, such as Normal, Overtime or Travel, each with a multiplier on the labour rate.

**Labour cost**:
Time worked multiplied by the labour rate and multiplier in force when the work was done. Later rate changes never rewrite it.

**Other cost**:
A one-off cost on a work order for money spent outside Hum, such as equipment hire. It is neither a part, a service nor labour.
_Avoid_: Additional cost, expense

### Automation

**Automation rule**:
A standing instruction at a site: when an event happens and the rule's conditions match, Hum takes the rule's actions. A rule fills gaps and notifies; it never changes stock, orders or statuses, and never overwrites what a person set. It is not AI. A condition trigger is one kind of automation rule.
_Avoid_: Workflow

### Import, export and restore

**Import**:
Bringing records into Hum from CSV or Excel files out of another system.
_Avoid_: Migration (marketing only), upload, sync

**Import batch**:
Everything one import created or refreshed, kept together so it can be undone.

**Column mapping**:
Which column of a file goes to which Hum field, and which of its words mean which Hum values. It can be saved and reused inside the company.
_Avoid_: Preset, import template

**Refresh**:
Updating an imported record from a newer file because nobody changed it in Hum since.
_Avoid_: Sync, overwrite

**Hum is sure, Needs a look, Can't place**:
The three groups the import review sorts Hum's proposals into.

**Not invited**:
The status of a person who came in by import and has no access, role or invitation yet. It sits beside Invited.

**Full export**:
The open, documented package of everything in a Hum, apart from keys, secrets, passwords and sign-in sessions.
_Avoid_: Backup (that word is for the self-hoster's database backup)

**Restore**:
Loading a full export into a clean install.

### Launch 2 terms

**Custom field**:
A field a company adds to work orders, requests, parts, locations, vendors, purchase orders or PMs. Asset types have their own fields; these are not called custom fields.

**Work order link**:
A link between two work orders at a site: duplicate of, holds up or waits on, or related to. A follow-up is its own kind of link.

**Extra scan code**:
A barcode or NFC tag already on an asset, location or part that opens its record when scanned, beside Hum's QR label.

**Directory-managed person**:
A person whose company directory determines their current sign-in and assignments. A local suspension can restrict this access.

**Directory group**:
A set of people in the company directory selected for rollout or assignment. A Hum site group contains sites.

**Original company policy**:
The company approval and required close-out rules attached to a job when created, including the last synced rules used by an offline phone.

**Policy difference notice**:
A comparison a Supervisor sees when work reaches Hum under a different company policy. It carries no approval authority.

**Tag transfer**:
A recorded reassignment of an extra scan code from retired equipment to its replacement at the same site. The machines retain their own identities and histories.
