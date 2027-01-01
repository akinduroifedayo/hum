// What every page and sheet of Reports and PM compliance said, in order, before
// #1350 redrew them: `[button]`, `# heading`, `field = value`, plain words.
// Recorded from the screens as they were; `phone-reports-1350.test.ts` names
// what moved on purpose. #1731 changed what Reports says of its dates here. A line in round brackets that names a part of
// `parts` stands for its lines.

export const parts: Record<string, string> = {
  "the top of Reports": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
`,
  "Open by priority": `
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 3, 22 Nov 2026 2]
[P2, now 5, 22 Nov 2026 4]
[P3, now 2, 22 Nov 2026 2]
[P4, now 2, 22 Nov 2026 1]
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
`,
  "Open work": `
# Open work
[Open Backlog]
[Replace the infeed belt, WO-2601, Open 2 days, P1, In progress, 1.5 h, CS-3 Case Sealer CS-3, Line 3]
[Clean the vacuum pump, WO-2606, Open 27 days, P1, To plan, Needs a duration, Line 4]
[Reset the light curtain, WO-2611, Open 52 days, P1, To plan, 11.5 h, PL-1 Palletizer 1, Line 4]
[Fix the leak on the filler, WO-2602, Open 7 days, P2, To plan, 2.5 h, Line 4]
[Align the outfeed rollers, WO-2603, Open 12 days, P2, To plan, 3.5 h, PL-1 Palletizer 1, Line 4]
[Swap the photo eye, WO-2607, Open 32 days, P2, In progress, 7.5 h, PL-1 Palletizer 1, Line 3]
[Grease the lift bearing, WO-2608, Open 37 days, P2, To plan, 8.5 h, Line 4]
Change the pusher seal, WO-2612, Open 57 days, P2, To plan, 12.5 h, Line 4
[Replace a guard switch, WO-2604, Open 17 days, P3, In progress, 4.5 h, Line 3]
[Check the pallet stops, WO-2609, Open 42 days, P3, To plan, 9.5 h, CS-3 Case Sealer CS-3, Line 4]
12 work orders, Labour hours: 77.5 h
[Show all 12]
Every work order that is approved, scheduled or in progress. Target: at most 10 work orders. Target: at most 60.0 labour hours. Last refreshed 22 Dec 2026, 09:00
`,
  "Open by priority in Reports, earlier readings lost": `
# Open by priority
Now, 22 Dec 2026, 09:00
[P1: 3]
[P2: 5]
[P3: 2]
[P4: 2]
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
`,
  "Backlog trend": `
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 12
Previous period · 22 Nov 2026: 9
[Earlier date · 19 Dec 2026: 7]
[Later date] dimmed
Now, This period 12, Previous period 9
[19 Dec, This period 7, Previous period 7]
[16 Dec, This period 10, Previous period 10]
[13 Dec, This period 7, Previous period 7]
[10 Dec, This period 10, Previous period 10]
[7 Dec, This period 7, Previous period 7]
[4 Dec, This period 10, Previous period 10]
[1 Dec, This period 7, Previous period 7]
[28 Nov, This period 10, Previous period 5]
[25 Nov, This period 7, Previous period 8]
Each date shows Backlog at the end of that day. The last one is now.
`,
  "the top of Reports, no signal": `
22 Dec 2026
No connection
Loaded 22 Dec 2026, 09:00
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
`,
  Priority: `
# Priority
[All priorities] chosen
[P1]
[P2]
[P3]
[P4]
[Cancel]
`,
  "Open by priority in Reports, PMs due": `
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 3, 22 Nov 2026 2]
[P2, now 5, 22 Nov 2026 4]
[P3, now 2, 22 Nov 2026 2]
[P4, now 2, 22 Nov 2026 1]
[Open work]
[PMs due] chosen
`,
  "PMs due": `
# PMs due
[Open PM compliance]
[Inspect the seals, On time · done 5 Dec · PM-0121 · Palletizer 1 · Packaging crew · due 5 Dec 2026]
[Clean the belts, Late · done 11 Dec, 3 days after the window closed · PM-0122 · Case Sealer CS-3 · Packaging crew · due 6 Dec 2026]
[Monthly gearbox oil check, On time · done 7 Dec · PM-0123 · Palletizer 1 · Packaging crew · due 7 Dec 2026]
[Inspect the seals, On time · done 8 Dec · PM-0124 · Case Sealer CS-3 · Packaging crew · due 8 Dec 2026]
[Clean the belts, Overdue · PM-0125 · Palletizer 1 · Packaging crew · due 9 Dec 2026]
5 cycles, 23 Nov to 22 Dec 2026
Cycles that were due.
`,
  "Views and reports": `
# Views and reports
Find a report = (Find a report)
[All] chosen
[Favorites]
[Shared with you]
[Yours]
`,
  "Custom reports": `
# Custom reports
[Line report 1, By Sample Planner · weekly]
[Line report 2, By Sample Planner · Favorite]
[Line report 3, By Sample Planner]
Published reports open to you at this site. Create and edit them in Hum on the web.
`,
  Backlog: `
# Backlog
[Line 3, urgent first, 2 filters]
[Actions for Line 3, urgent first]
Your own views at this site. Only you see them.
`,
  "PM compliance": `
# PM compliance
[Packaging crew, 90 days, Last 90 days · 1 filter]
[Actions for Packaging crew, 90 days]
View name = ()
Saves the filters, sort and measure. The period and arrangement aren’t part of a view.
[Save current Backlog view]
`,
  "Period and filters": `
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[Open work] chosen
[Every chart]
`,
  "Work orders in the backlog": `
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Pin Work orders in the backlog to Home]
[How this is worked out]
`,
  "The records": `
# The records
14 work orders
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-01 Conveyor 1, Location: Line 3, Assignee: Packaging crew
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-13 Conveyor 13, Location: Line 3, Assignee: Packaging crew
WO-2606 Clean the vacuum pump, Priority: P1, Status: To plan, Estimated labour: Needs a duration, Asset: CV-06 Conveyor 6, Location: Line 4
WO-2611 Reset the light curtain, Priority: P1, Status: To plan, Estimated labour: 11.5 h, Asset: CV-11 Conveyor 11, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-02 Conveyor 2, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-14 Conveyor 14, Location: Line 4
WO-2603 Align the outfeed rollers, Priority: P2, Status: To plan, Estimated labour: 3.5 h, Asset: CV-03 Conveyor 3, Location: Line 4
WO-2607 Swap the photo eye, Priority: P2, Status: In progress, Estimated labour: 7.5 h, Asset: CV-07 Conveyor 7, Location: Line 3, Assignee: Packaging crew
WO-2608 Grease the lift bearing, Priority: P2, Status: To plan, Estimated labour: 8.5 h, Asset: CV-08 Conveyor 8, Location: Line 4
WO-2612 Change the pusher seal, Priority: P2, Status: To plan, Estimated labour: 12.5 h, Asset: CV-12 Conveyor 12, Location: Line 4
4 more records in the report
[View records behind The records]
[Pin The records to Home]
[How this is worked out]
Home shows charts as published, without your changes here.
`,
  "Period and filters in A report, its second page": `
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[Open work]
[Every chart] chosen
`,
  "Labour hours in the backlog": `
# Labour hours in the backlog
81.5 h
[View records behind Labour hours in the backlog]
[Pin Labour hours in the backlog to Home]
[How this is worked out]
`,
  "PM compliance in A report, its second page": `
# PM compliance
67%, 60% in the previous period
Mon 21 Dec to Tue 22 Dec so far, PM compliance: 50%, Previous period: 33%
Mon 14 Dec to Sun 20 Dec, PM compliance: 33%, Previous period: 100%
Mon 7 Dec to Sun 13 Dec, PM compliance: None due, Previous period: 67%
Mon 30 Nov to Sun 6 Dec, PM compliance: 100%, Previous period: 67%
Mon 23 Nov to Sun 29 Nov, PM compliance: 67%, Previous period: 0%
[View records behind PM compliance]
[Pin PM compliance to Home]
[How this is worked out]
`,
  "PM compliance in A report, its second page, again": `
# PM compliance
67%, 60% in the previous period
Mon 23 Nov to Sun 29 Nov, On time: 2 records, Overdue: 1 record
Mon 30 Nov to Sun 6 Dec, On time: 3 records, Overdue: 0 records
Mon 7 Dec to Sun 13 Dec, On time: None due, Overdue: None due
Mon 14 Dec to Sun 20 Dec, On time: 1 record, Overdue: 2 records
Mon 21 Dec to Tue 22 Dec so far, On time: 1 record, Overdue: 1 record
[View records behind PM compliance]
[Pin PM compliance to Home]
[How this is worked out]
`,
  "Work orders in the backlog in A report, its second page": `
# Work orders in the backlog
14 work orders
CV-01 Conveyor 1, 1 work order
CV-10 Conveyor 10, 1 work order
CV-11 Conveyor 11, 1 work order
CV-12 Conveyor 12, 1 work order
CV-13 Conveyor 13, 1 work order
CV-14 Conveyor 14, 1 work order
CV-02 Conveyor 2, 1 work order
CV-03 Conveyor 3, 1 work order
CV-04 Conveyor 4, 1 work order
CV-05 Conveyor 5, 1 work order
[Show all 14]
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Pin Work orders in the backlog to Home]
[How this is worked out]
Home shows charts as published, without your changes here.
`,
  "Period and filters in A report, its period": `
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[Cancel]
`,
  "Period and filters in A report, what it compares with": `
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[]
`,
  "Period and filters in A report, no signal": `
# Period and filters
Period, Last 30 days
Compare with, Full previous period
Asset, All
Location, All
Priority, All
Assignee, All
Crew, All
[Open work] chosen
[Every chart]
`,
  "Work orders in the backlog in A report, no signal": `
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[How this is worked out]
`,
  "The records in A report, no signal": `
# The records
14 work orders
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-01 Conveyor 1, Location: Line 3, Assignee: Packaging crew
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-13 Conveyor 13, Location: Line 3, Assignee: Packaging crew
WO-2606 Clean the vacuum pump, Priority: P1, Status: To plan, Estimated labour: Needs a duration, Asset: CV-06 Conveyor 6, Location: Line 4
WO-2611 Reset the light curtain, Priority: P1, Status: To plan, Estimated labour: 11.5 h, Asset: CV-11 Conveyor 11, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-02 Conveyor 2, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-14 Conveyor 14, Location: Line 4
WO-2603 Align the outfeed rollers, Priority: P2, Status: To plan, Estimated labour: 3.5 h, Asset: CV-03 Conveyor 3, Location: Line 4
WO-2607 Swap the photo eye, Priority: P2, Status: In progress, Estimated labour: 7.5 h, Asset: CV-07 Conveyor 7, Location: Line 3, Assignee: Packaging crew
WO-2608 Grease the lift bearing, Priority: P2, Status: To plan, Estimated labour: 8.5 h, Asset: CV-08 Conveyor 8, Location: Line 4
WO-2612 Change the pusher seal, Priority: P2, Status: To plan, Estimated labour: 12.5 h, Asset: CV-12 Conveyor 12, Location: Line 4
4 more records in the report
[View records behind The records]
[How this is worked out]
Home shows charts as published, without your changes here.
`,
  "Work orders in the backlog in A report, nothing in it": `
# Work orders in the backlog
0 work orders
Nothing matches these settings.
[Pin Work orders in the backlog to Home]
[How this is worked out]
`,
  "Work orders in the backlog in Records": `
# Work orders in the backlog
[Replace the infeed belt, WO-2601 · In progress · CV-01 Conveyor 1]
Replace the infeed belt, WO-2601, In progress, CV-13 Conveyor 13
[Clean the vacuum pump, WO-2606 · To plan · CV-06 Conveyor 6]
[Reset the light curtain, WO-2611 · To plan · CV-11 Conveyor 11]
[Fix the leak on the filler, WO-2602 · To plan · CV-02 Conveyor 2]
Fix the leak on the filler, WO-2602, To plan, CV-14 Conveyor 14
[Align the outfeed rollers, WO-2603 · To plan · CV-03 Conveyor 3]
[Swap the photo eye, WO-2607 · In progress · CV-07 Conveyor 7]
[Grease the lift bearing, WO-2608 · To plan · CV-08 Conveyor 8]
Change the pusher seal, WO-2612, To plan, CV-12 Conveyor 12
[Replace a guard switch, WO-2604 · In progress · CV-04 Conveyor 4]
[Check the pallet stops, WO-2609 · To plan · CV-09 Conveyor 9]
[Tighten the chain guard, WO-2605 · To plan · CV-05 Conveyor 5]
[Repair the glue nozzle, WO-2610 · In progress · CV-10 Conveyor 10]
A work order opens here once it’s on this phone.
`,
};

export const today: Record<string, string> = {
  Reports: `
(the top of Reports)
(Backlog trend)
What changed, from its own part.
(Open by priority)
(Open work)
`,
  "Reports, still loading": `
22 Dec 2026
Loading…
`,
  "Reports, Hum didn’t answer": `
22 Dec 2026
Load failed
# Couldn’t load Backlog
Nothing was changed. Try again.
[Try again]
`,
  "Reports, earlier readings lost": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Not loaded, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Not loaded, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 12
Previous period · 22 Nov 2026: Not loaded
[Earlier date · 19 Dec 2026: Not loaded]
[Later date] dimmed
[Some dates didn’t load., Try again]
Now, This period 12, Previous period Not loaded
19 Dec, This period Not loaded, Previous period Not loaded
16 Dec, This period Not loaded, Previous period Not loaded
13 Dec, This period Not loaded, Previous period Not loaded
10 Dec, This period Not loaded, Previous period Not loaded
7 Dec, This period Not loaded, Previous period Not loaded
4 Dec, This period Not loaded, Previous period Not loaded
1 Dec, This period Not loaded, Previous period Not loaded
28 Nov, This period Not loaded, Previous period Not loaded
25 Nov, This period Not loaded, Previous period Not loaded
Each date shows Backlog at the end of that day. The last one is now.
(Open by priority in Reports, earlier readings lost)
(Open work)
`,
  "Reports, PM compliance lost": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, PM compliance didn’t load]
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Reports, history starts late": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, No earlier reading, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, No earlier reading, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 12
Previous period · 22 Nov 2026: No record
[Earlier date · 19 Dec 2026: 7]
[Later date] dimmed
Now, This period 12, Previous period No record
[19 Dec, This period 7, Previous period No record]
[16 Dec, This period 10, Previous period No record]
[13 Dec, This period 7, Previous period No record]
[10 Dec, This period 10, Previous period No record]
[7 Dec, This period 7, Previous period No record]
[4 Dec, This period 10, Previous period No record]
[1 Dec, This period 7, Previous period No record]
28 Nov, This period No record, Previous period No record
25 Nov, This period No record, Previous period No record
Each date shows Backlog at the end of that day. The last one is now. A gap is a date Hum has no complete record for, not zero.
(Open by priority in Reports, earlier readings lost)
(Open work)
`,
  "Reports, nothing open": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 0, Down from 9, target at most 10 · On target]
Top priority (P1), 0, of 0 open, 0.0 h of labour
Labour to clear, 0.0 h, Down from 43.0 h, 0 missing estimates, target at most 60.0 h, On target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, No PM cycles fell due, No complete earlier period to compare, target at least 90%]
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 0
Previous period · 22 Nov 2026: 9
[Earlier date · 19 Dec 2026: 7]
[Later date] dimmed
Now, This period 0, Previous period 9
[19 Dec, This period 7, Previous period 7]
[16 Dec, This period 10, Previous period 10]
[13 Dec, This period 7, Previous period 7]
[10 Dec, This period 10, Previous period 10]
[7 Dec, This period 7, Previous period 7]
[4 Dec, This period 10, Previous period 10]
[1 Dec, This period 7, Previous period 7]
[28 Nov, This period 10, Previous period 5]
[25 Nov, This period 7, Previous period 8]
Each date shows Backlog at the end of that day. The last one is now.
# Open by priority
Now, 22 Dec 2026, 09:00
P1, now 0, 22 Nov 2026 2
P2, now 0, 22 Nov 2026 4
P3, now 0, 22 Nov 2026 2
P4, now 0, 22 Nov 2026 1
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
Backlog is clear
`,
  "Reports, a few open and no targets": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 3, Down from 9, No target set]
Top priority (P1), 1, of 3 open, 1.5 h of labour
Labour to clear, 7.5 h, Down from 43.0 h, About 2.5 h a work order, 0 missing estimates, No target set
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 3
Previous period · 22 Nov 2026: 9
[Earlier date · 19 Dec 2026: 7]
[Later date] dimmed
Now, This period 3, Previous period 9
[19 Dec, This period 7, Previous period 7]
[16 Dec, This period 10, Previous period 10]
[13 Dec, This period 7, Previous period 7]
[10 Dec, This period 10, Previous period 10]
[7 Dec, This period 7, Previous period 7]
[4 Dec, This period 10, Previous period 10]
[1 Dec, This period 7, Previous period 7]
[28 Nov, This period 10, Previous period 5]
[25 Nov, This period 7, Previous period 8]
Each date shows Backlog at the end of that day. The last one is now.
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 1, 22 Nov 2026 2]
[P2, now 2, 22 Nov 2026 4]
P3, now 0, 22 Nov 2026 2
P4, now 0, 22 Nov 2026 1
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
# Open work
[Open Backlog]
[Replace the infeed belt, WO-2601, Open 2 days, P1, In progress, 1.5 h, CS-3 Case Sealer CS-3, Line 3]
[Fix the leak on the filler, WO-2602, Open 7 days, P2, To plan, 2.5 h, Line 4]
[Align the outfeed rollers, WO-2603, Open 12 days, P2, To plan, 3.5 h, PL-1 Palletizer 1, Line 4]
3 work orders, Labour hours: 7.5 h
Every work order that is approved, scheduled or in progress. Last refreshed 22 Dec 2026, 09:00
`,
  "Reports, no signal": `
(the top of Reports, no signal)
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Reports, no signal and nothing saved": `
22 Dec 2026
# Couldn’t load Backlog
Connect to Hum to load Backlog.
`,
  "Reports, someone who can’t see PM compliance": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
(Backlog trend)
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 3, 22 Nov 2026 2]
[P2, now 5, 22 Nov 2026 4]
[P3, now 2, 22 Nov 2026 2]
[P4, now 2, 22 Nov 2026 1]
[Sort: Priority, ascending]
(Open work)
`,
  "Reports, no access": `
You can’t see Backlog at this site
Ask an Admin for a role that reads site records.
`,
  "Reports, twelve weeks": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 12 weeks, 30 Sept to 22 Dec 2026, today so far]
Compared with 8 Jul to 29 Sept 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 10, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 53.5 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 30 Sept to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
# Backlog trend
Backlog from 30 Sept to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 12
Previous period · 29 Sept 2026: 10
[Earlier date · 15 Dec 2026: 9]
[Later date] dimmed
Now, This period 12, Previous period 10
[15 Dec, This period 9, Previous period 10]
[8 Dec, This period 8, Previous period 9]
[1 Dec, This period 7, Previous period 8]
[24 Nov, This period 6, Previous period 7]
[17 Nov, This period 5, Previous period 7]
[10 Nov, This period 10, Previous period 6]
[3 Nov, This period 9, Previous period 5]
[27 Oct, This period 9, Previous period 10]
[20 Oct, This period 8, Previous period 10]
[13 Oct, This period 7, Previous period 9]
[6 Oct, This period 6, Previous period 8]
Each date shows Backlog at the end of that day. The last one is now.
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 3, 29 Sept 2026 2]
[P2, now 5, 29 Sept 2026 4]
[P3, now 2, 29 Sept 2026 2]
[P4, now 2, 29 Sept 2026 2]
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
(Open work)
`,
  "Reports, by labour hours": `
(the top of Reports)
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders]
[Labour hours] chosen
This period
Previous period
Backlog trend
Now: 77.5 h
Previous period · 22 Nov 2026: 43.0 h
[Earlier date · 19 Dec 2026: 25.0 h]
[Later date] dimmed
Now, This period 77.5 h, Previous period 43.0 h
[19 Dec, This period 25.0 h, Previous period 25.0 h]
[16 Dec, This period 53.5 h, Previous period 53.5 h]
[13 Dec, This period 25.0 h, Previous period 25.0 h]
[10 Dec, This period 53.5 h, Previous period 53.5 h]
[7 Dec, This period 25.0 h, Previous period 25.0 h]
[4 Dec, This period 53.5 h, Previous period 53.5 h]
[1 Dec, This period 25.0 h, Previous period 25.0 h]
[28 Nov, This period 53.5 h, Previous period 17.5 h]
[25 Nov, This period 25.0 h, Previous period 33.5 h]
Each date shows Backlog at the end of that day. The last one is now.
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 13.0 h, 22 Nov 2026 1.5 h]
[P2, now 34.5 h, 22 Nov 2026 22.0 h]
[P3, now 14.0 h, 22 Nov 2026 14.0 h]
[P4, now 16.0 h, 22 Nov 2026 5.5 h]
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
(Open work)
`,
  "Reports, priority": `
(over the page)
[]
(Priority)
`,
  "Reports, one priority": `
(the top of Reports)
(Backlog trend)
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 3, 22 Nov 2026 2]
[P2, now 5, 22 Nov 2026 4] chosen
[P3, now 2, 22 Nov 2026 2]
[P4, now 2, 22 Nov 2026 1]
[Open work] chosen
[PMs due]
[Sort: Priority, ascending]
[Remove filter, P2]
# Open work
[Open Backlog]
[Fix the leak on the filler, WO-2602, Open 7 days, P2, To plan, 2.5 h, Line 4]
[Align the outfeed rollers, WO-2603, Open 12 days, P2, To plan, 3.5 h, PL-1 Palletizer 1, Line 4]
[Swap the photo eye, WO-2607, Open 32 days, P2, In progress, 7.5 h, PL-1 Palletizer 1, Line 3]
[Grease the lift bearing, WO-2608, Open 37 days, P2, To plan, 8.5 h, Line 4]
Change the pusher seal, WO-2612, Open 57 days, P2, To plan, 12.5 h, Line 4
5 work orders, Labour hours: 34.5 h
Every work order that is approved, scheduled or in progress. Target: at most 10 work orders. Target: at most 60.0 labour hours. Last refreshed 22 Dec 2026, 09:00
[]
(Priority)
`,
  "Reports, a view with nothing in it": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[Priority: Not in Backlog now]
[All assets]
[Location: Not in Backlog now]
[Anyone or no one]
[Clear filters]
Now, 22 Dec 2026, 09:00
[Open backlog, 0, Down from 1, Targets apply to the whole site]
Top priority (P1), 0, of 0 open, 0.0 h of labour
Labour to clear, 0.0 h, Down from 1.5 h, 0 missing estimates, Targets apply to the whole site
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 0
Previous period · 22 Nov 2026: 1
[Earlier date · 19 Dec 2026: 1]
[Later date] dimmed
Now, This period 0, Previous period 1
[19 Dec, This period 1, Previous period 1]
[16 Dec, This period 1, Previous period 1]
[13 Dec, This period 1, Previous period 1]
[10 Dec, This period 1, Previous period 1]
[7 Dec, This period 1, Previous period 1]
[4 Dec, This period 1, Previous period 1]
[1 Dec, This period 1, Previous period 1]
[28 Nov, This period 1, Previous period 1]
[25 Nov, This period 1, Previous period 1]
Each date shows Backlog at the end of that day. The last one is now. Targets apply to the whole site
# Open by priority
Now, 22 Dec 2026, 09:00
P1, now 0, 22 Nov 2026 1
P2, now 0, 22 Nov 2026 0
P3, now 0, 22 Nov 2026 0
P4, now 0, 22 Nov 2026 0
[Sort: Labour hours, descending]
No work orders match these filters
Clear the filters to see the whole Backlog.
[Clear filters]
# Not filtered by priority
[PM compliance, 50%, 1 of 2 on time, No complete earlier period to compare, target at least 90% · Below target]
PM cycles due, 23 Nov to 22 Dec 2026, today so far
`,
  "Reports, sorting": `
(over the page)
[Cancel]
# Sort
[Work order]
[Priority, Priority, ascending] chosen
[Status]
[Labour hours]
[Asset]
[Location]
[Assigned to]
`,
  "Reports, every record": `
(the top of Reports)
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 12
Previous period · 22 Nov 2026: 9
[Earlier date · 19 Dec 2026: 7]
[Later date] dimmed
Now, This period 12, Previous period 9
[19 Dec, This period 7, Previous period 7]
[16 Dec, This period 10, Previous period 10]
[13 Dec, This period 7, Previous period 7]
[10 Dec, This period 10, Previous period 10]
[7 Dec, This period 7, Previous period 7]
[4 Dec, This period 10, Previous period 10]
[1 Dec, This period 7, Previous period 7]
[28 Nov, This period 10, Previous period 5]
[25 Nov, This period 7, Previous period 8]
Each date shows Backlog at the end of that day. The last one is now.
(Open by priority)
# Open work
[Open Backlog]
[Replace the infeed belt, WO-2601, Open 2 days, P1, In progress, 1.5 h, CS-3 Case Sealer CS-3, Line 3]
[Clean the vacuum pump, WO-2606, Open 27 days, P1, To plan, Needs a duration, Line 4]
[Reset the light curtain, WO-2611, Open 52 days, P1, To plan, 11.5 h, PL-1 Palletizer 1, Line 4]
[Fix the leak on the filler, WO-2602, Open 7 days, P2, To plan, 2.5 h, Line 4]
[Align the outfeed rollers, WO-2603, Open 12 days, P2, To plan, 3.5 h, PL-1 Palletizer 1, Line 4]
[Swap the photo eye, WO-2607, Open 32 days, P2, In progress, 7.5 h, PL-1 Palletizer 1, Line 3]
[Grease the lift bearing, WO-2608, Open 37 days, P2, To plan, 8.5 h, Line 4]
Change the pusher seal, WO-2612, Open 57 days, P2, To plan, 12.5 h, Line 4
[Replace a guard switch, WO-2604, Open 17 days, P3, In progress, 4.5 h, Line 3]
[Check the pallet stops, WO-2609, Open 42 days, P3, To plan, 9.5 h, CS-3 Case Sealer CS-3, Line 4]
[Tighten the chain guard, WO-2605, Open 22 days, P4, To plan, 5.5 h, CS-3 Case Sealer CS-3, Line 4]
[Repair the glue nozzle, WO-2610, Open 47 days, P4, In progress, 10.5 h, Line 3]
12 work orders, Labour hours: 77.5 h
[Show fewer]
Every work order that is approved, scheduled or in progress. Target: at most 10 work orders. Target: at most 60.0 labour hours. Last refreshed 22 Dec 2026, 09:00
`,
  "Reports, PMs due": `
(the top of Reports)
(Backlog trend)
(Open by priority in Reports, PMs due)
(PMs due)
`,
  "Reports, PMs due with no signal": `
(the top of Reports, no signal)
(Backlog trend)
(Open by priority in Reports, PMs due)
No connection
Loaded 22 Dec 2026, 09:00
(PMs due)
`,
  "Reports, PMs due, none": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, No PM cycles fell due, No complete earlier period to compare, target at least 90%]
(Backlog trend)
(Open by priority in Reports, PMs due)
# PMs due
[Open PM compliance]
No PM cycles fell due, 23 Nov to 22 Dec 2026
Cycles that were due.
`,
  "Reports, PMs due, loading": `
(the top of Reports)
(Backlog trend)
(Open by priority in Reports, PMs due)
Loading…
`,
  "Reports, PMs due, not loaded": `
(the top of Reports)
(Backlog trend)
(Open by priority in Reports, PMs due)
Load failed
# Couldn’t load these cycles
Nothing was changed. Try again, or go back and open the number again.
[Try again]
`,
  "Reports, exporting": `
(over the page)
[]
# Export CSV
[Summary, The totals and groups. Backlog now, and PM compliance for this period.]
[Records, Every record behind the totals. Backlog now, and PM compliance for this period.]
[Cancel]
`,
  "Reports, a file on its way": `
22 Dec 2026
[Views]
[Edit report]
Preparing report: undefined of undefined
[Cancel export]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Reports, a file ready": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
Your report CSV is ready
[Share CSV]
[Dismiss]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Reports, a file that failed": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
Hum couldn’t export this report. Try again.
[Dismiss]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Reports, a file no longer allowed": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
You can’t export reports at this site.
[Dismiss]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[All priorities]
[All assets]
[All locations]
[Anyone or no one]
Now, 22 Dec 2026, 09:00
[Open backlog, 12, Up from 9, target at most 10 · Over target]
Top priority (P1), 3, of 12 open, 13.0 h of labour
Labour to clear, 77.5 h, Up from 43.0 h, About 7.0 h a work order, 1 missing estimate, target at most 60.0 h, Over target
PM cycles due, 23 Nov to 22 Dec 2026, today so far
[PM compliance, 60%, 3 of 5 on time, No complete earlier period to compare, target at least 90% · Below target]
(Backlog trend)
(Open by priority)
(Open work)
`,
  "Edit report": `
(over the page)
[Done]
# Edit report
Compare with previous period
[Compare with previous period] chosen
Key numbers
[Move Key numbers up] dimmed
[Move Key numbers down]
[Show Key numbers] chosen
Backlog trend
[Move Backlog trend up]
[Move Backlog trend down]
[Show Backlog trend] chosen
Open by priority
[Move Open by priority up]
[Move Open by priority down]
[Show Open by priority] chosen
Records
[Move Records up]
[Move Records down] dimmed
[Show Records] chosen
This order stays on this phone. Create and edit full reports in Hum on the web.
`,
  "Edit report, one hidden": `
(the top of Reports)
(Open by priority)
(Open work)
[Done]
# Edit report
Compare with previous period
[Compare with previous period] chosen
Key numbers
[Move Key numbers up] dimmed
[Move Key numbers down]
[Show Key numbers] chosen
Backlog trend
[Move Backlog trend up]
[Move Backlog trend down]
[Show Backlog trend]
Open by priority
[Move Open by priority up]
[Move Open by priority down]
[Show Open by priority] chosen
Records
[Move Records up]
[Move Records down] dimmed
[Show Records] chosen
This order stays on this phone. Create and edit full reports in Hum on the web.
`,
  Views: `
(over the page)
[Close]
(Views and reports)
(Custom reports)
(Backlog)
(PM compliance)
`,
  "Views, one opened": `
22 Dec 2026
[Views]
[Export CSV]
[Edit report]
[Range: Last 30 days, 23 Nov to 22 Dec 2026, today so far]
Compared with 24 Oct to 22 Nov 2026, up to 09:00
[Priority: P1]
[All assets]
[Location: LOC-0001 · Line 3]
[Anyone or no one]
[Clear filters]
Now, 22 Dec 2026, 09:00
[Open backlog, 1, No change, Targets apply to the whole site]
Top priority (P1), 1, of 1 open, 1.5 h of labour
Labour to clear, 1.5 h, No change, About 1.5 h a work order, 0 missing estimates, Targets apply to the whole site
# Backlog trend
Backlog from 23 Nov to 22 Dec
[Work orders] chosen
[Labour hours]
This period
Previous period
Backlog trend
Now: 1
Previous period · 22 Nov 2026: 1
[Earlier date · 19 Dec 2026: 1]
[Later date] dimmed
Now, This period 1, Previous period 1
[19 Dec, This period 1, Previous period 1]
[16 Dec, This period 1, Previous period 1]
[13 Dec, This period 1, Previous period 1]
[10 Dec, This period 1, Previous period 1]
[7 Dec, This period 1, Previous period 1]
[4 Dec, This period 1, Previous period 1]
[1 Dec, This period 1, Previous period 1]
[28 Nov, This period 1, Previous period 1]
[25 Nov, This period 1, Previous period 1]
Each date shows Backlog at the end of that day. The last one is now. Targets apply to the whole site
# Open by priority
Now, 22 Dec 2026, 09:00
[P1, now 1, 22 Nov 2026 1]
P2, now 0, 22 Nov 2026 0
P3, now 0, 22 Nov 2026 0
P4, now 0, 22 Nov 2026 0
[Sort: Labour hours, descending]
# Open work
[Open Backlog]
[Replace the infeed belt, WO-2601, Open 2 days, P1, In progress, 1.5 h, CS-3 Case Sealer CS-3, Line 3]
1 work order, Labour hours: 1.5 h
Every work order that is approved, scheduled or in progress. Last refreshed 22 Dec 2026, 09:00
# Not filtered by priority
[PM compliance, 50%, 1 of 2 on time, No complete earlier period to compare, target at least 90% · Below target]
PM cycles due, 23 Nov to 22 Dec 2026, today so far
`,
  "Views, a view’s menu": `
(over the page)
[Close]
(Views and reports)
(Custom reports)
(Backlog)
(PM compliance)
[]
# Line 3, urgent first
[Pin to Home, Follows changes you make to this view]
[Pin a copy, Keeps the settings this view has now]
[Delete view]
[Cancel]
`,
  "Views, nothing yet": `
(over the page)
[Close]
# Views and reports
# Custom reports
No published reports yet
Published reports open to you at this site. Create and edit them in Hum on the web.
# Backlog
No saved views yet
Your own views at this site. Only you see them.
# PM compliance
No saved views yet
View name = ()
Saves the filters, sort and measure. The period and arrangement aren’t part of a view.
[Save current Backlog view]
`,
  "Views, not loaded": `
(over the page)
[Close]
# Views and reports
Load failed
# Your reports didn’t load
Hum couldn’t get the reports open to you. Try again.
[Try again]
Load failed
# Your views didn’t load
Hum couldn’t get your saved views. Your current filters are unchanged.
[Try again]
# PM compliance
[Your PM compliance views didn’t load, Try again]
# On Home
[Your Home pins didn’t load, Try again]
Views and report charts you pinned. Removing one keeps your saved views and the report.
`,
  "Views, many reports": `
(over the page)
[Close]
(Views and reports)
# Custom reports
[Line report 1, By Sample Planner · weekly]
[Line report 2, By Sample Planner · Favorite]
[Line report 3, By Sample Planner]
[Line report 4, By Sample Planner]
[Line report 5, By Sample Planner]
[Line report 6, By Sample Planner]
[Line report 7, By Sample Planner]
[Line report 8, By Sample Planner]
[Line report 9, By Sample Planner]
[Line report 10, By Sample Planner]
[Show all 12]
Published reports open to you at this site. Create and edit them in Hum on the web.
(Backlog)
(PM compliance)
`,
  "Views, a report that isn’t there": `
(over the page)
[Close]
# Views and reports
Find a report = compressor
[Clear search]
[All] chosen
[Favorites]
[Shared with you]
[Yours]
# Custom reports
No reports match
Published reports open to you at this site. Create and edit them in Hum on the web.
(Backlog)
(PM compliance)
`,
  "A report": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, its second page": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, its second page)
(Labour hours in the backlog)
(PM compliance in A report, its second page)
(PM compliance in A report, its second page, again)
# By line and status
14 work orders
Total, Total: 14 work orders, To plan: 9 work orders, In progress: 5 work orders
[Line 3, Total: 5 work orders · To plan: 0 work orders · In progress: 5 work orders]
[Line 4, Total: 9 work orders · To plan: 9 work orders · In progress: 0 work orders]
[View records behind By line and status]
[Pin By line and status to Home]
[How this is worked out]
(Work orders in the backlog in A report, its second page)
`,
  "A report, a priority chosen": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[Clear choice]
[Open work] chosen
[Every chart]
# By priority
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Open linked report]
[Pin Work orders in the backlog to Home]
[How this is worked out]
# The records
Shows only your choice.
4 work orders
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-01 Conveyor 1, Location: Line 3, Assignee: Packaging crew
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-13 Conveyor 13, Location: Line 3, Assignee: Packaging crew
WO-2606 Clean the vacuum pump, Priority: P1, Status: To plan, Estimated labour: Needs a duration, Asset: CV-06 Conveyor 6, Location: Line 4
WO-2611 Reset the light curtain, Priority: P1, Status: To plan, Estimated labour: 11.5 h, Asset: CV-11 Conveyor 11, Location: Line 4
[View records behind The records]
[Pin The records to Home]
[How this is worked out]
Couldn’t check this chart for Insights.
[Try again]
Home shows charts as published, without your changes here.
`,
  "A report, choosing a priority": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Pin Work orders in the backlog to Home]
[]
# Focus on a group in Work orders in the backlog
[All groups] chosen
[P1]
[P2]
[P3]
[P4]
[Cancel]
[How this is worked out]
(The records)
`,
  "A report, how a figure is counted": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
Work orders in the backlog: 14 work orders.
Records counted: 14 of 14.
No date range applies to this figure.
Covers the whole site.
Records read 22 Dec 2026, 09:00.
Every work order that is approved, scheduled or in progress.
(The records)
`,
  "A report, a crossed group opened": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, its second page)
(Labour hours in the backlog)
(PM compliance in A report, its second page)
(PM compliance in A report, its second page, again)
# By line and status
14 work orders
Total, Total: 14 work orders, To plan: 9 work orders, In progress: 5 work orders
[Line 3, Total: 5 work orders · To plan: 0 work orders · In progress: 5 work orders]
[Line 4, Total: 9 work orders · To plan: 9 work orders · In progress: 0 work orders]
P1, Total: 2 work orders, To plan: 2 work orders, In progress: 0 work orders
P2, Total: 5 work orders, To plan: 5 work orders, In progress: 0 work orders
P3, Total: 1 work order, To plan: 1 work order, In progress: 0 work orders
P4, Total: 1 work order, To plan: 1 work order, In progress: 0 work orders
[View records behind By line and status]
[Pin By line and status to Home]
[How this is worked out]
(Work orders in the backlog in A report, its second page)
`,
  "A report, its period": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, its period)
# Period
Search, Period = (Search)
[Last 7 days]
[Last 30 days] chosen
[Last 90 days]
[Last 365 days]
[This week to date]
[This month to date]
[This quarter to date]
[This year to date]
[Choose dates]
[Open work] chosen
[Every chart]
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, its own dates": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, its period)
# Period
[Apply]
[First day, Wed 25 Nov 2026]
[Last day, Thu 24 Dec 2026]
[Open work] chosen
[Every chart]
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, what it compares with": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, what it compares with)
# Compare with
[Nothing]
[Same days of the previous period]
[Full previous period] chosen
[Other dates]
[Cancel]
[Open work] chosen
[Every chart]
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, a filter": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters in A report, what it compares with)
# Priority
[All] chosen
[P1]
[P2]
[P3]
[P4]
[Cancel]
[Open work] chosen
[Every chart]
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, one priority filtered": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, P1]
[Assignee, All]
[Crew, All]
[Undo my changes]
Only you see these changes.
[Open work] chosen
[Every chart]
# By priority
# Work orders in the backlog
4 work orders
P1, 4 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Pin Work orders in the backlog to Home]
[How this is worked out]
# The records
4 work orders
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-01 Conveyor 1, Location: Line 3, Assignee: Packaging crew
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-13 Conveyor 13, Location: Line 3, Assignee: Packaging crew
WO-2606 Clean the vacuum pump, Priority: P1, Status: To plan, Estimated labour: Needs a duration, Asset: CV-06 Conveyor 6, Location: Line 4
WO-2611 Reset the light curtain, Priority: P1, Status: To plan, Estimated labour: 11.5 h, Asset: CV-11 Conveyor 11, Location: Line 4
[View records behind The records]
[Pin The records to Home]
[How this is worked out]
Home shows charts as published, without your changes here.
`,
  "A report, a filter that didn’t load": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
# Period and filters
[Period, Last 30 days]
[Compare with, Full previous period]
[Asset, All]
[Location, All]
[Priority, All]
[Assignee, All]
[Crew, All]
[Close]
# Asset
Load failed
# Couldn’t load this list
Your filters are unchanged.
[Try again]
[Open work] chosen
[Every chart]
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, saved views": `
(over the page)
[]
# Saved views
[As published] chosen
[Urgent only]
[Cancel]
`,
  "A report, saved views lost": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
[Your saved views didn’t load. Try again.]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, a chart already on Home": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
Pinned to Home
[How this is worked out]
(The records)
`,
  "A report, a pin that didn’t save": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
# Work orders in the backlog
14 work orders
P1, 4 work orders
P2, 6 work orders
P3, 2 work orders
P4, 2 work orders
[Focus on a group in Work orders in the backlog]
[View records behind Work orders in the backlog]
[Couldn’t pin it. Try again]
[How this is worked out]
(The records)
`,
  "A report, what Hum noticed": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
`,
  "A report, what Hum noticed didn’t load": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
Couldn’t check this chart for Insights.
[Try again]
# The records
14 work orders
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-01 Conveyor 1, Location: Line 3, Assignee: Packaging crew
WO-2601 Replace the infeed belt, Priority: P1, Status: In progress, Estimated labour: 1.5 h, Asset: CV-13 Conveyor 13, Location: Line 3, Assignee: Packaging crew
WO-2606 Clean the vacuum pump, Priority: P1, Status: To plan, Estimated labour: Needs a duration, Asset: CV-06 Conveyor 6, Location: Line 4
WO-2611 Reset the light curtain, Priority: P1, Status: To plan, Estimated labour: 11.5 h, Asset: CV-11 Conveyor 11, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-02 Conveyor 2, Location: Line 4
WO-2602 Fix the leak on the filler, Priority: P2, Status: To plan, Estimated labour: 2.5 h, Asset: CV-14 Conveyor 14, Location: Line 4
WO-2603 Align the outfeed rollers, Priority: P2, Status: To plan, Estimated labour: 3.5 h, Asset: CV-03 Conveyor 3, Location: Line 4
WO-2607 Swap the photo eye, Priority: P2, Status: In progress, Estimated labour: 7.5 h, Asset: CV-07 Conveyor 7, Location: Line 3, Assignee: Packaging crew
WO-2608 Grease the lift bearing, Priority: P2, Status: To plan, Estimated labour: 8.5 h, Asset: CV-08 Conveyor 8, Location: Line 4
WO-2612 Change the pusher seal, Priority: P2, Status: To plan, Estimated labour: 12.5 h, Asset: CV-12 Conveyor 12, Location: Line 4
4 more records in the report
[View records behind The records]
[Pin The records to Home]
[How this is worked out]
Couldn’t check this chart for Insights.
[Try again]
Home shows charts as published, without your changes here.
`,
  "A report, still opening": `
[Back to Reports]
# Custom reports
Dallas Plant 02
Loading…
`,
  "A report that didn’t open": `
[Back to Reports]
# Custom reports
Dallas Plant 02
Load failed
# Couldn’t open this report
Connect to Hum to open this report. It opens by itself when you’re back online.
[Try again]
`,
  "A report no longer shared": `
[Back to Reports]
# Custom reports
Dallas Plant 02
Report not available
It was deleted, or it isn’t shared with you any more.
`,
  "A report, figures on their way": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02
Preparing the figures
2 of 7 charts
[Cancel]
(Period and filters)
# By priority
# Work orders in the backlog
Preparing the figures
# The records
Preparing the figures
Home shows charts as published, without your changes here.
`,
  "A report, figures that failed": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02
[Refresh]
Hum couldn’t prepare this. Try again, or choose fewer records.
[Try again]
(Period and filters)
# By priority
# Work orders in the backlog
No figures for this chart yet.
# The records
No figures for this chart yet.
Home shows charts as published, without your changes here.
`,
  "A report, no signal": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
Hum couldn’t check this report again. It shows as last read.
(Period and filters in A report, no signal)
# By priority
(Work orders in the backlog in A report, no signal)
(The records in A report, no signal)
`,
  "A report, nothing in it": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog in A report, nothing in it)
# The records
0 work orders
Nothing matches these settings.
[Pin The records to Home]
[How this is worked out]
Home shows charts as published, without your changes here.
`,
  Records: `
(over the page)
[Close]
# Records
(Work orders in the backlog in Records)
`,
  "Records, more of them": `
(over the page)
[Close]
# Records
# Work orders in the backlog
(Sample job 1 to Sample job 46, 200 rows)
A work order opens here once it’s on this phone.
[Show more]
`,
  "Records that didn’t load": `
(over the page)
[Close]
# Records
Load failed
# Couldn’t load the records
Connect to Hum to load the records.
[Try again]
`,
  "Records, none": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog in A report, nothing in it)
# The records
0 work orders
Nothing matches these settings.
[Pin The records to Home]
[How this is worked out]
Home shows charts as published, without your changes here.
[Close]
# Records
No records behind this figure.
`,
  "Records, back from one": `
(over the page)
[Close]
# Records
(Work orders in the backlog in Records)
`,
  "Combined records": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
# Combined records
Live figures with their own dates and filters. The report’s period and filters don’t change them.
# Work and hours by status
Work orders raised Wed 16 Dec 2026 to Tue 22 Dec 2026
Assets: With work orders
Priority: 1
Figures from 22 Dec 2026, 09:00
Assets, 2
Hours worked, 14.5 h, 1 work order has no time logged
[To plan, Assets: 1 · Hours worked: Not recorded]
[In progress, Assets: 1 · Hours worked: 14.5 h]
A record can be in more than one group, so the groups can add up to more than the total for: Assets.
# Work credit: Share of hours worked
1 of 2 work orders credited
[Sample Dana, Work orders credited: 0.75]
[No time logged, 1 work order without credit]
[View records behind Work and hours by status]
`,
  "Combined records, still loading": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
# Combined records
Live figures with their own dates and filters. The report’s period and filters don’t change them.
# Work and hours by status
Working out the figures…
`,
  "Combined records that didn’t load": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
# Combined records
Live figures with their own dates and filters. The report’s period and filters don’t change them.
# Work and hours by status
Couldn’t work out the figures.
[Try again]
`,
  "Combined records no longer allowed": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
[Refresh]
(Period and filters)
# By priority
(Work orders in the backlog)
(The records)
# Combined records
Live figures with their own dates and filters. The report’s period and filters don’t change them.
# Work and hours by status
These records aren’t available to you. Ask an Admin for access.
`,
  "Combined records, the work behind one": `
(over the page)
[Close]
# Records for To plan
# Assets · 2
Case Sealer CS-3, CS-3
Palletizer 1, PL-1
# Work orders · 12
[Replace the infeed belt, WO-2601]
[Fix the leak on the filler, WO-2602]
[Align the outfeed rollers, WO-2603]
[Replace a guard switch, WO-2604]
[Tighten the chain guard, WO-2605]
[Clean the vacuum pump, WO-2606]
[Swap the photo eye, WO-2607]
[Grease the lift bearing, WO-2608]
[Check the pallet stops, WO-2609]
[Repair the glue nozzle, WO-2610]
[Reset the light curtain, WO-2611]
Change the pusher seal, WO-2612
A work order opens here once it’s on this phone.
`,
  "Combined records, no signal": `
[Back to Reports]
# Line 3 weekly
Dallas Plant 02 · Figures from 22 Dec 2026, 09:00
Hum couldn’t check this report again. It shows as last read.
(Period and filters in A report, no signal)
# By priority
(Work orders in the backlog in A report, no signal)
(The records in A report, no signal)
# Combined records
Live figures with their own dates and filters. The report’s period and filters don’t change them.
# Work and hours by status
Hum can’t check your access right now, so these figures are hidden. Reconnect or refresh to see them.
`,
  "PM compliance": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, no target": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. No target set.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, target met": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. On target. Target at least 50%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, nothing due": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
No PM cycles fell due
No PM cycle reached its due point between 23 Nov and 22 Dec 2026, so there is no share to show.
Target at least 90%
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 0]
[By date] chosen
[By week]
None here
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, all on time": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
2 of 2 due cycles done on time, 100%. 0 not on time. On target. Target at least 90%.
On time
2
Not on time
0
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
None missed
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 0]
[By date] chosen
[By week]
None here
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, every machine covered": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
0
of 7 in service
Every machine has an active PM or a documented exception
7 covered · 0 exceptions
# Machines now
[Machines now, No active PM, 0]
None here
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, someone who can’t decide": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, machines with an exception": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, Exceptions, 1]
[Criticality C, 1]
[Backup Fan BF-9, M-76, Criticality C, A spare, run to failure., Site supervisor, 15 Dec 09:00]
[Edit the exception for Backup Fan BF-9]
[Withdraw the exception for Backup Fan BF-9]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, every cycle": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, All, 12]
[By date] chosen
[By week]
[Palletizer 1, Inspect the seals, On time, done 22 Dec, due 22 Dec]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Monthly gearbox oil check, On time, done 18 Dec, due 18 Dec]
[Case Sealer CS-3, Inspect the seals, On time, done 16 Dec, due 16 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Case Sealer CS-3, Monthly gearbox oil check, On time, done 12 Dec, due 12 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
[Palletizer 1, Monthly gearbox oil check, On time, done 6 Dec, due 6 Dec]
[Case Sealer CS-3, Inspect the seals, Paused, due 4 Dec]
[Palletizer 1, Clean the belts, On time, done 2 Dec, due 2 Dec]
[Case Sealer CS-3, Monthly gearbox oil check, Switched off, The line was down for the week., due 30 Nov]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, by week": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date]
[By week] chosen
[Case Sealer CS-3. CS-3. Clean the belts, Skipped, The line was down for the week., due 8 Dec. Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1. PL-1. Inspect the seals, Early, done 10 Dec, due 10 Dec. Clean the belts, Overdue, the one before is still open, due 14 Dec]
All machines, on time. 23 to 29 Nov, None due. 30 Nov to 6 Dec, 2 of 2. 7 to 13 Dec, 1 of 3. 14 to 20 Dec, 2 of 4. 21 to 22 Dec, so far, 1 of 1
Skipped
Late, done
Early
Overdue
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, one machine’s cycles": `
[Back to PM compliance]
# Case Sealer CS-3
CS-3 · 2 cycles
[Clean the belts, PM-0122, Case Sealer CS-3, Packaging crew, due 20 Dec 2026, Late · done 20 Dec, 3 days after the window closed]
[Clean the belts, PM-0128, Case Sealer CS-3, No crew, due 8 Dec 2026, Skipped · Site planner · 8 Dec 2026, 09:00, “The line was down for the week.”]
`,
  "PM compliance, a search": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = palletizer
[Clear search]
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 1]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, showing those behind a number": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Labeller LB-4, M-73, Criticality B, PM switched off]
[Document exception for Labeller LB-4]
[Criticality D, 1]
[Cooling Tower CT-1, M-74, Criticality D, PM ended]
[Document exception for Cooling Tower CT-1]
[Not scored, 1]
[Case Erector CE-2, M-75, Not scored, PM paused]
[Document exception for Case Erector CE-2]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, its range": `
(over the page)
[]
# Range
[Last 7 days]
[Last 30 days] chosen
[Last 90 days]
[Choose dates]
[Cancel]
`,
  "PM compliance, its own dates": `
(over the page)
[Cancel]
# Choose dates
[Show these dates]
[First day, Mon 23 Nov 2026]
[Last day, Tue 22 Dec 2026]
`,
  "PM compliance, its scope": `
(over the page)
[Close]
# Scope
[Assets, All]
[Locations, All]
`,
  "PM compliance, a place to keep": `
(over the page)
[]
# Location
[All locations] chosen
[Line 3, LOC-0001]
[Line 4]
[Cancel]
`,
  "PM compliance, one location": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Part of the site
Search machines = (Search machines)
[Scope, All assets · Line 4 · applies to both sections]
All assets · Line 4 · applies to both sections
# Due work done on time
23 Nov to 22 Dec
4 of 6 due cycles done on time, 67%. 2 not on time. Targets apply to the whole site.
On time
4
Not on time
2
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 early
[Show the 2 missed]
# Machines with no active PM
Now, 22 Dec 09:02
0
of 0 in service
No machine in service here
0 covered · 0 exceptions
# Machines now
[Machines now, No active PM, 0]
None here
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 2]
[By date] chosen
[By week]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, its crew and PM": `
(over the page)
[Close]
# Crew and PM
[Crew, All]
[PM, All]
`,
  "PM compliance, one crew": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Part of the site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
5 of 8 due cycles done on time, 63%. 3 not on time. Targets apply to the whole site.
On time
5
Not on time
3
[Crew and PM, Crew: Packaging crew]
[Range: Last 30 days, 23 Nov to 22 Dec]
Crew: Packaging crew
1 overdue · 1 late · 1 early
[Show the 3 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 3]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, what else it does": `
(over the page)
[]
# More
[PM work needing attention]
[Save this view]
[Cancel]
`,
  "PM compliance, saving a view": `
(over the page)
[Cancel]
# Save this view
[Save view]
View name = ()
Your own views at this site. Only you see them. Saves the range, the filters and what shows first. Last 7, 30 or 90 days moves with today. Dates you chose stay as they are.
`,
  "PM compliance, an exception": `
(over the page)
[Cancel]
# Document exception
# Document exception for Palletizer PZ-2
M-71
This only writes down why. It never starts, changes or switches on a PM.
Reason (required) = ()
Say why this machine needs no PM, in up to 500 characters.
[Save exception]
[Cancel]
`,
  "PM compliance, withdrawing an exception": `
(over the page)
[Cancel]
# Withdraw
# Withdraw this exception?
Backup Fan BF-9 · M-76
The machine goes back to No active PM unless a PM covers it. No PM is started or changed.
“A spare, run to failure.”
[Withdraw]
[Cancel]
`,
  "PM compliance, loading": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
# Due work done on time
Loading due work
# Machines with no active PM
Loading coverage
`,
  "PM compliance, not loaded": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
Load failed
# Couldn’t load due work
Nothing was changed. The range stays at Last 30 days.
[Try again]
Load failed
# Couldn’t load coverage
Nothing older shows here, because coverage is only about now. Try again in a moment.
[Try again]
`,
  "PM compliance, a range that didn’t load": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
[Scope, All assets · All locations · applies to both sections]
All assets · All locations · applies to both sections
Load failed
# Couldn’t load PM compliance
Nothing was changed. The range stays at Last 30 days.
[Try again]
# Due work done on time
23 Nov to 22 Dec
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
[Crew and PM]
[Range: Last 30 days, 23 Nov to 22 Dec]
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Now, 22 Dec 09:02
5
of 7 in service
2 at criticality A
Criticality A: 2 with no active PM
Criticality B: 1 with no active PM
Criticality C: 0 with no active PM
Criticality D: 1 with no active PM
Not scored: 1 with no active PM
1 covered · 1 exception
[Show the 5, Machines with no active PM]
# Machines now
[Machines now, No active PM, 5]
[Criticality A, 2]
[Palletizer PZ-2, M-71, Criticality A, No PM, not on a route]
[Document exception for Palletizer PZ-2]
[Pump Skid PS-1, M-72, Criticality A, Imported PM not switched on]
[Document exception for Pump Skid PS-1]
[Criticality B, 1]
[Criticality D, 1]
[Not scored, 1]
Not counted: 1 in storage
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, no access": `
[Back to Reports]
# PM compliance
Dallas Plant 02 · Whole site
You can’t see PM compliance at this site
Ask an Admin for a role that reads site records.
`,
  "PM compliance, no signal": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
No connection
Loaded 22 Dec 2026, 09:00
6 of 10 due cycles done on time, 60%. 4 not on time. Below target. Target at least 90%.
On time
6
Not on time
4
1 overdue · 1 late · 1 early · 1 skipped
[Show the 4 missed]
# Machines with no active PM
Coverage is live, so it needs a connection.
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 4]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
[Case Sealer CS-3, Clean the belts, Skipped, The line was down for the week., due 8 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, one crew, no signal": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Part of the site
Search machines = (Search machines)
All assets · All locations · applies to both sections
# Due work done on time
23 Nov to 22 Dec
No connection
Loaded 22 Dec 2026, 09:00
5 of 8 due cycles done on time, 63%. 3 not on time. Targets apply to the whole site.
On time
5
Not on time
3
Crew: Packaging crew
1 overdue · 1 late · 1 early
[Show the 3 missed]
# Machines with no active PM
Coverage is live, so it needs a connection.
# Due work
Due 23 Nov to 22 Dec
[Due work, Missed, 3]
[By date] chosen
[By week]
[Case Sealer CS-3, Clean the belts, Late, done 20 Dec, due 20 Dec]
[Palletizer 1, Clean the belts, Overdue, the one before is still open, due 14 Dec]
[Palletizer 1, Inspect the seals, Early, done 10 Dec, due 10 Dec]
# More on due work
23 Nov to 22 Dec
[How this is counted]
[Cycles in range]
[By crew]
[By asset]
[PMs switched off]
`,
  "PM compliance, no signal, nothing saved": `
[Back to Reports]
[More]
# PM compliance
Dallas Plant 02 · Whole site
Search machines = (Search machines)
All assets · All locations · applies to both sections
# Couldn’t load PM compliance
Connect to Hum to load PM compliance.
# Machines with no active PM
Coverage is live, so it needs a connection.
`,
  "PM compliance, how it’s counted": `
[Back to PM compliance]
# How this is counted
23 Nov to 22 Dec 2026
Cycles done inside their window, out of the cycles that were due.
The site’s target is 90%.
A route counts once for each machine on it.
`,
  "PM compliance, cycles in range": `
[Back to PM compliance]
# Cycles in range
23 Nov to 22 Dec 2026
Show first
[Headline] chosen
[Timeline]
[Comparison]
[Due cycles, 10 due cycles, 60%]
[Counted · 10 due cycles]
[On time, 60% · 6]
[Early, 10% · 1]
[Late, 10% · 1]
[Overdue, 10% · 1]
[Skipped, 10% · 1]
2 on-time cycles short of target
[Left out · 2 cycles, not in the 10]
[Paused, 1]
[Switched off, 1]
On time
Not on time
Due cycles by date
[Open 22 Dec so far, 1 of 1 on time · 100%]
[Previous period · 21 Dec]
[Next period] dimmed
[22 Dec so far, On time 1, Not on time 0, Due 1, Rate 100%] chosen
21 Dec, No cycles due
[20 Dec, On time 0, Not on time 1, Due 1, Rate 0%]
19 Dec, No cycles due
[18 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
17 Dec, No cycles due
[16 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
15 Dec, No cycles due
[14 Dec, On time 0, Not on time 1, Due 1, Rate 0%]
13 Dec, No cycles due
[12 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
11 Dec, No cycles due
[Show all 30]
# Compared with the period before
This period
Previous period
Compared with the period before
20 Dec to 22 Dec 2026 so far · 1 of 2 on time · 50%
Previous period · 20 Nov to 22 Nov 2026 · 0 of 1 on time · 0%
[Earlier date · 17 Dec to 19 Dec 2026 · 1 of 1 on time · 100%]
[Later date] dimmed
[This period, 23 Nov to 22 Dec 2026 · 6 of 10 on time · 2 left out, 60%]
[Previous period, 24 Oct to 22 Nov 2026 · 6 of 10 on time · 2 left out, 60%]
No change
Each rate is on-time cycles over all due cycles in its period, not an average of percentages.
# This period by date
[20 Dec to 22 Dec 2026 so far, On time 1, Not on time 1, Due 2, Rate 50%] chosen
[17 Dec to 19 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[14 Dec to 16 Dec 2026, On time 1, Not on time 1, Due 2, Rate 50%]
[11 Dec to 13 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[8 Dec to 10 Dec 2026, On time 0, Not on time 2, Due 2, Rate 0%]
[5 Dec to 7 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[2 Dec to 4 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
29 Nov to 1 Dec 2026, No cycles due
26 Nov to 28 Nov 2026, No cycles due
23 Nov to 25 Nov 2026, No cycles due
# Previous period by date
[20 Nov to 22 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%] chosen
[17 Nov to 19 Nov 2026, On time 2, Not on time 0, Due 2, Rate 100%]
[14 Nov to 16 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[11 Nov to 13 Nov 2026, On time 1, Not on time 1, Due 2, Rate 50%]
[8 Nov to 10 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[5 Nov to 7 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[2 Nov to 4 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[30 Oct to 1 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
27 Oct to 29 Oct 2026, No cycles due
24 Oct to 26 Oct 2026, No cycles due
`,
  "PM compliance, cycles in range, nothing due": `
[Back to PM compliance]
# Cycles in range
23 Nov to 22 Dec 2026
Show first
[Headline] chosen
[Timeline]
[Comparison]
[Counted · 0 due cycles]
On time, 0
Early, 0
Late, 0
Overdue, 0
Skipped, 0
[Left out · 0 cycles]
Paused, 0
Switched off, 0
# Compared with the period before
This period
Previous period
Compared with the period before
20 Dec to 22 Dec 2026 so far · No cycles due
Previous period · 20 Nov to 22 Nov 2026 · 0 of 1 on time · 0%
[Earlier date · 17 Dec to 19 Dec 2026 · No cycles due]
[Later date] dimmed
This period, 23 Nov to 22 Dec 2026, No cycles due
[Previous period, 24 Oct to 22 Nov 2026 · 6 of 10 on time · 2 left out, 60%]
No PM cycles fell due in this period, so there is no change to show.
Each rate is on-time cycles over all due cycles in its period, not an average of percentages.
# This period by date
No PM cycles fell due
# Previous period by date
[20 Nov to 22 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%] chosen
[17 Nov to 19 Nov 2026, On time 2, Not on time 0, Due 2, Rate 100%]
[14 Nov to 16 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[11 Nov to 13 Nov 2026, On time 1, Not on time 1, Due 2, Rate 50%]
[8 Nov to 10 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[5 Nov to 7 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[2 Nov to 4 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[30 Oct to 1 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
27 Oct to 29 Oct 2026, No cycles due
24 Oct to 26 Oct 2026, No cycles due
`,
  "PM compliance, four periods": `
[Back to PM compliance]
# Cycles in range
23 Nov to 22 Dec 2026
Show first
[Headline] chosen
[Timeline]
[Comparison]
[Due cycles, 4 due cycles, 75%]
[Counted · 4 due cycles]
[On time, 75% · 3]
Early, 0%, 0
[Late, 25% · 1]
Overdue, 0%, 0
Skipped, 0%, 0
2 on-time cycles short of target
[Left out · 0 cycles, not in the 4]
Paused, 0
Switched off, 0
[Open 22 Dec so far, 1 of 1 on time · 100%]
[Open 20 Dec, 0 of 1 on time · 0%]
[Open 18 Dec, 1 of 1 on time · 100%]
[Open 16 Dec, 1 of 1 on time · 100%]
`,
  "PM compliance, trend first": `
[Back to PM compliance]
# Cycles in range
23 Nov to 22 Dec 2026
Show first
[Headline]
[Timeline] chosen
[Comparison]
On time
Not on time
Due cycles by date
[Open 22 Dec so far, 1 of 1 on time · 100%]
[Previous period · 21 Dec]
[Next period] dimmed
[22 Dec so far, On time 1, Not on time 0, Due 1, Rate 100%] chosen
21 Dec, No cycles due
[20 Dec, On time 0, Not on time 1, Due 1, Rate 0%]
19 Dec, No cycles due
[18 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
17 Dec, No cycles due
[16 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
15 Dec, No cycles due
[14 Dec, On time 0, Not on time 1, Due 1, Rate 0%]
13 Dec, No cycles due
[12 Dec, On time 1, Not on time 0, Due 1, Rate 100%]
11 Dec, No cycles due
[Show all 30]
[Due cycles, 10 due cycles, 60%]
[Counted · 10 due cycles]
[On time, 60% · 6]
[Early, 10% · 1]
[Late, 10% · 1]
[Overdue, 10% · 1]
[Skipped, 10% · 1]
2 on-time cycles short of target
[Left out · 2 cycles, not in the 10]
[Paused, 1]
[Switched off, 1]
# Compared with the period before
This period
Previous period
Compared with the period before
20 Dec to 22 Dec 2026 so far · 1 of 2 on time · 50%
Previous period · 20 Nov to 22 Nov 2026 · 0 of 1 on time · 0%
[Earlier date · 17 Dec to 19 Dec 2026 · 1 of 1 on time · 100%]
[Later date] dimmed
[This period, 23 Nov to 22 Dec 2026 · 6 of 10 on time · 2 left out, 60%]
[Previous period, 24 Oct to 22 Nov 2026 · 6 of 10 on time · 2 left out, 60%]
No change
Each rate is on-time cycles over all due cycles in its period, not an average of percentages.
# This period by date
[20 Dec to 22 Dec 2026 so far, On time 1, Not on time 1, Due 2, Rate 50%] chosen
[17 Dec to 19 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[14 Dec to 16 Dec 2026, On time 1, Not on time 1, Due 2, Rate 50%]
[11 Dec to 13 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[8 Dec to 10 Dec 2026, On time 0, Not on time 2, Due 2, Rate 0%]
[5 Dec to 7 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[2 Dec to 4 Dec 2026, On time 1, Not on time 0, Due 1, Rate 100%]
29 Nov to 1 Dec 2026, No cycles due
26 Nov to 28 Nov 2026, No cycles due
23 Nov to 25 Nov 2026, No cycles due
# Previous period by date
[20 Nov to 22 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%] chosen
[17 Nov to 19 Nov 2026, On time 2, Not on time 0, Due 2, Rate 100%]
[14 Nov to 16 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[11 Nov to 13 Nov 2026, On time 1, Not on time 1, Due 2, Rate 50%]
[8 Nov to 10 Nov 2026, On time 0, Not on time 1, Due 1, Rate 0%]
[5 Nov to 7 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[2 Nov to 4 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
[30 Oct to 1 Nov 2026, On time 1, Not on time 0, Due 1, Rate 100%]
27 Oct to 29 Oct 2026, No cycles due
24 Oct to 26 Oct 2026, No cycles due
`,
  "PM compliance, by crew": `
[Back to PM compliance]
# By crew
23 Nov to 22 Dec 2026
[Packaging crew, 5 of 8 on time · 1 left out, 63%]
[No crew, 1 of 2 on time · 1 left out, 50%]
The PM’s default crew at the due point. Targets apply to the whole site.
`,
  "PM compliance, a crew": `
[Back to By crew]
# Packaging crew
5 of 8 on time · 1 left out · 63%
[Due cycles, 8 due cycles, 63%]
[Counted · 8 due cycles]
[On time, 63% · 5]
[Early, 13% · 1]
[Late, 13% · 1]
[Overdue, 13% · 1]
Skipped, 0%, 0
[Left out · 1 cycle, not in the 8]
[Paused, 1]
Switched off, 0
`,
  "PM compliance, by asset": `
[Back to PM compliance]
# By asset
23 Nov to 22 Dec 2026
[By asset]
[Palletizer 1, 4 of 6 on time, 67%]
[Case Sealer CS-3, 2 of 4 on time · 2 left out, 50%]
Lowest first · 2 of 2 assets. Targets apply to the whole site.
[By location]
[Line 4, 4 of 6 on time, 67%]
[Line 3, 2 of 4 on time · 2 left out, 50%]
Lowest first · 2 of 2 locations, by where each asset is now. Targets apply to the whole site.
[Find PM or ID]
[By PM]
[Inspect the seals, PM-0121 · 1 of 1 on time, 100%]
[Clean the belts, PM-0122 · 0 of 1 on time, 0%]
[Monthly gearbox oil check, PM-0123 · 1 of 1 on time, 100%]
[Inspect the seals, PM-0124 · 1 of 1 on time, 100%]
Lowest first · 4 of 12 PMs. A route counts each checkpoint. Targets apply to the whole site.
[Show all 12 PMs]
`,
  "PM compliance, many machines": `
[Back to PM compliance]
# By asset
23 Nov to 22 Dec 2026
[Find asset or code]
[By asset]
[Palletizer 1, 4 of 6 on time, 67%]
[Case Sealer CS-3, 2 of 4 on time · 2 left out, 50%]
[Conveyor 1, 1 of 1 on time, 100%]
[Conveyor 2, 1 of 1 on time, 100%]
Lowest first · 4 of 12 assets. Targets apply to the whole site.
[Show all 12 assets]
[By location]
[Line 4, 4 of 6 on time, 67%]
[Line 3, 2 of 4 on time · 2 left out, 50%]
Lowest first · 2 of 2 locations, by where each asset is now. Targets apply to the whole site.
[Find PM or ID]
[By PM]
[Inspect the seals, PM-0121 · 1 of 1 on time, 100%]
[Clean the belts, PM-0122 · 0 of 1 on time, 0%]
[Monthly gearbox oil check, PM-0123 · 1 of 1 on time, 100%]
[Inspect the seals, PM-0124 · 1 of 1 on time, 100%]
Lowest first · 4 of 12 PMs. A route counts each checkpoint. Targets apply to the whole site.
[Show all 12 PMs]
`,
  "PM compliance, PMs switched off": `
[Back to PM compliance]
# PMs switched off
23 Nov to 22 Dec 2026
Check the old wrapper
PM-0140, Case Sealer CS-3, 1 cycle
“The wrapper is being replaced.”
Site planner · 1 Dec 2026, 09:00
1 PM · 1 cycle left out
`,
  "PM compliance, no PM switched off": `
[Back to PM compliance]
# PMs switched off
23 Nov to 22 Dec 2026
None here
`,
  "PM compliance, the PMs behind it": `
[Back to Cycles in range]
# Due cycles
10 cycles · whole site · 23 Nov to 22 Dec 2026
[How this is counted]
[Inspect the seals, PM-0121, Palletizer 1, Packaging crew, due 22 Dec 2026, On time · done 22 Dec]
[Open work order WO-2601]
[Clean the belts, PM-0122, Case Sealer CS-3, Packaging crew, due 20 Dec 2026, Late · done 20 Dec, 3 days after the window closed]
[Monthly gearbox oil check, PM-0123, Palletizer 1, Packaging crew, due 18 Dec 2026, On time · done 18 Dec]
[Inspect the seals, PM-0124, Case Sealer CS-3, No crew, due 16 Dec 2026, On time · done 16 Dec]
[Clean the belts, PM-0125, Palletizer 1, Packaging crew, due 14 Dec 2026, Overdue]
[Monthly gearbox oil check, PM-0126, Case Sealer CS-3, Packaging crew, due 12 Dec 2026, On time · done 12 Dec]
[Inspect the seals, PM-0127, Palletizer 1, Packaging crew, due 10 Dec 2026, Early · done 10 Dec]
[Clean the belts, PM-0128, Case Sealer CS-3, No crew, due 8 Dec 2026, Skipped · Site planner · 8 Dec 2026, 09:00, “The line was down for the week.”]
[Monthly gearbox oil check, PM-0129, Palletizer 1, Packaging crew, due 6 Dec 2026, On time · done 6 Dec]
[Clean the belts, PM-0131, Palletizer 1, Packaging crew, due 2 Dec 2026, On time · done 2 Dec]
`,
  "PM compliance, the PMs behind it, reader": `
[Back to Cycles in range]
# Due cycles
10 cycles · whole site · 23 Nov to 22 Dec 2026
[How this is counted]
Inspect the seals, PM-0121, Palletizer 1, Packaging crew, due 22 Dec 2026, On time, done 22 Dec
Clean the belts, PM-0122, Case Sealer CS-3, Packaging crew, due 20 Dec 2026, Late, done 20 Dec, 3 days after the window closed
Monthly gearbox oil check, PM-0123, Palletizer 1, Packaging crew, due 18 Dec 2026, On time, done 18 Dec
Inspect the seals, PM-0124, Case Sealer CS-3, No crew, due 16 Dec 2026, On time, done 16 Dec
Clean the belts, PM-0125, Palletizer 1, Packaging crew, due 14 Dec 2026, Overdue
Monthly gearbox oil check, PM-0126, Case Sealer CS-3, Packaging crew, due 12 Dec 2026, On time, done 12 Dec
Inspect the seals, PM-0127, Palletizer 1, Packaging crew, due 10 Dec 2026, Early, done 10 Dec
Clean the belts, PM-0128, Case Sealer CS-3, No crew, due 8 Dec 2026, Skipped, Site planner, 8 Dec 2026, 09:00, “The line was down for the week.”
Monthly gearbox oil check, PM-0129, Palletizer 1, Packaging crew, due 6 Dec 2026, On time, done 6 Dec
Clean the belts, PM-0131, Palletizer 1, Packaging crew, due 2 Dec 2026, On time, done 2 Dec
`,
  "PM compliance, the PMs behind it, none late": `
[Back to Cycles in range]
# Overdue cycles
1 cycle · whole site · 23 Nov to 22 Dec 2026
Fell due while the previous work order was still open
[Clean the belts, PM-0125, Palletizer 1, Packaging crew, due 14 Dec 2026, Overdue]
`,
  "PM compliance, the PMs behind it, loading": `
[Back to Cycles in range]
# Late cycles
[How this is counted]
Loading…
`,
  "PM compliance, the PMs behind it, not loaded": `
[Back to Cycles in range]
# Late cycles
[How this is counted]
Load failed
# Couldn’t load these cycles
Nothing was changed. Try again, or go back and open the number again.
[Try again]
`,
  "PM compliance, the PMs behind it, no access": `
[Back to Cycles in range]
# Due cycles
[How this is counted]
You can’t see PM compliance at this site
Ask an Admin for a role that reads site records.
`,
  "PM compliance, the PMs behind it, no signal": `
[Back to Cycles in range]
# Due cycles
10 cycles · whole site · 23 Nov to 22 Dec 2026
[How this is counted]
No connection
Loaded 22 Dec 2026, 09:00
[Inspect the seals, PM-0121, Palletizer 1, Packaging crew, due 22 Dec 2026, On time · done 22 Dec]
[Open work order WO-2601]
[Clean the belts, PM-0122, Case Sealer CS-3, Packaging crew, due 20 Dec 2026, Late · done 20 Dec, 3 days after the window closed]
[Monthly gearbox oil check, PM-0123, Palletizer 1, Packaging crew, due 18 Dec 2026, On time · done 18 Dec]
[Inspect the seals, PM-0124, Case Sealer CS-3, No crew, due 16 Dec 2026, On time · done 16 Dec]
[Clean the belts, PM-0125, Palletizer 1, Packaging crew, due 14 Dec 2026, Overdue]
[Monthly gearbox oil check, PM-0126, Case Sealer CS-3, Packaging crew, due 12 Dec 2026, On time · done 12 Dec]
[Inspect the seals, PM-0127, Palletizer 1, Packaging crew, due 10 Dec 2026, Early · done 10 Dec]
[Clean the belts, PM-0128, Case Sealer CS-3, No crew, due 8 Dec 2026, Skipped · Site planner · 8 Dec 2026, 09:00, “The line was down for the week.”]
[Monthly gearbox oil check, PM-0129, Palletizer 1, Packaging crew, due 6 Dec 2026, On time · done 6 Dec]
[Clean the belts, PM-0131, Palletizer 1, Packaging crew, due 2 Dec 2026, On time · done 2 Dec]
`,
  "PM recovery": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
[Clean the belts, PM-0125, due 14 Dec 2026, Late · window closed 15 Dec 2026]
[Open work order WO-2601]
[Change the oil, PM-0126, due at 1,500 hr, Reading needed · window is 1,450 to 1,550 hr, This meter has no confirmed reading, so Hum can’t tell if the work is late.]
`,
  "PM recovery, planner": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
[Select all]
[Select work to change] dimmed
[Clean the belts, PM-0125, due 14 Dec 2026, Late · window closed 15 Dec 2026]
[Open work order WO-2601]
[Select WO-2601]
[Change the oil, PM-0126, due at 1,500 hr, Reading needed · window is 1,450 to 1,550 hr, This meter has no confirmed reading, so Hum can’t tell if the work is late.]
[Select WO-2602]
`,
  "PM recovery, planner, all chosen": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
[Clear selection]
[Change 2 work orders]
[Clean the belts, PM-0125, due 14 Dec 2026, Late · window closed 15 Dec 2026]
[Open work order WO-2601]
[Select WO-2601] chosen
[Change the oil, PM-0126, due at 1,500 hr, Reading needed · window is 1,450 to 1,550 hr, This meter has no confirmed reading, so Hum can’t tell if the work is late.]
[Select WO-2602] chosen
`,
  "PM recovery, changing the work": `
(over the page)
[Cancel]
# Edit PM
[Review changes]
Change 2 PM work orders
Only what you set here changes. You review it before anything is saved.
[Lead, Leave as it is]
[Crew, Leave as it is]
[Day, Leave as it is]
`,
  "PM recovery, the change reviewed": `
(over the page)
[Back]
# Review
[Save 1 change]
Change 2 PM work orders
Moving late work doesn’t change its compliance score.
WO-2601 · Clean the belts
Crew, from No crew to Packaging crew
After its on-time window. It still counts as late.
`,
  "PM recovery, none": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
Nothing needs attention
No PM work orders are open.
`,
  "PM recovery, loading": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
Loading…
`,
  "PM recovery, not loaded": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
Load failed
# Couldn’t load PM work needing attention
Nothing was changed.
[Try again]
`,
  "PM recovery, no access": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
You can’t see PM compliance at this site
Ask an Admin for a role that reads site records.
`,
  "PM recovery, no signal": `
[Back to PM compliance]
# PM work needing attention
Open work orders now, whatever the range
No connection
Loaded 22 Dec 2026, 09:00
[Clean the belts, PM-0125, due 14 Dec 2026, Late · window closed 15 Dec 2026]
[Open work order WO-2601]
[Change the oil, PM-0126, due at 1,500 hr, Reading needed · window is 1,450 to 1,550 hr, This meter has no confirmed reading, so Hum can’t tell if the work is late.]
`,
  "Suggested plan": `
# Suggested plan
[This week] chosen
[Next week]
Clean the belts, WO-2601, Priority 1, Criticality A, Suggested Wed 23 Dec, Day shift
Change the oil, WO-2602, Priority 2, Criticality A, Already late. Place it yourself in Planner.
[Open Planner for WO-2602]
Open PM work by priority. Nothing changes until a Planner confirms.
[Review in Planner]
`,
  "Suggested plan, reader": `
# Suggested plan
[This week] chosen
[Next week]
Clean the belts, WO-2601, Priority 1, Criticality A, Suggested Wed 23 Dec, Day shift
Open PM work by priority. Nothing changes until a Planner confirms.
Only a Planner can apply this plan.
`,
  "Suggested plan, nothing to plan": `
# Suggested plan
[This week] chosen
[Next week]
Open PM work by priority. Nothing changes until a Planner confirms.
No PM work is waiting to be scheduled.
`,
  "Suggested plan, loading": `
# Suggested plan
[This week] chosen
[Next week]
Open PM work by priority. Nothing changes until a Planner confirms.
Loading…
`,
  "Suggested plan, not loaded": `
# Suggested plan
[This week] chosen
[Next week]
Open PM work by priority. Nothing changes until a Planner confirms.
Load failed
# Couldn’t load the suggested plan
Nothing was changed.
[Try again]
`,
  "Suggested plan, no signal": `
# Suggested plan
[This week] chosen
[Next week]
Open PM work by priority. Nothing changes until a Planner confirms.
# Couldn’t load the suggested plan
Connect to Hum to load this plan.
`,
};
