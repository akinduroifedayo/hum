import { type ActorTx, setAuditContext } from "@hum/db";
import pg, { type Pool, type PoolClient } from "pg";
import { actingRole, mayDo, rolesAt } from "./access.ts";

type Db = Pool | PoolClient;

/** A record an undo leaves in place, marked and hidden (Import rule 2). */
export type KeptRecord =
  | {
      kind: "work_order";
      id: string;
      reason: "cancelled";
      /** Its number in the old system: a later import finds it by this and brings it back in place. */
      source_id: string | null;
    }
  | {
      kind: "asset" | "location" | "part" | "person" | "pm";
      id: string;
      /** The same batch made it, and a Cancelled work order leads to it. */
      reason: "linked";
    };

/** What was made since on an order the undo would take out. */
export interface WorkOrderDependents {
  work_order_id: string;
  /** The table of the records. */
  kind: string;
  record_ids: string[];
}

export type WorkOrderUndoPreview =
  | { result: "clear"; removed: string[]; kept: KeptRecord[] }
  | { result: "blocked"; dependents: WorkOrderDependents[] };

export type WorkOrderUndo =
  | { result: "undone"; id: string; removed: string[]; kept: KeptRecord[] }
  | { result: "blocked"; dependents: WorkOrderDependents[] };

export type WorkOrderUndoRefusal =
  | "not_found"
  | "role_refused"
  /** This batch's orders were undone before. */
  | "already_undone"
  /** The import was made before this Hum was restored (rule 31). */
  | "restored";

/** Thrown so the caller's whole transaction rolls back. */
export class WorkOrderUndoRefused extends Error {
  readonly code: WorkOrderUndoRefusal;
  constructor(code: WorkOrderUndoRefusal) {
    super(`work order import undo refused: ${code}`);
    this.code = code;
  }
}

const REFUSALS: Readonly<Record<string, WorkOrderUndoRefusal>> = {
  work_order_undo_refused: "not_found",
  work_order_undo_done: "already_undone",
  work_order_undo_restored: "restored",
};

interface Batch {
  id: string;
  site_id: string;
}

/** The acting role and the batch's own file name, once the person may undo here. */
async function undoing(tx: ActorTx, batch: Batch) {
  const held = await rolesAt(tx.client, tx.actor, batch.site_id);
  const role = mayDo(held, "importRecords")
    ? actingRole(held, "importRecords")
    : null;
  if (!role) throw new WorkOrderUndoRefused("role_refused");
  const { rows } = await tx.client.query<{
    file_name: string;
    done: boolean;
    restored: boolean;
  }>(
    `SELECT b.file_name, EXISTS (
       SELECT 1 FROM work_order_import_undo u WHERE u.batch_id = b.id) AS done,
       EXISTS (
         SELECT 1 FROM work_order_import i WHERE i.batch_id = b.id
           AND i.sync_seq <= (SELECT base_seq FROM sync_epoch)) AS restored
     FROM import_batch b
     WHERE b.id = $1 AND b.site_id = $2 AND b.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM work_order_import i WHERE i.batch_id = b.id)`,
    [batch.id, batch.site_id],
  );
  const found = rows[0];
  if (!found) throw new WorkOrderUndoRefused("not_found");
  if (found.done) throw new WorkOrderUndoRefused("already_undone");
  if (found.restored) throw new WorkOrderUndoRefused("restored");
  return { role, file_name: found.file_name };
}

/** The orders a batch made that are still at the site, and whether a restore made it history (rule 31). */
export async function importedOrders(db: Db, batchId: string) {
  const { rows } = await db.query<{ id: string; restored: boolean }>(
    `SELECT i.work_order_id AS id,
            i.sync_seq <= (SELECT base_seq FROM sync_epoch) AS restored
     FROM work_order_import i JOIN work_order w ON w.id = i.work_order_id
     WHERE i.batch_id = $1 AND w.undone_at IS NULL ORDER BY 1`,
    [batchId],
  );
  return {
    ids: rows.map(({ id }) => id),
    restored: rows.some(({ restored }) => restored),
  };
}

/** The database's own plan for a batch's orders. The caller has checked who may see it. */
export async function plannedOrderUndo(
  db: Db,
  id: string,
): Promise<WorkOrderUndoPreview> {
  const { rows } = await db.query<{
    removed: string[];
    kept: KeptRecord[];
    dependents: WorkOrderDependents[];
  }>("SELECT * FROM hum_work_order_undo_plan($1)", [id]);
  const plan = rows[0];
  if (!plan) throw new Error("work order undo plan is empty");
  const { removed, kept, dependents } = plan;
  return dependents.length
    ? { result: "blocked", dependents }
    : { result: "clear", removed, kept };
}

/** What `undoImportedWorkOrders` would do now. It takes no locks and writes nothing. */
export async function previewWorkOrderUndo(
  tx: ActorTx,
  batch: Batch,
): Promise<WorkOrderUndoPreview> {
  await undoing(tx, batch);
  return plannedOrderUndo(tx.client, batch.id);
}

/**
 * Takes out every work order one import batch made, in the caller's
 * transaction, or changes nothing and says what was made on them since.
 * The database decides which go and which stay, and checks the person, the
 * batch and the dependents again under its locks.
 *
 * It names the batch as the audit source, which also keeps it quiet. A caller
 * that undoes other kinds with it takes the import lock first, then calls
 * this before it removes what the orders link to, all but `kept`.
 */
export async function undoImportedWorkOrders(
  tx: ActorTx,
  batch: Batch,
): Promise<WorkOrderUndo> {
  const { role, file_name } = await undoing(tx, batch);
  await setAuditContext(tx, {
    role,
    source: {
      kind: "import",
      id: batch.id,
      name: file_name,
      by: { personId: tx.actor, role },
    },
  });
  await tx.client.query("SAVEPOINT undo_work_orders");
  try {
    const { rows } = await tx.client.query<{
      id: string;
      removed: string[];
      kept: KeptRecord[];
    }>(
      `INSERT INTO work_order_import_undo (site_id, batch_id) VALUES ($1, $2)
       RETURNING id, removed, kept`,
      [batch.site_id, batch.id],
    );
    const done = rows[0];
    if (!done) throw new Error("work order undo wrote nothing");
    await tx.client.query("RELEASE SAVEPOINT undo_work_orders");
    return { result: "undone", ...done };
  } catch (err) {
    if (!(err instanceof pg.DatabaseError)) throw err;
    const refusal = REFUSALS[err.message];
    if (refusal) throw new WorkOrderUndoRefused(refusal);
    if (err.message !== "work_order_undo_blocked") throw err;
    // Its row locks go with the savepoint, so read what blocked it again.
    await tx.client.query("ROLLBACK TO SAVEPOINT undo_work_orders");
    const now = await plannedOrderUndo(tx.client, batch.id);
    if (now.result === "blocked") return now;
    throw err;
  }
}
