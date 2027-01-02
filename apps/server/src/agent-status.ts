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
  nextStatus,
  openHold,
  type ProposalFieldValue,
  parseHoldCommand,
  parseWorkOrderMove,
  type WorkOrderMove,
  type WorkOrderStatus,
  workOrderMoveAction,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, heldList, mayDo, rolesAt } from "./access.ts";
import type { StoredValues } from "./agent-fields.ts";
import type { CloseOutDrafting } from "./close-out.ts";
import { storedStatus } from "./key-status.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import { crewsOf } from "./schedule.ts";
import { approvalRefusedStart } from "./work-order-approval-reads.ts";
import { holdsOf, readHoldReasons } from "./work-order-time.ts";
import { applyWorkOrderOrPriority, readRow } from "./work-orders.ts";

export type StatusMove =
  | WorkOrderMove
  | Exclude<HoldCommand, { kind: "undo_hold" }>;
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

export function moveValues(
  move: StatusMove,
  result: WorkOrderStatus,
  exact = false,
): StoredValues & { action: Action } {
  // Complete can also trigger an automatic close. Only Complete is being requested.
  const to =
    move.kind === "resume" || move.kind === "hold"
      ? result
      : (nextStatus(move.from, move.kind)?.to ?? result);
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
    status: exact ? result : to,
    ...(exact ? { exact_move: result } : {}),
    action,
    move: move.kind,
    ...("reason" in move ? { move_reason: move.reason } : {}),
    ...("hold_id" in move ? { hold_id: move.hold_id } : {}),
    ...(move.kind === "hold"
      ? { reason_key: move.reason_key, note: move.note }
      : {}),
  };
}

export function storedMove(v: StoredValues): StatusMove {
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
  program: string,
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
  const crews = await crewsOf(db, order.site_id);
  const programRoles = await rolesAt(db, program, order.site_id);
  const assigned =
    mayWorkOn(order, person, crews, heldList(held)) &&
    mayWorkOn(order, program, crews, heldList(programRoles));
  const may = (a: Action) =>
    mayDo(held, a) &&
    mayDo(programRoles, a) &&
    (a !== "startAndCompleteWork" || assigned);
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
  program: string,
  edits: Record<string, ProposalFieldValue>,
  exact = false,
): Promise<StatusMove | null> {
  const { targets, moves, from, open } = await moveOptions(
    db,
    id,
    person,
    held,
    program,
  );
  const to =
    exact && from === "in_progress" && edits.status === "closed"
      ? "complete"
      : edits.status;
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
  drafting: CloseOutDrafting,
  expected?: number,
  program?: string,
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
    drafting,
  );
  if ("error" in result && result.error === "wrong_site")
    return { error: "not_found" } as const;
  // A program that lost its access hears that, not that the order waits or was rejected.
  const waits = "error" in result && approvalRefusedStart(result.error);
  if ("error" in result && !(waits && program)) return result;
  // The command holds the order lock. All callers roll back on a refusal.
  if (program) {
    // A decider's assignment or Supervisor role must not cover lost program access.
    const order = "row" in result ? result.row : await readRow(tx.client, id);
    const roles = await rolesAt(tx.client, program, order.site_id);
    // A refused resume left it on hold: the move is judged by where it was going.
    const held = waits && openHold(await holdsOf(tx.client, id));
    const { action } = moveValues(move, held ? held.from_status : order.status);
    if (!mayDo(roles, action)) return { error: "role_refused" } as const;
    if (
      action === "startAndCompleteWork" &&
      !mayWorkOn(
        order,
        program,
        await crewsOf(tx.client, order.site_id),
        heldList(roles),
      )
    )
      return { error: "work_order_not_assigned" } as const;
  }
  if ("error" in result) return result;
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
