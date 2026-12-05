import {
  applyWorkOrderMoves,
  assetWork,
  moveReasonProblem,
  type NewWorkOrder,
  optionalText,
  parseWorkOrderMove,
  type TreeAsset,
  type WorkOrder,
  type WorkOrderActor,
  type WorkOrderChanges,
  type WorkOrderEvent,
  type WorkOrderField,
  type WorkOrderMove,
  type WorkOrderProblem,
  type WorkSubType,
  workOrderEventOf,
  workOrderFieldsProblem,
  workOrderOf,
  workSubTypeOf,
} from "@hum/session";
import type { Json, RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";

/**
 * Work orders on the phone (#155). Making one, editing its fields and every
 * status move work with no signal: each is stored as one sync change, and
 * Hum judges it again when it arrives (WO rules 19 and 21).
 */

const TABLE = "work_order";

/** A change of this person's Hum did not apply (WO rule 21). */
export interface WorkOrderRefusal {
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
  /** The refused move, or null when the refused change made or edited it. */
  move: WorkOrderMove | null;
  /** When the phone made it. */
  made_at: string;
}

export interface WorkOrderNode extends WorkOrder {
  sync: SyncState;
  refusal: WorkOrderRefusal | null;
}

/**
 * The work orders this phone holds at a site, with its own queued moves
 * shown the way Hum will apply them, and the status events those moves
 * make on the device (dated when they were made, `Made offline`).
 */
export function workOrdersOf(
  store: DeviceStore,
  siteId: string,
  actor: WorkOrderActor & { id: string },
): { orders: WorkOrderNode[]; pending: WorkOrderEvent[] } {
  const made = new Map<string, string>();
  for (const { change } of store.outbox())
    if (change.table === TABLE && change.op === "create")
      made.set(change.record_id, change.made_at);
  const nodes: WorkOrderNode[] = [];
  const pending: WorkOrderEvent[] = [];
  for (const { record, sync, refusal } of store.recordsWithSync(TABLE)) {
    if (record.site_id !== siteId) continue;
    const at = made.get(record.id) ?? new Date(0).toISOString();
    // Not yet on Hum: Approved, made by this person when they saved it.
    const unsent =
      record.version === 0
        ? {
            status: "approved",
            status_since: at,
            created_by: actor.id,
            created_at: at,
            code: null,
          }
        : {};
    const order = workOrderOf({
      ...record.data,
      ...unsent,
      version: record.version,
    });
    if (!order) continue;
    if (record.version === 0)
      pending.push({
        id: `created-${order.id}`,
        site_id: siteId,
        work_order_id: order.id,
        kind: "created",
        from_status: null,
        to_status: "approved",
        reason: null,
        role: actor.role,
        company_role: actor.role === null ? null : false,
        actor_name: actor.name,
        made_at: at,
        made_offline: true,
        created_at: at,
      });
    nodes.push({
      ...order,
      sync,
      refusal: refusal
        ? {
            change_id: refusal.change.change_id,
            reason: refusal.reason,
            detail: refusal.detail ?? null,
            move:
              refusal.change.op === "command"
                ? parseWorkOrderMove(refusal.change.fields)
                : null,
            made_at: refusal.change.made_at,
          }
        : null,
    });
  }
  const moves = store.commandsShown(TABLE).flatMap((change) => {
    const move =
      change.site_id === siteId ? parseWorkOrderMove(change.fields) : null;
    return move
      ? [
          {
            work_order_id: change.record_id,
            change_id: change.change_id,
            move,
            at: change.made_at,
          },
        ]
      : [];
  });
  const shown = applyWorkOrderMoves(nodes, moves, actor);
  return {
    orders: shown.orders,
    pending: [...pending, ...shown.events],
  };
}

/** A work order's status history as Hum sent it, and this phone's own moves on top. */
export function eventsOf(
  store: DeviceStore,
  workOrderId: string,
  pending: readonly WorkOrderEvent[],
): WorkOrderEvent[] {
  const pulled = store
    .records("work_order_event")
    .map((r) => workOrderEventOf(r.data))
    .filter(
      (e): e is WorkOrderEvent => e !== null && e.work_order_id === workOrderId,
    );
  return [...pulled, ...pending.filter((e) => e.work_order_id === workOrderId)];
}

/** The company's sub-types this phone holds (company-wide, beside every site). */
export function subTypesOf(store: DeviceStore): WorkSubType[] {
  return store
    .records("work_sub_type")
    .map((r) => workSubTypeOf(r.data))
    .filter((t): t is WorkSubType => t !== null);
}

export type WorkOrderResult =
  | { ok: true; id: string }
  | { ok: false; field: WorkOrderField; problem: WorkOrderProblem };

function stored(changes: WorkOrderChanges): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [field, value] of Object.entries(changes))
    out[field] =
      field === "title"
        ? String(value).trim()
        : field === "description"
          ? optionalText(value as string | null)
          : (value as Json);
  return out;
}

/** Makes a work order on the phone. It starts Approved and gets its code when it uploads. */
export function createWorkOrder(
  store: DeviceStore,
  siteId: string,
  input: NewWorkOrder,
): WorkOrderResult {
  const problem = workOrderFieldsProblem(input);
  if (problem) return { ok: false, ...problem };
  const { asset_id, location_id, ...fields } = input;
  const { record_id } = store.create(TABLE, siteId, {
    asset_id,
    location_id,
    status: "approved",
    ...stored(fields),
  });
  return { ok: true, id: record_id };
}

/** Edits a Planner's fields; a clash with another edit goes to the Conflict Inbox. */
export function editWorkOrder(
  store: DeviceStore,
  id: string,
  changes: WorkOrderChanges,
): WorkOrderResult {
  const problem = workOrderFieldsProblem(changes);
  if (problem) return { ok: false, ...problem };
  if (Object.keys(changes).length > 0) store.update(TABLE, id, stored(changes));
  return { ok: true, id };
}

/** Queues one status move from the status the person saw. */
export function moveWorkOrder(
  store: DeviceStore,
  id: string,
  move: WorkOrderMove,
): WorkOrderResult {
  if ("reason" in move) {
    const problem = moveReasonProblem(move.reason);
    if (problem) return { ok: false, field: "reason", problem };
  }
  store.command(TABLE, id, {
    ...move,
    ...("reason" in move ? { reason: move.reason.trim() } : {}),
  });
  return { ok: true, id };
}

/** `Discard` on a refused change: it stops showing, and Hum records the discard. */
export function discardRefusal(
  store: DeviceStore,
  refusal: WorkOrderRefusal,
): void {
  store.discard(refusal.change_id);
}

/** An asset page's open work and work history, its child assets included. */
export function assetWorkOf<W extends WorkOrder>(
  orders: readonly W[],
  assetId: string,
  assets: readonly Pick<TreeAsset, "id" | "parent_id">[],
): { open: W[]; history: W[]; childAssets: number } {
  const ids = new Set([assetId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of assets)
      if (a.parent_id !== null && ids.has(a.parent_id) && !ids.has(a.id)) {
        ids.add(a.id);
        grew = true;
      }
  }
  return { ...assetWork(orders, ids), childAssets: ids.size - 1 };
}
