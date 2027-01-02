#!/usr/bin/env node
// Model-checks Hum's offline sync (model/HumSync.tla), a work order's files
// with the Missing mark (model/HumMedia.tla), late evidence about a temporary fix
// (model/HumFix.tla) and a PM's schedule (model/HumPm.tla) with TLC.
//
//   node .agents/skills/verify-sync-model/scripts/check.mjs            the rules, every slice
//   node .agents/skills/verify-sync-model/scripts/check.mjs --mutants  each broken variant must break its rule
//   node .agents/skills/verify-sync-model/scripts/check.mjs --witnesses  the model reaches each case the rules guard
//   node .agents/skills/verify-sync-model/scripts/check.mjs --instance full   the slow, whole-system run
//   node .agents/skills/verify-sync-model/scripts/check.mjs --touches REV  covered files the branch changed since REV
//   --out DIR keeps TLC's output there (default: a new folder under the system temp dir)
//
// Needs Java 11 or later on PATH (or JAVA). Downloads the pinned TLC once into
// <repo>/.hum/tools and checks its SHA-256.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TLC_VERSION = "1.7.4";
const TLC_SHA256 =
  "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88";
const TLC_URL = `https://github.com/tlaplus/tlaplus/releases/download/v${TLC_VERSION}/tla2tools.jar`;

// Each slice, its spec and bounds. Every rule of a spec is checked in each of its slices.
const INSTANCES = {
  restore: { spec: "HumSync", maxPushes: 2, maxGen: 0 },
  phones: { spec: "HumSync", maxPushes: 3, maxGen: 0 },
  document_note: { spec: "HumSync", maxPushes: 2, maxGen: 1 },
  access: { spec: "HumSync", maxPushes: 3, maxGen: 1 },
  clash: { spec: "HumSync", maxPushes: 2, maxGen: 1 },
  // A contractor guest whose access ends, is restored and ends again (#177).
  guest: { spec: "HumSync", maxPushes: 2, maxGen: 2 },
  // A refused change corrected, refused again, or discarded, on one phone (#1725).
  resend: { spec: "HumSync", maxPushes: 4, maxGen: 0 },
  media: { spec: "HumMedia" },
  // A temporary fix, its repair, and what a phone says of them too late (#1726).
  fix: { spec: "HumFix" },
  // One PM on a time trigger: asset or route, fixed or floating (#516).
  pm: { spec: "HumPm" },
  // An asset PM on a meter: confirmed, voided and late readings, and a rollover.
  pm_meter: {
    spec: "HumPm",
    constants: {
      Shape: '"meter"',
      MBack: "{0, 2, 3}",
      MaxReading: "6",
      MaxCycle: "3",
    },
  },
  // An asset PM on time or meter, whichever comes first.
  pm_both: {
    spec: "HumPm",
    constants: {
      Shape: '"both"',
      Back: "{0, 6}",
      MaxDay: "4",
      MaxReading: "3",
      MaxCycle: "3",
    },
  },
  // The same over fewer days and more readings: a late sync on a meter that governs.
  pm_both_late: {
    spec: "HumPm",
    constants: {
      Shape: '"both"',
      Back: "{0, 6}",
      MaxDay: "2",
      MaxReading: "5",
      MaxCycle: "2",
    },
  },
  // A route whose stops change, each stop done on its own day or skipped (#522).
  pm_route: {
    spec: "HumPm",
    constants: {
      Back: "{0, 6}",
      MaxDay: "5",
      MaxCycle: "3",
      Edits: "TRUE",
    },
  },
  // A weekly PM: a window of at least a day each side (PM rule 7, #1042), with days enough to
  // finish its first cycle two days late.
  pm_weekly: {
    spec: "HumPm",
    constants: {
      Interval: "7",
      Lead: "2",
      Back: "{0}",
      MaxDay: "9",
      MaxCycle: "3",
    },
  },
  // A weekly PM with a 2-unit meter, whichever comes first: the meter's window stays 0.
  pm_weekly_both: {
    spec: "HumPm",
    constants: {
      Shape: '"both"',
      Interval: "7",
      Lead: "2",
      Back: "{0}",
      MaxDay: "8",
      MaxReading: "3",
      MaxCycle: "2",
    },
  },
  // A weekly route: each stop scored on the window its work order recorded (#522, #1042).
  pm_weekly_route: {
    spec: "HumPm",
    constants: {
      Interval: "7",
      Lead: "2",
      Back: "{0}",
      MaxDay: "9",
      MaxCycle: "3",
      Edits: "TRUE",
    },
  },
  full: { spec: "HumSync", maxPushes: 3, maxGen: 1 },
};
const DEFAULT_INSTANCES = [
  "restore",
  "phones",
  "document_note",
  "access",
  "clash",
  "guest",
  "resend",
  "media",
  "fix",
  "pm",
  "pm_meter",
  "pm_both",
  "pm_both_late",
  "pm_route",
  "pm_weekly",
  "pm_weekly_both",
  "pm_weekly_route",
];

// Each broken variant of the code, the slice that shows it, and the rule it must break. TLC
// checks only the rules named here: with more of them broken, which one it reports first varies.
const MUTANTS = {
  no_dedupe_or_key: { instance: "phones", breaks: ["AppliedOnce"] },
  no_access_check: { instance: "access", breaks: ["EndedUploadsNothing"] },
  restamp_note: {
    instance: "document_note",
    breaks: ["QueuedBeforeEndIsReviewed"],
  },
  ignore_stamp: { instance: "access", breaks: ["QueuedBeforeEndIsReviewed"] },
  no_clash_lock: {
    instance: "clash",
    breaks: ["OneChoiceSettles", "SettledChoiceStays"],
  },
  late_dropped: { instance: "access", breaks: ["LateEntryKept"] },
  late_applied: {
    instance: "access",
    breaks: ["AppliedThroughReceiptOrReview", "LateEntryKept"],
  },
  accept_as_reviewer: { instance: "access", breaks: ["AppliedUnderAuthor"] },
  viewer_hides_refusal: { instance: "access", breaks: ["RefusalDiscardable"] },
  discard_applies_edit: {
    instance: "access",
    breaks: ["DiscardWritesNothing", "AppliedThroughReceiptOrReview"],
  },
  requires_server_refusal: {
    instance: "restore",
    breaks: ["RefusalDiscardable"],
  },
  // The phone queued a discard of the refusal beside its replacement (06519d25).
  auto_discard: { instance: "resend", breaks: ["DiscardedOnlyWhenAsked"] },
  auto_discard_loses: {
    instance: "resend",
    mutant: "auto_discard",
    breaks: ["RefusalNeverLost"],
  },
  // The phone deletes the refusal once its correction is queued, before Hum answers.
  drop_when_queued: {
    instance: "resend",
    breaks: ["RefusalKeptUntilAnswered"],
  },
  banner_stays: { instance: "resend", breaks: ["CorrectedNotShown"] },
  resend_any: { instance: "resend", breaks: ["OneAnswerPerRefusal"] },
  admit_legacy: { instance: "restore", breaks: ["LegacyCannotWrite"] },
  push_first: { instance: "restore", breaks: ["DownloadBeforePush"] },
  forget_unanswered: { instance: "phones", breaks: ["PhoneKeepsUntilStored"] },
  uploading_before_answer: {
    instance: "phones",
    breaks: ["StatusOnlyForward"],
  },
  close_while_uploading: {
    instance: "media",
    breaks: ["NoCloseWhileUploading"],
  },
  any_role_marks: { instance: "media", breaks: ["OnlyLeadsMark"] },
  mark_deletes: { instance: "media", breaks: ["FileKept"] },
  mark_unaudited: { instance: "media", breaks: ["MarkAudited"] },
  keep_mark: {
    instance: "media",
    breaks: ["ArrivalClearsMark", "MarkAudited"],
  },
  refuse_late_file: { instance: "media", breaks: ["LateFileAttaches"] },
  reopen_on_arrival: { instance: "media", breaks: ["ArrivalKeepsStatus"] },
  auto_close_while_uploading: {
    instance: "media",
    breaks: ["NoCloseWhileUploading"],
  },
  intake_any_session: {
    instance: "guest",
    breaks: ["EndedKeepsOnlyQueuedWork"],
  },
  intake_applies: {
    instance: "guest",
    breaks: ["AppliedThroughReceiptOrReview", "LateEntryKept"],
  },
  guest_no_access_check: {
    instance: "guest",
    mutant: "no_access_check",
    breaks: ["EndedUploadsNothing"],
  },
  media_no_access_check: {
    instance: "media",
    mutant: "no_access_check",
    breaks: ["EndedUploadsNoPart"],
  },
  // Late evidence about a temporary fix (#1726).
  fix_ignore_waiting_mark: {
    instance: "fix",
    mutant: "ignore_waiting_mark",
    breaks: ["WaitingMarkBlocks"],
  },
  fix_ignore_waiting_no: {
    instance: "fix",
    mutant: "ignore_waiting_no",
    breaks: ["WaitingNoBlocks"],
  },
  fix_ignore_waiting_unsure: {
    instance: "fix",
    mutant: "ignore_waiting_unsure",
    breaks: ["WaitingUnsureBlocks"],
  },
  fix_first_dismissal_clears: {
    instance: "fix",
    mutant: "first_dismissal_clears",
    breaks: ["EveryDoubtCounts"],
  },
  fix_last_dismissal_clears: {
    instance: "fix",
    mutant: "last_dismissal_clears",
    breaks: ["AcceptedDoubtStands"],
  },
  fix_count_waiting_yes: {
    instance: "fix",
    mutant: "count_waiting_yes",
    breaks: ["LateYesWaits"],
  },
  // What `reopen_then_apply` does for every other late entry on a Closed work order.
  fix_accept_reopens: {
    instance: "fix",
    mutant: "accept_reopens",
    breaks: ["AcceptKeepsWork"],
  },
  fix_accept_finishes_again: {
    instance: "fix",
    mutant: "accept_finishes_again",
    breaks: ["AcceptKeepsWork"],
  },
  fix_accept_erases_yes: {
    instance: "fix",
    mutant: "accept_erases_yes",
    breaks: ["RecordsStay"],
  },
  fix_accept_for_now: {
    instance: "fix",
    mutant: "accept_for_now",
    breaks: ["KeepsItsRound"],
  },
  fix_late_recorded: {
    instance: "fix",
    mutant: "late_recorded",
    breaks: ["LateIsReviewed"],
  },
  fix_no_statement_id: {
    instance: "fix",
    mutant: "no_statement_id",
    breaks: ["RecordedOnce"],
  },
  fix_reject_records: {
    instance: "fix",
    mutant: "reject_records",
    breaks: ["RejectedIsNoRecord"],
  },
  fix_doubt_any_round: {
    instance: "fix",
    mutant: "doubt_any_round",
    breaks: ["OnlyItsRoundDoubts"],
  },
  fix_doubt_beats_supervisor: {
    instance: "fix",
    mutant: "doubt_beats_supervisor",
    breaks: ["SupervisorStands"],
  },
  // PM schedule (#516): each mutant is a change to packages/session/src/pm-schedule.ts.
  pm_no_catch_up: {
    instance: "pm",
    mutant: "no_catch_up",
    breaks: ["FixedGridOnce"],
  },
  pm_complete_one_step: {
    instance: "pm",
    mutant: "complete_one_step",
    breaks: ["FixedGridOnce", "NeverBehind", "DueEndsOneCycle"],
  },
  pm_off_no_advance: {
    instance: "pm",
    mutant: "off_no_advance",
    breaks: ["NeverBehind", "FixedGridOnce", "DueEndsOneCycle"],
  },
  pm_switched_off_beats_paused: {
    instance: "pm",
    mutant: "switched_off_beats_paused",
    breaks: ["PausedWinsOverSwitchedOff"],
  },
  pm_old_route_outcomes: {
    instance: "pm",
    mutant: "old_route_outcomes",
    breaks: ["PausedWinsOverSwitchedOff"],
  },
  pm_second_wo: {
    instance: "pm",
    mutant: "second_wo",
    breaks: ["OneOpenWorkOrder"],
  },
  pm_paused_overdue: {
    instance: "pm",
    mutant: "paused_overdue",
    breaks: [
      "PausedWinsOverOverdue",
      "OffNeverOverdue",
      "OffLeftOutOfCompliance",
    ],
  },
  pm_off_overdue: {
    instance: "pm",
    mutant: "off_overdue",
    breaks: ["OffNeverOverdue", "OffLeftOutOfCompliance"],
  },
  pm_floating_catch_up: {
    instance: "pm",
    mutant: "floating_catch_up",
    breaks: ["FloatingQuietWhileOpen"],
  },
  pm_compliance_counts_paused: {
    instance: "pm",
    mutant: "compliance_counts_paused",
    breaks: ["OffLeftOutOfCompliance"],
  },
  pm_off_makes_wo: {
    instance: "pm",
    mutant: "off_makes_wo",
    breaks: ["OffMakesNoWorkOrder"],
  },
  pm_skip_not_in_service_counts: {
    instance: "pm",
    mutant: "skip_not_in_service_counts",
    breaks: ["OffLeftOutOfCompliance"],
  },
  pm_open_late_per_due: {
    instance: "pm",
    mutant: "open_late_per_due",
    breaks: ["OpenLateScoredOnce"],
  },
  pm_retire_keeps_wo: {
    instance: "pm",
    mutant: "retire_keeps_wo",
    breaks: ["EndedHasNoWorkOrder"],
  },
  pm_skip_keeps_wo: {
    instance: "pm",
    mutant: "skip_keeps_wo",
    breaks: ["OneOutcomePerCycle"],
  },
  pm_catch_up_reuses_cycle: {
    instance: "pm",
    mutant: "catch_up_reuses_cycle",
    breaks: ["OneOutcomePerCycle", "WorkOrderCycleScoredWithIt"],
  },
  pm_no_roll_forward: {
    instance: "pm",
    mutant: "no_roll_forward",
    breaks: ["NeverBehind"],
  },
  pm_skip_floating_from_day: {
    instance: "pm",
    mutant: "skip_floating_from_day",
    breaks: ["DueEndsOneCycle"],
  },
  pm_resume_undoes_skip: {
    instance: "pm",
    mutant: "resume_undoes_skip",
    breaks: ["DueEndsOneCycle"],
  },
  pm_raise_any: {
    instance: "pm",
    mutant: "raise_any",
    breaks: ["RaisedOnlyWhenOverdue"],
  },
  pm_raise_while_off: {
    instance: "pm",
    mutant: "raise_while_off",
    breaks: ["OffMakesNoWorkOrder"],
  },
  pm_meter_no_catch_up: {
    instance: "pm_meter",
    mutant: "no_catch_up",
    breaks: ["CatchUpKeepsUp"],
  },
  pm_shift_skips_open: {
    instance: "pm_meter",
    mutant: "shift_skips_open",
    breaks: ["ShiftKeepsUseLeft"],
  },
  pm_complete_repeats_recorded: {
    instance: "pm_meter",
    mutant: "complete_repeats_recorded",
    breaks: ["FixedGridOnce"],
  },
  pm_complete_opens_behind: {
    instance: "pm_meter",
    mutant: "complete_repeats_recorded",
    breaks: ["NeverBehind"],
  },
  pm_floating_leaves_due: {
    instance: "pm_meter",
    mutant: "complete_leaves_due",
    breaks: ["NeverBehind"],
  },
  pm_both_leaves_due: {
    instance: "pm_both",
    mutant: "complete_leaves_due",
    breaks: ["NeverBehind"],
  },
  pm_other_trigger_keeps_grid: {
    instance: "pm_both",
    mutant: "other_trigger_keeps_grid",
    breaks: ["NeverBehind"],
  },
  pm_correct_repeats_completed: {
    instance: "pm_meter",
    mutant: "correct_repeats_completed",
    breaks: ["FixedGridOnce"],
  },
  pm_correct_by_cycle: {
    instance: "pm_meter",
    mutant: "correct_by_cycle",
    breaks: ["LateReadingCorrectsNextDue"],
  },
  pm_both_correct_by_cycle: {
    instance: "pm_both",
    mutant: "correct_by_cycle",
    breaks: ["LateReadingCorrectsNextDue"],
  },
  pm_correct_ignored: {
    instance: "pm_meter",
    mutant: "correct_ignored",
    breaks: ["LateReadingCorrectsNextDue"],
  },
  pm_correct_skips_open: {
    instance: "pm_meter",
    mutant: "correct_skips_open",
    breaks: ["LateReadingCorrectsNextDue"],
  },
  pm_correct_recreates: {
    instance: "pm_meter",
    mutant: "correct_recreates",
    breaks: ["LateReadingCorrectsNextDue"],
  },
  pm_correct_after_skip: {
    instance: "pm_meter",
    mutant: "correct_after_skip",
    breaks: ["MeterDueKept"],
  },
  pm_resume_restarts_meter: {
    instance: "pm_both",
    mutant: "resume_restarts_meter",
    breaks: ["MeterDueKept"],
  },
  pm_off_moves_meter: {
    instance: "pm_both",
    mutant: "off_moves_meter",
    breaks: ["MeterDueKept"],
  },
  pm_tie_to_meter: {
    instance: "pm_both",
    mutant: "tie_to_meter",
    breaks: ["GoverningTriggerMovesOn"],
  },
  pm_raw_amounts: {
    instance: "pm_both",
    mutant: "raw_amounts",
    breaks: ["GoverningTriggerMovesOn"],
  },
  pm_other_trigger_keeps_due: {
    instance: "pm_both",
    mutant: "other_trigger_keeps_due",
    breaks: ["GoverningTriggerMovesOn"],
  },
  pm_off_keeps_time: {
    instance: "pm_both",
    mutant: "off_keeps_time",
    breaks: ["GoverningTriggerMovesOn"],
  },
  pm_score_on_calendar: {
    instance: "pm_both",
    mutant: "score_on_calendar",
    breaks: ["ScoredOnGoverningTrigger"],
  },
  pm_wait_for_both: {
    instance: "pm_both",
    mutant: "wait_for_both",
    breaks: ["NeverBehind"],
  },
  pm_both_no_catch_up: {
    instance: "pm_both",
    mutant: "no_catch_up",
    breaks: ["CatchUpKeepsUp"],
  },
  // An imported PM's assets change before its schedule starts (#1018): apps/server/src/pms.ts
  // before the fix, a start only once every stop is Retired, then startAt in pm-plan-edit.ts.
  pm_early_retire_forgotten: {
    instance: "pm",
    mutant: "early_retire_forgotten",
    breaks: ["RetiredStopStaysOff"],
  },
  pm_early_retire_waits_for_all: {
    instance: "pm",
    mutant: "early_retire_waits_for_all",
    breaks: ["RetiredStopStaysOff"],
  },
  pm_early_start_ends_on: {
    instance: "pm",
    mutant: "early_start_ends_on",
    breaks: ["ImportStartsSwitchedOff"],
  },
  pm_early_start_keeps_order: {
    instance: "pm",
    mutant: "early_start_keeps_order",
    breaks: ["ImportStartsSwitchedOff"],
  },
  // A route's stops and checkpoints (#522).
  pm_restop_keeps_checkpoints: {
    instance: "pm_route",
    mutant: "restop_keeps_checkpoints",
    breaks: ["CheckpointsFollowRoute"],
  },
  pm_restop_keeps_paused_order: {
    instance: "pm_route",
    mutant: "restop_keeps_paused_order",
    breaks: ["NoOrderWhenAllPaused"],
  },
  pm_restop_without_resume: {
    instance: "pm_route",
    mutant: "restop_without_resume",
    breaks: ["NeverBehind"],
  },
  pm_restop_forgotten: {
    instance: "pm_route",
    mutant: "restop_forgotten",
    breaks: ["NewStopsTakenAtEnd"],
  },
  pm_edit_moves_open_order: {
    instance: "pm_route",
    mutant: "edit_moves_open_order",
    breaks: ["OpenOrderKeepsItsStops"],
  },
  // #1032 before 9b36394d: a route whose open order's stops were all Retired ended, though
  // it had been edited to new ones.
  pm_old_stops_end_route: {
    instance: "pm_route",
    mutant: "old_stops_end_route",
    breaks: ["EndsOnlyWhenAllRetired"],
  },
  pm_checkpoint_scored_by_close: {
    instance: "pm_route",
    mutant: "checkpoint_scored_by_close",
    breaks: ["CheckpointScoredOnItsDay"],
  },
  pm_checkpoint_day_unheld: {
    instance: "pm_route",
    mutant: "checkpoint_day_unheld",
    breaks: ["CheckpointScoredOnItsDay"],
  },
  pm_stop_skip_skips_cycle: {
    instance: "pm_route",
    mutant: "stop_skip_skips_cycle",
    breaks: ["StopSkipIsNotCycleSkip"],
  },
  pm_no_weekly_minimum: {
    instance: "pm_weekly",
    mutant: "no_weekly_minimum",
    breaks: ["WeeklyWindowAtLeastADay"],
  },
  pm_meter_weekly_minimum: {
    instance: "pm_weekly_both",
    mutant: "meter_weekly_minimum",
    breaks: ["ScoredOnGoverningTrigger"],
  },
  pm_checkpoint_share_window: {
    instance: "pm_weekly_route",
    mutant: "checkpoint_share_window",
    breaks: ["CheckpointScoredOnItsDay"],
  },
};

// Each witness says something interesting never happens; TLC must find it happening, so the
// rules are not passing on a model that never reaches the cases they guard.
const WITNESSES = {
  NeverSynced: "phones",
  NeverRetriedAfterAnswerLost: "phones",
  NeverDiscardedLocalRefusal: "restore",
  NeverUpdatedAndRetried: "restore",
  NeverResentAfterDownload: "restore",
  NeverRestoredNoteAccepted: "document_note",
  NeverQueuedAtEnd: "access",
  NeverLateEntryAccepted: "access",
  NeverEditRefused: "access",
  NeverDiscardedAsViewer: "access",
  NeverSettledFirst: "clash",
  NeverLateChoice: "clash",
  NeverKeptForReview: "guest",
  NeverKeptAfterSecondEnd: "guest",
  NeverCorrectedTwice: "resend",
  NeverRefusedAgainUnheard: "resend",
  NeverRefusedAgainReplayed: "resend",
  NeverCorrectedAfterDiscard: "resend",
  NeverDiscardedFromPhone: "resend",
  NeverClosedWhileMissing: "media",
  NeverClearedAfterClose: "media",
  NeverLostForGood: "media",
  NeverClosedAutomatically: "media",
  NeverDoubted: "fix",
  NeverDoubtedByNo: "fix",
  NeverDoubtedByUnsure: "fix",
  NeverOneDismissedOneWaits: "fix",
  NeverOneAcceptedOneDismissed: "fix",
  NeverAllDismissed: "fix",
  NeverAcceptedWhenClosed: "fix",
  NeverYesKeptUnderMark: "fix",
  NeverAcceptedAfterReopen: "fix",
  NeverEarlierRoundWaits: "fix",
  NeverLateYesCounted: "fix",
  NeverResolvedAfterReject: "fix",
  NeverResolvedAgainLater: "fix",
  NeverSupervisorOverDoubt: "fix",
  NeverInTimeBeforeAutoClose: "fix",
  NeverOnTime: "pm",
  NeverEarly: "pm",
  NeverLate: "pm",
  NeverOverdue: "pm",
  NeverSkipped: "pm",
  NeverPaused: "pm",
  NeverSwitchedOff: "pm",
  NeverOverdueTwice: "pm",
  NeverRouteCancelledAsPaused: "pm",
  NeverAssetRetiredEnd: "pm",
  NeverRouteRetiredEnd: "pm",
  NeverResumedAfterPause: "pm",
  NeverDueOnStartDay: "pm",
  NeverResumedAfterPausedSkip: "pm",
  NeverStartedSwitchedOff: "pm",
  NeverRaisedNow: "pm",
  NeverImportStartedEnded: "pm",
  NeverImportedRouteStartedEnded: "pm",
  NeverImportedRouteStartedWithoutStop: "pm",
  NeverImportStartedPaused: "pm",
  NeverShiftedWhileOpen: "pm_meter",
  NeverCorrectedWhileOpen: "pm_meter",
  NeverCorrectedAfterCatchUp: "pm_meter",
  NeverFloatingOpensDue: "pm_meter",
  NeverCombinedOpensDue: "pm_both_late",
  NeverMeterGoverns: "pm_both",
  NeverMeterEndsPaused: "pm_both",
  NeverCalendarEndsPaused: "pm_both",
  NeverStopSkipped: "pm_route",
  NeverStopsScoredApart: "pm_route",
  NeverEditWaited: "pm_route",
  NeverStopsApplied: "pm_route",
  NeverEditResumed: "pm_route",
  NeverApplyCancelledAsPaused: "pm_route",
  NeverWentOnWithNewStops: "pm_route",
  NeverWeeklyOnTimeDayBefore: "pm_weekly",
  NeverWeeklyOnTimeDayAfter: "pm_weekly",
  NeverStopOnTimeBeforeDue: "pm_weekly_route",
};

// The files that hold a modelled step: they work out, write or refuse a value a model variable
// stands for. SKILL.md's coverage tables name the functions, and
// "What --touches covers" says why the close calls are left out.
const COVERED = [
  "apps/server/src/documents.ts",
  "apps/server/src/access.ts",
  "apps/mobile/src/documents/DocumentForms.tsx",
  "apps/mobile/src/documents/offline-notes.ts",
  "apps/mobile/src/documents/document-shelf.ts",
  "apps/mobile/src/documents/api.ts",
  "apps/server/src/sync.ts",
  "apps/server/src/people.ts",
  "apps/server/src/auth.ts",
  "apps/server/src/conflicts.ts",
  // Each synced table's guest grant, late entries, accept locks and inbox record.
  "apps/server/src/sync/index.ts",
  "apps/server/src/sync/types.ts",
  "apps/server/src/sync/shared.ts",
  "apps/server/src/sync/core.ts",
  "apps/server/src/sync/assets.ts",
  "apps/server/src/sync/work-orders.ts",
  "apps/server/src/sync/parts.ts",
  "apps/server/src/sync/comments.ts",
  "apps/server/src/sync/requests.ts",
  "apps/server/src/sync/pms.ts",
  "apps/server/src/checklists.ts",
  "apps/server/src/temporary-fixes.ts",
  "apps/server/src/other-cost.ts",
  "apps/server/src/comments.ts",
  "apps/server/src/work-order-time.ts",
  "apps/server/src/meters.ts",
  "apps/server/src/meter-history.ts",
  "packages/db/src/records.ts",
  "packages/session/src/review.ts",
  "packages/session/src/temporary-fixes.ts",
  "packages/session/src/work-order-lifecycle.ts",
  "apps/mobile/src/inbox/model.ts",
  "packages/sync/src/protocol.ts",
  "packages/sync/src/device/store.ts",
  "packages/sync/src/device/engine.ts",
  "apps/mobile/src/sync/lane.ts",
  "apps/mobile/src/sync/person-store.ts",
  "apps/mobile/src/SignedIn.tsx",
  "apps/server/src/media.ts",
  "apps/server/src/work-orders.ts",
  "apps/server/src/close-out.ts",
  "packages/sync/src/device/media.ts",
  "packages/session/src/media.ts",
  "packages/session/src/pm-compliance.ts",
  "packages/session/src/pm-schedule.ts",
  "packages/session/src/pm-meter.ts",
  "packages/session/src/pm-plan-edit.ts",
  "packages/session/src/meters.ts",
  "packages/session/src/meter-forecast.ts",
  "packages/session/src/routes.ts",
  "apps/server/src/pms.ts",
  "apps/server/src/pm-routes.ts",
  "apps/server/src/route-checkpoints.ts",
  "apps/server/src/assets.ts",
];

// The modelled steps the database holds. An applied migration never changes, so a new one
// that names one of these is what can change the step.
const COVERED_SQL = [
  "sync_change",
  "sync_conflict_review_once",
  "hum_refusal_target",
  "hum_end_guest_access",
  "hum_ended_guest_site",
  "hum_work_order_rules",
  "hum_work_order_move_allowed",
  "hum_media_rules",
  "hum_media_part_rules",
  "media_part_once",
  "media_missing_unverified",
  "hum_work_order_media_gate",
  "work_order_one_open_pm",
  "work_order_pm_cycle",
  "hum_work_order_pm_stamp",
  "pm_cycle_outcome",
  "hum_pm_import_originals",
  "hum_pm_import_procedures",
  "hum_document_version_replaces",
  "hum_pm_procedures_approved",
  "hum_work_order_pm_procedures",
  "hum_work_order_checkpoint_rules",
  "hum_checkpoint_result_rules",
  "work_order_checkpoint_asset_once",
  "hum_accepting",
  "hum_guest_on_work",
  "hum_work_order_time_rules",
  "hum_temporary_fix_record_rules",
  "hum_asset_place",
  "hum_asset_tree_check",
  // Every new table's triggers call these, so only a new definition counts.
  "(?:CREATE|REPLACE) FUNCTION hum_(?:record_stamp|add_only_stamp|current_actor|record_audit)",
];
const MIGRATIONS = "packages/db/migrations";

const here = path.dirname(fileURLToPath(import.meta.url));
const modelDir = path.join(here, "..", "model");
const repo = spawnSync("git", ["rev-parse", "--show-toplevel"], {
  cwd: here,
  encoding: "utf8",
}).stdout.trim();

function arg(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}

async function tlcJar() {
  const dir = path.join(
    repo || path.join(here, "..", "..", "..", ".."),
    ".hum",
    "tools",
  );
  const jar = path.join(dir, `tla2tools-${TLC_VERSION}.jar`);
  if (!existsSync(jar)) {
    mkdirSync(dir, { recursive: true });
    const answer = await fetch(TLC_URL);
    if (!answer.ok) throw new Error(`TLC download failed: ${answer.status}`);
    writeFileSync(jar, Buffer.from(await answer.arrayBuffer()));
  }
  const sum = createHash("sha256").update(readFileSync(jar)).digest("hex");
  if (sum !== TLC_SHA256)
    throw new Error(`${jar} has SHA-256 ${sum}, expected ${TLC_SHA256}`);
  return jar;
}

function onlyRules(text, rules) {
  const start = text.indexOf("INVARIANTS");
  const end = text.indexOf("CHECK_DEADLOCK");
  const kept = [];
  for (const section of text.slice(start, end).split(/^(?=\w)/m)) {
    const [head, ...lines] = section.trimEnd().split("\n");
    const named = lines.filter((line) => rules.includes(line.trim()));
    if (named.length) kept.push(head, ...named);
  }
  for (const rule of rules)
    if (!kept.includes(`  ${rule}`)) throw new Error(`no rule ${rule}`);
  return `${text.slice(0, start)}${kept.join("\n")}\n${text.slice(end)}`;
}

function config(instance, mutant, witness, rules) {
  const { spec, maxPushes, maxGen, constants = {} } = INSTANCES[instance];
  let base = readFileSync(path.join(modelDir, `${spec}.cfg`), "utf8");
  for (const [name, value] of Object.entries(constants)) {
    const line = new RegExp(`^  ${name} = .*$`, "m");
    if (!line.test(base)) throw new Error(`${spec}.cfg has no ${name}`);
    base = base.replace(line, `  ${name} = ${value}`);
  }
  if (witness)
    base = base.replace(
      /INVARIANTS[\s\S]*?(?=CHECK_DEADLOCK)/,
      `INVARIANTS\n  ${witness}\n`,
    );
  else if (rules) base = onlyRules(base, rules);
  return base
    .replace(/Instance = "\w+"/, `Instance = "${instance}"`)
    .replace(/MaxPushes = \d+/, `MaxPushes = ${maxPushes}`)
    .replace(/MaxGen = \d+/, `MaxGen = ${maxGen}`)
    .replace(/Mutant = "\w+"/, `Mutant = "${mutant}"`);
}

function run(jar, out, instance, mutant, { witness, rules } = {}) {
  const name = witness
    ? `${instance}-${witness}`
    : mutant === "none"
      ? instance
      : `${instance}-${mutant}`;
  const dir = path.join(out, name);
  const { spec } = INSTANCES[instance];
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `${spec}.tla`),
    readFileSync(path.join(modelDir, `${spec}.tla`)),
  );
  writeFileSync(
    path.join(dir, `${spec}.cfg`),
    config(instance, mutant, witness, rules),
  );
  mkdirSync(path.join(dir, "tmp"), { recursive: true });
  const started = Date.now();
  const tlc = spawnSync(
    process.env.JAVA || "java",
    [
      "-XX:+UseParallelGC",
      // TLC unpacks its standard modules into the temp dir; a shared one breaks parallel runs.
      `-Djava.io.tmpdir=${path.join(dir, "tmp")}`,
      "-cp",
      jar,
      "tlc2.TLC",
      "-workers",
      "auto",
      "-metadir",
      path.join(dir, "states"),
      "-config",
      `${spec}.cfg`,
      `${spec}.tla`,
    ],
    { cwd: dir, encoding: "utf8", maxBuffer: 1 << 30 },
  );
  const output = `${tlc.stdout}${tlc.stderr}`;
  writeFileSync(path.join(dir, "tlc.out"), output);
  const broken =
    output.match(
      /(?:Invariant|Action property|Temporal property) (\w+) is violated/,
    )?.[1] ??
    (/Temporal properties were violated/.test(output)
      ? "a temporal property"
      : null);
  const states =
    output.match(
      /states generated, ([\d,]+) distinct states found, 0 states left/,
    )?.[1] ?? "?";
  const passed = /Model checking completed\. No error has been found\./.test(
    output,
  );
  return {
    name,
    passed,
    broken,
    states,
    seconds: Math.round((Date.now() - started) / 1000),
    log: path.join(dir, "tlc.out"),
    error:
      !passed && !broken
        ? output
            .split("\n")
            .filter((l) => /rror/.test(l))
            .slice(0, 5)
            .join("\n")
        : null,
  };
}

if (process.argv.includes("--touches")) {
  const rev = arg("--touches");
  if (!rev) throw new Error("--touches needs a revision, such as origin/main");
  const gone = COVERED.filter((file) => !existsSync(path.join(repo, file)));
  if (gone.length)
    throw new Error(
      `COVERED names files that are gone; find where their steps moved:\n${gone.join("\n")}`,
    );
  const changed = spawnSync(
    "git",
    ["diff", "--name-only", "--merge-base", rev, "--", ...COVERED, MIGRATIONS],
    { cwd: repo, encoding: "utf8" },
  );
  if (changed.status !== 0) throw new Error(changed.stderr);
  const names = new RegExp(`\\b(${COVERED_SQL.join("|")})\\b`);
  const files = changed.stdout
    .split("\n")
    .filter(Boolean)
    .filter(
      (file) =>
        COVERED.includes(file) ||
        !existsSync(path.join(repo, file)) ||
        names.test(readFileSync(path.join(repo, file), "utf8")),
    );
  console.log(
    files.length
      ? `Covered code changed since ${rev}; compare the diff with the model (SKILL.md, "When a change needs it"):\n${files.join("\n")}`
      : `No covered code changed since ${rev}.`,
  );
  process.exit(0);
}

const out = arg("--out")
  ? path.resolve(arg("--out"))
  : mkdtempSync(path.join(tmpdir(), "hum-sync-model-"));
mkdirSync(out, { recursive: true });
const jar = await tlcJar();
let failed = false;

if (process.argv.includes("--witnesses")) {
  for (const [witness, instance] of Object.entries(WITNESSES)) {
    const r = run(jar, out, instance, "none", { witness });
    const reached = r.broken === witness;
    if (!reached) failed = true;
    console.log(
      `${reached ? "reached" : "UNREACHED"}  ${witness} (${instance}) [${r.seconds}s] ${r.log}`,
    );
  }
} else if (process.argv.includes("--mutants")) {
  for (const [mutant, { instance, breaks, ...rest }] of Object.entries(
    MUTANTS,
  )) {
    const r = run(jar, out, instance, rest.mutant ?? mutant, {
      rules: breaks,
    });
    const caught = breaks.includes(r.broken);
    if (!caught) failed = true;
    console.log(
      `${caught ? "caught" : "MISSED"}  ${mutant} (${instance}): ${r.broken ? `broke ${r.broken}` : r.passed ? "passed" : `TLC error\n${r.error}`}, expected ${breaks.join(" or ")} [${r.seconds}s] ${r.log}`,
    );
  }
} else {
  const instance = arg("--instance");
  for (const name of instance ? [instance] : DEFAULT_INSTANCES) {
    if (!INSTANCES[name]) throw new Error(`unknown instance ${name}`);
    const r = run(jar, out, name, "none");
    if (!r.passed) failed = true;
    console.log(
      `${r.passed ? "pass" : "FAIL"}  ${name}: ${r.states} distinct states [${r.seconds}s]${r.broken ? ` broke ${r.broken}` : ""}${r.error ? `\n${r.error}` : ""} ${r.log}`,
    );
  }
}
process.exit(failed ? 1 : 0);
