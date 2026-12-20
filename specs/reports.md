# Hum M5 | Reports and Home
Product scope approved 20 December 2026

## Outcome

A supervisor opens Home, sees a change, checks which jobs explain it and shares a useful view. A planner can act on a maintenance risk without losing context or silently moving other work. Start with a useful default. Keep customization in the editor. No setup or prompt is required.

**Example.** Backlog grew from 18 to 24. Line 3 went from 5 to 10. Show the two dated populations and the net changes. Do not claim a cause. If the older records are incomplete, show current jobs and disclose the gap. A supervisor can ask for priority, inspect a bar, pin it and prepare a handover.

## Shared rules

- Web, iOS and Android support viewing, filtering, comparing, inspecting, pinning and arranging. Full report authoring is web only. Use a direct route to an authorized record and preserve the return view. Support keyboard and screen readers, visible focus, text equivalents for charts and status without color. Check loading, empty, denied, stale, retry and successful states.
- Reuse the Reports, AI and metric target rules in [Hum v1](hum-v1.md). Respect plan, tenant, site and field limits. Recheck on every read, action and delivery. Invalidate revoked access across pins, links, caches, history, snapshots and AI context. Do not expose hidden inputs via totals, differences, labels or counts. A downloaded file cannot be recalled.
- Every figure explains units, dates, definition, exclusions, current filters, freshness and permitted evidence. Sum before computing ratios. Distinguish missing, restricted and zero. Use site calendars including shifts, production days, working weeks and fiscal periods. Preserve existing cross-site limits. No combined target. Show per-site results only where authorized.
- Use current targets on live reports and captured targets in snapshots. Only unmodified official measures covering the whole site qualify, including saved custom headlines. No target for parts, schedule compliance, a personal formula or a subset. Apply the existing direction, rounding, tie order and cost visibility rules. Scale downtime by calendar days and cost by each month’s covered fraction. Admin changes are audited. Each dashboard delivers settings for its own measures. Use whole counts, one decimal for hours and percentages and currency minor units for money. Round halves up once on both sides. PM targets are 1–100%, others positive. No defaults. Check No target set before No data, then On target or Off target. Rank by proportional displayed gap, scaled zero first, then metric rule 2 order for ties. Backlog has two independent upper limits.
- Ask Hum uses the current site, record, period and filters. Label generated text, cite permitted sources, separate observed changes from hypotheses and decline unsupported claims. Recheck scope after a context change. Respect provider, site and feature settings, no training on customer data and existing safety rules. Never generate or paraphrase safety steps. A proposal must explain why. Recheck rights and inputs before human confirmation, retain normal approvals, audit acceptance, edits or rejection with actor and AI fields, and make unchanged acceptance rates visible to managers. No automatic operational writes. With AI off or unavailable keep manual paths usable.
- Offer Explain and optional Insights on backlog, PM and builder charts. Keep dismissible insights separate from required warnings. Record audit events when a user acts.

## Backlog and Ask Hum

### Count and inspect backlog

Show count, definition, last refresh and matching work orders. Open a record and return. Update the Backlog glossary entry to match Planner’s membership below. Test one order per status. Include Approved and Planned, plus Scheduled missing a day or shift. Exclude Requested, fully Scheduled, In progress, On hold, Complete, Closed and Cancelled. Completing the schedule removes the order on refresh. Respect permissions and distinguish zero from a failed read. Record dated membership, asset location, line, priority and grouping changes from first use for comparisons. Never backfill invented history.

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

### Explain a backlog change

Offer a dismissible observation and Explain on the first dashboard. Reproduce the 18-to-24 example above. Test an asset moving from Line 3 without a membership change. Use the grouping as of each date or withhold the attribution. Suppress duplicate insights. Let users hide Insights independently and keep mandatory warnings and manual evidence available. Follow up by priority in text with links to the matching jobs. Verify missing history, no access and AI off.

### Ask from anywhere or from a record

On all three platforms, open Ask Hum globally, on an asset and on a work order. Ask which backlog jobs concern this asset, follow a citation and return. Switch assets and verify no stale answer crosses over. Allow a supported draft action for review, such as a linked follow-up work order. Reject it without creating anything.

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

### Customize Home layouts

Create, name, switch and select a preferred layout. Drag, resize and group widgets on a responsive grid. In Customize Home, adjust titles, chart colors, spacing and display density within Hum’s design system. Add tabs, headings and collapsible sections. Restore the selected dashboard, tab, filters and layout on return and recalculate rolling dates. Test quick switching and keep warnings visible across tab changes and collapsed sections.

### Personalize mobile Home

Start with automatic mobile layout. After mobile edits, preview new desktop widgets under Add to mobile and choose placement. Verify neither device overwrites the other’s arrangement.

### Publish defaults

Publish by team, role and site. Exercise personal preference, fallback order and ties. Notify affected users when defaults change. Preview, adopt or restore a default without silently overwriting personal changes. Personal preference wins, then team, role and site. Ask only about ties at the highest matching level.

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

### Schedule internal links

Before saving, preview recipients, next run in site time and the optional AI summary using only data visible to the sender and recipient. Never expose a recipient’s additional rights to the sender. Support daily, weekly and monthly email delivery of internal live links, optional AI summaries, edit, pause, retry failed deliveries and audit. Recompute per recipient at send time. Skip revoked recipients, omit unsafe summaries, recheck at open and prevent duplicate sends. Extend the deletion preview to list affected schedules before confirmation. Show failed deliveries separately from successful ones. A manual download never schedules delivery. Pause for deletion or loss of owner, preserve settings through transfer and require authorized resumption.

### Verify the supervisor journey

Run the opening example through inspection, comparison, pinning, draft recovery and handover. Test target and formula snapshot immutability, linked pin revocation and authorized role changes. Verify live downtime heatmap, Pareto and pump results, per-recipient cost summaries, role changes and delivery audit search. Compare each standard dashboard against its custom equivalent, Home, Ask Hum, PDF and CSV. Test revocation between scheduling and sending, offline recovery, AI off and a changed slot. Include web, iOS and Android with web-only authoring. Record any platform gaps.

## Reliability calculations

Count only recorded downtime. Merge overlapping intervals per asset. For downtime sum the overlap with the selected period, ending open stops at the earlier of now or period end and marking them ongoing. For Time to repair average the full length of completed stops whose restart falls in the period. For Time between stops average the recorded gap from a restart to the next stop on the same asset when that next stop falls in the period. Describe this as recorded time between stops, not verified machine runtime. Exclude gaps with missing coverage. Pool eligible intervals across assets. Use site-local period boundaries, including the start and excluding the next period’s start. Two stops from 08:00 to 10:00 and 16:00 to 17:00 produce 3 hours stopped, 1.5 hours to repair and 6 hours between stops. No complete sample means No data.

## Outside v1

No automated displacement, deadline waivers, weighted rankings, enterprise formula administration, advanced expression languages, shared widget catalogs, prefilled shortcuts, inline job completion, unattended TVs, nested access inheritance, co-ownership, selective restoration, recurring attachments, external sharing, currency conversion, common site time zones, event annotation tools or general historical reconstruction.
