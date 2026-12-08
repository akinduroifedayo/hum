import type { ActorTx } from "@hum/db";
import {
  defaultOtherCostCategories,
  isLocked,
  mayAddOtherCostOn,
  type OtherCostCategories,
  type OtherCostInput,
  type OtherCostRow,
  parseOtherCostCategories,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, heldList, mayDo } from "./access.ts";
import { lockOrder, type RecordOptions } from "./checklists.ts";
import { crewsOf } from "./schedule.ts";

// Other cost (#416; Labour and other cost rule 5): one-off lines on a work
// order, added from the API and from phones through sync alike, through one
// authority under the work order's row lock (`applyOtherCost`). The
// database keeps every rule too (`0057_other_cost.sql`).

type Db = Pool | PoolClient;

/** A site's other-cost categories now: its row, or the starters. */
export async function readOtherCostCategories(
  db: Db,
  siteId: string,
): Promise<OtherCostCategories> {
  const res = await db.query(
    `SELECT categories, name_keys, version FROM site_other_cost_setting
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return { ...defaultOtherCostCategories };
  const read = parseOtherCostCategories(res.rows[0]);
  if (!read) throw new Error("site_other_cost_setting row does not read");
  return read;
}

const ROW_SQL = `SELECT id, work_order_id, kind, description, amount::text AS amount,
  category_key, category_name, category_message_key, receipt_media_id, replaces_id, reason, recorded_at,
  made_offline, actor_name, created_by, created_at
  FROM work_order_other_cost`;

function rowOf(
  r: Omit<OtherCostRow, "recorded_at" | "created_at"> & {
    recorded_at: Date;
    created_at: Date;
  },
): OtherCostRow {
  return {
    ...r,
    recorded_at: r.recorded_at.toISOString(),
    created_at: r.created_at.toISOString(),
  };
}

/** Every row of the work orders' other costs, in the order they reached Hum. */
export async function otherCostRows(
  db: Db,
  workOrderIds: readonly string[],
): Promise<OtherCostRow[]> {
  const res = await db.query(
    `${ROW_SQL} WHERE work_order_id = ANY($1::uuid[]) ORDER BY sync_seq`,
    [workOrderIds],
  );
  return res.rows.map(rowOf);
}

/** API and sync use the same assignment check, order lock and client line id. */
export async function applyOtherCost(
  tx: ActorTx,
  personId: string,
  input: OtherCostInput & { id: string; work_order_id: string },
  options: RecordOptions = {},
): Promise<
  | "wrong_site"
  | "not_found"
  | "role_refused"
  | "id_taken"
  | "work_order_locked"
  | "work_order_not_assigned"
  | "other_cost_category_invalid"
  | null
> {
  const locked = await lockOrder(
    tx,
    personId,
    input.work_order_id,
    options.siteId,
  );
  if ("error" in locked) return locked.error;
  const { order, held } = locked;
  if (!mayDo(held, "addOtherCost")) return "role_refused";
  const earlier = await tx.client.query(
    "SELECT created_by, kind, work_order_id FROM work_order_other_cost WHERE id = $1",
    [input.id],
  );
  if (earlier.rows[0]) {
    const was = earlier.rows[0];
    return was.created_by === personId &&
      was.kind === "added" &&
      was.work_order_id === input.work_order_id
      ? null
      : "id_taken";
  }
  if (isLocked(order.status)) return "work_order_locked";
  if (
    !mayAddOtherCostOn(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
      heldList(held),
    )
  )
    return "work_order_not_assigned";
  const { categories } = await readOtherCostCategories(
    tx.client,
    order.site_id,
  );
  const category = categories.find((c) => c.key === input.category_key);
  if (
    !category ||
    (category.retired_at !== null && !options.offline && !options.late)
  )
    return "other_cost_category_invalid";
  await actAs(tx, held, "addOtherCost", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const inserted = await tx.client.query(
    `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind, description,
       amount, category_key, receipt_media_id, recorded_at, made_offline)
     VALUES ($1, $2, $3, 'added', $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO NOTHING`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      input.description,
      input.amount,
      input.category_key,
      input.receipt_media_id,
      input.recorded_at ?? (options.madeAt ?? new Date()).toISOString(),
      options.offline === true,
    ],
  );
  return inserted.rowCount === 1 ? null : "id_taken";
}

/**
 * The live work orders an asset's cost counts (rule 6): its own and its
 * children's, all the way down. A work order on a location (a route's
 * included) is never an asset's.
 */
export async function assetTreeWorkOrders(
  db: Db,
  assetId: string,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM asset WHERE id = $1
       UNION
       SELECT a.id FROM asset a JOIN tree ON a.parent_id = tree.id
       WHERE a.deleted_at IS NULL)
     SELECT w.id FROM work_order w
     WHERE w.asset_id IN (SELECT id FROM tree) AND w.deleted_at IS NULL
     ORDER BY w.id`,
    [assetId],
  );
  return res.rows.map((r) => r.id);
}

/**
 * The live work orders a location's cost counts (rule 6): every work order
 * placed in it or a location under it, on an asset or on the place itself.
 */
export async function locationTreeWorkOrders(
  db: Db,
  locationId: string,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM location WHERE id = $1
       UNION
       SELECT l.id FROM location l JOIN tree ON l.parent_id = tree.id
       WHERE l.deleted_at IS NULL)
     SELECT w.id FROM work_order w
     LEFT JOIN asset a ON a.id = w.asset_id
     WHERE coalesce(a.location_id, w.location_id) IN (SELECT id FROM tree) AND w.deleted_at IS NULL
     ORDER BY w.id`,
    [locationId],
  );
  return res.rows.map((r) => r.id);
}
