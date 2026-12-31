import { createHash, randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import {
  isLinkedPlannedPart,
  isLocked,
  type PartKitCommand,
  type PartReservationCommand,
  type PartShortageFill,
  type PartShortageSource,
  type PlannedPart,
  partKitCommandAction,
  partReservationCommandAction,
  readinessOf,
  readinessWithPartsStock,
  readPlannedParts,
  type TimeConflict,
  unplacedPmShortages,
  type WordsBy,
  type WorkOrderError,
  type WorkOrderStatus,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  mayDo,
  mayEditSite,
  rolesAt,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { type ChangedRecord, emitEvent } from "./events.ts";
import {
  type AllocatedPartReservation,
  allocatePartReservations,
  comparePartReservationOrder,
  fillShortage,
  movePartReservation,
  type PartReservationAllocation,
  pickPartReservation,
} from "./part-reservations.ts";
import { timeConflictsAt } from "./schedule.ts";
import { countsFrom } from "./stock-counts.ts";
import { quantityFromMillis, quantityMillis } from "./stock-quantity.ts";
import { partsStockReadiness } from "./work-order-readiness.ts";

type Db = Pool | PoolClient;
const TABLE = "work_order_part_reservation";
const PICK_TABLE = "work_order_part_pick";
const FILL_TABLE = "work_order_part_fill";
const LINE = `r.id, r.site_id, r.work_order_id, r.part_bin_id, r.moved_from_id,
  r.queue_position::float8, r.requested::float8,
  (r.picked + r.issued - r.issued_from_picks)::float8 AS picked,
  r.picked::float8 AS historical_picked, r.issued::float8, r.issued_from_picks::float8,
  r.reserved::float8, r.shortage::float8, r.created_by, r.deleted_at`;
const PICK = `pk.id, pk.site_id, pk.work_order_id, pk.reservation_id, pk.part_bin_id,
  pk.quantity::float8, pk.staging_spot, pk.created_by, pk.created_at, pk.deleted_at`;

interface Line extends AllocatedPartReservation {
  historical_picked: number;
  issued: number;
  issued_from_picks: number;
  site_id: string;
  part_bin_id: string;
  moved_from_id: string | null;
  created_by: string;
  deleted_at: Date | null;
}

type OrderLine = Line & { part_id: string };

interface PickRow {
  id: string;
  site_id: string;
  work_order_id: string;
  reservation_id: string;
  part_bin_id: string;
  quantity: number;
  staging_spot: string;
  created_by: string;
  created_at: Date;
  deleted_at: Date | null;
}

interface Bin {
  id: string;
  part_id: string;
  site_id: string;
  on_hand: number;
  reserved: number;
  on_order: number;
}

interface KitState {
  parts_kit_marked_ready: boolean;
  parts_non_stock_pending: boolean;
  parts_direct_purchase_required: boolean;
  pm_unplaced_parts: unknown;
}

type KitPolicy = {
  allow_reserved_as_kitted: boolean;
  has_storekeeper: boolean;
};
type CoverageLine = Pick<
  OrderLine,
  "shortage" | "reserved" | "part_id" | "requested"
>;

function partsOverride(
  stock: readonly CoverageLine[],
  job: KitState,
  policy: KitPolicy,
) {
  if (hasUnplacedNeeds(job, stock)) return false;
  if (
    !stock.length &&
    !job.parts_non_stock_pending &&
    !job.parts_direct_purchase_required
  )
    return null;
  return (
    partsStockReadiness({
      stock,
      ...policy,
      non_stock_received: !job.parts_non_stock_pending,
    }) ?? job.parts_kit_marked_ready
  );
}

function hasUnplacedNeeds(
  job: Pick<KitState, "pm_unplaced_parts">,
  stock: readonly CoverageLine[],
) {
  const planned = readPlannedParts(job.pm_unplaced_parts);
  return (
    Array.isArray(planned) && unplacedPmShortages(planned, stock).length > 0
  );
}

/** Opening balances, reservations and moves share this lock before taking row locks.
 * Site-wide order keeps multi-bin readiness and multi-job moves in one lock order.
 */
export async function lockPartReservations(tx: ActorTx, siteId: string) {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-reservations:' || $1::uuid::text, 0))",
    [siteId],
  );
}

/** Everything about one reservation's id waits here. An id is unique across sites. */
async function lockReservationId(tx: ActorTx, id: string) {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-reservation-id:' || $1::uuid::text, 0))",
    [id],
  );
}

/** The same for a fill's id. */
async function lockFillId(tx: ActorTx, id: string) {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-fill-id:' || $1::uuid::text, 0))",
    [id],
  );
}

type PartChangeTable = typeof TABLE | typeof FILL_TABLE;
/**
 * Where `sync_change` keeps that a person's own change can never be saved. Its
 * key names them, so nobody can retire a change someone else sent.
 */
const retiredKey = (table: PartChangeTable, personId: string, id: string) =>
  // i18n-ignore: a key in the database
  `part-change-retired:${table}:${personId}:${id}`;

/**
 * Asked under the id's lock, so a retired change can't slip past. Only Hum's own
 * row counts: a phone names its changes itself, but can't send this `op`.
 */
async function isRetired(
  tx: ActorTx,
  table: PartChangeTable,
  personId: string,
  id: string,
) {
  const { rowCount } = await tx.client.query(
    `SELECT 1 FROM sync_change WHERE change_id = $1 AND person_id = $2
       AND table_name = $3 AND record_id = $4 AND payload ->> 'op' = 'retire'`,
    [retiredKey(table, personId, id), personId, table, id],
  );
  return rowCount === 1;
}

async function visibleOrder(db: Db, personId: string, orderId: string) {
  const found = await db.query<{ site_id: string }>(
    `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.undone_at IS NULL AND ${siteVisibleTo("$1")}`,
    [personId, orderId],
  );
  return found.rows[0]?.site_id;
}

async function readBin(db: Db, id: string, siteId: string, lock = false) {
  // i18n-ignore: SQL lock clause.
  const lockClause = lock ? "FOR NO KEY UPDATE OF pb" : "";
  const found = await db.query<Bin>(
    `SELECT pb.id, pb.part_id, pb.site_id, pb.on_hand::float8, pb.reserved::float8, pb.on_order::float8
     FROM part_bin pb JOIN part p ON p.id = pb.part_id
       JOIN storeroom_bin b ON b.id = pb.bin_id JOIN storeroom sr ON sr.id = pb.storeroom_id
     WHERE pb.id = $1 AND pb.site_id = $2 AND pb.deleted_at IS NULL
       AND p.deleted_at IS NULL AND b.deleted_at IS NULL AND sr.deleted_at IS NULL
     ${lockClause}`,
    [id, siteId],
  );
  return found.rows[0];
}

async function binLines(db: Db, id: string) {
  return (
    await db.query<Line>(
      `SELECT ${LINE} FROM work_order_part_reservation r
     WHERE r.part_bin_id = $1 AND r.deleted_at IS NULL ORDER BY r.queue_position, r.id`,
      [id],
    )
  ).rows;
}

async function orderLines(db: Db, ids: readonly string[]) {
  return (
    await db.query<OrderLine>(
      `SELECT ${LINE}, pb.part_id FROM work_order_part_reservation r
     JOIN part_bin pb ON pb.id = r.part_bin_id AND pb.site_id = r.site_id
     WHERE r.work_order_id = ANY($1::uuid[]) AND r.deleted_at IS NULL
     ORDER BY r.queue_position, r.id`,
      [ids],
    )
  ).rows;
}

function publicLine(
  line: AllocatedPartReservation & Pick<Line, "part_bin_id" | "moved_from_id">,
) {
  const {
    id,
    work_order_id,
    part_bin_id,
    moved_from_id,
    queue_position,
    requested,
    picked,
    reserved,
    shortage,
  } = line;
  return {
    id,
    work_order_id,
    part_bin_id,
    moved_from_id,
    queue_position,
    requested,
    picked,
    reserved,
    shortage,
  };
}

async function orderPicks(db: Db, ids: readonly string[]) {
  if (!ids.length) return [];
  return (
    await db.query<PickRow>(
      `SELECT ${PICK} FROM work_order_part_pick pk
     WHERE pk.work_order_id = ANY($1::uuid[]) AND pk.deleted_at IS NULL
     ORDER BY pk.created_at, pk.id`,
      [ids],
    )
  ).rows;
}

function publicPick(row: PickRow) {
  return {
    id: row.id,
    work_order_id: row.work_order_id,
    reservation_id: row.reservation_id,
    part_bin_id: row.part_bin_id,
    quantity: row.quantity,
    staging_spot: row.staging_spot,
    picked_by: row.created_by,
    picked_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export async function readPartReservations(
  db: Db,
  personId: string,
  id: string,
): Promise<{ reservations: ReturnType<typeof publicLine>[] } | WorkOrderError> {
  const siteId = await visibleOrder(db, personId, id);
  if (!siteId || !mayDo(await rolesAt(db, personId, siteId), "readSiteRecords"))
    return { error: "not_found" } as const;
  return { reservations: (await orderLines(db, [id])).map(publicLine) };
}

/**
 * Where this job's shortages could be filled from now (#1704): other open
 * jobs' unpicked holds in the bin the need is in. A job the reader can't open
 * is left out. It offers nothing by itself: the fill checks all of it again.
 */
export async function readShortageSources(
  db: Db,
  personId: string,
  id: string,
): Promise<{ sources: PartShortageSource[] } | WorkOrderError> {
  const siteId = await visibleOrder(db, personId, id);
  if (!siteId || !mayDo(await rolesAt(db, personId, siteId), "readSiteRecords"))
    return { error: "not_found" };
  const { rows } = await db.query<
    Omit<PartShortageSource, "work_order"> & {
      id: string;
      code: string | null;
      title: string;
    }
  >(
    // One need for each hold, so no job is offered twice for the same units.
    `SELECT DISTINCT ON (r.queue_position, r.id)
            d.id AS demand_id, r.id AS source_id, r.part_bin_id,
            r.reserved::float8,
            least(r.reserved, d.shortage)::float8 AS quantity,
            w.id, w.code, w.title
     FROM work_order_part_reservation d
     JOIN work_order o ON o.id = d.work_order_id
     JOIN work_order_part_reservation r ON r.part_bin_id = d.part_bin_id
       AND r.work_order_id <> d.work_order_id AND r.site_id = d.site_id
     JOIN work_order w ON w.id = r.work_order_id
     JOIN site s ON s.id = w.site_id
     WHERE d.work_order_id = $2 AND d.site_id = $3
       AND d.deleted_at IS NULL AND d.shortage > 0
       AND r.deleted_at IS NULL AND r.reserved > 0
       AND o.deleted_at IS NULL AND o.status NOT IN ('closed', 'cancelled')
       AND w.deleted_at IS NULL AND w.undone_at IS NULL
       AND w.status NOT IN ('closed', 'cancelled')
       AND ${workOrderVisibleTo("$1")}
     ORDER BY r.queue_position, r.id, d.queue_position, d.id`,
    [personId, id, siteId],
  );
  const titled = await withTitleBy(db, rows, (row) => row.id);
  return {
    sources: titled.map(({ id, code, title, title_by, ...source }) => ({
      ...source,
      work_order: { id, code, title, ...(title_by && { title_by }) },
    })),
  };
}

async function kitPolicy(db: Db, siteId: string): Promise<KitPolicy> {
  const settings = await db.query<KitPolicy>(
    `SELECT s.allow_reserved_as_kitted,
       (EXISTS(SELECT 1 FROM site_member m JOIN person p ON p.id::text = m.person_id
               WHERE m.site_id = s.id AND 'Storekeeper' = ANY(m.roles)
                 AND m.deleted_at IS NULL AND p.deleted_at IS NULL
                 AND p.access_ended_at IS NULL)
        OR EXISTS(SELECT 1 FROM person p
                  WHERE p.organisation_id = s.organisation_id
                    AND p.company_role = 'Storekeeper'
                    AND p.deleted_at IS NULL
                    AND p.access_ended_at IS NULL)) AS has_storekeeper
     FROM site s WHERE s.id = $1`,
    [siteId],
  );
  const policy = settings.rows[0];
  if (!policy) throw new Error("reservation site missing");
  return policy;
}

export async function readSitePartKitting(
  db: Db,
  personId: string,
  siteId: string,
): Promise<KitPolicy | WorkOrderError> {
  const site = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (
    !site.rows.length ||
    !mayDo(await rolesAt(db, personId, siteId), "readSiteRecords")
  )
    return { error: "not_found" };
  return kitPolicy(db, siteId);
}

/** Recompute all managed work orders at the given sites when Storekeeper staffing changes. */
export async function refreshSitePartReadiness(
  tx: ActorTx,
  siteIds: readonly string[],
) {
  const sorted = [...new Set(siteIds)].sort();
  for (const siteId of sorted) {
    await lockPartReservations(tx, siteId);
    const jobs = await tx.client.query<{ id: string }>(
      `SELECT w.id FROM work_order w
       WHERE w.site_id = $1 AND w.deleted_at IS NULL
         AND w.status NOT IN ('closed', 'cancelled')
         AND (w.parts_non_stock_pending OR w.parts_direct_purchase_required OR w.pm_unplaced_parts <> '[]'::jsonb OR EXISTS (
           SELECT 1 FROM work_order_part_reservation r
           WHERE r.work_order_id = w.id AND r.deleted_at IS NULL
         ))
       ORDER BY w.id`,
      [siteId],
    );
    if (jobs.rows.length)
      await refreshPartReadiness(
        tx,
        siteId,
        jobs.rows.map((job) => job.id),
      );
  }
}

/** Recompute after changes to held, picked or confirmed non-stock kit facts. */
export async function refreshPartReadiness(
  tx: ActorTx,
  siteId: string,
  ids: readonly string[],
) {
  const policy = await kitPolicy(tx.client, siteId);
  const rows = await orderLines(tx.client, ids);
  const byOrder = new Map<string, OrderLine[]>();
  for (const row of rows) {
    const lines = byOrder.get(row.work_order_id);
    if (lines) lines.push(row);
    else byOrder.set(row.work_order_id, [row]);
  }
  const jobs = await tx.client.query<KitState & { id: string }>(
    `SELECT id, parts_kit_marked_ready, parts_non_stock_pending, parts_direct_purchase_required, pm_unplaced_parts FROM work_order
     WHERE site_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL
       AND status NOT IN ('closed', 'cancelled') ORDER BY id FOR NO KEY UPDATE`,
    [siteId, ids],
  );
  for (const job of jobs.rows) {
    const met = partsOverride(byOrder.get(job.id) ?? [], job, policy);
    // The existing readiness trigger still owns, and stamps, all human marks.
    await tx.client.query("SELECT hum_set_part_readiness($1, $2)", [
      job.id,
      met,
    ]);
  }
}

async function saveAllocation(
  tx: ActorTx,
  bin: Bin,
  before: readonly Line[],
  allocation: PartReservationAllocation,
  notifyShortage = true,
) {
  const prior = new Map(before.map((row) => [row.id, row]));
  const short = new Map<string, string[]>();
  for (const next of allocation.reservations) {
    const row = prior.get(next.id);
    // The command inserts the new line at its final reservation before saving
    // other adjustments. Picks update picked and reserved together atomically.
    if (row && (row.reserved !== next.reserved || row.picked !== next.picked))
      await updateRecord(tx, TABLE, row.id, {
        ...(row.picked !== next.picked
          ? {
              picked: quantityFromMillis(
                quantityMillis(row.historical_picked) +
                  quantityMillis(next.picked) -
                  quantityMillis(row.picked),
              ),
            }
          : {}),
        ...(row.reserved !== next.reserved ? { reserved: next.reserved } : {}),
      });
    if (notifyShortage && next.shortage > (row?.shortage ?? 0))
      short.set(next.work_order_id, [
        ...(short.get(next.work_order_id) ?? []),
        next.id,
      ]);
  }
  if (
    bin.on_hand !== allocation.on_hand ||
    bin.reserved !== allocation.reserved
  )
    await updateRecord(tx, "part_bin", bin.id, {
      ...(bin.on_hand !== allocation.on_hand
        ? { on_hand: allocation.on_hand }
        : {}),
      ...(bin.reserved !== allocation.reserved
        ? { reserved: allocation.reserved }
        : {}),
    });
  const orders = [
    ...new Set(allocation.reservations.map((line) => line.work_order_id)),
  ];
  if (orders.length) await refreshPartReadiness(tx, bin.site_id, orders);
  for (const [id, lines] of short)
    await emitEvent(tx, {
      kind: "work_parts_short",
      siteId: bin.site_id,
      recordId: id,
      changed: lines.map((line) => ({ table: TABLE, id: line })),
    });
}

/** The PM writer holds the site reservation lock before opening the order. */
export async function reserveNewPmParts(
  tx: ActorTx,
  siteId: string,
  orderId: string,
  parts: readonly PlannedPart[],
) {
  const requested = new Map<string, number>();
  for (const part of parts) {
    if (!isLinkedPlannedPart(part)) continue;
    requested.set(
      part.part_id,
      (requested.get(part.part_id) ?? 0) + quantityMillis(part.quantity),
    );
  }
  let short = false;
  const reserved: ChangedRecord[] = [];
  const unplaced = new Set<string>();
  for (const [partId, quantity] of requested) {
    const { rows } = await tx.client.query<Bin>(
      `SELECT pb.id, pb.part_id, pb.site_id, pb.on_hand::float8, pb.reserved::float8,
              pb.on_order::float8
       FROM part_bin pb
       JOIN part p ON p.id = pb.part_id AND p.deleted_at IS NULL
       JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
       JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
       WHERE pb.site_id = $1 AND pb.part_id = $2 AND pb.deleted_at IS NULL
       ORDER BY greatest(pb.on_hand - pb.reserved, 0) DESC,
                lower(sr.name), lower(b.name), pb.id
       FOR NO KEY UPDATE OF pb`,
      [siteId, partId],
    );
    if (rows.length === 0) {
      unplaced.add(partId);
      continue;
    }
    let remaining = quantity;
    const needs = rows.map((bin) => {
      const available = Math.max(0, quantityMillis(bin.on_hand - bin.reserved));
      const covered = Math.min(remaining, available);
      remaining -= covered;
      return { bin, units: covered };
    });
    const primary = needs[0];
    if (primary) primary.units += remaining;
    for (const { bin, units } of needs) {
      if (!units) continue;
      const reservation = await createRecord(tx, TABLE, {
        id: randomUUID(),
        site_id: siteId,
        work_order_id: orderId,
        part_bin_id: bin.id,
        requested: quantityFromMillis(units),
      });
      const lines = await binLines(tx.client, bin.id);
      await saveAllocation(
        tx,
        bin,
        lines,
        allocatePartReservations(bin.on_hand, lines),
        false,
      );
      await emitEvent(tx, {
        kind: "work_parts_reserved",
        siteId,
        recordId: orderId,
        payload: { reservation_id: reservation.id },
        changed: [
          { table: TABLE, id: reservation.id },
          { table: "part_bin", id: bin.id },
        ],
      });
      reserved.push({ table: TABLE, id: reservation.id });
    }
    if (primary && remaining > 0) short = true;
  }
  if (unplaced.size > 0) {
    await updateRecord(tx, "work_order", orderId, {
      pm_unplaced_parts: JSON.stringify(
        parts.filter(
          (part) => isLinkedPlannedPart(part) && unplaced.has(part.part_id),
        ),
      ),
    });
    await refreshPartReadiness(tx, siteId, [orderId]);
  }
  if (short || unplaced.size > 0)
    await emitEvent(tx, {
      kind: "work_parts_short",
      siteId,
      recordId: orderId,
      changed: reserved,
    });
}

export async function setReserveAsKitted(
  tx: ActorTx,
  personId: string,
  siteId: string,
  enabled: boolean,
): Promise<KitPolicy | WorkOrderError> {
  const site = await tx.client.query(
    `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (!site.rows.length) return { error: "not_found" };
  await lockPartReservations(tx, siteId);
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayEditSite(held)) return { error: "role_refused" };
  await actAs(tx, held, "editSites");
  await tx.client.query(
    "UPDATE site SET allow_reserved_as_kitted = $2 WHERE id = $1 AND allow_reserved_as_kitted <> $2",
    [siteId, enabled],
  );
  const jobs = await tx.client.query<{ id: string }>(
    `SELECT w.id FROM work_order w
     WHERE w.site_id = $1 AND w.deleted_at IS NULL
       AND w.status NOT IN ('closed', 'cancelled')
       AND (w.parts_non_stock_pending OR w.parts_direct_purchase_required OR w.pm_unplaced_parts <> '[]'::jsonb OR EXISTS (
         SELECT 1 FROM work_order_part_reservation r
         WHERE r.work_order_id = w.id AND r.deleted_at IS NULL
       ))
     ORDER BY w.id`,
    [siteId],
  );
  if (jobs.rows.length)
    await refreshPartReadiness(
      tx,
      siteId,
      jobs.rows.map((job) => job.id),
    );
  return kitPolicy(tx.client, siteId);
}

/**
 * Confirmed stock writers take lockPartReservations before changing on hand,
 * then call this in the same transaction. Order quantities alone never refill.
 */
export async function reconcilePartBinReservations(
  tx: ActorTx,
  siteId: string,
  binId: string,
  notifyShortage = true,
) {
  const bin = await readBin(tx.client, binId, siteId, true);
  if (!bin) return;
  const before = await binLines(tx.client, bin.id);
  if (!before.length) return;
  await saveAllocation(
    tx,
    bin,
    before,
    allocatePartReservations(bin.on_hand, before),
    notifyShortage,
  );
}

/** Use this job's already staged stock first, then release its shelf holds.
 * Picks stay in history and the issue records how much of each need it filled.
 */
export async function consumePartReservations(
  tx: ActorTx,
  workOrderId: string,
  binId: string,
  quantity: number,
) {
  const lines = (await binLines(tx.client, binId)).filter(
    (line) => line.work_order_id === workOrderId,
  );
  let remaining = quantity;
  let staged = 0;
  const consumption = new Map<
    string,
    { picked: number; held: number; shortage: number }
  >();
  for (const line of lines) {
    const picked = Math.min(
      remaining,
      quantityMillis(line.historical_picked) -
        quantityMillis(line.issued_from_picks),
    );
    consumption.set(line.id, { picked, held: 0, shortage: 0 });
    staged += picked;
    remaining -= picked;
  }
  for (const line of lines) {
    const used = consumption.get(line.id);
    if (!used) continue;
    used.held = Math.min(remaining, quantityMillis(line.reserved));
    remaining -= used.held;
  }
  for (const line of lines) {
    const used = consumption.get(line.id);
    if (!used) continue;
    used.shortage = Math.min(remaining, quantityMillis(line.shortage));
    remaining -= used.shortage;
    if (used.picked + used.held + used.shortage === 0) continue;
    await updateRecord(tx, TABLE, line.id, {
      issued: quantityFromMillis(
        quantityMillis(line.issued) + used.picked + used.held + used.shortage,
      ),
      issued_from_picks: quantityFromMillis(
        quantityMillis(line.issued_from_picks) + used.picked,
      ),
      reserved: quantityFromMillis(quantityMillis(line.reserved) - used.held),
    });
  }
  return staged;
}

async function reservationResult(
  db: Db,
  bin: Bin,
  source: string,
  destination: string,
  preview?: { allocation: PartReservationAllocation; movedFrom: string | null },
) {
  const ids = [...new Set([source, destination])];
  const { rows } = await db.query<
    KitState & {
      id: string;
      readiness: unknown;
      pm_id: string | null;
      parts_kitted_stock_met: boolean | null;
    }
  >(
    `SELECT id, pm_id, readiness, parts_kitted_stock_met, parts_kit_marked_ready, parts_non_stock_pending, parts_direct_purchase_required, pm_unplaced_parts
     FROM work_order WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  );
  const stored = await orderLines(db, ids);
  const policy = preview ? await kitPolicy(db, bin.site_id) : null;
  const orders = preview
    ? [
        ...stored.filter((line) => line.part_bin_id !== bin.id),
        ...preview.allocation.reservations
          .filter((line) => ids.includes(line.work_order_id))
          .map((line) => {
            const prior = stored.find((row) => row.id === line.id);
            return {
              ...line,
              part_bin_id: bin.id,
              part_id: bin.part_id,
              moved_from_id: prior ? prior.moved_from_id : preview.movedFrom,
            };
          }),
      ].sort(comparePartReservationOrder)
    : stored;
  const current = await readBin(db, bin.id, bin.site_id);
  if (!current) throw new Error("reservation bin missing");
  return {
    bin: {
      id: bin.id,
      ...countsFrom(
        current.on_hand,
        preview?.allocation.reserved ?? current.reserved,
        current.on_order,
      ),
    },
    work_orders: rows.map((row) => {
      const stock = orders.filter((line) => line.work_order_id === row.id);
      return {
        id: row.id,
        readiness: readinessWithPartsStock(
          readinessOf(row.readiness),
          policy
            ? partsOverride(stock, row, policy)
            : row.parts_kitted_stock_met,
          row.pm_id !== null,
        ),
        reservations: stock.map(publicLine),
      };
    }),
  };
}

type ReservationResult = Awaited<ReturnType<typeof reservationResult>>;

export async function applyPartReservationCommand(
  tx: ActorTx,
  personId: string,
  orderId: string,
  command: PartReservationCommand,
  options: {
    expectedSite?: string | undefined;
    madeAt?: Date | null;
    preview?: boolean;
  } = {},
): Promise<
  | (ReservationResult & { before?: ReservationResult; review_token?: string })
  | WorkOrderError
  | { error: "wrong_site" }
> {
  const { expectedSite, madeAt = null, preview } = options;
  if (preview && command.kind !== "move_part_reservation")
    return { error: "bad_request" };
  const siteId = await visibleOrder(tx.client, personId, orderId);
  if (!siteId) return { error: "not_found" };
  if (expectedSite !== undefined && expectedSite !== siteId)
    return { error: "wrong_site" };
  await lockPartReservations(tx, siteId);
  const action = partReservationCommandAction[command.kind];
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, action)) return { error: "role_refused" };

  const moving = command.kind === "move_part_reservation";
  const destination = moving ? command.destination_work_order_id : orderId;
  if (moving && destination === orderId) return { error: "bad_request" };
  const ids = [...new Set([orderId, destination])];
  const orders = await tx.client.query<{ id: string; status: WorkOrderStatus }>(
    `SELECT id, status FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[])
       AND deleted_at IS NULL ORDER BY id FOR NO KEY UPDATE`,
    [siteId, ids],
  );
  if (orders.rows.length !== ids.length) return { error: "not_found" };

  const source = moving
    ? (
        await tx.client.query<Line>(
          `SELECT ${LINE} FROM work_order_part_reservation r
         WHERE r.id = $1 AND r.work_order_id = $2 AND r.site_id = $3 AND r.deleted_at IS NULL`,
          [command.source_id, orderId, siteId],
        )
      ).rows[0]
    : undefined;
  const binId = moving ? source?.part_bin_id : command.part_bin_id;
  if (!binId) return { error: "not_found" };
  const bin = await readBin(tx.client, binId, siteId, true);
  if (!bin) return { error: "not_found" };

  // A client-generated id binds a retry to the original actor and intent.
  // The id also has to be unique across sites.
  await lockReservationId(tx, command.reservation_id);
  const kept = (
    await tx.client.query<Line>(
      `SELECT ${LINE} FROM work_order_part_reservation r WHERE r.id = $1`,
      [command.reservation_id],
    )
  ).rows[0];
  if (kept) {
    if (
      kept.deleted_at ||
      kept.site_id !== siteId ||
      kept.created_by !== personId ||
      kept.work_order_id !== destination ||
      kept.part_bin_id !== bin.id ||
      kept.requested !== command.quantity ||
      kept.moved_from_id !== (source?.id ?? null)
    )
      return { error: "id_taken" };
    const current = await reservationResult(
      tx.client,
      bin,
      orderId,
      destination,
    );
    return preview ? { ...current, before: current } : current;
  }
  // Someone was told this one wasn't saved, so it needs a new review and id.
  if (await isRetired(tx, TABLE, personId, command.reservation_id))
    return { error: "part_reservation_review_required" };
  if (orders.rows.some((row) => isLocked(row.status)))
    return { error: "work_order_locked" };
  if (source && command.quantity > source.reserved)
    return { error: "part_reservation_unpicked_quantity" };
  const before = await binLines(tx.client, bin.id);
  const allocation = source
    ? // A move transfers the current hold. It must not use surplus to refill
      // the new source shortage as a side effect of that same move.
      movePartReservation(
        {
          reservations: before,
          on_hand: bin.on_hand,
          reserved: bin.reserved,
          available: countsFrom(bin.on_hand, bin.reserved, bin.on_order)
            .available,
        },
        {
          source_id: source.id,
          destination_id: command.reservation_id,
          destination_work_order_id: destination,
          quantity: command.quantity,
        },
      )
    : allocatePartReservations(bin.on_hand, [
        ...before,
        {
          id: command.reservation_id,
          work_order_id: orderId,
          requested: command.quantity,
          picked: 0,
          reserved: 0,
          queue_position: Number(
            (
              await tx.client.query<{ position: string }>(
                "SELECT nextval('part_reservation_queue_position') AS position",
              )
            ).rows[0]?.position,
          ),
        },
      ]);
  const added = allocation.reservations.find(
    (row) => row.id === command.reservation_id,
  );
  if (!added) throw new Error("new reservation missing");
  if (moving && source) {
    const current = await reservationResult(
      tx.client,
      bin,
      orderId,
      destination,
    );
    const projected = await reservationResult(
      tx.client,
      bin,
      orderId,
      destination,
      {
        allocation,
        movedFrom: source.id,
      },
    );
    // Compare the same service figures under the site, job and bin locks.
    // Already-applied retries returned above, even if stock has since changed.
    const review_token = createHash("sha256")
      .update(
        JSON.stringify([
          personId,
          orderId,
          destination,
          source.id,
          command.reservation_id,
          command.quantity,
          current,
          projected,
        ]),
      )
      .digest("hex");
    if (preview) return { ...projected, before: current, review_token };
    if (command.review_token !== review_token)
      return { error: "part_reservation_review_required" };
  }
  await actAs(tx, held, action, { siteId, madeAt });
  await createRecord(tx, TABLE, {
    id: added.id,
    site_id: siteId,
    work_order_id: added.work_order_id,
    part_bin_id: bin.id,
    moved_from_id: source?.id ?? null,
    queue_position: added.queue_position,
    requested: added.requested,
    picked: added.picked,
    reserved: added.reserved,
  });
  await tx.client.query("SELECT hum_clear_part_kit_ready($1)", [destination]);
  await saveAllocation(tx, bin, before, allocation);
  for (const id of ids)
    await emitEvent(tx, {
      kind: moving ? "work_parts_moved" : "work_parts_reserved",
      siteId,
      recordId: id,
      payload: { reservation_id: added.id },
      changed: [
        { table: TABLE, id: added.id },
        ...(source ? [{ table: TABLE, id: source.id }] : []),
        { table: "part_bin", id: bin.id },
      ],
    });
  return reservationResult(tx.client, bin, orderId, destination);
}

/** What else the two jobs' plans say now, so a review stops counting when it changes. */
async function planFacts(db: Db, siteId: string, ids: readonly string[]) {
  const { rows } = await db.query<{ scheduled_day: string | null }>(
    `SELECT id, status, lead_id, assignee_ids, crew_id, scheduled_day::text AS scheduled_day,
            scheduled_shift_id, scheduled_start_time, estimated_hours
     FROM work_order WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  );
  const days = rows.flatMap((row) => row.scheduled_day ?? []).sort();
  const first = days[0];
  const last = days.at(-1);
  const time =
    first && last
      ? (await timeConflictsAt(db, siteId, first, last)).filter((conflict) =>
          conflict.work_order_ids.some((id) => ids.includes(id)),
        )
      : [];
  return { plans: rows, time };
}

/**
 * Give another job's unpicked hold to the need `orderId` already has (#1704).
 * It adds no demand and writes no new line, so the receipt in `FILL_TABLE` is
 * what makes a retry the same fill. A preview returns the token a
 * confirmation needs, which stands only while every figure it showed does.
 */
export async function applyPartShortageFill(
  tx: ActorTx,
  personId: string,
  orderId: string,
  fill: PartShortageFill,
  preview = false,
): Promise<
  | (ReservationResult & {
      before?: ReservationResult;
      time?: TimeConflict[];
      review_token?: string;
    })
  | WorkOrderError
> {
  const siteId = await visibleOrder(tx.client, personId, orderId);
  if (!siteId) return { error: "not_found" };
  await lockPartReservations(tx, siteId);
  const action = partReservationCommandAction.move_part_reservation;
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, action)) return { error: "role_refused" };

  // The id has to be unique across sites, which the site's lock doesn't cover.
  await lockFillId(tx, fill.fill_id);
  const lines = await tx.client.query<Line>(
    `SELECT ${LINE} FROM work_order_part_reservation r
     WHERE r.id = ANY($1::uuid[]) AND r.site_id = $2 AND r.deleted_at IS NULL`,
    [[fill.demand_id, fill.source_id], siteId],
  );
  const demand = lines.rows.find((row) => row.id === fill.demand_id);
  const source = lines.rows.find((row) => row.id === fill.source_id);
  if (!demand || !source || demand.work_order_id !== orderId)
    return { error: "not_found" };
  if (
    source.work_order_id === orderId ||
    source.part_bin_id !== demand.part_bin_id
  )
    return { error: "bad_request" };
  const ids = [source.work_order_id, orderId].sort();
  const orders = await tx.client.query<{ status: WorkOrderStatus }>(
    `SELECT status FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[])
       AND deleted_at IS NULL AND undone_at IS NULL ORDER BY id FOR NO KEY UPDATE`,
    [siteId, ids],
  );
  if (orders.rows.length !== ids.length) return { error: "not_found" };
  const bin = await readBin(tx.client, demand.part_bin_id, siteId, true);
  if (!bin) return { error: "not_found" };
  const now = () =>
    reservationResult(tx.client, bin, source.work_order_id, orderId);

  const kept = (
    await tx.client.query<{
      created_by: string;
      demand_id: string;
      source_id: string;
      quantity: number;
    }>(
      `SELECT created_by, demand_id, source_id, quantity::float8 AS quantity
       FROM ${FILL_TABLE} WHERE id = $1`,
      [fill.fill_id],
    )
  ).rows[0];
  if (kept) {
    if (
      kept.created_by !== personId ||
      kept.demand_id !== demand.id ||
      kept.source_id !== source.id ||
      kept.quantity !== fill.quantity
    )
      return { error: "id_taken" };
    const current = await now();
    return preview ? { ...current, before: current } : current;
  }
  // Someone was told this one wasn't saved, so it needs a new review and id.
  if (await isRetired(tx, FILL_TABLE, personId, fill.fill_id))
    return { error: "part_reservation_review_required" };
  if (orders.rows.some((row) => isLocked(row.status)))
    return { error: "work_order_locked" };
  if (fill.quantity > Math.min(source.reserved, demand.shortage))
    return {
      error: preview
        ? "part_reservation_unpicked_quantity"
        : "part_reservation_review_required",
    };

  const before = await binLines(tx.client, bin.id);
  const allocation = fillShortage(
    {
      reservations: before,
      on_hand: bin.on_hand,
      reserved: bin.reserved,
      available: countsFrom(bin.on_hand, bin.reserved, bin.on_order).available,
    },
    fill,
  );
  const current = await now();
  const projected = await reservationResult(
    tx.client,
    bin,
    source.work_order_id,
    orderId,
    { allocation, movedFrom: null },
  );
  // Readiness is in both results, so a permit, lockout or kit check that
  // changed since the review asks for another one, as a changed plan does.
  const facts = await planFacts(tx.client, siteId, ids);
  const review_token = createHash("sha256")
    .update(
      JSON.stringify([
        personId,
        orderId,
        fill.fill_id,
        demand.id,
        source.id,
        fill.quantity,
        current,
        projected,
        facts,
      ]),
    )
    .digest("hex");
  if (preview)
    return { ...projected, before: current, time: facts.time, review_token };
  if (fill.review_token !== review_token)
    return { error: "part_reservation_review_required" };

  await actAs(tx, held, action, { siteId, madeAt: null });
  await createRecord(tx, FILL_TABLE, {
    id: fill.fill_id,
    site_id: siteId,
    work_order_id: orderId,
    demand_id: demand.id,
    source_id: source.id,
    quantity: fill.quantity,
  });
  await tx.client.query("SELECT hum_clear_part_kit_ready($1)", [orderId]);
  await saveAllocation(tx, bin, before, allocation);
  for (const id of ids)
    await emitEvent(tx, {
      kind: "work_parts_moved",
      siteId,
      recordId: id,
      payload: { reservation_id: demand.id },
      changed: [
        { table: TABLE, id: demand.id },
        { table: TABLE, id: source.id },
        { table: "part_bin", id: bin.id },
      ],
    });
  return now();
}

/**
 * Settles a fill or move whose answer never came (#1766). It was saved, or from
 * now on it can't be: under the locks a save takes, its id is retired, so a
 * copy still on its way is refused. Asking again gives the same answer.
 *
 * It doesn't look at stock, status or whether the lines still stand, so every
 * change this person could have sent from this job gets an answer. Nor does it
 * ask whether they may still send one: it moves nothing, only their own change
 * is settled, and they may read what it was about.
 */
export async function resolvePartChange(
  tx: ActorTx,
  personId: string,
  orderId: string,
  change: PartShortageFill | PartReservationCommand,
): Promise<{ outcome: "saved" | "not_saved" } | WorkOrderError> {
  const fill = "fill_id" in change;
  if (!fill && change.kind !== "move_part_reservation")
    return { error: "bad_request" };
  const siteId = await visibleOrder(tx.client, personId, orderId);
  if (!siteId) return { error: "not_found" };
  await lockPartReservations(tx, siteId);
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

  // Only for lines and jobs that are, or were, here: it can't fill up with
  // ids that no save could have used.
  const { rowCount: real } = fill
    ? await tx.client.query(
        `SELECT 1 FROM ${TABLE} demand JOIN ${TABLE} source ON source.id = $2
         WHERE demand.id = $1 AND demand.work_order_id = $3
           AND demand.site_id = $4 AND source.site_id = $4`,
        [change.demand_id, change.source_id, orderId, siteId],
      )
    : await tx.client.query(
        `SELECT 1 FROM ${TABLE} source JOIN work_order w ON w.id = $2
         WHERE source.id = $1 AND source.work_order_id = $3
           AND source.site_id = $4 AND w.site_id = $4`,
        [change.source_id, change.destination_work_order_id, orderId, siteId],
      );
  if (!real) return { error: "not_found" };

  const table = fill ? FILL_TABLE : TABLE;
  const id = fill ? change.fill_id : change.reservation_id;
  await (fill ? lockFillId(tx, id) : lockReservationId(tx, id));
  const kept = (
    await tx.client.query<{ mine: boolean }>(
      fill
        ? `SELECT created_by = $2 AND demand_id = $3 AND source_id = $4 AS mine
           FROM ${FILL_TABLE} WHERE id = $1`
        : `SELECT created_by = $2 AND work_order_id = $3 AND moved_from_id = $4 AS mine
           FROM ${TABLE} WHERE id = $1`,
      [
        id,
        personId,
        fill ? change.demand_id : change.destination_work_order_id,
        change.source_id,
      ],
    )
  ).rows[0];
  // An id another change has can never be this one's, which is all it says.
  if (kept) return { outcome: kept.mine ? "saved" : "not_saved" };
  await tx.client.query(
    `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                              table_name, record_id, outcome, response, payload)
     VALUES ($1, $2, 'server', $3, $4, $5, 'applied', $6, $7)
     ON CONFLICT (change_id) DO NOTHING`,
    [
      retiredKey(table, personId, id),
      siteId,
      personId,
      table,
      id,
      JSON.stringify({ outcome: "not_saved" }),
      JSON.stringify({ op: "retire", table, record_id: id, site_id: siteId }),
    ],
  );
  // Something else has that key, so nothing was retired and Hum can't say.
  if (!(await isRetired(tx, table, personId, id)))
    return { error: "not_found" };
  return { outcome: "not_saved" };
}

interface KitJobRow extends KitState {
  id: string;
  site_id: string;
  code: string | null;
  title: string;
  status: WorkOrderStatus;
  readiness: unknown;
  pm_id: string | null;
  parts_kitted_stock_met: boolean | null;
  parts_kit_staging_spot: string | null;
  parts_kit_ready_at: Date | null;
  parts_kit_ready_by: string | null;
}

async function kitResult(db: Db, orderId: string, binId?: string) {
  const found = await db.query<KitJobRow>(
    `SELECT id, site_id, code, title, status, pm_id, readiness, parts_kitted_stock_met,
            parts_kit_marked_ready, parts_kit_staging_spot, parts_kit_ready_at,
            parts_kit_ready_by, parts_non_stock_pending, parts_direct_purchase_required, pm_unplaced_parts
     FROM work_order WHERE id = $1 AND deleted_at IS NULL`,
    [orderId],
  );
  const job = found.rows[0];
  if (!job) throw new Error("kit work order missing");
  const policy = await kitPolicy(db, job.site_id);
  const lines = await orderLines(db, [orderId]);
  const picks = await orderPicks(db, [orderId]);
  const bin = binId ? await readBin(db, binId, job.site_id) : undefined;
  return {
    work_order_id: job.id,
    staging_spot: job.parts_kit_staging_spot,
    kit_marked_ready: job.parts_kit_marked_ready,
    kit_ready_at: job.parts_kit_ready_at
      ? job.parts_kit_ready_at.toISOString()
      : null,
    kit_ready_by: job.parts_kit_ready_by,
    non_stock_pending: job.parts_non_stock_pending,
    policy,
    readiness: readinessWithPartsStock(
      readinessOf(job.readiness),
      job.parts_kitted_stock_met,
      job.pm_id !== null,
    ),
    reservations: lines.map(publicLine),
    picks: picks.map(publicPick),
    ...(bin
      ? {
          bin: {
            id: bin.id,
            ...countsFrom(bin.on_hand, bin.reserved, bin.on_order),
          },
        }
      : {}),
  };
}

export type PartKitResult = Awaited<ReturnType<typeof kitResult>>;

export async function readPartKit(
  db: Db,
  personId: string,
  orderId: string,
): Promise<PartKitResult | WorkOrderError> {
  const siteId = await visibleOrder(db, personId, orderId);
  if (!siteId || !mayDo(await rolesAt(db, personId, siteId), "readSiteRecords"))
    return { error: "not_found" };
  return kitResult(db, orderId);
}

export async function readSitePickList(
  db: Db,
  personId: string,
  siteId: string,
): Promise<
  | {
      policy: KitPolicy;
      items: Array<{
        work_order_id: string;
        code: string | null;
        title: string;
        title_by?: WordsBy;
        status: WorkOrderStatus;
        scheduled_day: string | null;
        staging_spot: string | null;
        kit_marked_ready: boolean;
        kit_ready_at: string | null;
        kit_ready_by: string | null;
        non_stock_pending: boolean;
        readiness: ReturnType<typeof readinessWithPartsStock>;
        reservations: ReturnType<typeof publicLine>[];
        picks: ReturnType<typeof publicPick>[];
      }>;
    }
  | WorkOrderError
> {
  const site = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (
    !site.rows.length ||
    !mayDo(await rolesAt(db, personId, siteId), "readSiteRecords")
  )
    return { error: "not_found" };
  const policy = await kitPolicy(db, siteId);
  const { rows: jobs } = await db.query<
    KitJobRow & { scheduled_day: string | null }
  >(
    `SELECT w.id, w.site_id, w.code, w.title, w.status, w.pm_id, w.readiness,
            w.scheduled_day::text AS scheduled_day,
            w.parts_kitted_stock_met, w.parts_kit_marked_ready,
            w.parts_kit_staging_spot, w.parts_kit_ready_at,
            w.parts_kit_ready_by, w.parts_non_stock_pending, w.parts_direct_purchase_required, w.pm_unplaced_parts
     FROM work_order w
     JOIN (
       SELECT work_order_id, min(queue_position) AS first_pos
       FROM work_order_part_reservation
       WHERE site_id = $1 AND deleted_at IS NULL
       GROUP BY work_order_id
     ) q ON q.work_order_id = w.id
     WHERE w.site_id = $1 AND w.deleted_at IS NULL
       AND w.status NOT IN ('closed', 'cancelled')
     ORDER BY q.first_pos, w.id`,
    [siteId],
  );
  const ids = jobs.map((job) => job.id);
  const titled = await withTitleBy(db, jobs, (job) => job.id);
  const lines = ids.length ? await orderLines(db, ids) : [];
  const picks = ids.length ? await orderPicks(db, ids) : [];
  return {
    policy,
    items: titled.map((job) => ({
      work_order_id: job.id,
      code: job.code,
      title: job.title,
      ...(job.title_by ? { title_by: job.title_by } : {}),
      status: job.status,
      scheduled_day: job.scheduled_day,
      staging_spot: job.parts_kit_staging_spot,
      kit_marked_ready: job.parts_kit_marked_ready,
      kit_ready_at: job.parts_kit_ready_at
        ? job.parts_kit_ready_at.toISOString()
        : null,
      kit_ready_by: job.parts_kit_ready_by,
      non_stock_pending: job.parts_non_stock_pending,
      readiness: readinessWithPartsStock(
        readinessOf(job.readiness),
        job.parts_kitted_stock_met,
        job.pm_id !== null,
      ),
      reservations: lines
        .filter((line) => line.work_order_id === job.id)
        .map(publicLine),
      picks: picks
        .filter((pick) => pick.work_order_id === job.id)
        .map(publicPick),
    })),
  };
}

export async function applyPartKitCommand(
  tx: ActorTx,
  personId: string,
  orderId: string,
  command: PartKitCommand,
  options: {
    expectedSite?: string | undefined;
    madeAt?: Date | null;
  } = {},
): Promise<PartKitResult | WorkOrderError | { error: "wrong_site" }> {
  const { expectedSite, madeAt = null } = options;
  const siteId = await visibleOrder(tx.client, personId, orderId);
  if (!siteId) return { error: "not_found" };
  if (expectedSite !== undefined && expectedSite !== siteId)
    return { error: "wrong_site" };
  await lockPartReservations(tx, siteId);
  const action = partKitCommandAction[command.kind];
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, action)) return { error: "role_refused" };

  const found = await tx.client.query<{
    id: string;
    status: WorkOrderStatus;
    parts_kit_marked_ready: boolean;
    parts_kit_staging_spot: string | null;
    parts_non_stock_pending: boolean;
    pm_unplaced_parts: unknown;
  }>(
    `SELECT id, status, parts_kit_marked_ready, parts_kit_staging_spot, parts_non_stock_pending, parts_direct_purchase_required, pm_unplaced_parts
     FROM work_order
     WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL
     FOR NO KEY UPDATE`,
    [siteId, orderId],
  );
  const job = found.rows[0];
  if (!job) return { error: "not_found" };

  if (command.kind === "pick_part_reservation") {
    // Bind retries to the original pick_id, actor and intent so a replay never double-picks.
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('part-pick-id:' || $1::uuid::text, 0))",
      [command.pick_id],
    );
    const kept = (
      await tx.client.query<PickRow>(
        `SELECT ${PICK} FROM work_order_part_pick pk WHERE pk.id = $1`,
        [command.pick_id],
      )
    ).rows[0];
    if (kept) {
      if (
        kept.deleted_at ||
        kept.site_id !== siteId ||
        kept.created_by !== personId ||
        kept.work_order_id !== orderId ||
        kept.reservation_id !== command.reservation_id ||
        kept.quantity !== command.quantity ||
        kept.staging_spot !== command.staging_spot
      )
        return { error: "id_taken" };
      return kitResult(tx.client, orderId, kept.part_bin_id);
    }
    if (isLocked(job.status)) return { error: "work_order_locked" };

    const reservation = (
      await tx.client.query<Line>(
        `SELECT ${LINE} FROM work_order_part_reservation r
         WHERE r.id = $1 AND r.work_order_id = $2 AND r.site_id = $3 AND r.deleted_at IS NULL`,
        [command.reservation_id, orderId, siteId],
      )
    ).rows[0];
    if (!reservation) return { error: "not_found" };
    const bin = await readBin(tx.client, reservation.part_bin_id, siteId, true);
    if (!bin) return { error: "not_found" };
    const before = await binLines(tx.client, bin.id);
    const currentLine = before.find(
      (row) => row.id === reservation.id && row.work_order_id === orderId,
    );
    if (!currentLine || command.quantity > currentLine.reserved)
      return { error: "part_reservation_unpicked_quantity" };

    const allocation = pickPartReservation(
      {
        reservations: before,
        on_hand: bin.on_hand,
        reserved: bin.reserved,
        available: countsFrom(bin.on_hand, bin.reserved, bin.on_order)
          .available,
      },
      {
        work_order_id: orderId,
        reservation_id: command.reservation_id,
        quantity: command.quantity,
      },
    );

    // Only the first pick sets the default. Split kits need an explicit spot at sign-off.
    const previousSpot = job.parts_kit_staging_spot;
    let nextSpot = previousSpot;
    if (previousSpot === null) {
      const earlier = await tx.client.query(
        "SELECT 1 FROM work_order_part_pick WHERE work_order_id = $1 LIMIT 1",
        [orderId],
      );
      if (!earlier.rowCount) nextSpot = command.staging_spot;
    } else if (previousSpot !== command.staging_spot) {
      nextSpot = null;
    }

    await actAs(tx, held, action, { siteId, madeAt });
    await createRecord(tx, PICK_TABLE, {
      id: command.pick_id,
      site_id: siteId,
      work_order_id: orderId,
      reservation_id: command.reservation_id,
      part_bin_id: bin.id,
      quantity: command.quantity,
      staging_spot: command.staging_spot,
    });
    if (previousSpot !== nextSpot)
      await updateRecord(tx, "work_order", orderId, {
        parts_kit_staging_spot: nextSpot,
      });
    await saveAllocation(tx, bin, before, allocation);
    await emitEvent(tx, {
      kind: "work_parts_picked",
      siteId,
      recordId: orderId,
      payload: {
        pick_id: command.pick_id,
        reservation_id: command.reservation_id,
      },
      changed: [
        { table: PICK_TABLE, id: command.pick_id },
        { table: TABLE, id: command.reservation_id },
        { table: "part_bin", id: bin.id },
      ],
    });
    return kitResult(tx.client, orderId, bin.id);
  }

  // mark_part_kit_ready
  if (isLocked(job.status)) return { error: "work_order_locked" };
  const lines = await orderLines(tx.client, [orderId]);
  if (
    lines.length === 0 ||
    job.parts_non_stock_pending ||
    hasUnplacedNeeds(job, lines) ||
    lines.some((line) => line.shortage > 0 || line.reserved > 0)
  )
    return { error: "part_kit_incomplete" };
  const spot = command.staging_spot ?? job.parts_kit_staging_spot;
  if (!spot) return { error: "part_kit_staging_spot_required" };

  if (job.parts_kit_marked_ready && job.parts_kit_staging_spot === spot) {
    await refreshPartReadiness(tx, siteId, [orderId]);
    return kitResult(tx.client, orderId);
  }

  await actAs(tx, held, action, { siteId, madeAt });
  await updateRecord(tx, "work_order", orderId, {
    ...(job.parts_kit_staging_spot !== spot
      ? { parts_kit_staging_spot: spot }
      : {}),
    ...(!job.parts_kit_marked_ready
      ? {
          parts_kit_marked_ready: true,
          parts_kit_ready_at: new Date(),
          parts_kit_ready_by: personId,
        }
      : {}),
  });
  await refreshPartReadiness(tx, siteId, [orderId]);
  if (!job.parts_kit_marked_ready)
    await emitEvent(tx, {
      kind: "work_parts_kit_ready",
      siteId,
      recordId: orderId,
    });
  return kitResult(tx.client, orderId);
}
