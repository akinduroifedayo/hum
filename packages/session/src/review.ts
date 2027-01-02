import { perLanguage } from "@hum/i18n";
import { englishRecordText, t } from "@hum/i18n/session";
import {
  type Planned,
  parseDowntimeCommand,
  plannedChoices,
} from "./asset-downtime.ts";
import { checklistValueOf } from "./checklist.ts";
import { failedComponentLabel } from "./close-out.ts";
import { conflictFieldLabel } from "./conflicts.ts";
import { isObject } from "./parse.ts";
import { movementMoney, pendingStockReview } from "./part-issue.ts";
import { isRequestState } from "./requests.ts";
import {
  type FailedAnswer,
  failedChoices,
  failedLabel,
  failedQuestion,
  stopReasonLabel,
} from "./stop-answers.ts";
import { plannedLabel } from "./stop-view.ts";
import { parseTriageDecision } from "./triage.ts";
import {
  nextStatus,
  parseWorkOrderMove,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import { isPriority, parsePriorityChange } from "./work-order-priority.ts";
import {
  parseReadinessCommand,
  readinessCheckLabels,
  readinessOf,
  readinessStateWords,
} from "./work-order-readiness.ts";

/**
 * `signed_off`: a checklist result that reached Hum after the sign-off (WO
 * rule 22). `completed`: an entry made before its author's device saw
 * someone else mark the work order Complete (WO rule 18, #177).
 */
export type LateReason =
  | "retired"
  | "access_ended"
  | "closed"
  | "cancelled"
  | "completed"
  | "signed_off"
  | "count_discrepancy"
  | "count_timing"
  | "count_replayed";

const LATE_REASONS: readonly LateReason[] = [
  "retired",
  "access_ended",
  "closed",
  "cancelled",
  "completed",
  "signed_off",
  "count_discrepancy",
  "count_timing",
  "count_replayed",
];

export function isLateReason(value: unknown): value is LateReason {
  return LATE_REASONS.includes(value as LateReason);
}

/**
 * A count that waits for approval, so it is not late: its value met the
 * site's approval limit, or its guest's access had ended (Parts rule 10).
 */
export function isApprovalHold({
  table_name,
  late_reason,
}: {
  table_name: string;
  late_reason: LateReason;
}): boolean {
  return (
    late_reason === "count_discrepancy" ||
    (table_name === "part_bin_count" && late_reason === "access_ended")
  );
}

export type ReviewResolution = "accepted" | "noted" | "rejected";

/** A rejection's reason, which the author sees: 1 to 500 characters. */
export const MAX_REJECT_REASON_LENGTH = 500;

export function rejectReasonProblem(
  text: string | null,
): "blank" | "too_long" | null {
  const trimmed = (text ?? "").trim();
  if (trimmed === "") return "blank";
  return [...trimmed].length > MAX_REJECT_REASON_LENGTH ? "too_long" : null;
}

export interface ReviewMarker {
  id: string;
  site_id: string;
  table_name: string;
  record_id: string;
  status: "open" | "resolved";
  version: number;
}

export interface ReviewDetail extends ReviewMarker {
  late_reason: LateReason;
  /** When the asset was Retired or the access ended, by Hum's clock. */
  late_at: string;
  /** The record's values for the entry's fields when it arrived; null for a new record. */
  late_was: Record<string, unknown> | null;
  /**
   * The change as it was sent. A Conflict Inbox choice (#240) is `choice`,
   * with `fields` the one field and the value its author picked.
   */
  op: "create" | "update" | "command" | "choice";
  fields: Record<string, unknown>;
  /** A held count's variance at the average it was judged on; left out without cost access. */
  cost_variance?: { amount: string; currency: string };
  /** For a choice: the clashed field and which side its author kept. */
  choice?: LateChoice | null;
  change_id: string;
  client_person_id: string;
  client_name: string | null;
  client_device: "web" | "phone" | null;
  client_made_at: string | null;
  client_made_offline: boolean;
  client_received_at: string;
  resolution: ReviewResolution | null;
  resolved_by: string | null;
  resolved_name: string | null;
  resolved_at: string | null;
  reject_reason: string | null;
  /** The change that carried the decision: what its Undo names. */
  resolved_change_id?: string | null;
  /**
   * Decided, and Hum still takes its maker's Undo: nothing is written to
   * the record until the Undo time is over (Foundation rule 14).
   */
  pending?: boolean;
}

export interface LateChoice {
  field: string;
  keep: "device" | "server" | "corrected";
}

/**
 * A late choice as Hum keeps it (`sync_conflict.late_choice`): the field,
 * the side kept and the value that side held for its author. Null for any
 * other entry.
 */
export function parseLateChoice(
  value: unknown,
): (LateChoice & { value: unknown }) | null {
  if (!isObject(value)) return null;
  const { field, keep } = value;
  if (
    typeof field !== "string" ||
    (keep !== "device" && keep !== "server" && keep !== "corrected") ||
    !Object.hasOwn(value, "value")
  )
    return null;
  return { field, keep, value: value.value };
}

export type ReviewRow =
  | ({ detail: false } & ReviewMarker)
  | ({ detail: true } & ReviewDetail);

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const RESOLUTIONS: readonly ReviewResolution[] = [
  "accepted",
  "noted",
  "rejected",
];

/** A late entry from a pull or `GET /api/sites/:id/conflicts`; null for any other row. */
export function parseReviewRow(row: unknown): ReviewRow | null {
  if (!isObject(row) || row.route !== "review_queue") return null;
  const { id, site_id, table_name, record_id, status, version } = row;
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof table_name !== "string" ||
    typeof record_id !== "string" ||
    (status !== "open" && status !== "resolved") ||
    typeof version !== "number"
  )
    return null;
  const marker: ReviewMarker = {
    id,
    site_id,
    table_name,
    record_id,
    status,
    version,
  };
  if (row.detail !== true) return { detail: false, ...marker };
  const choice = parseLateChoice(row.late_choice);
  const op = choice ? "choice" : row.entry_op;
  const reason = row.late_reason;
  if (
    (op !== "create" &&
      op !== "update" &&
      op !== "command" &&
      op !== "choice") ||
    !LATE_REASONS.includes(reason as LateReason)
  )
    return null;
  const variance = isObject(row.cost_variance) ? row.cost_variance : null;
  const amount = text(variance?.amount);
  const currency = text(variance?.currency);
  return {
    detail: true,
    ...marker,
    ...(amount && currency && { cost_variance: { amount, currency } }),
    late_reason: reason as LateReason,
    late_at: text(row.late_at) ?? "",
    late_was: isObject(row.late_was) ? row.late_was : null,
    op,
    fields: choice
      ? { [choice.field]: choice.value }
      : isObject(row.entry_fields)
        ? row.entry_fields
        : {},
    choice: choice && { field: choice.field, keep: choice.keep },
    change_id: text(row.change_id) ?? "",
    client_person_id: text(row.client_person_id) ?? "",
    client_name: text(row.client_name),
    client_device:
      row.client_device === "web" || row.client_device === "phone"
        ? row.client_device
        : null,
    client_made_at: text(row.client_made_at),
    client_made_offline: row.client_made_offline === true,
    client_received_at:
      text(row.client_received_at) ?? text(row.created_at) ?? "",
    resolution: RESOLUTIONS.includes(row.resolution as ReviewResolution)
      ? (row.resolution as ReviewResolution)
      : null,
    resolved_by: text(row.resolved_by),
    resolved_name: text(row.resolved_name),
    resolved_at: text(row.resolved_at),
    reject_reason: text(row.reject_reason),
    resolved_change_id: text(row.resolved_change_id),
    pending: status === "resolved" && text(row.undo_until) !== null,
  };
}

/**
 * What accepting does (Foundation rules 5 and 14): an entry that arrived on
 * a Retired asset stays a note even if the asset was restored since, and
 * a review decision never changes a Retired asset.
 */
/** Checklist records a phone adds (#171): judged by their work order's status. */
export const CHECKLIST_TABLES: readonly string[] = [
  "checklist_result",
  "checklist_signoff",
  // A route stop's done or skipped (#522), judged the same way.
  "checkpoint_result",
];

/**
 * Entries that belong to one work order (#177): judged by the work order's
 * status, and by its asset when the asset is Retired.
 */
export const WORK_ORDER_ENTRY_TABLES: readonly string[] = [
  "work_order",
  "work_order_closeout",
  "work_order_time",
  "media",
  ...CHECKLIST_TABLES,
  "work_order_other_cost",
  "serial_spare_action",
  "serial_spare_repair_cycle",
  "meter_reading",
  "temporary_fix_record",
];

/**
 * `attach` writes the entry and leaves the status and any PM cycle outcome
 * as they are (WO rule 18): time and files on a Cancelled work order, or on
 * a work order whose asset is Retired, and late evidence about a temporary fix
 * on any (#1726).
 */
export type AcceptEffect =
  | "keep_as_note"
  | "attach_as_note"
  | "reopen_then_apply"
  | "attach"
  | "apply";

export function acceptEffect(
  entry: Pick<ReviewDetail, "late_reason" | "table_name">,
  recordState: string | null,
  assetRetired = false,
): AcceptEffect {
  if (
    entry.late_reason === "count_timing" ||
    entry.late_reason === "count_replayed"
  )
    return "keep_as_note";
  if (entry.table_name === "meter_reading") return "attach";
  // Late evidence about a temporary fix (#1726) says what an earlier finish was
  // worth. It is saved as its author's and never reopens or moves the job, nor
  // a Retired asset.
  if (entry.table_name === "temporary_fix_record") return "attach";
  if (entry.table_name === "part_movement")
    return entry.late_reason === "retired" ||
      assetRetired ||
      recordState === "cancelled"
      ? "attach"
      : recordState === "closed"
        ? "reopen_then_apply"
        : "apply";
  // A Retired asset wins over Closed (#153): time and files attach, the
  // rest is kept as a note with its fields unchanged (Foundation rule 14's
  // label), and the work order is never reopened.
  if (
    (entry.late_reason === "retired" || assetRetired) &&
    WORK_ORDER_ENTRY_TABLES.includes(entry.table_name)
  )
    return entry.table_name === "work_order_time" ||
      entry.table_name === "media"
      ? "attach"
      : "keep_as_note";
  // An accepted new file reopens Closed work, and attaches to Cancelled work.
  if (entry.table_name === "media")
    return recordState === "closed"
      ? "reopen_then_apply"
      : recordState === "cancelled"
        ? "attach"
        : "apply";
  // Late time is judged by its work order's status: filed as entered,
  // after a reopen when the work order is Closed (#158, WO rule 18).
  if (entry.table_name === "work_order_time")
    return recordState === "closed"
      ? "reopen_then_apply"
      : recordState === "cancelled"
        ? "attach"
        : "apply";
  // Checklist entries and other costs on Cancelled work stay as notes.
  if (
    CHECKLIST_TABLES.includes(entry.table_name) ||
    entry.table_name === "work_order_other_cost" ||
    entry.table_name === "serial_spare_action" ||
    entry.table_name === "serial_spare_repair_cycle"
  )
    return recordState === "closed"
      ? "reopen_then_apply"
      : recordState === "cancelled"
        ? "attach_as_note"
        : "apply";
  // A close-out is judged by its work order's status, like the work order (#162).
  const onWorkOrder =
    entry.table_name === "work_order" ||
    entry.table_name === "work_order_closeout";
  if (
    entry.late_reason === "cancelled" ||
    (onWorkOrder && recordState === "cancelled")
  )
    return "attach_as_note";
  if (
    entry.late_reason === "retired" ||
    (entry.table_name === "asset" && recordState === "retired")
  )
    return "keep_as_note";
  // Closed now, whatever made it late: accepting reopens it first.
  if (onWorkOrder && recordState === "closed") return "reopen_then_apply";
  return "apply";
}

export function isNoteEffect(
  effect: AcceptEffect,
): effect is "keep_as_note" | "attach_as_note" {
  return effect === "keep_as_note" || effect === "attach_as_note";
}

export const LATE_ENTRY_REOPEN_REASON = englishRecordText(
  "session.review.LATE_ENTRY_REOPEN_REASON",
);

export function lateEntriesOf<T extends ReviewMarker>(
  rows: Iterable<T>,
  table: string,
  recordId: string,
): T[] {
  return [...rows].filter(
    (r) =>
      r.status === "open" && r.table_name === table && r.record_id === recordId,
  );
}

export interface WasNow {
  field: string;
  was: unknown;
  now: unknown;
}

const COMMAND_FIELDS: Record<string, Array<[string, string]>> = {
  state: [["state", "to"]],
  move: [
    ["location_id", "to.location_id"],
    ["parent_id", "to.parent_id"],
  ],
  retire: [["state", "retired"]],
  restore: [["state", "in_storage"]],
  score: [["criticality", "to"]],
};

const COMMAND_LABELS: Record<string, string> = perLanguage(() => ({
  state: t("session.review.COMMAND_LABELS.state"),
  location_id: t("session.review.COMMAND_LABELS.location_id"),
  parent_id: t("session.review.COMMAND_LABELS.parent_id"),
  criticality: t("session.review.COMMAND_LABELS.criticality"),
}));

function commandValue(fields: Record<string, unknown>, path: string): unknown {
  if (path === "retired" || path === "in_storage") return path;
  let value: unknown = fields;
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null) return null;
    value = (value as Record<string, unknown>)[key];
  }
  return value ?? null;
}

/**
 * The record fields an asset or work order command would set, by column,
 * or null for a command that sets none (a choice, a flag's handling).
 */
export function commandFields(
  table: string,
  fields: Record<string, unknown>,
): Record<string, unknown> | null {
  if (table === "work_order") {
    const change = parsePriorityChange(fields);
    if (change) return { priority: change.to };
    const readiness = parseReadinessCommand(fields);
    if (readiness)
      return readiness.kind === "readiness_mark"
        ? { readiness: { [readiness.check]: { met: readiness.met } } }
        : null;
    const move = parseWorkOrderMove(fields);
    return { status: (move && nextStatus(move.from, move.kind)?.to) ?? null };
  }
  const paths =
    table === "asset" && typeof fields.kind === "string"
      ? COMMAND_FIELDS[fields.kind]
      : undefined;
  if (!paths) return null;
  return Object.fromEntries(
    paths.map(([field, path]) => [field, commandValue(fields, path)]),
  );
}

const REQUEST_STATES = perLanguage(
  () =>
    ({
      sent: t("session.review.REQUEST_STATES.sent"),
      approved: t("session.review.REQUEST_STATES.approved"),
      merged: t("session.review.REQUEST_STATES.merged"),
      rejected: t("session.review.REQUEST_STATES.rejected"),
    }) as const,
);

const TRIAGE_STATES = {
  approve: "approved",
  merge: "merged",
  reject: "rejected",
} as const;

/**
 * For a late entry about a temporary fix, the codes of the work orders it
 * names, each only when the reader can open that one.
 */
export interface TemporaryFixCodes {
  /** The one the fix was made on. */
  fix?: unknown;
  /** The one an answer speaks of. */
  answering?: unknown;
}

export function wasNowOf(
  entry: Pick<ReviewDetail, "table_name" | "op" | "fields" | "late_was"> &
    Partial<ReviewDetail>,
  { fix: fixCode, answering }: TemporaryFixCodes = {},
): WasNow[] {
  const was = entry.late_was;
  if (entry.table_name === "part_bin_count") {
    const observed = entry.fields.counted_quantity ?? entry.fields.quantity;
    const details =
      entry.late_reason === "count_timing"
        ? {
            counted_quantity: observed,
            counted_at: entry.fields.counted_at,
            movement_quantity: entry.fields.movement_quantity,
          }
        : {
            counted_quantity: observed,
            ...(entry.late_reason === "access_ended"
              ? { counted_at: entry.client_made_at }
              : { proposed_adjustment: entry.fields.proposed_adjustment }),
            ...(entry.cost_variance && {
              cost_variance: movementMoney(
                entry.cost_variance.currency,
                entry.cost_variance.amount,
              ),
            }),
            reason: entry.fields.reason,
          };
    return Object.entries(details).map(([field, now]) => ({
      field: conflictFieldLabel(entry.table_name, field),
      now,
      was:
        field === "counted_quantity"
          ? was?.expected_quantity
          : field === "cost_variance"
            ? null
            : undefined,
    }));
  }
  if (entry.table_name === "part_movement") {
    const stock = pendingStockReview({
      ...entry.fields,
      issue_id: entry.fields.issue_id ?? null,
    });
    return stock
      ? [{ field: stock.movement, was: null, now: stock.quantity }]
      : [];
  }
  if (entry.table_name === "document_note")
    return [
      {
        field: t("session.review.documentNote"),
        was: null,
        now: typeof entry.fields.note === "string" ? entry.fields.note : null,
      },
    ];
  if (entry.table_name === "checklist_result") {
    const value = checklistValueOf(entry.fields);
    const now =
      value?.kind === "pass_fail"
        ? value.outcome === "pass"
          ? t("session.review.wasNowOf.now")
          : t("session.review.wasNowOf.now.2")
        : value?.kind === "reading"
          ? String(value.reading)
          : (value?.note ?? null);
    return [
      {
        field: t("session.review.wasNowOf.field.checklistResult"),
        was: null,
        now,
      },
    ];
  }
  if (entry.table_name === "meter_reading")
    return [
      {
        field: t("session.meter.value"),
        was: null,
        now: entry.fields.value ?? null,
      },
    ];
  // Late time (#158, #177): what it does to the time worked, never its ids.
  if (entry.table_name === "work_order_time") {
    const { kind, started_at, ended_at } = entry.fields;
    const minutes =
      typeof started_at === "string" && typeof ended_at === "string"
        ? Math.max(
            0,
            Math.round(
              (Date.parse(ended_at) - Date.parse(started_at)) / 60_000,
            ),
          )
        : null;
    return [
      {
        field: t("session.review.wasNowOf.field.time"),
        was: null,
        now:
          kind === "start"
            ? t("session.review.wasNowOf.now.timerStarted")
            : kind === "stop"
              ? t("session.review.wasNowOf.now.timerStopped")
              : t("session.review.wasNowOf.now.timeAdded", {
                  minutes: minutes ?? 0,
                }),
      },
    ];
  }
  if (entry.table_name === "comment" || entry.table_name === "comment_version")
    return [
      {
        field: t("session.review.comment"),
        was: null,
        now:
          typeof entry.fields.body === "string"
            ? entry.fields.body
            : t("session.review.commentWithdrawn"),
      },
    ];
  // A late photo or recording (#177): what it is, never its digest or parts.
  if (entry.table_name === "media")
    return [
      {
        field: t("session.review.wasNowOf.field.file"),
        was: null,
        now:
          entry.fields.kind === "recording"
            ? t("session.review.wasNowOf.now.recording")
            : t("session.review.wasNowOf.now.photo"),
      },
    ];
  if (entry.table_name === "checkpoint_result")
    return [
      {
        field: t("session.review.wasNowOf.field.checkpoint"),
        was: null,
        now:
          entry.fields.status === "skipped"
            ? t("session.review.wasNowOf.now.checkpointSkipped", {
                reason: String(entry.fields.reason ?? ""),
              })
            : t("session.review.wasNowOf.now.checkpointDone"),
      },
    ];
  if (entry.table_name === "checklist_finding_response") {
    const { reason } = entry.fields;
    return [
      typeof reason === "string"
        ? { field: t("session.findings.reason"), was: null, now: reason }
        : {
            field: t("session.findings.answer"),
            was: null,
            now: t("session.findings.linked"),
          },
    ];
  }
  // What was said about a temporary fix (#1726). The entry's work order is the
  // one whose work it speaks of.
  if (entry.table_name === "temporary_fix_record") {
    const { kind, answer, reason, round, repair_round } = entry.fields;
    const [fixJob, answeringJob] = [
      entry.fields.work_order_id,
      entry.fields.repair_id,
    ].map((id) => (typeof id === "string" ? id.toLowerCase() : null));
    return [
      {
        field: t("session.temporaryFix.field"),
        was: null,
        now:
          kind === "mark"
            ? t("session.temporaryFix.marked")
            : kind === "link"
              ? t("session.temporaryFix.linked")
              : kind === "resolve"
                ? t("session.temporaryFix.resolved")
                : answer === "yes"
                  ? t("session.temporaryFix.yes")
                  : answer === "no"
                    ? t("session.temporaryFix.no")
                    : t("session.temporaryFix.unsure"),
      },
      {
        field: t("session.temporaryFix.repairJob"),
        was: null,
        now:
          typeof fixCode !== "string"
            ? t("session.temporaryFix.madeOnHidden")
            : typeof round === "number" && round > 0
              ? t("session.temporaryFix.madeOnReopened", {
                  code: fixCode,
                  count: round,
                })
              : fixCode,
      },
      ...(typeof repair_round === "number" && repair_round > 0
        ? [
            {
              field: t("session.temporaryFix.timesReopened"),
              was: null,
              // Another job's count says whose it is, also when that job's
              // code isn't known: bare, it would read as the repair job's.
              now:
                answeringJob && answeringJob === fixJob
                  ? String(repair_round)
                  : t("session.temporaryFix.timesReopenedOn", {
                      code:
                        typeof answering === "string" && answering
                          ? answering
                          : t("session.temporaryFix.madeOnHidden"),
                      count: repair_round,
                    }),
            },
          ]
        : []),
      ...(typeof reason === "string"
        ? [
            {
              field: t("session.audit.display.temporaryFixReason"),
              was: null,
              now: reason,
            },
          ]
        : []),
    ];
  }
  if (entry.table_name === "checklist_signoff")
    return [
      {
        field: t("session.review.wasNowOf.field.checklist"),
        was: null,
        now: t("session.review.wasNowOf.now.3"),
      },
    ];
  if (entry.table_name === "asset_downtime") {
    const command =
      entry.op === "command" ? parseDowntimeCommand(entry.fields) : null;
    const fields: Record<string, unknown> = command
      ? { ...command }
      : entry.fields;
    const labels = [
      ["stopped_at", t("session.review.wasNowOf.labels")],
      ["restarted_at", t("session.review.wasNowOf.labels.2")],
      ["reason", t("session.review.wasNowOf.labels.3")],
    ] as const;
    const planned = (value: unknown) =>
      plannedChoices.includes(value as Planned)
        ? plannedLabel(value as Planned)
        : null;
    const unsure = (value: unknown) =>
      value === true ? t("session.review.stop.uncertain") : null;
    const rows = labels.flatMap(([key, field]) =>
      key in fields
        ? [{ field, was: was?.[key] ?? null, now: fields[key] }]
        : [],
    );
    if (fields.planned !== undefined)
      rows.push({
        field: t("session.review.stop.planned"),
        was: planned(was?.planned),
        now: planned(fields.planned),
      });
    if (fields.start_uncertain === true || was?.start_uncertain === true)
      rows.push({
        field: t("session.review.stop.start"),
        was: unsure(was?.start_uncertain),
        now: unsure(fields.start_uncertain),
      });
    const words = (value: unknown) =>
      isObject(value) && typeof value.text === "string" ? value.text : null;
    const failed = (value: unknown) =>
      failedChoices.includes(value as FailedAnswer)
        ? failedLabel(value as FailedAnswer)
        : null;
    for (const [key, field, show] of [
      ["stop_reason", stopReasonLabel(), words],
      ["failed", failedQuestion(), failed],
      ["component", failedComponentLabel(), words],
    ] as const)
      if (fields[key] !== undefined)
        rows.push({ field, was: show(was?.[key]), now: show(fields[key]) });
    // Never which one: the reader may not be able to open it.
    if (
      command?.kind === "downtime_link" ||
      command?.kind === "downtime_unlink"
    )
      rows.push({
        field: t("session.review.stop.workOrder"),
        was: null,
        now:
          command.kind === "downtime_link"
            ? t("session.review.stop.linked")
            : t("session.review.stop.unlinked"),
      });
    return rows;
  }
  if (entry.op === "command" && entry.table_name === "request") {
    const decision = parseTriageDecision(entry.fields);
    if (!decision) return [];
    const rows: WasNow[] = [
      {
        field: t("session.review.wasNowOf.field.requestState"),
        was: isRequestState(was?.state) ? REQUEST_STATES[was.state] : null,
        now: REQUEST_STATES[TRIAGE_STATES[decision.kind]],
      },
    ];
    if (decision.kind === "approve")
      rows.push({
        field: t("session.review.wasNowOf.field.title"),
        was: null,
        now: decision.title,
      });
    if (decision.kind === "reject")
      rows.push({
        field: t("session.review.wasNowOf.field.reason"),
        was: null,
        now: decision.reason,
      });
    return rows;
  }
  if (entry.op === "command" && entry.table_name === "work_order") {
    const change = parsePriorityChange(entry.fields);
    if (change) {
      const priority = (p: unknown) =>
        isPriority(p) ? t("session.review.wasNowOf.priority", { p }) : null;
      return [
        {
          field: t("session.review.wasNowOf.field.priority"),
          was: priority(was?.priority),
          now: priority(change.to),
        },
      ];
    }
    const readiness = parseReadinessCommand(entry.fields);
    if (readiness) {
      const was = readinessOf(entry.late_was?.readiness).find(
        (c) => c.check === readiness.check,
      );
      const now =
        readiness.kind === "readiness_mark"
          ? readiness.met
            ? t("session.review.wasNowOf.now.4")
            : t("session.review.wasNowOf.now.5")
          : readiness.applies
            ? ((was && readinessStateWords(was)) ??
              t("session.review.wasNowOf.now.5"))
            : readinessStateWords(undefined);
      return [
        {
          field: readinessCheckLabels[readiness.check],
          was: readinessStateWords(was),
          now,
        },
      ];
    }
    const to = commandFields("work_order", entry.fields)?.status;
    const label = (status: unknown) =>
      typeof status === "string" && status in workOrderStatusLabels
        ? workOrderStatusLabels[status as keyof typeof workOrderStatusLabels]
        : null;
    return [
      {
        field: t("session.review.wasNowOf.field.status"),
        was: label(was?.status),
        now: label(to),
      },
    ];
  }
  if (entry.op === "command")
    return Object.entries(
      commandFields(entry.table_name, entry.fields) ?? {},
    ).map(([field, now]) => ({
      field: COMMAND_LABELS[field] ?? field,
      was: was?.[field] ?? null,
      now,
    }));
  return Object.entries(entry.fields).map(([field, now]) => ({
    field: conflictFieldLabel(entry.table_name, field),
    was: was ? (was[field] ?? null) : undefined,
    now,
  }));
}
