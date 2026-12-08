import {
  type AcceptEffect,
  acceptEffect,
  isNoteEffect,
  type LateReason,
  type ReviewDetail,
} from "@hum/session";
import type {
  ConflictsView,
  InboxChange,
  ReviewEntry,
} from "./conflicts-api.ts";
import { conflictsCopy as copy } from "./conflicts-copy.ts";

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
  return acceptEffect(item.entry, item.record?.state ?? null);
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

export interface LateOnRecord {
  open: number;
  itemId: string | null;
  rejected: { by: string; reason: string } | null;
}

export function lateOf(
  view: ConflictsView | null,
  personId: string,
  table: string,
  id: string,
): LateOnRecord | null {
  const entries = (view?.review ?? []).filter(
    ({ entry }) => entry.table_name === table && entry.record_id === id,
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
  };
}
