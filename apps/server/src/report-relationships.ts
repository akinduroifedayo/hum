import {
  type AssetState,
  type AssetValues,
  assetReportValues,
  type CombinedRecords,
  type CombinedReport,
  type CombinedReportField,
  type CreditMethod,
  combinedReportProblem,
  combineRecords,
  creditReport,
  dayIn,
  type Priority,
  type ReportAnswer,
  type ReportCombination,
  type ReportCombinationAnswer,
  type ReportCoverage,
  type ReportFieldProblem,
  type ReportLabour,
  type ReportOrder,
  type ReportPart,
  type ReportRow,
  reportCombinationAnswer,
  reportCombinationPeriod,
  reportFields,
  timeSheet,
  type WorkCredit,
  type WorkOrderPlan,
  type WorkOrderStatus,
  type WorkType,
  workOrderReportValues,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { withTitleBy } from "./agent-fields.ts";
import { createAssetTypesService } from "./asset-types.ts";
import { type CostPeriod, parseCostPeriod } from "./labour.ts";
import { workOrderStockPartRows } from "./part-cost.ts";
import { pmShared } from "./pms.ts";
import { crewsOf } from "./schedule.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

const { readablePmSite } = pmShared;

type Refused =
  | { error: "not_found" }
  | { error: "bad_request"; field: "period" }
  | { error: "bad_request"; field: string; problem: ReportFieldProblem };

export interface CombinedReportAnswer {
  site_id: string;
  as_of: string;
  /** Site days, both included. A work order is in the period it was raised in. */
  period: CostPeriod;
  report: ReportAnswer;
  credit: WorkCredit | null;
  /** The names behind `credit`. */
  people: { id: string; name: string }[];
}

type OrderRow = Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id"> & {
  id: string;
  code: string;
  title: string;
  status: WorkOrderStatus;
  priority: Priority;
  work_type: WorkType;
  asset_id: string | null;
  stop_ids: string[];
};

function grouped<T extends { work_order_id: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.work_order_id);
    if (group) group.push(row);
    else groups.set(row.work_order_id, [row]);
  }
  return groups;
}

async function coverageOf(
  db: PoolClient,
  site: string,
  zone: string,
  period: CostPeriod,
): Promise<ReportCoverage> {
  const { rows } = await db.query<{ created_at: Date }>(
    "SELECT created_at FROM audit_entry WHERE site_id = $1 ORDER BY id LIMIT 1",
    [site],
  );
  const recorded_from = rows[0] ? dayIn(zone, rows[0].created_at) : null;
  return recorded_from !== null && period.from >= recorded_from
    ? { complete: true }
    : { complete: false, reason: "before_history", recorded_from };
}

async function assetsOf(db: PoolClient, site: string): Promise<ReportRow[]> {
  const { rows } = await db.query<{
    id: string;
    code: string;
    name: string;
    asset_type_id: string | null;
    state: AssetState;
    field_values: AssetValues;
  }>(
    `SELECT id, code, name, asset_type_id, state, field_values
     FROM asset WHERE site_id = $1 AND deleted_at IS NULL AND undone_at IS NULL ORDER BY code`,
    [site],
  );
  return rows.map((asset) => ({
    id: asset.id,
    code: asset.code,
    name: asset.name,
    values: assetReportValues(asset),
  }));
}

/**
 * The work orders raised in the period, by the device's clock when earlier.
 * Imported work counts on the day the old system gives, or not at all: the day
 * Hum got it isn't when it was raised.
 */
async function ordersOf(
  db: PoolClient,
  site: string,
  zone: string,
  { from, to }: CostPeriod,
): Promise<ReportOrder[]> {
  const { rows } = await db.query<OrderRow>(
    `SELECT w.id, w.code, w.title, w.status, w.priority, w.work_type,
       w.asset_id, w.lead_id, w.assignee_ids, w.crew_id,
       coalesce((SELECT json_agg(DISTINCT c.asset_id) FROM work_order_checkpoint c
                 WHERE c.work_order_id = w.id AND c.deleted_at IS NULL),
                '[]'::json) AS stop_ids
     FROM work_order w
     LEFT JOIN work_order_import i ON i.work_order_id = w.id
     CROSS JOIN LATERAL (
       SELECT least(w.created_at, (SELECT min(e.made_at) FROM work_order_event e
         WHERE e.work_order_id = w.id AND e.kind = 'created')) AS at) raised
     WHERE w.site_id = $1 AND w.undone_at IS NULL
       AND CASE WHEN i.id IS NULL
         THEN raised.at >= ($2::date::timestamp AT TIME ZONE $4)
           AND raised.at < (($3::date + 1)::timestamp AT TIME ZONE $4)
         ELSE i.created_on BETWEEN $2::date AND $3::date END
     ORDER BY w.code`,
    [site, from, to, zone],
  );
  const crews = new Map(
    (await crewsOf(db, site)).map((crew) => [crew.id, crew.member_ids]),
  );
  const titled = await withTitleBy(db, rows, (order) => order.id);
  return titled.map((order) => ({
    id: order.id,
    code: order.code,
    name: order.title,
    ...(order.title_by && { name_by: order.title_by }),
    values: workOrderReportValues(order),
    asset_id: order.asset_id,
    asset_ids: [
      ...new Set([
        ...(order.asset_id === null ? [] : [order.asset_id]),
        ...order.stop_ids,
      ]),
    ],
    lead_id: order.lead_id,
    assigned_ids: [
      ...new Set([
        ...(order.lead_id === null ? [] : [order.lead_id]),
        ...order.assignee_ids,
        ...(order.crew_id === null ? [] : (crews.get(order.crew_id) ?? [])),
      ]),
    ],
  }));
}

async function labourOf(
  db: PoolClient,
  orders: readonly string[],
  now: string,
): Promise<ReportLabour[]> {
  const holds = grouped(await holdsOf(db, orders));
  return [...grouped(await timeOf(db, orders))].flatMap(
    ([work_order_id, entries]) =>
      timeSheet(entries, holds.get(work_order_id) ?? [], now).people.flatMap(
        ({ person_id, intervals }) =>
          intervals.map(({ started_at, ended_at }) => ({
            work_order_id,
            person_id,
            started_at,
            ms:
              ended_at === null
                ? null
                : Date.parse(ended_at) - Date.parse(started_at),
          })),
      ),
  );
}

async function partsOf(
  db: PoolClient,
  orders: readonly ReportOrder[],
): Promise<ReportPart[]> {
  const lines = await workOrderStockPartRows(
    db,
    orders.map((order) => order.id),
  );
  const { rows } = await db.query<{ id: string; asset_id: string | null }>(
    "SELECT id, asset_id FROM part_movement WHERE id = ANY($1::uuid[])",
    [lines.map((line) => line.id)],
  );
  const assets = new Map(rows.map((row) => [row.id, row.asset_id]));
  const own = new Map(orders.map((order) => [order.id, order.asset_id]));
  return lines.map((line) => ({
    id: line.id,
    work_order_id: line.work_order_id,
    asset_id: assets.get(line.id) ?? own.get(line.work_order_id) ?? null,
    quantity: line.returned ? -line.quantity : line.quantity,
    unit: line.unit,
    amount: line.amount,
  }));
}

export type ReportRelationshipsService = ReturnType<
  typeof createReportRelationshipsService
>;

/**
 * Combined records and shared credit for someone who reads the site's records.
 * Access is checked on every read, in the snapshot the records come from, and
 * again once they are read, so nobody gets records after losing access.
 */
export function createReportRelationshipsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  const assetTypes = createAssetTypesService({ pool });

  /** What was read, unless access ended meanwhile. Call it outside the read's snapshot. */
  const stillReadable = async <T extends object>(
    person: string,
    site: string,
    found: T,
  ): Promise<T | { error: "not_found" }> =>
    (await readablePmSite(pool, person, site)) ? found : { error: "not_found" };

  async function fields(
    person: string,
    site: string,
  ): Promise<{ fields: CombinedReportField[] } | { error: "not_found" }> {
    const found = await assetTypes.list(person, site);
    return "error" in found
      ? { error: "not_found" }
      : stillReadable(person, site, { fields: reportFields(found.types) });
  }

  async function combined(
    person: string,
    site: string,
    asked: {
      period: CostPeriod;
      report: CombinedReport;
      credit?: CreditMethod;
    },
    known: readonly CombinedReportField[],
  ): Promise<CombinedReportAnswer | Refused> {
    const { period } = asked;
    const as_of = new Date(now());
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (!(await readablePmSite(client, person, site)))
        return { error: "not_found" };
      const found = await client.query<{
        currency: string;
        time_zone: string;
      }>("SELECT currency, time_zone FROM site WHERE id = $1", [site]);
      const place = found.rows[0];
      if (!place) return { error: "not_found" };
      if (period.from > dayIn(place.time_zone, as_of))
        return { error: "bad_request", field: "period" };

      const orders = await ordersOf(client, site, place.time_zone, period);
      const records: CombinedRecords = {
        coverage: await coverageOf(client, site, place.time_zone, period),
        currency: place.currency,
        assets: await assetsOf(client, site),
        orders,
        labour: await labourOf(
          client,
          orders.map((order) => order.id),
          as_of.toISOString(),
        ),
        parts: await partsOf(client, orders),
      };
      const report = combineRecords(records, asked.report, known);
      const credit =
        asked.credit !== undefined && report.state === "available"
          ? creditReport(report, asked.credit)
          : null;
      const people = await client.query<{ id: string; name: string }>(
        "SELECT id, name FROM person WHERE id = ANY($1::uuid[]) ORDER BY name, id",
        [credit?.people.map((share) => share.person_id) ?? []],
      );
      return {
        site_id: site,
        as_of: as_of.toISOString(),
        period,
        report,
        credit,
        people: people.rows,
      };
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }

  const reads = {
    fields,

    async combine(
      person: string,
      site: string,
      asked: {
        period: { from?: unknown; to?: unknown };
        report: CombinedReport;
        credit?: CreditMethod;
      },
    ): Promise<CombinedReportAnswer | Refused> {
      const known = await fields(person, site);
      if ("error" in known) return known;
      const period = parseCostPeriod(asked.period);
      if (!period) return { error: "bad_request", field: "period" };
      const problem = combinedReportProblem(asked.report, known.fields);
      if (problem) return { error: "bad_request", ...problem };
      return stillReadable(
        person,
        site,
        await combined(person, site, { ...asked, period }, known.fields),
      );
    },
  };

  return {
    ...reads,

    /** A report's saved combination, its moving dates ending on the site's today. */
    async answer(
      person: string,
      site: string,
      asked: ReportCombination,
    ): Promise<ReportCombinationAnswer | Refused> {
      const known = await fields(person, site);
      if ("error" in known) return known;
      const problem = combinedReportProblem(asked.report, known.fields);
      if (problem) return { error: "bad_request", ...problem };
      const { rows } = await pool.query<{ time_zone: string }>(
        "SELECT time_zone FROM site WHERE id = $1",
        [site],
      );
      if (!rows[0]) return { error: "not_found" };
      const today = dayIn(rows[0].time_zone, new Date(now()));
      const found = await reads.combine(person, site, {
        period: reportCombinationPeriod(asked.dates, today),
        report: asked.report,
        ...(asked.credit !== null && { credit: asked.credit }),
      });
      return "error" in found
        ? found
        : reportCombinationAnswer(asked.report, known.fields, found);
    },
  };
}
