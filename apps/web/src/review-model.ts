import { t as movementText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import type { MovementReviewDecision } from "@hum/session";
import {
  type AcceptEffect,
  acceptEffect,
  intervalDay,
  isApprovalHold,
  isNoteEffect,
  isWorkOrderStatus,
  type LateReason,
  type ReviewDetail,
  roleName,
  siteClock,
  type WasNow,
  WORK_ORDER_ENTRY_TABLES,
  wasNowOf,
  workOrderStatusLabels,
} from "@hum/session";
import { conflictsCopy as copy } from "./conflicts-copy.ts";
import type {
  ConflictsView,
  InboxChange,
  ReviewEntry,
} from "./conflicts-view.ts";

export interface ReviewItem {
  entry: ReviewDetail;
  record: ReviewEntry["record"];
  retirement?: ReviewEntry["retirement"];
  author?: ReviewEntry["author"];
}

export type WhyLateFilter = "any" | LateReason;
export type RecordFilter = "any" | "asset" | "location" | "work_order";

export interface ReviewQueue {
  items: ReviewItem[];
  total: number;
}

export function reviewQueueOf(
  view: ConflictsView | null,
  why: WhyLateFilter = "any",
  record: RecordFilter = "any",
): ReviewQueue {
  if (!view?.sees_all) return { items: [], total: 0 };
  return groupReviewEntries(view.review ?? [], why, record);
}

/** An author's pending entries are read-only. Reviewers already have their full queue. */
export function sentForReview(
  view: ConflictsView | null,
  personId: string,
  why: WhyLateFilter = "any",
  record: RecordFilter = "any",
): ReviewQueue {
  const entries =
    !view || view.sees_all
      ? []
      : (view.review ?? []).filter(
          ({ entry }) => entry.detail && entry.client_person_id === personId,
        );
  return groupReviewEntries(entries, why, record);
}

function groupReviewEntries(
  entries: ReviewEntry[],
  why: WhyLateFilter,
  record: RecordFilter,
): ReviewQueue {
  const open = entries.flatMap(({ entry, record, retirement, author }) =>
    entry.detail && entry.status === "open"
      ? [{ entry, record, retirement, author }]
      : [],
  );
  // Late entries come first, then counts awaiting approval, as the list groups them.
  const ordered = [
    ...open.filter(({ entry }) => !isApprovalHold(entry)),
    ...open.filter(({ entry }) => isApprovalHold(entry)),
  ];
  return {
    items: ordered.filter(
      ({ entry, record: target }) =>
        (why === "any" || entry.late_reason === why) &&
        (record === "any" ||
          entry.table_name === record ||
          (record === "work_order" &&
            (entry.table_name === "checkpoint_result" ||
              (entry.table_name === "part_movement" &&
                !!target?.work_order_id)))),
    ),
    total: open.length,
  };
}

const WHY_LATE: Record<LateReason, string> = {
  retired: copy.afterRetired,
  access_ended: copy.afterAccessEnded,
  closed: copy.afterClosed,
  cancelled: copy.afterCancelled,
  completed: copy.afterCompleted,
  signed_off: copy.afterSignedOff,
  count_discrepancy: copy.countDiscrepancy,
  count_timing: copy.countTiming,
  count_replayed: copy.countReplayed,
};

export function whyLate(reason: LateReason): string {
  return WHY_LATE[reason];
}

const ACCEPT_LABELS: Record<AcceptEffect, string> = {
  keep_as_note: copy.keepAsNote,
  attach_as_note: copy.acceptAndAttach,
  reopen_then_apply: copy.acceptAndReopen,
  attach: copy.acceptAndAttach,
  apply: copy.accept,
};

function effectOf(item: ReviewItem): AcceptEffect {
  return acceptEffect(
    item.entry,
    item.record?.state ?? null,
    item.record?.asset_retired,
  );
}

export function acceptLabel(item: ReviewItem): string {
  return ACCEPT_LABELS[effectOf(item)];
}

export function acceptsAsNote(item: ReviewItem): boolean {
  return isNoteEffect(effectOf(item));
}

/** Who made the entry and their role then, or their guest login; null when Hum doesn't know it. */
export function authorLine({ entry, author }: ReviewItem): string | null {
  const role = author?.guest
    ? copy.contractorGuest
    : author?.roles.map(roleName).join(", ");
  return role ? copy.authorThen(entry.client_name ?? copy.someone, role) : null;
}

/** A route's late checkpoint (#522): named by the checkpoint, judged by its work order. */
export function isLateCheckpoint(item: ReviewItem): boolean {
  return item.entry.table_name === "checkpoint_result";
}

/**
 * What a late entry changed, as its row, its sheet and its record show it. An
 * answer about a temporary fix has the job it speaks of as its record.
 */
export function comparisonOf({
  entry,
  record,
}: Pick<ReviewItem, "entry" | "record">): WasNow[] {
  const inspection = record?.current_fields?.inspection;
  return wasNowOf(entry, {
    proposed:
      inspection && typeof inspection === "object" && "proposed" in inspection
        ? inspection.proposed
        : undefined,
    fix: record?.current_fields?.temporary_fix_code,
    answering: record?.code,
  });
}

/** What has no page of its own, and opens its work order's. */
const OPENS_WORK_ORDER: readonly string[] = [
  "checkpoint_result",
  "part_movement",
  "checklist_finding_response",
  "checklist_finding_recheck",
  "temporary_fix_record",
];

/** The record an item opens. */
export function openTarget(
  item: ReviewItem,
): { table: string; id: string } | null {
  if (!item.record || item.entry.table_name === "request") return null;
  if (!OPENS_WORK_ORDER.includes(item.entry.table_name))
    return { table: item.entry.table_name, id: item.entry.record_id };
  const id = item.record.work_order_id;
  return id ? { table: "work_order", id } : null;
}

/** `Mon 7 Dec 14:10`, in the site's zone. */
function stamp(at: string, timeZone: string): string {
  const day = intervalDay(at, { year: false, weekday: true, timeZone });
  return `${day} ${siteClock(at, timeZone)}`;
}

/** `Ravi Patel · done Mon 7 Dec 14:10, synced Tue 8 Dec 06:02 · WO-2498 is Closed`. */
export function lateCheckpointLine(
  item: ReviewItem,
  timeZone: string,
): string | null {
  const { entry, record } = item;
  const status = record?.state;
  if (!isLateCheckpoint(item) || !record?.code || !isWorkOrderStatus(status))
    return null;
  const made = entry.client_made_at ?? entry.client_received_at;
  const ahead = Date.parse(made) > Date.parse(entry.client_received_at);
  return t(
    entry.fields.status === "skipped"
      ? "web.routes.late.skipped"
      : "web.routes.late.done",
    {
      name: entry.client_name ?? copy.someone,
      made: stamp(ahead ? entry.client_received_at : made, timeZone),
      received: stamp(entry.client_received_at, timeZone),
      code: record.code,
      status: workOrderStatusLabels[status],
    },
  );
}

/** What accepting a late checkpoint does to its work order; null when the shared words say it. */
export function lateCheckpointNote(item: ReviewItem): string | null {
  if (!isLateCheckpoint(item)) return null;
  const effect = effectOf(item);
  if (effect === "reopen_then_apply") return t("web.routes.late.reopens");
  return effect === "attach_as_note"
    ? t("web.routes.late.attaches", {
        name: item.entry.client_name ?? copy.someone,
      })
    : null;
}

export function decisionChange(
  item: ReviewItem,
  decision: MovementReviewDecision,
): InboxChange {
  return {
    table: "sync_conflict",
    record_id: item.entry.id,
    site_id: item.entry.site_id,
    op: "command",
    fields:
      decision.kind === "accept"
        ? { kind: "accept", seen: item.record?.version ?? 0 }
        : {
            kind: "reject",
            reason: decision.reason.trim(),
            ...(decision.recharge && { recharge: decision.recharge }),
          },
    base: {},
  };
}

export function decisionRefusalText(
  item: ReviewItem,
  reason: string,
  detail?: string,
): string {
  if (detail === "part_recharge_required")
    return movementText("session.part-issue.rechargeRequired");
  if (detail === "review_changed") return copy.reviewChanged;
  if (detail === "author_not_allowed")
    return copy.authorNotAllowed(item.entry.client_name ?? copy.someone);
  if (reason === "unknown_record") return copy.refusedMissing;
  return reason === "settled_first" ? copy.settledFirstPill : copy.reviewFailed;
}

/**
 * One late entry as a record shows it (#153): what was entered, why it is
 * late, when it was recorded on the device and when Hum received it. A
 * device clock ahead of receipt shows the receipt (Foundation rule 13).
 */
export interface LateCard {
  id: string;
  why: string;
  name: string;
  made: string;
  received: string;
  madeAhead: boolean;
  rows: WasNow[];
  /** A count awaiting approval, so not late. */
  approvalHold: boolean;
}

export interface LateOnRecord {
  open: number;
  itemId: string | null;
  rejected: { by: string; reason: string } | null;
  /** The open entries this person may read: their own, or every one for a reviewer. */
  cards: LateCard[];
  /** How many of the open entries are counts awaiting approval, so not late. */
  held: number;
}

/** Whether a late entry shows on this record: its own, or for a work order its time, close-out and files (#177). */
function onRecord(item: ReviewEntry, table: string, id: string): boolean {
  if (item.entry.table_name === table && item.entry.record_id === id)
    return true;
  return (
    table === "work_order" &&
    (WORK_ORDER_ENTRY_TABLES.includes(item.entry.table_name) ||
      item.entry.table_name === "part_movement") &&
    item.record?.work_order_id === id
  );
}

function lateCard(
  entry: ReviewDetail,
  record: ReviewEntry["record"],
): LateCard {
  const made = entry.client_made_at ?? entry.client_received_at;
  const madeAhead = Date.parse(made) > Date.parse(entry.client_received_at);
  return {
    id: entry.id,
    why: whyLate(entry.late_reason),
    name: entry.client_name ?? copy.someone,
    made: madeAhead ? entry.client_received_at : made,
    received: entry.client_received_at,
    madeAhead,
    rows: comparisonOf({ entry, record }),
    approvalHold: isApprovalHold(entry),
  };
}

export function lateOf(
  view: ConflictsView | null,
  personId: string,
  table: string,
  id: string,
): LateOnRecord | null {
  const entries = (view?.review ?? []).filter((item) =>
    onRecord(item, table, id),
  );
  const open = entries.filter(
    ({ entry }) => entry.status === "open" || (entry.detail && entry.pending),
  );
  const rejected = entries
    .flatMap(({ entry }) =>
      entry.detail &&
      entry.client_person_id === personId &&
      entry.resolution === "rejected" &&
      !entry.pending &&
      entry.reject_reason
        ? [entry]
        : [],
    )
    .sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? ""))
    .at(0);
  if (open.length === 0 && !rejected) return null;
  const decidable = view?.sees_all
    ? open.find(({ entry }) => entry.detail && entry.status === "open")
    : undefined;
  return {
    open: open.length,
    itemId: decidable?.entry.id ?? null,
    rejected: rejected?.reject_reason
      ? {
          by: rejected.resolved_name ?? copy.someone,
          reason: rejected.reject_reason,
        }
      : null,
    cards: open.flatMap(({ entry, record }) =>
      entry.detail &&
      entry.status === "open" &&
      (view?.sees_all || entry.client_person_id === personId)
        ? [lateCard(entry, record)]
        : [],
    ),
    held: open.filter(({ entry }) => entry.detail && isApprovalHold(entry))
      .length,
  };
}
