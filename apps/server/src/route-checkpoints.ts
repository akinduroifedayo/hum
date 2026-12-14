import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  type ChecklistResult,
  type ChecklistStep,
  type CheckpointResult,
  type CheckpointResultInput,
  type CheckpointState,
  checklistResultOf,
  checklistStepOf,
  checkpointHeld,
  checkpointResultOf,
  countedCheckpointResults,
  isLocked,
  type LateReason,
  mayRecordChecklist,
  type PmCheckpointDecision,
  type PmCheckpointOutcome,
  type PmCycleOutcome,
  type PmState,
  pmStopState,
  type ReviewResolution,
  type RouteStop,
  routeOutcomeCount,
  routeProgress,
  type WorkOrderCheckpoint,
  type WorkOrderError,
  workOrderCheckpointOf,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, heldList, mayDo, rolesOnWorkOrder } from "./access.ts";
import { crewsOf } from "./schedule.ts";

// Routes (#522; PM rule 1, WO rule 18). A route's work order has one
// `work_order_checkpoint` per stop, written only here by the PM code while
// its cycle is open, and a `checkpoint_result` per done or skipped stop,
// from phones and the API alike through `applyCheckpointResult`. The PM
// engine decides every state; this file only stores and reads what it says.

type Db = Pool | PoolClient;

/** The live assets of a route's work order, in walking order. */
export async function checkpointAssetsOf(
  tx: ActorTx,
  workOrderId: string,
): Promise<string[]> {
  const res = await tx.client.query<{ asset_id: string }>(
    `SELECT asset_id FROM work_order_checkpoint
     WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY position`,
    [workOrderId],
  );
  return res.rows.map((r) => r.asset_id);
}

export async function checkpointsOf(
  db: Db,
  workOrderId: string,
): Promise<WorkOrderCheckpoint[]> {
  const res = await db.query(
    `SELECT * FROM work_order_checkpoint
     WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY position, id`,
    [workOrderId],
  );
  return res.rows
    .map(workOrderCheckpointOf)
    .filter((c): c is WorkOrderCheckpoint => c !== null);
}

/** Every result, in the order they reached Hum. */
export async function checkpointResultsOf(
  db: Db,
  workOrderId: string,
): Promise<CheckpointResult[]> {
  const res = await db.query(
    "SELECT * FROM checkpoint_result WHERE work_order_id = $1 ORDER BY sync_seq",
    [workOrderId],
  );
  return res.rows
    .map(checkpointResultOf)
    .filter((r): r is CheckpointResult => r !== null);
}

/** A checkpoint entry that reached Hum late, open or decided (WO rule 18). */
export interface LateCheckpointResult {
  review_id: string;
  checkpoint_id: string;
  person_id: string;
  value: { status: CheckpointResult["status"]; reason?: string };
  late_reason: LateReason;
  late_at: Date;
  status: "open" | "resolved";
  resolution: ReviewResolution | null;
}

/** Its late entries, oldest first: one kept as a note on a Cancelled order shows here only. */
export async function lateCheckpointResultsOf(
  db: Db,
  workOrderId: string,
): Promise<LateCheckpointResult[]> {
  const late = await db.query<LateCheckpointResult>(
    `SELECT c.id AS review_id, c.client_person_id AS person_id,
            ch.payload -> 'fields' ->> 'checkpoint_id' AS checkpoint_id,
            jsonb_strip_nulls(jsonb_build_object(
              'status', ch.payload -> 'fields' -> 'status',
              'reason', ch.payload -> 'fields' -> 'reason')) AS value,
            c.late_reason, c.late_at, c.status, c.resolution
     FROM sync_conflict c
     JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE c.route = 'review_queue' AND c.table_name = 'checkpoint_result'
       AND ch.payload -> 'fields' ->> 'work_order_id' = $1::text
     ORDER BY c.created_at, c.id`,
    [workOrderId],
  );
  return late.rows;
}

/** The counted result of each checkpoint, with its day when `dayOf` is given; the engine's Complete takes those it waits for. */
export async function routeDecisions(
  db: Db,
  workOrderId: string,
  dayOf?: (at: Date) => number,
): Promise<PmCheckpointDecision[]> {
  const checkpoints = await checkpointsOf(db, workOrderId);
  const counted = countedCheckpointResults(
    await checkpointResultsOf(db, workOrderId),
  );
  return checkpoints.flatMap((c): PmCheckpointDecision[] => {
    const result = counted.get(c.id);
    if (!result) return [];
    return [
      result.status === "done"
        ? {
            asset_id: c.asset_id,
            status: "done",
            ...(dayOf && { day: dayOf(new Date(result.recorded_at)) }),
          }
        : {
            asset_id: c.asset_id,
            status: "skipped",
            reason: result.reason ?? "",
          },
    ];
  });
}

/**
 * A new route work order's checkpoints, in the version's walking order, each
 * with its steps and the meters read there.
 */
export async function createCheckpoints(
  tx: ActorTx,
  site: string,
  orderId: string,
  state: PmState,
  version: { id: string; snapshot: { checkpoints?: RouteStop[] } },
) {
  const next = await tx.client.query<{ next: number }>(
    "SELECT coalesce(max(position), 0) + 1 AS next FROM checklist_step WHERE work_order_id=$1",
    [orderId],
  );
  let position = next.rows[0]?.next ?? 1;
  for (const [index, stop] of (version.snapshot.checkpoints ?? []).entries()) {
    const made = await createRecord(tx, "work_order_checkpoint", {
      site_id: site,
      work_order_id: orderId,
      position: index + 1,
      asset_id: stop.asset_id,
      state: pmStopState(state, stop.asset_id),
      readings: JSON.stringify(stop.readings),
    });
    for (const step of stop.checklist)
      await createRecord(tx, "checklist_step", {
        site_id: site,
        work_order_id: orderId,
        position: position++,
        from_pm_version_id: version.id,
        checkpoint_id: made.id,
        ...step,
      });
  }
}

/** The open work order's checkpoints follow the engine: left out while paused, dropped once Retired. */
export async function syncCheckpointStates(
  tx: ActorTx,
  orderId: string,
  state: PmState,
) {
  const rows = await tx.client.query<{
    id: string;
    asset_id: string;
    state: CheckpointState;
  }>(
    `SELECT id, asset_id, state FROM work_order_checkpoint
     WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY position
     FOR NO KEY UPDATE`,
    [orderId],
  );
  for (const row of rows.rows) {
    const to = pmStopState(state, row.asset_id);
    if (to !== row.state)
      await updateRecord(tx, "work_order_checkpoint", row.id, { state: to });
  }
}

/** SQL: the route PM `p` has one of the assets in `$n` on it, now or in its open cycle. */
export function routeHolds(p: string, param: string): string {
  return `(${p}.kind = 'route' AND EXISTS (SELECT 1 FROM unnest(${param}::uuid[]) held(id)
    WHERE ${p}.checkpoints @> jsonb_build_array(jsonb_build_object('asset_id', held.id::text))
       OR coalesce(${p}.schedule -> 'assets', '{}'::jsonb) ? held.id::text))`;
}

/**
 * The asset a route entry was made at: a checkpoint result's stop, a step's
 * stop, or a reading's meter. Null for anything else.
 */
export async function routeEntryAsset(
  db: Db,
  table: string,
  fields: Record<string, unknown>,
  site: string,
): Promise<string | null> {
  const id = (name: string) =>
    typeof fields[name] === "string" ? (fields[name] as string) : null;
  const UUID = /^[0-9a-f-]{36}$/i;
  const sql =
    table === "checkpoint_result"
      ? [
          "checkpoint_id",
          "SELECT asset_id FROM work_order_checkpoint WHERE id = $1 AND site_id = $2",
        ]
      : table === "checklist_result"
        ? [
            "step_id",
            `SELECT c.asset_id FROM checklist_step s
            JOIN work_order_checkpoint c ON c.id = s.checkpoint_id
            WHERE s.id = $1 AND s.site_id = $2`,
          ]
        : table === "meter_reading"
          ? [
              "meter_id",
              "SELECT asset_id FROM meter WHERE id = $1 AND site_id = $2",
            ]
          : null;
  const value = sql ? id(sql[0] as string) : null;
  if (!sql || !value || !UUID.test(value)) return null;
  const res = await db.query<{ asset_id: string }>(sql[1] as string, [
    value,
    site,
  ]);
  return res.rows[0]?.asset_id ?? null;
}

export interface CheckpointRecordOptions {
  siteId?: string;
  /** When the device made it. */
  madeAt?: Date | null;
  offline?: boolean;
  /** An accepted late entry (WO rule 18), filed after its reopen. */
  late?: boolean;
}

type Locked = {
  site_id: string;
  status: Parameters<typeof isLocked>[0];
  lead_id: string | null;
  assignee_ids: string[];
  crew_id: string | null;
};

/**
 * One checkpoint done or skipped with a reason (PM rule 1), by whoever may
 * do the work: its Technician on it, a Supervisor, a guest on work assigned
 * to them. Two results for one checkpoint are both kept and never clash:
 * the first to reach Hum counts. Done needs the stop's required steps and
 * readings. A left-out stop is refused online; made offline before the
 * phone saw it left out, it is kept and counts if the asset comes back.
 */
export async function applyCheckpointResult(
  tx: ActorTx,
  personId: string,
  input: CheckpointResultInput & { id: string; work_order_id: string },
  options: CheckpointRecordOptions = {},
): Promise<
  { result: CheckpointResult } | WorkOrderError | { error: "wrong_site" }
> {
  const found = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id AND s.deleted_at IS NULL
     WHERE w.id = $1 AND w.deleted_at IS NULL FOR NO KEY UPDATE OF w`,
    [input.work_order_id],
  );
  const order = found.rows[0];
  if (!order) return { error: "not_found" };
  if (options.siteId !== undefined && options.siteId !== order.site_id)
    return { error: "wrong_site" };
  const held = await rolesOnWorkOrder(tx.client, personId, {
    id: input.work_order_id,
    site_id: order.site_id,
  });
  if (!held.guest && !mayDo(held, "readSiteRecords"))
    return { error: "not_found" };
  if (!mayDo(held, "startAndCompleteWork")) return { error: "role_refused" };
  const earlier = await tx.client.query(
    "SELECT * FROM checkpoint_result WHERE id = $1",
    [input.id],
  );
  if (earlier.rows[0]) {
    const was = checkpointResultOf(earlier.rows[0]);
    return was &&
      was.recorded_by === personId &&
      was.work_order_id === input.work_order_id &&
      was.checkpoint_id === input.checkpoint_id
      ? { result: was }
      : { error: "id_taken" };
  }
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (
    !held.guest &&
    !mayRecordChecklist(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
      heldList(held),
    )
  )
    return { error: "work_order_not_assigned" };
  const checkpoint = workOrderCheckpointOf(
    (
      await tx.client.query(
        `SELECT * FROM work_order_checkpoint
         WHERE id = $1 AND work_order_id = $2 AND deleted_at IS NULL`,
        [input.checkpoint_id, input.work_order_id],
      )
    ).rows[0],
  );
  if (!checkpoint) return { error: "checkpoint_result_invalid" };
  if (
    checkpoint.state === "dropped" ||
    (checkpoint.state === "left_out" && options.offline !== true)
  )
    return { error: "checkpoint_left_out" };
  if (input.status === "done" && options.late !== true) {
    const steps = await tx.client.query(
      `SELECT * FROM checklist_step
       WHERE work_order_id = $1 AND checkpoint_id = $2 AND deleted_at IS NULL`,
      [input.work_order_id, checkpoint.id],
    );
    const results = await tx.client.query(
      "SELECT * FROM checklist_result WHERE work_order_id = $1",
      [input.work_order_id],
    );
    const read = await tx.client.query<{ meter_id: string }>(
      `SELECT DISTINCT r.meter_id FROM meter_reading r
       WHERE r.work_order_id = $1 AND NOT EXISTS (
         SELECT 1 FROM meter_decision d WHERE d.reading_id = r.id AND d.kind = 'void')
         AND (NOT r.held OR EXISTS (
           SELECT 1 FROM meter_decision d WHERE d.reading_id = r.id AND d.kind = 'release'))`,
      [input.work_order_id],
    );
    const left = checkpointHeld(
      checkpoint,
      steps.rows
        .map(checklistStepOf)
        .filter((s): s is ChecklistStep => s !== null),
      results.rows
        .map(checklistResultOf)
        .filter((r): r is ChecklistResult => r !== null),
      read.rows.map((r) => r.meter_id),
    );
    if (left.steps.length > 0 || left.meters.length > 0)
      return { error: "checkpoint_incomplete" };
  }
  await actAs(tx, held, "startAndCompleteWork", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const made = await tx.client.query(
    `INSERT INTO checkpoint_result (id, site_id, work_order_id, checkpoint_id,
       status, reason, recorded_at, recorded_by_role, made_offline)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
       CASE WHEN $8::boolean THEN 'guest'
         ELSE coalesce(current_setting('hum.actor_role', true), '') END, $9)
     RETURNING *`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      checkpoint.id,
      input.status,
      input.status === "skipped" ? (input.reason ?? null) : null,
      input.recorded_at ?? (options.madeAt ?? new Date()).toISOString(),
      held.guest,
      options.offline === true,
    ],
  );
  return { result: checkpointResultOf(made.rows[0]) as CheckpointResult };
}

/** A route's PM fields this file reads. */
export interface RouteRow {
  id: string;
  site_id: string;
  location_id: string;
  checkpoints: RouteStop[];
}

interface StopRow {
  asset_id: string;
  name: string;
  code: string;
  state: string;
  place: { id: string; name: string };
  retired_at: Date | null;
}

interface RouteOutcomeRow {
  id: string;
  cycle_index: number;
  due_on: string;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  switched_off_by: string | null;
  switched_off_by_name: string | null;
  switched_off_at: Date | null;
  work_order_id: string | null;
  work_order_code: string | null;
  checkpoints: PmCheckpointOutcome[];
  skipped_by: string | null;
  skipped_by_name: string | null;
}

/** Who a work order is assigned to: its lead, else its first person, else its crew. */
async function assignedTo(db: Db, order: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string | null }>(
    `SELECT coalesce(p.name, c.name) AS name FROM work_order w
       LEFT JOIN person p
         ON p.id = coalesce(w.lead_id, (w.assignee_ids ->> 0)::uuid)
       LEFT JOIN site_crew c ON c.id = w.crew_id
     WHERE w.id = $1`,
    [order],
  );
  return rows[0]?.name ?? null;
}

/**
 * Everything a route's list row and page show beyond an asset PM's: its
 * location and path, its stops with each asset's name, code, state, place
 * and date retired, the open work order's checkpoints, progress and person,
 * and each cycle's per-checkpoint outcomes with counts and who skipped it and
 * why.
 */
export async function routeView(
  db: Db,
  route: RouteRow,
  openOrderId: string | null,
  outcomeLimit: number | null = null,
) {
  const unplaced = sessionText("session.records.unplacedAssets");
  const [location, stops, outcomes, checkpoints, results] = await Promise.all([
    db.query<{ id: string; name: string; path: string[] }>(
      `WITH RECURSIVE up AS (
         SELECT l.id, l.parent_id, hum_location_name(l, $2) AS name, 0 AS depth
         FROM location l WHERE l.id = $1
         UNION ALL
         SELECT p.id, p.parent_id, hum_location_name(p, $2), up.depth + 1
         FROM up JOIN location p ON p.id = up.parent_id)
       SELECT (SELECT id FROM up WHERE depth = 0) AS id,
              (SELECT name FROM up WHERE depth = 0) AS name,
              array_agg(name ORDER BY depth DESC) AS path
       FROM up`,
      [route.location_id, unplaced],
    ),
    db.query<StopRow>(
      `SELECT a.id AS asset_id, a.name, a.code, a.state,
              CASE WHEN l.id IS NOT NULL THEN
                json_build_object('id', l.id, 'name', hum_location_name(l, $3)) END AS place,
              CASE WHEN a.state = 'retired' THEN coalesce(
                (SELECT max(e.created_at) FROM asset_event e
                 WHERE e.asset_id = a.id AND e.to_state = 'retired'), a.updated_at)
              END AS retired_at
       FROM asset a LEFT JOIN location l ON l.id = a.location_id
       WHERE a.site_id = $1 AND a.id = ANY($2::uuid[])`,
      [route.site_id, route.checkpoints.map((c) => c.asset_id), unplaced],
    ),
    db.query<RouteOutcomeRow>(
      `SELECT o.id, o.cycle_index, o.due_on::text, o.ended_on::text, o.outcome,
              o.reason, o.switched_off_by, o.switched_off_by_name, o.switched_off_at,
              o.work_order_id, w.code AS work_order_code, o.checkpoints,
              CASE WHEN o.outcome = 'skipped' THEN o.created_by END AS skipped_by,
              CASE WHEN o.outcome = 'skipped' THEN hum_actor_name(o.created_by) END
                AS skipped_by_name
       FROM pm_cycle_outcome o LEFT JOIN work_order w ON w.id = o.work_order_id
       WHERE o.pm_id = $1 ORDER BY o.cycle_index DESC LIMIT $2::int`,
      [route.id, outcomeLimit],
    ),
    openOrderId ? checkpointsOf(db, openOrderId) : Promise.resolve([]),
    openOrderId ? checkpointResultsOf(db, openOrderId) : Promise.resolve([]),
  ]);
  const byAsset = new Map(stops.rows.map((s) => [s.asset_id, s]));
  const counted = countedCheckpointResults(results);
  return {
    location: location.rows[0] ?? null,
    stops: route.checkpoints.map((stop, index) => {
      const asset = byAsset.get(stop.asset_id);
      return {
        position: index + 1,
        asset_id: stop.asset_id,
        asset_name: asset?.name ?? null,
        asset_code: asset?.code ?? null,
        asset_state: asset?.state ?? null,
        place: asset?.place ?? null,
        retired_at: asset?.retired_at ?? null,
        checklist: stop.checklist,
        readings: stop.readings,
      };
    }),
    outcomes: outcomes.rows.map((o) => ({
      ...o,
      counts: routeOutcomeCount(o.checkpoints),
    })),
    open: openOrderId
      ? {
          assigned_to: await assignedTo(db, openOrderId),
          progress: routeProgress(checkpoints, results),
          checkpoints: checkpoints.map((c) => ({
            ...c,
            result: counted.get(c.id) ?? null,
          })),
        }
      : null,
  };
}
