# Hum M6.5 | Maintenance records, machine connections and Reports

**V1 Launch 1 · 29 December 2026**

## Problem Statement

A manager sees 12 labour hours for 17 jobs. Only three jobs have estimates. Which jobs need planning, which assets are losing time and how much of the answer is known? Today, the manager has to piece together separate reports to find out. A technician also needs a way to record that a repair was temporary or that its cause is still unknown.

## Solution

Improve the existing Reports overview. Show what changed over dates the reader chooses, what needs attention now and how much evidence supports each result. Open the contributors and then the underlying records. Keep the existing Home layouts and planning calendar.

Capture the few facts that only the crew knows during the work itself. Keep repair evidence on the machine, unresolved findings visible and alternatives available when a shift falls behind. Keep routine close-out quick.

An operator can record a stop on a machine without opening a job. A connected machine can report the same stop. Hum reconciles both accounts and lets a manager see lost time, the share inside scheduled hours and the failures attributable to that machine. A plant can start with manual entry and add connections later.

## Evidence

In a local test with invented records, three of four headlines and both main charts described backlog. A 12-hour estimate covered only three of 17 jobs. Home showed 3.5 hours of downtime that the overview omitted. Different date ranges gave valid but unexplained PM results of 50% and 0%. A larger fixture had 210 assets, 2,023 jobs and a table of 2,017 backlog rows with only one day of trend history.

These examples test whether someone can interpret and trace a result. They establish neither a required meeting cadence nor a production performance benchmark.

[MaintainX](https://help.getmaintainx.com/set-up-real-time-monitoring) maps equipment signals to asset statuses and fault responses. [UpKeep Production](https://upkeep.com/product/production/) describes operator input, optional sensors and connections to existing controllers. These vendor descriptions establish the comparison. The acceptance checks below define what Hum must demonstrate.

### Example shift

This is an invented shift in Chicago time. The week starts with three unfinished jobs. The inspection route and standby pump service are on the locked plan. A fan repair is available in the backlog. The only new job is the pump breakdown.

| Time | What happens | What Hum should preserve |
|---|---|---|
| 7:15 am | Maya finishes the route. Pump 1 has a high vibration reading. | Credit the inspection. Show the reading for follow-up. |
| 8:00 am | Pump 1 stops. A staff member sees an existing seal-leak request and opens it. A planner takes it through triage. | One breakdown job. A matching request remains a suggestion. Nobody has concluded the leak caused the vibration. |
| 8:15 am | The breakdown and standby service need the last seal. The planner prioritizes the breakdown. | An authorized person handles the single reservation. Show the standby job’s shortage, next owner and expected delivery if known. Retain its original commitment. |
| 9:00 am | The planner assigns the ready fan repair to the available technician. | The fan work fits the opening and ends at 10:30 am. It stays outside the original plan. |
| 10:15 am | Maya finishes the pump job offline. It syncs at 1 pm. A supervisor has linked the reading to the repair. | Preserve the completion time, part issue, work record and evidence once. The original reading now needs a recheck. |
| 3:00 pm | Two reports of the same outage span 8–9:30 am and 8:30–10 am. The crews disagree about its type. | Show one two-hour outage awaiting classification. Both entries remain accessible. Do not report either crew’s account as settled. |

**Actions available from the relevant records**

| Decision | Example owner | Next action |
|---|---|---|
| Did vibration return to normal? | Maya | Open the finding and record a fresh reading. |
| When can standby service happen? | Unassigned | Open the original job, assign the next action and check the seal delivery. Show “Date unknown” until there is evidence. |
| Was the outage planned? | Shift supervisor | Compare both records and record a reason for any correction. |

**The totals reconcile.** Three jobs came into the week unfinished, one arrived and three finished. One remains unfinished. One of two original commitments finished, so schedule compliance is 50%. Two other jobs were worked outside the locked plan. Pump 1 lost two hours. Both hours are unclassified, so an answer about unplanned time must disclose the gap. The unresolved finding is separate from the unfinished job count.

## User Stories

1. As a staff requester, I want to see a possible match I can access so that I can avoid reporting the same leak twice.
2. As a technician, I want the machine’s recent issues and remedies in one place so that I can check what happened last time.
3. As a technician, I want an older matching repair ahead of unrelated jobs so that I can find a relevant fix even with AI off.
4. As a technician, I want to distinguish a breakdown from an actual stop so that a fault does not automatically add downtime.
5. As an inspector, I want to finish a round while leaving a finding visible so that another shift can act on it.
6. As a supervisor, I want to see which readings still need verification so that completing a repair cannot hide an unresolved problem.
7. As a planner, I want to see competing assignments and stock claims so that I can choose which job takes precedence.
8. As a planner, I want ready alternatives that fit the time left so that I can recover a disrupted shift.
9. As a storekeeper, I want the job waiting on a part linked to available delivery information so that I can give the crew a defensible answer.
10. As a supervisor, I want to see the owner of an unresolved issue so that I know who can act.
11. As a manager, I want to reconcile unfinished work, completions and review queues for any selected dates so that I can explain the change.
12. As a maintenance lead, I want coverage alongside on-time performance so that a perfect score cannot hide an uncovered machine.
13. As a reliability lead, I want repeat problems, stop counts and hours lost side by side so that I can distinguish frequent faults from long outages.
14. As a report reader, I want answers that retain my filters and show gaps so that I know which conclusions the evidence supports.
15. As a technician, I want to identify a failed seal and record an unknown cause so that I can report what I know without guessing.
16. As a supervisor, I want to see temporary repairs still awaiting a lasting fix so that they survive a shift change.
17. As a planner, I want to compare original effort estimates with completed work so that I can adjust future plans.
18. As a storekeeper, I want to identify which jobs waited for a bearing so that I can investigate the delay.
19. As a manager, I want to see which assets and work types explain spend so that I can trace it to individual charges.
20. As a maintenance lead, I want to compare the shares of jobs and hours by work type so that large repairs are visible even when rare.
21. As an authorized operator, I want to scan a machine and record a stop or restart so that production interruptions survive even when nobody raises a job.
22. As a site administrator, I want to test data from an existing machine or gateway before enabling actions so that I can check what the plant will see.
23. As a supervisor, I want to compare human and machine evidence so that a delayed report cannot double the loss.
24. As a reliability lead, I want the runtime and failure records behind a rate so that an upstream stoppage cannot make a healthy conveyor look unreliable.

## MVP Scope

| Work area | Preserve or verify under existing commitments | M6.5 change |
|---|---|---|
| Request and repair | Existing request triage, equipment records, coded close-out, previous fixes and offline saving | Permitted matches before submission, equipment summary and problem-first matching |
| Inspection and reliability | Existing stop times, corrections, checklist completion, optional corrective work and authorized reports | Classify stops, expose repeat issues, carry findings through recheck |
| Planning and stock | Existing readiness, permissions, stock controls, schedule history and purchasing | Surface conflicts, ready replacements and displaced work with a clear next action |
| Reports | Existing Home layouts, filters, targets, record links, comparisons and exports | Six summaries, selectable dates, contributors, coverage and reconciled work movement |
| Evidence in the field | Existing close-out, linked jobs, holds, estimates and time records | Failed component, unknown cause, temporary fix and resolution, optional part links and the pre-start estimate |
| Machine connections | Asset identity, confirmed meter readings, site permissions and automation | Independent stops, operating calendars, MQTT, HTTPS, OPC UA, isolated previews, health and measured reliability |
| AI | Existing Ask Hum, cited suggestions, manual alternatives and confirmation rules | Preserve report meaning, expose missing data and surface more relevant repair evidence |

**Existing risks stay with their original work.** Verify [delayed PM sync](https://github.com/akinduroifedayo/hum/issues/1044), [close-out and parts](https://github.com/akinduroifedayo/hum/issues/1632), [interrupted purchasing](https://github.com/akinduroifedayo/hum/issues/1417) and [stock reconciliation](https://github.com/akinduroifedayo/hum/issues/1122). These references establish what to verify and do not assert that every issue still reproduces.

## Implementation Decisions

Use the [V1 rules](hum-v1.md) and [Reports rules](reports.md) except where this specification changes the behavior. No storage, API or reporting engine redesign is assumed.

### A. Reports overview and preventive maintenance

Open Reports directly on the six summaries below. Each gives the reader a value, units, scope and coverage where relevant, followed by the contributors and source records. Start with useful defaults even when no report has been saved.

| Area | What the summary answers | Where to look next |
|---|---|---|
| Work | How much came in and finished? What remains unfinished or overdue? | New, returned, finished and cancelled work, delays by reason and job mix |
| Equipment | Which machines stopped most often and which lost the most time? | Both leaders, confirmed failures, scheduled loss, runtime coverage, repeat problems, component, recorded causes, stop intervals and temporary fixes |
| Preventive maintenance (PM) | How much due work finished on time? Which in-service machines are covered? | Due cycles, critical gaps, inactive imports and unresolved findings |
| Cost | What did maintenance cost and what drove the change? | Assets, work types, direct charges and cost categories |
| Labour | How much work did crews log? How did comparable jobs differ from plan? | Hours by work type, original estimates, revisions and missing inputs |
| Inventory | What did we use or return? Which jobs waited or lack parts now? | Movements, holds, linked parts, current shortages and affected jobs |

**Scope and navigation**

- Default to the last 30 site days, with the preceding 30 days for comparison. Label effective dates and any partial day. Follow existing matched-elapsed rules. Allow day, week, month and custom ranges and allow comparisons to be turned off. Remember an explicit choice for a direct return. A saved report, pin or link brings its own scope. Preserve fixed dates and rolling intent.
- Separate the selected period from “Now”. Label current backlog, ongoing stops, current shortages and outstanding actions with their effective time. Never substitute present conditions for an unavailable historical balance. Preserve the locked planning week for schedule compliance. Do not change the calendar to fit the report.
- Group results that honour the filters. Move useful site-wide context outside that group and name the unsupported filter. Explain missing history, access limits and incomplete inputs beside the result. Show the known subtotal with its contributing population and a link to permitted missing inputs. Withhold conclusions that rely on unknown values.
- Show a trend with sufficient observations. With one recorded day show ranked contributors, their amounts and shares of a meaningful total, and explain the available history. With no observations offer a clear empty state. Keep gaps distinct from observed zeros. Never calculate a share against a zero or hidden denominator.
- Open a ranked list from each summary. Let a reader change the ranking measure where applicable, search and page large lists and open individual permitted records. Calculate totals over the whole matching set. Preserve site, dates, filters, ordering and position on return. Keep existing keyboard, screen reader, text equivalent and mobile requirements.
- Keep Home pins optional and preserve personal layouts. Show critical machines still down, repeat issues, rechecks, uncovered machines, temporary fixes and displaced work in their relevant sections with owners or “Unassigned”. Use existing controls for action. Preserve scope, coverage and access through saved views, exports, pins and snapshots.

**Work and PM**

- Treat the opening and closing counts as work still requiring crew action. Count new work orders once, exclude unconverted requests, include work on hold and show cancellations separately. Count the actual transition to Complete at the site, including a late sync. Sign-off on Monday does not shift Friday’s completion. Closed after Complete adds nothing. A return from Closed or Complete to In progress adds work back. A move between two unfinished states adds nothing. A second finish removes the job again. Opening unfinished plus new jobs and returns, minus finishes and cancellations from unfinished, equals closing unfinished. Show movements separately from distinct jobs.
- Keep scheduled commitments, planning backlog and pending review distinct. Show recorded hold time within the period by reason, with unknown reasons explicit. Never infer waiting from job age. If history cannot establish an opening balance, show the current list with the limitation. Preserve dated snapshots when live data changes.
- Show all in-service machines, critical first. Count each once if covered by an active direct plan or applicable active route checkpoint. Identify paused plans and imported plans awaiting activation. Separate stored equipment. A supervisor may document an intentional exception with name and reason. The machine stays in the population and outside the covered count. No automatic activation. PM compliance continues to score due cycles separately.
- Keep existing site calendar rules, targets and cost permissions. Distinguish unknown, restricted and zero values. Filtered totals do not acquire site-wide targets. Full authoring remains on web. Support inspection and navigation on web, iPhone and Android.

### B. Equipment history and inspection follow-up

**Repair evidence**

- On Breakdown and Corrective work, allow the person recording the repair to select the failed component. Reuse an existing component asset or choose a site list entry such as Seal. A list selection creates no asset. Preserve the original job and charge ownership. Never infer failure from an issued part. Keep older jobs with no selection visible.
- Accept “Cause unknown” as an explicit answer when a cause is required. Keep a named cause, “Other” with a description, unknown and a missing answer distinguishable. Preserve the recorded words. A coded answer records the crew’s assessment. It cannot establish causation on its own.
- Let a technician mark “Temporary fix” alongside the remedy. Offer to link or raise a corrective follow-up. The technician can finish without creating one. Preserve completion time. An unmarked repair has no confirmed outcome. Show outstanding temporary fixes even when no follow-up exists.
- Only on the linked repair, ask whether it resolved the temporary fix. An explicit yes on completion resolves the identified fix. A further temporary repair, cancellation, silence or uncertainty leaves it outstanding. A supervisor can record resolution elsewhere with a reason. Retain who, when and the evidence. Reopening the resolving job restores the flag unless other valid resolution evidence remains. Keep an inspection recheck independent.
- Hold late evidence about a temporary fix for a supervisor’s review (Ife, 2027-01-02). A late report that the repair was itself temporary, a late no and a late “unsure” each put an earlier yes in doubt at once, for the fix, repair and round they name. The yes counts again only once the last of them is dismissed. A late yes resolves nothing until it is accepted. Accepting never reopens the job or changes its completion time or who completed it. A supervisor’s own resolution stands throughout. Keep the earlier yes readable.
- Apply existing offline saving and permissions. Retrying a sync preserves one answer, link and action per original record. A free-text label or similar issue never resolves another repair automatically.

**Stops and findings**


- Show the problem, attempted remedy, recorded stops and hours on the equipment page. Group distinct breakdown jobs by machine and recorded problem. A reopened job is still one job. Let readers inspect the original wording behind “Other”. Similar descriptions alone cannot establish a cause.
- **Repeat warning.** For a breakdown in the selected period, look back 30 days from that breakdown for another distinct job on the same machine with the same specific recorded problem. Show the matching job, date and both recorded components within existing access. Offer a component filter. A different component does not suppress a same-problem warning. Label earlier evidence outside the current filter or dates and exclude it from totals. A shared “Other” label alone is insufficient. Keep earlier jobs outside the selected period out of its totals.
- Only ask “Did the machine stop?” when finishing a breakdown that has no matching stop record. Check independent machine and operator records first. A person with link rights can associate an existing stop without adding time. On an eligible machine, Yes opens stop entry for an authorized assigned technician or someone with separate site stop permission. If the finisher lacks permission, save the answer, allow completion and show that details await an authorized recorder. Clear the pending action once a matching stop is recorded and linked. If the job has no linked machine or cannot accept a stop, keep the answer, explain the limitation and allow completion without a pending action. Never change the location or invent a machine. A retry must preserve one answer and at most one stop. No and Unknown add no invented times. Classify an actual stop once as planned, unplanned or unknown. Retain unknown history. Routine close-out is unchanged.
- Count one continuous outage per machine and its overlapping hours only once. Keep both sources, disputed types as unknown and supervisor corrections with attribution and reason. Keep a dispute visible in Reports even after restart. Show its supervisor or Unassigned. Open both sources for correction and restore the filtered report afterward. Unknown history alone does not indicate a dispute. Show ongoing outages and elapsed time so far. Retain existing definitions for Time to repair and Time between stops. Compare event frequency and hours by machine and recorded cause, with links back to evidence.
- **Period boundaries.** Count a new stop once where it began. Allocate only the time overlapping each selected interval at the site. Label a continuing outage as carried over even when no new stop began. Keep the full completed stop duration in the restart period under the existing Time to repair definition.
- Keep failed steps and out-of-range readings visible after inspection completion. Allow linking, creating work or a documented no-action decision. Check existing automation before offering another repair. Match a confirmed route meter reading to its site, original reading ID and applicable rule threshold. Preserve the triggering condition. A usage flag or a reading without a matching rule does not establish a meter range finding. A checklist result uses its own ID and step limit. Keep uncertain matches visible for manual review. Never match on the job alone. For abnormal readings, show linked work while active and a recheck after completion. Show the responsible person or Unassigned. A normal follow-up reading from a person authorized to record it resolves the recheck. A still-abnormal reading keeps it open.
- **Waivers.** Skipping an abnormal reading’s recheck requires permission to Close the job and a recorded reason. Apply this to no-action decisions that would bypass a required recheck. Record the person and time. Distinguish a waiver from a normal reading. Neither permission to mark work Complete nor automatic closure waives a recheck. Preserve the original reading, dates and inspection result.

### C. Requests, planning and shift handover

- Show a possible open request only to staff already permitted to read it. Keep the option to submit anyway. Reveal no hidden counts or details. Public and guest flows stay unchanged. Triage remains with the planner.
- Identify competing claims on the last spare and confirmed time conflicts. Name the affected jobs within access limits. Explain uncertainty when only a shift is known. Use existing authorization for any transfer, assignment or schedule change. Recheck availability when confirming. Filling an existing shortage must satisfy that request exactly once. Preserve the displaced demand and keep independent requests separate.
- Show work that fits available time, crew and applicable readiness checks. If none qualifies, explain missing checks on near matches separately. A missing kit is never ready. Preserve all permit and lockout restrictions. The planner chooses. Show the displaced job, reason, next owner and expected part date if known without rewriting the original plan or silently changing status.

### D. Assistance inside existing tasks

- Apply access and Complete or Closed eligibility before ranking. On the same machine, rank a matching specific recorded problem ahead of work type and recency before taking the first three. Keep the existing fallback when the problem is unknown, the limit of three and the existing same-site fallback. Link the source jobs. Offline, identify the available saved history. AI may summarize permitted evidence and cite the relevant manual page when available. It cannot invent a cause or mark a safety check complete.
- Preserve the requested measure, site, time and filters from question to answer and chart. If a filter is unavailable, say so before offering a wider view. Show confirmed unplanned hours and unknown hours separately. Cite the rows behind the answer. Retain manual reporting, matching, planning and repair workflows with AI off.

### E. Labour, parts and spend

**Work mix and labour**

- Show all six work types. Count a distinct job once if it has work logged or a completion in the period. Divide each type’s jobs by all qualifying jobs. Separately divide its logged hours by all hours worked in that period. Show each denominator and identify missing time. Use site work dates, including late sync. Keep jobs outside the locked schedule separate.
- Preserve the last valid labour estimate before work first starts, including an explicit override where present. Keep later revisions distinct. Compare the full logged effort on a completed job with its pre-start estimate. Attribute it once to its latest qualifying completion, excluding a job while reopened. Retain all completion events for work movement. Do not treat a later estimate or an unknown baseline as the original plan.
- Show the comparable count, the eligible population and missing inputs. A job missing both inputs counts once among excluded jobs. Keep the known sum and coverage together on the overview, in the filtered list and in its footer. With no usable estimates say so. Never imply that a partial sum covers all jobs.

**Parts and costs**

- On a parts hold offer one or more required parts, or allow the part to be unknown. Keep one interval even when several parts are linked. Count its overlap with the selected dates once in the total. Show shared holds explicitly when grouping by part. A wait does not establish a stockout. Distinguish current shortage quantities from historical waits and count each affected job once.
- Show issued, returned and net usage in compatible units. Preserve the original movements. Explain spend by asset and work type alongside labour, parts, services and other. A direct charge without a job stays separate from job types. Use existing posting dates, currency and cost rules. Count each posting once across roll-ups, including returns. Show missing rates. Never expose restricted amounts through totals, comparisons, rankings, counts or exports.

### F. Machine connections and independent downtime

**Three supported inputs.** Launch 1 requires working software for all three. A customer can use any one, combine them or run entirely manually. The same read-only plant service works with Hum Cloud and self-hosted Hum. It sends data to Hum over outbound HTTPS. It never commands equipment or changes controller settings.

| Input | What a site connects | What proves the connection |
|---|---|---|
| MQTT | Existing broker receiving messages from a gateway, sensor or plant application | Subscribe to selected topics. Preview values, preserve source time and handle reconnects and duplicate delivery. |
| HTTPS | A plant application or third-party gateway sending directly to Hum without a local Hum service | Accept authorized timestamped events, identify rejected data and make retries safe. |
| OPC UA | A compatible controller or data server on the plant network | Read and subscribe to selected values through the plant service. Preserve timestamps and quality. Recover subscriptions after interruptions. |

**Setup and evidence**

1. A site admin maps a source to the correct site, asset, signal, units and meaning. Accept machine state, fault codes, runtime, cycle counts and condition values such as vibration or temperature. Map only the signals available. A running-hours counter is not a start or stop signal. A condition reading is not a cumulative counter.
2. Preserve source identity, event identity, observed time, receipt time, value, unit, quality and the applicable mapping. Require explicit site authorization for live ingestion and separate permission to enable actions. Existing meter grants alone cannot write stops. Recheck access after revocation. Reject invalid or cross-site mappings without changing records. Hold uncertain units, poor quality and counter resets for review.
3. Provide a sample machine without equipment. In isolated test mode show raw and interpreted values, the resulting timeline, discarded readings and the alerts or work that would result. Keep test traffic out of live records, metrics, PM triggers, notifications and exports. Require explicit activation. Expose last good reading, expected reporting cadence, gaps, rejected data and reconnects. Distinguish a quiet event source from a failed connection using its health signal.
4. Retain events through bounded outages and replay in source order where possible. Make gaps beyond retained history explicit. Report source coverage after reconnect. Do not infer continued operation, a restart or a failure from silence. Preserve the last confirmed observation and flag uncertain time separately. A late report can repair history without sending obsolete alerts or reopening resolved work.

**One stop per interruption**

- Authorized signed-in operators and maintenance staff can scan or select an asset and record a current or past interval online or offline. This site permission is separate from job assignment and gives no extra access to jobs. Keep the assigned technician path. Public scans remain requests only. Permit no job, a link to existing work or new work within existing rights. Never require a job to record a restart.
- For mapped states use a configurable minimum duration before accepting a transition. Retain the first observed time of a sustained change. A brief spike, an alarm or a drop in current alone cannot establish a failure. A validated state mapping can mark a stop and restart. Never equate closing a job with restarting equipment.
- Reconcile matching operator, work order and machine entries. Keep original evidence, merge overlapping time once per asset and preserve separate genuine stops. Surface conflicting times, types, equipment failure flags and causes for a supervisor to correct with a reason and audit history. Preserve agreed time and label disputed portions. Never count the same event twice. An unresolved conflict prevents a definitive affected metric.
- Separate planned, unplanned and unknown from the site-editable reason and from the question of whether this asset failed. Allow failure yes, no or unknown. Examples include changeover, supply delay, upstream interruption and mechanical fault. A confirmed fault mapping or authorized human can identify a failure. Preserve the affected component when known. Keep uncoded stops visible. A line-wide interruption can affect multiple assets. Never present summed asset hours as line downtime.
- Let sites preview and enable responses to sustained conditions and fault codes. Default to alerts. Allow a request for triage or an explicitly enabled work order subject to normal permissions, approvals and M6 rule limits. Attach the triggering reading, asset, time and any associated stop. Reuse the existing open response to the same episode across retries, simultaneous reports and matching inspection work. Recovery ends the relevant alert condition. It never signs off a repair or an inspection recheck.

**Reporting rules**

| Question | Calculation and limits |
|---|---|
| How long did the machine stop? | Keep full elapsed recorded downtime, clipped to the selected dates. Show event count, reasons, unknowns, current status and sources. |
| How much scheduled time was lost? | Intersect merged stops with the effective site calendar and asset overrides for shifts, exceptions or continuous service. Use site time and elapsed durations across daylight changes. Keep historical schedules. Show planned and unplanned losses separately. |
| Was it available when scheduled? | For a covered schedule, divide scheduled time less stopped time within it by scheduled time. A scheduled window already excluded for maintenance cannot be deducted again. No schedule, zero scheduled hours or gaps that affect the answer mean no definitive percentage. Label the basis of manual records. |
| How often did this machine fail? | Divide trustworthy operating hours by confirmed failure episodes on this asset for the same interval. Count each onset once. A counter reset, incomplete failure evidence or missing runtime must be resolved before showing measured MTBF. Show verified hours and zero failures without an infinite or zero mean. |
| How long did recovery take? | Average the full elapsed duration of completed failure stops restored during the period. Show the number included and those still open. Keep labour time, all-stop duration and recorded gaps separate. A fault without a qualifying failure stop contributes no invented recovery interval. |

Keep legacy Time between stops and Time to repair calculations and their existing targets. Explain their calendar-gap and all-stop meanings. Never silently apply those targets to the new failure measures. Show definitions, source coverage and authorized evidence in Reports, pins, exports and Ask Hum. No weekly review is required.

## Testing Decisions

Use invented records. Check the same site and permissions across web, iPhone and Android. Exercise offline actions on the phones. Inspect saved results from a second authorized account. These checks describe the expected product behavior. They have yet to run on the complete implementation.

| Check | What must be observable |
|---|---|
| 1. Replay Friday | One job unfinished, three finishes, one of two commitments met, two jobs outside the plan, two outage hours and one recheck. The original late sync counts once. Repeat the work calculation over a day, month and custom dates without changing the locked schedule. |
| 2. Reopen and approve | Start with one unfinished, add two, finish two and reopen one. Two remain. Signing off later leaves the first finish date intact. Cancel one unfinished job and the remaining count falls to one. Verify imported events by original dates and disclose an unknowable opening balance. Separately, finish one job twice with a return from Complete to In progress in between. Show two finishes, one return and zero unfinished. |
| 3. Wait and report | A three-day job has a two-hour hold. Only two hours appear under the reason. The hold adds no machine downtime. Split a hold at a selected date boundary. Use incomplete historical data to show a known interval under Unknown with a limitation. New holds still require a reason. |
| 4. Check coverage | Four in service, one in storage. One active direct plan, one different machine on a route, one deliberate exception and one inactive import. Show two of four covered even with all due work on time. A second plan on a covered machine leaves the count unchanged. |
| 5. Check stop capture | Complete a routine job, a non-stopping breakdown, an uncertain breakdown and one with a recorded outage. No extra prompt on the first or last. Neither middle case invents an outage. Test Yes offline and retry twice. A supervisor without stop entry rights can finish and leave details to an eligible technician. Verify one stop after entry. A location-only job retains the answer and location with no stop or pending action. |
| 6. Compare equipment | Six ten-minute jams outrank one four-hour incident by frequency. The four-hour incident leads by time lost. Three seal-leak jobs with one stop remain three jobs and one stop. |
| 7. Resolve a dispute | Friday’s overlapping outage contributes two unknown hours. After restart, follow the dispute from Reports to both sources. An authorized correction moves both hours to unplanned once. Return to the same filters with two hours total and no open dispute. |
| 8. Recheck offline | Save a high reading offline. Sync twice with automated follow-up enabled. Link one repair. Completion leaves a recheck visible. Another high result keeps it open. A normal result resolves it. Check a waiver separately under check 16. |
| 9. Protect request access | A staff member permitted to see one of two similar requests sees only one and can still submit. A guest and a public requester see no new hint. |
| 10. Disrupt the week | Two jobs claim one seal and one technician has overlapping work. Reallocate the reserved seal to the breakdown’s existing request. Both jobs still request one. Only the breakdown holds one and only standby lacks one. Issue once, retry and confirm zero on hand. Withhold a ready label for an unconfirmed kit. Show a genuine replacement when available. Preserve the displaced job and original plan. |
| 11. Rank the repair | An older matching issue appears ahead of three newer unrelated breakdowns on the same pump. Repeat without AI and with limited offline history. Open the cited job and check the suggested remedy. |
| 12. Check AI scope | One planned hour, two unplanned and three unknown yield two confirmed unplanned and three unknown. An unsupported restriction produces an explanation. Check the links as a user with fewer permissions. |
| 13. Return to Reports | Pin, filter, open a job, assign through existing controls and return. Current records reflect the change. Filters and position persist. For identical scope Home, Reports and permitted exports agree, including missing data. A snapshot retains the captured figures. A restricted user cannot infer labour cost. |
| 14. Look back beyond the selection | Friday and Monday have distinct breakdown jobs for the same seal leak. Select Monday only. Flag the repeat and link to Friday. Count only Monday’s job. A reopening, an unrelated fault or a sole prior match 31 days earlier creates no warning. |
| 15. Cross a period boundary | One stop starts an hour before the boundary and ends two hours after. Show one start and one hour before, then zero starts, one carried outage and two hours after. Time to repair uses three hours in the restart period. Repeat across a site week and month. |
| 16. Check waiver authority | A technician allowed to mark work Complete but unable to Close cannot waive the recheck. An authorized closer without a reason cannot waive it either. A reasoned waiver records who and when. Automatic closure leaves the finding visible. |
| 17. Identify the failure | Record the same pump leak against a seal and a casing within 30 days. Use one component asset and one list entry. Show both, one repeat warning and a working filter. No additional asset or cost appears. Accept Cause unknown offline. Distinguish it from Other with words and a missing imported cause. |
| 18. Track a temporary fix | Finish a temporary clamp repair without a follow-up. Link a repair later and retry sync. Keep one linked job. An unanswered outcome, another temporary fix or cancellation leaves the flag. Confirm resolution on completion and reopen. The flag returns. Record resolution elsewhere with a supervisor reason. A separate recheck stays open. On the Closed repair, sync a late temporary report, no and “unsure”. Each returns the flag at once. Dismiss all but one and it stays. Dismiss the last and it clears. Accept one and it stays. A late yes waits. The job keeps its status, finish time and finisher. |
| 19. Compare work mix | One breakdown takes two hours and one preventive job takes eight. Show 50% each by job and 20% versus 80% by hours. A third completed job missing time adds to jobs only and discloses the gap. A return and second finish add no distinct job. |
| 20. Compare estimates | Six hours planned, nine after start, ten worked. Show four hours over plan. In a separate job, four March hours and two April hours give two worked in April and six for the April completion comparison. Reopen and finish again. Count one comparable job. Exclude missing originals or missing actuals with reasons. |
| 21. Trace a wait | One eight-hour hold names two parts, including a bearing reserved elsewhere. Show eight hours once, both links and no inferred stockout. Repeat with no part identified. Issue three identical units and return one. Reconcile two net units, current shortages and distinct affected jobs. |
| 22. Reconcile spend | A pump has $4,000 repairs, $1,000 preventive and $500 direct. Show $5,500. Return $100 of repair parts in the same interval. Show $5,400 once across both breakdowns. Repeat with missing rates, then restricted labour access. Prevent inference through comparisons and export. |
| 23. Open Reports | Without setup find all six areas. Start with 30 site days and the prior 30. Disable comparison and choose custom dates. Return directly, then follow a dated Home link. Explain 50% for one of two PM cycles over 12 weeks versus zero of one over 30 days. Label current coverage separately. Move site-wide PM coverage outside results filtered by job priority. |
| 24. Interpret partial evidence | Show “12 known labour hours · 3 of 17 jobs estimated” and open the 14 missing estimates. Filter to three jobs with only one estimate of six hours. Show six known hours for one of three in both headline and footer. Check zero estimates available separately. No unsupported improvement claim. |
| 25. Follow the drivers | A motor stops twice for 60 and 30 minutes. A palletizer stops once for 120. Show the motor for frequency, palletizer for time lost, 3.5 hours total and three source intervals. One recorded day yields a ranked breakdown and coverage note. Add history with a gap and verify the gap remains. Test an empty site too. |
| 26. Navigate at scale | Use 210 assets and 2,023 jobs including 2,017 in backlog. Search, sort and page the results. Verify 243 P2 jobs across pages. Open one and return to the same position. Check the contributor and record path from every area with keyboard, screen reader and phone controls. |
| 27. Record without a job | Scan as an authorized operator, start a stop offline and record a restart without creating a job. Sync twice. Show one interval. Verify public, unauthorized and revoked access, plus the existing assigned technician path. |
| 28. Connect MQTT | Publish simulated running, stopped and restarted states through a real test broker. Reconnect, replay and repeat a retained state. One interval, no duplicate or invented restart. |
| 29. Receive HTTPS | Send timestamped events through the deployed test endpoint and retry. Reject invalid units, unapproved writes and a wrong-site asset. Validate one authorized event and an explicit rejection reason. |
| 30. Read OPC UA | Subscribe to a software reference server. Simulate changes, bad quality and reconnect. Restore the subscription. Confirm source time, visible gaps and zero control writes. |
| 31. Test mappings | Replay one shared fixture across each connection on Cloud-equivalent and self-hosted test installations. Map state, faults, hours, cycles and condition readings. Test a partial mapping. The sample machine and previews produce zero live effects. Show realistic results after activation. |
| 32. Distinguish noise and outages | With a 30-second stop threshold, a five-second change creates no stop. A sustained stop at 10:00 is recorded from 10:00. A missed heartbeat indicates a gap. Recovery of the connection alone never establishes a restart. A high temperature alone adds no downtime. |
| 33. Reconcile accounts | A missed stop entered as 08:00 to 09:00 overlaps a late machine interval of 08:05 to 09:00. Show 55 minutes agreed and five disputed. Preserve both accounts and a supervisor correction. Link a repair without inflating time. Keep two separate later stops distinct. |
| 34. Attribute a failure | A failed upstream motor stops a healthy conveyor for 20 minutes. Record both impacts, one motor failure, zero conveyor failures and no claim of 40 minutes of line loss. Test unknown cause and a planned changeover separately. |
| 35. Respond once | Preview a fault, then verify default alert, request and enabled work order separately. Repeated codes, an existing matching repair and reconnect retries cannot duplicate work. Open evidence. Restore the machine and confirm the job and recheck remain open. |
| 36. Check scheduled loss | Stop 4 pm to 7 pm with a 9 am to 5 pm shift. Show three elapsed hours, one scheduled hour lost and 87.5% availability across the covered shift. Check a continuous override, a calendar exception, midnight, daylight changes, gaps and a missing calendar. |
| 37. Verify reliability | In a covered interval 100 runtime hours and two failures yield 50 operating hours per failure. Completed failure stops of 30 and 90 minutes average 60 minutes. A separate planned stop changes neither failure count nor restoration mean. Repeat with zero failures, a reset, unknown failure classification and missing runtime. |
| 38. Inspect evidence | Trace values to their sources, confirm that a late backfill repairs eligible history without obsolete actions, and compare Reports, export and Ask Hum under restricted access. Check simulated events cannot leak into live totals. |

### Combined checks

Replay Friday with AI off, delayed uploads and a restricted viewer. Reconcile permitted exports and restore a clean copy. Label current coverage with its effective date when history cannot reconstruct past coverage.

- **Repair history.** Prove ranking with native jobs first. Once [work order import](https://github.com/akinduroifedayo/hum/issues/1489) is available, repeat check 11 with an imported Closed job. Check its original date, matching code and link. Try a restricted account and a missing code.
- **Inspection follow-up.** Repeat check 8 with a checklist result and a confirmed meter reading on one job. Race manual follow-up with two deliveries of the same qualifying event. Only the meter finding links to the single automated repair. Leave the checklist finding available for manual action. With two meter readings and only one above the rule threshold, only that one creates a finding. Without a rule, test a checklist limit separately.

## Success Metrics

- **Record integrity.** Compare source jobs, stock movements, timestamps, findings and hours with the fixture after retries. Record any missing, duplicated or misclassified entry.
- **Field effort.** Retain the existing under-30-second routine close-out target with photo and voice through local save. Measure online and offline. Count additional prompts on unrelated routine jobs. Expected additional prompts are zero.
- **Management usefulness.** Ask a supervisor to explain the 50% result, name the job still waiting, identify the unknown hours and locate the recheck. Compare correct answers, time and navigation with the current workflow on the same records.
- **Assistance quality.** Compare retrieval of the matching repair and fidelity to requested filters with and without AI. Record unsupported claims or hidden scope changes. No new performance threshold is assumed.
- **Reports comprehension.** Without building a report, identify both equipment leaders, explain the 12 known hours, locate missing inputs and trace the cost change. Compare answers and time with the original overview. Record misleading scope or coverage claims.
- **Connection integrity.** Replay the same known events through all three paths. Reconcile starts, durations, lost scheduled time, failure counts and triggered work. Record missing or duplicate effects and observed delivery lag. Software evidence establishes protocol behaviour only.

## Out of Scope

No dedicated weekly review, additional dashboard suite, automatic rescheduling, automatic stock reassignment, new assistant, independent assignment system or general search project. Leave production-loss accounting, failure prediction, causal analysis, certification and shutdown planning for later. Bring the MQTT running-hours feed forward from V2 and include HTTPS and OPC UA in Launch 1. Other roadmap items stay where they are. No date commitment follows.

Defer historical stockout duration, turnover and supplier lead time until historical balances and receipt dates can be verified.

No Hum hardware kit, controller commands, arbitrary controller drivers, predictive maintenance, full production scheduling or overall equipment effectiveness suite. Prove software against simulated equipment. Claim support for a particular gateway or machine model only after checking that setup in the field.

## Open Questions

Engineering still has to establish supported software versions, event rates, storage limits and reconnect capacity through testing. Device-specific validation remains separate. No connector is represented here as shipped.
