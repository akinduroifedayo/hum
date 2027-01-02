# Hum M5 | Reports and Home
Product scope approved 20 December 2026. Home defaults incorporate the 21 December interview. Planning only.

The [M6.5 specification](hum-m6-5.md) updates the Reports overview, date selection, evidence coverage and contributor views. Existing Home layouts and report authoring remain in place.

## Outcome

A supervisor opens Home, sees a change, checks which jobs explain it and shares a useful view. A planner can act on a maintenance risk without losing context or silently moving other work. Start with a useful default. Keep customization in the editor. No setup or prompt is required.

**Example.** Backlog grew from 18 to 24. Line 3 went from 5 to 10. Show the two dated populations and the net changes. Do not claim a cause. If the older records are incomplete, show current jobs and disclose the gap. A supervisor can ask for priority, inspect a bar, pin it and prepare a handover.

## Shared rules

- Web, iOS and Android support viewing, filtering, comparing, inspecting, pinning and arranging. Full report authoring is web only. Use a direct route to an authorized record and preserve the return view. Support keyboard and screen readers, visible focus, text equivalents for charts and status without color. Check loading, empty, denied, stale, retry and successful states.
- Reuse the Reports, AI and metric target rules in [Hum v1](hum-v1.md). Respect plan, tenant, site and field limits. Recheck on every read, action and delivery. Invalidate revoked access across pins, links, caches, history, snapshots and AI context. Do not expose hidden inputs via totals, differences, labels or counts. A downloaded file cannot be recalled.
- Every figure explains units, dates, definition, exclusions, current filters, freshness and permitted evidence. Sum before computing ratios. Distinguish missing, restricted and zero. Use site calendars including shifts, production days, working weeks and fiscal periods. Preserve existing cross-site limits. No combined target. Show per-site results only where authorized.
- Use current targets on live reports and captured targets in snapshots. Only unmodified official measures covering the whole site qualify, including saved custom headlines. No target for parts, schedule compliance, a personal formula or a subset. Apply the existing direction, rounding, tie order and cost visibility rules. Scale downtime by calendar days and cost by each month’s covered fraction. Admin changes are audited. Each dashboard delivers settings for its own measures. Use whole counts, one decimal for hours and percentages and currency minor units for money. Round halves up once on both sides. PM targets are 1–100%, others positive. No defaults. Check No target set before No data, then On target or Off target. Rank by proportional displayed gap, scaled zero first, then metric rule 2 order for ties. Backlog has two independent upper limits.
- A new conversation starts with the current site, record, period and filters. Every follow-up in a restored thread uses its displayed original scope until the person explicitly switches. Label generated text, cite permitted sources, separate observed changes from hypotheses and decline unsupported claims. Recheck scope after a context change. Respect provider, site and feature settings, no training on customer data and existing safety rules. Never generate or paraphrase safety steps. A proposal must explain why. Recheck rights and inputs before human confirmation, retain normal approvals, audit acceptance, edits or rejection with actor and AI fields, and make unchanged acceptance rates visible to managers. No automatic operational writes. With AI off or unavailable keep manual paths usable.
- Offer Explain and optional Insights on backlog, PM and builder charts. Keep dismissible insights separate from required warnings. Record audit events when a user acts.

## Backlog and Ask Hum

### Count and inspect backlog

Show count, definition, last refresh and matching work orders. Open a record and return. Update the Backlog glossary entry to match Planner’s membership below. Test one order per status. Include To plan and Planned, plus Scheduled missing a day or shift. Exclude Requested, fully Scheduled, In progress, On hold, Complete, Closed and Cancelled. Completing the schedule removes the order on refresh. Respect permissions and distinguish zero from a failed read. Record dated membership, asset location, line, priority and grouping changes from first use for comparisons. Never backfill invented history.

### Estimate backlog labour

Allow planners to enter estimated duration and planned crew size before scheduling. Use the work order duration in hours and a positive whole planned headcount independent of current assignees. Show calculated hours, allow an override and let the planner clear it to return to automatic calculation. Inspect missing estimates. Never substitute Planner’s zero fallback for missing inputs or change its capacity calculations. Reconcile hours with the records. Let viewers choose their primary measure.

### Set and evaluate both site limits

Only admins set, change or clear each limit independently in site settings. Reject zero and negative limits with a reason. Audit actor, time and before/after values. Clearing restores “No target set”. Official precision is whole orders and one decimal place for hours. Sum unrounded labour values first and round the total half up once. Compare displayed values on web and phones. At a 150.0 hour limit, 150.04 meets and 150.05 exceeds it with complete estimates. Chart formatting cannot change the official comparison. Test 0.10 plus 149.95 as 150.1. Apply the whole-site cases below on Reports only and preserve both states when switching the primary measure. Apply the existing target rules separately. Missing estimates never prevent judging the count. For hours with a target, known hours over the limit are already off target. Otherwise, incomplete estimates mean No data for the target state, with known hours and missing count visible. An empty, successfully read backlog has zero orders and zero hours. Show the missing estimate count. An unset target takes precedence and shows “No target set”. On Home and Reports the largest proportional overrun leads among eligible warnings. For an equal percentage overrun, count leads hours.

### Filter the backlog

Combine asset, location, priority and assignee. Match lead, direct assignee and assigned crew membership, including lead-only and crew-only matches. Count multi-assignee orders once. Restore all records on clear.

### Switch visualizations

Show the same count as a headline, bars by priority or a table. Open a bar’s records. Each priority bar and grouped row is a subset even on an unfiltered dashboard. Mark these groups ineligible for site targets. Check actual display with configured limits when pinning.

### Save and reopen a personal view

Preserve primary measure, presentation, filters, sorting and columns. Reconcile both measures across views. Reopen on another device with current permissions and values.

### Pin the saved view to Home

Verify both measures on Reports and Home with matching target states across web and phone. Exercise filters and priority groups with active targets and verify no site judgement appears on subsets. Where the target would appear, show “Targets apply to the whole site” to eligible viewers with or without a configured limit. Hide this message from those ineligible for the whole-site target. Verify Home and Reports lead with the largest proportional overrun and count wins equal backlog overruns. A source edit updates a linked pin’s settings and leaves an independent copy unchanged. Test live refresh, current access, opening the report and removing a pin without deleting the source. A linked pin follows by default. An independent copy still refreshes its data.

### Arrange Home on web and phone

Resize and reorder two pins, reload and confirm persistence. Adapt web layout to phone. A phone override leaves web unchanged. Verify that rearranging cannot hide mandatory warnings.

Show **Customize** on web and **Edit** on phones. Expose move and resize controls only in the editor. Keep unfinished changes in a personal draft. Leaving the editor keeps the saved Home intact. On reentry, offer to resume or discard the draft. Only Save applies changes. Check access again before preview, resume and save.

### Explain a backlog change

Offer a dismissible observation and Explain on the first dashboard. Reproduce the 18-to-24 example above. Test an asset moving from Line 3 without a membership change. Use the grouping as of each date or withhold the attribution. Suppress duplicate insights. Let users hide Insights independently and keep mandatory warnings and manual evidence available. Follow up by priority in text with links to the matching jobs. Verify missing history, no access and AI off.

State what changed, where and over which period. For example, show the dated Line 3 change separately from any possible explanation. Offer **View jobs** and **Ask Hum** for the backlog example. Dismissing one observation suppresses repeats for that person across web, iOS and Android until a material change. A refresh or a rewrite alone cannot bring it back. Other people and the evidence remain unaffected.

### Ask from anywhere or from a record

On all three platforms, open Ask Hum globally, on an asset and on a work order. Ask which backlog jobs concern this asset, follow a citation and return. Switch assets and verify no stale answer crosses over. Allow a supported draft action for review, such as a linked follow-up work order. Reject it without creating anything.

Use one Ask Hum pop-up across Home, Reports, assets and work orders. Keep direct shortcuts on charts and records. Identify the source when someone starts there. Start a question about a different asset with that asset's context only.

- **Web.** The Ask Hum header button opens a movable, expandable window in the lower right. Home stays usable in place. Keep warnings visible and let people move the window clear of work.
- **iOS and Android.** A compact header button opens a partial-height sheet from the bottom. Expand it for typing or long answers and shrink it again. Keep Scan available and the lower corner free for Add.
- **Follow a citation.** Opening a linked job minimizes the conversation. Label the restore control with the original context. One tap restores the thread with its scope above the question box, for example "Line 3 · Backlog". Reading the repair does not change the question. Offer **Ask about this job** to switch explicitly.
- **Ask what is selected.** In a Backlog conversation, "What is selected?" names the filters, the matching count and its date, the matching jobs with no complete estimate, how many jobs the filters leave out, and what Backlog itself leaves out. All of it comes from the records that person may read. "Clear the filters" widens the conversation to the whole Backlog and drops the earlier questions. It doesn't change the filters on the page, and **Ask about this page** brings them back (#1828).
- **Recheck access.** Before showing even a minimized label, restoring an answer, following a link or sending a follow-up, check the original account, site, sources, fields and AI settings. On any site, account or permission change, clear prior values, counts, links, accessible names and the minimized conversation and restore label before drawing the next view, even if the old site remains readable. After access loss, clear protected text, counts, citations and cached context. Never reuse the answer in another account, site or scope. If access cannot be verified, withhold protected content.

## Preventive maintenance

### Compare PM compliance

Plot trends and compare periods in percentage points. Show counts behind each rate. Preserve existing cycle and route scoring, paused and switched-off exclusions, skipped misses and site targets. Compare totals, never averages of percentages. Show no result for a period without eligible work.

### Trace missed maintenance

Extend existing breakdowns by asset, team, location and plan. Inspect early, late, overdue and skipped records, including individual route checkpoints. Suppress site targets for subsets.

### Save and pin a compliance view

Customize a chart, save its filters and periods, then pin it to Home. Check relative dates advance, permissions are respected and figures agree with Reports. Verify Home and Reports show the same whole-site target and state on web and phone. Subsets show neither, with the whole-site explanation for eligible viewers.

### Identify work needing attention

For outstanding jobs show Late (past the governing window and still open), At risk (inside it) and Upcoming (before it). This clarifies the recovery group previously called overdue. A scored Overdue cycle without a work order stays in history only. Never create a duplicate job. A floating PM can be late. Show dates or meter thresholds, flag missing readings and avoid inventing deadlines. Open the affected record. Keep current recovery work distinct from historical period results.

### Manage recovery manually

Assign, reassign, schedule and bulk edit eligible work with AI off. The Planner reviews and confirms single and bulk changes before any write. Explain ineligible selections. Permit manual placement of late work under existing rules without changing its compliance score. Preserve role limits, scheduling safeguards and locked-week history.

### Suggest an on-time recovery plan

Suggest priorities and open slots using availability, capacity, criticality and time remaining. Show why work cannot fit. Reuse ordinary weekly draft review for eligible on-time work only. Require Planned status to confirm. Explain holds for missing forecasts, missing shared windows and work needing planning. For already late jobs show priority and a link to the existing manual Planner, never a false on-time slot. Leave already scheduled work unchanged here. No automatic changes. Only a Planner with scheduling rights can apply the proposal. A Manager alone cannot. Recheck availability and rights at confirmation. If occupied, refresh and open manual Planner. Do not displace work or waive deadlines.

## Report builder

### Build and reuse a report

Show the best compatible chart first and allow switching. Assign stable report and chart identities when saved. Start blank, select a permitted measure, filter and group, preview a table, headline or bar, then save, reopen and drill into matching records. Show units, calculation and data gaps. Save any dashboard as a reusable template. Reuse it with another team’s or site’s own permitted data and verify no original records carry over. Duplicate a report or start from a template with local data. Save a named view with its own filters, columns, dates and sort without altering the original. Test progress, cancellation and background completion with notification for large reports.

### Recover and publish edits

Undo and redo changes, recover an autosaved private draft and explicitly publish to a shared report. Viewers see the prior version until publication. Preserve report and chart identities across revisions. Provide owner-only defaults and explicit individual viewer and editor grants here. Support revocation before any shared publication.

### Arrange pages and connect charts

Resize and group charts on separate tabs, apply shared filters with exceptions, and add text and headings. Preserve page layouts on return. Filter, highlight, leave unchanged or open a report. Test Conveyor 04 interactions, destination permissions, passing a fixed date filter and clearing temporary selections. Selecting Conveyor 04 filters repairs, highlights its share of unchanged totals and leaves an unrelated card intact. Pass selection only unless dates or filters are explicitly mapped. Clearing restores saved settings.

### Compare periods

Support rolling, fixed, live and end-of-period values, matched elapsed periods by default, the full previous period and custom comparisons. Show effective dates, site calendars and missing history. Let each widget inherit the dashboard period by default, stay live or use its own dates. Test December 1–15 against November 1–15. Use November 30 backlog for November when recorded, otherwise disclose missing history.

### Combine records and credit shared work

Guide authors through supported relationships and compatible fields for filters, grouping, calculations and charts. At Launch 1 use available asset-type fields. Validate custom fields separately with fixtures here. Launch 2 custom-field delivery owns live verification once those fields exist. Do not require that later feature to close M5. Test the three labor entries and five parts example. Include the zero-activity filters. Offer all four attribution methods. Test three hours versus one, missing hours and later corrections. Preserve distinct totals. Offer All, With work orders and Without work orders for the selected period. One order counts once. Sum each of three labour and five parts entries once. With complete coverage, 100 assets and 70 matching give 30 without jobs. Credit lead, all assigned, all who logged time or proportional hours (0.75 and 0.25). Keep unlogged work separate until corrected. Recompute after corrections. Never infer absence from hidden data.

### Chart trends, proportions and targets

Switch among line, area, stacked bar and combined bar-and-line views. Reveal advanced chart controls on demand. Save axes, units, intervals, labels, reference lines and trendlines. Explain incompatible choices. Add pie, donut and gauge views. Save colors, legends, precision and scales. Keep personal references distinct from eligible official targets. Verify that saved custom reports show official targets only for an eligible metric and scope.

### Explore patterns and pivot totals

Show downtime by day and shift in a heatmap and by descending cause with cumulative share in a Pareto chart. Verify sorting, top and bottom filters and zero totals. Configure rows, columns and measures, expand groups and check subtotals and grand totals. Recompute rates from counts, including the 59 of 110 example. 9 of 10 and 50 of 100 yield 59 of 110 or 53.6%. Use fixture stop intervals grouped by recorded cause and shift. Verify agreement against the original events.

### Calculate and classify results

Preview arithmetic, counts, averages and percentages with units and plain-language errors. Distinguish zero, missing inputs and restricted data. Explain each result. Reveal advanced functions on demand. Add nested conditions, ranges, AND/OR and conditional formatting. Test both cost boundaries and the two $3,000 repairs. Under $1,000 is Low, through $5,000 inclusive is Moderate, above is High. Two Moderate repairs total High when grouped. Keep missing costs unknown.

### Compare calculated measures

Compare one guided calculation across matched periods. Show dates, incompatible units and missing inputs. Refuse invalid calculations. No independent calendars per operand.

### Reuse personal formulas

Save, describe, reuse and copy personal formulas. Embed the definition when shared. Changing a private copy cannot change a publication. Distinguish built-ins.

### Pin charts and build standalone Home widgets

Provide Home filter controls for compatible pins. Keep current filters by default or inherit from Home or the source per filter. Test independent Line 3 and Line 4 pins, rolling dates and unchanged mandatory warnings. Create a standalone widget using the basic builder’s table, bar and headline controls. Support the same chart options on standalone widgets. Copy it to a report by default without linking future edits. Verify matching results and independent changes. Pin Line 3 and Line 4 independently for a rolling month. Change one without changing the other.

### Link Home to a published report

Make the report the source by choice. Only published edits reach the pin. Personal overrides stay local.

### Draft reports and formulas conversationally

Show the best compatible chart first. Generate an editable draft, show its assumptions, clarify material ambiguity and refine it without losing context. Test the two pump requests, undo and full manual use with AI off. Propose and explain a formula, show its preview and let the author edit or reject it before saving. Never reveal restricted values. For worst pumps ask which measure matters. For pumps by downtime this quarter draft the sorted result directly. Keep the quarter and equipment filters.

### Check the complete builder

Build from a template, combine records, compare a rate, publish and pin. Check all eleven views plus pivots and combined charts, standalone widget parity, target eligibility after cross-filtering, phone inspection, undo and denied access. Verify Explain and optional Insights on every chart using its actual data and filters. Ask for Line 3 by priority, refine with hours, preview an editable chart, save and pin it. Test relative dates across linked pages. Verify linked and copied charts on Home with the effective source and local filter labels. Verify progress, cancellation and background completion with notification for large reports, delivered with the basic builder.

## Personalized Home

### What people need at the start of a shift

A person covering two duties can miss their own active job while checking the crew. Someone checking a target can lose the list that explains it. The starting layout puts the next decision beside its evidence. These defaults reflect the December Home interview and the existing [Phone Today rules](../DESIGN.md). They describe intended behavior, without claiming a usability test.

Open directly into the eligible layout with its name and normal controls. Skip the tour. Use the role defaults below when no personal or published choice applies. Web and phone prioritize the same permitted information differently. Mark urgency in place. Keep sections stable, even on a quiet day. Keep navigation and mandatory warnings available in every layout.

### Starting layouts by role

1. **Technician.** I can find my next job without losing held work. On phones lead with active work or one clear next job, followed by the remaining queue. Show held jobs and reasons. On web show shift assignments beside the selected job's details.
2. **Team lead.** I see my active or next job and a compact list of blocked jobs for the crew I actually lead. Put the list alongside on web and below on phones.
3. **Supervisor.** I can check the crew and decide what needs attention first. Show the crew beside a prioritized attention list on web. Expand compact rows for permitted elapsed time, location, upcoming work and blockers. Show Free only when confirmed. Missing status reads "Status unavailable".
4. **Working supervisor.** I can keep My Work and crew duties in view. On phones my active job leads. When idle, My Work contracts in place to a summary so the crew takes priority. Keep both positions stable.
5. **Manager.** I can examine a missed target while keeping approvals in view. On web put site performance beside pending approvals. Show value, eligible target and change for PM compliance, Time to repair, Time between stops, Backlog, Downtime and Cost. Label the comparison period and distinguish missing history from no change. Highlight the largest eligible relative miss once. Selecting it opens its breakdown on Home on web. Within the Manager group on phones keep the six measures before approvals and open pending items in review. Exclude hidden labour from Cost and suppress its inclusive target, judgement and rank.
6. **Planner.** I can find room for a job. On web keep the week beside jobs needing attention. Show booked and available hours for every crew on every shift, including spare capacity. Selecting a day keeps the week visible and lists that day's jobs on Home, unready first. Open the selected day in Planner's Week for changes.
7. **Storekeeper.** I can see which shortages affect today's work. On web put stockouts and low stock beside today's kits to pick and deliveries to receive. Show quantities, the count of distinct permitted jobs affected and the next expected delivery when known. Expand for permitted job and order details. Open the exact pick list or receipt with existing checks and scanning. Return to the same place.
8. **Requester only.** Signed in, I see only My requests and a clear way to report a problem. On web put my history beside the selected conversation, decision and permitted linked work order status. On both platforms keep newest first, mark unread updates and offer an unread count and filter. Never expose private notes, another person's requests or a work order link. Accountless access stays limited to the current request link.
9. **Viewer.** I can inspect a read-only site snapshot, exceptions and permitted jobs behind unusual results. Offer no operational writes.
10. **Admin only.** I can start with issues awaiting review, reach people, roles and site settings, and see a compact operational summary. Admin alone cannot view or approve purchases.

### Actions and evidence

Apply effective permissions at the current site, including for combined duties. Show each eligible group once. For combined duties on phones follow [Phone Today by role](../DESIGN.md#phone-today-by-role-861). A running personal job leads, with the crew directly below when applicable. Otherwise follow the usual order of site summary, crew, week, stores, personal requests and remaining queues. Give only one item top emphasis. A running job takes precedence over a target miss.

A layout never grants access. Keep guests limited to assigned work. Where permitted, offer assignment, reassignment, review and approval from Home through existing checks. Among built-in roles only Planner can assign or reassign work orders. Supervisor alone cannot. Purchase decisions require an eligible Manager in the existing review. Keep complex planning and edits in their dedicated screens.

For people with Inbox access show its unread count and a link. Keep message history in Inbox and reviews in their existing section. Keep the request update count separate.

When AI is enabled and a useful observation exists, place optional Insights immediately after the role's main work by default. Respect hiding and dismissal. Keep required warnings visible. **View jobs** opens the permitted matching jobs on Home, alongside on web or full screen on phones. Preserve the observed site, dates, grouping and filters. Offer **Open in Reports** for deeper analysis and keep the return position. Apply the same scope to **Ask Hum**.

### Customize Home layouts

Create, name, switch and select a preferred layout. Drag, resize and group widgets on a responsive grid. In Customize Home, adjust titles, chart colors, spacing and display density within Hum’s design system. Add tabs, headings and collapsible sections. Restore the selected dashboard, tab, filters and layout on return and recalculate rolling dates. Test quick switching and keep warnings visible across tab changes and collapsed sections.

Select the layout name at the top of Home to switch. Keep the current view on return during the day. Start a fresh session with the preferred layout unless the person explicitly changes that preference. Apply the same draft and save rules as for pins.

### Personalize mobile Home

Share one preferred starting layout across platforms by default. Allow an explicit separate mobile starting layout. Moving widgets never selects a different starting layout. Start with automatic mobile layout. After mobile edits, preview new desktop widgets under Add to mobile and choose placement. Verify neither device overwrites the other’s arrangement.

### Publish defaults

Admins publish by team, role and site. Exercise personal preference, fallback order and ties. Notify affected users when defaults change. Preview, adopt or restore a default without silently overwriting personal changes. Personal preference wins, then team, role and site. Ask only about ties at the highest matching level. Show eligible names, short summaries and a preview option before selection.

### Reuse personal widgets

Save and duplicate a personal widget. Refresh with local permissions and ensure edits are independent.

### Monitor daily work

Build attended full-screen presentation with large type, automatic refresh, last successful refresh, visible stale state and session expiry. Show assigned work, overdue and upcoming maintenance, low stock and recent activity. Keep operational widgets independent by default. Allow individual opt-in only for compatible filters and identify which ones follow Home filters. Include the basic builder’s indicators, bars and tables. Verify other chart types in the final journey. Honor the independent hide setting without hiding warnings. Offer optional AI Insights on Home and dashboards. Separate observed facts from possible explanations, link permitted source records and verify manual use with AI off. Refresh automatically when data changes. Show each widget’s last update time, manual refresh and stale or offline status. Fail one widget, explain the failure, retry it and keep others working. Show previous values only with a clear timestamp and valid access.

### Open standard shortcuts

Show role-appropriate shortcuts. Open the normal form with all required checks and return to the same Home state.

### Inspect jobs and run timers

Expand details, start and stop permitted timers and confirm consistency with the work order. Use the full record for editing and completion. Return with filters intact.

### Check the daily workflow

Verify attended presentation and daily monitoring directly and through the job detail view. Verify team default to personal phone layout, widget copy, shortcut, timer and return. Include attended full-screen presentation with large type, refresh and visible stale state. End with the user session.

Check each starting layout on web, iOS and Android. A person can find their next task or exception without setup, inspect its permitted evidence and return without losing position. Test a quiet shift, unknown crew status, a held job, mixed duties and withdrawal of a role mid-task. A hidden job contributes no label or count. Compare draft, saved and discarded layouts after reopening.

Test a long site name, large text, sync warning, Scan and Add with Ask Hum present on phones. On web move and resize the window clear of work and warnings. Follow a Line 3 citation, restore the original scope, then switch explicitly to the job. Repeat after revocation. Check dismissal across devices and verify the workflow manually with AI off.

## Report management

### Find and organize reports

Search personal and shared libraries. Tag, favorite, revisit and move into simple folders. A shared folder grants no report access. Preview who would gain or lose rights, default to no changes and allow the owner to confirm explicit individual grants separately. Never disclose hidden report names. A private report remains invisible in another user’s search and direct links until explicitly shared.

### Manage overlapping access

Allow grants to teams, roles and sites. Viewers interact, editors change content and the owner controls access. Remove direct editing while preserving team viewing. An explicit report block wins. Revalidate links and revoke cached results immediately.

### Transfer ownership and review activity

Maintain one owner. When they leave, retain read-only access for authorized readers. Editors cannot publish or modify until an admin transfers the report. Preserve templates and history. Search admin audit records by report, actor, event and date including changes to access.

### Compare and restore versions

Show who changed what and when. Preview and restore a whole revision as a new publication under current rights. A retired measure stays unresolved in a private draft. Suggest replacements and preview before republishing. Never disturb the last valid publication. Preserve stable report and chart identities across restoration. Check that links still resolve to the same charts.

### Capture a dated snapshot

Freeze values, filters, formulas and targets. Change a source and verify only the live report changes. Withhold any historical output that cannot be safely shown under current access.

### Recover deleted reports

Show affected cross-report links and pins before deletion. Offer replacement, independent copy or removal where permitted. Retain trash for 30 days and restore under current permissions. Test access on day 29 and expiry after 30 days.

## Distribution and standard dashboards

### Inspect downtime and reliability

Use asset stop and restart records, never work order duration. Use the reliability definitions in the reporting spec. Add the measures to the manual builder, per-chart explanations and permitted pins. Show downtime, Time to repair and Time between stops with definitions, scoped targets, comparisons and source events. Verify no eligible events separately from a true zero.

### Reconcile maintenance cost

Expose the same measures in the builder and pins. Split labour, parts, services and other. Reconcile each source posting once, including direct asset and cost-centre charges without a job, returns, child roll-ups and route checkpoint parts versus location labour. Label permitted partial totals “excluding labour”. Test a range crossing months, local currencies and a viewer without labour access. Hide the inclusive total and target when restricted.

### Investigate parts usage

Expose the same measures in the builder and pins. Show quantities issued and returned per part and storeroom. Drill into movements. Three issued and one returned give two net. Do not treat a transfer as consumption or add a report target.

### Export a filtered report

Preview selected charts and tables, company logo, title, dates and commentary in a PDF. Offer summary and detail CSV. Match scoped values and exclusions. Test quoting and spreadsheet-safe text. Allow cancellation and background completion with notification. Include entered targets, scaled values where relevant and states only when eligible. Recheck access before retrieval. Log exports.

### Draft an evidence-backed handover

Generate a labeled report summary linked to supporting figures. Edit, discard or preview in PDF. Revalidate after filter changes. Unsupported figures never appear. Manual commentary works without AI.

A saved handover is private to its author and closes to them when they lose the site or the report. Hum chooses figures and a person confirms, edits or rejects each line. The audit trail records each decision and who made it, without the figures or the words. Hum alone writes a line's text, from the report's figures. An edit adds the person's note beside the line. Notes, commentary and chart titles are people's words: they always show apart from the line, labelled as not checked against the report. A line is bound to its report, run, chart, group, measure, filters, dates and value. Only a finished run of the same report that the author can open now can confirm or show it, and only when all of these still match. An older run stops counting for a chart once the report, and the author's own views and current draft of it, no longer ask for that chart with the same measure, grouping, filters and dates. For a report never saved, that is only the run the line was drafted from. A run of Home counts the same way, and stops counting for a chart once Home no longer shows that chart with the same measure, grouping, filters and dates. Any other line is withheld without showing its old value.

### Schedule internal links

Before saving, preview recipients, next run in site time and the optional AI summary using only data visible to the sender and recipient. Never expose a recipient’s additional rights to the sender. Support daily, weekly and monthly email delivery of internal live links, optional AI summaries, edit, pause, retry failed deliveries and audit. Recompute per recipient at send time. Skip revoked recipients, omit unsafe summaries, recheck at open and prevent duplicate sends. Extend the deletion preview to list affected schedules before confirmation. Show failed deliveries separately from successful ones. A manual download never schedules delivery. Pause for deletion or loss of owner, preserve settings through transfer and require authorized resumption.

### Verify the supervisor journey

Run the opening example through inspection, comparison, pinning, draft recovery and handover. Test target and formula snapshot immutability, linked pin revocation and authorized role changes. Verify live downtime heatmap, Pareto and pump results, per-recipient cost summaries, role changes and delivery audit search. Compare each standard dashboard against its custom equivalent, Home, Ask Hum, PDF and CSV. Test revocation between scheduling and sending, offline recovery, AI off and a changed slot. Include web, iOS and Android with web-only authoring. Record any platform gaps.

With all six measures available, verify Manager values, targets, changes, ranking and drill-down against the same source records on all platforms. Include a tied miss, missing history and restricted labour. Earlier checks use available measures and controlled examples for the remaining states.

## Reliability calculations

Count only recorded downtime. Merge overlapping intervals per asset. For downtime sum the overlap with the selected period, ending open stops at the earlier of now or period end and marking them ongoing. For Time to repair average the full length of completed stops whose restart falls in the period. For Time between stops average the recorded gap from a restart to the next stop on the same asset when that next stop falls in the period. Describe this as recorded time between stops, not verified machine runtime. Exclude gaps with missing coverage. Pool eligible intervals across assets. Use site-local period boundaries, including the start and excluding the next period’s start. Two stops from 08:00 to 10:00 and 16:00 to 17:00 produce 3 hours stopped, 1.5 hours to repair and 6 hours between stops. No complete sample means No data.

### Measured equipment reliability

Use [M6.5](hum-m6-5.md) for failure attribution, scheduled loss, operating hours, failure-specific recovery and independent stops. Preserve the preceding calendar calculations under their existing names and targets, with definitions that distinguish them from measured reliability. Show coverage, source health and limitations. Never substitute elapsed calendar gaps for runtime or missing signals for downtime. Preserve scope through export, pins and authorized record links.

## Outside v1

No automated displacement, deadline waivers, weighted rankings, enterprise formula administration, advanced expression languages, shared widget catalogs, prefilled shortcuts, inline job completion, unattended TVs, nested access inheritance, co-ownership, selective restoration, recurring attachments, external sharing, currency conversion, common site time zones, event annotation tools or general historical reconstruction.
