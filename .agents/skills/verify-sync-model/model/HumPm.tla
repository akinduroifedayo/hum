------------------------------- MODULE HumPm -------------------------------
(***************************************************************************)
(* One PM's schedule (#516; PM rules 1, 3, 5, 7, 8, 9; GLOSSARY "Switched  *)
(* off", "PM compliance"), as `packages/session/src/pm-schedule.ts` works  *)
(* it out. The PM is an asset PM on asset a1 or a route over a1 and a2,    *)
(* fixed or floating, with a time trigger only (Interval days, a work      *)
(* order made Lead days before the due point). Its start day is today or   *)
(* in the past (a PM set up from its last service). Days pass one at a     *)
(* time; people complete or skip the cycle, pause, return or retire an     *)
(* asset, and switch the PM off and on.                                    *)
(*                                                                         *)
(* One action is one `stepPm` call: the engine is pure, and the caller     *)
(* stores the state, the records and the effects in one transaction. An    *)
(* event dated after the PM's day is the same as Tick up to that day, then *)
(* the event, because `advanceTo` evaluates every day in between, so each  *)
(* event here happens on the PM's current day. Out of service and In       *)
(* storage are one state, "paused": the engine treats them alike           *)
(* (`isPaused`). The operator names follow the engine's functions.         *)
(*                                                                         *)
(* The records the engine gives out are judged as each step makes them;    *)
(* `h` keeps only what the rules need of the past (which cycles and due    *)
(* points were scored, which work orders were made, which rules a record   *)
(* broke), so histories that differ only in order collapse.                *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
  Interval,   \* time interval in days
  Lead,       \* lead time in days, shorter than the interval (PM rule 4)
  Tolerance,  \* the tolerance window in whole days each side (PM rule 7)
  Back,       \* how many days before day 0 the PM may start: a set, 0 for today
  MaxDay,     \* the last day explored
  MaxCycle,   \* the highest cycle number explored
  Mutant      \* "none", or a broken variant that must break a rule (scripts/check.mjs)

Null == -1000
Fuel == 4  \* the most turns of one of the engine's loops in one evaluate (it needs 1)

VARIABLES
  kind,    \* "asset" or "route", fixed per run
  mode,    \* "fixed" or "floating", fixed per run
  anchor,  \* the time trigger's start day, fixed per run (the fixed grid is anchor + k * Interval)
  pm,      \* the engine's PmState (time trigger only)
  h        \* what the rules keep of the past (see Hist)

vars == <<kind, mode, anchor, pm, h>>

AssetsOf == IF kind = "asset" THEN {"a1"} ELSE {"a1", "a2"}
NoOpen == [on |-> FALSE, c |-> 0, due |-> Null, next |-> Null, paused |-> FALSE, cps |-> {}]
Max(a, b) == IF a > b THEN a ELSE b

(* --- The engine's helpers --- *)

\* liveAssets, assetsPaused
LiveAssets(s) == {a \in DOMAIN s.assets : s.assets[a] # "retired"}
AssetsPaused(s) == LiveAssets(s) # {} /\ \A a \in LiveAssets(s) : s.assets[a] = "paused"

\* offOutcome: what a cycle falling due now is recorded as, if not a work order.
OffOutcome(s) ==
  IF Mutant = "switched_off_beats_paused"
  THEN IF s.off THEN "switched_off" ELSE IF AssetsPaused(s) THEN "paused" ELSE "none"
  ELSE IF AssetsPaused(s) THEN "paused" ELSE IF s.off THEN "switched_off" ELSE "none"

\* The rules' own view of the moment, kept apart from the engine's operators so a
\* mutant there cannot change it: paused (from the asset) wins over switched off.
Ctx(s) == IF AssetsPaused(s) THEN "paused" ELSE IF s.off THEN "off" ELSE "on"
Off(s) == Ctx(s) # "on"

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
\* exAll: the rules leave the whole cycle out of compliance.
Rec(s, c, due, o, rk, wo, exAll) ==
  [c |-> c, due |-> due, out |-> o, rk |-> rk, wo |-> wo, ctx |-> Ctx(s),
   whileOpen |-> s.open.on, exAll |-> exAll,
   pausedAt |-> {a \in LiveAssets(s) : s.assets[a] = "paused"},
   cps |-> RouteOutcomes(s, o)]

\* stepAhead: the next fixed step strictly ahead of now, from a due point.
StepAhead(d, now) ==
  IF d + Interval > now THEN d + Interval ELSE d + Interval * ((now - d) \div Interval + 1)

\* firstDue: one interval from the start, moved on by whole intervals until it is not
\* behind now; a due point equal to now stays (a998b95). For start <= now.
FirstDue(start, now) ==
  IF Mutant = "no_roll_forward" THEN start + Interval
  ELSE LET k == Max(0, (now - start + Interval - 1) \div Interval - 1)
       IN start + k * Interval + Interval

Start(s) == [s |-> s, recs |-> <<>>, effs |-> <<>>]
AddRec(R, r) == [R EXCEPT !.recs = Append(@, r)]
AddEff(R, e) == [R EXCEPT !.effs = Append(@, e)]

(* --- evaluate --- *)

\* createWorkOrder
CreateWO(R) ==
  LET s == R.s
      nxt == IF mode = "fixed" \/ Mutant = "floating_catch_up" THEN s.due + Interval ELSE Null
      o == [on |-> TRUE, c |-> s.cycle, due |-> s.due, next |-> nxt, paused |-> FALSE,
            cps |-> IF kind = "route" THEN LiveAssets(s) ELSE {}]
  IN AddEff([R EXCEPT !.s.open = o],
            [type |-> "create", c |-> s.cycle, due |-> s.due, day |-> s.day, off |-> Off(s)])

LeadCheck(R) ==
  IF R.s.due # Null /\ R.s.day >= R.s.due - Lead THEN CreateWO(R) ELSE R

\* Fixed catch-up (PM rule 5): each due point passed while the work order is open is
\* recorded once, as overdue, or as paused or switched off while so (PM rule 9).
RECURSIVE CatchUp(_, _)
CatchUp(R, n) ==
  LET s == R.s IN
  IF n = 0 \/ s.day < s.open.next THEN R
  ELSE LET off == OffOutcome(s)
           c == IF Mutant = "catch_up_reuses_cycle" THEN s.cycle ELSE s.cycle + 1
           o == CASE Mutant = "paused_overdue" -> "overdue"
                  [] Mutant = "off_overdue" /\ off = "switched_off" -> "overdue"
                  [] off # "none" -> off
                  [] OTHER -> "overdue"
           r == Rec(s, c, s.open.next, o, "due", FALSE, Off(s))
           s2 == [s EXCEPT !.cycle = c, !.missed = @ \/ off # "none",
                           !.open.next = @ + Interval]
       IN CatchUp(AddRec([R EXCEPT !.s = s2], r), n - 1)

\* advanceAfterOff (a time-only PM: the combined branch of a998b95 does not apply)
AdvanceAfterOff(s) ==
  IF Mutant = "off_no_advance" THEN [s EXCEPT !.cycle = @ + 1]
  ELSE IF mode = "fixed"
  THEN [s EXCEPT !.cycle = @ + 1, !.due = IF s.day >= s.due THEN s.due + Interval ELSE s.due]
  ELSE [s EXCEPT !.cycle = @ + 1, !.due = Null]

\* A cycle that falls due while paused or switched off makes no work order.
RECURSIVE OffLoop(_, _)
OffLoop(R, n) ==
  LET s == R.s
      off == OffOutcome(s)
  IN IF n = 0 \/ ~(s.due # Null /\ s.day >= s.due) THEN R
     ELSE LET r == Rec(s, s.cycle, s.due, off, "due", FALSE, TRUE)
              R2 == AddRec([R EXCEPT !.s = AdvanceAfterOff([s EXCEPT !.missed = TRUE])], r)
          IN IF mode = "floating" THEN R2 ELSE OffLoop(R2, n - 1)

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

(* --- The events --- *)

\* score: on time, early or late on the window (PM rule 7).
Score(s) ==
  IF s.day < s.due - Tolerance THEN "early"
  ELSE IF s.day > s.due + Tolerance THEN "late" ELSE "on_time"

\* advanceAfterCompletion (PM rule 3, Never behind).
AdvanceAfterCompletion(s) ==
  [s EXCEPT !.cycle = @ + 1,
            !.due = CASE mode = "floating" -> s.day + Interval
                      [] Mutant = "complete_one_step" -> s.due + Interval
                      [] OTHER -> StepAhead(s.due, s.day)]

\* complete
CompleteR(R) ==
  LET s == R.s
      r == Rec(s, s.open.c, s.open.due, Score(s), "done", TRUE, FALSE)
  IN Evaluate(AddRec([R EXCEPT !.s = AdvanceAfterCompletion([s EXCEPT !.open = NoOpen])], r))

\* advanceAfterSkip (PM rule 8).
AdvanceAfterSkip(s) ==
  LET d == IF s.due = Null THEN s.day ELSE s.due IN
  [s EXCEPT !.cycle = @ + 1,
            !.due = CASE mode = "fixed" -> StepAhead(d, s.day)
                      [] Mutant = "skip_floating_from_day" -> s.day + Interval
                      [] OTHER -> Max(d, s.day) + Interval]

\* skip: a person skips the cycle or cancels its work order (WO rule 1); with
\* asset_not_in_service while the asset is paused, the cycle is paused (PM rule 9).
SkipR(R, because) ==
  LET s == R.s
      excused == because = "asset_not_in_service" /\ AssetsPaused(s)
      paused == excused /\ Mutant # "skip_not_in_service_counts"
      o == IF paused THEN "paused" ELSE "skipped"
      had == s.open.on
      r == Rec(s, IF had THEN s.open.c ELSE s.cycle, IF had THEN s.open.due ELSE s.due,
               o, "skip", had, excused)
      R1 == IF had /\ Mutant # "skip_keeps_wo"
            THEN AddEff([R EXCEPT !.s.open = NoOpen], [type |-> "cancel", c |-> s.open.c])
            ELSE R
      s1 == [R1.s EXCEPT !.missed = @ \/ paused]
  IN Evaluate(AddRec([R1 EXCEPT !.s = AdvanceAfterSkip(s1)], r))

\* cancelAsPaused: Hum cancels the open work order and records its cycle as paused.
CancelAsPaused(R) ==
  LET s == R.s IN
  IF ~s.open.on THEN R
  ELSE AddRec(AddEff([R EXCEPT !.s.open = NoOpen], [type |-> "cancel", c |-> s.open.c]),
              Rec(s, s.open.c, s.open.due, "paused", "cancel", TRUE, TRUE))

\* cancelRouteAsPaused: every asset on the route is paused (PM rule 1).
CancelRouteAsPaused(R) ==
  LET open == R.s.open
      R1 == CancelAsPaused(R)
  IN IF ~open.on THEN R1
     ELSE [R1 EXCEPT !.s.missed = TRUE, !.s.cycle = @ + 1,
                     !.s.due = IF mode = "fixed"
                               THEN (IF open.next # Null THEN open.next ELSE R1.s.due + Interval)
                               ELSE Null]

\* resume (PM rule 9 Resume), on return to In service or switching back on.
Resume(R) ==
  LET s == R.s IN
  IF s.open.on
  THEN Evaluate([R EXCEPT !.s.open.paused = FALSE, !.s.missed = FALSE])
  ELSE Evaluate([R EXCEPT !.s.missed = FALSE,
                          !.s.due = IF mode = "fixed" THEN StepAhead(s.due - Interval, s.day)
                                    ELSE IF \/ s.due = Null \/ s.due <= s.day
                                            \/ s.missed /\ (Mutant = "resume_undoes_skip"
                                                           \/ s.due < s.day + Interval)
                                         THEN s.day + Interval ELSE s.due])

\* assetState
AssetR(R, a, next) ==
  LET s == R.s
      wasPaused == AssetsPaused(s)
      wasOff == wasPaused \/ s.off
      s1 == [s EXCEPT !.assets[a] = next]
      R1 == [R EXCEPT !.s = s1]
  IN IF next = "retired"
     THEN IF LiveAssets(s1) = {}
          \* PMs end when the asset, or every asset on the route, is Retired.
          THEN LET R2 == [R1 EXCEPT !.s.ended = TRUE] IN
               IF Mutant = "retire_keeps_wo" THEN R2 ELSE CancelAsPaused(R2)
          \* A Retired asset drops off the route.
          ELSE IF s1.open.on
               THEN LET R2 == [R1 EXCEPT !.s.open.cps = @ \ {a}] IN
                    IF AssetsPaused(R2.s) THEN CancelRouteAsPaused(R2) ELSE R2
               ELSE R1
     ELSE LET nowPaused == AssetsPaused(s1) IN
          IF nowPaused /\ ~wasPaused
          THEN LET R2 == IF ~wasOff THEN [R1 EXCEPT !.s.missed = FALSE] ELSE R1 IN
               IF ~R2.s.open.on THEN R2
               ELSE IF kind = "route" THEN CancelRouteAsPaused(R2)
               ELSE [R2 EXCEPT !.s.open.paused = TRUE]
          ELSE IF ~nowPaused /\ wasPaused
          THEN IF s1.off
               THEN (IF s1.open.on THEN [R1 EXCEPT !.s.open.paused = FALSE] ELSE R1)
               ELSE Resume(R1)
          ELSE R1

\* switchOff: an open work order stays open; no new one is made while off.
SwitchOffR(R) ==
  [R EXCEPT !.s.off = TRUE, !.s.missed = IF AssetsPaused(R.s) THEN @ ELSE FALSE]

\* switchOn
SwitchOnR(R) ==
  LET R1 == [R EXCEPT !.s.off = FALSE] IN
  IF AssetsPaused(R1.s) THEN R1 ELSE Resume(R1)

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
  \cup (IF r.wo # (r.c \in made0) THEN {"WorkOrderCycleScoredWithIt"} ELSE {})

Ix(seq) == 1..Len(seq)

\* The caller stores what one stepPm gives back; h0 is what the rules kept so far.
Hist(R, h0, restart) ==
  LET recs == R.recs
      creates == {R.effs[i] : i \in {j \in Ix(R.effs) : R.effs[j].type = "create"}}
      nCreate == Cardinality({j \in Ix(R.effs) : R.effs[j].type = "create"})
      nCancel == Cardinality({j \in Ix(R.effs) : R.effs[j].type = "cancel"})
      nDone == Cardinality({j \in Ix(recs) : recs[j].rk = "done"})
      made1 == h0.made \cup {e.c : e \in creates}
      base == h0.dues
      cs == {recs[i].c : i \in Ix(recs)}
      ds == {recs[i].due : i \in {j \in Ix(recs) : recs[j].due # Null}}
      stepBreaks ==
        (IF \/ \E i \in Ix(recs) : recs[i].c \in h0.scored
            \/ \E i, j \in Ix(recs) : i # j /\ recs[i].c = recs[j].c
         THEN {"OneOutcomePerCycle"} ELSE {})
        \cup (IF \/ \E i \in Ix(recs) : recs[i].due # Null /\ recs[i].due \in base
                 \/ \E i, j \in Ix(recs) : i # j /\ recs[i].due # Null /\ recs[i].due = recs[j].due
              THEN {"DueEndsOneCycle"} ELSE {})
        \cup (IF \E e \in creates : e.c \in h0.made \/ e.c \in h0.scored \/ e.c \in cs
              THEN {"OneOpenWorkOrder"} ELSE {})
        \cup (IF \E e \in creates : e.off THEN {"OffMakesNoWorkOrder"} ELSE {})
        \cup (IF \E e \in creates : e.due < e.day THEN {"NeverBehind"} ELSE {})
      outs == {[out |-> recs[i].out, rk |-> recs[i].rk] : i \in Ix(recs)}
      pausedNow == \E i \in Ix(recs) : recs[i].out = "paused"
  IN [woCount |-> h0.woCount + nCreate - nCancel - nDone,
      made |-> made1,
      scored |-> h0.scored \cup cs,
      dues |-> base \cup ds,
      ever |-> h0.ever \cup ds,
      skipBack |-> h0.skipBack \/ (restart /\ h0.skipPaused),
      skipPaused |-> (h0.skipPaused \/ \E i \in Ix(recs) : recs[i].rk = "skip" /\ recs[i].out = "paused")
                     /\ ~restart,
      broken |-> h0.broken \cup stepBreaks
                 \cup UNION {Breaks(recs[i], made1) : i \in Ix(recs)},
      last |-> outs,
      overdues |-> IF h0.overdues + Cardinality({j \in Ix(recs) : recs[j].out = "overdue"}) >= 2
                   THEN 2 ELSE h0.overdues + Cardinality({j \in Ix(recs) : recs[j].out = "overdue"}),
      pause |-> CASE h0.pause = 0 /\ pausedNow -> 1
                  [] h0.pause = 1 /\ creates # {} -> 2
                  [] OTHER -> h0.pause]

\* The floating PM has returned from paused or switched off (PM rule 9).
Restarts(R) == mode = "floating" /\ Off(pm) /\ ~Off(R.s)

Apply(R) == pm' = R.s /\ h' = Hist(R, h, Restarts(R)) /\ UNCHANGED <<kind, mode, anchor>>

(* --- The spec --- *)

NoHistory == [woCount |-> 0, made |-> {}, scored |-> {}, dues |-> {}, broken |-> {},
              last |-> {}, overdues |-> 0, ever |-> {}, skipBack |-> FALSE, skipPaused |-> FALSE,
              pause |-> 0]

\* startPm on day 0, then evaluate.
Init ==
  /\ kind \in {"asset", "route"}
  /\ mode \in {"fixed", "floating"}
  /\ anchor \in {-b : b \in Back}
  /\ LET R0 == Evaluate(Start(
                 [day |-> 0, cycle |-> 1, due |-> FirstDue(anchor, 0), open |-> NoOpen,
                  off |-> FALSE, missed |-> FALSE, ended |-> FALSE,
                  assets |-> [a \in AssetsOf |-> "in_service"]]))
     IN pm = R0.s /\ h = Hist(R0, NoHistory, FALSE)

\* advance: one more day at the site.
Tick == pm.day < MaxDay /\ Apply(Evaluate(Start([pm EXCEPT !.day = @ + 1])))

\* complete (an ended PM throws pm_ended; a PM with no open work order throws).
Complete == ~pm.ended /\ pm.open.on /\ Apply(CompleteR(Start(pm)))

Skip == ~pm.ended /\ \E b \in {"person", "asset_not_in_service"} : Apply(SkipR(Start(pm), b))

SetAsset == ~pm.ended /\ \E a \in DOMAIN pm.assets, st \in {"in_service", "paused", "retired"} :
  /\ pm.assets[a] # "retired" /\ st # pm.assets[a]
  /\ Apply(AssetR(Start(pm), a, st))

SwitchOff == ~pm.ended /\ ~pm.off /\ Apply(SwitchOffR(Start(pm)))
SwitchOn == ~pm.ended /\ pm.off /\ Apply(SwitchOnR(Start(pm)))

Next == Tick \/ Complete \/ Skip \/ SetAsset \/ SwitchOff \/ SwitchOn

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

\* Never behind (PM rule 3): no work order is made for a due point already passed, and
\* with none open the due point is still ahead of its lead point, or ahead of today while
\* paused or switched off; only a floating PM paused or switched off waits for its due
\* point to be set on resume.
NeverBehind ==
  /\ "NeverBehind" \notin h.broken
  /\ ~pm.ended /\ ~pm.open.on =>
       IF pm.due = Null THEN Off(pm) /\ mode = "floating"
       ELSE pm.due - (IF Off(pm) THEN 0 ELSE Lead) > pm.day

\* No due point ends two cycles (a998b95). With one time trigger only a floating PM restarts:
\* back from paused or switched off it counts a full interval from the return when a cycle
\* fell due while away, and never pulls back a due point a skip-ahead already moved past
\* (PM rule 8). So no due point ever comes round again; `dues` holds every one ended.
DueEndsOneCycle == "DueEndsOneCycle" \notin h.broken

\* Fixed catch-up (PM rules 3, 5): every grid point from the first scored one up to the
\* next due point (or the open work order's next grid point) is recorded once, or is the
\* open work order's own; no gaps, no doubles, nothing off the grid.
OnGrid(d) == (d - anchor) % Interval = 0
FixedGridOnce ==
  mode = "fixed" /\ ~pm.ended /\ (h.ever # {} \/ pm.open.on) =>
    LET D == h.ever \cup (IF pm.open.on THEN {pm.open.due} ELSE {})
        until == IF pm.open.on THEN pm.open.next ELSE pm.due
        from == CHOOSE m \in D : \A d \in D : m <= d
    IN /\ pm.open.on => pm.open.due \notin h.ever
       /\ \A d \in D : OnGrid(d) /\ d < until
       /\ \A g \in from..(until - 1) : OnGrid(g) => g \in D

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
\* A PM ends with its work order cancelled (PM rule 9).
EndedHasNoWorkOrder == pm.ended => ~pm.open.on /\ h.woCount = 0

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
=============================================================================
