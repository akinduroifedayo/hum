import { randomUUID } from "node:crypto";
import type { ActorTx } from "@hum/db";
import {
  type Action,
  allowedMoves,
  type HoldCommand,
  holdRule,
  isWorkOrderStatus,
  mayWorkOn,
  moveFrom,
  openHold,
  type ProposalFieldValue,
  parseHoldCommand,
  parseWorkOrderMove,
  type WorkOrderMove,
  type WorkOrderStatus,
  workOrderMoveAction,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, heldList, mayDo } from "./access.ts";
import { storedStatus } from "./key-status.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import { crewsOf } from "./schedule.ts";
import { holdsOf, readHoldReasons } from "./work-order-time.ts";
import { applyWorkOrderOrPriority } from "./work-orders.ts";

export type StatusMove =
  | WorkOrderMove
  | Exclude<HoldCommand, { kind: "undo_hold" }>;
type Values = Record<string, ProposalFieldValue>;
type Db = Pool | PoolClient;

export function parseStatusMove(
  kind: string,
  body: Record<string, unknown>,
  reason: string,
): StatusMove | null {
  if ("kind" in body) return null;
  if (kind === "resume") {
    const cmd = parseHoldCommand({ ...body, kind });
    return cmd?.kind === "resume" ? cmd : null;
  }
  const from = typeof body.from === "string" ? storedStatus(body.from) : null;
  if (!from) return null;
  if (kind === "hold") {
    if ("hold_id" in body) return null;
    const cmd = parseHoldCommand({
      note: null,
      ...body,
      from,
      kind,
      hold_id: randomUUID(),
    });
    return cmd?.kind === "hold" ? cmd : null;
  }
  return parseWorkOrderMove({
    ...body,
    kind,
    from,
    ...(["cancel", "back", "reopen"].includes(kind) ? { reason } : {}),
  });
}

export function moveValues(move: StatusMove, to: WorkOrderStatus): Values {
  const from = move.kind === "resume" ? "on_hold" : move.from;
  const action =
    move.kind === "hold"
      ? holdRule(move.from)?.action
      : move.kind === "resume"
        ? holdRule(to)?.action
        : workOrderMoveAction[move.kind];
  if (!action) throw new Error("missing move rule");
  return {
    from,
    status: to,
    action,
    move: move.kind,
    ...("reason" in move ? { move_reason: move.reason } : {}),
    ...("hold_id" in move ? { hold_id: move.hold_id } : {}),
    ...(move.kind === "hold"
      ? { reason_key: move.reason_key, note: move.note }
      : {}),
  };
}

export function storedMove(v: Values): StatusMove {
  if (v.move === "resume")
    return { kind: "resume", hold_id: String(v.hold_id) };
  if (v.move === "hold") {
    const cmd = parseHoldCommand({
      kind: v.move,
      from: v.from,
      hold_id: v.hold_id,
      reason_key: v.reason_key,
      note: v.note,
    });
    if (cmd?.kind === "hold") return cmd;
  }
  const cmd = parseWorkOrderMove({
    kind: v.move,
    from: v.from,
    ...(v.move_reason !== undefined ? { reason: v.move_reason } : {}),
  });
  if (!cmd) throw new Error("invalid stored move");
  return cmd;
}

export async function moveOptions(
  db: Db,
  id: string,
  person: string,
  held: HeldRoles,
) {
  const {
    rows: [order],
  } = await db.query<{
    site_id: string;
    status: WorkOrderStatus;
    lead_id: string | null;
    assignee_ids: string[];
    crew_id: string | null;
  }>(
    "SELECT site_id,status,lead_id,assignee_ids,crew_id FROM work_order WHERE id=$1",
    [id],
  );
  if (!order) throw new Error("missing proposal order");
  const assigned = mayWorkOn(
    order,
    person,
    await crewsOf(db, order.site_id),
    heldList(held),
  );
  const may = (a: Action) =>
    mayDo(held, a) && (a !== "startAndCompleteWork" || assigned);
  const moves = allowedMoves(order.status, may);
  const targets = moves.map((m) => m.to);
  const open =
    order.status === "on_hold" ? openHold(await holdsOf(db, id)) : null;
  const rule = holdRule(open?.from_status ?? order.status);
  if (rule && may(rule.action)) targets.push(open?.from_status ?? "on_hold");
  const reasons = (await readHoldReasons(db, order.site_id)).reasons;
  return { targets, reasons, open, moves, from: order.status };
}

export async function editedMove(
  db: Db,
  id: string,
  person: string,
  held: HeldRoles,
  edits: Values,
): Promise<StatusMove | null> {
  const { targets, moves, from, open } = await moveOptions(
    db,
    id,
    person,
    held,
  );
  const to = edits.status;
  if (!isWorkOrderStatus(to) || !targets.includes(to)) return null;
  const only = (...keys: string[]) =>
    Object.keys(edits).every((k) => k === "status" || keys.includes(k));
  if (to === "on_hold" && only("reason_key", "note")) {
    const cmd = parseHoldCommand({
      kind: "hold",
      from,
      hold_id: randomUUID(),
      reason_key: edits.reason_key,
      note: edits.note ?? null,
    });
    return cmd?.kind === "hold" ? cmd : null;
  }
  const move = moves.find((m) => m.to === to);
  if (!move)
    return open && only() ? { kind: "resume", hold_id: open.id } : null;
  if (
    move.reason
      ? !only("move_reason") || typeof edits.move_reason !== "string"
      : !only()
  )
    return null;
  return moveFrom(from, move.kind, String(edits.move_reason ?? ""));
}

/** Serialize against changes since Confirm, in the same lock order as the human command. */
export async function runMove(
  tx: ActorTx,
  id: string,
  move: StatusMove,
  now: () => number,
  expected?: number,
) {
  if (expected !== undefined) {
    if (move.kind === "complete" || move.kind === "cancel") {
      const pm = await tx.client.query(
        "SELECT site_id FROM work_order WHERE id=$1 AND pm_id IS NOT NULL",
        [id],
      );
      if (pm.rows[0]) await lockPartReservations(tx, pm.rows[0].site_id);
    }
    const current = await tx.client.query(
      "SELECT field_versions FROM work_order WHERE id=$1 FOR NO KEY UPDATE",
      [id],
    );
    if ((current.rows[0]?.field_versions.status ?? 0) !== expected)
      return { error: "work_order_status_changed" } as const;
  }
  const result = await applyWorkOrderOrPriority(
    tx,
    tx.actor,
    id,
    move,
    undefined,
    null,
    now,
  );
  if ("error" in result)
    return result.error === "wrong_site"
      ? ({ error: "not_found" } as const)
      : result;
  // The command holds the order lock. All callers roll back on a refusal.
  if (move.kind === "complete" || move.kind === "close") {
    const unsigned = await tx.client.query(
      `SELECT 1 WHERE EXISTS(SELECT 1 FROM checklist_step WHERE work_order_id=$1 AND deleted_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM checklist_signoff WHERE work_order_id=$1)`,
      [id],
    );
    if (unsigned.rowCount) return { error: "checklist_not_signed" } as const;
  }
  return result;
}
