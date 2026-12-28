---
name: verify-sync-model
description: "Model-check Hum's offline sync with TLA+ (TLC): each change applies once under its author, the first clash choice to reach Hum stands, a phone whose access ended uploads nothing but a guest's queued work kept for review, a refused change's author can always discard it, a restored person's queue goes to the Review queue, late entries are never dropped or applied silently, the phone's sync state only moves forward, a work order's files with the Missing mark (WO rule 20), and a PM's schedule (#516): time and meter triggers, whichever comes first, one open work order, one outcome per cycle, never behind, fixed catch-up, paused over switched off over overdue, rollovers and readings confirmed late, and a route's stops and checkpoints (#522). Use when a PR touches covered code (`check.mjs --touches origin/main` lists it), or when a sync or PM bug needs every order of steps checked."
---

# Verify the sync model

`model/HumSync.tla` is a TLA+ model of Hum's offline sync: phones that queue changes and push them over a network that drops requests and answers, Hum's `pushOne` transactions, an Admin ending and restoring access or changing roles, and a Supervisor deciding late entries. `model/HumMedia.tla` models one work order file: resumable part uploads, a phone lost for good, the Missing mark, Complete, Close (by a Supervisor, or by Hum when the work type closes automatically, WO rule 10) and a late arrival (WO rule 20). `model/HumPm.tla` models one PM's schedule (#516) as `packages/session/src/pm-schedule.ts` works it out: an asset PM on a time trigger, a meter or whichever comes first, or a two-asset route on a time trigger, fixed or floating, with days passing, readings confirmed, voided and confirmed late, a meter rollover, Complete, Skip by a person or as asset not in service, Raise now, assets paused, returned and Retired, the PM switched off and on, and a route's stops edited, applied to its open work order and each done on its own day or skipped (#522). TLC checks every order of those steps within the bounds below. Paths are relative to this skill's folder unless they start with `apps/` or `packages/`.

## When a change needs it

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main
```

It lists the covered files the branch changed since it left main. A PR with nothing on the list needs no run. For a PR with files on the list, compare the diff with the model and its coverage tables below, and write the result on the PR:

- **No effect.** Every modelled step does what it did and its writes still commit together, for example because the PR only adds a field to an answer or moves code. Say why. The independent verifier confirms it.
- **Affects sync, media or PM.** A modelled step changes, or the PR adds or fixes a case of it that the model doesn't hold yet, as when #1027 added meter triggers to a model with time triggers only. Update the model in the same PR if it doesn't hold the new behavior yet (see "Change the model"). If it already does, say which part does.

Run the checks only when the PR changes a file in `model/` or `scripts/check.mjs`: rerun each model it changes, with the mutants and witnesses. TLC reads only those files, never Hum's code, so on unchanged files it gives the answer it gave before. Run `/maintain-formal-verification-skill` at the end of each milestone and before final QA.

### What `--touches` covers

A file is on the list (`COVERED` in `scripts/check.mjs`) when it holds a modelled step: its code works out, writes or refuses a value that a model variable stands for. Those values are:

- a change's id, result and author, its late entry and the decision on it, and its state on the phone;
- a person's access, roles and sessions;
- a work order's status, its files' parts, Missing marks and their audit entries;
- an asset's state, and a PM's readings, due points, work order and outcomes;
- a route's stops, the checkpoints on its work order and what was decided at each.

Code that only calls a listed file, passes its answer on, or checks something the models take as given is a close call, left out with its reason below; a helper goes with the function that calls it. The line is there on purpose: every caller and helper decides something about when a step happens, so a list of those has no end.

An applied migration never changes, so for the steps the database holds the list also takes any new or changed migration that names one of them (`COVERED_SQL`). When a PR moves a modelled step into another file, it adds that file in the same PR; `--touches` stops with an error when a listed file is gone.

To check the list after a larger change, sweep it three ways: (1) resolve every function and constant the listed files import to the file that defines it, through `index.ts` re-exports too; (2) find every file under `apps/server/src` that writes a table the models track or imports a listed server file; (3) read every unique index, trigger, function and added constraint on those tables in `packages/db/migrations`. Each hit goes on the list, or in the table below with its reason.

Close calls left out, so a change there needs no run:

| Left out | Why |
| --- | --- |
| `apps/server/src/permissions.ts` | Which role may call an endpoint, and a person's roles. The models check when the role is read (`sync.ts`), not the policy. The one role rule they hold, who marks a file Missing, is in `packages/session/src/media.ts`. |
| Home and Reports background reads | Idle time, role-specific cards and when a read signs out the browser are outside the model. Check them with verify-hum. In `SignedIn.tsx`, review changes to the sync lane, device store or sign-out cleanup against the model even when Home initiates them. |
| `apps/server/src/app.ts`, `mcp.ts` | Route requests to the covered functions, `mcp.ts` as an outside agent's calls to the same API; the ended-access checks are in `auth.ts` and `sync.ts`. |
| `apps/server/src/route-gate.ts` | Checks a route's `ROUTE_RULES` entry before its handler, with the roles `access.ts` reads: policy, like `permissions.ts`. For `POST /api/sync/ended-guest` it calls `auth.endedGuest` through `app.ts` and passes the answer on. |
| `apps/server/src/asset-downtime.ts`, `flags.ts`, `triage.ts`, `nameplate.ts` | They write a record's own fields after `sync.ts` decided that the change applies. None of those fields is in a model. |
| `apps/server/src/requests.ts` | A report sent online, with its own check on the request id. Its photos hang on the request, not on the work order file `HumMedia.tla` models. Its endpoint tests cover it. |
| `apps/server/src/agent-proposals.ts` | An outside agent's proposal (#572), online only, with its own check on the proposal id. A person's accept writes through `work-orders.ts`, as any edit on the web does. |
| `apps/server/src/close-out-draft.ts` | Calls `closeIfAutomatic`; the wait for files is in `close-out.ts`. |
| `apps/server/src/index.ts` | Starts the PM sweep; its steps are in `pms.ts`. |
| `packages/session/src/pms.ts` | Previews a PM's dates with the engine and stores nothing. |
| `packages/sync/src/registry.ts` | Which tables, operations and fields may be pushed, and which permission each needs; which tables are add-only. This can refuse a push, but it is policy, like `permissions.ts`: the models take "the role allows this edit" as given and check when `sync.ts` reads it. Which work an ended guest may send is `endedGuestMay` in `sync.ts`. |
| `packages/sync/src/device/transport.ts` | Sends a request and turns a failed one into a `TransportError` with the HTTP status and Hum's error code, which the queue and the sign-out read. It passes the answer on. What the phone then does is in `engine.ts`, `store.ts`, `person-store.ts` and `SignedIn.tsx`. A wrong status here would mislead them, and the models don't check that. |
| `apps/server/src/agents.ts`, `sites.ts` | Add agents, their keys and members. Ending a Requester's access is `endRequesterRoles` in `people.ts`. |
| `apps/server/src/audit.ts` | Reads what the covered files wrote. |
| `apps/server/src/default-pm-copies.ts` | Makes PMs that are switched off and have no schedule yet. The schedule starts in `pms.ts`. |
| `apps/server/src/week-draft.ts`, `pm-ai-draft.ts` | Drafts. They write through `work-orders.ts` and `pms.ts`. |
| `apps/server/src/pm-recovery-plan.ts` | A Planner's manual recovery (#1264), online only. It writes through `work-orders.ts`, as any edit on the web does. |
| `apps/server/src/pm-recovery-suggestion.ts` | A Planner's confirm of the suggested on-time plan (#1265), online only. It writes through `week-draft.ts` and so `work-orders.ts`, as any edit on the web does. |
| `packages/session/src/conflicts.ts`, `apps/server/src/undo-time.ts` | The shape of a clash choice, the fields a review may correct, and how long Undo lasts. The model lets a decision finish at any time. |
| `packages/session/src/close-out.ts`, `checklist.ts`, `work-order-readiness.ts`, `work-order-time.ts`, `apps/server/src/schedule.ts`, `week-lock.ts`; `hum_work_order_closeout_gate`, `hum_work_order_hold_gate`, `hum_work_order_readiness_gate` | Other reasons to refuse a move: a missing field, a hold, a permit, a locked week, a required step or reading. Not in the models, which let Complete and Close through unless a modelled rule stops them. |
| `apps/server/src/work-order-approvals.ts`, `approval-rules.ts`, `approvals-waiting.ts`, `work-order-approval-decisions.ts`, `work-order-approval-reads.ts`, `packages/session/src/work-order-approval.ts`, `approval-rules.ts` | Another reason to refuse a move (#1481, #1488): a work order waiting for approval can't start for the first time while online, or resume from a hold put on before it ever started, and neither can a rejected one. An offline start or resume stands, except against a rejection Hum had told that person of. Which edits ask (any that changes what the rules read, only one that crosses into a rule, or none while a rejection stops the start) is decided from the approvals and the audit trail. Asking for approval, ending it and recording Started before approval write only `work_order_approval`, in the transaction of the edit, clash choice or Undo that caused them. Who was told goes in `work_order_approval_told`, including with a refused start’s receipt. The phone also reports the exact visible rejection through `work-order-approval-routes.ts` (#1523, Ife, 2026-12-26). Its saved mark waits for earlier outbox changes on that order without changing the queue or receipts. Automatic reads tell nobody. The same approval lock orders a report against a start, as for the opened feed. Change IDs identify retries, access generations order access changes, pull cursors describe downloaded rows and seen_status identifies a status version. None orders an offline start on another phone against a look. Arrival at Hum decides. Already started work can resume. This changes no modelled step. No model holds either table. A decision is online only and moves no status. A replayed change gets its receipt before any of this runs. |
| `packages/session/src/schedule.ts` | `siteToday` turns a time into the site's day. The model takes the day as given. |
| `hum_site_guest`, `hum_guest_ends_at`, `hum_is_guest`, `hum_work_order_closes_guests` | When a guest's access ends. The model lets it end at any time; the end itself is `hum_end_guest_access`, on the list. |
| `hum_conflict_view`, `hum_pm_import_state`, `hum_pm_switch`, `hum_pm_outcome_switch`, `hum_pm_meter`, `hum_add_only_no_change` | What a person sees of a clash, an imported PM's start state, who switched a PM off and when, that the meter is on the PM's asset, and that add-only rows stay as written. None decides a modelled step. |
| `hum_sync_change_audit`, `hum_meter_fact_audit`, `hum_work_order_event`, `hum_is_quiet`, `hum_record_event`, `hum_planner_week_change`, `hum_pm_version_of_pm`, `hum_quiet_columns`, `hum_redacted_columns` | History no model holds: audit entries for refusals, discards and meters, work order and week events, the events readers get (raised at commit from the audit trail; neither function writes a modelled value), a PM's versions, and which columns the audit trail skips or hides (none is the Missing mark). The audit entry for a Missing mark is `hum_record_audit`, on the list. |
| `hum_asset_rules`, `hum_asset_code`, `hum_asset_criticality`, `hum_asset_main_photo`, `hum_asset_nameplate_ai`, `hum_asset_event_site`, `hum_location_holds_assets` | An asset's type, fields, code, rating and photo, and the place of its history. None writes its state or refuses a change to it. Some read it, to refuse a new code, rating or main photo on a Retired asset. |
| `hum_checklist_*_rules`, `hum_work_order_closeout_rules`, `hum_closeout_draft_rules`, `hum_work_order_hold_rules`, `hum_work_order_other_cost_rules`, `hum_comment_rules`, `hum_comment_version_rules`, `hum_request_rules`, `hum_document_*`, `hum_pm_ai_*_rules`, `hum_pm_procedure_rules`, `hum_agent_*_rules`, `hum_site_member_not_guest` | Checks on records no model holds. Some also refuse a write on Closed work. They guard the record's own fields, not a value in a model. `sync.ts`, on the list, decides which synced entries become late entries. |
| `CHECK` constraints on the modelled tables (`sync_conflict_settled`, `auth_session_ended_with_reason`, `work_order_pm_shape`, `pm_has_trigger` and the like), except `media_missing_unverified` | The words a column takes, and that the columns of one row agree. The covered code writes them in one statement, so a new word or column comes with a change there. `media_missing_unverified` is on the list, because it refuses a step: a mark on a verified file. |
| `hum_pm_checkpoints_ok`, `hum_pm_route_rules`, `hum_pm_snapshot`, `hum_checklist_step_checkpoint`, `hum_checkpoint_status`, `hum_checklist_blank_required`, `hum_closeout_part_assets`, `hum_closeout_parts_ok`, `hum_work_order_route_follow_up`, `hum_event_reason_key` | The shape of a route's saved stops, its place and versions, which stop a step, a part or a follow-up belongs to, which blank steps a skipped stop excuses, and the words of a cancel. None changes a stop, a decision or an outcome. The ones that do are on the list. |
| `hum_media_main_photo_gone`, `hum_media_peaks_rules`, `hum_work_order_follow_up_rules`, `hum_work_order_plan_rules`, `hum_meter_place`, `hum_meter_reading_work_order`, `hum_pm_code`, `hum_login_kind_rules`, `hum_login_not_agent`, `hum_person_guest_rules`, `hum_site_guest_rules`; unique codes and sign-in links | Checks on fields no model holds: a main photo, a waveform, a follow-up, who and which shift work is planned for, where a meter sits, a code, and who may have which sign-in. |
| `apps/mobile/src/sync/index.ts`, `shell/sync.ts` and the screens' own stores (`work-orders`, `pms`, `flags`, `assets`, `locations`, `requests`) | Which fields a screen queues and how they show. Queueing, withdraw and discard are in `packages/sync/src/device/store.ts`. |
| Checks on a field's value, labels, mail, passwords, events, translations and hashing in `packages/session`, `packages/i18n`, `packages/sync/src/sha256.ts` and `apps/server/src` | Helpers the covered files call. None holds a modelled step. |
| `apps/mobile/src/work-orders/media.ts` | Plans, hashes and labels a file before its upload, and hands it to `DeviceStore.attachMedia`. The model takes the file's parts and digest as given. The upload and its resume are in `packages/sync/src/device/media.ts`. |

## Run it

Needs Java 11 or later (`JAVA` to pick one). The script downloads TLC 1.7.4 once into `<repo>/.hum/tools/` and checks its SHA-256.

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs              # the rules on fifteen slices, about 15 minutes, 40 on a busy Mac
node .agents/skills/verify-sync-model/scripts/check.mjs --mutants    # each broken variant must break its rule, about 3 minutes
node .agents/skills/verify-sync-model/scripts/check.mjs --witnesses  # the model reaches each case the rules guard, about 2 minutes
```

Exit 0 means every slice passed, every mutant was caught and every witness was reached. A mutant runs with only the rule it must break, so another rule that it also breaks can't stand in for it. `--out DIR` keeps TLC's output (`<slice>/tlc.out`). Post the summaries on the PR. To rerun one model, pass each of its slices separately to `--instance`: `restore`, `phones`, `document_note`, `access`, `clash` and `guest` for `HumSync`, `media` for `HumMedia`, and the eight `pm` slices for `HumPm`. `--mutants` and `--witnesses` always run for all three models. `--instance full` runs all four changes on two phones at once; it takes hours, so run it only for a sync redesign.

| Slice | Changes | What moves | Bounds |
| --- | --- | --- | --- |
| `restore` | one queued edit or a refusal held only on the phone after an export restore | sign in again, pull before push, interrupted pull, restart and retry | 2 pushes |
| `phones` | edits e1 on phone d1, e2 on phone d2 | saves, the 4-second Saved timer, batches, lost requests and answers, timeouts, app restarts, replays | 3 pushes, access and roles still |
| `document_note` | one offline Needs update note | end and restore access, sign in with the original stamp, retry after a lost response, supervisor review and finalization | 2 pushes |
| `access` | edit e1 and clash choice k1 on d1 | the above, plus access ends once and is restored, roles change, sign-in again, review accept, reject, Undo, finalize, the author discards a refused edit | 3 pushes |
| `clash` | choice k1 on d1, choice k2 on d2, one clash | the above with two phones choosing | 2 pushes |
| `guest` | edit e1 on d1, by a contractor guest (#177) | the `access` steps without role changes, access ending up to twice, and the ended guest intake keeping queued work for review | 2 pushes, 2 ends |
| `media` (`HumMedia.tla`) | one file in 2 parts on one work order | parts sent, stored, lost and resumed, the phone lost for good, access ends and returns, Missing mark by a lead or a technician, Complete, Close by a Supervisor or automatically, late arrival | none needed (396 states) |
| `pm` (`HumPm.tla`) | one PM: an asset PM on a1 or a route over a1 and a2, fixed or floating, every 3 days with 1 day's lead, set up on day 0 from a start of day 0, day -4 (off the grid) or day -6 (due on day 0) | a day passing, Complete, Skip (by a person or as asset not in service), Raise now, each asset paused, returned or Retired, switch off and on; set up on, or imported: switched off, its assets changing before its schedule starts (#1018) | days 0 to 7, cycles up to 4 (643,284 states) |
| `pm_meter` (`HumPm.tla`) | one asset PM every 2 units on a meter with a lead of 1, fixed or floating, set up at its start reading, or 2 or 3 past it | a reading confirmed or voided to any value, Complete at any reading up to the last one (work finished offline), the reading at the last completion confirmed late or voided, one rollover of 1, and the `pm` steps but the calendar | readings 0 to 6, cycles up to 3 (millions of states) |
| `pm_both` (`HumPm.tla`) | one asset PM every 3 days or every 2 units, whichever comes first, fixed or floating | the steps of both slices above | days 0 to 4 from a start of day 0 or day -6 (due on day 0), readings 0 to 3, cycles up to 3 (millions of states) |
| `pm_both_late` (`HumPm.tla`) | the `pm_both` PM | the same steps, with readings high enough for a late sync on a meter that governs | days 0 to 2, readings 0 to 5, cycles up to 2 (317,268 states) |
| `pm_route` (`HumPm.tla`) | one route every 3 days with 1 day's lead, fixed or floating, starting over a1 and a2 (#522) | the `pm` steps on a route; its stops edited to one or two of a1, a2 and a3, applied to the open work order or taken when that order ends; a new stop in service, paused or Retired when the route takes it; on Complete each stop in service done on any day from one before the order was made to one after the completion, or skipped with a reason | days 0 to 5 from a start of day 0 or day -6 (due on day 0), cycles up to 3 (671,323 states) |
| `pm_weekly` (`HumPm.tla`) | the `pm` PM every 7 days with 2 days' lead, set up on day 0 from a start of day 0: a window of one day each side (#1042) | the `pm` steps | days 0 to 9, enough to finish the first cycle two days late, cycles up to 3 (13,720 states) |
| `pm_weekly_both` (`HumPm.tla`) | one asset PM every 7 days with 2 days' lead or every 2 units, whichever comes first, fixed or floating; the meter's window stays 0 | the `pm_both` steps | days 0 to 8, readings 0 to 3, cycles up to 2 (473,947 states) |
| `pm_weekly_route` (`HumPm.tla`) | the `pm_route` route every 7 days with 2 days' lead, set up on day 0 from a start of day 0: each stop scored on a window of one day each side (#522, #1042) | the `pm_route` steps | days 0 to 9, cycles up to 3 (107,009 states) |

## The rules

| Rule (in `HumSync.tla`) | In plain words | Mutant that breaks it |
| --- | --- | --- |
| `DownloadBeforePush` | After an export restore no batch leaves until a complete pull. `NeverResentAfterDownload` witnesses an answered retry. Pages, identity comparisons, field conflicts and file selection are tested in code. | `push_first` |
| `AppliedOnce` | Hum writes each change into its record at most once. | `no_dedupe` |
| `AppliedThroughReceiptOrReview` | A change is written only on arrival or by an accepted late entry. | `late_applied` |
| `AppliedUnderAuthor` | Every write of a change is made as its author. | `accept_as_reviewer` |
| `OneChoiceSettles`, `SettledChoiceStays` | One choice settles a clash, and it stays settled. | `no_clash_lock` |
| `EndedUploadsNothing` | Hum stores nothing from a session whose access ended through a push or a discard. (Before #177: "Hum stores nothing from a session whose access ended". The ended guest intake is the one other way in, and it is held by the next rule and `LateEntryKept`.) | `no_access_check`, `guest_no_access_check` |
| `EndedKeepsOnlyQueuedWork` | The ended guest intake keeps only work queued before the end now in force, from the session that end closed, and only as a late entry (#177). | `intake_any_session`; `intake_applies` breaks `AppliedThroughReceiptOrReview` |
| `QueuedBeforeEndIsReviewed` | A change queued before access ended never applies on arrival. | `ignore_stamp`, `restamp_note` |
| `LateEntryKept` | A late entry stays in the review queue and applies only when accepted. | `late_dropped` |
| `PhoneKeepsUntilStored` | The phone keeps a change until Hum stored it, with Hum's receipt. | `forget_unanswered` |
| `RefusalDiscardable` | The author of a refused edit may discard it while they still have access, whatever their role now (#259). | `viewer_hides_refusal`, `requires_server_refusal` |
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
| `NeverBehind` | No work order is made for a due point already passed, at set-up or after, unless a new reading jumped past it, or a late sync left it there: a floating or combined PM, finished at a reading lower than the last confirmed one, with exactly the due reading rule 3 gives and that ahead of the reading at completion. With none open, each trigger is still short of its lead point (PM rules 3, 4). A PM set up switched off right at a due point keeps it until the next day or settle, which records it as switched off. | `no_roll_forward`, `off_no_advance`, `wait_for_both`, `restop_without_resume`, `complete_repeats_recorded` (`pm_complete_opens_behind`), `complete_leaves_due` (`pm_floating_leaves_due`, `pm_both_leaves_due`), `other_trigger_keeps_grid` |
| `DueEndsOneCycle` | No due point ever ends two cycles (a998b95, #567): a floating PM back in service never pulls back a due point a skip-ahead moved past. A trigger that restarts from the day or reading a cycle ended at, a floating PM's calendar that starts again on its return, and a due reading worked out again after a void or a correction, may reach the same number again. | `skip_floating_from_day`, `resume_undoes_skip` |
| `FixedGridOnce` | A fixed PM on one trigger records every grid point it passes once, the open work order's own included: no gaps, no doubles, nothing off the grid (PM rules 3, 5). A point above a lower reading confirmed since, by a void or not, may be recorded again after a cycle ends or its reading is corrected; one at or below the last reading may not (PM rule 10). | `no_catch_up`, `complete_one_step`, `complete_repeats_recorded`, `correct_repeats_completed` |
| `PausedWinsOverOverdue` | A due point passing while the asset is paused is paused, never overdue (PM rule 9). | `paused_overdue` |
| `PausedWinsOverSwitchedOff` | Paused wins over switched off, for the cycle and for each route checkpoint (#520, a998b95). | `switched_off_beats_paused`, `old_route_outcomes` |
| `OffNeverOverdue` | A due point passing while switched off is switched off, never overdue. | `off_overdue` |
| `FloatingQuietWhileOpen` | A floating PM records nothing while its work order is open (PM rule 5). | `floating_catch_up` |
| `OffLeftOutOfCompliance` | Paused and switched-off cycles, cycles cancelled as paused, skips as asset not in service while paused, and checkpoints on a paused asset are left out of compliance's `due`; everything else is in it (PM rule 7). | `compliance_counts_paused`, `skip_not_in_service_counts` |
| `OpenLateScoredOnce` | A work order still open when its window has passed puts its cycle in compliance's number, late, once, also when its asset is taken out of service since; a later due point on a fixed PM is its own cycle, recorded overdue. Skipped then because the asset is not in service, the cycle is paused and leaves the number (#523). | `open_late_per_due` |
| `EndedHasNoWorkOrder` | A PM ends, its asset or every route asset Retired, with its work order cancelled (PM rule 9). | `retire_keeps_wo` |
| `CatchUpKeepsUp` | While a fixed PM's work order is open, every due point passed has been recorded and the next one is ahead; a combined PM counts them on its calendar (PM rule 5). | `meter_no_catch_up`, `both_no_catch_up` |
| `GoverningTriggerMovesOn` | The trigger further through its interval governs, time on a tie, and moves past its due point; the other starts one whole interval from the day or reading the cycle ended at (PM rules 3, 8). | `tie_to_meter`, `raw_amounts`, `other_trigger_keeps_due`, `off_keeps_time` |
| `ScoredOnGoverningTrigger` | A completion is scored on the window of the trigger that governed it: the share of its interval, and at least one day on a time trigger of 7 days or longer unless the share is 0% (PM rule 7). | `score_on_calendar`, `meter_weekly_minimum` |
| `WeeklyWindowAtLeastADay` | A completion the calendar governed, every 7 days or longer at a share above 0%, is on time from the day before to the day after its due day (PM rule 7, #1042). | `no_weekly_minimum` |
| `MeterDueKept` | A due reading still ahead moves only with a completion, a skip, a cycle the meter ended, a correction or a rollover. A pause keeps it, also when the calendar passed (PM rule 9). | `resume_restarts_meter`, `off_moves_meter`, `correct_after_skip` |
| `ShiftKeepsUseLeft` | A rollover or replacement leaves the use left before every due point as it was, the open work order's too, and records nothing (PM rule 10). | `shift_skips_open` |
| `LateReadingCorrectsNextDue` | A completion reading confirmed late sets the next due reading as that completion would have, moved on until it is ahead of the meter. It scores nothing again, and an open work order stays open with the new due reading (PM rule 10). | `correct_by_cycle`, `both_correct_by_cycle`, `correct_ignored`, `correct_skips_open`, `correct_recreates` |
| `RaisedOnlyWhenOverdue` | Raise now makes a work order only when the last completion is more than one interval old (PM rule 9). | `raise_any`; `raise_while_off` breaks `OffMakesNoWorkOrder` |
| `CheckpointsFollowRoute` | A route's work order has a checkpoint for each of the route's stops but a Retired one, and no other, also after its stops change (PM rule 1). | `restop_keeps_checkpoints` |
| `NoOrderWhenAllPaused` | A route with no stop in service has no open work order, also when new stops are applied to it (PM rule 1). | `restop_keeps_paused_order` |
| `CheckpointScoredOnItsDay` | Each stop is scored by itself on the day it was done, held between the day the order was made and the completion, on the window its work order recorded; a skipped one is skipped and a paused one left out (PM rules 1, 7). | `checkpoint_scored_by_close`, `checkpoint_day_unheld`, `checkpoint_share_window` |
| `StopSkipIsNotCycleSkip` | A stop skipped with a reason leaves the cycle completed, never skipped (PM rule 8). | `stop_skip_skips_cycle` |
| `OpenOrderKeepsItsStops` | Editing a route changes nothing on its open work order until a person applies the new version or the order ends. | `edit_moves_open_order` |
| `NewStopsTakenAtEnd` | With no work order open the route has the stops last saved, and each new order is made on them. | `restop_forgotten` |
| `RetiredStopStaysOff` | A stop Retired before an imported PM's schedule starts is Retired on that schedule, also when the asset was restored and back in service since. The PM starts ended when every stop was Retired, and only then (PM rules 1, 9, #1018). | `early_retire_forgotten`, `early_retire_waits_for_all` |
| `ImportStartsSwitchedOff` | An imported PM's schedule starts switched off, ended or not, with no work order and nothing recorded but a cycle that fell due while paused (#1018). | `early_start_ends_on`, `early_start_keeps_order` |
| `EndsOnlyWhenAllRetired` | A route ends only when every stop last saved is Retired: one edited while its order was open goes on with its new stops when the old ones are all Retired (PM rules 1, 9). | `old_stops_end_route` |

The PM mutants are keyed `pm_<name>` in `MUTANTS`. `old_route_outcomes` is the code before a998b95, which recorded a paused route checkpoint as switched off when the PM was switched off, and `no_roll_forward` is `startPm` before it, which kept a start point in the past. `early_retire_forgotten` is `pms.ts` before #1018, which skipped a PM with no schedule; `early_retire_waits_for_all` starts one only once every stop is Retired at the same time, so it forgets a stop restored in between. The PM witnesses: each of the seven outcomes, two overdue due points, a route cancelled as paused, an asset PM and a route ended by Retired, a work order after a pause, a set-up due on day 0, a set-up switched off, an imported asset PM and an imported route that start ended, an imported route that starts without a Retired stop, an imported PM that starts with a cycle due while paused, Raise now, a rollover and a late reading each with a work order open, a late reading after cycles passed while the completed work order was open, a late sync that opens the next order already due on a floating meter PM and on a fixed combined PM whose meter governed, the meter governing a completion, a paused cycle ended by the meter and one ended by the calendar, a weekly completion on time the day before its due day and one the day after, and `NeverResumedAfterPausedSkip`, a floating PM skipped as paused and then back in service. `resume_undoes_skip` is `resume` before #567, which restarted from the return day after that skip and brought back a due point already ended. `correct_by_cycle` is `completionReadingConfirmed` before #1033, which took overdue cycles recorded while the completed work order was open for later cycles and skipped the correction. `complete_repeats_recorded` is `advanceAfterCompletion` before #1038, which counted a fixed meter PM's next due reading from an offline completion's earlier reading, so a due point already recorded overdue fell due again. Four variants mark the limits of the rulings on #516. `complete_repeats_recorded` also opens a fixed meter-only PM's order behind the last reading, which `NeverBehind` refuses. `complete_leaves_due` leaves a floating or combined PM's due reading at or behind the reading at completion, and `other_trigger_keeps_grid` gives a combined PM one that is ahead of it but not the one rule 3 gives. `correct_repeats_completed` lets a correction to a lower reading bring back a due reading at or below it. `no_weekly_minimum` is `pmTimeWindow` before #1042, which gave a weekly PM at 10% a window of 0.7 days, its due day only; `meter_weekly_minimum` gives a combined weekly PM's meter that minimum too.

The route witnesses (`pm_route`): a stop skipped while another was done, two stops scored early and late in one cycle, an edit that waits for the open work order, one applied to it, one that brings a paused route back, new stops all paused that cancel the open order, and a route that goes on when its old stops are all Retired. On `pm_weekly_route`: a stop done the day before its due day, on time. `old_stops_end_route` is the engine on #1032 before 9b36394d, which ended that route.

`OneChoiceSettles` and `SettledChoiceStays` guard the same code, so `no_clash_lock` may break either. Removing only the receipt check in `pushOne` breaks no rule: the `sync_change` primary key rolls the second copy back (`HumRollsBackDuplicate`), so `no_dedupe_or_key` removes both.

## Read a failure

Read every TLC result with the pstack `statechart` skill, run on `model/HumSync.tla` with a config from `--out`. It gives each broken rule's shortest path as numbered steps. Then decide which side is wrong:

1. Replay the path against the code, one step per action, with the server sync harness (`apps/server/test/sync-harness.ts`; the `sync-hostile*` tests show phones, faults and restarts) or a device store test (`packages/sync/test/`).
2. If the code does the same, it is a bug. Leave the rule as it is. File an issue with the rule, its sentence above, the numbered path and the replay, and label it `formal-model`.
3. If the code does not do the same, the model is wrong. Fix the action to match the coverage table's code and rerun that model with its mutants and witnesses.

Never weaken a rule or add a guard to the model to make a run pass.

## Change the model

When a PR changes what a covered step does on purpose:

1. Change the matching action in the model. One action is one database transaction on Hum or one store write on the phone.
2. Add a rule for a new promise, and a mutant in `scripts/check.mjs` (`MUTANTS`) that breaks it. Add a witness (`WITNESSES`) for a new case.
3. Run the model's slices, `--mutants` and `--witnesses`. Each must exit 0.
4. Regenerate the chart (below) when a step the person sees changed.
5. Update the coverage table. The sync commit stands for all three models, so move it to the PR's head only when all three describe the code there. Otherwise leave it for `/maintain-formal-verification-skill`.

## Coverage

Sync commit: `b56b63ca618d2a54cbd8255f0bee5415cc90e455`. All three models were last confirmed to describe the code below at this commit on main. `--touches <sync commit>` lists what changed since.

| Model action | Code |
| --- | --- |
| `YouSave` | `DeviceStore.enqueue` and `access()` in `packages/sync/src/device/store.ts` (saved_on_device, stamped `Change.access`) |
| `SavedTimerFires` | `queueSavedSoon` in `apps/mobile/src/sync/lane.ts`, `DeviceStore.queueSaved` |
| `Init` (restore), `LaneStarts`, `LanePulls` | `syncLane` opens a session with `DeviceStore.beginSession`. After a change of install, `SyncEngine.push` waits for `pull`. The document note queue also checks the marker before replay. Only the last `applyPull` clears `sync_meta.restore_pending`. The model treats all pages as one completed pull and a restart or timeout before the last page as an interrupted pull. |
| `LaneStarts`, `LaneEndsPush` | `run` in `lane.ts`, `SyncEngine.push` in `packages/sync/src/device/engine.ts` |
| `LaneSendsBatch` | `SyncEngine.push` (`shown`), `DeviceStore.oldestQueuedPerRecord`, `markUploading` |
| `PushAnswered` | `DeviceStore.applyReceipts`, then `markQueued` |
| `PushGetsNoAnswer` | the `REQUEST_MS` deadline in `lane.ts` `guard`, `SyncEngine.push` catch, `markQueued` |
| `PushSignedOut`, `PullSignedOut` | `watchSession` in `apps/mobile/src/sync/person-store.ts`; the store effect in `apps/mobile/src/SignedIn.tsx` retires the lane and closes the store |
| `LanePulls`, `PullGetsNoAnswer` | `SyncEngine.pull`, `DeviceStore.applyPull` (`sync_meta` access, pulled copies); `awaitingCopy` in `toEntry` |
| `AppRestarts`, `YouSignIn` | `DeviceStore.open` (`requeueInterruptedUploads`; `sending` is in memory); `SignedIn.tsx` reopens the store per token |
| `HumSignsOutPush` | `pushOne` in `apps/server/src/sync.ts`: person row `FOR SHARE`, session row, `AccessEnded` |
| `HumReplaysReceipt` | `pushOne`: `lockChange`, `storedChange`. Each server action is one transaction, kept or rolled back whole, through `withActor` in `packages/db/src/records.ts`; `hum_record_stamp` (now in `0002`) and `hum_add_only_stamp` (`0004`) stamp the author that `hum_current_actor` gives |
| `HumAppliesEdit`, `HumRefusesEdit` | `decide` (role check before `lateness`), `apply`; an add-only checklist result or sign-off (#171) is one insert under its client id in `checklistEntry` (`applyChecklistResult`/`applyChecklistSignoff` in `apps/server/src/checklists.ts`), the same receipt as any create; a route's checkpoint result (#522) is one too (`applyCheckpointResult` in `apps/server/src/route-checkpoints.ts`); the other add-only creates follow the same step, each with its own check that the id is new: other costs (`applyOtherCost` in `apps/server/src/other-cost.ts`), comments (`applyComment` and `applyCommentVersion` in `comments.ts`), time (`applyTimeEntry` in `work-order-time.ts`) and meter readings (`recordMeterReading` in `meters.ts`); a work order create also runs `workOrderCreateAction` as its author. `sync.ts` passes `planned_headcount` and `labour_hours_override` to that check. A follow-up from a checklist step may be created by a person assigned to the work, but only a Planner may set those labour fields. `packages/sync/src/registry.ts` allows the fields through the existing work-order edit path, including field-version conflict checks on updates. The model abstracts the field and role policy and tracks the resulting apply or refusal receipt. |
| `HumDiscardsRefusal` | `discard` and `waitingRefusal` in `sync.ts` (no role check). The restore slice also starts with a phone-only refusal. `NeverDiscardedLocalRefusal` witnesses its discard. The model folds the choice and its acknowledgement together. Corrected resends and ownership checks are endpoint tests. `hum_refusal_target` (`0013`) picks the refusal a discard ends; the author's own refusals in `list` (`apps/server/src/conflicts.ts`), `inboxOf` (`apps/mobile/src/inbox/model.ts`, `discardOnly`) for the Viewer exception, and the Requester’s own request |
| `HumQueuesLateEntry` | `lateness` (including a checklist result after the sign-off, `signed_off`) over each table's `review` rules (`late`, `entryWorkOrder`, `reviewOrder`) in `apps/server/src/sync/`, `queuedBeforeAccessEnded` in `apps/server/src/access.ts`, `routeToReview`; `choiceIsLate`, `routeLateChoice`; `sync_conflict_review_once` (`0016`) keeps one review entry per change |
| `HumSettlesClash`, `HumRefusesSettledFirst` | `conflictCommand` (`sync_conflict` `FOR UPDATE`), `settle`, `settleWith` |
| `ReviewerAccepts`, `ReviewerRejects`, `ReviewerUndoes` | `review`, `undoReview` |
| `HumFinalizesAccept`, `HumReopensEntry`, `HumFinalizesReject` | `finalize`, `applyDecision` (with each table's `review.lockBeforeAccept`), `applyAsAuthor`, `settleAsAuthor`, `reopenForLateEntry`; `hum_accepting` and `hum_guest_on_work` (`0053`) let the accepted entry past the database checks that stop a late one, and `hum_work_order_time_rules` (now in `0185`) does the same for a late timer; a held meter reading with `settleLateReading` (`apps/server/src/meters.ts`). `acceptEffect` in `packages/session/src/review.ts` decides whether an accept applies the entry, reopens the work order first or keeps a note |
| `AdminEndsAccess`, `AdminRestoresAccess`, `AdminChangesRole` | `endAccess` and `endRequesterRoles` (generation + 1, every session ended), `restore`, `changeRoles` in `apps/server/src/people.ts`; for a guest also `hum_end_guest_access` (`0052_contractor_guests.sql`). `closedBy` is the end that closed each session |
| `HumKeepsForReview` | `POST /api/sync/ended-guest` (`apps/server/src/app.ts`), `auth.endedGuest` (`apps/server/src/auth.ts`), `pushEndedGuest`, `pushEndedOne` and `endedGuestMay` in `sync.ts`, with each table's `access.guestWorkOrder` in `apps/server/src/sync/`, `hum_ended_guest_site` (`0053_late_work_order_entries.sql`): the session the end now in force closed, a guest's work still assigned at their site, `Change.access` older than the generation, then `routeToReview` |
| `PhoneKeepsReviewReceipt` | `keepForReview` (`packages/sync/src/device/engine.ts`), `DeviceStore.unansweredChanges`, `applyReceipts`; called from `SignedIn.tsx` when the session check answers `guest_access_ended` |
| `HumRollsBackDuplicate` | `sync_change.change_id` is the primary key (`packages/db/migrations/0002_sync.sql`); `pushOne` inserts it in the change's transaction |

`HumMedia.tla` describes WO rule 20 as implemented in #160 (PR #277: `media` and `media_part` in `0021_media.sql`, `PUT /api/media/:id/parts/:index` and the Close gate in `apps/server/src/media.ts` and `applyWorkOrderCommand`, the phone uploader in `packages/sync/src/device/media.ts`) and #278 (PR #285: `0022_media_missing.sql`, `POST /api/media/:id/missing`, and bytes for an already attached Missing file arriving after Close). New attachment metadata after Close or Cancel follows the late-entry model and #177 integration tests.

| Model action | Code |
| --- | --- |
| `PhoneSendsPart`, `PhoneGetsAnswer`, `PhoneGetsNoAnswer` | `uploadMedia` and `uploadOne` in `packages/sync/src/device/media.ts`, which resume from the parts Hum holds |
| `HumStoresPart`, `HumVerifiesFile` | `PUT /api/media/:id/parts/:index` in `apps/server/src/media.ts` (idempotent; the last part checks the digest, stamps `verified_at`, and clears any Missing mark in the same audited update); `hum_media_part_rules` and `media_part_once` (`0021`) take each part once and none after the file is verified; an already attached Missing file accepts bytes after Close without reopening the work order |
| `TechCompletes` | the move to Complete in `applyWorkOrderCommand` (`apps/server/src/work-orders.ts`), allowed by `nextStatus` (`packages/session/src/work-order-lifecycle.ts`), `hum_work_order_rules` (now in `0123_backlog_labour.sql`) and `hum_work_order_move_allowed` (defined in `0030_on_hold_and_time.sql`), then `closeIfAutomatic` (`apps/server/src/close-out.ts`, #162) in the same transaction; `HumVerifiesFile` and `SomeoneMarksMissing` end with it too |
| `SupervisorCloses` | `applyWorkOrderCommand`'s Close gate (`apps/server/src/work-orders.ts`) and the `hum_b_work_order_media_gate` trigger (`hum_work_order_media_gate`, now in `0056_comments.sql`), waiting only for live files neither verified nor Missing |
| `SomeoneMarksMissing` | `POST /api/media/:id/missing` (`markMissing` in `apps/server/src/media.ts`, `mayMarkMediaMissing` in `packages/session/src/media.ts`) and `hum_media_rules` (now in `packages/db/migrations/0056_comments.sql`); `media_missing_unverified` (`0022`) keeps a verified file from being Missing; `hum_record_audit` (now in `0012`) writes the audit entry for the mark and for clearing it |

`HumPm.tla` describes the PM engine, `packages/session/src/pm-schedule.ts`, and the order in which `settlePmMeter` (`packages/session/src/pm-meter.ts`) and `apps/server/src/pms.ts` chain its steps. Each action is one transaction on the PM's current day. When the server reaches a step on a later day, `advanceTo` evaluates every day between first, which is `Tick`s and then the step. A late reading is the one exception: `settlePmMeter` corrects on the day the PM stands at and then advances to today, which is `Correct` and then `Tick`s. On a meter PM the server settles to the last confirmed reading before every other step (`settleWith` in `pms.ts`); the model does the same (`Settled`). When one reading jumps past several due points, its step makes the order for the first, and the next settle records the others.

| Model action | Code |
| --- | --- |
| `Init` | `startPmSchedule` (`packages/session/src/pm-plan-edit.ts`): `startPm`, `firstDue`, `evaluate`. An imported PM has no schedule yet (`early`) |
| `EarlyAsset` | `applyAssetStateToPms` on an imported PM with no schedule (#1018): any stop Retired starts it at once, on the day Hum handles the change; any other change leaves it for the sweep |
| `FirstSweep` | `runPmSweep` starting an imported PM. Switching one on before the sweep is this, then `SwitchOn` |
| `StartImport`, `StartOffR` | `startAt` for a PM that starts switched off: its work order is dropped, and one that starts ended stays off with its reason; `persistSystem` or `persist` stores it |
| `Tick` | `advanceTo`, `evaluate` (fixed catch-up, the off loop and `advanceAfterOff`, `createWorkOrder` at the lead point); `runPmSweep` in `pms.ts` |
| `Complete` | `complete`, `score` (on time, the window the work order recorded: `window_days`, which `endPmWorkOrder` takes from the order's `pm_tolerance_days`, written from `pmTimeWindow` when the order was made; on a meter, `pmMeterWindow`; a route's stops on the same recorded window), `pmGoverning`, `advanceAfterCompletion` (`stepAhead`); `endPmWorkOrder` and `endCycle` in `pms.ts`, which then settle to the last reading; a route's decisions are `routeDecisions` (`route-checkpoints.ts`) over `countedCheckpointResults` (`packages/session/src/routes.ts`), and its new stops are taken by `restopped` in `pms.ts` |
| `Skip` | `skip`, `advanceAfterSkip`; `applyPmSkip`, which refuses a PM that is switched off, and `endPmWorkOrder`, which ends the cycle when a person cancels its open work order, switched off or not; then `restopped` |
| `RaiseNow` | `raiseNow`, `pmNeedsAttention` |
| `SetAsset` | `assetState`, `cancelAsPaused`, `cancelRouteAsPaused`, `pausedChanged`, `resume`; `applyAssetStateToPms` and `assetEvents` (`new_stops_waiting`), then `restopped` when no order is left open; called by the asset command in `apps/server/src/assets.ts`, which writes the new state and lets a Retired asset's state change only by a restore to In storage; in the database, `hum_asset_place` (now in `0217_import_refresh.sql`) holds its state to the same, and `hum_asset_tree_check` (`0011`) refuses an asset in use under a Retired one |
| `EditStops` | the save in `apps/server/src/pm-routes.ts` (a Retired asset may stay but not join); with no order open `restopped`, with one open only the PM's stops change |
| `ApplyStops` | `restopOpenOrder` in `pms.ts`, which makes the order's checkpoints again (`createCheckpoints`) |
| `RestopR`, the checkpoints | `routeAssets`; `createCheckpoints` and `syncCheckpointStates` in `route-checkpoints.ts` store what the engine says of each stop (`pmStopState`) |
| every stop decided before Complete | `pmDecidedStops` in `pm-schedule.ts` (`checkpoint_undecided`). Every Complete asks it through `applyWorkOrderCommand` and `endPmWorkOrder`: `complete` when the order ends its cycle, or directly when it ends none (a reopened order, or one whose cycle is not the PM's open one); the throw takes the status write back, and `refusal` in `work-orders.ts` words it for the API and phone sync |
| one checkpoint per stop, none changed after the cycle ended, a stop's day never later than now | `work_order_checkpoint_asset_once`, `hum_work_order_checkpoint_rules`, `hum_checkpoint_result_rules` (`0090`) |
| `SwitchOff`, `SwitchOn` | `switchOff`, `switchOn`, `resume` |
| `Reading` | `settleMeterPms` after a reading is confirmed or voided: `settlePmMeter`, `advanceTo` with the last confirmed reading. `readMeterHistory` (`apps/server/src/meter-history.ts`) and `foldMeterHistory` (`packages/session/src/meters.ts`) work out which readings are confirmed and which is last; `meterCheck` there flags a reading, which then waits for a person |
| `Correct` | `settlePmMeter` when the reading at the last completion changed: `completionReadingConfirmed`, `completionStart`. The reading at the completion is `pmReadingAt`, from `comparisonPoint` (`packages/session/src/meter-forecast.ts`) |
| `Rollover` | `settlePmMeter` when the meter's adjustment changed (`rollover_adjustment` from `foldMeterHistory`): `meterShift` |
| one open work order, one per cycle | `work_order_one_open_pm` and `work_order_pm_cycle` (`0063`), with the cycle's end stamped by `hum_work_order_pm_stamp` (now in `0085`) |
| one outcome per cycle | `pm_cycle_outcome`'s `UNIQUE (pm_id, cycle_index)` (`0063`). `0085` dropped the one on the due date, since a combined PM may reach a date again |
| the records' outcomes | `offOutcome`, `routeOutcomes`, `record`; compliance's `due` is `pmCompliance` |
| `OpenScores`, the open-and-late score | `pmOpenCycle` in `pm-schedule.ts`; `cyclesOf` in `packages/session/src/pm-compliance.ts`, which counts it only while no record has that cycle |

## Scope

Verified: the rules above, for every order of the listed steps, within each slice's bounds. A run of `clash` at 3 pushes reached 28 million distinct states, and `full` 31 million, with no rule broken before they stopped. Neither finished. Left out, so a pass says nothing about them: the Undo of a clash choice and Undo holds, a person's Undo before the upload (`withdraw`), a report sent online (`sendOfflineRequest`), the phone deleting its own copy of a verified file, corrected resends, a discard lost or sent again (the model applies it as one step on Hum) and discards of choices, `seen` field versions, field-level clash creation, the asset Retired, work order Closed or Cancelled and checklist signed-off late reasons, first-result-wins between two add-only checklist results (both are kept; `sync-hostile-checklists.test.ts` covers it), pulls by cursor and site redownloads, more than one record per change, the header pill (`liveStatus`; the model checks each change's own state), role rules on choices, and colliding change ids (they are random UUIDs). For files: one file per work order, Reopen, retention purges and Admin deletes. Liveness is not checked: the rules are safety rules.

For PMs: `needs_attention` as a shown state, reasons and causes (`switched_off_reason`), `updateOpen` effects, plan edits (`editPmSchedule`), an offline completion's score at its device day (`endCycle`) and a phone that syncs on a later day than the work was finished (#1044), a route with more than two stops at a time, stops edited together with the trigger, which of two results for one checkpoint counts (the first; `apps/server/test/routes.test.ts`), an imported PM's stops edited, its meter read or a day passing before its schedule starts (each is the same as importing it that way), an import onto an asset already Retired, a retire dated before the import (`apps/server/test/pm-import-retirement-1018.test.ts`), whether an order has started (apply is refused then; the model also applies it later, so it checks more than can happen), the order of the stops, the lead as a share, a time trigger and a meter with different tolerance shares (the model gives both one `Share`), a work order that recorded its window before #1042 (it keeps it, such as 0.7 days on a weekly PM; the model's orders record the window their plan gives), and routes on a meter (not allowed) are left out. Out of service and In storage are one state, paused, as `isPaused` treats them.

The server can do several of these steps in one transaction. The model takes them one at a time and judges the rules after each, so it says nothing about a rule judged across the whole transaction:

| In one transaction on the server | Checked | Not checked |
| --- | --- | --- |
| A late reading, with days to catch up | `Correct` on the day the PM stands at, also together with a new last reading, then a `Tick` for each day, the order the server uses. | The correction and the days as one step. |
| A rollover and a new reading | `Rollover` at the last reading, then `Reading`. | The two as one step. |
| A rollover and a late reading | `Rollover`, then `Correct`. | The two as one step. |

`FixedGridOnce` is for one trigger: a combined PM's trigger that did not govern leaves its grid (PM rule 3), so `GoverningTriggerMovesOn` and `CatchUpKeepsUp` check those. After a correction that moves the due reading, it looks for gaps from the new due reading on; a point at or below the last reading still counts once.

Two cases the rules allow, both ruled correct on #516 ([lower reading](https://github.com/akinduroifedayo/hum/issues/516#issuecomment-7688122286), [already due](https://github.com/akinduroifedayo/hum/issues/516#issuecomment-7690173246)):

- **A due point that comes back after a lower reading (PM rule 10).** A fixed meter PM records due reading 4 as overdue while its work order for 2 is open. A lower reading of 1 is confirmed, and the work is completed at 1. The next due reading is 4 again, as a new cycle with its own outcome; the overdue one stays. `FixedGridOnce` allows this only for a point above the lower reading.
- **A next work order that opens already due (PM rule 3).** Work is finished offline, and a higher reading is confirmed before the phone syncs. `NeverBehind` allows the next due reading at or behind that higher one only when all of these hold (`LateSyncDue`):
  - the PM is floating with a meter, or combined;
  - the reading at completion is lower than the last confirmed one;
  - the next due reading is ahead of the reading at completion, and is the one rule 3 gives: the reading at completion plus one interval, or, on a fixed combined PM where the meter governs, the old due reading plus one interval when that is still ahead of the reading at completion.

  Example: a floating PM every 2 units is due at 2 and finished at 2, with 5 already confirmed. It is next due at 4. A fixed combined PM due at 2 and finished at 3 is also next due at 4, not 5. A fixed meter-only PM moves to its next step ahead of the last confirmed reading (#1038), and a time due point is never behind.

The PM bounds leave out: on a meter, a fourth cycle and a reading more than three intervals from the start; on a combined PM every 3 days, a fourth cycle, days past 4, readings past 3 (past 5 in `pm_both_late`, which stops at day 2 and 2 cycles) and a start day off the grid; on a weekly PM, days past 9 (past 8 with a meter), a fourth cycle (a third with a meter), a start in the past, and a share other than 10%; on a route every 3 days whose stops change, a fourth cycle, days past 5 and a start day off the grid. A path that needs more than that is not checked.

TLC checks the model, not the TypeScript. A passing run says nothing about code that left the model, so compare each changed step with the coverage tables first. This model found the bugs fixed in #1033 and #1038.

The document note slice (#1104) treats a stable note ID as edit e1. The mobile document store (`offline-notes.ts`, `document-shelf.ts`, `api.ts`) persists and sends the original generation. The restore slice covers the shared download gate. Identity headers and session errors are checked in code. A new session must not stamp the draft again. In `apps/server/src/documents.ts` the note ID and the review receipt stand for one stored outcome. The normal sync review decision and Undo window govern publication. `NeverRestoredNoteAccepted` exercises publication after approval. HTTP bodies, origin-site resolution, legacy unstamped clients and file persistence are checked in code tests, not modelled.

Known behavior the rules allow: a change saved after a restore of access, before the phone's first pull, still carries the old access stamp and goes to the review queue.

The ended guest intake (#177) is modelled for record edits only. A file's create through it keeps the file's metadata as a late entry; no part is taken from an ended session (`EndedUploadsNoPart` in `HumMedia.tla` is unchanged), and an accepted file's bytes go up only after a restore gives the guest a session. Device time past the end (refused) and a stamp the phone never pulled (refused) are endpoint tests (`apps/server/test/late-work-order-entries.test.ts`), as are the database's `hum.review_accept` scoping of accepted entries and the Retired, Complete-unseen and Cancelled-file late reasons.

Meter recordings (#517) use the same receipt and retry rules. For an ended guest, the held reading and its review entry are saved together. In the model, “applied” means the reading can affect meter history. The held reading does not count until the review is finalized, and a rejection adds a void decision without applying the reading. `apps/server/test/late-work-order-entries.test.ts` covers those transitions. Readings arriving on a retired asset can take effect before the Supervisor’s decision, outside this access-ended model. The server’s hostile sync and meter endpoint tests cover readings and retries.

Contractor guests (#176) use the same ended-access check for sync pushes and media parts. The model abstracts when access ends. The site-local cutoff, final Close transaction and per-work-order assignment scope are exercised by `apps/server/test/contractor-guests.test.ts` and `packages/db/test/contractor-guests.test.ts`.

## Chart

`model/chart.md` holds the committed Mermaid charts: one phone's edit through faults, an access end and restore, and the review queue; and one work order file with the Missing mark. To regenerate the first, run the pstack `statechart` skill on `model/HumSync.tla` with `--config model/chart.cfg --view model/chart-view.mjs` into a new folder, and paste its `chart.mmd` into `chart.md`. The second comes the same way from `model/HumMedia.tla` with `--config model/HumMedia.cfg --view model/media-view.mjs`. The `chart` slice leaves out role changes, app restarts, Undo, Reject, lost pulls and idle lane runs to stay under statechart's 500-state budget. It is a picture, not the check.
