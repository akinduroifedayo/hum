import type { StockPartCostLine } from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

const RECHARGED_CENTRE = `(CASE WHEN m.recharged_asset_id IS NOT NULL THEN NULL
  ELSE coalesce(m.recharged_cost_centre, i.recharged_cost_centre) END)`;

const NOT_RECHARGED = `coalesce(m.recharged_asset_id, i.recharged_asset_id) IS NULL
  AND ${RECHARGED_CENTRE} IS NULL`;

const DIRECT_TO_ASSET = `${RECHARGED_CENTRE} IS NULL
  AND (coalesce(m.recharged_asset_id, i.recharged_asset_id) IS NOT NULL
       OR m.work_order_id IS NULL)`;

const EFFECTIVE_ASSET = `coalesce(m.recharged_asset_id, i.recharged_asset_id, m.asset_id)`;

const LINE_COLUMNS = `m.id,
  (m.issue_id IS NOT NULL) AS returned,
  p.name,
  m.quantity::float8 AS quantity,
  p.stock_unit AS unit,
  coalesce(issuer.name, '') AS issuer,
  CASE WHEN m.issue_id IS NULL OR m.amount = 0 THEN m.amount::text
       ELSE (-m.amount)::text END AS amount,
  m.made_at AS recorded_at`;

const LINE_JOINS = `FROM part_movement m
  LEFT JOIN part_movement i ON i.id = m.issue_id
  JOIN part p ON p.id = m.part_id
  LEFT JOIN person issuer ON issuer.id::text = coalesce(nullif(i.created_by, ''), m.created_by)`;

interface RawLine {
  id: string;
  returned: boolean;
  name: string;
  quantity: number;
  unit: string;
  issuer: string;
  amount: string;
  recorded_at: Date;
}

function toStockLine(row: RawLine): StockPartCostLine {
  return {
    id: row.id,
    kind: "parts",
    returned: row.returned,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    issuer: row.issuer,
    amount: row.amount,
    recorded_at: row.recorded_at.toISOString(),
  };
}

/**
 * Every stock movement a site made in some of its days, once each, with what
 * it is charged to now: a live work order, an asset (direct, re-charged or a
 * route's checkpoint) or a cost centre.
 */
export async function siteStockPartRows(
  db: Db,
  siteId: string,
  days: { from: string; to: string },
  timeZone: string,
): Promise<
  {
    line: StockPartCostLine;
    currency: string;
    no_cost: boolean;
    work_order_id: string | null;
    /** Null on a work order's own parts: those go where the order is. */
    asset_id: string | null;
    cost_centre: string | null;
  }[]
> {
  const { rows } = await db.query<
    RawLine & {
      currency: string;
      no_cost: boolean;
      work_order_id: string | null;
      asset_id: string | null;
      cost_centre: string | null;
    }
  >(
    `SELECT ${LINE_COLUMNS}, m.currency, m.no_cost,
       CASE WHEN ${NOT_RECHARGED} THEN m.work_order_id END AS work_order_id,
       CASE WHEN ${DIRECT_TO_ASSET} THEN ${EFFECTIVE_ASSET}
            WHEN ${NOT_RECHARGED} AND m.checkpoint_id IS NOT NULL THEN m.asset_id
       END AS asset_id,
       CASE WHEN ${NOT_RECHARGED} THEN m.cost_centre
            ELSE ${RECHARGED_CENTRE} END AS cost_centre
     ${LINE_JOINS}
     LEFT JOIN work_order w ON w.id = m.work_order_id
     WHERE m.site_id = $1
       AND m.made_at >= $2::date::timestamp AT TIME ZONE $4::text
       AND m.made_at < ($3::date + 1)::timestamp AT TIME ZONE $4::text
       AND (m.work_order_id IS NULL OR w.deleted_at IS NULL OR NOT (${NOT_RECHARGED}))
     ORDER BY m.made_at DESC, m.id DESC`,
    [siteId, days.from, days.to, timeZone],
  );
  return rows.map((row) => ({
    line: toStockLine(row),
    currency: row.currency,
    no_cost: row.no_cost,
    work_order_id: row.work_order_id,
    asset_id: row.asset_id,
    cost_centre: row.cost_centre,
  }));
}

/**
 * Catalogue stock movements charged to the given work orders (this order only,
 * not follow-ups). Pending charges count until accepted or re-charged (WO rule
 * 18); re-charged movements are excluded because they moved to an asset or cost
 * centre.
 */
export async function workOrderStockPartRows(
  db: Db,
  workOrders: readonly string[],
  options: { excludeCheckpoints?: boolean } = {},
): Promise<(StockPartCostLine & { work_order_id: string })[]> {
  if (workOrders.length === 0) return [];
  const { rows } = await db.query<RawLine & { work_order_id: string }>(
    `SELECT m.work_order_id, ${LINE_COLUMNS}
     ${LINE_JOINS}
     WHERE m.work_order_id = ANY($1::uuid[])
       AND ${NOT_RECHARGED}
       ${options.excludeCheckpoints ? "AND m.checkpoint_id IS NULL" : ""}
     ORDER BY m.made_at DESC, m.id DESC`,
    [workOrders],
  );
  return rows.map((row) => ({
    work_order_id: row.work_order_id,
    ...toStockLine(row),
  }));
}

/**
 * Checkpoint stock movements on route work orders where the checkpoint asset
 * sits in `assetId`'s live tree (cost rule 6).
 */
export async function assetTreeCheckpointStockPartRows(
  db: Db,
  assetId: string,
): Promise<
  {
    work_order_id: string;
    code: string;
    asset_id: string;
    scope: string;
    line: StockPartCostLine;
  }[]
> {
  const { rows } = await db.query<
    RawLine & {
      work_order_id: string;
      code: string;
      asset_id: string;
      scope: string;
    }
  >(
    `WITH RECURSIVE tree AS (
       SELECT id, id AS scope FROM asset WHERE id = $1
       UNION
       SELECT a.id, CASE WHEN tree.id = $1 THEN a.id ELSE tree.scope END
       FROM asset a JOIN tree ON a.parent_id = tree.id
       WHERE a.deleted_at IS NULL)
     SELECT m.work_order_id, w.code, m.asset_id, tree.scope, ${LINE_COLUMNS}
     ${LINE_JOINS}
     JOIN work_order w ON w.id = m.work_order_id AND w.deleted_at IS NULL
     JOIN tree ON tree.id = m.asset_id
     WHERE m.checkpoint_id IS NOT NULL
       AND ${NOT_RECHARGED}
     ORDER BY m.made_at DESC, m.id DESC`,
    [assetId],
  );
  return rows.map((row) => ({
    work_order_id: row.work_order_id,
    code: row.code,
    asset_id: row.asset_id,
    scope: row.scope,
    line: toStockLine(row),
  }));
}

/**
 * Direct-to-asset and re-charged-to-asset stock movements on `assetId`'s live
 * tree (parts rule 3, WO rule 18, cost rule 6).
 */
export async function assetTreeDirectStockPartRows(
  db: Db,
  assetId: string,
): Promise<{ asset_id: string; scope: string; line: StockPartCostLine }[]> {
  const { rows } = await db.query<
    RawLine & { asset_id: string; scope: string }
  >(
    `WITH RECURSIVE tree AS (
       SELECT id, id AS scope FROM asset WHERE id = $1
       UNION
       SELECT a.id, CASE WHEN tree.id = $1 THEN a.id ELSE tree.scope END
       FROM asset a JOIN tree ON a.parent_id = tree.id
       WHERE a.deleted_at IS NULL)
     SELECT tree.id AS asset_id, tree.scope, ${LINE_COLUMNS}
     ${LINE_JOINS}
     JOIN tree ON tree.id = ${EFFECTIVE_ASSET}
     WHERE ${DIRECT_TO_ASSET}
     ORDER BY m.made_at DESC, m.id DESC`,
    [assetId],
  );
  return rows.map((row) => ({
    asset_id: row.asset_id,
    scope: row.scope,
    line: toStockLine(row),
  }));
}

/**
 * Checkpoint stock movements whose checkpoint asset sits in `locationId`'s live
 * tree (cost rule 6).
 */
export async function locationTreeCheckpointStockPartRows(
  db: Db,
  locationId: string,
): Promise<{ work_order_id: string; line: StockPartCostLine }[]> {
  const { rows } = await db.query<RawLine & { work_order_id: string }>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM location WHERE id = $1
       UNION
       SELECT l.id FROM location l JOIN tree ON l.parent_id = tree.id
       WHERE l.deleted_at IS NULL)
     SELECT m.work_order_id, ${LINE_COLUMNS}
     ${LINE_JOINS}
     JOIN work_order w ON w.id = m.work_order_id AND w.deleted_at IS NULL
     JOIN asset a ON a.id = m.asset_id AND a.deleted_at IS NULL
     WHERE m.checkpoint_id IS NOT NULL
       AND ${NOT_RECHARGED}
       AND a.location_id IN (SELECT id FROM tree)
     ORDER BY m.made_at DESC, m.id DESC`,
    [locationId],
  );
  return rows.map((row) => ({
    work_order_id: row.work_order_id,
    line: toStockLine(row),
  }));
}

/**
 * Direct-to-asset and re-charged-to-asset stock movements whose asset sits in
 * `locationId`'s live tree (cost rule 6).
 */
export async function locationTreeDirectStockPartRows(
  db: Db,
  locationId: string,
): Promise<StockPartCostLine[]> {
  const { rows } = await db.query<RawLine>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM location WHERE id = $1
       UNION
       SELECT l.id FROM location l JOIN tree ON l.parent_id = tree.id
       WHERE l.deleted_at IS NULL)
     SELECT ${LINE_COLUMNS}
     ${LINE_JOINS}
     JOIN asset a ON a.id = ${EFFECTIVE_ASSET} AND a.deleted_at IS NULL
     WHERE ${DIRECT_TO_ASSET}
       AND a.location_id IN (SELECT id FROM tree)
     ORDER BY m.made_at DESC, m.id DESC`,
    [locationId],
  );
  return rows.map(toStockLine);
}
