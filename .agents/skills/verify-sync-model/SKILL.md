---
name: verify-sync-model
description: "Model-check Hum's offline sync with TLA+ (TLC): each change applies once under its author, the first clash choice to reach Hum stands, a phone whose access ended uploads nothing but a guest's queued work kept for review, a refused change's author can always discard it, a restored person's queue goes to the Review queue, late entries are never dropped or applied silently, the phone's sync state only moves forward, a work order's files with the Missing mark (WO rule 20), and a PM's schedule (#516): one open work order, one outcome per cycle and per due point, never behind, fixed catch-up, paused over switched off over overdue, and paused or switched-off cycles left out of compliance. Use when a PR touches the covered sync code or carries the formal-model label, when a sync bug needs every interleaving checked, and at each milestone end."
---

# Verify the sync model

`model/HumSync.tla` is a TLA+ model of Hum's offline sync: phones that queue changes and push them over a network that drops requests and answers, Hum's `pushOne` transactions, an Admin ending and restoring access or changing roles, and a Supervisor deciding late entries. `model/HumMedia.tla` models one work order file: resumable part uploads, a phone lost for good, the Missing mark, Complete, Close (by a Supervisor, or by Hum when the work type closes automatically, WO rule 10) and a late arrival (WO rule 20). `model/HumPm.tla` models one PM's schedule (#516) as `packages/session/src/pm-schedule.ts` works it out: an asset PM or a two-asset route, fixed or floating, on a time trigger, with days passing, Complete, Skip by a person or as asset not in service, assets paused, returned and Retired, and the PM switched off and on. TLC checks every order of those steps within the bounds below. Paths are relative to this skill's folder unless they start with `apps/` or `packages/`.

## When a change needs it

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main
```

It lists the covered files the branch changed. Rerun the model when it lists any, or when the PR carries the `formal-model` label. Read the diff against the coverage table below. A change that alters what a modelled step does needs the model updated in the same PR (see "Change the model"). A change elsewhere in a covered file needs only the rerun.

## Run it

Needs Java 11 or later (`JAVA` to pick one). The script downloads TLC 1.7.4 once into `<repo>/.hum/tools/` and checks its SHA-256.

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs              # the rules on six slices, about 5 minutes
node .agents/skills/verify-sync-model/scripts/check.mjs --mutants    # each broken variant must break its rule, under a minute
node .agents/skills/verify-sync-model/scripts/check.mjs --witnesses  # the model reaches each case the rules guard, under a minute
```

Exit 0 means every slice passed, every mutant was caught and every witness was reached. `--out DIR` keeps TLC's output (`<slice>/tlc.out`). Post the three summaries on the PR. `--instance full` runs all four changes on two phones at once; it takes hours, so run it only for a sync redesign.

| Slice | Changes | What moves | Bounds |
| --- | --- | --- | --- |
| `phones` | edits e1 on phone d1, e2 on phone d2 | saves, the 4-second Saved timer, batches, lost requests and answers, timeouts, app restarts, replays | 3 pushes, access and roles still |
| `access` | edit e1 and clash choice k1 on d1 | the above, plus access ends once and is restored, roles change, sign-in again, review accept, reject, Undo, finalize, the author discards a refused edit | 3 pushes |
| `clash` | choice k1 on d1, choice k2 on d2, one clash | the above with two phones choosing | 2 pushes |
| `guest` | edit e1 on d1, by a contractor guest (#177) | the `access` steps without role changes, access ending up to twice, and the ended guest intake keeping queued work for review | 2 pushes, 2 ends |
| `media` (`HumMedia.tla`) | one file in 2 parts on one work order | parts sent, stored, lost and resumed, the phone lost for good, access ends and returns, Missing mark by a lead or a technician, Complete, Close by a Supervisor or automatically, late arrival | none needed (396 states) |
| `pm` (`HumPm.tla`) | one PM: an asset PM on a1 or a route over a1 and a2, fixed or floating, every 3 days with 1 day's lead, set up on day 0 from a start of day 0, day -4 (off the grid) or day -6 (due on day 0) | a day passing, Complete, Skip (by a person or as asset not in service), each asset paused, returned or Retired, switch off and on | days 0 to 7, cycles up to 4 (about 245,000 distinct states, under a minute) |

## The rules

| Rule (in `HumSync.tla`) | In plain words | Mutant that breaks it |
| --- | --- | --- |
| `AppliedOnce` | Hum writes each change into its record at most once. | `no_dedupe` |
| `AppliedThroughReceiptOrReview` | A change is written only on arrival or by an accepted late entry. | `late_applied` |
| `AppliedUnderAuthor` | Every write of a change is made as its author. | `accept_as_reviewer` |
| `OneChoiceSettles`, `SettledChoiceStays` | One choice settles a clash, and it stays settled. | `no_clash_lock` |
| `EndedUploadsNothing` | Hum stores nothing from a session whose access ended through a push or a discard. (Before #177: "Hum stores nothing from a session whose access ended". The ended guest intake is the one other way in, and it is held by the next rule and `LateEntryKept`.) | `no_access_check`, `guest_no_access_check` |
| `EndedKeepsOnlyQueuedWork` | The ended guest intake keeps only work queued before the end now in force, from the session that end closed, and only as a late entry (#177). | `intake_any_session`; `intake_applies` breaks `AppliedThroughReceiptOrReview` |
| `QueuedBeforeEndIsReviewed` | A change queued before access ended never applies on arrival. | `ignore_stamp` |
| `LateEntryKept` | A late entry stays in the review queue and applies only when accepted. | `late_dropped` |
| `PhoneKeepsUntilStored` | The phone keeps a change until Hum stored it, with Hum's receipt. | `forget_unanswered` |
| `RefusalDiscardable` | The author of a refused edit may discard it while they still have access, whatever their role now (#259). | `viewer_hides_refusal` |
| `DiscardWritesNothing` | A discard writes nothing into the record. | `discard_applies_edit` |
| `StatusOnlyForward` | Saved on device, Queued, Uploading, Synced, never back; Uploading to Queued only when a try gets no answer (#263). | `uploading_before_answer` |
| `NoCloseWhileUploading` (media) | Close, a Supervisor's or Hum's automatic one, waits until every file is verified or marked Missing. | `close_while_uploading`, `auto_close_while_uploading` |
| `OnlyLeadsMark` (media) | Only a Supervisor, Manager or Admin marks a file Missing. | `any_role_marks` |
| `FileKept` (media) | The Missing mark deletes nothing. | `mark_deletes` |
| `MarkAudited` (media) | The mark is on exactly when the audit trail shows more marks than clears. | `mark_unaudited` |
| `ArrivalClearsMark` (media) | A file that arrives clears its Missing mark. | `keep_mark` |
| `LateFileAttaches` (media) | A file that arrives after Close attaches. | `refuse_late_file` |
| `ArrivalKeepsStatus` (media) | A file's arrival never reopens the work order; it changes the status only to close Complete work whose type closes automatically. | `reopen_on_arrival` |
| `EndedUploadsNoPart` (media) | Hum stores no part from a session whose access ended. | `media_no_access_check` |

| Rule (in `HumPm.tla`) | In plain words | Mutant that breaks it |
| --- | --- | --- |
| `OneOpenWorkOrder` | A PM has at most one open work order, and never makes a second for a cycle (PM rule 5). | `second_wo` |
| `OffMakesNoWorkOrder` | A paused or switched-off PM makes no work order (PM rule 9). | `off_makes_wo` |
| `OneOutcomePerCycle` | Every cycle ends in exactly one outcome: none scored twice, none lost. | `skip_keeps_wo`, `catch_up_reuses_cycle` |
| `WorkOrderCycleScoredWithIt` | A cycle that had a work order is scored with it, and one without is never scored as having one. | `catch_up_reuses_cycle` (with `OneOutcomePerCycle`) |
| `NeverBehind` | No work order is made for a due point already passed, at set-up or after; with none open the next due point is ahead (PM rule 3). | `no_roll_forward`, `off_no_advance` |
| `DueEndsOneCycle` | No due point ever ends two cycles (a998b95, #567): a floating PM back in service never pulls back a due point a skip-ahead moved past. | `skip_floating_from_day`, `resume_undoes_skip` |
| `FixedGridOnce` | A fixed PM records every grid point it passes once, the open work order's own included: no gaps, no doubles, nothing off the grid (PM rules 3, 5). | `no_catch_up`, `complete_one_step` |
| `PausedWinsOverOverdue` | A due point passing while the asset is paused is paused, never overdue (PM rule 9). | `paused_overdue` |
| `PausedWinsOverSwitchedOff` | Paused wins over switched off, for the cycle and for each route checkpoint (#520, a998b95). | `switched_off_beats_paused`, `old_route_outcomes` |
| `OffNeverOverdue` | A due point passing while switched off is switched off, never overdue. | `off_overdue` |
| `FloatingQuietWhileOpen` | A floating PM records nothing while its work order is open (PM rule 5). | `floating_catch_up` |
| `OffLeftOutOfCompliance` | Paused and switched-off cycles, cycles cancelled as paused, skips as asset not in service while paused, and checkpoints on a paused asset are left out of compliance's `due`; everything else is in it (PM rule 7). | `compliance_counts_paused`, `skip_not_in_service_counts` |
| `EndedHasNoWorkOrder` | A PM ends, its asset or every route asset Retired, with its work order cancelled (PM rule 9). | `retire_keeps_wo` |

The PM mutants are keyed `pm_<name>` in `MUTANTS`. `old_route_outcomes` is the code before a998b95, which recorded a paused route checkpoint as switched off when the PM was switched off, and `no_roll_forward` is `startPm` before it, which kept a start point in the past. The PM witnesses: each of the seven outcomes, two overdue due points, a route cancelled as paused, an asset PM and a route ended by Retired, a work order after a pause, a set-up due on day 0 and `NeverResumedAfterPausedSkip`, a floating PM skipped as paused and then back in service. `resume_undoes_skip` is `resume` before #567, which restarted from the return day after that skip and brought back a due point already ended.

`OneChoiceSettles` catches `no_clash_lock` first; `SettledChoiceStays` guards the same code. Removing only the receipt check in `pushOne` breaks no rule: the `sync_change` primary key rolls the second copy back (`HumRollsBackDuplicate`), so `no_dedupe_or_key` removes both.

## Read a failure

Read every TLC result with the pstack `statechart` skill, run on `model/HumSync.tla` with a config from `--out`. It gives each broken rule's shortest path as numbered steps. Then decide which side is wrong:

1. Replay the path against the code, one step per action, with the server sync harness (`apps/server/test/sync-harness.ts`; the `sync-hostile*` tests show phones, faults and restarts) or a device store test (`packages/sync/test/`).
2. If the code does the same, it is a bug. Leave the rule as it is. File an issue with the rule, its sentence above, the numbered path and the replay, and label it `formal-model`.
3. If the code does not do the same, the model is wrong. Fix the action to match the coverage table's code and rerun all three commands.

Never weaken a rule or add a guard to the model to make a run pass.

## Change the model

When a PR changes what a covered step does on purpose:

1. Change the matching action in `HumSync.tla`. One action is one database transaction on Hum or one store write on the phone.
2. Add a rule for a new promise, and a mutant in `scripts/check.mjs` (`MUTANTS`) that breaks it. Add a witness (`WITNESSES`) for a new case.
3. Run the rules, `--mutants` and `--witnesses`. All three must exit 0.
4. Regenerate the chart (below) when a step the person sees changed.
5. Update the coverage table and move the sync commit to the PR's head once the model describes the code there.

## Coverage

Sync commit: `a8eea0baf433d2f2be5c0ffdc5898208c2edbea6`. `HumSync.tla` was last confirmed to describe the code below at this commit. `--touches <sync commit>` lists what changed since.

| Model action | Code |
| --- | --- |
| `YouSave` | `DeviceStore.enqueue` and `access()` in `packages/sync/src/device/store.ts` (saved_on_device, stamped `Change.access`) |
| `SavedTimerFires` | `queueSavedSoon` in `apps/mobile/src/sync/lane.ts`, `DeviceStore.queueSaved` |
| `LaneStarts`, `LaneEndsPush` | `run` in `lane.ts`, `SyncEngine.push` in `packages/sync/src/device/engine.ts` |
| `LaneSendsBatch` | `SyncEngine.push` (`shown`), `DeviceStore.oldestQueuedPerRecord`, `markUploading` |
| `PushAnswered` | `DeviceStore.applyReceipts`, then `markQueued` |
| `PushGetsNoAnswer` | the `REQUEST_MS` deadline in `lane.ts` `guard`, `SyncEngine.push` catch, `markQueued` |
| `PushSignedOut`, `PullSignedOut` | `watchSession` in `apps/mobile/src/sync/person-store.ts`; the store effect in `apps/mobile/src/SignedIn.tsx` retires the lane and closes the store |
| `LanePulls`, `PullGetsNoAnswer` | `SyncEngine.pull`, `DeviceStore.applyPull` (`sync_meta` access, pulled copies); `awaitingCopy` in `toEntry` |
| `AppRestarts`, `YouSignIn` | `DeviceStore.open` (`requeueInterruptedUploads`; `sending` is in memory); `SignedIn.tsx` reopens the store per token |
| `HumSignsOutPush` | `pushOne` in `apps/server/src/sync.ts`: person row `FOR SHARE`, session row, `AccessEnded` |
| `HumReplaysReceipt` | `pushOne`: `lockChange`, `storedChange` |
| `HumAppliesEdit`, `HumRefusesEdit` | `decide` (role check before `lateness`), `apply`; an add-only checklist result or sign-off (#171) is one insert under its client id in `checklistEntry` (`applyChecklistResult`/`applyChecklistSignoff` in `apps/server/src/checklists.ts`), the same receipt as any create; an other cost (#416) follows the same add-only create and receipt in `otherCostEntry` (`applyOtherCost` in `apps/server/src/other-cost.ts`); a work order create also runs `workOrderCreateAction` as its author |
| `HumDiscardsRefusal` | `discard` and `waitingRefusal` in `sync.ts` (no role check); the author's own refusals in `list` (`apps/server/src/conflicts.ts`), `inboxOf` (`apps/mobile/src/inbox/model.ts`, `discardOnly`) for the Viewer exception, and the Requester’s own request |
| `HumQueuesLateEntry` | `lateness` (including a checklist result after the sign-off, `signed_off`), `queuedBeforeAccessEnded`, `routeToReview`; `choiceIsLate`, `routeLateChoice` |
| `HumSettlesClash`, `HumRefusesSettledFirst` | `conflictCommand` (`sync_conflict` `FOR UPDATE`), `settle`, `settleWith` |
| `ReviewerAccepts`, `ReviewerRejects`, `ReviewerUndoes` | `review`, `undoReview` |
| `HumFinalizesAccept`, `HumReopensEntry`, `HumFinalizesReject` | `finalize`, `applyDecision`, `applyAsAuthor`, `settleAsAuthor`, `reopenForLateEntry` |
| `AdminEndsAccess`, `AdminRestoresAccess`, `AdminChangesRole` | `endAccess` (generation + 1, every session ended), `restore`, `changeRoles` in `apps/server/src/people.ts`; for a guest also `hum_end_guest_access` (`0052_contractor_guests.sql`). `closedBy` is the end that closed each session |
| `HumKeepsForReview` | `POST /api/sync/ended-guest` (`apps/server/src/app.ts`), `auth.endedGuest` (`apps/server/src/auth.ts`), `pushEndedGuest`, `pushEndedOne` and `endedGuestMay` in `sync.ts`, `hum_ended_guest_site` (`0053_late_work_order_entries.sql`): the session the end now in force closed, a guest's work still assigned at their site, `Change.access` older than the generation, then `routeToReview` |
| `PhoneKeepsReviewReceipt` | `keepForReview` (`packages/sync/src/device/engine.ts`), `DeviceStore.unansweredChanges`, `applyReceipts`; called from `SignedIn.tsx` when the session check answers `guest_access_ended` |
| `HumRollsBackDuplicate` | `sync_change.change_id` is the primary key (`packages/db/migrations/0002_sync.sql`); `pushOne` inserts it in the change's transaction |

`HumMedia.tla` describes WO rule 20 as implemented in #160 (PR #277: `media` and `media_part` in `0021_media.sql`, `PUT /api/media/:id/parts/:index` and the Close gate in `apps/server/src/media.ts` and `applyWorkOrderCommand`, the phone uploader in `apps/mobile/src/work-orders/media.ts`) and #278 (PR #285: `0022_media_missing.sql`, `POST /api/media/:id/missing`, and bytes for an already attached Missing file arriving after Close). New attachment metadata after Close or Cancel follows the late-entry model and #177 integration tests.

| Model action | Code |
| --- | --- |
| `PhoneSendsPart`, `PhoneGetsAnswer`, `PhoneGetsNoAnswer` | the phone uploader (`apps/mobile/src/work-orders/media.ts`), which resumes from the parts Hum holds |
| `HumStoresPart`, `HumVerifiesFile` | `PUT /api/media/:id/parts/:index` in `apps/server/src/media.ts` (idempotent; the last part checks the digest, stamps `verified_at`, and clears any Missing mark in the same audited update); an already attached Missing file accepts bytes after Close without reopening the work order |
| `TechCompletes` | the move to Complete in `applyWorkOrderCommand` (`apps/server/src/work-orders.ts`), then `closeIfAutomatic` (`apps/server/src/close-out.ts`, #162) in the same transaction; `HumVerifiesFile` and `SomeoneMarksMissing` end with it too |
| `SupervisorCloses` | `applyWorkOrderCommand`'s Close gate (`apps/server/src/work-orders.ts`) and the `hum_b_work_order_media_gate` trigger (`0022_media_missing.sql`), waiting only for live files neither verified nor Missing |
| `SomeoneMarksMissing` | `POST /api/media/:id/missing` (`markMissing` in `apps/server/src/media.ts`, `mayMarkMediaMissing` in `apps/server/src/permissions.ts`) and `hum_media_rules` (`packages/db/migrations/0022_media_missing.sql`) |

`HumPm.tla` describes `packages/session/src/pm-schedule.ts` at `76fa8a50cce88cebb0222e7110c2c7fcc5723dc1` (#516). Each action is one `stepPm` call, on the PM's current day (`advanceTo` evaluates every day between, so a later event is `Tick`s and then the event).

| Model action | Code |
| --- | --- |
| `Init` | `startPm`, `firstDue`, then `evaluate` |
| `Tick` | `advanceTo`, `evaluate` (fixed catch-up, the off loop and `advanceAfterOff`, `createWorkOrder` at the lead point) |
| `Complete` | `complete`, `score`, `advanceAfterCompletion` (`stepAhead`) |
| `Skip` | `skip`, `advanceAfterSkip` |
| `SetAsset` | `assetState`, `cancelAsPaused`, `cancelRouteAsPaused`, `resume` |
| `SwitchOff`, `SwitchOn` | `switchOff`, `switchOn`, `resume` |
| the records' outcomes | `offOutcome`, `routeOutcomes`, `record`; compliance's `due` is `pmCompliance` |

## Scope

Verified: the rules above, for every order of the listed steps, within each slice's bounds. A run of `clash` at 3 pushes reached 28 million distinct states, and `full` 31 million, with no rule broken before they stopped. Neither finished. Left out, so a pass says nothing about them: the Undo of a clash choice and Undo holds, corrected resends, a discard lost or sent again (the model applies it as one step on Hum) and discards of choices, `seen` field versions, field-level clash creation, the asset Retired, work order Closed or Cancelled and checklist signed-off late reasons, first-result-wins between two add-only checklist results (both are kept; `sync-hostile-checklists.test.ts` covers it), pulls by cursor and site redownloads, more than one record per change, the header pill (`liveStatus`; the model checks each change's own state), role rules on choices, and colliding change ids (they are random UUIDs). For files: one file per work order, Reopen, retention purges and Admin deletes. Liveness is not checked: the rules are safety rules.

For PMs: the time trigger only. Meter and combined PMs (`governing`, `meterShift`, `completionReadingConfirmed`, the combined branches of `advanceAfter*` and `resume`), `needs_attention`, reasons and causes (`switched_off_reason`), `updateOpen` effects, plan edits, more than two assets and the tolerance as a share are left out. Out of service and In storage are one state, paused, as `isPaused` treats them.

`DueEndsOneCycle` is checked against every due point ever ended. With a time trigger only, neither mode ends a due point twice. The case the rule was written for, a combined PM whose other trigger kept its due point through a paused cycle before a998b95, needs a meter and is not in the model; the unit tests and the simulation cover it.

Known behavior the rules allow: a change saved after a restore, before the phone's first pull, still carries the old access stamp and goes to the review queue.

The ended guest intake (#177) is modelled for record edits only. A file's create through it keeps the file's metadata as a late entry; no part is taken from an ended session (`EndedUploadsNoPart` in `HumMedia.tla` is unchanged), and an accepted file's bytes go up only after a restore gives the guest a session. Device time past the end (refused) and a stamp the phone never pulled (refused) are endpoint tests (`apps/server/test/late-work-order-entries.test.ts`), as are the database's `hum.review_accept` scoping of accepted entries and the Retired, Complete-unseen and Cancelled-file late reasons.

Meter recordings (#517) use the same receipt and retry rules. For an ended guest, the held reading and its review entry are saved together. In the model, “applied” means the reading can affect meter history. The held reading does not count until the review is finalized, and a rejection adds a void decision without applying the reading. `apps/server/test/late-work-order-entries.test.ts` covers those transitions. Readings arriving on a retired asset can take effect before the Supervisor’s decision, outside this access-ended model. The server’s hostile sync and meter endpoint tests cover readings and retries.

Contractor guests (#176) use the same ended-access check for sync pushes and media parts. The model abstracts when access ends. The site-local cutoff, final Close transaction and per-work-order assignment scope are exercised by `apps/server/test/contractor-guests.test.ts` and `packages/db/test/contractor-guests.test.ts`.

## Chart

`model/chart.md` holds the committed Mermaid charts: one phone's edit through faults, an access end and restore, and the review queue; and one work order file with the Missing mark. To regenerate the first, run the pstack `statechart` skill on `model/HumSync.tla` with `--config model/chart.cfg --view model/chart-view.mjs` into a new folder, and paste its `chart.mmd` into `chart.md`. The second comes the same way from `model/HumMedia.tla` with `--config model/HumMedia.cfg --view model/media-view.mjs`. The `chart` slice leaves out role changes, app restarts, Undo, Reject, lost pulls and idle lane runs to stay under statechart's 500-state budget. It is a picture, not the check.
