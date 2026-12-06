------------------------------ MODULE HumMedia ------------------------------
(***************************************************************************)
(* A work order's file and the Missing mark (WO rule 20, #160, #278). A    *)
(* phone uploads one file's parts, resumably, over a network that drops    *)
(* requests and answers, and may be lost for good. Hum verifies the file   *)
(* on its last part. Close waits for every live file to be verified or     *)
(* marked Missing by a Supervisor, Manager or Admin. A file that arrives   *)
(* after the mark attaches, clears the mark, and leaves the status alone.  *)
(*                                                                         *)
(* One action is one database transaction on Hum or one phone step.        *)
(* SKILL.md's coverage table names the code behind each action.            *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
  Parts,  \* how many parts the file has
  Mutant  \* "none", or a broken variant that must break a rule (scripts/check.mjs)

VARIABLES
  status,     \* the work order: "open" or "closed"
  held,       \* parts Hum holds; the file is verified when it holds all of them
  missing,    \* the Missing mark is on the file
  markedBy,   \* who marked it: "none", "lead" (Supervisor, Manager, Admin) or "tech"
  fileKept,   \* the file's media row is still there
  audit,      \* audit entries for the file and its work order, in order
  ended,      \* the uploader's access ended
  session,    \* the phone's session: "live" or "ended"
  signedIn,   \* the phone holds a session
  lost,       \* the phone is lost or broken for good
  acked,      \* parts the phone knows Hum holds
  inflight,   \* the part in an unanswered request, or 0
  answer,     \* Hum's answer to it on the wire: "none", "ok", "signed_out"
  closedUnsettled, \* history: a Close went through while the file was neither verified nor marked
  arrivalRefused,  \* history: Hum refused the file's last part
  partWhileEnded   \* history: Hum stored a part for an ended session

vars == <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
          lost, acked, inflight, answer, closedUnsettled, arrivalRefused, partWhileEnded>>

Verified == held = Parts
Count(kind) == Len(SelectSeq(audit, LAMBDA e : e = kind))

Init ==
  /\ status = "open" /\ held = 0 /\ missing = FALSE /\ markedBy = "none"
  /\ fileKept = TRUE /\ audit = <<>> /\ ended = FALSE /\ session = "live"
  /\ signedIn = TRUE /\ lost = FALSE /\ acked = 0 /\ inflight = 0 /\ answer = "none"
  /\ closedUnsettled = FALSE /\ arrivalRefused = FALSE /\ partWhileEnded = FALSE

(* --- The phone's uploader --- *)

PhoneSendsPart ==
  /\ ~lost /\ signedIn /\ inflight = 0 /\ acked < Parts
  /\ inflight' = acked + 1 /\ answer' = "none"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, acked, closedUnsettled, arrivalRefused, partWhileEnded>>

PhoneGetsAnswer ==
  /\ inflight > 0 /\ answer = "ok"
  /\ acked' = inflight /\ inflight' = 0 /\ answer' = "none"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, closedUnsettled, arrivalRefused, partWhileEnded>>

PhoneSignedOut ==
  /\ inflight > 0 /\ answer = "signed_out"
  /\ signedIn' = FALSE /\ inflight' = 0 /\ answer' = "none"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session,
                 lost, acked, closedUnsettled, arrivalRefused, partWhileEnded>>

\* The request or its answer is lost; the next try asks Hum what it holds and resumes.
PhoneGetsNoAnswer ==
  /\ inflight > 0
  /\ inflight' = 0 /\ answer' = "none" /\ acked' = held
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, closedUnsettled, arrivalRefused, partWhileEnded>>

PhoneIsLost ==
  /\ ~lost /\ held < Parts
  /\ lost' = TRUE /\ inflight' = 0 /\ answer' = "none"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 acked, closedUnsettled, arrivalRefused, partWhileEnded>>

YouSignIn ==
  /\ ~signedIn /\ ~lost /\ ~ended
  /\ signedIn' = TRUE /\ session' = "live" /\ acked' = held
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, lost, inflight,
                 answer, closedUnsettled, arrivalRefused, partWhileEnded>>

(* --- Hum: PUT /api/media/:id/parts/:index --- *)

AccessGone == (ended \/ session # "live") /\ Mutant # "no_access_check"

HumRefusesSession ==
  /\ inflight > 0 /\ answer = "none" /\ AccessGone
  /\ answer' = "signed_out"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, acked, inflight, closedUnsettled, arrivalRefused, partWhileEnded>>

\* An earlier part: stored once, a repeat changes nothing.
HumStoresPart ==
  /\ inflight > 0 /\ inflight < Parts /\ answer = "none" /\ ~AccessGone
  /\ held' = IF inflight > held THEN inflight ELSE held
  /\ answer' = "ok"
  /\ partWhileEnded' = (partWhileEnded \/ ended \/ session # "live")
  /\ UNCHANGED <<status, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, acked, inflight, closedUnsettled, arrivalRefused>>

\* The last part verifies the file. After a Missing mark it attaches and clears the mark;
\* the work order's status stays as it is, Closed included (WO rule 20).
HumVerifiesFile ==
  /\ inflight = Parts /\ answer = "none" /\ ~AccessGone
  /\ ~(Mutant = "refuse_late_file" /\ status = "closed")
  /\ held' = Parts /\ answer' = "ok"
  /\ partWhileEnded' = (partWhileEnded \/ ended \/ session # "live")
  /\ IF missing /\ held < Parts /\ Mutant # "keep_mark"
     THEN missing' = FALSE /\ audit' = Append(audit, "cleared")
     ELSE UNCHANGED <<missing, audit>>
  /\ status' = IF Mutant = "reopen_on_arrival" /\ held < Parts THEN "open" ELSE status
  /\ UNCHANGED <<markedBy, fileKept, ended, session, signedIn, lost, acked, inflight,
                 closedUnsettled, arrivalRefused>>

\* What #277 does now: a file part for a Closed work order is refused (work_order_locked).
HumRefusesLateFile ==
  /\ inflight = Parts /\ answer = "none" /\ ~AccessGone
  /\ Mutant = "refuse_late_file" /\ status = "closed"
  /\ arrivalRefused' = TRUE /\ answer' = "ok"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, ended, session, signedIn,
                 lost, acked, inflight, closedUnsettled, partWhileEnded>>

(* --- People at the site --- *)

MayMark(who) == who = "lead" \/ Mutant = "any_role_marks"

\* Mark Missing with a reason: audited, nothing deleted.
SomeoneMarksMissing == \E who \in {"lead", "tech"} :
  /\ MayMark(who) /\ ~Verified /\ ~missing /\ status = "open"
  /\ missing' = TRUE /\ markedBy' = who
  /\ audit' = IF Mutant = "mark_unaudited" THEN audit ELSE Append(audit, "marked")
  /\ fileKept' = (Mutant # "mark_deletes")
  /\ UNCHANGED <<status, held, ended, session, signedIn, lost, acked, inflight, answer,
                 closedUnsettled, arrivalRefused, partWhileEnded>>

\* applyWorkOrderCommand's Close gate and the work_order_media_uploading trigger.
SupervisorCloses ==
  /\ status = "open"
  /\ Verified \/ missing \/ Mutant = "close_while_uploading"
  /\ status' = "closed" /\ audit' = Append(audit, "closed")
  /\ closedUnsettled' = (closedUnsettled \/ ~(Verified \/ missing))
  /\ UNCHANGED <<held, missing, markedBy, fileKept, ended, session, signedIn, lost, acked,
                 inflight, answer, arrivalRefused, partWhileEnded>>

AdminEndsAccess ==
  /\ ~ended /\ ended' = TRUE /\ session' = "ended"
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, signedIn, lost, acked,
                 inflight, answer, closedUnsettled, arrivalRefused, partWhileEnded>>

AdminRestoresAccess ==
  /\ ended /\ ended' = FALSE
  /\ UNCHANGED <<status, held, missing, markedBy, fileKept, audit, session, signedIn, lost,
                 acked, inflight, answer, closedUnsettled, arrivalRefused, partWhileEnded>>

Next ==
  \/ PhoneSendsPart \/ PhoneGetsAnswer \/ PhoneSignedOut \/ PhoneGetsNoAnswer
  \/ PhoneIsLost \/ YouSignIn
  \/ HumRefusesSession \/ HumStoresPart \/ HumVerifiesFile \/ HumRefusesLateFile
  \/ SomeoneMarksMissing \/ SupervisorCloses \/ AdminEndsAccess \/ AdminRestoresAccess

Spec == Init /\ [][Next]_vars

(* --- The rules (WO rule 20) --- *)

\* Close waits until the file is verified or marked Missing.
NoCloseWhileUploading == ~closedUnsettled
\* Only a Supervisor, Manager or Admin marks a file Missing.
OnlyLeadsMark == markedBy \in {"none", "lead"}
\* The mark deletes nothing.
FileKept == fileKept
\* The mark is on exactly when the audit trail shows more marks than clears.
MarkAudited == missing <=> Count("marked") > Count("cleared")
\* A file that arrives clears its mark.
ArrivalClearsMark == Verified => ~missing
\* A file that arrives late attaches, even on a Closed work order.
LateFileAttaches == ~arrivalRefused
\* A phone whose access ended uploads no part.
EndedUploadsNoPart == ~partWhileEnded
\* The file's arrival never changes the work order's status.
ArrivalKeepsStatus == [][~Verified /\ Verified' => status' = status]_vars

(* --- Witnesses: each must be broken, or the rules above hold vacuously --- *)
NeverClosedWhileMissing == ~(status = "closed" /\ missing)
NeverClearedAfterClose == ~(status = "closed" /\ Count("cleared") > 0 /\ Count("marked") > 0)
NeverLostForGood == ~(lost /\ missing /\ status = "closed")
=============================================================================
