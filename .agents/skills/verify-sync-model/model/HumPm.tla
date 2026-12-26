------------------------------- MODULE HumPm -------------------------------
(***************************************************************************)
(* One PM's schedule (#516; PM rules 1, 3, 4, 5, 7, 8, 9, 10; GLOSSARY     *)
(* "Switched off", "PM compliance"), as                                    *)
(* `packages/session/src/pm-schedule.ts` works it out. Each slice has one  *)
(* Shape: a time trigger (Interval days), a meter trigger (MInterval on    *)
(* the meter), or both, whichever comes first. The PM is an asset PM on    *)
(* asset a1 or, on a time trigger, a route over a1 and a2; fixed or        *)
(* floating. With Edits (#522) a route's stops change, at most two of      *)
(* three assets at a time, and each stop is done on its own day or skipped *)
(* with a reason; `want` is what the PM holds, and the engine's assets     *)
(* follow it at once, when a person applies it to the open work order, or  *)
(* when that order ends. Its start is today's or a past one (a PM set up   *)
(* from its last service), on or switched off. Days pass one at a time;    *)
(* readings are confirmed, voided and corrected, and the meter rolls over; *)
(* people complete, skip or raise a cycle, pause, return or retire an      *)
(* asset, and switch the PM off and on. An imported PM has no schedule     *)
(* until Hum first starts it, and its assets can change before that (#1018).*)
(*                                                                         *)
(* One action is one transaction: one `stepPm` call, or the calls          *)
(* `settlePmMeter`, `endPmWorkOrder` and `restopped` chain. The engine is  *)
(* pure, and the caller stores the state, the records and the effects      *)
(* together. An event dated after the PM's day is the same as Tick up to   *)
(* that day, then the event, because `advanceTo` evaluates every day in    *)
(* between, so each event here happens on the PM's current day. Out of     *)
(* service and In storage are one state, "paused": the engine treats them  *)
(* alike (`isPaused`). A trigger's start point is always its due point     *)
(* less one interval, so only the due points are kept. The operator names  *)
(* follow the engine's functions.                                          *)
(*                                                                         *)
(* The records the engine gives out are judged as each step makes them;    *)
(* `h` keeps only what the rules need of the past (which cycles and due    *)
(* points were scored, which work orders were made, which rules a record   *)
(* broke), so histories that differ only in order collapse.                *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
  Shape,      \* "time", "meter" or "both" (a PM on whichever comes first)
  Interval,   \* time interval in days
  Lead,       \* lead time in days, shorter than the interval (PM rule 4)
  MInterval,  \* meter interval
  MLead,      \* the meter's lead, in reading (PM rule 4)
  Share,      \* the tolerance share each side, in percent of each trigger's interval (PM rule 7)
  Back,       \* how many days before day 0 the PM may start: a set, 0 for today
  MBack,      \* how far past its start reading the meter may be on day 0: a set
  Roll,       \* what a rollover or replacement adds to the dial, once per run
  MaxDay,     \* the last day explored
  MaxReading, \* the highest use explored
  MaxCycle,   \* the highest cycle number explored
  Edits,      \* TRUE when a route's stops change and each is decided on its own day (#522)
  Mutant      \* "none", or a broken variant that must break a rule (scripts/check.mjs)

Null == -1000
Fuel == 8  \* the most turns of one of the engine's loops in one evaluate

VARIABLES
  kind,    \* "asset" or "route", fixed per run
  mode,    \* "fixed" or "floating", fixed per run
  anchor,  \* the time trigger's start day, fixed per run (the fixed grid is anchor + k * Interval)
  pm,      \* the engine's PmState
  want,    \* the stops the PM holds (pm.checkpoints); the engine's are DOMAIN pm.assets
  early,   \* an imported PM that has no schedule yet (see Early)
  h        \* what the rules keep of the past (see Hist)

vars == <<kind, mode, anchor, pm, want, early, h>>

HasTime == Shape # "meter"
HasMeter == Shape # "time"
AssetsOf == IF kind = "asset" THEN {"a1"} ELSE {"a1", "a2"}
\* The stops a route can be edited to: one or two of three assets.
Routes == {x \in SUBSET {"a1", "a2", "a3"} : Cardinality(x) \in 1..2}
\* `from` is the day the work order was made (created_day), kept only with Edits.
NoOpen == [on |-> FALSE, c |-> 0, due |-> Null, mdue |-> Null, next |-> Null, from |-> Null,
           paused |-> FALSE, cps |-> {}, win |-> 0]
NoDone == [to |-> 0, mdue |-> Null, gov |-> "none", late |-> FALSE]
Max(a, b) == IF a > b THEN a ELSE b
Min(a, b) == IF a < b THEN a ELSE b

\* PM rule 7's window each side of the due point: the share of the interval, in whole days or
\* units. Days and readings are whole, so the floor scores as the exact share does. A time
\* trigger of 7 days or longer gets at least one day, unless the share is 0% (#1042). The rules
\* judge on these.
TimeWindow ==
  IF Interval >= 7 /\ Share > 0 THEN Max((Share * Interval) \div 100, 1)
  ELSE (Share * Interval) \div 100
MeterWindow == (Share * MInterval) \div 100

\* pmTimeWindow and pmMeterWindow, as the engine works them out.
PmTimeWindow == IF Mutant = "no_weekly_minimum" THEN (Share * Interval) \div 100 ELSE TimeWindow
PmMeterWindow ==
  IF Mutant = "meter_weekly_minimum" /\ Interval >= 7 /\ Share > 0 THEN Max(MeterWindow, 1)
  ELSE MeterWindow

(* --- The engine's helpers --- *)

\* liveAssets, assetsPaused. With every stop Retired and new ones waiting the engine counts the
\* route as paused, so that it resumes on them (#522).
LiveAssets(s) == {a \in DOMAIN s.assets : s.assets[a] # "retired"}
AssetsPaused(s) == \A a \in LiveAssets(s) : s.assets[a] = "paused"

\* offOutcome: what a cycle falling due now is recorded as, if not a work order.
OffOutcome(s) ==
  IF Mutant = "switched_off_beats_paused"
  THEN IF s.off THEN "switched_off" ELSE IF AssetsPaused(s) THEN "paused" ELSE "none"
  ELSE IF AssetsPaused(s) THEN "paused" ELSE IF s.off THEN "switched_off" ELSE "none"

\* pmShares, cross-multiplied so they compare as whole numbers; a trigger with no start counts 0.
TimeShare(s) == IF s.due = Null THEN 0 ELSE (s.day - (s.due - Interval)) * MInterval
MeterShare(s) == IF s.mdue = Null THEN 0 ELSE (s.r - (s.mdue - MInterval)) * Interval

\* pmGoverning: the trigger further through its interval; a tie goes to time.
Governing(s) ==
  CASE ~HasMeter -> "time"
    [] ~HasTime -> "meter"
    [] Mutant = "tie_to_meter" -> IF MeterShare(s) >= TimeShare(s) THEN "meter" ELSE "time"
    [] Mutant = "raw_amounts" ->
         IF MeterShare(s) \div Interval > TimeShare(s) \div MInterval THEN "meter" ELSE "time"
    [] OTHER -> IF MeterShare(s) > TimeShare(s) THEN "meter" ELSE "time"

\* The rules' own view of the moment, kept apart from the engine's operators so a
\* mutant there cannot change it: paused (from the asset) wins over switched off.
AllPaused(s) == LiveAssets(s) # {} /\ \A a \in LiveAssets(s) : s.assets[a] = "paused"
Ctx(s) == IF AllPaused(s) THEN "paused" ELSE IF s.off THEN "off" ELSE "on"
Off(s) == Ctx(s) # "on"
\* PM rule 3: the trigger further through its interval governs, a tie goes to time.
RuleGov(s) ==
  IF ~HasMeter THEN "time" ELSE IF ~HasTime THEN "meter"
  ELSE IF MeterShare(s) > TimeShare(s) THEN "meter" ELSE "time"
TimeDue(s) == s.due # Null /\ s.day >= s.due
MeterDue(s) == s.mdue # Null /\ s.r >= s.mdue
\* The trigger that ended a cycle while off: the one due, or the governing one when both are.
RuleOffGov(s) ==
  IF TimeDue(s) /\ ~MeterDue(s) THEN "time"
  ELSE IF MeterDue(s) /\ ~TimeDue(s) THEN "meter" ELSE RuleGov(s)
\* PM rule 9: the last completion is more than one interval old.
RuleOverdue(s) ==
  \/ HasTime /\ s.lcd # Null /\ s.day - s.lcd > Interval
  \/ HasMeter /\ s.lcr # Null /\ s.r - s.lcr > MInterval

\* routeOutcomes: a route's checkpoints; a paused asset's is paused, even when the
\* PM is switched off (a998b95). `old_route_outcomes` is the code before it.
RouteOutcomes(s, o) ==
  IF kind # "route" THEN {}
  ELSE {[a |-> x,
         out |-> IF s.assets[x] = "paused" /\ (Mutant # "old_route_outcomes" \/ o # "switched_off")
                 THEN "paused" ELSE o]
          : x \in LiveAssets(s)}

\* record(): a PmCycleRecord, stamped with what the rules need to judge it.
\* rk is where it came from: "done" (complete), "skip", "due" (a due point passing
\* with no work order of its own), "cancel" (Hum cancelling as paused).
\* exAll: the rules leave the whole cycle out of compliance. gov is the engine's
\* governing trigger, rgov the rules'; s0 is the state the cycle ended in. With Edits, from
\* is the day the work order was made and decs what was decided at each stop (CompleteR).
Rec(s, c, due, mdue, o, rk, wo, exAll, gov, rgov) ==
  [c |-> c, due |-> due, mdue |-> mdue, out |-> o, rk |-> rk, wo |-> wo, ctx |-> Ctx(s),
   whileOpen |-> s.open.on, exAll |-> exAll, gov |-> gov, rgov |-> rgov,
   from |-> s.open.from, decs |-> <<>>,
   s0 |-> [day |-> s.day, r |-> s.r, due |-> s.due, mdue |-> s.mdue],
   pausedAt |-> {a \in LiveAssets(s) : s.assets[a] = "paused"},
   cps |-> RouteOutcomes(s, o)]

\* stepAhead: the next fixed step strictly ahead of now, from a due point.
StepAhead(d, int, now) ==
  IF d + int > now THEN d + int ELSE d + int * ((now - d) \div int + 1)

\* firstDue: one interval from the start, moved on by whole intervals until it is not
\* behind now; a due point equal to now stays (a998b95).
FirstDue(start, int, now) ==
  IF Mutant = "no_roll_forward" THEN start + int
  ELSE start + int * (Max(0, (now - start + int - 1) \div int - 1) + 1)

\* A step so far: the state, its records and effects, and the reading before the last advance.
Start(s) == [s |-> s, recs |-> <<>>, effs |-> <<>>, rb |-> s.r]
AddRec(R, r) == [R EXCEPT !.recs = Append(@, r)]
AddEff(R, e) == [R EXCEPT !.effs = Append(@, e)]

(* --- evaluate --- *)

\* createWorkOrder: a combined PM's catch-up grid is the time trigger's. The work order records
\* the days each side of its due date (`pm_tolerance_days`, PM rule 7).
CreateWO(R) ==
  LET s == R.s
      nxt == IF mode = "fixed" \/ Mutant = "floating_catch_up"
             THEN (IF HasTime THEN s.due + Interval ELSE s.mdue + MInterval) ELSE Null
      o == [on |-> TRUE, c |-> s.cycle, due |-> s.due, mdue |-> s.mdue, next |-> nxt,
            from |-> IF Edits THEN s.day ELSE Null, paused |-> FALSE,
            cps |-> IF kind = "route" THEN LiveAssets(s) ELSE {},
            win |-> PmTimeWindow]
  IN AddEff([R EXCEPT !.s.open = o],
            [type |-> "create", c |-> s.cycle, due |-> s.due, mdue |-> s.mdue, day |-> s.day,
             r |-> s.r, rb |-> R.rb, off |-> Off(s)])

\* Either lead point makes the work order (PM rule 4).
LeadCheck(R) ==
  LET s == R.s
      t == s.due # Null /\ s.day >= s.due - Lead
      m == s.mdue # Null /\ s.r >= s.mdue - MLead
  IN IF (IF Mutant = "wait_for_both" /\ Shape = "both" THEN t /\ m ELSE t \/ m)
     THEN CreateWO(R) ELSE R

\* Fixed catch-up (PM rule 5): each due point passed while the work order is open is
\* recorded once, as overdue, or as paused or switched off while so (PM rule 9).
RECURSIVE CatchUp(_, _)
CatchUp(R, n) ==
  LET s == R.s
      at == IF HasTime THEN s.day ELSE s.r
  IN
  IF n = 0 \/ at < s.open.next THEN R
  ELSE LET off == OffOutcome(s)
           c == IF Mutant = "catch_up_reuses_cycle" THEN s.cycle ELSE s.cycle + 1
           o == CASE Mutant = "paused_overdue" -> "overdue"
                  [] Mutant = "off_overdue" /\ off = "switched_off" -> "overdue"
                  [] off # "none" -> off
                  [] OTHER -> "overdue"
           g == IF HasTime THEN "time" ELSE "meter"
           r == Rec(s, c, IF HasTime THEN s.open.next ELSE Null,
                    IF HasTime THEN Null ELSE s.open.next, o, "due", FALSE, Off(s), g, g)
           s2 == [s EXCEPT !.cycle = c, !.missed = @ \/ off # "none",
                           !.open.next = @ + (IF HasTime THEN Interval ELSE MInterval)]
       IN CatchUp(AddRec([R EXCEPT !.s = s2], r), n - 1)

\* advanceAfterOff: the governing trigger moves on. The meter keeps its due reading when the
\* calendar ended the cycle; the calendar restarts when the meter did. Floating: a trigger
\* that moves is set on resume.
AdvanceAfterOff(s, gov) ==
  LET s1 == [s EXCEPT !.cycle = @ + 1] IN
  IF Mutant = "off_no_advance" THEN s1
  ELSE IF mode = "floating"
  THEN [s1 EXCEPT !.due = Null, !.mdue = IF gov = "meter" THEN Null ELSE @]
  ELSE IF gov = "meter"
  THEN [s1 EXCEPT !.mdue = @ + MInterval,
                  !.due = IF HasTime /\ Mutant # "off_keeps_time" THEN s.day + Interval ELSE @]
  ELSE [s1 EXCEPT !.due = @ + Interval,
                  !.mdue = IF Mutant = "off_moves_meter" /\ HasMeter THEN s.r + MInterval ELSE @]

\* A cycle that falls due while paused or switched off makes no work order.
RECURSIVE OffLoop(_, _)
OffLoop(R, n) ==
  LET s == R.s
      off == OffOutcome(s)
      gov == IF TimeDue(s) /\ ~MeterDue(s) THEN "time"
             ELSE IF MeterDue(s) /\ ~TimeDue(s) THEN "meter" ELSE Governing(s)
  IN IF n = 0 \/ ~(TimeDue(s) \/ MeterDue(s)) THEN R
     ELSE LET r == Rec(s, s.cycle, s.due, s.mdue, off, "due", FALSE, TRUE, gov, RuleOffGov(s))
          IN OffLoop(AddRec([R EXCEPT !.s = AdvanceAfterOff([s EXCEPT !.missed = TRUE], gov)], r),
                     n - 1)

\* evaluate(out, day): overdue and paused cycles, then the work order at its lead point.
Evaluate(R) ==
  LET s == R.s IN
  IF s.ended THEN R
  ELSE IF s.open.on
  THEN LET R2 == IF (mode # "fixed" /\ Mutant # "floating_catch_up") \/ s.open.next = Null
                    \/ Mutant = "no_catch_up"
                 THEN R ELSE CatchUp(R, Fuel)
       IN IF Mutant = "second_wo" THEN LeadCheck(R2) ELSE R2
  ELSE IF OffOutcome(s) # "none" /\ ~(Mutant = "off_makes_wo" /\ OffOutcome(s) = "switched_off")
  THEN OffLoop(R, Fuel)
  ELSE LeadCheck(R)

\* advanceTo(day, reading) on the PM's day: the last confirmed reading, which a void can lower.
AdvanceR(R, v) == Evaluate([R EXCEPT !.s.r = v, !.rb = R.s.r])

(* --- The events --- *)

Within(at, due, win) ==
  IF at < due - win THEN "early" ELSE IF at > due + win THEN "late" ELSE "on_time"

\* score: on time, early or late on the governing trigger's window (PM rule 7); the calendar's is
\* the one the work order recorded (`window_days` on the complete event).
Score(s, gov) ==
  LET g == IF Mutant = "score_on_calendar" /\ HasTime THEN "time" ELSE gov
  IN IF g = "time" THEN Within(s.day, s.due, s.open.win) ELSE Within(s.r, s.mdue, PmMeterWindow)
\* The rules' own score, on the windows PM rule 7 gives, kept apart from the engine's.
ScoreOn(s, gov) ==
  IF gov = "time" THEN Within(s.day, s.due, TimeWindow) ELSE Within(s.r, s.mdue, MeterWindow)

\* advanceAfterCompletion (PM rule 3, Never behind). `last` is the last confirmed reading, which
\* is past the completion's own when the work was finished offline and synced late: a due reading
\* it has passed is on record. complete_repeats_recorded counts from the completion's, as the
\* engine did before #1038.
AdvanceAfterCompletion(s, gov, last) ==
  LET s1 == [s EXCEPT !.cycle = @ + 1]
      one(d, int, now) == IF Mutant = "complete_one_step" THEN d + int ELSE StepAhead(d, int, now)
      td == s.day + Interval
      md == s.r + MInterval
  IN CASE mode = "floating" ->
            [s1 EXCEPT !.due = IF HasTime THEN td ELSE Null, !.mdue = IF HasMeter THEN md ELSE Null]
       [] mode = "fixed" /\ ~HasMeter -> [s1 EXCEPT !.due = one(s.due, Interval, s.day)]
       [] mode = "fixed" /\ ~HasTime ->
            [s1 EXCEPT !.mdue = one(s.mdue, MInterval, IF Mutant = "complete_repeats_recorded"
                                                       THEN s.r ELSE Max(s.r, last))]
       [] mode = "fixed" /\ Shape = "both" /\ gov = "time" ->
            [s1 EXCEPT !.due = one(s.due, Interval, s.day),
                       !.mdue = CASE Mutant = "other_trigger_keeps_due" -> @
                                  [] Mutant = "other_trigger_keeps_grid" ->
                                       StepAhead(@ - MInterval, MInterval, s.r)
                                  [] OTHER -> md]
       [] OTHER ->
            [s1 EXCEPT !.due = IF Mutant = "other_trigger_keeps_due" THEN @ ELSE td,
                       !.mdue = IF s.mdue + MInterval <= s.r /\ Mutant # "complete_one_step"
                                THEN md ELSE s.mdue + MInterval]

\* A stop is done on a day (one the phone's clock put before the work order was made, or after
\* the completion, too), or skipped with a reason: what routeDecisions hands the engine.
StopSkipped == -999
Decisions(s) ==
  IF ~Edits THEN {<<>>}
  ELSE [{a \in s.open.cps : s.assets[a] = "in_service"} ->
          {StopSkipped} \cup (s.open.from - 1)..(s.day + 1)]

\* complete's checkpoints: each stop done is scored on its own day, held between the day the
\* work order was made and the completion, on the cycle's window (PM rules 1, 7).
StopOutcomes(s, gov, decs) ==
  {[a |-> x,
    out |-> IF s.assets[x] = "paused" THEN "paused"
            ELSE IF decs[x] = StopSkipped THEN "skipped"
            ELSE IF Mutant = "checkpoint_scored_by_close" THEN Score(s, gov)
            ELSE Score([s EXCEPT !.day = IF Mutant = "checkpoint_day_unheld" THEN decs[x]
                                         ELSE Min(s.day, Max(s.open.from, decs[x])),
                                 !.open.win = IF Mutant = "checkpoint_share_window"
                                              THEN (Share * Interval) \div 100 ELSE @], gov)]
     : x \in {y \in s.open.cps : s.assets[y] # "retired"}}

\* complete, at the reading in force then
CompleteR(R0, c, decs) ==
  LET R == AdvanceR(R0, c)
      s == R.s
      gov == Governing(s)
      o == IF Mutant = "stop_skip_skips_cycle" /\ \E a \in DOMAIN decs : decs[a] = StopSkipped
           THEN "skipped" ELSE Score(s, gov)
      r0 == Rec(s, s.open.c, s.open.due, s.open.mdue, o, "done", TRUE, FALSE, gov, RuleGov(s))
      r == IF Edits THEN [r0 EXCEPT !.decs = decs, !.cps = StopOutcomes(s, gov, decs)] ELSE r0
      s1 == [s EXCEPT !.open = NoOpen, !.lcd = IF HasTime THEN s.day ELSE Null,
                      !.lcr = IF HasMeter THEN s.r ELSE Null,
                      !.done = IF HasMeter
                               THEN [to |-> s.cycle + 1, mdue |-> s.open.mdue, gov |-> gov,
                                     late |-> s.cycle > s.open.c]
                               ELSE NoDone]
      s3 == AdvanceAfterCompletion(s1, gov, R0.s.r)
      \* complete_leaves_due: a floating or combined PM keeps a due reading the completion reached.
      s2 == IF /\ Mutant = "complete_leaves_due" /\ HasMeter /\ (mode = "floating" \/ HasTime)
               /\ s.mdue <= s.r
            THEN [s3 EXCEPT !.mdue = s.mdue] ELSE s3
  IN Evaluate(AddEff(AddRec([R EXCEPT !.s = s2], r), [type |-> "moved", due |-> s2.due, mdue |-> s2.mdue]))

\* advanceAfterSkip (PM rule 8).
AdvanceAfterSkip(s, gov) ==
  LET d == IF s.due = Null THEN s.day ELSE s.due
      m == IF s.mdue = Null THEN s.r ELSE s.mdue
      td == CASE mode = "fixed" -> StepAhead(d, Interval, s.day)
              [] Mutant = "skip_floating_from_day" -> s.day + Interval
              [] OTHER -> Max(d, s.day) + Interval
      md == CASE mode = "floating" -> Max(m, s.r) + MInterval
              [] mode = "fixed" /\ ~HasTime -> StepAhead(m, MInterval, s.r)
              [] OTHER -> IF m + MInterval <= s.r THEN s.r + MInterval ELSE m + MInterval
      s1 == [s EXCEPT !.cycle = @ + 1]
  IN CASE ~HasMeter -> [s1 EXCEPT !.due = td]
       [] ~HasTime -> [s1 EXCEPT !.mdue = md]
       [] Shape = "both" /\ gov = "time" -> [s1 EXCEPT !.due = td, !.mdue = s.r + MInterval]
       [] OTHER -> [s1 EXCEPT !.mdue = md, !.due = s.day + Interval]

\* skip: a person skips the cycle or cancels its work order (WO rule 1); with
\* asset_not_in_service while the asset is paused, the cycle is paused (PM rule 9).
SkipR(R, because) ==
  LET s == R.s
      excused == because = "asset_not_in_service" /\ AssetsPaused(s)
      paused == excused /\ Mutant # "skip_not_in_service_counts"
      o == IF paused THEN "paused" ELSE "skipped"
      had == s.open.on
      gov == Governing(s)
      r == Rec(s, IF had THEN s.open.c ELSE s.cycle, IF had THEN s.open.due ELSE s.due,
               IF had THEN s.open.mdue ELSE s.mdue, o, "skip", had, excused, gov, RuleGov(s))
      R1 == IF had /\ Mutant # "skip_keeps_wo"
            THEN AddEff([R EXCEPT !.s.open = NoOpen], [type |-> "cancel", c |-> s.open.c])
            ELSE R
      s2 == AdvanceAfterSkip([R1.s EXCEPT !.missed = @ \/ paused], gov)
  IN Evaluate(AddEff(AddRec([R1 EXCEPT !.s = s2], r), [type |-> "moved", due |-> s2.due, mdue |-> s2.mdue]))

\* cancelAsPaused: Hum cancels the open work order and records its cycle as paused.
CancelAsPaused(R) ==
  LET s == R.s IN
  IF ~s.open.on THEN R
  ELSE AddRec(AddEff([R EXCEPT !.s.open = NoOpen], [type |-> "cancel", c |-> s.open.c]),
              Rec(s, s.open.c, s.open.due, s.open.mdue, "paused", "cancel", TRUE, TRUE,
                  Governing(s), RuleGov(s)))

\* cancelRouteAsPaused: every asset on the route is paused, or Retired with new stops waiting
\* (PM rule 1).
CancelRouteAsPaused(R) ==
  LET open == R.s.open
      R1 == CancelAsPaused(R)
  IN IF ~open.on THEN R1
     ELSE [R1 EXCEPT !.s.missed = TRUE, !.s.cycle = @ + 1,
                     !.s.due = IF mode = "fixed"
                               THEN (IF open.next # Null THEN open.next ELSE R1.s.due + Interval)
                               ELSE Null]

\* resume (PM rule 9 Resume), on return to In service or switching back on. The meter keeps the
\* due reading it had before the pause unless the meter has reached it.
Resume(R) ==
  LET s == R.s IN
  IF s.open.on
  THEN Evaluate([R EXCEPT !.s.open.paused = FALSE, !.s.missed = FALSE])
  ELSE Evaluate([R EXCEPT !.s.missed = FALSE,
                          !.s.due = CASE ~HasTime -> Null
                                      [] HasTime /\ mode = "fixed" ->
                                           StepAhead(s.due - Interval, Interval, s.day)
                                      [] OTHER ->
                                           IF \/ s.due = Null \/ s.due <= s.day
                                              \/ s.missed /\ (Mutant = "resume_undoes_skip"
                                                             \/ s.due < s.day + Interval)
                                           THEN s.day + Interval ELSE s.due,
                          !.s.mdue = CASE ~HasMeter -> Null
                                       [] HasMeter /\ s.mdue # Null /\ s.mdue > s.r
                                          /\ Mutant # "resume_restarts_meter" -> s.mdue
                                       [] HasMeter /\ mode = "fixed" /\ ~HasTime /\ s.mdue # Null ->
                                            StepAhead(s.mdue, MInterval, s.r)
                                       [] OTHER -> s.r + MInterval])

\* pausedChanged: what follows when the last asset in service is paused, or the first returns.
PausedChanged(R, wasPaused, wasOff) ==
  LET nowPaused == AssetsPaused(R.s) IN
  IF nowPaused /\ ~wasPaused
  THEN LET R2 == IF ~wasOff THEN [R EXCEPT !.s.missed = FALSE] ELSE R IN
       IF ~R2.s.open.on THEN R2
       ELSE IF kind = "route" THEN CancelRouteAsPaused(R2)
       ELSE [R2 EXCEPT !.s.open.paused = TRUE]
  ELSE IF ~nowPaused /\ wasPaused
  THEN IF R.s.off
       THEN (IF R.s.open.on THEN [R EXCEPT !.s.open.paused = FALSE] ELSE R)
       ELSE Resume(R)
  ELSE R

\* assetState. `waiting` is new_stops_waiting: the PM holds a stop that is not Retired.
AssetR(R, a, next, waiting) ==
  LET s == R.s
      wasPaused == AssetsPaused(s)
      s1 == [s EXCEPT !.assets[a] = next]
      R1 == [R EXCEPT !.s = s1]
  IN IF next = "retired"
     THEN IF LiveAssets(s1) = {}
          THEN IF s1.open.on /\ waiting /\ Mutant # "old_stops_end_route"
               \* The work order's last stop is Retired and the route has new ones: it goes on.
               THEN CancelRouteAsPaused(R1)
               \* PMs end when the asset, or every asset on the route, is Retired.
               ELSE LET R2 == [R1 EXCEPT !.s.ended = TRUE] IN
                    IF Mutant = "retire_keeps_wo" THEN R2 ELSE CancelAsPaused(R2)
          \* A Retired asset drops off the route.
          ELSE IF s1.open.on
               THEN LET R2 == [R1 EXCEPT !.s.open.cps = @ \ {a}] IN
                    IF AssetsPaused(R2.s) THEN CancelRouteAsPaused(R2) ELSE R2
               ELSE R1
     ELSE PausedChanged(R1, wasPaused, wasPaused \/ s.off)

\* routeAssets: the route takes the stops in `states`, each in the state it is in now.
RestopR(R, states) ==
  LET s == R.s
      wasPaused == AssetsPaused(s)
      R1 == [R EXCEPT !.s.assets = states]
      R2 == IF s.open.on /\ Mutant # "restop_keeps_checkpoints"
            THEN [R1 EXCEPT !.s.open.cps = LiveAssets(R1.s)] ELSE R1
      back == wasPaused /\ ~AssetsPaused(R1.s)
      away == ~wasPaused /\ AssetsPaused(R1.s)
  IN IF LiveAssets(R1.s) = {} THEN CancelAsPaused([R1 EXCEPT !.s.ended = TRUE])
     ELSE IF \/ back /\ Mutant = "restop_without_resume"
             \/ away /\ Mutant = "restop_keeps_paused_order"
     THEN R2 ELSE PausedChanged(R2, wasPaused, wasPaused \/ s.off)

\* restopped (apps/server/src/pms.ts): a route edited while its work order was open takes its
\* new stops once that order has ended.
Restop(R, states) ==
  IF R.s.ended \/ DOMAIN states = DOMAIN R.s.assets \/ Mutant = "restop_forgotten"
  THEN R ELSE RestopR(R, states)

\* switchOff: an open work order stays open; no new one is made while off.
SwitchOffR(R) ==
  [R EXCEPT !.s.off = TRUE, !.s.missed = IF AssetsPaused(R.s) THEN @ ELSE FALSE]

\* switchOn
SwitchOnR(R) ==
  LET R1 == [R EXCEPT !.s.off = FALSE] IN
  IF AssetsPaused(R1.s) THEN R1 ELSE Resume(R1)

\* raiseNow: a work order for a PM whose last completion is more than one interval old.
RaiseR(R) == CreateWO(R)

\* meterShift: a rollover or replacement moves every due point by the difference.
MeterShiftR(R, d) ==
  LET s == R.s
      sh(n) == IF n = Null THEN Null ELSE n + d
      s1 == [s EXCEPT !.r = sh(@), !.mdue = sh(@), !.lcr = sh(@), !.done.mdue = sh(@),
                      !.open.mdue = IF Mutant = "shift_skips_open" THEN @ ELSE sh(@),
                      !.open.next = IF HasTime THEN @ ELSE sh(@)]
  IN Evaluate([R EXCEPT !.s = s1, !.rb = s1.r])

\* completionReadingConfirmed (PM rule 10, Confirmed late): the reading c at the last completion,
\* and the last confirmed reading v. Only the first cycle after the completion is corrected.
\* completionStart
CompletionStart(s, c) ==
  LET due == s.done.mdue IN
  IF mode = "floating" \/ s.done.gov = "time" THEN c
  ELSE IF ~HasTime THEN StepAhead(due, MInterval, c) - MInterval
  ELSE IF due + MInterval <= c THEN c ELSE due
ConfirmR(R, c, v) ==
  LET s == [R.s EXCEPT !.r = v, !.lcr = c]
      cyc == IF s.open.on THEN s.open.c ELSE s.cycle
      current == \/ Mutant = "correct_after_skip"
                 \/ s.done # NoDone /\ cyc = s.done.to /\ ~(Mutant = "correct_by_cycle" /\ s.done.late)
      ahead == StepAhead(CompletionStart(s, c), MInterval, v)
      \* correct_repeats_completed: a correction that moves the due reading down counts from before
      \* the completed order's own due reading, and only past the completion's reading.
      due == IF Mutant = "correct_repeats_completed" /\ ahead < s.mdue
             THEN StepAhead(s.done.mdue - MInterval, MInterval, c) ELSE ahead
      moves == current /\ Mutant # "correct_ignored" /\ due # s.mdue
      s1 == IF ~moves THEN s
            ELSE IF ~s.open.on \/ Mutant = "correct_skips_open" THEN [s EXCEPT !.mdue = due]
            ELSE [s EXCEPT !.mdue = due, !.open.mdue = due,
                           !.open.next = IF HasTime \/ @ = Null THEN @ ELSE due + MInterval]
      R1 == [R EXCEPT !.s = s1, !.rb = R.s.r]
  IN IF Mutant = "correct_recreates" /\ moves /\ s.open.on
     THEN Evaluate(AddEff([R1 EXCEPT !.s.open = NoOpen], [type |-> "cancel", c |-> s.open.c]))
     ELSE Evaluate(R1)

(* --- Judging what one step gave out --- *)

\* pmCompliance's `due`: every score but paused and switched off.
DueOutcomes ==
  {"on_time", "early", "late", "overdue", "skipped"}
    \cup (IF Mutant = "compliance_counts_paused" THEN {"paused"} ELSE {})
Counted(r) ==
  IF r.cps = {} THEN (IF r.out \in DueOutcomes THEN 1 ELSE 0)
  ELSE Cardinality({cp \in r.cps : cp.out \in DueOutcomes})
\* What the rules score: a route per checkpoint (PM rule 1), each left out when the cycle
\* fell due paused or switched off, was cancelled as paused, was skipped because the
\* asset is not in service, or is a checkpoint on a paused asset.
Scores(r) ==
  IF r.cps = {} THEN {[a |-> "pm", out |-> r.out, ex |-> r.exAll]}
  ELSE {[a |-> cp.a, out |-> cp.out, ex |-> r.exAll \/ cp.a \in r.pausedAt] : cp \in r.cps}

\* pmOpenCycle, as compliance's cyclesOf counts it (#523): a work order still open once its window
\* has passed is one score, late, for its own cycle. One per score; open_late_per_due scores it
\* again at each later due point it stays open past.
OpenScores(s) ==
  IF ~s.open.on \/ s.ended \/ Score(s, Governing(s)) # "late" THEN <<>>
  ELSE [i \in 1..(IF Mutant = "open_late_per_due" THEN s.cycle - s.open.c + 1 ELSE 1) |->
          [c |-> s.open.c, out |-> "late"]]

\* PM rules 1 and 7, apart from the engine: a paused stop is left out, a skipped one is skipped,
\* and one done is early, on time or late by its own day, never before the work order was made or
\* after the cycle ended.
RuleStop(r, a) ==
  IF a \in r.pausedAt THEN "paused"
  ELSE IF a \notin DOMAIN r.decs THEN "undecided"
  ELSE IF r.decs[a] = StopSkipped THEN "skipped"
  ELSE LET at == CASE r.decs[a] < r.from -> r.from
                   [] r.decs[a] > r.s0.day -> r.s0.day
                   [] OTHER -> r.decs[a]
       IN CASE at < r.s0.due - TimeWindow -> "early"
            [] at > r.s0.due + TimeWindow -> "late"
            [] OTHER -> "on_time"

\* The rules one record breaks; `made0` holds the cycles with a work order so far.
Breaks(r, made0) ==
  (IF r.rk = "due" /\ r.ctx = "paused" /\ r.out = "overdue"
   THEN {"PausedWinsOverOverdue"} ELSE {})
  \cup (IF (r.rk = "due" /\ r.ctx = "paused" /\ r.out = "switched_off")
           \/ \E cp \in r.cps : cp.a \in r.pausedAt /\ cp.out = "switched_off"
        THEN {"PausedWinsOverSwitchedOff"} ELSE {})
  \cup (IF r.rk = "due" /\ r.ctx = "off" /\ r.out # "switched_off"
        THEN {"OffNeverOverdue"} ELSE {})
  \cup (IF r.rk = "due" /\ r.whileOpen /\ mode # "fixed"
        THEN {"FloatingQuietWhileOpen"} ELSE {})
  \cup (IF (\E x \in Scores(r) : x.ex /\ x.out \notin {"paused", "switched_off"})
           \/ Counted(r) # Cardinality({x \in Scores(r) : ~x.ex})
        THEN {"OffLeftOutOfCompliance"} ELSE {})
  \* A cycle its open work order had made late, then skipped because the asset is not in service,
  \* is paused, out of the number.
  \cup (IF r.rk = "skip" /\ r.wo /\ r.exAll /\ ScoreOn(r.s0, r.rgov) = "late" /\ r.out \in DueOutcomes
        THEN {"OpenLateScoredOnce"} ELSE {})
  \cup (IF r.wo # (r.c \in made0) THEN {"WorkOrderCycleScoredWithIt"} ELSE {})
  \cup (IF r.gov # r.rgov THEN {"GoverningTriggerMovesOn"} ELSE {})
  \cup (IF r.rk = "done" /\ r.out # ScoreOn(r.s0, r.rgov) THEN {"ScoredOnGoverningTrigger"} ELSE {})
  \cup (IF r.rk = "done" /\ r.out = "skipped" THEN {"StopSkipIsNotCycleSkip"} ELSE {})
  \cup (IF Edits /\ r.rk = "done" /\ \E cp \in r.cps : cp.out # RuleStop(r, cp.a)
        THEN {"CheckpointScoredOnItsDay"} ELSE {})
  \* PM rule 7 in the ticket's words (#1042), not through TimeWindow: a completion the calendar
  \* governed, every 7 days or longer at a share above 0%, from the day before to the day after
  \* its due day is on time.
  \cup (IF /\ r.rk = "done" /\ r.rgov = "time" /\ Interval >= 7 /\ Share > 0
           /\ r.s0.day >= r.s0.due - 1 /\ r.s0.day <= r.s0.due + 1 /\ r.out # "on_time"
        THEN {"WeeklyWindowAtLeastADay"} ELSE {})

Ix(seq) == 1..Len(seq)
Upto(D, d) == {x \in D : x < d}

\* DueEndsOneCycle, one record at a time. T and M hold the due days and due readings that ended
\* a cycle. A paused or switched-off cycle the calendar ended leaves the meter's due reading
\* alone (PM rule 9). A trigger that restarts from the day or reading a cycle ended at (the one
\* that did not govern, or both on a floating completion; PM rules 3, 8) may reach the points at
\* or past its new due point again.
RECURSIVE DueFold(_, _, _, _, _)
DueFold(recs, i, T, M, bad) ==
  IF i > Len(recs) THEN [T |-> T, M |-> M, bad |-> bad]
  ELSE LET r == recs[i]
           endsM == r.mdue # Null /\ ~(r.rk = "due" /\ r.rgov = "time")
           T1 == IF r.due = Null THEN T ELSE T \cup {r.due}
           M1 == IF endsM THEN M \cup {r.mdue} ELSE M
           floats == mode = "floating" /\ r.rk = "done"
           backT == HasTime /\ (floats \/ r.rgov = "meter")
           backM == HasMeter /\ (floats \/ (r.rgov = "time" /\ r.rk \in {"done", "skip"}))
       IN DueFold(recs, i + 1,
                  IF backT THEN Upto(T1, r.s0.day + Interval) ELSE T1,
                  IF backM THEN Upto(M1, r.s0.r + MInterval) ELSE M1,
                  bad \/ r.due \in T \/ (endsM /\ r.mdue \in M))

\* PM rule 3 and 8: the trigger that governed moves past its due point and past now; the other
\* starts one whole interval from the day or reading the cycle ended at. A floating completion
\* starts both there.
MovesOn(r, e) ==
  LET governed(now, due, next) == next > now /\ (due # Null => next > due)
      tFull == e.due = r.s0.day + Interval
      mFull == e.mdue = r.s0.r + MInterval
  IN IF mode = "floating" /\ r.rk = "done"
     THEN (HasTime => tFull) /\ (HasMeter => mFull)
     ELSE IF r.rgov = "time"
     THEN governed(r.s0.day, r.s0.due, e.due) /\ (HasMeter => mFull)
     ELSE governed(r.s0.r, r.s0.mdue, e.mdue) /\ (HasTime => tFull)

\* A due reading a completion may leave at or behind `last`, the last confirmed reading (PM rule 3; ruled
\* on #516): a floating or combined PM's, when the work was finished at a lower reading, still
\* ahead of that reading, and exactly the one rule 3 gives. A fixed meter-only PM has none.
LateSyncDue(r, mdue, last) ==
  LET c == r.s0.r
      step == r.s0.mdue + MInterval
  IN /\ mode = "floating" \/ Shape = "both"
     /\ c < last
     /\ mdue > c
     /\ mdue = IF mode = "fixed" /\ r.rgov = "meter" /\ step > c THEN step ELSE c + MInterval

\* What a late confirmation must give (PM rule 10): the next due reading as the completion would
\* have set it at the corrected reading c, moved on until it is ahead of the last reading.
CorrectedDue(done, c, r) ==
  LET first == IF mode = "floating" \/ done.gov = "time" THEN c + MInterval
               ELSE IF HasTime THEN Max(done.mdue, IF done.mdue + MInterval <= c THEN c ELSE done.mdue) + MInterval
               ELSE CHOOSE x \in (done.mdue + 1)..(Max(done.mdue, c) + MInterval) :
                      /\ (x - done.mdue) % MInterval = 0 /\ x > c
                      /\ \A y \in (done.mdue + 1)..(x - 1) : (y - done.mdue) % MInterval = 0 => y <= c
  IN CHOOSE x \in first..(Max(first, r) + MInterval) :
       /\ (x - first) % MInterval = 0 /\ x > r
       /\ \A y \in first..(x - 1) : (y - first) % MInterval = 0 => y <= r

\* The caller stores what one step gives back; h0 is what the rules kept so far, s0 the PM
\* before the step, and act what happened: "shift", "correct", "raise", "complete", one of the
\* stop edits (see EditStops, ApplyStops, SetAsset), "start" (StartImport) or "other". `w` holds
\* the stops the PM holds after the step, each in the state it is in.
Hist(R, h0, s0, act, w) ==
  LET s1 == R.s
      \* Complete or Skip can make the next cycle's order and the new stops, all paused, cancel it
      \* in the same step. Nothing is stored between, so that cycle never had an order: `persist`
      \* (apps/server/src/pms.ts) makes one only for the state the step ends in.
      cancelled(j) == \E k \in (j + 1)..Len(R.effs) :
                        R.effs[k].type = "cancel" /\ R.effs[k].c = R.effs[j].c
      undone == IF ~Edits THEN {}
                ELSE {R.effs[i].c : i \in {j \in Ix(R.effs) : R.effs[j].type = "create" /\ cancelled(j)}}
      recs == [i \in Ix(R.recs) |-> IF R.recs[i].c \in undone
                                    THEN [R.recs[i] EXCEPT !.wo = FALSE] ELSE R.recs[i]]
      effs(ty) == {R.effs[i] : i \in {j \in Ix(R.effs) :
                     R.effs[j].type = ty /\ (ty = "moved" \/ R.effs[j].c \notin undone)}}
      count(ty) == Cardinality({j \in Ix(R.effs) : R.effs[j].type = ty})
      creates == effs("create")
      nDone == Cardinality({j \in Ix(recs) : recs[j].rk = "done"})
      made1 == h0.made \cup {e.c : e \in creates}
      cs == {recs[i].c : i \in Ix(recs)}
      ended == {i \in Ix(recs) : recs[i].rk \in {"done", "skip"}}
      shift == IF act = "shift" THEN Roll ELSE 0
      corrects == act = "correct" /\ ~h0.since
      \* What the PM had still to record before a rollover: points its last reading jumped past.
      E == Evaluate(Start(s0))
      e0 == E.s
      \* After a void, due readings above the reading now are worked out again (PM rule 10).
      m0 == IF act = "shift" THEN {d + Roll : d \in h0.mdues}
            ELSE IF s1.r < s0.r THEN {d \in h0.mdues : d <= s1.r} ELSE h0.mdues
      fold == DueFold(recs, 1, h0.dues, m0, FALSE)
      \* A floating PM's calendar, stopped when its cycle ended away, starts again on resume, one
      \* whole interval from the return (PM rule 9). New stops can cancel the order and bring the
      \* route back in one step.
      away == s0.due = Null \/ (Edits /\ mode = "floating" /\ \E i \in Ix(recs) : recs[i].rk = "cancel")
      dues1 == IF away /\ s1.due = s1.day + Interval
               THEN Upto(fold.T, s1.due) ELSE fold.T
      mdues1 == IF corrects /\ s1.mdue # Null THEN Upto(fold.M, s1.mdue) ELSE fold.M
      clock(r) == IF HasTime THEN r.due ELSE r.mdue
      moved == corrects /\ CorrectedDue(s0.done, s1.lcr, s1.r) # s0.mdue
      ever0 == LET kept == {d + shift : d \in h0.ever} IN
               \* Ending a cycle, or correcting its reading, works out the due points again. One above
               \* a lower reading confirmed since can come due again; one the meter has reached cannot.
               IF HasMeter /\ (moved \/ ended # {}) /\ s1.mdue # Null
               THEN {d \in kept : d < s1.mdue \/ d <= s1.r} ELSE kept
      \* Where the count of grid points starts: at the corrected due reading after a correction.
      from1 == LET f == IF h0.from = Null THEN Null ELSE h0.from + shift IN
               IF Shape # "meter" \/ mode # "fixed" THEN Null
               ELSE IF moved THEN s1.mdue
               ELSE IF f # Null /\ s1.mdue # Null /\ s1.mdue < f THEN s1.mdue ELSE f
      ever1 == IF Shape = "both" THEN {}
               ELSE ever0 \cup {clock(recs[i]) : i \in {j \in Ix(recs) : clock(recs[j]) # Null}}
      meterMoved == \/ corrects \/ act = "shift" \/ s0.mdue = Null \/ s0.mdue <= s1.r \/ ended # {}
                    \/ \E i \in Ix(recs) : recs[i].rk = "due" /\ recs[i].rgov = "meter" /\ ~recs[i].whileOpen
      stepBreaks ==
        (IF \/ \E i \in Ix(recs) : recs[i].c \in h0.scored
            \/ \E i, j \in Ix(recs) : i # j /\ recs[i].c = recs[j].c
         THEN {"OneOutcomePerCycle"} ELSE {})
        \cup (IF fold.bad THEN {"DueEndsOneCycle"} ELSE {})
        \cup (IF \E e \in creates : e.c \in h0.made \/ e.c \in h0.scored \/ e.c \in cs
              THEN {"OneOpenWorkOrder"} ELSE {})
        \cup (IF \E e \in creates : e.off THEN {"OffMakesNoWorkOrder"} ELSE {})
        \* A new reading can jump past a due point that was still ahead. A completion brings no new
        \* reading, so the next due reading is ahead of the last confirmed one, or is LateSyncDue.
        \cup (IF \E e \in creates :
                   \/ HasTime /\ e.due < e.day
                   \/ /\ HasMeter
                      /\ IF act = "complete"
                         THEN \E i \in ended : e.mdue <= s0.r /\ ~LateSyncDue(recs[i], e.mdue, s0.r)
                         ELSE e.mdue < e.r /\ e.mdue <= e.rb
              THEN {"NeverBehind"} ELSE {})
        \* A cycle the meter ended while paused or switched off restarts a fixed PM's calendar.
        \cup (IF \/ \E i \in ended, e \in effs("moved") : ~MovesOn(recs[i], e)
                 \/ /\ Shape = "both" /\ mode = "fixed"
                    /\ \E i \in Ix(recs) : /\ recs[i].rk = "due" /\ ~recs[i].whileOpen
                                          /\ recs[i].rgov = "meter" /\ s1.due # s1.day + Interval
              THEN {"GoverningTriggerMovesOn"} ELSE {})
        \cup (IF HasMeter /\ ~meterMoved /\ s1.mdue # s0.mdue THEN {"MeterDueKept"} ELSE {})
        \cup (IF act = "shift" /\ ~(/\ Len(recs) = Len(E.recs) /\ Len(R.effs) = Len(E.effs)
                                    /\ s1 = [e0 EXCEPT !.r = s1.r, !.mdue = s1.mdue, !.lcr = s1.lcr,
                                                       !.done = s1.done, !.open = s1.open]
                                    /\ s1.r = e0.r + Roll
                                    /\ s1.mdue = (IF e0.mdue = Null THEN Null ELSE e0.mdue + Roll)
                                    /\ s1.open.on = e0.open.on
                                    /\ e0.open.on => /\ s1.open.mdue - s1.r = e0.open.mdue - e0.r
                                                     /\ (~HasTime /\ e0.open.next # Null) =>
                                                           s1.open.next - s1.r = e0.open.next - e0.r)
              THEN {"ShiftKeepsUseLeft"} ELSE {})
        \cup (IF act = "correct" /\ ~(/\ count("cancel") = 0 /\ \A i \in Ix(recs) : recs[i].rk = "due"
                                      /\ s0.open.on => s1.open.on /\ s1.open.c = s0.open.c
                                      /\ corrects => /\ s1.mdue = CorrectedDue(s0.done, s1.lcr, s1.r)
                                                     /\ s1.open.on => s1.open.mdue = s1.mdue)
              THEN {"LateReadingCorrectsNextDue"} ELSE {})
        \cup (IF act = "raise" /\ ~RuleOverdue(s0) THEN {"RaisedOnlyWhenOverdue"} ELSE {})
        \cup (IF act = "lose" /\ (\/ s1 # [s0 EXCEPT !.off = TRUE, !.missed = s1.missed]
                                  \/ R.recs # <<>> \/ R.effs # <<>>)
              THEN {"LossOnlySwitchesOff"} ELSE {})
        \* A route edit leaves an open work order alone until a person applies it or the order ends.
        \cup (IF act = "edit_waits" /\ (s1 # s0 \/ R.recs # <<>> \/ R.effs # <<>>)
              THEN {"OpenOrderKeepsItsStops"} ELSE {})
        \cup (IF creates # {} /\ DOMAIN s1.assets # DOMAIN w THEN {"NewStopsTakenAtEnd"} ELSE {})
        \cup (IF s1.ended /\ ~s0.ended /\ \E a \in DOMAIN w : w[a] # "retired"
              THEN {"EndsOnlyWhenAllRetired"} ELSE {})
      pausedNow == \E i \in Ix(recs) : recs[i].out = "paused"
      overdue1 == h0.overdues + Cardinality({j \in Ix(recs) : recs[j].out = "overdue"})
      restart == mode = "floating" /\ Off(s0) /\ ~Off(s1)
  IN [woCount |-> h0.woCount + count("create") - count("cancel") - nDone,
      made |-> made1,
      scored |-> h0.scored \cup cs,
      dues |-> dues1,
      mdues |-> mdues1,
      ever |-> ever1,
      from |-> from1,
      \* Whether a cycle ended since the last completion; one recorded while an order is open has not.
      since |-> IF nDone > 0 THEN recs[Len(recs)].rk # "done"
                ELSE h0.since \/ \E i \in Ix(recs) : ~(recs[i].rk = "due" /\ recs[i].whileOpen),
      shift |-> h0.shift + shift,
      skipBack |-> h0.skipBack \/ (restart /\ h0.skipPaused),
      skipPaused |-> (h0.skipPaused \/ \E i \in Ix(recs) : recs[i].rk = "skip" /\ recs[i].out = "paused")
                     /\ ~restart,
      broken |-> h0.broken \cup stepBreaks
                 \cup UNION {Breaks(recs[i], made1) : i \in Ix(recs)},
      last |-> {[out |-> recs[i].out, rk |-> recs[i].rk, gov |-> recs[i].gov,
                 cps |-> IF Edits /\ recs[i].rk = "done" THEN {cp.out : cp \in recs[i].cps} ELSE {}]
                : i \in Ix(recs)},
      act |-> IF act = "complete" \/ (act = "correct" /\ ~corrects)
                 \/ (act = "lose" /\ ~h0.fresh) THEN "other" ELSE act,
      \* A lost procedure leaves the due points a reading jumped past for the step after it.
      fresh |-> Shape = "meter" /\ (creates # {} \/ (act = "lose" /\ h0.fresh)),
      overdues |-> IF overdue1 >= 2 THEN 2 ELSE overdue1,
      pause |-> CASE h0.pause = 0 /\ pausedNow -> 1
                  [] h0.pause = 1 /\ creates # {} -> 2
                  [] OTHER -> h0.pause]

\* Only whether the last completion is more than Interval days old matters, so older days collapse.
Kept(s) == IF s.lcd = Null THEN s ELSE [s EXCEPT !.lcd = Max(@, s.day - Interval - 1)]

\* `w` is the stops the PM holds after the step, each in the state it is in.
ApplyOn(R, act, w) ==
  /\ ~early.on
  /\ pm' = Kept(R.s) /\ want' = DOMAIN w /\ h' = Hist(R, h, pm, act, w)
  /\ UNCHANGED <<kind, mode, anchor, early>>
\* A step that ends no work order and changes no stop.
Held(s) == [a \in want |-> IF a \in DOMAIN s.assets THEN s.assets[a] ELSE "in_service"]
Apply(R, act) == ApplyOn(R, act, Held(R.s))

\* assetsNow: the states stops x are in. The engine's own are known; the state of one the route
\* does not have yet is any in `new`, and is read when the route takes it.
StatesOf(x, assets, new) ==
  {f \in [x -> {"in_service", "paused", "retired"}] :
     \A a \in x : IF a \in DOMAIN assets THEN f[a] = assets[a] ELSE f[a] \in new}
AnyState == {"in_service", "paused", "retired"}

(* --- The spec --- *)

NoHistory == [woCount |-> 0, made |-> {}, scored |-> {}, dues |-> {}, mdues |-> {}, broken |-> {},
              last |-> {}, overdues |-> 0, ever |-> {}, from |-> Null, fresh |-> FALSE, since |-> TRUE, shift |-> 0, act |-> "other",
              skipBack |-> FALSE, skipPaused |-> FALSE, pause |-> 0]

\* `now` is the state each stop is in, and `gone` the stops Retired since the import: a restore
\* changes `now` and never `gone`. Until the schedule starts, `pm` only holds the plan it starts from.
Early(now, gone) == [on |-> TRUE, now |-> now, gone |-> gone]
NotEarly == [on |-> FALSE, now |-> <<>>, gone |-> {}]

\* startPmSchedule on day 0: startPm, then evaluate. A default PM copied to a new asset has no
\* schedule until it is first switched on, so it starts on. An imported PM waits (StartImport).
Init ==
  /\ kind \in (IF HasMeter THEN {"asset"} ELSE IF Edits THEN {"route"} ELSE {"asset", "route"})
  /\ mode \in {"fixed", "floating"}
  /\ anchor \in {-b : b \in (IF HasTime THEN Back ELSE {0})}
  /\ \E r0 \in (IF HasMeter THEN MBack ELSE {0}), import \in BOOLEAN :
       LET s == [day |-> 0, r |-> r0, cycle |-> 1,
                 due |-> IF HasTime THEN FirstDue(anchor, Interval, 0) ELSE Null,
                 mdue |-> IF HasMeter THEN FirstDue(0, MInterval, r0) ELSE Null,
                 open |-> NoOpen, off |-> FALSE, missed |-> FALSE, ended |-> FALSE,
                 lcd |-> Null, lcr |-> Null, done |-> NoDone,
                 assets |-> [a \in AssetsOf |-> "in_service"]]
           R0 == Evaluate(Start(s))
       IN /\ want = AssetsOf
          /\ IF import
             THEN pm = [s EXCEPT !.off = TRUE] /\ early = Early(s.assets, {}) /\ h = NoHistory
             ELSE pm = R0.s /\ early = NotEarly /\ h = Hist(R0, NoHistory, s, "other", R0.s.assets)

\* startAt for an imported PM: startPm on its assets as they are, already ended with every one
\* Retired, then switched off. The work order startPm made is dropped; a cycle that fell due
\* while paused is kept.
StartOffR(assets) ==
  LET R == Evaluate(Start([pm EXCEPT !.assets = assets, !.off = FALSE,
                                     !.ended = \A a \in DOMAIN assets : assets[a] = "retired"]))
      R1 == IF Mutant = "early_start_keeps_order" THEN R
            ELSE [R EXCEPT !.s.open = NoOpen, !.effs = <<>>]
  IN IF Mutant = "early_start_ends_on" /\ R1.s.ended THEN R1 ELSE SwitchOffR(R1)

\* Hum starts an imported PM's schedule. This is where a stop Retired before it could be lost.
StartImport(assets, gone) ==
  LET R == StartOffR(assets)
      h1 == Hist(R, h, pm, "start", R.s.assets)
      broken == (IF \/ \E a \in gone : R.s.assets[a] # "retired"
                    \/ R.s.ended # (gone = want)
                 THEN {"RetiredStopStaysOff"} ELSE {})
                \cup (IF \/ ~R.s.off \/ R.s.open.on \/ R.effs # <<>>
                         \/ \E i \in Ix(R.recs) : R.recs[i].out # "paused"
                      THEN {"ImportStartsSwitchedOff"} ELSE {})
  IN /\ pm' = Kept(R.s) /\ early' = NotEarly /\ h' = [h1 EXCEPT !.broken = @ \cup broken]
     /\ UNCHANGED <<kind, mode, anchor, want>>

\* applyAssetStateToPms on a PM with no schedule: any stop Retired starts it at once, so the
\* engine holds that stop Retired whatever happens to the asset later. An asset Retired with its
\* parent changes in the same transaction; one restored goes to In storage first.
EarlyAsset ==
  /\ early.on
  /\ \E x \in SUBSET DOMAIN early.now \ {{}}, st \in {"in_service", "paused", "retired"} :
       /\ Cardinality(x) = 1 \/ st = "retired"
       /\ \A a \in x : early.now[a] # st /\ (early.now[a] = "retired" => st = "paused")
       /\ LET now == [a \in DOMAIN early.now |-> IF a \in x THEN st ELSE early.now[a]]
              gone == early.gone \cup (IF st = "retired" THEN x ELSE {})
              starts == CASE Mutant = "early_retire_forgotten" -> FALSE
                          [] Mutant = "early_retire_waits_for_all" -> \A a \in DOMAIN now : now[a] = "retired"
                          [] OTHER -> \E a \in DOMAIN now : now[a] = "retired"
          IN IF starts THEN StartImport(now, gone)
             ELSE early' = Early(now, gone) /\ UNCHANGED <<kind, mode, anchor, pm, want, h>>

\* runPmSweep starts an imported PM, unless every asset is Retired.
FirstSweep ==
  /\ early.on /\ \E a \in DOMAIN early.now : early.now[a] # "retired"
  /\ StartImport(early.now, early.gone)

\* settleWith: the server settles a meter PM to its last confirmed reading before any other step.
Settled == IF HasMeter THEN AdvanceR(Start(pm), pm.r) ELSE Start(pm)

\* advance: one more day at the site.
Tick == HasTime /\ pm.day < MaxDay /\ Apply(Evaluate(Start([pm EXCEPT !.day = @ + 1])), "other")

\* complete (an ended PM throws pm_ended; a PM with no open work order throws). Work finished
\* offline completes at the reading in force then, and the PM settles to today's (endPmWorkOrder).
\* A route edited while the order was open takes its new stops then (endCycle, restopped).
Complete ==
  /\ ~pm.ended /\ pm.open.on
  /\ \E c \in (IF HasMeter THEN h.shift..pm.r ELSE {pm.r}), decs \in Decisions(pm),
        w \in StatesOf(want, pm.assets, AnyState) :
       LET R == CompleteR(Settled, c, decs)
       IN ApplyOn(Restop(IF HasMeter THEN AdvanceR(R, pm.r) ELSE R, w), "complete", w)

\* skip. On a PM switched off, applyPmSkip refuses every skip (pm_cycle_changed); only cancelling
\* its open work order still ends the cycle (endPmWorkOrder), and a cancel is always a person's.
Skip ==
  /\ ~pm.ended
  /\ \E b \in {"person", "asset_not_in_service"}, w \in StatesOf(want, pm.assets, AnyState) :
       /\ ~pm.off \/ (pm.open.on /\ b = "person")
       /\ ApplyOn(Restop(SkipR(Settled, b), w), "other", w)

\* applyAssetStateToPms: when the change cancels the open order, the route takes its new stops.
SetAsset == ~pm.ended /\ \E a \in DOMAIN pm.assets, st \in {"in_service", "paused", "retired"} :
  /\ pm.assets[a] # "retired" /\ st # pm.assets[a]
  /\ \E w \in StatesOf(want, [pm.assets EXCEPT ![a] = st], AnyState) :
       LET R == AssetR(Settled, a, st, \E x \in want : w[x] # "retired")
           goesOn == pm.open.on /\ LiveAssets(R.s) = {} /\ ~R.s.ended
       IN ApplyOn(IF R.s.open.on THEN R ELSE Restop(R, w), IF goesOn THEN "goes_on" ELSE "other", w)

\* A person edits the route's stops (save in apps/server/src/pm-routes.ts). A Retired asset may
\* stay on it but not join it. With no work order open the route takes them at once; an open one
\* keeps its own.
EditStops ==
  /\ Edits /\ ~pm.ended
  /\ \E x \in Routes \ {want} :
       \E w \in StatesOf(x, pm.assets, IF x \subseteq want THEN AnyState ELSE {"in_service", "paused"}) :
         /\ \A a \in x \ want : w[a] # "retired"
         /\ IF pm.open.on
            THEN ApplyOn(IF Mutant = "edit_moves_open_order" THEN RestopR(Settled, w) ELSE Settled,
                         "edit_waits", w)
            ELSE LET R == Restop(Settled, w)
                 IN ApplyOn(R, IF AssetsPaused(pm) /\ ~AssetsPaused(R.s) THEN "edit_resumes" ELSE "edit", w)

\* A person applies the PM's version to its open work order (restopOpenOrder in pms.ts).
ApplyStops ==
  /\ Edits /\ ~pm.ended /\ pm.open.on /\ want # DOMAIN pm.assets
  /\ \E w \in StatesOf(want, pm.assets, AnyState) : ApplyOn(RestopR(Settled, w), "apply", w)

\* lockPm in pms.ts: an imported PM that lost a safety procedure is switched off on the schedule
\* as stored, before Hum settles its meter (#1484). The step it was locked for comes next and
\* settles first, in the same transaction, so due points the last reading jumped past are
\* recorded as switched off, where a person's switch-off records them as overdue. Which PMs were imported
\* and what they lost is not modelled: any PM that is on may lose one, at any time.
LoseProcedure ==
  Apply(SwitchOffR(IF Mutant = "loss_settles_first" THEN Settled ELSE Start(pm)), "lose")
\* A person switches the PM off, or Hum does because a procedure is lost.
SwitchOff == ~pm.ended /\ ~pm.off /\ (Apply(SwitchOffR(Settled), "other") \/ LoseProcedure)
SwitchOn == ~pm.ended /\ pm.off /\ Apply(SwitchOnR(Settled), "other")

\* raiseNow throws while a work order is open, while paused or switched off, and unless overdue.
RaiseNow ==
  /\ ~pm.ended /\ ~pm.open.on
  /\ OffOutcome(pm) = "none" \/ (Mutant = "raise_while_off" /\ OffOutcome(pm) = "switched_off")
  /\ RuleOverdue(pm) \/ Mutant = "raise_any"
  /\ Apply(RaiseR(Settled), "raise")

Readings == h.shift..(h.shift + MaxReading)

\* settlePmMeter after a reading is confirmed (any use since, even past several due points) or
\* voided (the last confirmed reading drops back).
Reading == HasMeter /\ ~pm.ended /\ \E v \in Readings \ {pm.r} : Apply(AdvanceR(Start(pm), v), "other")

\* settlePmMeter when the reading at the last completion changed: confirmed late or voided.
Correct ==
  /\ HasMeter /\ ~pm.ended /\ pm.lcr # Null
  /\ \E c \in Readings \ {pm.lcr}, v \in Readings :
       Apply(AdvanceR(ConfirmR(Start(pm), c, v), v), "correct")

\* settlePmMeter after a rollover or replacement.
Rollover ==
  /\ HasMeter /\ ~pm.ended /\ h.shift = 0
  /\ LET R == MeterShiftR(Start(pm), Roll) IN Apply(AdvanceR(R, R.s.r), "shift")

Next == Tick \/ Complete \/ Skip \/ SetAsset \/ SwitchOff \/ SwitchOn
          \/ RaiseNow \/ Reading \/ Correct \/ Rollover \/ EditStops \/ ApplyStops
          \/ EarlyAsset \/ FirstSweep

Spec == Init /\ [][Next]_vars

\* The bounds: days and cycles.
Bounds == pm.day <= MaxDay /\ pm.cycle <= MaxCycle

(* --- The rules --- *)

\* One open work order per PM, never a duplicate (PM rule 5).
OneOpenWorkOrder ==
  /\ h.woCount <= 1
  /\ (h.woCount = 1) = pm.open.on
  /\ "OneOpenWorkOrder" \notin h.broken

\* A paused or switched-off PM makes no work order (PM rule 9; GLOSSARY "Switched off").
OffMakesNoWorkOrder == "OffMakesNoWorkOrder" \notin h.broken

\* Every cycle ends in exactly one outcome: none scored twice, none lost, and the open
\* work order's cycle not yet scored.
OneOutcomePerCycle ==
  /\ "OneOutcomePerCycle" \notin h.broken
  /\ \A c \in 1..(pm.cycle - 1) : c \in h.scored \/ (pm.open.on /\ c = pm.open.c)
  /\ pm.open.on => pm.open.c \notin h.scored

\* A cycle with a work order is scored with it, never as one without.
WorkOrderCycleScoredWithIt == "WorkOrderCycleScoredWithIt" \notin h.broken

\* Never behind (PM rule 3): no work order is made for a due point already passed, unless a new
\* reading jumped past it or a late sync left it there (LateSyncDue), and with none open each
\* trigger's due point is still ahead of its lead point (either one makes the order, PM rule 4),
\* or ahead of now while paused or switched off; only a floating PM paused or switched off waits
\* for a due point to be set on resume. A PM set up switched off right at a due point keeps it:
\* startAt drops the order startPm made and records nothing; the next day, or the next settle on
\* a meter, records the cycle as switched off.
SetUpOffWhenDue ==
  /\ Off(pm) /\ pm.cycle = 1 /\ h.made = {} /\ h.last = {}
  /\ (HasTime /\ pm.day = 0 /\ pm.due = 0) \/ (HasMeter /\ pm.mdue = pm.r)
Ahead(due, lead, now) ==
  IF due = Null THEN Off(pm) /\ mode = "floating" ELSE due - (IF Off(pm) THEN 0 ELSE lead) > now
NeverBehind ==
  /\ "NeverBehind" \notin h.broken
  /\ ~pm.ended /\ ~pm.open.on =>
       \/ SetUpOffWhenDue
       \/ (HasTime => Ahead(pm.due, Lead, pm.day)) /\ (HasMeter => Ahead(pm.mdue, MLead, pm.r))

\* No due point ends two cycles (a998b95), but for a trigger that restarts from the day or the
\* reading the last cycle ended at, and a meter due reading a void or a correction works out
\* again; DueFold and Hist name each case.
DueEndsOneCycle == "DueEndsOneCycle" \notin h.broken

\* Fixed catch-up (PM rules 3, 5) on one trigger: every grid point from the first scored one up to
\* the next due point (or the open work order's next grid point) is recorded once, or is the
\* open work order's own; no gaps, no doubles, nothing off the grid. On a meter the grid shifts
\* with a rollover, and the count of gaps starts again when a corrected completion moves the due
\* reading. A point above a lower reading confirmed since, by a void or not, may be recorded again
\* once a cycle ends or its reading is corrected; one at or below the last reading may not (PM
\* rule 10, #516).
OnGrid(d) == IF HasTime THEN (d - anchor) % Interval = 0 ELSE (d - h.shift) % MInterval = 0
FixedGridOnce ==
  Shape # "both" /\ mode = "fixed" /\ ~pm.ended /\ (h.ever # {} \/ pm.open.on) =>
    LET own == IF HasTime THEN pm.open.due ELSE pm.open.mdue
        D == h.ever \cup (IF pm.open.on THEN {own} ELSE {})
        until == IF pm.open.on THEN pm.open.next ELSE IF HasTime THEN pm.due ELSE pm.mdue
        from == IF h.from # Null THEN h.from ELSE CHOOSE m \in D : \A d \in D : m <= d
    IN /\ pm.open.on => own \notin h.ever
       /\ \A d \in D : OnGrid(d) /\ d < until
       /\ \A g \in from..(until - 1) : OnGrid(g) => g \in D

\* While a fixed PM's work order is open, its next catch-up point is ahead: each one passed was
\* recorded (PM rule 5). A combined PM counts them on its calendar, from the order's due day.
\* When one reading jumps past several due points, its step makes the work order for the first
\* and the next step, whatever it is, records the others before it does anything else.
CatchUpKeepsUp ==
  mode = "fixed" /\ ~pm.ended /\ pm.open.on =>
    /\ pm.open.next > (IF HasTime THEN pm.day ELSE pm.r) \/ (~HasTime /\ h.fresh)
    /\ HasTime => (pm.open.next - pm.open.due) % Interval = 0

\* The trigger further through its interval governs, time on a tie, and moves on; the other starts
\* again from the day or reading the cycle ended at (PM rules 3, 8).
GoverningTriggerMovesOn == "GoverningTriggerMovesOn" \notin h.broken
\* A cycle is scored on the window of the trigger that governed it (PM rule 7).
ScoredOnGoverningTrigger == "ScoredOnGoverningTrigger" \notin h.broken
\* A weekly PM is on time from the day before to the day after its due day, unless its share is 0%
\* (PM rule 7, #1042).
WeeklyWindowAtLeastADay == "WeeklyWindowAtLeastADay" \notin h.broken
\* A due reading still ahead never moves but by a completion, a skip, a cycle the meter ended, a
\* correction or a rollover: a pause keeps it, also when the calendar passed (PM rule 9).
MeterDueKept == "MeterDueKept" \notin h.broken
\* A rollover or replacement leaves the use left before each due point as it was (PM rule 10).
ShiftKeepsUseLeft == "ShiftKeepsUseLeft" \notin h.broken
\* A completion reading confirmed late sets the next due reading as that completion would have,
\* ahead of the last reading; it scores nothing again, and an open work order stays (PM rule 10).
LateReadingCorrectsNextDue == "LateReadingCorrectsNextDue" \notin h.broken
\* Raise now is for a PM whose last completion is more than one interval old (PM rule 9).
RaisedOnlyWhenOverdue == "RaisedOnlyWhenOverdue" \notin h.broken
\* Losing an imported safety procedure switches the PM off and does nothing else: no cycle is
\* recorded, no due point moves, no work order is made and an open one stays (Import rule 25, #1484).
LossOnlySwitchesOff == "LossOnlySwitchesOff" \notin h.broken

\* Paused wins over overdue: a due point passing during a pause is never overdue (PM rule 9).
PausedWinsOverOverdue == "PausedWinsOverOverdue" \notin h.broken
\* Paused wins over switched off, for the cycle and for each route checkpoint (#520, a998b95).
PausedWinsOverSwitchedOff == "PausedWinsOverSwitchedOff" \notin h.broken
\* A due point passing while switched off is switched off, never overdue (GLOSSARY).
OffNeverOverdue == "OffNeverOverdue" \notin h.broken
\* A floating PM records nothing while its work order is open (PM rule 5).
FloatingQuietWhileOpen == "FloatingQuietWhileOpen" \notin h.broken
\* Paused and switched-off cycles are left out of compliance's `due` (PM rule 7, GLOSSARY).
OffLeftOutOfCompliance == "OffLeftOutOfCompliance" \notin h.broken
\* PM compliance (#523): a work order still open when its window has passed puts its cycle in the
\* number, late, once, also when its asset is taken out of service since. A later due point on a
\* fixed PM is a cycle of its own, recorded overdue. The cycle scores by its order only until it
\* ends; skipped then because the asset is not in service, it is paused and leaves the number.
OpenLateScoredOnce ==
  LET late == pm.open.on /\ ~pm.ended /\ ScoreOn(pm, RuleGov(pm)) = "late"
      scores == OpenScores(pm)
  IN /\ "OpenLateScoredOnce" \notin h.broken
     /\ Len(scores) = (IF late THEN 1 ELSE 0)
     /\ \A i \in DOMAIN scores : scores[i].c = pm.open.c /\ scores[i].c \notin h.scored
\* A PM ends with its work order cancelled (PM rule 9).
EndedHasNoWorkOrder == pm.ended => ~pm.open.on /\ h.woCount = 0

\* A route's work order has a checkpoint for every stop the route has, but a Retired one, and no
\* other (PM rule 1).
CheckpointsFollowRoute == kind = "route" /\ pm.open.on => pm.open.cps = LiveAssets(pm)
\* A route with no stop in service has no work order (PM rule 1), also when its stops change.
NoOrderWhenAllPaused ==
  kind = "route" /\ pm.open.on => \E a \in DOMAIN pm.assets : pm.assets[a] = "in_service"
\* Each stop is scored by itself, on the day it was done (PM rules 1, 7).
CheckpointScoredOnItsDay == "CheckpointScoredOnItsDay" \notin h.broken
\* Skipping a stop with a reason is not "Skip a PM cycle": the cycle is still completed (PM rule 8).
StopSkipIsNotCycleSkip == "StopSkipIsNotCycleSkip" \notin h.broken
\* Editing a route changes nothing on its open work order (PM rule 5, the open order note on #522).
OpenOrderKeepsItsStops == "OpenOrderKeepsItsStops" \notin h.broken
\* With no work order open the route has the stops the PM holds, and a new order is made on them.
NewStopsTakenAtEnd ==
  /\ "NewStopsTakenAtEnd" \notin h.broken
  /\ ~pm.ended /\ ~pm.open.on => DOMAIN pm.assets = want
\* A route ends only when every stop the PM holds is Retired (PM rules 1, 9).
EndsOnlyWhenAllRetired == "EndsOnlyWhenAllRetired" \notin h.broken

\* A stop Retired before an imported PM's schedule starts stays Retired on it, also when the asset
\* was restored since, and the PM ends when all of them were (PM rules 1, 9, #1018).
RetiredStopStaysOff == "RetiredStopStaysOff" \notin h.broken
\* An imported PM's schedule starts switched off, ended or not, with no work order and nothing
\* recorded but a cycle that fell due while paused (#1018).
ImportStartsSwitchedOff == "ImportStartsSwitchedOff" \notin h.broken

(* --- Witnesses: each must be broken, or the rules above hold vacuously --- *)
Never(o) == ~\E x \in h.last : x.out = o
NeverOnTime == Never("on_time")
NeverEarly == Never("early")
NeverLate == Never("late")
NeverOverdue == Never("overdue")
NeverSkipped == Never("skipped")
NeverPaused == Never("paused")
NeverSwitchedOff == Never("switched_off")
NeverOverdueTwice == h.overdues < 2
NeverRouteCancelledAsPaused == ~(kind = "route" /\ ~pm.ended /\ \E x \in h.last : x.rk = "cancel")
NeverAssetRetiredEnd == ~(kind = "asset" /\ pm.ended)
NeverRouteRetiredEnd == ~(kind = "route" /\ pm.ended /\ \E x \in h.last : x.rk = "cancel")
NeverResumedAfterPause == h.pause < 2
\* A floating PM skipped as paused, then back in service (the path the old resume broke).
NeverResumedAfterPausedSkip == ~(mode = "floating" /\ h.skipBack)
NeverDueOnStartDay == ~(anchor < 0 /\ pm.day = 0 /\ pm.open.on /\ pm.open.due = 0)
NeverStartedSwitchedOff == ~(~early.on /\ ~pm.open.on /\ SetUpOffWhenDue)
NeverRaisedNow == h.act # "raise"
\* An imported PM whose asset, or whose every stop, was Retired before its schedule started; a
\* route that starts without one stop; and one that starts with a cycle due while paused.
NeverImportStartedEnded == ~(kind = "asset" /\ h.act = "start" /\ pm.ended)
NeverImportedRouteStartedEnded == ~(kind = "route" /\ h.act = "start" /\ pm.ended)
NeverImportedRouteStartedWithoutStop ==
  ~(h.act = "start" /\ ~pm.ended /\ \E a \in want : pm.assets[a] = "retired")
NeverImportStartedPaused == ~(h.act = "start" /\ \E x \in h.last : x.out = "paused")
\* A combined PM completed on its meter, and one whose meter ended a cycle while paused.
NeverMeterGoverns == ~\E x \in h.last : x.rk = "done" /\ x.gov = "meter"
NeverMeterEndsPaused == ~\E x \in h.last : x.rk = "due" /\ x.gov = "meter" /\ x.out = "paused"
NeverCalendarEndsPaused == ~\E x \in h.last : x.rk = "due" /\ x.gov = "time" /\ x.out = "paused"
\* A late sync that opens the next order already due (LateSyncDue): a floating PM on a meter, and a
\* fixed combined PM whose meter governed and moved on from its old due reading.
OpensDue == /\ pm.open.on /\ pm.open.mdue > pm.lcr /\ pm.open.mdue < pm.r
            /\ \E x \in h.last : x.rk = "done"
NeverFloatingOpensDue == ~(Shape = "meter" /\ mode = "floating" /\ OpensDue)
NeverCombinedOpensDue ==
  ~(/\ Shape = "both" /\ mode = "fixed" /\ OpensDue /\ pm.done.gov = "meter"
    /\ pm.open.mdue = pm.done.mdue + MInterval /\ pm.open.mdue # pm.lcr + MInterval)
\* A weekly completion on time the day before its due day, and one the day after (PM rule 7,
\* #1042). A fixed PM completed within a day of its due day is next due one interval on.
WeeklyOnTime(d) ==
  /\ Interval >= 7 /\ mode = "fixed" /\ pm.lcd = pm.day /\ pm.day = pm.due - Interval + d
  /\ \E x \in h.last : x.rk = "done" /\ x.gov = "time" /\ x.out = "on_time"
NeverWeeklyOnTimeDayBefore == ~WeeklyOnTime(-1)
NeverWeeklyOnTimeDayAfter == ~WeeklyOnTime(1)
\* A stop on time on a cycle closed the day before its due day, so the stop was done before that
\* day too: it has the order's window, not the plain share (#522).
NeverStopOnTimeBeforeDue ==
  ~(WeeklyOnTime(-1) /\ \E x \in h.last : x.rk = "done" /\ "on_time" \in x.cps)
\* A rollover and a late confirmation, each with a work order open.
NeverShiftedWhileOpen == ~(h.act = "shift" /\ pm.open.on)
NeverCorrectedWhileOpen == ~(h.act = "correct" /\ pm.open.on)
\* A procedure lost while the open order still has due points to record that a reading jumped past.
NeverLostWhileBehind ==
  ~(h.act = "lose" /\ mode = "fixed" /\ pm.open.on /\ pm.open.next <= pm.r)
\* A correction with none open, after cycles recorded while the completed order was open.
NeverCorrectedAfterCatchUp == ~(h.act = "correct" /\ ~pm.open.on /\ pm.done.late)
\* One stop skipped while another was done, and two done stops scored apart in one cycle.
NeverStopSkipped == ~\E x \in h.last : "skipped" \in x.cps /\ x.cps \cap {"early", "on_time", "late"} # {}
NeverStopsScoredApart == ~\E x \in h.last : "early" \in x.cps /\ "late" \in x.cps
\* An edit that waits for the open order, one applied to it, and one that brings a paused route back.
NeverEditWaited == ~(h.act = "edit_waits" /\ want # DOMAIN pm.assets)
NeverStopsApplied == ~(h.act = "apply" /\ pm.open.on)
NeverEditResumed == ~(h.act = "edit_resumes" /\ pm.open.on)
\* New stops, all paused, that cancel the open order; and old ones all Retired with new ones waiting.
NeverApplyCancelledAsPaused == ~(h.act = "apply" /\ ~pm.ended /\ \E x \in h.last : x.rk = "cancel")
NeverWentOnWithNewStops == ~(h.act = "goes_on" /\ ~pm.ended /\ \E a \in want : pm.assets[a] = "in_service")
=============================================================================
