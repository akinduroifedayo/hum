import {
  type CheckpointResult,
  checkpointResultOf,
  parseReviewRow,
  type ReviewRow,
  type WorkOrderCheckpoint,
  workOrderCheckpointOf,
} from "@hum/session";
import type { RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";

// What this phone holds of a route's work order (#522): its checkpoints,
// the results Hum sent or this phone queued, and late ones in review.

export const CHECKPOINT = "work_order_checkpoint";
export const CHECKPOINT_RESULT = "checkpoint_result";

export interface RefusedCheckpoint {
  result: CheckpointResult;
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
}

/** A checkpoint that arrived after its work order was Closed or Cancelled, or its asset Retired (WO rule 18). */
export interface LateCheckpoint {
  review_id: string;
  checkpoint_id: string;
  status: "done" | "skipped";
  reason: string | null;
  recorded_at: string;
  /** Who recorded it: a Supervisor reading this page isn't always the one. */
  recorded_by: string;
  recorded_by_name: string | null;
  /** When Hum got it; null until the review entry is pulled. */
  sent_at: string | null;
  decision: "waiting" | "accepted" | "rejected";
  reject_reason: string | null;
  decided_by: string | null;
  decided_by_id: string | null;
  decided_at: string | null;
}

export interface RouteRows {
  checkpoints: WorkOrderCheckpoint[];
  /** Pulled and queued results; refused and late ones never count. */
  results: CheckpointResult[];
  /** Per result id, its state while Hum hasn't confirmed it. */
  pending: ReadonlyMap<string, SyncState>;
  /** Per checkpoint id, its latest refused result. */
  refused: ReadonlyMap<string, RefusedCheckpoint>;
  /** Per checkpoint id, its latest late entry. */
  late: ReadonlyMap<string, LateCheckpoint>;
}

const statusOf = (value: unknown) =>
  value === "done" || value === "skipped" ? value : null;
const textOf = (value: unknown) => (typeof value === "string" ? value : null);

function lateFromReview(row: ReviewRow): LateCheckpoint | null {
  if (!row.detail) return null;
  const checkpoint_id = textOf(row.fields.checkpoint_id);
  const status = statusOf(row.fields.status);
  const recorded = textOf(row.fields.recorded_at) ?? row.client_made_at;
  if (!checkpoint_id || !status || !recorded) return null;
  return {
    review_id: row.id,
    checkpoint_id,
    status,
    reason: textOf(row.fields.reason),
    recorded_at: recorded,
    recorded_by: row.client_person_id,
    recorded_by_name: row.client_name,
    sent_at: row.client_received_at ?? row.late_at,
    decision:
      row.status === "open"
        ? "waiting"
        : row.resolution === "rejected"
          ? "rejected"
          : "accepted",
    reject_reason: row.reject_reason,
    decided_by: row.resolved_name,
    decided_by_id: row.resolved_by,
    decided_at: row.resolved_at,
  };
}

export function routeRowsOf(
  store: DeviceStore,
  workOrderId: string,
  me: { id: string; name: string },
): RouteRows {
  const checkpoints = store
    .records(CHECKPOINT)
    .filter((r) => r.data.work_order_id === workOrderId)
    .map((r) =>
      workOrderCheckpointOf({ ...r.data, id: r.id, site_id: r.site_id }),
    )
    .filter((c): c is WorkOrderCheckpoint => c !== null)
    .sort((a, b) => a.position - b.position);
  const late = new Map<string, LateCheckpoint>();
  const pending = new Map<string, SyncState>();
  const refused = new Map<string, RefusedCheckpoint>();
  const results: CheckpointResult[] = [];
  if (checkpoints.length === 0)
    return { checkpoints, results, pending, refused, late };

  const reviewed = new Set<string>();
  const entries: LateCheckpoint[] = [];
  for (const { data } of store.records("sync_conflict")) {
    const row = parseReviewRow(data);
    if (
      !row?.detail ||
      row.table_name !== CHECKPOINT_RESULT ||
      row.fields.work_order_id !== workOrderId
    )
      continue;
    const entry = lateFromReview(row);
    if (entry) {
      entries.push(entry);
      reviewed.add(entry.review_id);
    }
  }
  const lateRecords = new Set<string>();
  const queuedAt = new Map<string, number>();
  for (const { change, receipt, seq } of store.outbox()) {
    if (
      change.table !== CHECKPOINT_RESULT ||
      change.fields.work_order_id !== workOrderId
    )
      continue;
    queuedAt.set(change.record_id, seq);
    if (receipt?.outcome !== "late") continue;
    lateRecords.add(change.record_id);
    const checkpoint_id = textOf(change.fields.checkpoint_id);
    const status = statusOf(change.fields.status);
    const recorded_at = textOf(change.fields.recorded_at);
    if (reviewed.has(receipt.review_id)) continue;
    if (!checkpoint_id || !status || !recorded_at) continue;
    entries.push({
      review_id: receipt.review_id,
      checkpoint_id,
      status,
      reason: textOf(change.fields.reason),
      recorded_at,
      recorded_by: me.id,
      recorded_by_name: me.name,
      sent_at: null,
      decision: "waiting",
      reject_reason: null,
      decided_by: null,
      decided_by_id: null,
      decided_at: null,
    });
  }
  entries.sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
  for (const entry of entries) late.set(entry.checkpoint_id, entry);

  const rows = store
    .recordsWithSync(CHECKPOINT_RESULT)
    .filter((r) => r.record.data.work_order_id === workOrderId)
    .sort(
      (a, b) =>
        (queuedAt.get(a.record.id) ?? 0) - (queuedAt.get(b.record.id) ?? 0),
    );
  for (const { record, sync, refusal } of rows) {
    const result = checkpointResultOf({
      created_by: me.id,
      recorded_by_name: me.name,
      ...record.data,
      // A Done row queued here carries no reason, so it reads as none.
      reason: record.data.reason ?? null,
      id: record.id,
      site_id: record.site_id,
    });
    if (!result) continue;
    if (refusal) {
      refused.set(result.checkpoint_id, {
        result,
        change_id: refusal.change.change_id,
        reason: refusal.reason,
        detail: refusal.detail ?? null,
      });
      continue;
    }
    if (result.sync_seq === null && lateRecords.has(result.id)) continue;
    results.push(result);
    if (sync !== "synced") pending.set(result.id, sync);
  }
  return { checkpoints, results, pending, refused, late };
}
