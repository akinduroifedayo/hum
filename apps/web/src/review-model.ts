import {
  type AcceptEffect,
  acceptEffect,
  isNoteEffect,
  type LateReason,
  type ReviewDetail,
  type WasNow,
  WORK_ORDER_ENTRY_TABLES,
  wasNowOf,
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
  const open = (view.review ?? []).flatMap(({ entry, record, retirement }) =>
    entry.detail && entry.status === "open"
      ? [{ entry, record, retirement }]
      : [],
  );
  return {
    items: open.filter(
      ({ entry }) =>
        (why === "any" || entry.late_reason === why) &&
        (record === "any" || entry.table_name === record),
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

export function decisionChange(
  item: ReviewItem,
  decision: { kind: "accept" } | { kind: "reject"; reason: string },
): InboxChange {
  return {
    table: "sync_conflict",
    record_id: item.entry.id,
    site_id: item.entry.site_id,
    op: "command",
    fields:
      decision.kind === "accept"
        ? { kind: "accept", seen: item.record?.version ?? 0 }
        : { kind: "reject", reason: decision.reason.trim() },
    base: {},
  };
}

export function decisionRefusalText(
  item: ReviewItem,
  reason: string,
  detail?: string,
): string {
  if (detail === "review_changed") return copy.reviewChanged;
  if (detail === "author_not_allowed")
    return copy.authorNotAllowed(item.entry.client_name ?? copy.someone);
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
}

export interface LateOnRecord {
  open: number;
  itemId: string | null;
  rejected: { by: string; reason: string } | null;
  /** The open entries this person may read: their own, or every one for a reviewer. */
  cards: LateCard[];
}

/** Whether a late entry shows on this record: its own, or for a work order its time, close-out and files (#177). */
function onRecord(item: ReviewEntry, table: string, id: string): boolean {
  if (item.entry.table_name === table && item.entry.record_id === id)
    return true;
  return (
    table === "work_order" &&
    WORK_ORDER_ENTRY_TABLES.includes(item.entry.table_name) &&
    item.record?.work_order_id === id
  );
}

function lateCard(entry: ReviewDetail): LateCard {
  const made = entry.client_made_at ?? entry.client_received_at;
  const madeAhead = Date.parse(made) > Date.parse(entry.client_received_at);
  return {
    id: entry.id,
    why: whyLate(entry.late_reason),
    name: entry.client_name ?? copy.someone,
    made: madeAhead ? entry.client_received_at : made,
    received: entry.client_received_at,
    madeAhead,
    rows: wasNowOf(entry),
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
    cards: open.flatMap(({ entry }) =>
      entry.detail &&
      entry.status === "open" &&
      (view?.sees_all || entry.client_person_id === personId)
        ? [lateCard(entry)]
        : [],
    ),
  };
}
