# Hum M6.5 | From a breakdown to the weekly review

**V1 Launch 1 · 29 December 2026**

## Problem Statement

A technician can fix a pump without proving that the vibration that triggered an inspection concern has gone away. A planner can keep the crew busy and still miss a commitment. A supervisor needs to see both stories and know who acts next. Today, answering that question can mean piecing together an inspection, repair history, a weekly plan and stock records.

## Solution

Use the records the crew already creates. Bring the problem and previous repairs to the machine, help the planner choose work that can actually start and give the supervisor one weekly review in Reports. Lead with decisions and owners. Every number opens the records behind it. Keep reminders and follow-up out of routine close-out unless there is a genuine exception.

### Friday at the plant

This is an invented shift in Chicago time. The week starts with three unfinished jobs. The inspection route and standby pump service are on the locked plan. A fan repair is available in the backlog. The only new job is the pump breakdown.

| Time | What happens | What Hum should preserve |
|---|---|---|
| 7:15 am | Maya finishes the route. Pump 1 has a high vibration reading. | Credit the inspection. Show the reading for follow-up. |
| 8:00 am | Pump 1 stops. A staff member sees an existing seal-leak request and opens it. A planner takes it through triage. | One breakdown job. A matching request remains a suggestion. Nobody has concluded the leak caused the vibration. |
| 8:15 am | The breakdown and standby service need the last seal. The planner prioritizes the breakdown. | An authorized person handles the single reservation. Show the standby job’s shortage, next owner and expected delivery if known. Retain its original commitment. |
| 9:00 am | The planner assigns the ready fan repair to the available technician. | The fan work fits the opening and ends at 10:30 am. It stays outside the original plan. |
| 10:15 am | Maya finishes the pump job offline. It syncs at 1 pm. A supervisor has linked the reading to the repair. | Preserve the completion time, part issue, work record and evidence once. The original reading now needs a recheck. |
| 3:00 pm | Two reports of the same outage span 8–9:30 am and 8:30–10 am. The crews disagree about its type. | Show one two-hour outage awaiting classification. Both entries remain accessible. Do not report either crew’s account as settled. |

**What the supervisor sees first**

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
10. As a supervisor, I want to see decisions and owners first so that the meeting ends with someone responsible for each action.
11. As a manager, I want unfinished work, recent completions and review queues separated so that I can explain the week.
12. As a maintenance lead, I want coverage alongside on-time performance so that a perfect score cannot hide an uncovered machine.
13. As a reliability lead, I want repeat problems, stop counts and hours lost side by side so that I can distinguish frequent faults from long outages.
14. As a report reader, I want answers that retain my filters and show gaps so that I know which conclusions the evidence supports.

## MVP Scope

| Work area | Preserve or verify under existing commitments | M6.5 change |
|---|---|---|
| Request and repair | Existing request triage, equipment records, coded close-out, previous fixes and offline saving | Permitted matches before submission, equipment summary and problem-first matching |
| Inspection and reliability | Existing stop times, corrections, checklist completion, optional corrective work and authorized reports | Classify stops, expose repeat issues, carry findings through recheck |
| Planning and stock | Existing readiness, permissions, stock controls, schedule history and purchasing | Surface conflicts, ready replacements and displaced work with a clear next action |
| Weekly review | Existing Home, reports, filters, targets, record links, comparisons and exports | One pinnable review, reconciled unfinished work, delay reasons and separate PM coverage |
| AI | Existing Ask Hum, cited suggestions, manual alternatives and confirmation rules | Preserve report meaning, expose missing data and surface more relevant repair evidence |

**Existing risks stay with their original work.** Verify [delayed PM sync](https://github.com/akinduroifedayo/hum/issues/1044), [close-out and parts](https://github.com/akinduroifedayo/hum/issues/1632), [interrupted purchasing](https://github.com/akinduroifedayo/hum/issues/1417) and [stock reconciliation](https://github.com/akinduroifedayo/hum/issues/1122). These references establish what to verify and do not assert that every issue still reproduces.

## Implementation Decisions

Use the [V1 rules](hum-v1.md) and [Reports rules](reports.md) except where this specification changes the behavior. No storage, API or reporting engine redesign is assumed.

### A. Weekly review and preventive maintenance

- Offer one ready-made review in Reports. Pinning to Home is optional. Preserve existing layouts. Show critical equipment still down, repeat issues, rechecks, uncovered equipment and displaced work with owners or “Unassigned”. Open the authorized record for action and restore site, dates, filters and position on return. Link to planning, preventive maintenance (PM), parts, costs and reliability.
- Treat the opening and closing counts as work still requiring crew action. Count new work orders once, exclude unconverted requests, include work on hold and show cancellations separately. Count the actual transition to Complete at the site, including a late sync. Sign-off on Monday does not shift Friday’s completion. Closed after Complete adds nothing. A return from Closed or Complete to In progress adds work back. A move between two unfinished states adds nothing. A second finish removes the job again. Opening unfinished plus new jobs and returns, minus finishes and cancellations from unfinished, equals closing unfinished. Show movements separately from distinct jobs.
- Keep scheduled commitments, planning backlog and pending review distinct. Show recorded hold time within the period by reason, with unknown reasons explicit. Never infer waiting from job age. If history cannot establish an opening balance, show the current list with the limitation. Preserve dated snapshots when live data changes.
- Show all in-service machines, critical first. Count each once if covered by an active direct plan or applicable active route checkpoint. Identify paused plans and imported plans awaiting activation. Separate stored equipment. A supervisor may document an intentional exception with name and reason. The machine stays in the population and outside the covered count. No automatic activation. PM compliance continues to score due cycles separately.
- Keep existing dates, targets and cost permissions. Distinguish unknown, restricted and zero values. Filtered totals do not acquire site-wide targets. Full authoring remains on web. Support inspection and navigation on web, iPhone and Android.

### B. Equipment history and inspection follow-up

- Show the problem, attempted remedy, recorded stops and hours on the equipment page. Group distinct breakdown jobs by machine and recorded problem. A reopened job is still one job. Let readers inspect the original wording behind “Other”. Similar descriptions alone cannot establish a cause.
- **Repeat warning.** For a breakdown in the selected period, look back 30 days from that breakdown for another distinct job on the same machine with the same specific recorded problem. Show the matching job and date within existing access. A shared “Other” label alone is insufficient. Keep earlier jobs outside the selected period out of its totals.
- Only ask “Did the machine stop?” when finishing a breakdown that has no stop record. On an eligible machine, Yes opens stop entry for an authorized assigned technician. If the finisher lacks permission, save the answer, allow completion and show that details await an eligible technician on the same job. Clear the pending action once the technician records the stop. If the job has no linked machine or cannot accept a stop, keep the answer, explain the limitation and allow completion without a pending action. Never change the location or invent a machine. A retry must preserve one answer and at most one stop. No and Unknown add no invented times. Classify an actual stop once as planned, unplanned or unknown. Retain unknown history. Routine close-out is unchanged.
- Count one continuous outage per machine and its overlapping hours only once. Keep both sources, disputed types as unknown and supervisor corrections with attribution and reason. Keep a dispute visible in the weekly review even after restart. Show its supervisor or Unassigned. Open both sources for correction and restore the filtered review afterward. Unknown history alone does not indicate a dispute. Show ongoing outages and elapsed time so far. Retain existing definitions for Time to repair and Time between stops. Compare event frequency and hours by machine and recorded cause, with links back to evidence.
- **Week boundaries.** Count a new stop in the site week when the interruption began. Allocate only the hours in each week. Label a continuing outage as carried over, including when the new week has no new stops. Keep the full repair duration in the restart period under the existing Time to repair definition.
- Keep failed steps and out-of-range readings visible after inspection completion. Allow linking, creating work or a documented no-action decision. Check existing automation before offering another repair. Match a confirmed route meter reading to its site, original reading ID and applicable rule threshold. Preserve the triggering condition. A usage flag or a reading without a matching rule does not establish a meter range finding. A checklist result uses its own ID and step limit. Keep uncertain matches visible for manual review. Never match on the job alone. For abnormal readings, show linked work while active and a recheck after completion. Show the responsible person or Unassigned. A normal follow-up reading from a person authorized to record it resolves the recheck. A still-abnormal reading keeps it open.
- **Waivers.** Skipping an abnormal reading’s recheck requires permission to Close the job and a recorded reason. Apply this to no-action decisions that would bypass a required recheck. Record the person and time. Distinguish a waiver from a normal reading. Neither permission to mark work Complete nor automatic closure waives a recheck. Preserve the original reading, dates and inspection result.

### C. Requests, planning and shift handover

- Show a possible open request only to staff already permitted to read it. Keep the option to submit anyway. Reveal no hidden counts or details. Public and guest flows stay unchanged. Triage remains with the planner.
- Identify competing claims on the last spare and confirmed time conflicts. Name the affected jobs within access limits. Explain uncertainty when only a shift is known. Use existing authorization for any transfer, assignment or schedule change. Recheck availability when confirming. Filling an existing shortage must satisfy that request exactly once. Preserve the displaced demand and keep independent requests separate.
- Show work that fits available time, crew and applicable readiness checks. If none qualifies, explain missing checks on near matches separately. A missing kit is never ready. Preserve all permit and lockout restrictions. The planner chooses. Show the displaced job, reason, next owner and expected part date if known without rewriting the original plan or silently changing status.

### D. Assistance inside existing tasks

- Apply access and Complete or Closed eligibility before ranking. On the same machine, rank a matching specific recorded problem ahead of work type and recency before taking the first three. Keep the existing fallback when the problem is unknown, the limit of three and the existing same-site fallback. Link the source jobs. Offline, identify the available saved history. AI may summarize permitted evidence and cite the relevant manual page when available. It cannot invent a cause or mark a safety check complete.
- Preserve the requested measure, site, time and filters from question to answer and chart. If a filter is unavailable, say so before offering a wider view. Show confirmed unplanned hours and unknown hours separately. Cite the rows behind the answer. Retain manual reporting, matching, planning and repair workflows with AI off.

## Testing Decisions

Use invented records. Check the same site and permissions across web, iPhone and Android. Exercise offline actions on the phones. Inspect saved results from a second authorized account. These checks describe the expected product behavior. They have yet to run on the complete implementation.

| Check | What must be observable |
|---|---|
| 1. Replay Friday | One job unfinished, three finishes, one of two commitments met, two jobs outside the plan, two outage hours and one recheck. The original late sync counts once. |
| 2. Reopen and approve | Start with one unfinished, add two, finish two and reopen one. Two remain. Signing off later leaves the first finish date intact. Cancel one unfinished job and the remaining count falls to one. Separately, finish one job twice with a return from Complete to In progress in between. Show two finishes, one return and zero unfinished. |
| 3. Wait and report | A three-day job has a two-hour hold. Only two hours appear under the reason. The hold adds no machine downtime. Split a hold at the week boundary. Use incomplete historical data to show a known interval under Unknown with a limitation. New holds still require a reason. |
| 4. Check coverage | Four in service, one in storage. One active direct plan, one different machine on a route, one deliberate exception and one inactive import. Show two of four covered even with all due work on time. A second plan on a covered machine leaves the count unchanged. |
| 5. Check stop capture | Complete a routine job, a non-stopping breakdown, an uncertain breakdown and one with a recorded outage. No extra prompt on the first or last. Neither middle case invents an outage. Test Yes offline and retry twice. A supervisor without stop entry rights can finish and leave details to an eligible technician. Verify one stop after entry. A location-only job retains the answer and location with no stop or pending action. |
| 6. Compare equipment | Six ten-minute jams outrank one four-hour incident by frequency. The four-hour incident leads by time lost. Three seal-leak jobs with one stop remain three jobs and one stop. |
| 7. Resolve a dispute | Friday’s overlapping outage contributes two unknown hours. After restart, follow the dispute from the review to both sources. An authorized correction moves both hours to unplanned once. Return to the same filters with two hours total and no open dispute. |
| 8. Recheck offline | Save a high reading offline. Sync twice with automated follow-up enabled. Link one repair. Completion leaves a recheck visible. Another high result keeps it open. A normal result resolves it. Check a waiver separately under check 16. |
| 9. Protect request access | A staff member permitted to see one of two similar requests sees only one and can still submit. A guest and a public requester see no new hint. |
| 10. Disrupt the week | Two jobs claim one seal and one technician has overlapping work. Reallocate the reserved seal to the breakdown’s existing request. Both jobs still request one. Only the breakdown holds one and only standby lacks one. Issue once, retry and confirm zero on hand. Withhold a ready label for an unconfirmed kit. Show a genuine replacement when available. Preserve the displaced job and original plan. |
| 11. Rank the repair | An older matching issue appears ahead of three newer unrelated breakdowns on the same pump. Repeat without AI and with limited offline history. Open the cited job and check the suggested remedy. |
| 12. Check AI scope | One planned hour, two unplanned and three unknown yield two confirmed unplanned and three unknown. An unsupported restriction produces an explanation. Check the links as a user with fewer permissions. |
| 13. Return to the review | Pin, filter, open a job, assign through existing controls and return. Current records reflect the change. Filters and position persist. Home, Reports and permitted exports agree. A restricted user cannot infer labour cost. |
| 14. Look back across weeks | Friday and Monday have distinct breakdown jobs for the same seal leak. Monday’s review flags the repeat and links to Friday. It counts only one job this week. A reopening, an unrelated fault or a sole prior match 31 days earlier creates no warning. |
| 15. Cross a site week boundary | A single stop begins one hour before the boundary and ends two hours after. The first week has one new stop and one hour. The next has zero new stops, one carried outage and two hours. Time to repair reflects the full three hours in the restart week. |
| 16. Check waiver authority | A technician allowed to mark work Complete but unable to Close cannot waive the recheck. An authorized closer without a reason cannot waive it either. A reasoned waiver records who and when. Automatic closure leaves the finding visible. |

### Combined checks

Replay Friday with AI off, delayed uploads and a restricted viewer. Reconcile permitted exports and restore a clean copy. Label current coverage with its effective date when history cannot reconstruct past coverage.

- **Repair history.** Prove ranking with native jobs first. Once [work order import](https://github.com/akinduroifedayo/hum/issues/1489) is available, repeat check 11 with an imported Closed job. Check its original date, matching code and link. Try a restricted account and a missing code.
- **Inspection follow-up.** Repeat check 8 with a checklist result and a confirmed meter reading on one job. Race manual follow-up with two deliveries of the same qualifying event. Only the meter finding links to the single automated repair. Leave the checklist finding available for manual action. With two meter readings and only one above the rule threshold, only that one creates a finding. Without a rule, test a checklist limit separately.

## Success Metrics

- **Record integrity.** Compare source jobs, stock movements, timestamps, findings and hours with the fixture after retries. Record any missing, duplicated or misclassified entry.
- **Field effort.** Retain the existing under-30-second routine close-out target with photo and voice through local save. Measure online and offline. Count additional prompts on unrelated routine jobs. Expected additional prompts are zero.
- **Management usefulness.** Ask a supervisor to explain the 50% result, name the job still waiting, identify the unknown hours and locate the recheck. Compare correct answers, time and navigation with the current workflow on the same records.
- **Assistance quality.** Compare retrieval of the matching repair and fidelity to requested filters with and without AI. Record unsupported claims or hidden scope changes. No new performance threshold is assumed.

## Out of Scope

No additional dashboard suite, automatic rescheduling, automatic stock reassignment, new assistant, independent assignment system or general search project. Leave operating-hour reliability modelling, production-loss accounting, failure prediction, causal analysis, certification and shutdown planning for later. Keep M7 and V2 boundaries. No change to the launch date or release checks.
