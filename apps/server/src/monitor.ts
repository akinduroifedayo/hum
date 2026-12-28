import {
  type BacklogFilters,
  firstReportPage,
  type HomeWidgetSettings,
  hasAssignment,
  homePinSettings,
  homeReportPinFrom,
  isAssignedTo,
  type MonitorActivity,
  type MonitorChartPin,
  type MonitorData,
  type MonitorListedPin,
  type MonitorOrder,
  type MonitorReportPin,
  type MonitorStockItem,
  type MonitorWidget,
  type MonitorWidgetPin,
  openingBacklogView,
  parseHomePinFilters,
  parseHomeWidget,
  pmComplianceSummaryQuery,
  REPORT_PAGE_ROWS,
  type ReportChart,
  reportRecordFilters,
  resolveHomeReportPin,
  resolveHomeWidget,
  type WorkOrderPlan,
  workOrderEventOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, mayDo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { type BacklogService, readSnapshot } from "./backlog.ts";
import { crewHome } from "./crew-home.ts";
import { homeFiltersOf } from "./home-filters.ts";
import type { HomePinsService } from "./home-pins.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { pmShared } from "./pms.ts";
import { openReport } from "./report-access.ts";
import { reportResultsNow } from "./report-cost.ts";
import type { ReportRunsService } from "./report-runs.ts";
import { crewsOf } from "./schedule.ts";
import { recordsHere } from "./site-records.ts";
import { stockBelowMinimum } from "./stock-below-minimum.ts";
import { tellRejections } from "./work-order-approval-reads.ts";
import { readApprovals } from "./work-order-approvals.ts";

const { readablePmSite } = pmShared;
const NOT_FOUND = { error: "not_found" } as const;
const RECORD_NOT_HERE = { error: "record_not_here" } as const;
const READ_FAILED = { error: "read_failed" } as const;
const RECENT_EVENTS = 20;

export type MonitorService = ReturnType<typeof createMonitorService>;

/**
 * The work orders the asset, location and priority filters keep, or null for
 * all. As in Backlog, an asset's work is where the asset is now.
 */
async function matchingOrders(
  db: PoolClient,
  site: string,
  { asset, location, priority }: BacklogFilters,
): Promise<string[] | null> {
  if (asset === null && location === null && priority === null) return null;
  const { rows } = await db.query<{ id: string }>(
    `WITH RECURSIVE below AS (
       SELECT id FROM location WHERE site_id = $1 AND id = $3::uuid
       UNION
       SELECT l.id FROM location l JOIN below b ON l.parent_id = b.id
       WHERE l.site_id = $1
     )
     SELECT w.id FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id
     WHERE w.site_id = $1 AND w.undone_at IS NULL
       AND ($2::uuid IS NULL OR w.asset_id = $2::uuid)
       AND ($3::uuid IS NULL OR
         CASE WHEN w.asset_id IS NULL THEN w.location_id ELSE a.location_id END
           IN (SELECT id FROM below))
       AND ($4::int IS NULL OR w.priority = $4::int)`,
    [site, asset, location, priority === null ? null : Number(priority)],
  );
  return rows.map((row) => row.id);
}

/** Those who do the work see their own; those who plan, close or watch see it all. */
const workScope = (held: HeldRoles) =>
  mayDo(held, "startAndCompleteWork") &&
  !mayDo(held, ["planWorkOrders", "closeWorkOrders"])
    ? "mine"
    : "site";

type WorkRow = Omit<MonitorOrder, "finish_by"> &
  Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id"> & {
    finish_by: Date;
  };

async function assignedWork(
  db: PoolClient,
  site: string,
  person: string,
  held: HeldRoles,
  filters: BacklogFilters,
): Promise<MonitorData["assigned_work"]> {
  const scope = workScope(held);
  const crews = await crewsOf(db, site);
  const { rows } = await db.query<WorkRow>(
    `SELECT id, code, title, status, priority, finish_by,
       scheduled_day::text AS scheduled_day, lead_id, crew_id,
       coalesce(assignee_ids, '[]'::jsonb) AS assignee_ids
     FROM work_order
     WHERE site_id = $1 AND undone_at IS NULL AND status NOT IN ('complete', 'closed', 'cancelled')
       AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
     ORDER BY priority, work_order.scheduled_day NULLS LAST, finish_by, code, id`,
    [site, await matchingOrders(db, site, filters)],
  );
  const { assignee } = filters;
  const shown = (await withTitleBy(db, rows, (row) => row.id))
    .filter(
      (row) =>
        (scope === "mine"
          ? isAssignedTo(row, person, crews)
          : hasAssignment(row)) &&
        (assignee === null || isAssignedTo(row, assignee, crews)),
    )
    .map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      ...(row.title_by && { title_by: row.title_by }),
      status: row.status,
      priority: row.priority,
      finish_by: row.finish_by.toISOString(),
      scheduled_day: row.scheduled_day,
    }));
  return { scope, orders: await readApprovals(db, shown, held) };
}

async function lowStock(
  db: PoolClient,
  site: string,
): Promise<MonitorData["low_stock"]> {
  const { rows } = await db.query<MonitorStockItem>(
    `SELECT low.target_id,
       jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name,
         'stock_unit', p.stock_unit) AS part,
       jsonb_build_object('id', r.id, 'name', r.name) AS storeroom,
       low.available::float8 AS available, low.minimum::float8 AS minimum,
       low.maximum::float8 AS maximum
     FROM (${stockBelowMinimum("$1")}) low
     JOIN part p ON p.id = low.part_id
     JOIN storeroom r ON r.id = low.storeroom_id
     ORDER BY p.name, r.name, low.target_id`,
    [site],
  );
  return { items: rows };
}

/** Events are add-only, so the site's sync index gives the newest first. */
async function recentActivity(
  db: PoolClient,
  site: string,
  filters: BacklogFilters,
): Promise<MonitorData["recent_activity"]> {
  const { rows } = await db.query<
    MonitorActivity["order"] & { work_order_id: string }
  >(
    `SELECT e.*, w.code, w.title
     FROM work_order_event e JOIN work_order w ON w.id = e.work_order_id
     WHERE e.site_id = $1 AND w.undone_at IS NULL
       AND ($2::uuid[] IS NULL OR e.work_order_id = ANY($2::uuid[]))
     ORDER BY e.sync_seq DESC LIMIT $3`,
    [site, await matchingOrders(db, site, filters), RECENT_EVENTS],
  );
  return {
    events: (await withTitleBy(db, rows, (row) => row.work_order_id)).map(
      (row) => {
        const event = workOrderEventOf(row);
        if (!event)
          throw new Error("work_order_event row does not read as an event");
        const { code, title, title_by } = row;
        return { event, order: { code, title, ...(title_by && { title_by }) } };
      },
    ),
  };
}

type ChartPinRow = { version: number; filters: unknown } & (
  | { widget: HomeWidgetSettings }
  | { widget: null; report_id: string; chart_id: string }
);

interface ChartPinNow {
  shown: Omit<MonitorWidgetPin, "result"> | Omit<MonitorReportPin, "result">;
  /** With the pin's own filters and Home's; null when its report isn't open to the person. */
  chart: ReportChart | null;
}

/** The person's standalone widget or published pin as it is now. */
async function chartPinNow(
  db: PoolClient,
  person: string,
  site: string,
  id: string,
): Promise<ChartPinNow | typeof NOT_FOUND | typeof RECORD_NOT_HERE> {
  const { rows } = await db.query<ChartPinRow>(
    `SELECT version, widget, report_id, report_chart_id AS chart_id, filters
     FROM home_pin
     WHERE id = $1 AND site_id = $2 AND person_id = $3 AND deleted_at IS NULL
       AND (widget IS NOT NULL OR report_id IS NOT NULL)`,
    [id, site, person],
  );
  const row = rows[0];
  if (!row) return NOT_FOUND;
  const home = await homeFiltersOf(db, person, site);
  let now: ChartPinNow;
  if (row.widget) {
    const widget = parseHomeWidget({
      id,
      revision: row.version,
      ...row.widget,
    });
    now = { shown: { widget, home }, chart: resolveHomeWidget(widget, home) };
  } else {
    const { report_id, chart_id, filters } = row;
    const report_pin = homeReportPinFrom(
      { id, report_id, chart_id },
      await openReport(db, person, site, report_id),
      parseHomePinFilters(filters ?? {}),
    );
    now = {
      shown: { report_pin, home },
      chart:
        report_pin.state === "available"
          ? resolveHomeReportPin(report_pin, home)
          : null,
    };
  }
  const { chart } = now;
  return !chart || (await recordsHere(db, site, reportRecordFilters(chart)))
    ? now
    : RECORD_NOT_HERE;
}

/** One widget or pin per call, each checking the reader's access as it reads. */
export function createMonitorService({
  pool,
  backlog,
  homePins,
  pmCompliance,
  reportRuns,
}: {
  pool: Pool;
  backlog: BacklogService;
  homePins: HomePinsService;
  pmCompliance: PmComplianceService;
  reportRuns: Pick<ReportRunsService, "standaloneChart">;
}) {
  const reading = <T>(
    person: string,
    site: string,
    run: (db: PoolClient, held: HeldRoles) => Promise<T>,
  ) =>
    readSnapshot(pool, async (db) => {
      const held = await readablePmSite(db, person, site);
      return held ? run(db, held) : NOT_FOUND;
    });

  /** An answer with orders in it, keeping whom it tells of a rejection once its snapshot is read. A timer's tells nobody. */
  const telling = async <
    T extends { orders: Parameters<typeof tellRejections>[2] },
  >(
    person: string,
    automatic: boolean,
    answer: Promise<T | typeof NOT_FOUND>,
  ) => {
    const read = await answer;
    if (!automatic && !("error" in read))
      await tellRejections(pool, person, read.orders);
    return read;
  };

  async function maintenance(
    person: string,
    site: string,
    filters: BacklogFilters,
  ) {
    const found = await pmCompliance.recovery(person, site);
    if ("error" in found) return found;
    const kept = await reading(person, site, async (db) => ({
      ids: await matchingOrders(db, site, filters),
    }));
    if ("error" in kept) return kept;
    const { ids } = kept;
    if (ids === null) return found;
    const matching = new Set(ids);
    return {
      ...found,
      rows: found.rows.filter((row) => matching.has(row.work_order.id)),
    };
  }

  /** Every pin on the person's Home, in the order they were added. */
  async function pinList(person: string, site: string) {
    const views = await homePins.list(person, site);
    if ("error" in views) return views;
    const placed = await reading(person, site, async (db) => {
      const { rows } = await db.query<{
        id: string;
        kind: MonitorChartPin["kind"] | null;
      }>(
        `SELECT id, CASE WHEN widget IS NOT NULL THEN 'widget'
           WHEN report_id IS NOT NULL THEN 'report' END AS kind
         FROM home_pin
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY created_at, id`,
        [site, person],
      );
      return { rows };
    });
    if ("error" in placed) return placed;
    const viewOf = new Map(views.pins.map((pin) => [pin.id, pin]));
    return {
      pins: placed.rows.flatMap(({ id, kind }): MonitorListedPin[] => {
        if (kind) return [{ id, kind }];
        const view = viewOf.get(id);
        return view ? [view] : [];
      }),
    };
  }

  function dataOf(
    widget: MonitorWidget,
    person: string,
    site: string,
    filters: BacklogFilters,
    automatic: boolean,
  ) {
    switch (widget) {
      case "assigned_work":
        return telling(
          person,
          automatic,
          reading(person, site, (db, held) =>
            assignedWork(db, site, person, held, filters),
          ),
        );
      case "maintenance":
        return maintenance(person, site, filters);
      case "low_stock":
        return reading(person, site, (db) => lowStock(db, site));
      case "recent_activity":
        return reading(person, site, (db) => recentActivity(db, site, filters));
      case "backlog":
        return backlog.change(person, site, undefined);
      case "pins":
        return pinList(person, site);
      case "crew":
        return telling(
          person,
          automatic,
          reading(person, site, (db, held) => crewHome(db, site, person, held)),
        );
    }
  }

  /**
   * Checks the pin and the person's labour view together once its figures are
   * read, so access withdrawn or a publication made meanwhile never goes out
   * with the earlier figures.
   */
  async function chartPin(person: string, site: string, id: string) {
    const asked = await reading(person, site, (db) =>
      chartPinNow(db, person, site, id),
    );
    if ("error" in asked) return asked;
    if (!asked.chart) return { ...asked.shown, result: null };
    const result = await reportRuns.standaloneChart(person, site, asked.chart);
    const checked = await reading(person, site, async (db) => ({
      now: await chartPinNow(db, person, site, id),
      seen: result && (await reportResultsNow(db, person, site, [result])),
    }));
    if ("error" in checked) return checked;
    const { now, seen } = checked;
    if ("error" in now) return now;
    if (!now.chart) return { ...now.shown, result: null };
    const shown = seen?.results[0];
    if (!shown) return READ_FAILED;
    const same = JSON.stringify(now.chart) === JSON.stringify(asked.chart);
    return {
      ...now.shown,
      result: same ? firstReportPage(shown, REPORT_PAGE_ROWS) : null,
    };
  }

  async function pinData(person: string, site: string, id: string) {
    const chart = await chartPin(person, site, id);
    if (!("error" in chart) || chart.error !== "not_found") return chart;
    const listed = await homePins.list(person, site);
    if ("error" in listed) return listed;
    const pin = listed.pins.find((each) => each.id === id);
    if (!pin) return NOT_FOUND;
    const home = await homeFiltersOf(pool, person, site);
    const unread = { pin, home, backlog: null, compliance: null };
    if (pin.state === "source_removed") return unread;
    if (pin.kind === "backlog") {
      const found = await backlog.read(person, site, undefined);
      if ("error" in found) return found;
      return found.state === "available"
        ? { ...unread, backlog: found }
        : unread;
    }
    const { range, filters } = homePinSettings(pin, home);
    const query = new URLSearchParams(pmComplianceSummaryQuery(range, filters));
    const compliance = await pmCompliance.summary(
      person,
      site,
      Object.fromEntries(query),
    );
    return "error" in compliance ? compliance : { ...unread, compliance };
  }

  return {
    async read(
      widget: MonitorWidget,
      person: string,
      site: string,
      filters: BacklogFilters,
      automatic = false,
    ) {
      const as_of = new Date().toISOString();
      const data = await dataOf(widget, person, site, filters, automatic);
      return "error" in data ? data : { site_id: site, as_of, filters, data };
    },

    async pin(person: string, site: string, id: string) {
      const as_of = new Date().toISOString();
      const data = await pinData(person, site, id);
      const { filters } = openingBacklogView;
      return "error" in data ? data : { site_id: site, as_of, filters, data };
    },
  };
}
