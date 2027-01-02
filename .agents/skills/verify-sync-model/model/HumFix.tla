------------------------------- MODULE HumFix -------------------------------
(***************************************************************************)
(* Late evidence about a temporary fix (#1726). One fix is marked          *)
(* temporary and linked to one repair, a work order that can be finished,  *)
(* closed and brought back. Somebody on the repair can say four things     *)
(* from a phone: that the repair was itself temporary, that it resolved    *)
(* the fix, that it didn't, or that they aren't sure. One that reaches Hum *)
(* after the repair is Closed, or after the round it names ended, waits    *)
(* for a Supervisor.                                                       *)
(* Accepting it saves it as said and never reopens the repair.             *)
(*                                                                         *)
(* One action is one database transaction on Hum or one phone step.        *)
(* SKILL.md's coverage table names the code behind each action. Access,    *)
(* lost answers and Undo's clock are HumSync's: here a phone may send      *)
(* again at any time, and an Undo may come until the decision is final.    *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
  MaxRound,  \* how often the repair can come back from Complete or Closed
  Mutant     \* "none", or a broken variant that must break a rule (scripts/check.mjs)

Said == {"mark", "yes", "no", "unsure"}  \* one statement of each kind, each with one id
Doubts == Said \ {"yes"}  \* what speaks against a Yes

VARIABLES
  status,      \* the repair: "open", "complete" or "closed"
  round,       \* how often it came back (roundOf)
  events,      \* its status events in order, each with who made it
  autoClose,   \* its type closes automatically (WO rule 10), fixed per run
  entry,       \* each statement: "unsaid", "queued" on the phone, "waiting" for review,
               \* "accepted" or "rejected" (not final yet), "recorded" or "dropped"
  names,       \* the round each statement names
  records,     \* what Hum recorded: pairs of a statement and its round
  copies,      \* how many records each statement has
  wasLate,     \* history: statements that were late when they reached Hum
  reviewed,    \* history: statements whose accept became final
  bySupervisor \* a Supervisor resolved the fix elsewhere

work == <<status, round, events>>
vars == <<status, round, events, autoClose, entry, names, records, copies, wasLate, reviewed,
          bySupervisor>>

Finished == status \in {"complete", "closed"}
Pending == {"waiting", "accepted", "rejected"}
Recorded(s, r) == <<s, r>> \in records
Move(to, by) == /\ status' = to /\ events' = Append(events, [to |-> to, by |-> by])

Init ==
  /\ status = "open" /\ round = 0 /\ events = <<>> /\ autoClose \in BOOLEAN
  /\ entry = [s \in Said |-> "unsaid"] /\ names = [s \in Said |-> 0]
  /\ records = {} /\ copies = [s \in Said |-> 0]
  /\ wasLate = {} /\ reviewed = {} /\ bySupervisor = FALSE

(* --- The repair --- *)

\* closeIfAutomatic closes Complete work in the transaction that completes it.
TechCompletes ==
  /\ status = "open"
  /\ status' = (IF autoClose THEN "closed" ELSE "complete")
  /\ events' = events \o (IF autoClose
                          THEN <<[to |-> "complete", by |-> "tech"], [to |-> "closed", by |-> "hum"]>>
                          ELSE <<[to |-> "complete", by |-> "tech"]>>)
  /\ UNCHANGED <<round, autoClose, entry, names, records, copies, wasLate, reviewed, bySupervisor>>

SupervisorCloses ==
  /\ status = "complete" /\ Move("closed", "supervisor")
  /\ UNCHANGED <<round, autoClose, entry, names, records, copies, wasLate, reviewed, bySupervisor>>

\* Move back from Complete, or Reopen from Closed.
SupervisorBringsBack ==
  /\ Finished /\ round < MaxRound /\ Move("open", "supervisor") /\ round' = round + 1
  /\ UNCHANGED <<autoClose, entry, names, records, copies, wasLate, reviewed, bySupervisor>>

(* --- Statements --- *)

PhoneSays(s) ==
  /\ entry[s] = "unsaid"
  /\ entry' = [entry EXCEPT ![s] = "queued"] /\ names' = [names EXCEPT ![s] = round]
  /\ UNCHANGED <<status, round, events, autoClose, records, copies, wasLate, reviewed, bySupervisor>>

\* lateness, with arrivalOf's earlier round.
Late(s) == status = "closed" \/ names[s] < round

\* syncTemporaryFix: recorded now, or one late entry.
HumTakes(s) ==
  /\ entry[s] = "queued"
  /\ wasLate' = (IF Late(s) THEN wasLate \cup {s} ELSE wasLate)
  /\ IF Late(s) /\ Mutant # "late_recorded"
     THEN /\ entry' = [entry EXCEPT ![s] = "waiting"] /\ UNCHANGED <<records, copies>>
     ELSE /\ entry' = [entry EXCEPT ![s] = "recorded"]
          /\ records' = records \cup {<<s, names[s]>>}
          /\ copies' = [copies EXCEPT ![s] = @ + 1]
  /\ UNCHANGED <<status, round, events, autoClose, names, reviewed, bySupervisor>>

\* The phone, or another route, sends the same statement in a new change: its id has a
\* receipt or an entry, so Hum answers with that and keeps nothing.
HumTakesAgain(s) ==
  /\ Mutant = "no_statement_id" /\ entry[s] \in Pending \cup {"recorded"} /\ copies[s] < 2
  /\ records' = records \cup {<<s, names[s]>>}
  /\ copies' = [copies EXCEPT ![s] = @ + 1]
  /\ UNCHANGED <<status, round, events, autoClose, entry, names, wasLate, reviewed, bySupervisor>>

SupervisorResolves ==
  /\ ~bySupervisor /\ bySupervisor' = TRUE
  /\ UNCHANGED <<status, round, events, autoClose, entry, names, records, copies, wasLate, reviewed>>

(* --- A Supervisor decides; finalizeDue makes it final --- *)

Decide(s, from, to) ==
  /\ entry[s] \in from /\ entry' = [entry EXCEPT ![s] = to]
  /\ UNCHANGED <<status, round, events, autoClose, names, records, copies, wasLate, reviewed,
                 bySupervisor>>

ReviewerAccepts(s) == Decide(s, {"waiting"}, "accepted")
ReviewerRejects(s) == Decide(s, {"waiting"}, "rejected")
\* Undo in its time, or an accept whose author may no longer say it (applyDecision).
EntryOpensAgain(s) == Decide(s, {"accepted", "rejected"}, "waiting")

\* applyTemporaryFix with `late`, for acceptEffect's "attach".
HumFinalizesAccept(s) ==
  /\ entry[s] = "accepted" /\ entry' = [entry EXCEPT ![s] = "recorded"]
  /\ reviewed' = reviewed \cup {s}
  /\ records' = {p \in records : ~(Mutant = "accept_erases_yes" /\ s = "mark" /\ p[1] = "yes")}
                 \cup {<<s, IF Mutant = "accept_for_now" THEN round ELSE names[s]>>}
  /\ copies' = [copies EXCEPT ![s] = @ + 1]
  /\ IF Mutant = "accept_reopens" /\ status = "closed" /\ round < MaxRound
     THEN Move("open", "supervisor") /\ round' = round + 1
     ELSE IF Mutant = "accept_finishes_again" /\ Finished
     THEN Move(status, "supervisor") /\ UNCHANGED round
     ELSE UNCHANGED work
  /\ UNCHANGED <<autoClose, names, wasLate, bySupervisor>>

HumFinalizesReject(s) ==
  /\ entry[s] = "rejected" /\ entry' = [entry EXCEPT ![s] = "dropped"]
  /\ records' = (IF Mutant = "reject_records" THEN records \cup {<<s, names[s]>>} ELSE records)
  /\ UNCHANGED <<status, round, events, autoClose, names, copies, wasLate, reviewed, bySupervisor>>

Next ==
  \/ TechCompletes \/ SupervisorCloses \/ SupervisorBringsBack \/ SupervisorResolves
  \/ \E s \in Said :
       \/ PhoneSays(s) \/ HumTakes(s) \/ HumTakesAgain(s)
       \/ ReviewerAccepts(s) \/ ReviewerRejects(s) \/ EntryOpensAgain(s)
       \/ HumFinalizesAccept(s) \/ HumFinalizesReject(s)

Spec == Init /\ [][Next]_vars

(* --- What Hum answers: temporaryFixes --- *)

WaitsNow(s) == entry[s] \in Pending /\ names[s] = round
\* saidAgainst: a waiting mark, No or "unsure" in the repair's round now.
Against ==
  \/ /\ \E s \in Doubts : WaitsNow(s) /\ Mutant # "ignore_waiting_" \o s
     /\ ~(Mutant = "first_dismissal_clears"
          /\ \E s \in Doubts : entry[s] = "dropped" /\ names[s] = round)
  \/ Mutant = "doubt_any_round" /\ entry["mark"] \in Pending
Yes == Recorded("yes", round) \/ (Mutant = "count_waiting_yes" /\ WaitsNow("yes"))
RecordedAgainst ==
  /\ \E s \in Doubts : Recorded(s, round)
  /\ ~(Mutant = "last_dismissal_clears" /\ \E s \in Doubts : entry[s] = "dropped" /\ names[s] = round)
ByRepair == Finished /\ Yes /\ ~RecordedAgainst /\ ~Against
Resolved ==
  \/ bySupervisor /\ ~(Mutant = "doubt_beats_supervisor" /\ Against)
  \/ ByRepair

(* --- The rules (#1726) --- *)

\* A waiting mark blocks resolution: until its decision is final, the repair it names resolves
\* nothing in that round.
WaitingMarkBlocks == WaitsNow("mark") => (Resolved => bySupervisor)
\* So does a waiting No, and a waiting "unsure".
WaitingNoBlocks == WaitsNow("no") => (Resolved => bySupervisor)
WaitingUnsureBlocks == WaitsNow("unsure") => (Resolved => bySupervisor)
\* Of several, dismissing one leaves the others' doubt.
EveryDoubtCounts == (\E s \in Doubts : WaitsNow(s)) => (Resolved => bySupervisor)
\* An accepted one keeps the fix outstanding, whatever was dismissed before or after it.
AcceptedDoubtStands == (\E s \in Doubts : Recorded(s, round)) => (Resolved => bySupervisor)
\* A late Yes resolves nothing until its accept is final.
LateYesWaits == (Resolved /\ ~bySupervisor) => (Recorded("yes", round) /\ entry["yes"] = "recorded")
\* A late statement is recorded only through a decision.
LateIsReviewed == \A s \in wasLate : copies[s] > 0 => s \in reviewed
\* One statement is one record, for the round it names.
RecordedOnce == \A s \in Said : copies[s] <= 1
KeepsItsRound == \A p \in records : p[2] = names[p[1]]
\* A rejected one is no record, and what it doubted counts again.
RejectedIsNoRecord == \A s \in Said : entry[s] = "dropped" => \A r \in 0..MaxRound : ~Recorded(s, r)
\* What is left resolves the fix: nothing but the repair's round now can take that away.
OnlyItsRoundDoubts ==
  (/\ Finished /\ Recorded("yes", round)
   /\ \A s \in Doubts : ~Recorded(s, round) /\ ~WaitsNow(s)) => Resolved
\* A Supervisor's own resolution stands, whatever waits.
SupervisorStands == bySupervisor => Resolved
\* Accepting never changes status or finish: nor the round, nor any event, so nor who and when.
AcceptKeepsWork == [][(\E s \in Said : entry[s] = "accepted" /\ entry'[s] = "recorded")
                      => UNCHANGED work]_vars
\* What was recorded stays readable (TemporaryFix.history), also a Yes that no longer counts.
RecordsStay == [][records \subseteq records']_vars

(* --- Witnesses: each must be broken, or the rules above hold vacuously --- *)
NeverDoubted == ~(WaitsNow("mark") /\ Finished /\ Recorded("yes", round) /\ ~bySupervisor)
NeverDoubtedByNo == ~(WaitsNow("no") /\ Finished /\ Recorded("yes", round))
NeverDoubtedByUnsure == ~(WaitsNow("unsure") /\ Finished /\ Recorded("yes", round))
\* Two doubts at once, and one of them decided, either way, before the other.
Dismissed(s) == entry[s] = "dropped" /\ names[s] = round /\ s \in wasLate
NeverOneDismissedOneWaits ==
  ~(Finished /\ Recorded("yes", round) /\ Dismissed("no") /\ WaitsNow("unsure") /\ ~bySupervisor)
NeverOneAcceptedOneDismissed ==
  ~(Finished /\ Recorded("yes", round) /\ "unsure" \in reviewed /\ Recorded("unsure", round)
    /\ Dismissed("no") /\ ~bySupervisor)
NeverAllDismissed == ~(ByRepair /\ \A s \in Doubts : Dismissed(s))
NeverAcceptedWhenClosed == ~("mark" \in reviewed /\ status = "closed" /\ names["mark"] = round)
NeverYesKeptUnderMark == ~("mark" \in reviewed /\ Recorded("mark", round) /\ Recorded("yes", round))
NeverAcceptedAfterReopen == ~\E s \in reviewed : names[s] < round
NeverEarlierRoundWaits == ~(status = "open" /\ \E s \in Said : entry[s] = "waiting" /\ names[s] < round)
NeverLateYesCounted == ~(ByRepair /\ "yes" \in reviewed)
NeverResolvedAfterReject == ~(ByRepair /\ entry["mark"] = "dropped" /\ names["mark"] = round)
NeverResolvedAgainLater == ~(ByRepair /\ round > 0 /\ entry["mark"] = "waiting")
NeverSupervisorOverDoubt == ~(bySupervisor /\ Against)
NeverInTimeBeforeAutoClose == ~(autoClose /\ status = "closed" /\ Recorded("mark", round)
                                /\ "mark" \notin wasLate)
=============================================================================
