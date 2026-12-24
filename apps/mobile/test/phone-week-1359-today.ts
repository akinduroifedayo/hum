// What each screen of the planner’s week said, in order, before #1359 redrew
// it: `[button]`, `# heading`, `field = value`, plain words. Recorded from the
// screens as they were; `phone-week-1359.test.ts` names what moved on purpose.
// `(the day)` is `day`; `(the day, break-in)` is `dayBreakIn`.

export const day = `
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 9.3 / 16 h] chosen
[Thu 17 Dec, 4 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Wed 16 Dec
Planned / available
9.3 / 16 h
1 job without an estimate
Crew A
Day shift · 06:00–14:00
9 / 8 h
+1 h
[2 PMs on one asset, Case Sealer CS-3, 1.5 hours, both on time, shared window Tue 15 to Sat 19]
[Corrective, Fix the leak on the filler, WO-1004, 6 hours, not ready: Parts kitted, Permit or lockout]
[PM, Monthly gearbox oil check, WO-2562, 1.5 hours, early here, due Sun 20, on time from Fri 18]
Crew B
Late shift · 14:00–22:00
0.3 / 8 h
[Corrective, Replace a guard switch, WO-1005, 0.3 hours]
[Corrective, Align the outfeed rollers, WO-1006, No estimate]
Weekend crew
Off shift
`;

export const dayBreakIn = day.replace("lockout]", "lockout, break-in work]");

export const today: Record<string, string> = {
  "the week": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "another day": `
[Back to Work orders]
[Week options]
# Planner’s week
[Today]
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 9.3 / 16 h]
[Thu 17 Dec, 4 / 16 h] chosen
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Thu 17 Dec
Planned / available
4 / 16 h
Crew A
Day shift · 06:00–14:00
4 / 8 h
[Corrective, Swap the labeller belt, WO-1007, 4 hours]
Crew B
Late shift · 14:00–22:00
0 / 8 h
Weekend crew
Off shift
[Backlog 5 · 3 PMs to place]
`,
  "the next week": `
[Back to Work orders]
[Week options]
# Planner’s week
[Today]
Dallas Plant 02
[Previous week]
Wk 52 · Dec 21–27
6 PMs due · 1 with no forecast
[Next week]
[Mon 21 Dec, 0 / 16 h] chosen
[Tue 22 Dec, 0 / 16 h]
[Wed 23 Dec, 0 / 16 h]
[Thu 24 Dec, 0 / 16 h]
[Fri 25 Dec, 0 / 8 h]
[Sat 26 Dec, 0 / 12 h]
[Sun 27 Dec, 0 / 12 h]
Nothing planned for week 52
6 PMs are due this week. Place them from the backlog, one shift at a time.
[Open backlog]
Mon 21 Dec
Planned / available
0 / 16 h
Crew A
Day shift · 06:00–14:00
0 / 8 h
Crew B
Late shift · 14:00–22:00
0 / 8 h
Weekend crew
Off shift
[Backlog 5 · 3 PMs to place]
`,
  "a locked week": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02 ·
Locked
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Week summary]
(the day, break-in)
[Backlog 5 · 3 PMs to place]
`,
  "a locked week, its summary open": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02 ·
Locked
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Week summary]
Schedule compliance, 0 / 6, baseline work orders complete, 0%
[Break-in work, 0, done outside the baseline]
[Baseline, Baseline 2 · Locked Sat 12 Dec 10:02 by Priya Nair]
(the day, break-in)
[Backlog 5 · 3 PMs to place]
`,
  "an unlocked week": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Week summary]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "reports not loaded": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02 ·
Locked
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
Couldn’t load the week’s reports
[Try again]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "someone who only reads": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02 ·
Locked
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Week summary]
(the day, break-in)
[Backlog 5]
`,
  "nothing scheduled": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 0 / 16 h] chosen
[Thu 17 Dec, 0 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Nothing planned for week 51
6 PMs are due this week. Place them from the backlog, one shift at a time.
[Open backlog]
Wed 16 Dec
Planned / available
0 / 16 h
Crew A
Day shift · 06:00–14:00
0 / 8 h
Crew B
Late shift · 14:00–22:00
0 / 8 h
Weekend crew
Off shift
[Backlog 5 · 3 PMs to place]
`,
  "nothing scheduled, someone who only reads": `
[Back to Work orders]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 0 / 16 h] chosen
[Thu 17 Dec, 0 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Nothing planned for week 51
6 PMs are due this week. Place them from the backlog, one shift at a time.
[Open backlog]
Wed 16 Dec
Planned / available
0 / 16 h
Crew A
Day shift · 06:00–14:00
0 / 8 h
Crew B
Late shift · 14:00–22:00
0 / 8 h
Weekend crew
Off shift
[Backlog 5]
`,
  loading: `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 9.3 / 16 h] chosen
[Thu 17 Dec, 4 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Loading the week
[Backlog 5 · 3 PMs to place]
`,
  "not loaded": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 9.3 / 16 h] chosen
[Thu 17 Dec, 4 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
Load failed
# Couldn’t load the week
Nothing was changed. PM due dates and windows will show once the week loads.
[Try again]
[Backlog 5 · 3 PMs to place]
`,
  "no signal, nothing kept": `
[Back to Work orders]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
[Next week]
[Mon 14 Dec, 0 / 16 h]
[Tue 15 Dec, 0 / 16 h]
[Today, Wed 16 Dec, 9.3 / 16 h] chosen
[Thu 17 Dec, 4 / 16 h]
[Fri 18 Dec, 0 / 8 h]
[Sat 19 Dec, 0 / 12 h]
[Sun 20 Dec, 0 / 12 h]
No connection
Connect to Hum to load the week.
[Backlog 5 · 3 PMs to place]
`,
  "no signal, the last copy": `
[Back to Work orders]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
Week as loaded Wed 16 Dec, 09:12
[Next week]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "PMs not refreshed": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
Couldn’t load the week
Nothing was changed. PM due dates and windows will show once the week loads.
[Try again]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "a draft on its way": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
Proposal · Hum is drafting week 51…
You can keep planning by hand.
[Stop drafting]
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "a draft that failed": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
Draft failed
Nothing changed on the week, and planning by hand still works.
[Try again]
[Dismiss]
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
(the day)
[Backlog 5 · 3 PMs to place]
`,
  "a draft with nothing to place": `
[Back to Work orders]
[Week options]
# Planner’s week
Dallas Plant 02
[Previous week]
Wk 51 · Dec 14–20
6 PMs due · 1 with no forecast
[Next week]
(the day)
[Backlog 5 · 3 PMs to place]
# Draft week
Proposal
0 placements · 0 h
Confirm to schedule. Hum rechecks each placement.
# Placements · 0
# Left in the backlog · 5
WO-2601, Weekly filter change, No crew with free hours
WO-2602, Clean the sensor heads, No crew with free hours
WO-2603, Check the nozzle seals, No crew with free hours
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No crew with free hours
[Confirm Draft week]
[Cancel]
`,
  "week options": `
[Close week options]
# Week options
[Draft week]
[Lock week…]
`,
  "week options, locked": `
[Close week options]
# Week options
[Unlock week…]
[Schedule changes · 6]
`,
  "week options, no signal": `
[Close week options]
# Week options
[Schedule changes · 6]
Locking and Draft week need a connection
`,
  "week options, someone who only reads": `
[Close week options]
# Week options
[Schedule changes · 6]
`,
  backlog: `
Backlog · 5
[Close]
Meter PM
2 h
Weekly filter change
WO‑2601 · due at 3,250 hr
No forecast · No readings yet
Planned
[Choose shift]
[Open work order]
2 PMs on one asset
1.8 h
Filler FL-2
Clean the sensor heads
WO‑2602 · due Wed 16
0.8 h
Check the nozzle seals
WO‑2603 · due Wed 16
1 h
Shared window Tue 15 – Sat 19
[Choose shift for both]
Corrective
0.3 h
Repair the case sealer door
WO‑2604
Approved
Not ready · Parts kitted
[Plan work order]
[Open work order]
Corrective
No estimate
Trace the air leak
WO‑2605
Planned
[Choose shift]
[Open work order]
`,
  "backlog, someone who only reads": `
Backlog · 5
[Close]
Meter PM
2 h
Weekly filter change
WO‑2601 · due at 3,250 hr
No forecast · No readings yet
Planned
[Open work order]
2 PMs on one asset
1.8 h
Filler FL-2
Clean the sensor heads
WO‑2602 · due Wed 16
0.8 h
Check the nozzle seals
WO‑2603 · due Wed 16
1 h
Shared window Tue 15 – Sat 19
Corrective
0.3 h
Repair the case sealer door
WO‑2604
Approved
Not ready · Parts kitted
[Open work order]
Corrective
No estimate
Trace the air leak
WO‑2605
Planned
[Open work order]
`,
  "an empty backlog": `
Backlog · 0
[Close]
Backlog is clear.
`,
  placing: `
Schedule WO-2601
[Cancel]
Weekly filter change
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec] chosen
[Thu 17 Dec]
[Fri 18 Dec]
[Sat 19 Dec]
[Sun 20 Dec]
Crew & Shift
[Crew A] chosen
[Crew B]
[Weekend crew]
Lead
[Dana Reyes]
[Luis Romero]
Wed 16 Dec · Day shift (06:00–14:00)
9 / 8 h → 11 / 8 h · +3 h
[Confirm schedule]
`,
  "placing, over capacity": `
Schedule WO-2601
[Cancel]
Weekly filter change
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec]
[Thu 17 Dec] chosen
[Fri 18 Dec]
[Sat 19 Dec]
[Sun 20 Dec]
Crew & Shift
[Crew A] chosen
[Crew B]
[Weekend crew]
Lead
[Dana Reyes]
[Luis Romero]
Thu 17 Dec · Day shift (06:00–14:00)
7.5 / 8 h → 9.5 / 8 h · +1.5 h
[Confirm schedule]
`,
  "placing, a crew off shift": `
Schedule WO-2601
[Cancel]
Weekly filter change
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec]
[Thu 17 Dec]
[Fri 18 Dec]
[Sat 19 Dec] chosen
[Sun 20 Dec]
Crew & Shift
[Crew A] chosen
[Crew B]
[Weekend crew]
Lead
[Dana Reyes]
[Luis Romero]
Day shift is off on Sat 19 Dec. It works Mon 14 – Fri 18 and Mon 21 – Fri 25.
[Confirm schedule] dimmed
`,
  "placing two PMs": `
Schedule WO-2602 and WO-2603
[Cancel]
Clean the sensor heads · Check the nozzle seals
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec] chosen
[Thu 17 Dec]
[Fri 18 Dec]
[Sat 19 Dec]
[Sun 20 Dec]
Crew & Shift
[Crew A] chosen
[Crew B]
[Weekend crew]
Lead
[Dana Reyes]
[Luis Romero]
Wed 16 Dec · Day shift (06:00–14:00)
9 / 8 h → 10.8 / 8 h · +2.8 h
Both on time
Shared window Tue 15 – Sat 19
[Confirm schedule]
`,
  "placing in a locked week": `
Schedule WO-2601
[Cancel]
Weekly filter change
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec] chosen
[Thu 17 Dec]
[Fri 18 Dec]
[Sat 19 Dec]
[Sun 20 Dec]
Crew & Shift
[Crew A] chosen
[Crew B]
[Weekend crew]
Lead
[Dana Reyes]
[Luis Romero]
Wed 16 Dec · Day shift (06:00–14:00)
9 / 8 h → 11 / 8 h · +3 h
Not in the baseline · counts as break-in work when it’s done this week
Reason for the change = ()
The baseline stays as it was.
[Confirm schedule]
`,
  "a pair of PMs": `
# 2 PMs on one asset
1.5 h
Case Sealer CS-3
Wed 16 Dec · Day shift · Crew A
Both on time · shared window Tue 15 – Sat 19 Dec
# Work orders · 2
[Grease the infeed bearings, WO-2556, 1 h, Scheduled, due Wed 16 Dec, on time Tue 15 to Sat 19 Dec]
[Check the belt tension, WO-2557, 0.5 h, Scheduled, due Wed 16 Dec, on time Tue 15 to Sat 19 Dec]
These stay separate work orders. Each keeps its own status, history and PM cycle.
[Move both]
[Back to backlog]
[Close]
`,
  "a pair of PMs, someone who only reads": `
# 2 PMs on one asset
1.5 h
Case Sealer CS-3
Wed 16 Dec · Day shift · Crew A
Both on time · shared window Tue 15 – Sat 19 Dec
# Work orders · 2
[Grease the infeed bearings, WO-2556, 1 h, Scheduled, due Wed 16 Dec, on time Tue 15 to Sat 19 Dec]
[Check the belt tension, WO-2557, 0.5 h, Scheduled, due Wed 16 Dec, on time Tue 15 to Sat 19 Dec]
These stay separate work orders. Each keeps its own status, history and PM cycle.
[Close]
`,
  "a pair of PMs, back to the backlog": `
# Move both back to Planned
This takes WO-2556 and WO-2557 off Wed 16 Dec · Day shift. The reason stays in each work order’s Activity.
Reason = ()
[Move both back to Planned]
[Cancel]
`,
  locking: `
# Lock week 51?
Dallas Plant 02
Mon 14 – Sun 20 Dec · site time, Chicago
7 work orders in the baseline
3 crews · 13.3 / 96 h
5 left in the backlog
Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.
Locking needs a connection. Work done offline is never made late by a lock.
[Lock week]
[Cancel]
`,
  "locking, on its way": `
# Lock week 51?
Dallas Plant 02
Mon 14 – Sun 20 Dec · site time, Chicago
7 work orders in the baseline
3 crews · 13.3 / 96 h
5 left in the backlog
Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.
Locking needs a connection. Work done offline is never made late by a lock.
[Locking…] dimmed
`,
  "locking, failed": `
# Lock week 51?
Dallas Plant 02
Mon 14 – Sun 20 Dec · site time, Chicago
7 work orders in the baseline
3 crews · 13.3 / 96 h
5 left in the backlog
Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.
Locking needs a connection. Work done offline is never made late by a lock.
Couldn’t lock the week. Nothing changed.
[Try again]
[Lock week]
[Cancel]
`,
  unlocking: `
# Unlock week 51?
The baseline from Sat 12 Dec 10:02 and its history stay. Hum keeps reporting against it until you lock again.
Reason = ()
[Unlock week]
[Keep locked]
`,
  "a draft": `
# Draft week
Proposal
3 placements · 3.8 h · 2 PMs inside their window
Confirm to schedule. Hum rechecks each placement.
# Placements · 3
Filler FL-2 · 2 PMs placed together
1.8 h
WO-2602, Clean the sensor heads, Wed 16, Late shift, Crew B, 0.8 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2602, Clean the sensor heads]
WO-2603, Check the nozzle seals, Wed 16, Late shift, Crew B, 1 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2603, Check the nozzle seals]
WO-2601, Weekly filter change, Thu 17, Day shift, Crew A, 2 h, No forecast, No readings yet
[Edit placement, WO-2601, Weekly filter change]
# Left in the backlog · 2
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No forecast, No readings yet. Choose a shift yourself.
[Confirm Draft week]
[Cancel]
`,
  "a draft over capacity": `
# Draft week
Proposal
3 placements · 3.8 h · 2 PMs inside their window
Confirm to schedule. Hum rechecks each placement.
Thu 17 · Crew A · Day shift
9.5 / 8 h · 1.5 h over
# Placements · 3
Filler FL-2 · 2 PMs placed together
1.8 h
WO-2602, Clean the sensor heads, Wed 16, Late shift, Crew B, 0.8 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2602, Clean the sensor heads]
WO-2603, Check the nozzle seals, Wed 16, Late shift, Crew B, 1 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2603, Check the nozzle seals]
WO-2601, Weekly filter change, Thu 17, Day shift, Crew A, 2 h, No forecast, No readings yet
[Edit placement, WO-2601, Weekly filter change]
# Left in the backlog · 2
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No forecast, No readings yet. Choose a shift yourself.
[Confirm Draft week]
[Cancel]
`,
  "a draft, moving one": `
[Draft week]
# Edit placement
WO-2601 · Weekly filter change
Day
[Mon 14 Dec]
[Tue 15 Dec]
[Wed 16 Dec]
[Thu 17 Dec] chosen
[Fri 18 Dec]
[Sat 19 Dec]
[Sun 20 Dec]
Shift and crew
[Day shift · No crew]
[Weekend shift · No crew]
[Late shift · No crew]
[Day shift · Crew A] chosen
[Late shift · Crew B]
[Weekend shift · Weekend crew]
Lead
[No lead] chosen
[Dana Reyes]
[Luis Romero]
Start time (optional) = (HH:MM)
Use 24-hour time in HH:MM.
Crew A · Thu 17 · 4 / 8 h → 6 / 8 h
No forecast · No readings yet
Changes the Proposal only
[Update proposal]
[Cancel]
`,
  "a draft, one moved over capacity": `
# Draft week
Proposal
3 placements · 3.8 h · 2 PMs inside their window
Confirm to schedule. Hum rechecks each placement.
Wed 16 · Crew A · Day shift
11 / 8 h · 3 h over
# Placements · 3
Filler FL-2 · 2 PMs placed together
1.8 h
WO-2602, Clean the sensor heads, Wed 16, Late shift, Crew B, 0.8 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2602, Clean the sensor heads]
WO-2603, Check the nozzle seals, Wed 16, Late shift, Crew B, 1 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2603, Check the nozzle seals]
WO-2601, Weekly filter change, Wed 16, Day shift, Crew A, 2 h, No forecast, No readings yet
[Edit placement, WO-2601, Weekly filter change]
# Left in the backlog · 2
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No forecast, No readings yet. Choose a shift yourself.
[Confirm Draft week]
[Cancel]
`,
  "a draft Hum didn’t take": `
# Draft week
Proposal
1 placement changed since Hum drafted. Fix it or leave it in the backlog, then confirm again.
3 placements · 3.8 h · 2 PMs inside their window
Confirm to schedule. Hum rechecks each placement.
# Placements · 3
WO-2601, Weekly filter change, Thu 17, Day shift, Crew A, 2 h, No forecast, No readings yet, Crew A is off on Thu 17.
[Edit placement, WO-2601, Weekly filter change]
[Leave in backlog, WO-2601, Weekly filter change]
Filler FL-2 · 2 PMs placed together
1.8 h
WO-2602, Clean the sensor heads, Wed 16, Late shift, Crew B, 0.8 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2602, Clean the sensor heads]
WO-2603, Check the nozzle seals, Wed 16, Late shift, Crew B, 1 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2603, Check the nozzle seals]
# Left in the backlog · 2
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No forecast, No readings yet. Choose a shift yourself.
[Confirm Draft week]
[Cancel]
`,
  "a draft, not sent": `
# Draft week
Proposal
3 placements · 3.8 h · 2 PMs inside their window
Confirm to schedule. Hum rechecks each placement.
# Placements · 3
Filler FL-2 · 2 PMs placed together
1.8 h
WO-2602, Clean the sensor heads, Wed 16, Late shift, Crew B, 0.8 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2602, Clean the sensor heads]
WO-2603, Check the nozzle seals, Wed 16, Late shift, Crew B, 1 h, On time, Due Wed 16, window Tue 15 to Sat 19
[Edit placement, WO-2603, Check the nozzle seals]
WO-2601, Weekly filter change, Thu 17, Day shift, Crew A, 2 h, No forecast, No readings yet
[Edit placement, WO-2601, Weekly filter change]
# Left in the backlog · 2
WO-2604, Repair the case sealer door, Not ready, Parts kitted
WO-2605, Trace the air leak, No forecast, No readings yet. Choose a shift yourself.
Couldn’t confirm the draft. Nothing was scheduled.
[Confirm Draft week]
[Cancel]
`,
  "schedule changes": `
[Back to Planner’s week]
Week 51
# Schedule changes · 6
Dallas Plant 02 · site time, Chicago
# Baselines
Baseline 2 · Current
Locked Sat 12 Dec 10:02 by Priya Nair · 0 / 6 complete
Baseline 1
Locked Fri 11 Dec 14:20 by Priya Nair · Unlocked Sat 12 Dec 09:10 by Priya Nair · 0 / 3 complete
“Line 2 down for retool”
# Changes since baseline 2
WO-1004
Fix the leak on the filler
Backlog → Wed 16 · Day shift · Crew A
Priya Nair · Sat 12 Dec 12:00
Reason: Leak on the filler
Break-in
WO-1007
Swap the labeller belt
Wed 16 · Day shift · Crew A → Thu 17 · Day shift · Crew A
Priya Nair · Sat 12 Dec 11:40
Reason: Crew A short-handed
Week locked
Baseline 2
Priya Nair · Sat 12 Dec 10:02
[Changes during baseline 1, 3]
`,
  "schedule changes, one saved on this phone": `
[Back to Planner’s week]
Week 51
# Schedule changes · 7
Dallas Plant 02 · site time, Chicago
# Baselines
Baseline 2 · Current
Locked Sat 12 Dec 10:02 by Priya Nair · 0 / 6 complete
Baseline 1
Locked Fri 11 Dec 14:20 by Priya Nair · Unlocked Sat 12 Dec 09:10 by Priya Nair · 0 / 3 complete
“Line 2 down for retool”
# Changes since baseline 2
WO-2562
Monthly gearbox oil check
Fri 18 · Day shift · Crew A → Fri 18 · Day shift · Crew A
Reason: Oil arrives Friday
Saved on device
Waiting for the server
WO-1004
Fix the leak on the filler
Backlog → Wed 16 · Day shift · Crew A
Priya Nair · Sat 12 Dec 12:00
Reason: Leak on the filler
Break-in
WO-1007
Swap the labeller belt
Wed 16 · Day shift · Crew A → Thu 17 · Day shift · Crew A
Priya Nair · Sat 12 Dec 11:40
Reason: Crew A short-handed
Week locked
Baseline 2
Priya Nair · Sat 12 Dec 10:02
[Changes during baseline 1, 3]
`,
  "schedule changes, reports not loaded": `
[Back to Planner’s week]
Week 51
# Couldn’t load schedule changes
Dallas Plant 02 · site time, Chicago
Couldn’t load schedule changes.
[Try again]
`,
};
