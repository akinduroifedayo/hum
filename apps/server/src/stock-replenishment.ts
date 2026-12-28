import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { StockTargets } from "@hum/session";
import type { Pool } from "pg";
import { workOrderVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import type { PurchaseDb } from "./purchasing-data.ts";
import { type Restored, restoredFrom } from "./since-restore.ts";
import { stockBelowMinimum } from "./stock-below-minimum.ts";
import { roundQty } from "./stock-quantity.ts";

interface TargetRow extends RecordFields {
  minimum: string | null;
  maximum: string | null;
}

export function stockTargetsOf(
  minimum: string | null,
  maximum: string | null,
  version: number,
): StockTargets {
  return {
    minimum: minimum === null ? null : Number(minimum),
    maximum: maximum === null ? null : Number(maximum),
    version,
  };
}

/**
 * Whether the target's stock was already below its minimum at the restore, and
 * no sweep since has seen it above. What it held then is what its first audit
 * entry since replaced, or what it holds now.
 */
async function lowAtRestore(
  tx: ActorTx,
  { entry }: Restored,
  target: string,
): Promise<boolean> {
  const then = (table: string, row: string) => `LEFT JOIN LATERAL (
       SELECT true AS changed, before_value AS value FROM audit_entry
       WHERE table_name = '${table}' AND record_id = ${row}.id AND id > $2
       ORDER BY id LIMIT 1) ${row}_first ON true
     CROSS JOIN LATERAL jsonb_populate_record(NULL::${table},
       CASE WHEN ${row}_first.changed THEN ${row}_first.value ELSE to_jsonb(${row}) END) ${row}_then`;
  const { rowCount } = await tx.client.query(
    `SELECT 1 FROM part_stock_target t
     ${then("part_stock_target", "t")}
     JOIN part_bin b ON b.site_id = t.site_id AND b.part_id = t.part_id
       AND b.storeroom_id = t.storeroom_id
     ${then("part_bin", "b")}
     JOIN storeroom_bin s ON s.id = b.bin_id
     ${then("storeroom_bin", "s")}
     WHERE t.id = $1 AND t_then.maximum IS NOT NULL
       AND b_then.id IS NOT NULL AND b_then.deleted_at IS NULL
       AND s_then.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM part_stock_alert o
         JOIN audit_entry e ON e.table_name = 'part_stock_alert' AND e.record_id = o.id
         WHERE o.target_id = t.id AND e.id > $2)
     GROUP BY t_then.minimum
     HAVING sum(b_then.on_hand - b_then.reserved) < t_then.minimum`,
    [target, entry],
  );
  return rowCount === 1;
}

/**
 * Whether the target's stock has stayed below its minimum since an audit
 * entry. It takes back what changed after that entry, the newest transaction
 * first, and judges only between transactions, so a move between two bins is
 * one change.
 */
async function lowSince(
  tx: ActorTx,
  target: string,
  entry: string,
): Promise<boolean> {
  const { rowCount } = await tx.client.query(
    `WITH target AS (SELECT * FROM part_stock_target WHERE id = $1),
     record AS (
       SELECT 'part_stock_target' AS name, id, -minimum AS spare FROM target
       UNION ALL
       SELECT 'part_bin', b.id, b.on_hand - b.reserved
       FROM target t JOIN part_bin b USING (site_id, part_id, storeroom_id)
       WHERE b.deleted_at IS NULL
     )
     SELECT 1 FROM (
       SELECT (SELECT sum(spare) FROM record) - sum(sum(v.sign * CASE
           WHEN r.name = 'part_bin' THEN
             coalesce((v.value->>'on_hand')::numeric - (v.value->>'reserved')::numeric, 0)
           WHEN v.value->>'maximum' IS NULL THEN 'Infinity'
           ELSE coalesce(-(v.value->>'minimum')::numeric, 'Infinity') END
         )) OVER (ORDER BY max(e.id) DESC) AS spare
       FROM record r
       JOIN audit_entry e ON e.table_name = r.name AND e.record_id = r.id AND e.id > $2
       CROSS JOIN LATERAL (VALUES (1, e.after_value), (-1, e.before_value)) v(sign, value)
       GROUP BY e.sync_txid
     ) before_change WHERE spare >= 0 LIMIT 1`,
    [target, entry],
  );
  return rowCount === 0;
}

const ALERT_LOCK = "hum:stock-replenishment";
const SWEEP = "system:stock-replenishment";
/** Authors the alerts of stock already low at a restore, which tell nobody. */
const RESTORE = "system:restore";

/** Lasts for the transaction, so a failure leaves no other actor behind. */
const setActor = (tx: ActorTx, actor: string) =>
  tx.client.query("SELECT set_config('hum.actor', $1, true)", [actor]);

async function openAlerts(tx: ActorTx, targets: readonly string[]) {
  if (!targets.length) return [];
  const { rows } = await tx.client.query<{ id: string; site_id: string }>(
    `INSERT INTO part_stock_alert (site_id, target_id)
     SELECT site_id, target_id FROM part_stock_below_minimum
     WHERE target_id = ANY($1::uuid[])
     ON CONFLICT (target_id) WHERE resolved_at IS NULL DO NOTHING
     RETURNING id, site_id`,
    [targets],
  );
  return rows;
}

/**
 * Records, and tells nobody of, each part a quiet work order has just taken
 * from at or above its minimum to below it (#1487). Call it last in the
 * order's transaction. The alert's author marks it as quiet for the sweep.
 */
export async function openQuietStockAlerts(
  tx: ActorTx,
  site: string,
  { entry }: Restored,
) {
  const { rows } = await tx.client.query<{ target_id: string }>(
    `SELECT low.target_id FROM (${stockBelowMinimum("$1")}) low
     JOIN (
       SELECT b.part_id, b.storeroom_id,
              sum(was.available - (b.on_hand - b.reserved)) AS taken
       FROM part_bin b CROSS JOIN LATERAL (
         SELECT (before_value->>'on_hand')::numeric
                - (before_value->>'reserved')::numeric AS available
         FROM audit_entry WHERE table_name = 'part_bin' AND record_id = b.id
           AND id > $2 AND sync_txid = pg_current_xact_id()
         ORDER BY id LIMIT 1) was
       WHERE b.site_id = $1 AND b.sync_txid = pg_current_xact_id()
       GROUP BY b.part_id, b.storeroom_id
     ) here USING (part_id, storeroom_id)
     WHERE low.maximum IS NOT NULL AND low.available + here.taken >= low.minimum`,
    [site, entry],
  );
  if (!rows.length) return;
  const targets = rows.map((row) => row.target_id);
  // One writer of alerts at a time, so two can't wait for each other's rows.
  await tx.client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
    ALERT_LOCK,
  ]);
  await tx.client.query(
    `UPDATE part_stock_alert SET resolved_at = now()
     WHERE target_id = ANY($1::uuid[]) AND resolved_at IS NULL AND created_by <> $2`,
    [targets, SWEEP],
  );
  await openAlerts(tx, targets);
}

/**
 * Closes each quiet alert whose stock recovered, so a later fall opens one
 * that tells. A quiet order holds the site's stock while it opens its alert,
 * so what came after has a later audit entry. The sweep holds nothing, so an
 * alert of its own is judged from the restore.
 */
async function endQuietAlerts(tx: ActorTx, { entry }: Restored) {
  const { rows } = await tx.client.query<{
    id: string;
    target_id: string;
    since: string;
  }>(
    `SELECT a.id, a.target_id, greatest($2::bigint, (
       SELECT max(e.id) FROM audit_entry e
       WHERE e.table_name = 'part_stock_alert' AND e.record_id = a.id
         AND a.created_by <> $3))::text AS since
     FROM part_stock_alert a WHERE a.resolved_at IS NULL AND a.created_by <> $1`,
    [SWEEP, entry, RESTORE],
  );
  for (const alert of rows)
    if (!(await lowSince(tx, alert.target_id, alert.since)))
      await updateRecord(tx, "part_stock_alert", alert.id, {
        resolved_at: new Date(),
      });
}

export async function sweepStockAlerts(pool: Pool) {
  await withActor(pool, SWEEP, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    const lock = await tx.client.query<{ taken: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext($1)) AS taken",
      [ALERT_LOCK],
    );
    if (!lock.rows[0]?.taken) return;
    await tx.client.query(
      `UPDATE part_stock_alert a SET resolved_at = now()
       WHERE a.resolved_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM part_stock_below_minimum low WHERE low.target_id = a.target_id
       )`,
    );
    const restored = await restoredFrom(tx.client);
    if (restored) await endQuietAlerts(tx, restored);
    const { rows: low } = await tx.client.query<{ target_id: string }>(
      `SELECT low.target_id FROM part_stock_below_minimum low
       WHERE NOT EXISTS (SELECT 1 FROM part_stock_alert a
         WHERE a.target_id = low.target_id AND a.resolved_at IS NULL)`,
    );
    const silent: string[] = [];
    const told: string[] = [];
    for (const { target_id } of low) {
      const quiet =
        restored &&
        (await lowAtRestore(tx, restored, target_id)) &&
        (await lowSince(tx, target_id, restored.entry));
      (quiet ? silent : told).push(target_id);
    }
    await setActor(tx, RESTORE);
    await openAlerts(tx, silent);
    await setActor(tx, SWEEP);
    for (const alert of await openAlerts(tx, told))
      await emitEvent(tx, {
        kind: "stock_below_minimum",
        siteId: alert.site_id,
        recordId: alert.id,
      });
  });
}

function validTarget(value: number | null) {
  return (
    value === null ||
    (value >= 0 && value < 100_000_000_000 && roundQty(value) === value)
  );
}

export async function saveStockTargets(
  tx: ActorTx,
  site: string,
  part: string,
  storeroom: string,
  input: StockTargets,
) {
  const { minimum, maximum, version } = input;
  if (!validTarget(minimum))
    return {
      error: "bad_request",
      field: "minimum",
      problem: "invalid",
    } as const;
  if (
    !validTarget(maximum) ||
    (minimum !== null && maximum !== null && minimum > maximum)
  )
    return {
      error: "bad_request",
      field: "maximum",
      problem: "invalid",
    } as const;
  const scope = [site, part, storeroom];
  // An undone import can take the part away until this is held.
  await lockPartReservations(tx, site);
  const room = await tx.client.query(
    `SELECT r.id
     FROM storeroom r
     WHERE r.site_id = $1 AND r.id = $3 AND r.deleted_at IS NULL
       AND EXISTS (
         SELECT 1 FROM part_bin pb
         JOIN part p ON p.id = pb.part_id AND p.deleted_at IS NULL
         JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
         WHERE pb.site_id = r.site_id AND pb.storeroom_id = r.id
           AND pb.part_id = $2 AND pb.deleted_at IS NULL
       )
     FOR UPDATE OF r`,
    scope,
  );
  if (!room.rows.length) return { error: "not_found" } as const;
  const { rows } = await tx.client.query<TargetRow>(
    `SELECT * FROM part_stock_target
     WHERE site_id = $1 AND part_id = $2 AND storeroom_id = $3 FOR UPDATE`,
    scope,
  );
  const current = rows[0];
  const saved = stockTargetsOf(
    current?.minimum ?? null,
    current?.maximum ?? null,
    current?.version ?? 0,
  );
  if (version !== saved.version) return { error: "version_changed" } as const;
  if (minimum === saved.minimum && maximum === saved.maximum)
    return { targets: saved };
  const updated = current
    ? await updateRecord<TargetRow>(tx, "part_stock_target", current.id, {
        minimum,
        maximum,
      })
    : await createRecord<TargetRow>(tx, "part_stock_target", {
        site_id: site,
        part_id: part,
        storeroom_id: storeroom,
        minimum,
        maximum,
      });
  if (!updated) return { error: "not_found" } as const;
  return {
    targets: stockTargetsOf(updated.minimum, updated.maximum, updated.version),
  };
}

type ReplenishmentStock = {
  maximum: number;
  available: number;
  onOrder: number;
  jobShortages: number;
  matchingPending: number;
  unitsPerPack: number;
};

export function replenishmentQuantity(stock: ReplenishmentStock) {
  const expectedAvailable = roundQty(
    stock.available + stock.onOrder - stock.jobShortages,
  );
  const needed = Math.max(0, roundQty(stock.maximum - expectedAvailable));
  const moreToRequest = Math.max(0, roundQty(needed - stock.matchingPending));
  const packs = Math.ceil(moreToRequest / stock.unitsPerPack);
  const proposedUnits = packs * stock.unitsPerPack;
  const projectedAvailable = roundQty(expectedAvailable + proposedUnits);

  return {
    needed,
    moreToRequest,
    packs,
    proposedUnits,
    projectedAvailable,
    excess: Math.max(0, roundQty(projectedAvailable - stock.maximum)),
  };
}
export async function readReplenishmentInputs(
  db: PurchaseDb,
  site: string,
  part: string,
  storeroom: string | null,
) {
  const { rows } = await db.query<{
    available: string;
    on_order: string;
    matching_pending: string;
    shortages: { work_order_id: string; units: number }[];
  }>(
    `WITH bins AS (
       SELECT pb.id, pb.on_hand, pb.reserved, pb.on_order
       FROM part_bin pb
       JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
       JOIN storeroom r ON r.id = pb.storeroom_id AND r.deleted_at IS NULL
       JOIN part p ON p.id = pb.part_id AND p.deleted_at IS NULL
       WHERE pb.site_id = $1 AND pb.part_id = $2 AND ($3::uuid IS NULL OR pb.storeroom_id = $3)
         AND pb.deleted_at IS NULL
     ), reservation_demand AS (
       SELECT w.id AS work_order_id, sum(res.shortage) AS units,
              sum(res.requested) AS requested
       FROM work_order_part_reservation res
       JOIN bins ON bins.id = res.part_bin_id
       JOIN work_order w ON w.id = res.work_order_id AND w.site_id = res.site_id
       WHERE res.site_id = $1 AND res.deleted_at IS NULL
         AND w.deleted_at IS NULL AND w.status NOT IN ('closed', 'cancelled')
       GROUP BY w.id
     ), unplaced_demand AS (
       ${
         storeroom === null
           ? `SELECT w.id AS work_order_id, sum((need->>'quantity')::numeric) AS units
            FROM work_order w CROSS JOIN LATERAL jsonb_array_elements(w.pm_unplaced_parts) need
            WHERE w.site_id = $1 AND w.deleted_at IS NULL
              AND w.status NOT IN ('closed', 'cancelled') AND need->>'part_id' = ($2::uuid)::text
            GROUP BY w.id`
           : "SELECT NULL::uuid AS work_order_id, NULL::numeric AS units WHERE false"
       }
     ), shortages AS (
       SELECT work_order_id,
              coalesce(r.units, 0) + greatest(0, coalesce(u.units, 0) - coalesce(r.requested, 0)) AS units
       FROM reservation_demand r FULL JOIN unplaced_demand u USING (work_order_id)
       WHERE coalesce(r.units, 0) + greatest(0, coalesce(u.units, 0) - coalesce(r.requested, 0)) > 0
     ), matching AS (
       SELECT q.id, q.site_id, q.requested_units, q.terms_id
       FROM purchase_request q JOIN bins ON bins.id = q.part_bin_id
       WHERE q.site_id = $1 AND q.part_id = $2 AND q.deleted_at IS NULL
         AND q.status IN ('pending', 'approved')
     ), allocations AS (
       SELECT a.request_id, sum(a.assigned_units) AS assigned,
              coalesce(sum(t.stock_units) FILTER (WHERE o.status IN ('pending', 'approved')), 0) AS supplied
       FROM matching q JOIN purchase_order_allocation a
         ON a.request_id = q.id AND a.site_id = q.site_id
       JOIN purchase_allocated_order o ON o.id = a.order_id AND o.site_id = a.site_id
       JOIN purchase_terms t ON t.id = a.terms_id AND t.site_id = a.site_id
       WHERE o.status IN ('pending', 'approved', 'dispatched')
       GROUP BY a.request_id
     ), pipeline AS (
       SELECT CASE
         WHEN o.status IN ('pending', 'approved') THEN order_terms.stock_units
         WHEN o.id IS NOT NULL THEN 0
         WHEN a.request_id IS NOT NULL
           THEN a.supplied + greatest(0, q.requested_units - a.assigned)
         ELSE request_terms.stock_units
       END AS units
       FROM matching q
       JOIN purchase_terms request_terms
         ON request_terms.id = q.terms_id AND request_terms.site_id = q.site_id
       LEFT JOIN purchase_order o ON o.request_id = q.id AND o.site_id = q.site_id
       LEFT JOIN purchase_terms order_terms
         ON order_terms.id = o.terms_id AND order_terms.site_id = o.site_id
       LEFT JOIN allocations a ON a.request_id = q.id
     )
     SELECT sum(on_hand - reserved) AS available, sum(on_order) AS on_order,
       (SELECT coalesce(sum(units), 0) FROM pipeline) AS matching_pending,
       (SELECT coalesce(jsonb_agg(shortages ORDER BY work_order_id), '[]'::jsonb)
        FROM shortages) AS shortages
     FROM bins HAVING count(*) > 0`,
    [site, part, storeroom],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    available: Number(row.available),
    onOrder: Number(row.on_order),
    matchingPending: Number(row.matching_pending),
    jobShortages: roundQty(
      row.shortages.reduce((total, job) => total + job.units, 0),
    ),
    jobs: row.shortages,
  };
}

export async function readStockAlert(
  db: PurchaseDb,
  site: string,
  alert: string,
  person: string,
  receivingBin?: string,
) {
  const { rows } = await db.query<{
    part_id: string;
    storeroom_id: string;
    part_bin_id: string;
    minimum: string | null;
    maximum: string | null;
    work_order_id?: string;
  }>(
    receivingBin
      ? `SELECT pb.part_id, pb.storeroom_id, pb.id AS part_bin_id,
                t.minimum, t.maximum, w.id AS work_order_id
         FROM work_order w
         JOIN site s ON s.id = w.site_id
         JOIN part_bin pb ON pb.site_id = w.site_id AND pb.id = $4
         LEFT JOIN part_stock_target t ON t.site_id = pb.site_id
           AND t.part_id = pb.part_id AND t.storeroom_id = pb.storeroom_id
         WHERE w.site_id = $1 AND w.id = $2 AND w.deleted_at IS NULL
           AND pb.deleted_at IS NULL AND w.pm_id IS NOT NULL
           AND w.status NOT IN ('closed', 'cancelled') AND ${workOrderVisibleTo("$3")}`
      : `SELECT t.part_id, t.storeroom_id, pb.id AS part_bin_id, t.minimum, t.maximum
     FROM part_stock_alert a
     JOIN part_stock_below_minimum low ON low.target_id = a.target_id
     JOIN part_stock_target t ON t.id = a.target_id AND t.site_id = a.site_id
     JOIN part_bin pb ON pb.site_id = a.site_id AND pb.part_id = t.part_id
       AND pb.storeroom_id = t.storeroom_id AND pb.deleted_at IS NULL
     JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
     WHERE a.site_id = $1 AND a.id = $2 AND a.resolved_at IS NULL
     ORDER BY lower(b.name), pb.id LIMIT 1`,
    receivingBin ? [site, alert, person, receivingBin] : [site, alert],
  );
  const row = rows[0];
  if (!row) return null;
  const stock = await readReplenishmentInputs(
    db,
    site,
    row.part_id,
    receivingBin ? null : row.storeroom_id,
  );
  if (!stock) return null;
  if (
    row.work_order_id &&
    !stock.jobs.some((job) => job.work_order_id === row.work_order_id)
  )
    return null;
  const minimum = row.minimum === null ? null : Number(row.minimum);
  const belowMinimum = minimum !== null && stock.available < minimum;
  if (!receivingBin && !belowMinimum) return null;
  const maximum =
    belowMinimum && row.maximum !== null ? Number(row.maximum) : null;
  const visible = await db.query<{
    id: string;
    code: string | null;
    title: string;
  }>(
    `SELECT w.id, w.code, w.title FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.site_id = $2 AND w.id = ANY($3::uuid[]) AND w.deleted_at IS NULL
       AND ${workOrderVisibleTo("$1")}`,
    [person, site, stock.jobs.map((job) => job.work_order_id)],
  );
  const visibleJobs = new Map(
    visible.rows.map((work) => [work.id, work.code ?? work.title]),
  );
  const jobs = stock.jobs.flatMap((job) => {
    const label = visibleJobs.get(job.work_order_id);
    return label ? [{ ...job, label }] : [];
  });
  if (row.work_order_id) {
    const selected = jobs.findIndex(
      (job) => job.work_order_id === row.work_order_id,
    );
    const job = selected < 0 ? undefined : jobs.splice(selected, 1)[0];
    if (!job) return null;
    jobs.unshift(job);
  }
  return {
    part_id: row.part_id,
    storeroom_id: row.storeroom_id,
    part_bin_id: row.part_bin_id,
    minimum,
    maximum,
    ...stock,
    jobs,
    moreToRequest: replenishmentQuantity({
      ...stock,
      maximum: maximum ?? 0,
      unitsPerPack: 1,
    }).moreToRequest,
  };
}
