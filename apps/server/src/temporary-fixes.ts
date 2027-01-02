import type { ActorTx } from "@hum/db";
import {
  decideTemporaryFix,
  fixesAskedOn,
  type LateReason,
  mayWorkOn,
  parseTemporaryFixFields,
  roundOf,
  sameTemporaryFixCommand,
  type TemporaryFix,
  type TemporaryFixCommand,
  type TemporaryFixDecision,
  type TemporaryFixEvidence,
  type TemporaryFixOrder,
  type TemporaryFixReceipt,
  type TemporaryFixRecord,
  type TemporaryFixRefusal,
  temporaryFixAccess,
  temporaryFixEventOf,
  temporaryFixes,
  temporaryFixJudgedBy,
  temporaryFixWaitsOn,
  type WaitingTemporaryFix,
  workOrderPlanOf,
} from "@hum/session";
import type { Change } from "@hum/sync";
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
// under the locks a decision needs, and keeps the answer. Phones send theirs
// through the sync push (`syncTemporaryFix`), which keeps one that comes too
// late in the review queue: a `sync_conflict` row, with what was said in its
// `sync_change`. It is no record here until its accept is final, and every
// read below takes it along as waiting. No web route calls this yet.
// Contractor guests get `not_found`: nothing gives them this.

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

/** What a phone's change says about a temporary fix, or null when it can't be read. */
export const temporaryFixOf = (
  change: Pick<Change, "op" | "record_id" | "fields" | "made_at">,
): TemporaryFixCommand | null =>
  change.op === "create"
    ? parseTemporaryFixFields(change.record_id, change.fields, change.made_at)
    : null;

/**
 * The late entries about temporary fixes that wait for a decision, or for one
 * to become final: until then a reviewer can take it back, and an accepted
 * record isn't written.
 */
// i18n-ignore: SQL, never shown
const WAITING = `sync_conflict c JOIN sync_change ch ON ch.change_id = c.change_id
  WHERE c.site_id = $2 AND c.table_name = '${TABLE}' AND c.route = 'review_queue'
    AND (c.status = 'open' OR c.undo_until IS NOT NULL)`;

/**
 * The records and events behind the fixes made on or linked to one work order,
 * or every fix at the site, read in one statement so they fit together. `open`
 * names the work orders among them that this person can open now, and `here`
 * those of them at this site: a record can name a repair that isn't. `naming`
 * are work orders whose events to read too, when no record links them yet.
 */
async function evidenceOf(
  db: Db,
  personId: string,
  siteId: string,
  workOrderId: string | null,
  naming: readonly string[] = [],
): Promise<
  TemporaryFixEvidence & {
    waiting: readonly WaitingTemporaryFix[];
    open: ReadonlySet<string>;
    here: ReadonlySet<string>;
  }
> {
  const params = [personId, siteId, ...(workOrderId ? [workOrderId] : [])];
  // i18n-ignore: SQL
  const jobs = workOrderId
    ? `SELECT $3::uuid AS id UNION
       SELECT work_order_id FROM ${TABLE} WHERE site_id = $2 AND repair_id = $3`
    : `SELECT work_order_id AS id FROM ${TABLE} WHERE site_id = $2`;
  const { rows } = await db.query<{
    records: RecordRow[];
    events: unknown[];
    waiting: {
      review_id: string;
      by: string;
      by_name: string | null;
      change: Change;
    }[];
    open: string[];
    here: string[];
  }>(
    `WITH job AS (${jobs}),
     named AS (
       SELECT id FROM job UNION
       SELECT unnest($${params.length + 1}::uuid[]) UNION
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
       (SELECT coalesce(jsonb_agg(jsonb_build_object('review_id', c.id, 'by', c.client_person_id,
           'by_name', (SELECT p.name FROM person p WHERE p.id::text = c.client_person_id),
           'change', ch.payload)
                                  ORDER BY c.sync_seq), '[]')
        FROM ${WAITING}
          AND lower(ch.payload -> 'fields' ->> 'work_order_id') IN (SELECT id::text FROM live)) AS waiting,
       ARRAY(SELECT id::text FROM live WHERE open) AS open,
       ARRAY(SELECT id::text FROM live WHERE open AND site_id = $2) AS here`,
    [...params, naming],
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
    waiting: found.waiting.map(({ review_id, by, by_name, change }) => {
      // Only one that read was routed to review.
      const command = temporaryFixOf(change);
      if (!command)
        throw new Error("waiting temporary fix does not read as a statement");
      return { review_id, command, said_by: { id: by, name: by_name ?? "" } };
    }),
    open: new Set(found.open),
    here: new Set(found.here),
  };
}

const ordersIn = (command: TemporaryFixCommand): string[] => [
  command.fix.work_order_id,
  ...("repair_id" in command ? [command.repair_id] : []),
];

/**
 * Locks the work orders a statement names in the order `lockOrders` does, for
 * a caller that goes on to lock one of them alone.
 */
export async function lockTemporaryFixOrders(
  tx: ActorTx,
  siteId: string,
  command: TemporaryFixCommand,
): Promise<void> {
  await tx.client.query(
    `SELECT 1 FROM work_order WHERE id = ANY ($1::uuid[]) AND site_id = $2
     ORDER BY id FOR NO KEY UPDATE`,
    [ordersIn(command), siteId],
  );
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

/** The review entry a statement's id has, decided or not: the record's own id. */
async function entryOf(db: Db, siteId: string, id: string) {
  const { rows } = await db.query<{
    id: string;
    client_person_id: string;
    late_reason: LateReason;
    late_at: Date;
    change: Change;
  }>(
    `SELECT c.id, c.client_person_id, c.late_reason, c.late_at, ch.payload AS change
     FROM sync_conflict c JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE c.site_id = $1 AND c.table_name = '${TABLE}' AND c.route = 'review_queue'
       AND c.record_id = $2
     ORDER BY c.sync_seq LIMIT 1`,
    [siteId, id],
  );
  return rows[0];
}

/**
 * Locks what a statement is judged on, in the order `applyTemporaryFix` names,
 * and asks who may send it. One id at a time passes, by either route: its
 * receipt and its review entry are both looked for only after that wait.
 */
async function holdStatement(
  tx: ActorTx,
  siteId: string,
  command: TemporaryFixCommand,
) {
  await holdRoles(tx.client, tx.actor);
  const { orders, held } = await lockOrders(tx, siteId, ordersIn(command));
  const refused = temporaryFixAccess(command, { site_id: siteId, orders });
  if (refused) return refused;
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('temporary-fix-id:' || $1::uuid::text, 0))",
    [command.id],
  );
  return {
    orders,
    held,
    receipt: await receiptOf(tx.client, command.id),
    entry: await entryOf(tx.client, siteId, command.id),
  };
}

/** What a phone's statement is to Hum before it is kept. */
export type TemporaryFixArrival =
  | TemporaryFixRefusal
  /** Hum has it, or the same mark or link: `applyTemporaryFix` says so. */
  | { arrived: "kept" }
  /** New, and late only if its work order makes it so. */
  | { arrived: "new" }
  /** It waits already, or was decided, as this entry. */
  | { arrived: "before"; review_id: string }
  /** It is late for a reason of its own, whatever its work order is now. */
  | { arrived: "late"; reason: LateReason; at: Date };

/**
 * Whether a phone's statement can be kept now, before `lateness` asks about
 * its work order. Besides what makes any entry late, it is late when:
 *
 * - it speaks of a round that ended and was followed by another: the work
 *   order is open again, and its finish then is no longer being written;
 * - it rests on a mark or a link that itself waits for review, and nothing
 *   else is wrong with it: it is judged as if those were accepted.
 *
 * One nobody could ever accept is refused here, so it isn't left to wait.
 */
export async function arrivalOf(
  tx: ActorTx,
  siteId: string,
  command: TemporaryFixCommand,
  now: () => number = Date.now,
): Promise<TemporaryFixArrival> {
  const held = await holdStatement(tx, siteId, command);
  if ("error" in held) return held;
  if (held.receipt) return { arrived: "kept" };
  if (held.entry) {
    const said = temporaryFixOf(held.entry.change);
    return said &&
      held.entry.client_person_id === tx.actor &&
      sameTemporaryFixCommand(said, command)
      ? { arrived: "before", review_id: held.entry.id }
      : { error: "id_taken" };
  }
  const evidence = await evidenceOf(
    tx.client,
    tx.actor,
    siteId,
    command.fix.work_order_id,
    ordersIn(command),
  );
  const waits = temporaryFixWaitsOn(command, evidence);
  const decision = decideTemporaryFix(command, {
    ...evidence,
    records: [
      ...evidence.records,
      ...waits.map(({ command: said, said_by }) => ({
        ...said,
        site_id: siteId,
        by: said_by?.id ?? "",
        by_name: said_by?.name ?? "",
      })),
    ],
    person: { id: tx.actor, name: "" },
    site_id: siteId,
    now: new Date(now()).toISOString(),
    orders: held.orders,
    receipt: null,
    late: true,
  });
  if ("error" in decision) return decision;
  if (waits[0]) {
    const rests = await entryOf(tx.client, siteId, waits[0].command.id);
    if (!rests) throw new Error("waiting temporary fix has no entry");
    return { arrived: "late", reason: rests.late_reason, at: rests.late_at };
  }
  if (!decision.write) return { arrived: "kept" };
  const judged = temporaryFixJudgedBy(command);
  const round =
    command.kind === "mark"
      ? command.fix.round
      : command.kind === "answer"
        ? command.repair_round
        : null;
  if (judged === null || round === null) return { arrived: "new" };
  const { round: current, finished } = roundOf(judged, evidence.events);
  return round < current
    ? {
        arrived: "late",
        reason: "completed",
        at: new Date(finished[round] ?? now()),
      }
    : { arrived: "new" };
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
 *
 * `late` is one a supervisor accepted: it is kept for the round it names,
 * whatever became of the work orders, and moves none of them. Without it, one
 * that waits for review, or was decided there, can't be sent around that.
 */
export async function applyTemporaryFix(
  tx: ActorTx,
  siteId: string,
  command: TemporaryFixCommand,
  now: () => number = Date.now,
  {
    late = false,
    madeAt = null,
  }: { late?: boolean; madeAt?: Date | null } = {},
): Promise<TemporaryFixDecision> {
  const statement = await holdStatement(tx, siteId, command);
  if ("error" in statement) return statement;
  const { orders, held, receipt, entry } = statement;
  if (entry && !receipt && !late) return { error: "id_taken" };
  const { rows: people } = await tx.client.query<{ name: string }>(
    "SELECT name FROM person WHERE id = $1",
    [tx.actor],
  );
  const decision = decideTemporaryFix(command, {
    ...(await evidenceOf(
      tx.client,
      tx.actor,
      siteId,
      command.fix.work_order_id,
    )),
    person: { id: tx.actor, name: people[0]?.name ?? "" },
    site_id: siteId,
    now: new Date(now()).toISOString(),
    orders,
    receipt,
    late,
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
    madeAt ? { siteId, madeAt } : undefined,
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
  /**
   * It is outstanding, and something waiting for review about work this reader
   * can't open is why, or part of why. That is all Hum says of it.
   */
  doubt_out_of_sight: boolean;
}

/** What one reader may be told: the work they can open, and about late entries. */
interface Reader {
  id: string;
  open: ReadonlySet<string>;
  /** Who sent a waiting entry is for its author and who may settle it, as in the inbox. */
  settles: boolean;
}

/** Takes out the repairs this reader can't open, with who and what they said. */
function asSeen(
  fix: TemporaryFix,
  { id, open, settles }: Reader,
): SeenTemporaryFix {
  const support = fix.support.filter(
    (r) => r.kind === "resolve" || open.has(r.repair_id),
  );
  return {
    ...fix,
    repair_ids: fix.repair_ids.filter((repair) => open.has(repair)),
    support,
    doubts: fix.doubts.filter((d) => open.has(d.repair_id)),
    history: fix.history
      .filter(({ answer }) => open.has(answer.repair_id))
      .map((said) => ({
        ...said,
        against: said.against.map((report) =>
          !report.awaiting_review || settles || report.by === id
            ? report
            : { ...report, by: null, by_name: null },
        ),
      })),
    resolved_out_of_sight: !fix.outstanding && support.length === 0,
    doubt_out_of_sight:
      fix.outstanding && fix.doubts.some((d) => !open.has(d.repair_id)),
  };
}

/** What they may read here, or null when that is nothing. */
async function readerAt(db: Db, personId: string, siteId: string) {
  const held = await rolesAt(db, personId, siteId);
  return mayDo(held, "readSiteRecords")
    ? { id: personId, settles: mayDo(held, "settleAnyConflict") }
    : null;
}

/** Every temporary fix at a site on work this person can open, resolved or not. */
export async function temporaryFixesAt(
  db: Db,
  personId: string,
  siteId: string,
): Promise<{ fixes: SeenTemporaryFix[] } | { error: "not_found" }> {
  const reader = await readerAt(db, personId, siteId);
  if (!reader) return { error: "not_found" };
  const { open, ...evidence } = await evidenceOf(db, personId, siteId, null);
  return {
    fixes: temporaryFixes(evidence)
      .filter(({ fix }) => open.has(fix.work_order_id))
      .map((fix) => asSeen(fix, { ...reader, open })),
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
  const reader = await readerAt(db, personId, siteId);
  if (!reader) return { error: "not_found" };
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
      .map((fix) => asSeen(fix, { ...reader, open })),
    asked: fixesAskedOn(workOrderId, evidence).filter(({ fix }) =>
      open.has(fix.work_order_id),
    ),
  };
}
