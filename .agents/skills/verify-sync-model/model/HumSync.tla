------------------------------- MODULE HumSync -------------------------------
(***************************************************************************)
(* Hum's offline sync (#268). Phones queue changes with no signal and push *)
(* them in batches over a network that drops requests and answers. Hum     *)
(* applies each change once, under its author; the first choice to reach a *)
(* clash settles it; a phone whose access ended uploads nothing; a change  *)
(* queued before access ended goes to the review queue; and a phone shows  *)
(* each change's sync state only moving forward (#263).                    *)
(*                                                                         *)
(* One action is one database transaction on Hum or one store write on the *)
(* phone. SKILL.md's coverage table names the code behind each action.     *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Instance,  \* which slice of the system to check: see Changes below and the configs
  MaxPushes, \* push requests the phones may start, all told
  MaxGen,    \* how many times the person's access may end
  Mutant     \* "none", or a broken variant of the code that must break a rule (scripts/check.mjs)

\* e1 and k1 are on phone d1, e2 and k2 on phone d2. An e is a record edit; a k is a choice on one clash.
Changes == CASE Instance = "phones" -> {"e1", "e2"}  \* two phones through faults and restarts
             [] Instance = "restore" -> {"e1"}      \* one phone returning to an export
             [] Instance = "document_note" -> {"e1"}  \* a queued Needs update note on one phone
             [] Instance = "access" -> {"e1", "k1"}  \* access ends and is restored, roles change
             [] Instance = "clash"  -> {"k1", "k2"}  \* two phones choose on one clash
             [] Instance = "chart"  -> {"e1"}        \* small enough to draw
             [] Instance = "guest"  -> {"e1"}        \* a contractor guest's access ends twice (#177)
             [] Instance = "resend" -> {"e1", "r1", "r2", "x1"}  \* a refused change corrected, or discarded (#1725)
             [] Instance = "full"   -> {"e1", "e2", "k1", "k2"}
\* The author is a contractor guest only in the guest slice: the ended guest intake takes their queued work.
Guest == Instance = "guest"
\* In the resend slice e1 is an edit or a command. r1 is its author's correction, sent as a linked
\* resend; r2 corrects r1 when Hum refuses that too; x1 is the author's own discard of e1.
Edits == Changes \cap {"e1", "e2", "r1", "r2"}
Resends == Changes \cap {"r1", "r2"}
Discards == Changes \cap {"x1"}
Corrects(c) == CASE c = "r1" -> "e1" [] c = "r2" -> "r1" [] c = "x1" -> "e1" [] OTHER -> "none"
\* The refused change that Change.resends, or a discard's change_id, names.
Names(c) == IF Mutant = "auto_discard" /\ c \in Resends THEN "none" ELSE Corrects(c)
Choices == Changes \cap {"k1", "k2"}
Owner(c) == IF c \in {"e2", "k2"} THEN "d2" ELSE "d1"
Devices == {Owner(c) : c \in Changes}
\* The phones slice keeps access and roles still, to spend its states on faults.
AdminActs == Instance \notin {"phones", "resend"}
\* The chart slice leaves out role changes, app restarts, Undo, Reject, lost pulls and idle lane runs, to stay drawable.
Drawn == Instance = "chart"
Range(s) == {s[i] : i \in 1..Len(s)}

VARIABLES
  legacy,     \* a phone without an enqueue install, after a restore
  downloading, \* the restored copy still needs a complete initial pull
  gen,        \* person.access_generation
  ended,      \* person.access_ended_at is set
  session,    \* each phone's auth_session: "live" or "ended"
  role,       \* the author's roles allow the edit ("edit") or not ("none")
  resolvedBy, \* the choice that settled the clash, or "none"
  stored,     \* sync_change outcome per change_id: "none", "applied", "refused", "late"
  storedBy,   \* sync_change.device_id per change_id
  applied,    \* how many times Hum wrote the change into its record
  appliedAs,  \* the actor of that write: "P" (the author) or "S" (the reviewer)
  review,     \* review queue entry: "none", "open", "accept"/"reject" (Undo time), "accepted", "rejected"
  reqs,       \* push requests Hum received: device, batch, next index, "working"/"done"/"lost"/"failed"
  pushes,     \* requests started so far (the bound)
  signedIn,   \* the phone holds a session and its store is open
  meta,       \* sync_meta access: the generation the phone last pulled
  outbox,     \* the phone's outbox, in save order
  st,         \* outbox state per change: "none", "saved", "queued", "uploading", "sent", "local_refusal"
  rcpt,       \* the receipt the phone holds per change
  stamp,      \* Change.access, stamped when the change was saved
  sending,    \* DeviceStore.sending: changes out in an unanswered try
  answering,  \* the lane's last run heard from Hum
  heard,      \* Hum answered a batch in this push
  phase,      \* the lane: "idle", "push", "wait", "pull"
  waitReq,    \* the request the phone waits on
  pulled,     \* the phone's pulled copy holds the change's write
  discarded,  \* the author discarded the refused change (WO rule 21, #259)
  queuedAtEnd,      \* history: changes queued and unanswered when access ended
  storedWhileEnded, \* history: Hum stored a change for an ended session through a push or a discard
  closedBy,   \* the generation whose end closed each phone's session (0 while it was never closed)
  intake,     \* history: changes Hum kept through the ended guest intake (#177)
  intakeBad,  \* history: the intake kept one not queued before the end, or from an earlier end's session
  dropped,    \* refused changes the phone deleted, their answer heard (dropSettledRefusal)
  unlinked,   \* resends and discards Hum refused as naming nothing that waits (not_resendable)
  unheard,    \* history (resend slice): resends Hum had finished answering when the phone gave up on it
  replayed,   \* history (resend slice): <<request, resend>> Hum answered with the receipt it had stored
  asked       \* history: refused changes the author chose to discard, here or in Hum's own inbox

gi == <<closedBy, intake, intakeBad>>
hum == <<gen, ended, session, role, resolvedBy, queuedAtEnd, gi>>
rec == <<stored, storedBy, applied, appliedAs, review, storedWhileEnded, discarded>>
net == <<reqs, pushes>>
phone == <<signedIn, meta, outbox, st, rcpt, stamp, sending, answering, heard, phase, waitReq, pulled>>
fix == <<dropped, unlinked, replayed, unheard, asked>>
vars == <<legacy, downloading, hum, rec, net, phone, fix>>

Init ==
  /\ downloading = (Instance = "restore")
  /\ legacy \in IF downloading THEN BOOLEAN ELSE {FALSE}
  /\ gen = 0 /\ ended = FALSE /\ session = [d \in Devices |-> "live"]
  /\ role = "edit" /\ resolvedBy = "none" /\ queuedAtEnd = {}
  /\ stored = [c \in Changes |-> "none"] /\ storedBy = [c \in Changes |-> "none"]
  /\ applied = [c \in Changes |-> 0] /\ appliedAs = [c \in Changes |-> "none"]
  /\ review = [c \in Changes |-> "none"] /\ storedWhileEnded = FALSE
  /\ discarded = [c \in Changes |-> FALSE]
  /\ reqs = <<>> /\ pushes = 0
  /\ signedIn = [d \in Devices |-> Instance # "restore"] /\ meta = [d \in Devices |-> 0]
  /\ outbox = [d \in Devices |-> IF downloading THEN <<"e1">> ELSE <<>>]
  \* A refusal made after the export survives only on the phone.
  /\ st \in [Changes -> IF downloading THEN {"queued", "local_refusal"} ELSE {"none"}]
  /\ rcpt = [c \in Changes |-> IF st[c] = "local_refusal" THEN "refused" ELSE "none"]
  /\ stamp = [c \in Changes |-> 0]
  /\ sending = [d \in Devices |-> {}] /\ answering = [d \in Devices |-> TRUE]
  /\ heard = [d \in Devices |-> FALSE] /\ phase = [d \in Devices |-> "idle"]
  /\ waitReq = [d \in Devices |-> 0] /\ pulled = [c \in Changes |-> FALSE]
  /\ closedBy = [d \in Devices |-> 0] /\ intake = {} /\ intakeBad = FALSE
  /\ dropped = {} /\ unlinked = {} /\ replayed = {} /\ unheard = {} /\ asked = {}

(* --- What the code checks, with the mutant that removes each check --- *)

\* pushOne: the person row FOR SHARE, then the session row (sync.ts AccessEnded).
AccessGone(d) == (ended \/ session[d] # "live") /\ Mutant # "no_access_check"
\* pushOne: storedChange answers a change_id it already holds with its receipt.
Seen(c) == stored[c] # "none" /\ Mutant \notin {"no_dedupe", "no_dedupe_or_key"}
\* pushOne inserts sync_change, whose change_id is its primary key, in the same transaction.
KeyFree(c) == stored[c] = "none" \/ Mutant = "no_dedupe_or_key"
\* lateness / choiceIsLate: queuedBeforeAccessEnded compares Change.access.
Late(c) == stamp[c] # gen /\ Mutant # "ignore_stamp"
\* conflictCommand: SELECT ... FOR UPDATE, then settle refuses a resolved clash.
ClashOpen == resolvedBy = "none" \/ Mutant = "no_clash_lock"
\* discard: any author who still reaches the site, whatever their role (#259).
MayDiscard == role = "edit" \/ Mutant # "viewer_hides_refusal"

\* hum_refusal_target: the resends that answered a refusal, whatever Hum said to them.
Answers(t) == {c \in Resends : Names(c) = t /\ stored[c] # "none" /\ c \notin unlinked}
\* waitingRefusal: Hum refused it, and nothing has answered it.
Waiting(t) == stored[t] = "refused" /\ ~discarded[t] /\ Answers(t) = {}
\* decide: a resend is judged only while the refusal it names waits.
Linked(c) == IF Names(c) = "none" \/ Mutant = "resend_any" THEN TRUE ELSE Waiting(Names(c))
\* What shows and what is kept are apart. Hides is the screen alone; `dropped` is the outbox row
\* itself, which goes only in PushAnswered. settledRefusals: a queued answer hides the refusal it names; a refused discard shows it again.
Hides(x, c) ==
  /\ Names(x) = c /\ st[x] # "none"
  /\ x \in Discards => rcpt[x] # "refused"
  /\ x \in Resends => Mutant # "banner_stays"
\* DeviceStore.refusedChanges: what the author sees as Not applied.
ShownRefused(c) == rcpt[c] = "refused" /\ c \notin dropped /\ ~\E x \in Changes : Hides(x, c)

(* --- Hum: one pushOne transaction per change, in batch order --- *)

Working(r) == reqs[r].st = "working" /\ reqs[r].i <= Len(reqs[r].batch)
Cur(r) == reqs[r].batch[reqs[r].i]
Dev(r) == reqs[r].dev
Advance(r) == reqs' = [reqs EXCEPT ![r].i = @ + 1]
Store(r, outcome) ==
  /\ stored' = [stored EXCEPT ![Cur(r)] = outcome]
  /\ storedBy' = [storedBy EXCEPT ![Cur(r)] = Dev(r)]
  /\ storedWhileEnded' = (storedWhileEnded \/ ended \/ session[Dev(r)] # "live")
  /\ Advance(r)
\* The transaction gets as far as deciding the change.
Decides(r) == Working(r) /\ ~AccessGone(Dev(r)) /\ ~Seen(Cur(r)) /\ KeyFree(Cur(r))
Write(c) ==
  /\ applied' = [applied EXCEPT ![c] = @ + 1]
  /\ appliedAs' = [appliedAs EXCEPT ![c] = "P"]

HumSignsOutPush == \E r \in 1..Len(reqs) :
  /\ Working(r) /\ AccessGone(Dev(r))
  /\ reqs' = [reqs EXCEPT ![r].st = "lost"]
  /\ UNCHANGED <<hum, rec, pushes, phone>>

HumReplaysReceipt == \E r \in 1..Len(reqs) :
  /\ Working(r) /\ ~AccessGone(Dev(r)) /\ Seen(Cur(r))
  /\ Advance(r)
  /\ replayed' = IF Cur(r) \in Resends THEN replayed \cup {<<r, Cur(r)>>} ELSE replayed
  /\ UNCHANGED <<hum, rec, pushes, phone, dropped, unlinked, unheard, asked>>

\* Without the receipt check, a second copy fails the insert: the whole transaction rolls back and the push answers 500.
HumRollsBackDuplicate == \E r \in 1..Len(reqs) :
  /\ Working(r) /\ ~AccessGone(Dev(r)) /\ ~Seen(Cur(r)) /\ ~KeyFree(Cur(r))
  /\ reqs' = [reqs EXCEPT ![r].st = "failed"]
  /\ UNCHANGED <<hum, rec, pushes, phone>>

HumAppliesEdit == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Edits /\ Linked(c) /\ role = "edit" /\ ~Late(c)
  /\ Store(r, "applied") /\ Write(c)
  /\ UNCHANGED <<hum, review, discarded, pushes, phone>>

\* decide: the role check comes before lateness. In the resend slice Hum may also refuse what a
\* change holds, a component that has left the machine for one, however often it is corrected.
HumRefusesEdit == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Edits /\ Linked(c) /\ (role = "none" \/ Instance = "resend")
  /\ Store(r, "refused")
  /\ UNCHANGED <<hum, applied, appliedAs, review, discarded, pushes, phone>>

\* decide, discard: not_resendable, for a refusal already answered.
HumRefusesUnlinked == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Resends \cup Discards /\ ~Linked(c)
  /\ Store(r, "refused")
  /\ unlinked' = unlinked \cup {c}
  /\ UNCHANGED <<hum, applied, appliedAs, review, discarded, pushes, phone, dropped, replayed, unheard, asked>>

\* A discard queued on the phone reaches Hum: the refusal it names ends, written nowhere.
HumStoresDiscard == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Discards /\ Linked(c)
  /\ Store(r, "applied")
  /\ discarded' = [discarded EXCEPT ![Names(c)] = TRUE]
  /\ UNCHANGED <<hum, applied, appliedAs, review, pushes, phone, fix>>

\* routeToReview / routeLateChoice: one late entry, written nowhere else.
HumQueuesLateEntry == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r) /\ Late(c)
  /\ \/ c \in Edits /\ Linked(c) /\ role = "edit"
     \/ c \in Choices /\ ClashOpen
  /\ Store(r, "late")
  /\ review' = IF Mutant = "late_dropped" THEN review ELSE [review EXCEPT ![c] = "open"]
  /\ IF Mutant = "late_applied" THEN Write(c) ELSE UNCHANGED <<applied, appliedAs>>
  /\ UNCHANGED <<hum, discarded, pushes, phone>>

HumSettlesClash == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Choices /\ ~Late(c) /\ ClashOpen
  /\ Store(r, "applied") /\ Write(c)
  /\ resolvedBy' = c
  /\ UNCHANGED <<gen, ended, session, role, queuedAtEnd, gi, review, discarded, pushes, phone>>

HumRefusesSettledFirst == \E r \in 1..Len(reqs) :
  LET c == Cur(r) IN
  /\ Decides(r)
  /\ c \in Choices /\ ~ClashOpen
  /\ Store(r, "refused")
  /\ UNCHANGED <<hum, applied, appliedAs, review, discarded, pushes, phone>>

\* The author drops a change Hum refused: written nowhere, audited (sync.ts discard). One step,
\* with nothing on the phone: the choice made in Hum's own inbox. The resend slice's x1 is the
\* phone's discard, queued, sent, lost and replayed like any change.
HumDiscardsRefusal(c) ==
  LET d == Owner(c) IN
  /\ c \in Edits /\ rcpt[c] = "refused" /\ ~discarded[c]
  /\ signedIn[d] /\ ~AccessGone(d) /\ MayDiscard
  /\ Answers(c) = {}
  /\ (stored[c] = "refused" \/ (st[c] = "local_refusal" /\ Mutant # "requires_server_refusal"))
  /\ discarded' = [discarded EXCEPT ![c] = TRUE]
  /\ storedWhileEnded' = (storedWhileEnded \/ ended \/ session[d] # "live")
  /\ IF Mutant = "discard_applies_edit" THEN Write(c) ELSE UNCHANGED <<applied, appliedAs>>
  /\ asked' = asked \cup {c}
  /\ UNCHANGED <<hum, stored, storedBy, review, net, phone, dropped, unlinked, replayed, unheard>>

(* --- The ended guest intake (#177): POST /api/sync/ended-guest --- *)

\* hum_ended_guest_site: the session the end now in force closed.
ClosedByThisEnd(d) == session[d] = "ended" /\ (closedBy[d] = gen \/ Mutant = "intake_any_session")
\* pushEndedOne: Change.access older than the generation the end began. A phone
\* whose session this end closed only ever pulled older ones, so here it never
\* refuses; it guards a stamp the phone didn't get from Hum (endpoint test).
QueuedBeforeEnd(c) == stamp[c] < gen

\* sync.pushEndedOne, one transaction per change: a guest's unanswered queued
\* work becomes one late entry, written nowhere else (routeToReview). The
\* phone holds the change in its store; the answer may be lost.
HumKeepsForReview == \E c \in Edits :
  LET d == Owner(c) IN
  /\ Guest /\ ended /\ ClosedByThisEnd(d) /\ QueuedBeforeEnd(c)
  /\ st[c] \in {"saved", "queued", "uploading"} /\ stored[c] = "none"
  /\ stored' = [stored EXCEPT ![c] = "late"]
  /\ storedBy' = [storedBy EXCEPT ![c] = d]
  /\ review' = [review EXCEPT ![c] = "open"]
  /\ IF Mutant = "intake_applies" THEN Write(c) ELSE UNCHANGED <<applied, appliedAs>>
  /\ intake' = intake \cup {c}
  /\ intakeBad' = (intakeBad \/ closedBy[d] # gen \/ stamp[c] >= gen)
  /\ UNCHANGED <<gen, ended, session, role, resolvedBy, queuedAtEnd, closedBy,
                 storedWhileEnded, discarded, net, phone>>

\* keepForReview: applyReceipts takes the late receipt Hum gave or replays.
PhoneKeepsReviewReceipt == \E c \in Edits :
  /\ c \in intake /\ stored[c] = "late"
  /\ st[c] \in {"saved", "queued", "uploading"} /\ c \notin sending[Owner(c)]
  /\ st' = [st EXCEPT ![c] = "sent"]
  /\ rcpt' = [rcpt EXCEPT ![c] = "late"]
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, stamp, sending, answering, heard, phase, waitReq, pulled>>

HumAnswersPush == \E r \in 1..Len(reqs) :
  /\ reqs[r].st = "working" /\ reqs[r].i > Len(reqs[r].batch)
  /\ reqs' = [reqs EXCEPT ![r].st = "done"]
  /\ UNCHANGED <<hum, rec, pushes, phone>>

(* --- A Supervisor decides late entries; finalizeDue makes them final --- *)

Applies(c) == (c \in Edits /\ role = "edit") \/ (c \in Choices /\ ClashOpen)

ReviewerAccepts == \E c \in Changes :
  /\ review[c] = "open"
  /\ c \in Edits => role = "edit"
  /\ c \in Choices => resolvedBy = "none"
  /\ review' = [review EXCEPT ![c] = "accept"]
  /\ UNCHANGED <<hum, stored, storedBy, applied, appliedAs, storedWhileEnded, discarded, net, phone>>

ReviewerRejects == \E c \in Changes :
  /\ ~Drawn
  /\ review[c] = "open"
  /\ review' = [review EXCEPT ![c] = "reject"]
  /\ UNCHANGED <<hum, stored, storedBy, applied, appliedAs, storedWhileEnded, discarded, net, phone>>

ReviewerUndoes == \E c \in Changes :
  /\ ~Drawn
  /\ review[c] \in {"accept", "reject"}
  /\ review' = [review EXCEPT ![c] = "open"]
  /\ UNCHANGED <<hum, stored, storedBy, applied, appliedAs, storedWhileEnded, discarded, net, phone>>

\* applyDecision: applyAsAuthor or settleAsAuthor, as the author.
HumFinalizesAccept == \E c \in Changes :
  /\ review[c] = "accept" /\ Applies(c)
  /\ review' = [review EXCEPT ![c] = "accepted"]
  /\ applied' = [applied EXCEPT ![c] = @ + 1]
  /\ appliedAs' = [appliedAs EXCEPT ![c] = IF Mutant = "accept_as_reviewer" THEN "S" ELSE "P"]
  /\ resolvedBy' = IF c \in Choices THEN c ELSE resolvedBy
  /\ UNCHANGED <<gen, ended, session, role, queuedAtEnd, gi, stored, storedBy, storedWhileEnded, discarded, net, phone>>

\* reopenForLateEntry: the accepted change no longer applies.
HumReopensEntry == \E c \in Changes :
  /\ review[c] = "accept" /\ ~Applies(c)
  /\ review' = [review EXCEPT ![c] = "open"]
  /\ UNCHANGED <<hum, stored, storedBy, applied, appliedAs, storedWhileEnded, discarded, net, phone>>

HumFinalizesReject == \E c \in Changes :
  /\ review[c] = "reject"
  /\ review' = [review EXCEPT ![c] = "rejected"]
  /\ UNCHANGED <<hum, stored, storedBy, applied, appliedAs, storedWhileEnded, discarded, net, phone>>

(* --- An Admin ends or restores access, or changes roles (people.ts) --- *)

\* Any end of access, an Admin's or (for a guest) the end date or the last Close:
\* every live session ends, and that end is the one now in force (closedBy).
AdminEndsAccess ==
  /\ AdminActs /\ ~ended /\ gen < MaxGen
  /\ ended' = TRUE /\ gen' = gen + 1
  /\ session' = [d \in Devices |-> "ended"]
  /\ closedBy' = [d \in Devices |-> IF session[d] = "live" THEN gen + 1 ELSE closedBy[d]]
  /\ queuedAtEnd' = queuedAtEnd \cup
       {c \in Changes : st[c] \in {"saved", "queued", "uploading"} /\ stored[c] = "none"}
  /\ UNCHANGED <<role, resolvedBy, intake, intakeBad, rec, net, phone>>

AdminRestoresAccess ==
  /\ ended /\ ended' = FALSE
  /\ UNCHANGED <<gen, session, role, resolvedBy, queuedAtEnd, gi, rec, net, phone>>

\* Roles gate edits only here, so a slice with no edits keeps them still.
AdminChangesRole ==
  /\ AdminActs /\ Edits # {} /\ ~Drawn /\ ~Guest
  /\ role' = IF role = "edit" THEN "none" ELSE "edit"
  /\ UNCHANGED <<gen, ended, session, resolvedBy, queuedAtEnd, gi, rec, net, phone>>

(* --- The phone: DeviceStore, SyncEngine and the sync lane --- *)

Unsent(d) ==
  LET Test(c) == st[c] \notin {"sent", "local_refusal"} /\ c \notin sending[d] IN SelectSeq(outbox[d], Test)

\* DeviceStore.open: requeueInterruptedUploads; `sending` lives in memory.
Reopen(d) ==
  /\ st' = [c \in Changes |-> IF Owner(c) = d /\ st[c] = "uploading" THEN "queued" ELSE st[c]]
  /\ sending' = [sending EXCEPT ![d] = {}]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ waitReq' = [waitReq EXCEPT ![d] = 0]
  /\ heard' = [heard EXCEPT ![d] = FALSE]

\* DeviceStore.enqueue: saved_on_device, stamped with sync_meta access.
YouSave == \E c \in Changes :
  LET d == Owner(c) IN
  /\ st[c] = "none" /\ signedIn[d]
  \* resend, resendRefused, resendCommand, discard: refusedEntry must still hold it. The screens
  \* offer only a refusal that shows; a second answer from an old screen is Hum's to refuse.
  /\ IF Corrects(c) = "none" THEN TRUE ELSE rcpt[Corrects(c)] = "refused" /\ Corrects(c) \notin dropped
  /\ LET new == IF Mutant = "auto_discard" /\ c = "r1" THEN <<c, "x1">> ELSE <<c>> IN
     /\ st' = [x \in Changes |-> IF x \in Range(new) THEN "saved" ELSE st[x]]
     /\ stamp' = [x \in Changes |-> IF x \in Range(new) THEN meta[d] ELSE stamp[x]]
     /\ outbox' = [outbox EXCEPT ![d] = @ \o new]
  /\ asked' = IF c \in Discards THEN asked \cup {Corrects(c)} ELSE asked
  /\ dropped' = IF Mutant = "drop_when_queued" /\ c \in Resends THEN dropped \cup {Corrects(c)} ELSE dropped
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, rcpt, sending, answering, heard, phase, waitReq, pulled,
                 unlinked, replayed, unheard>>

\* lane queueSavedSoon -> DeviceStore.queueSaved, SAVED_MS after a save.
SavedTimerFires == \E d \in Devices :
  /\ \E c \in Changes : Owner(c) = d /\ st[c] = "saved"
  /\ st' = [c \in Changes |-> IF Owner(c) = d /\ st[c] = "saved" THEN "queued" ELSE st[c]]
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, rcpt, stamp, sending, answering, heard, phase, waitReq, pulled>>

LaneStarts == \E d \in Devices :
  /\ signedIn[d] /\ phase[d] = "idle"
  /\ Drawn => \/ Len(Unsent(d)) > 0 /\ pushes < MaxPushes
              \/ meta[d] # gen
              \/ \E c \in Changes : rcpt[c] = "applied" /\ ~pulled[c]
  /\ phase' = [phase EXCEPT ![d] = IF downloading /\ Mutant # "push_first" THEN "pull" ELSE "push"]
  /\ heard' = [heard EXCEPT ![d] = FALSE]
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, st, rcpt, stamp, sending, answering, waitReq, pulled>>

\* SyncEngine.push: oldestQueuedPerRecord, markUploading(shown), transport.push.
LaneSendsBatch == \E d \in Devices :
  LET b == Unsent(d)
      shown == IF Mutant = "uploading_before_answer" \/ heard[d] THEN {"saved", "queued"}
               ELSE IF answering[d] THEN {"queued"} ELSE {}
  IN
  /\ phase[d] = "push" /\ Len(b) > 0 /\ pushes < MaxPushes
  /\ st' = [c \in Changes |-> IF c \in Range(b) /\ st[c] \in shown THEN "uploading" ELSE st[c]]
  /\ sending' = [sending EXCEPT ![d] = @ \cup Range(b)]
  /\ reqs' = Append(reqs, [dev |-> d, batch |-> b, i |-> 1, old |-> legacy,
                           st |-> IF legacy /\ Mutant # "admit_legacy" THEN "upgrade" ELSE "working",
                           fromSaved |-> {c \in Range(b) : st[c] = "saved"}])
  /\ pushes' = pushes + 1
  /\ waitReq' = [waitReq EXCEPT ![d] = Len(reqs) + 1]
  /\ phase' = [phase EXCEPT ![d] = "wait"]
  /\ UNCHANGED <<hum, rec, signedIn, meta, outbox, rcpt, stamp, answering, heard, pulled>>

LaneEndsPush == \E d \in Devices :
  /\ phase[d] = "push" /\ Len(Unsent(d)) = 0
  /\ phase' = [phase EXCEPT ![d] = "pull"]
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, st, rcpt, stamp, sending, answering, heard, waitReq, pulled>>

\* applyReceipts, then markQueued for the batch. dropSettledRefusal: an answered resend, or a
\* discard Hum took, deletes the refusal it names.
PushAnswered == \E d \in Devices :
  LET r == waitReq[d] IN
  /\ phase[d] = "wait" /\ reqs[r].st = "done"
  /\ st' = [c \in Changes |-> IF c \in Range(reqs[r].batch) THEN "sent" ELSE st[c]]
  /\ rcpt' = [c \in Changes |-> IF c \in Range(reqs[r].batch) THEN stored[c] ELSE rcpt[c]]
  /\ sending' = [sending EXCEPT ![d] = @ \ Range(reqs[r].batch)]
  /\ heard' = [heard EXCEPT ![d] = TRUE]
  /\ phase' = [phase EXCEPT ![d] = "push"]
  /\ waitReq' = [waitReq EXCEPT ![d] = 0]
  /\ dropped' = dropped \cup {t \in Changes : \E x \in Range(reqs[r].batch) :
       /\ Names(x) = t
       /\ x \in Discards => stored[x] # "refused"
       /\ x \in Resends => Mutant # "banner_stays"}
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, stamp, answering, pulled, unlinked, replayed, unheard, asked>>

\* watchSession onLost: the lane retires, the app signs out and closes the store.
PushSignedOut == \E d \in Devices :
  /\ phase[d] = "wait" /\ reqs[waitReq[d]].st = "lost"
  /\ signedIn' = [signedIn EXCEPT ![d] = FALSE]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ waitReq' = [waitReq EXCEPT ![d] = 0]
  /\ UNCHANGED <<hum, rec, net, meta, outbox, st, rcpt, stamp, sending, answering, heard, pulled>>

\* The request or its answer is lost, or REQUEST_MS passes: markQueued.
PushGetsNoAnswer == \E d \in Devices :
  LET q == reqs[waitReq[d]] IN
  /\ phase[d] = "wait"
  /\ st' = [c \in Changes |->
              IF c \in Range(q.batch) /\ Mutant = "forget_unanswered" THEN "sent"
              ELSE IF c \in Range(q.batch) /\ st[c] = "uploading"
              THEN IF Mutant = "uploading_before_answer" /\ c \in q.fromSaved THEN "saved" ELSE "queued"
              ELSE st[c]]
  /\ sending' = [sending EXCEPT ![d] = @ \ Range(q.batch)]
  /\ answering' = [answering EXCEPT ![d] = FALSE]
  /\ heard' = [heard EXCEPT ![d] = FALSE]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ waitReq' = [waitReq EXCEPT ![d] = 0]
  /\ unheard' = IF q.st = "done" THEN unheard \cup (Range(q.batch) \cap Resends) ELSE unheard
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, rcpt, stamp, pulled, dropped, unlinked, replayed, asked>>

\* SyncEngine.pull: applyPull keeps the access generation and Hum's copies.
LanePulls == \E d \in Devices :
  /\ phase[d] = "pull" /\ ~ended /\ session[d] = "live"
  /\ meta' = [meta EXCEPT ![d] = gen]
  /\ pulled' = [c \in Changes |-> pulled[c] \/ applied[c] > 0]
  /\ answering' = [answering EXCEPT ![d] = TRUE]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ UNCHANGED <<hum, rec, net, signedIn, outbox, st, rcpt, stamp, sending, heard, waitReq>>

PullSignedOut == \E d \in Devices :
  /\ phase[d] = "pull" /\ (ended \/ session[d] # "live")
  /\ signedIn' = [signedIn EXCEPT ![d] = FALSE]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ UNCHANGED <<hum, rec, net, meta, outbox, st, rcpt, stamp, sending, answering, heard, waitReq, pulled>>

PullGetsNoAnswer == \E d \in Devices :
  /\ ~Drawn
  /\ phase[d] = "pull"
  /\ answering' = [answering EXCEPT ![d] = FALSE]
  /\ phase' = [phase EXCEPT ![d] = "idle"]
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, st, rcpt, stamp, sending, heard, waitReq, pulled>>

AppRestarts == \E d \in Devices :
  /\ ~Drawn
  /\ signedIn[d]
  /\ phase[d] = "wait" \/ (downloading /\ phase[d] = "pull") \/ \E c \in Changes : Owner(c) = d /\ st[c] = "uploading"
  /\ Reopen(d)
  /\ UNCHANGED <<hum, rec, net, signedIn, meta, outbox, rcpt, stamp, answering, pulled>>

\* Sign in again after a restore: a new session, the same store file.
YouSignIn == \E d \in Devices :
  /\ ~signedIn[d] /\ ~ended
  /\ session' = [session EXCEPT ![d] = "live"]
  /\ signedIn' = [signedIn EXCEPT ![d] = TRUE]
  /\ Reopen(d)
  /\ stamp' = IF Mutant = "restamp_note" THEN [c \in Changes |-> gen] ELSE stamp
  /\ UNCHANGED <<gen, ended, role, resolvedBy, queuedAtEnd, gi, rec, net, meta, outbox, rcpt, answering, pulled>>

NormalStep ==
  \/ SavedTimerFires \/ LaneStarts \/ LaneSendsBatch \/ LaneEndsPush
  \/ PushSignedOut
  \/ PullSignedOut \/ PullGetsNoAnswer \/ AppRestarts \/ YouSignIn
  \/ HumSignsOutPush \/ HumRollsBackDuplicate \/ HumAppliesEdit \/ HumRefusesEdit
  \/ HumQueuesLateEntry \/ HumSettlesClash \/ HumRefusesSettledFirst \/ HumAnswersPush
  \/ ReviewerAccepts \/ ReviewerRejects \/ ReviewerUndoes
  \/ HumFinalizesAccept \/ HumReopensEntry \/ HumFinalizesReject
  \/ AdminEndsAccess \/ AdminRestoresAccess \/ AdminChangesRole
  \/ HumKeepsForReview \/ PhoneKeepsReviewReceipt

\* The steps that move a refusal's own life on (#1725).
RefusalStep ==
  \/ YouSave \/ PushAnswered \/ PushGetsNoAnswer \/ HumReplaysReceipt \/ HumRefusesUnlinked \/ HumStoresDiscard
  \/ \E c \in Changes : HumDiscardsRefusal(c)

\* The complete download commits before the next push. A timeout or
\* restart leaves the durable marker alone. Collapse page boundaries.
Next ==
  \/ NormalStep /\ UNCHANGED <<legacy, downloading, fix>>
  \/ RefusalStep /\ UNCHANGED <<legacy, downloading>>
  \/ LanePulls /\ downloading' = FALSE /\ UNCHANGED <<legacy, fix>>
  \* App update preserves the store, including an unanswered batch.
  \/ legacy /\ phase["d1"] = "idle" /\ legacy' = FALSE
     /\ UNCHANGED <<downloading, hum, rec, net, phone, fix>>

\* A legacy request never reaches pushOne, even after a full redownload.
LegacyCannotWrite == \A r \in 1..Len(reqs) : reqs[r].old => reqs[r].i = 1
NeverUpdatedAndRetried ==
  ~(Instance = "restore" /\ Len(reqs) = 2 /\ reqs[1].st = "upgrade"
    /\ ~reqs[2].old /\ rcpt["e1"] = "applied")

DownloadBeforePush == downloading => pushes = 0
NeverDiscardedLocalRefusal ==
  ~(Instance = "restore" /\ ~downloading /\ stored["e1"] = "none" /\ discarded["e1"])
NeverResentAfterDownload == ~(Instance = "restore" /\ ~downloading /\ rcpt["e1"] = "applied")

Spec == Init /\ [][Next]_vars

(* --- The rules (issue #268) --- *)

\* Each change applies exactly once.
AppliedOnce == \A c \in Changes : applied[c] <= 1
\* ... and only through its receipt or an accepted late entry.
AppliedThroughReceiptOrReview ==
  \A c \in Changes : applied[c] > 0 => stored[c] = "applied" \/ review[c] = "accepted"
\* ... under its author.
AppliedUnderAuthor == \A c \in Changes : applied[c] > 0 => appliedAs[c] = "P"
\* The first choice to reach Hum stands: one choice settles the clash.
OneChoiceSettles == Cardinality({k \in Choices : applied[k] > 0}) <= 1
\* A phone whose access ended uploads nothing through a push or a discard.
EndedUploadsNothing == ~storedWhileEnded
\* The ended guest intake keeps only work queued before the end now in force,
\* from the session that end closed (#177); LateEntryKept keeps it unapplied.
EndedKeepsOnlyQueuedWork == ~intakeBad
\* A change queued before access ended never applies on arrival.
QueuedBeforeEndIsReviewed == \A c \in queuedAtEnd : stored[c] # "applied"
\* A late entry is never dropped, and never applied without a decision.
LateEntryKept ==
  \A c \in Changes : stored[c] = "late" =>
    /\ review[c] # "none"
    /\ (applied[c] > 0 => review[c] = "accepted")
\* The phone forgets no change before Hum stored it, and keeps Hum's receipt.
PhoneKeepsUntilStored ==
  \A c \in Changes : st[c] = "sent" => stored[c] # "none" /\ rcpt[c] = stored[c]

\* The author of a refused edit may discard it while they still have access, whatever their role (#259).
RefusalDiscardable ==
  \A c \in Edits :
    rcpt[c] = "refused" /\ ~discarded[c] /\ Answers(c) = {} /\ signedIn[Owner(c)]
      /\ ~ended /\ session[Owner(c)] = "live"
      => ENABLED HumDiscardsRefusal(c)
\* A discard writes nothing into the record.
DiscardWritesNothing == \A c \in Changes : discarded[c] => applied[c] = 0

\* Only its author's own choice discards a refused change (WO rule 21, #1725).
DiscardedOnlyWhenAsked == \A c \in Changes : discarded[c] => c \in asked
\* A refused change is never hidden: it shows, or its author chose to discard it, or a correction
\* that names it stands in its place, waiting, answered or shown as refused itself.
RefusalNeverLost ==
  \A c \in Edits : rcpt[c] = "refused" =>
    \/ ShownRefused(c)
    \/ c \in asked
    \/ \E x \in Resends : Names(x) = c /\ st[x] # "none"
\* The phone keeps a refused change until it hears Hum's own answer to what names it: a correction
\* queued, sent or stored with its reply lost is not one. A restart reads what is kept.
RefusalKeptUntilAnswered ==
  \A c \in dropped : \E x \in Changes :
    /\ Names(x) = c /\ st[x] = "sent" /\ stored[x] # "none" /\ rcpt[x] = stored[x]
    /\ x \in Discards => rcpt[x] = "applied"
\* Once Hum took a correction, the refusal it answers shows no more, after a restart too.
CorrectedNotShown ==
  \A x \in Resends : rcpt[x] \in {"applied", "late"} => ~ShownRefused(Corrects(x))
\* A refused change ends once: one correction, or one discard.
OneAnswerPerRefusal ==
  \A c \in Edits : Cardinality(Answers(c)) + (IF discarded[c] THEN 1 ELSE 0) <= 1

\* What the phone shows for one change (syncStateOf, awaitingCopy).
Shown(c) ==
  CASE st[c] = "none" -> "none"
    [] st[c] = "saved" -> "saved"
    [] st[c] = "queued" -> "queued"
    [] st[c] = "uploading" -> "uploading"
    [] rcpt[c] = "applied" /\ ~pulled[c] -> "uploading"
    [] OTHER -> "done"
Rank(s) == CASE s = "none" -> 0 [] s = "saved" -> 1 [] s = "queued" -> 2
             [] s = "uploading" -> 3 [] s = "done" -> 4

\* The sync state only moves forward; Queued work in an unanswered try may go Uploading -> Queued (#263).
StatusOnlyForward ==
  [][\A c \in Changes :
       \/ Rank(Shown(c)') >= Rank(Shown(c))
       \/ Shown(c) = "uploading" /\ Shown(c)' = "queued"]_vars
\* Once settled, the clash keeps its first choice.
SettledChoiceStays == [][resolvedBy # "none" => resolvedBy' = resolvedBy]_vars

(* --- Witnesses: each must be broken, or the rules above hold vacuously --- *)
NeverSynced == ~\E c \in Changes : st[c] = "sent" /\ pulled[c]
NeverRetriedAfterAnswerLost == ~\E c \in Changes : st[c] = "queued" /\ stored[c] = "applied"
NeverRestoredNoteAccepted == ~\E c \in queuedAtEnd :
  stored[c] = "late" /\ review[c] = "accepted" /\ applied[c] = 1
NeverQueuedAtEnd == queuedAtEnd = {}
NeverLateEntryAccepted == ~\E c \in Changes : stored[c] = "late" /\ review[c] = "accepted"
NeverEditRefused == ~\E c \in Edits : stored[c] = "refused"
NeverSettledFirst == ~\E k \in Choices : stored[k] = "refused"
NeverLateChoice == ~\E k \in Choices : stored[k] = "late"
NeverDiscardedAsViewer == ~\E c \in Edits : discarded[c] /\ role = "none"
\* r2 is taken after Hum refused e1 and r1.
NeverCorrectedTwice == ~(Instance = "resend" /\ rcpt["r2"] = "applied")
\* Hum refused the correction, its answer was lost, and the phone still holds both.
NeverRefusedAgainUnheard == ~(Instance = "resend" /\ stored["r1"] = "refused"
  /\ st["r1"] = "queued" /\ "r1" \in unheard /\ "e1" \notin dropped)
\* ... then the same correction is sent again and Hum replays its answer.
NeverRefusedAgainReplayed == ~(Instance = "resend" /\ ShownRefused("r1") /\ "r1" \notin unlinked
  /\ \E last \in 1..Len(reqs) :
       \* An earlier request had stored the refusal and answered; that reply was lost, and the
       \* request the phone heard replayed the stored receipt.
       /\ "r1" \in unheard
       /\ <<last, "r1">> \in replayed
       /\ \A r \in (last + 1)..Len(reqs) : "r1" \notin Range(reqs[r].batch))
\* The phone's correction finds the refusal discarded in Hum's own inbox.
NeverCorrectedAfterDiscard == ~(Instance = "resend" /\ "r1" \in unlinked /\ rcpt["r1"] = "refused")
NeverDiscardedFromPhone == ~(Instance = "resend" /\ rcpt["x1"] = "applied" /\ "e1" \in dropped)
NeverKeptForReview == intake = {}
NeverKeptAfterSecondEnd == ~\E c \in intake : gen = 2 /\ review[c] = "accepted"
=============================================================================
