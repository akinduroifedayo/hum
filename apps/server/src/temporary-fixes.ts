import type { ActorTx } from "@hum/db";
import {
  decideTemporaryFix,
  fixesAskedOn,
  mayWorkOn,
  type TemporaryFix,
  type TemporaryFixCommand,
  type TemporaryFixDecision,
  type TemporaryFixEvidence,
  type TemporaryFixOrder,
  type TemporaryFixReceipt,
  type TemporaryFixRecord,
  temporaryFixAccess,
  temporaryFixEventOf,
  temporaryFixes,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  holdRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { crewsOf } from "./schedule.ts";

// Temporary fixes kept in PostgreSQL (#1726, `0265`). `@hum/session` judges a
// command and works out what is outstanding. This file loads what it needs,
// under the locks a decision needs, and keeps the answer. No route calls it
// yet. Contractor guests get `not_found`: nothing gives them this.

type Db = Pool | PoolClient;

const TABLE = "temporary_fix_record";

/** Removed work, by an import's undo or otherwise, is evidence of nothing, as in `findingsOf`. */
const LIVE = "w.undone_at IS NULL AND w.deleted_at IS NULL";

/** A record row whole, with its time in microseconds and in UTC. */
// i18n-ignore: SQL, never shown
const RECORD = `to_jsonb(r) || jsonb_build_object('decided_at',
  to_char(r.decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))`;

interface RecordRow {
  id: string;
  site_id: string;
  work_order_id: string;
  round: number;
  kind: TemporaryFixRecord["kind"];
  repair_id: string;
  repair_round: number;
  answer: "yes" | "no" | "unsure";
  replaces: string[];
  reason: string;
  decided_at: string;
  decided_by_name: string;
  created_by: string;
}

/** The table's shape check keeps each kind's columns, so they are only named here. */
function recordOf(row: RecordRow): TemporaryFixRecord {
  const said = {
    id: row.id,
    fix: { work_order_id: row.work_order_id, round: row.round },
    at: row.decided_at,
    site_id: row.site_id,
    by: row.created_by,
    by_name: row.decided_by_name,
  };
  switch (row.kind) {
    case "mark":
      return { ...said, kind: "mark" };
    case "link":
      return { ...said, kind: "link", repair_id: row.repair_id };
    case "answer":
      return {
        ...said,
        kind: "answer",
        repair_id: row.repair_id,
        repair_round: row.repair_round,
        answer: row.answer,
        replaces: row.replaces,
      };
    case "resolve":
      return { ...said, kind: "resolve", reason: row.reason };
  }
}

/**
 * The records and events behind the fixes made on or linked to one work order,
 * or every fix at the site, read in one statement so they fit together. `open`
 * names the work orders among them that this person can open now, and `here`
 * those of them at this site: a record can name a repair that isn't.
 */
async function evidenceOf(
  db: Db,
  personId: string,
  siteId: string,
  workOrderId: string | null,
): Promise<
  TemporaryFixEvidence & {
    open: ReadonlySet<string>;
    here: ReadonlySet<string>;
  }
> {
  // i18n-ignore: SQL
  const jobs = workOrderId
    ? `SELECT $3::uuid AS id UNION
       SELECT work_order_id FROM ${TABLE} WHERE site_id = $2 AND repair_id = $3`
    : `SELECT work_order_id AS id FROM ${TABLE} WHERE site_id = $2`;
  const { rows } = await db.query<{
    records: RecordRow[];
    events: unknown[];
    open: string[];
    here: string[];
  }>(
    `WITH job AS (${jobs}),
     named AS (
       SELECT id FROM job UNION
       SELECT repair_id FROM ${TABLE}
       WHERE work_order_id IN (SELECT id FROM job) AND repair_id IS NOT NULL),
     live AS (
       SELECT w.id, w.site_id, (${siteVisibleTo("$1")}) AS open
       FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id IN (SELECT id FROM named) AND ${LIVE})
     SELECT
       (SELECT coalesce(jsonb_agg(${RECORD} ORDER BY r.sync_seq), '[]') FROM ${TABLE} r
        WHERE r.work_order_id IN (SELECT id FROM live)
          AND (r.repair_id IS NULL OR r.repair_id IN (SELECT id FROM live))) AS records,
       (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.sync_seq), '[]') FROM work_order_event e
        WHERE e.work_order_id IN (SELECT id FROM live)) AS events,
       ARRAY(SELECT id::text FROM live WHERE open) AS open,
       ARRAY(SELECT id::text FROM live WHERE open AND site_id = $2) AS here`,
    [personId, siteId, ...(workOrderId ? [workOrderId] : [])],
  );
  const found = rows[0];
  if (!found) throw new Error("temporary fix evidence did not read");
  return {
    records: found.records.map(recordOf),
    events: found.events.map((row) => {
      const event = temporaryFixEventOf(row);
      if (!event)
        throw new Error("work_order_event row does not read as an event");
      return event;
    }),
    open: new Set(found.open),
    here: new Set(found.here),
  };
}

/**
 * The work orders of `ids` this person can open now, locked by id: the order
 * 0227 and 0265 lock them in, so two links in opposite directions can't wait
 * for each other. A hidden one is missing, as one that never was.
 */
async function lockOrders(
  tx: ActorTx,
  siteId: string,
  ids: readonly string[],
): Promise<{ orders: TemporaryFixOrder[]; held: HeldRoles }> {
  const { rows } = await tx.client.query<
    Pick<TemporaryFixOrder, "id" | "site_id" | "status" | "work_type"> & {
      lead_id: string | null;
      assignee_ids: string[];
      crew_id: string | null;
    }
  >(
    `SELECT w.id, w.site_id, w.status, w.work_type, w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = ANY ($2::uuid[]) AND w.site_id = $3 AND ${LIVE} AND ${siteVisibleTo("$1")}
     ORDER BY w.id FOR NO KEY UPDATE OF w`,
    [tx.actor, ids, siteId],
  );
  const held = await rolesAt(tx.client, tx.actor, siteId);
  const crews = await crewsOf(tx.client, siteId);
  return {
    held,
    orders: rows.map((row) => ({
      ...row,
      may: (action) => mayDo(held, action),
      works_on: mayWorkOn(
        workOrderPlanOf(row),
        tx.actor,
        crews,
        heldList(held),
      ),
    })),
  };
}

/**
 * Where `sync_change` keeps what was answered to a command, as
 * `resolvePartChange` keeps its own there. A phone names its changes itself,
 * so only a row with this `op` is one of these.
 */
// i18n-ignore: SQL for a key in the database
const RECEIPT_KEY = "'temporary-fix:' || $1::uuid::text";
const RECEIPT_OP = "temporary_fix";

async function receiptOf(
  db: Db,
  id: string,
): Promise<TemporaryFixReceipt | null> {
  const { rows } = await db.query<{
    person_id: string;
    command: TemporaryFixCommand;
    record: RecordRow;
  }>(
    `SELECT c.person_id, c.payload -> 'command' AS command, ${RECORD} AS record
     FROM sync_change c JOIN ${TABLE} r ON r.id = c.record_id
     WHERE c.change_id = ${RECEIPT_KEY} AND c.payload ->> 'op' = '${RECEIPT_OP}'`,
    [id],
  );
  const kept = rows[0];
  return kept
    ? {
        person_id: kept.person_id,
        command: kept.command,
        decision: { record: recordOf(kept.record), write: false },
      }
    : null;
}

/**
 * One statement about a temporary fix, from the person whose transaction this
 * is. It is judged and kept in that transaction: the record with its receipt,
 * or neither. A refusal keeps nothing, so sending it again asks again.
 *
 * It waits in the order a phone's change does (`pushOne`): the person, then
 * the work orders by id. The receipt's key comes last, and lets one id through
 * once, even for two commands that share no work order. Role, site and
 * assignment are read after those waits, so access taken away first is gone
 * here, and access taken away second waits for this. Who may send the command
 * is asked before a stored answer is repeated, as `applyFindingResponse` does.
 */
export async function applyTemporaryFix(
  tx: ActorTx,
  siteId: string,
  command: TemporaryFixCommand,
  now: () => number = Date.now,
): Promise<TemporaryFixDecision> {
  await holdRoles(tx.client, tx.actor);
  const repairId = "repair_id" in command ? command.repair_id : null;
  const source = command.fix.work_order_id;
  const { orders, held } = await lockOrders(
    tx,
    siteId,
    repairId ? [source, repairId] : [source],
  );
  const refused = temporaryFixAccess(command, { site_id: siteId, orders });
  if (refused) return refused;

  const receipt = await receiptOf(tx.client, command.id);
  const { rows: people } = await tx.client.query<{ name: string }>(
    "SELECT name FROM person WHERE id = $1",
    [tx.actor],
  );
  const decision = decideTemporaryFix(command, {
    ...(await evidenceOf(tx.client, tx.actor, siteId, source)),
    person: { id: tx.actor, name: people[0]?.name ?? "" },
    site_id: siteId,
    now: new Date(now()).toISOString(),
    orders,
    receipt,
  });
  if (receipt || "error" in decision) return decision;

  const { record, write } = decision;
  const kept = await tx.client.query(
    `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                              table_name, record_id, outcome, response, payload)
     VALUES (${RECEIPT_KEY}, $2, 'server', $3, '${TABLE}', $4, 'applied', $5, $6)
     ON CONFLICT (change_id) DO NOTHING`,
    [
      command.id,
      siteId,
      tx.actor,
      record.id,
      JSON.stringify({ outcome: "applied", record_id: record.id }),
      JSON.stringify({ op: RECEIPT_OP, command }),
    ],
  );
  if (kept.rowCount !== 1) return { error: "id_taken" };
  if (!write) return decision;
  await actAs(
    tx,
    held,
    record.kind === "resolve"
      ? "closeWorkOrders"
      : record.kind === "link"
        ? ["planWorkOrders", "startAndCompleteWork"]
        : "startAndCompleteWork",
  );
  const made = await tx.client.query<{ row: RecordRow }>(
    `INSERT INTO ${TABLE} AS r (id, site_id, work_order_id, round, kind, repair_id,
       repair_round, answer, replaces, reason, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING ${RECORD} AS row`,
    [
      record.id,
      siteId,
      record.fix.work_order_id,
      record.fix.round,
      record.kind,
      "repair_id" in record ? record.repair_id : null,
      record.kind === "answer" ? record.repair_round : null,
      record.kind === "answer" ? record.answer : null,
      record.kind === "answer" ? record.replaces : [],
      record.kind === "resolve" ? record.reason : null,
      record.at,
    ],
  );
  return { record: recordOf((made.rows[0] as { row: RecordRow }).row), write };
}

/** A fix as one reader may see it. */
export interface SeenTemporaryFix extends TemporaryFix {
  /**
   * It is resolved, and by nothing this reader can open. That is all Hum says:
   * calling it outstanding would be false and send someone to fix it again.
   */
  resolved_out_of_sight: boolean;
}

/** Takes out the repairs this reader can't open, with who and what they said. */
export function asSeen(
  fix: TemporaryFix,
  open: ReadonlySet<string>,
): SeenTemporaryFix {
  const support = fix.support.filter(
    (r) => r.kind === "resolve" || open.has(r.repair_id),
  );
  return {
    ...fix,
    repair_ids: fix.repair_ids.filter((id) => open.has(id)),
    support,
    resolved_out_of_sight: !fix.outstanding && support.length === 0,
  };
}

const mayRead = async (db: Db, personId: string, siteId: string) =>
  mayDo(await rolesAt(db, personId, siteId), "readSiteRecords");

/** Every temporary fix at a site on work this person can open, resolved or not. */
export async function temporaryFixesAt(
  db: Db,
  personId: string,
  siteId: string,
): Promise<{ fixes: SeenTemporaryFix[] } | { error: "not_found" }> {
  if (!(await mayRead(db, personId, siteId))) return { error: "not_found" };
  const { open, ...evidence } = await evidenceOf(db, personId, siteId, null);
  return {
    fixes: temporaryFixes(evidence)
      .filter(({ fix }) => open.has(fix.work_order_id))
      .map((fix) => asSeen(fix, open)),
  };
}

/** The temporary fixes made on a work order, and the ones it is to fix for good. */
export async function temporaryFixesOn(
  db: Db,
  personId: string,
  siteId: string,
  workOrderId: string,
): Promise<
  | { fixes: SeenTemporaryFix[]; asked: ReturnType<typeof fixesAskedOn> }
  | { error: "not_found" }
> {
  if (!(await mayRead(db, personId, siteId))) return { error: "not_found" };
  const { open, here, ...evidence } = await evidenceOf(
    db,
    personId,
    siteId,
    workOrderId,
  );
  if (!here.has(workOrderId)) return { error: "not_found" };
  return {
    fixes: temporaryFixes(evidence)
      .filter(({ fix }) => fix.work_order_id === workOrderId)
      .map((fix) => asSeen(fix, open)),
    asked: fixesAskedOn(workOrderId, evidence).filter(({ fix }) =>
      open.has(fix.work_order_id),
    ),
  };
}
