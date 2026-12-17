import { createHash } from "node:crypto";
import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import {
  isLocked,
  type PartReservationCommand,
  partReservationCommandAction,
  readinessOf,
  readinessWithPartsStock,
  type WorkOrderError,
  type WorkOrderStatus,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, mayEditSite, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";
import {
  type AllocatedPartReservation,
  allocatePartReservations,
  comparePartReservationOrder,
  movePartReservation,
  type PartReservationAllocation,
} from "./part-reservations.ts";
import { countsFrom } from "./stock-counts.ts";
import { partsStockReadiness } from "./work-order-readiness.ts";

type Db = Pool | PoolClient;
const TABLE = "work_order_part_reservation";
const LINE = `r.id, r.site_id, r.work_order_id, r.part_bin_id, r.moved_from_id,
  r.queue_position::float8, r.requested::float8, r.picked::float8,
  r.reserved::float8, r.shortage::float8, r.created_by, r.deleted_at`;

interface Line extends AllocatedPartReservation {
  site_id: string;
  part_bin_id: string;
  moved_from_id: string | null;
  created_by: string;
  deleted_at: Date | null;
}

interface Bin {
  id: string;
  site_id: string;
  on_hand: number;
  reserved: number;
  on_order: number;
}

interface KitState {
  parts_kit_marked_ready: boolean;
  parts_non_stock_pending: boolean;
}

type KitPolicy = {
  allow_reserved_as_kitted: boolean;
  has_storekeeper: boolean;
};
type CoverageLine = Pick<Line, "shortage" | "reserved">;

function partsOverride(
  stock: readonly CoverageLine[],
  job: KitState,
  policy: KitPolicy,
) {
  if (!stock.length && !job.parts_non_stock_pending) return null;
  return (
    partsStockReadiness({
      stock,
      ...policy,
      non_stock_received: !job.parts_non_stock_pending,
    }) ?? job.parts_kit_marked_ready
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

async function visibleOrder(db: Db, personId: string, orderId: string) {
  const found = await db.query<{ site_id: string }>(
    `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
    [personId, orderId],
  );
  return found.rows[0]?.site_id;
}

async function readBin(db: Db, id: string, siteId: string, lock = false) {
  // i18n-ignore: SQL lock clause.
  const lockClause = lock ? "FOR NO KEY UPDATE OF pb" : "";
  const found = await db.query<Bin>(
    `SELECT pb.id, pb.site_id, pb.on_hand::float8, pb.reserved::float8, pb.on_order::float8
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
    await db.query<Line>(
      `SELECT ${LINE} FROM work_order_part_reservation r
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

async function kitPolicy(db: Db, siteId: string): Promise<KitPolicy> {
  const settings = await db.query<KitPolicy>(
    `SELECT s.allow_reserved_as_kitted,
       EXISTS(SELECT 1 FROM site_member m JOIN person p ON p.id::text = m.person_id
              WHERE m.site_id = s.id AND 'Storekeeper' = ANY(m.roles)
                AND m.deleted_at IS NULL AND p.deleted_at IS NULL
                AND p.access_ended_at IS NULL) AS has_storekeeper
     FROM site s WHERE s.id = $1`,
    [siteId],
  );
  const policy = settings.rows[0];
  if (!policy) throw new Error("reservation site missing");
  return policy;
}

/** Recompute after changes to held, picked or confirmed non-stock kit facts. */
export async function refreshPartReadiness(
  tx: ActorTx,
  siteId: string,
  ids: readonly string[],
) {
  const policy = await kitPolicy(tx.client, siteId);
  const rows = await orderLines(tx.client, ids);
  const byOrder = new Map<string, Line[]>();
  for (const row of rows) {
    const lines = byOrder.get(row.work_order_id);
    if (lines) lines.push(row);
    else byOrder.set(row.work_order_id, [row]);
  }
  const jobs = await tx.client.query<KitState & { id: string }>(
    `SELECT id, parts_kit_marked_ready, parts_non_stock_pending FROM work_order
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
) {
  const prior = new Map(before.map((row) => [row.id, row]));
  const short = new Set<string>();
  for (const next of allocation.reservations) {
    const row = prior.get(next.id);
    // The command inserts the new line at its final reservation before saving
    // other adjustments. The receipt path only reallocates existing lines.
    if (row && row.reserved !== next.reserved)
      await updateRecord(tx, TABLE, row.id, { reserved: next.reserved });
    if (next.shortage > (row?.shortage ?? 0)) short.add(next.work_order_id);
  }
  if (bin.reserved !== allocation.reserved)
    await updateRecord(tx, "part_bin", bin.id, {
      reserved: allocation.reserved,
    });
  const orders = [
    ...new Set(allocation.reservations.map((line) => line.work_order_id)),
  ];
  if (orders.length) await refreshPartReadiness(tx, bin.site_id, orders);
  for (const id of short)
    await emitEvent(tx, {
      kind: "work_parts_short",
      siteId: bin.site_id,
      recordId: id,
    });
}

export async function setReserveAsKitted(
  tx: ActorTx,
  personId: string,
  siteId: string,
  enabled: boolean,
): Promise<{ allow_reserved_as_kitted: boolean } | WorkOrderError> {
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
    `SELECT DISTINCT work_order_id AS id FROM work_order_part_reservation
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (jobs.rows.length)
    await refreshPartReadiness(
      tx,
      siteId,
      jobs.rows.map((job) => job.id),
    );
  return { allow_reserved_as_kitted: enabled };
}

/**
 * Confirmed stock writers take lockPartReservations before changing on hand,
 * then call this in the same transaction. Order quantities alone never refill.
 */
export async function reconcilePartBinReservations(
  tx: ActorTx,
  siteId: string,
  binId: string,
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
  );
}

async function reservationResult(
  db: Db,
  bin: Bin,
  source: string,
  destination: string,
  preview?: { allocation: PartReservationAllocation; movedFrom: string },
) {
  const ids = [...new Set([source, destination])];
  const { rows } = await db.query<
    KitState & {
      id: string;
      readiness: unknown;
      parts_kitted_stock_met: boolean | null;
    }
  >(
    `SELECT id, readiness, parts_kitted_stock_met, parts_kit_marked_ready, parts_non_stock_pending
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
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-reservation-id:' || $1::uuid::text, 0))",
    [command.reservation_id],
  );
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
  await saveAllocation(tx, bin, before, allocation);
  for (const id of ids)
    await emitEvent(tx, {
      kind: moving ? "work_parts_moved" : "work_parts_reserved",
      siteId,
      recordId: id,
      payload: { reservation_id: added.id },
    });
  return reservationResult(tx.client, bin, orderId, destination);
}
