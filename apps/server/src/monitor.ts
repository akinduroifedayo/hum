import {
  type BacklogFilters,
  hasAssignment,
  homePinSettings,
  isAssignedTo,
  type MonitorActivity,
  type MonitorData,
  type MonitorOrder,
  type MonitorStockItem,
  type MonitorWidget,
  openingBacklogView,
  pmComplianceSummaryQuery,
  type WorkOrderPlan,
  workOrderEventOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, mayDo } from "./access.ts";
import { type BacklogService, readSnapshot } from "./backlog.ts";
import { crewHome, type ReadCrewLeads } from "./crew-home.ts";
import { homeFiltersOf } from "./home-filters.ts";
import type { HomePinsService } from "./home-pins.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { pmShared } from "./pms.ts";
import { crewsOf } from "./schedule.ts";

const { readablePmSite } = pmShared;
const NOT_FOUND = { error: "not_found" } as const;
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
     WHERE w.site_id = $1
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
     WHERE site_id = $1 AND status NOT IN ('complete', 'closed', 'cancelled')
       AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
     ORDER BY priority, work_order.scheduled_day NULLS LAST, finish_by, code, id`,
    [site, await matchingOrders(db, site, filters)],
  );
  const { assignee } = filters;
  return {
    scope,
    orders: rows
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
        status: row.status,
        priority: row.priority,
        finish_by: row.finish_by.toISOString(),
        scheduled_day: row.scheduled_day,
      })),
  };
}

/** `part_stock_below_minimum` decides what is low, as it does for alerts. */
async function lowStock(
  db: PoolClient,
  site: string,
): Promise<MonitorData["low_stock"]> {
  const { rows } = await db.query<MonitorStockItem>(
    `SELECT t.id AS target_id,
       jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name,
         'stock_unit', p.stock_unit) AS part,
       jsonb_build_object('id', r.id, 'name', r.name) AS storeroom,
       (SELECT sum(pb.on_hand - pb.reserved)::float8
        FROM part_bin pb
        JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
        WHERE pb.site_id = t.site_id AND pb.part_id = t.part_id
          AND pb.storeroom_id = t.storeroom_id AND pb.deleted_at IS NULL
       ) AS available,
       t.minimum::float8 AS minimum, t.maximum::float8 AS maximum
     FROM part_stock_below_minimum low
     JOIN part_stock_target t ON t.id = low.target_id
     JOIN part p ON p.id = t.part_id
     JOIN storeroom r ON r.id = t.storeroom_id
     WHERE low.site_id = $1
     ORDER BY p.name, r.name, t.id`,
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
  const { rows } = await db.query<MonitorActivity["order"]>(
    `SELECT e.*, w.code, w.title
     FROM work_order_event e JOIN work_order w ON w.id = e.work_order_id
     WHERE e.site_id = $1
       AND ($2::uuid[] IS NULL OR e.work_order_id = ANY($2::uuid[]))
     ORDER BY e.sync_seq DESC LIMIT $3`,
    [site, await matchingOrders(db, site, filters), RECENT_EVENTS],
  );
  return {
    events: rows.map((row) => {
      const event = workOrderEventOf(row);
      if (!event)
        throw new Error("work_order_event row does not read as an event");
      return { event, order: { code: row.code, title: row.title } };
    }),
  };
}

/** One widget or pin per call, each checking the reader's access as it reads. */
export function createMonitorService({
  pool,
  backlog,
  homePins,
  pmCompliance,
  crewLeads = async () => [],
}: {
  pool: Pool;
  backlog: BacklogService;
  homePins: HomePinsService;
  pmCompliance: PmComplianceService;
  /** Hum stores no designation yet. Without one, nobody leads a crew. */
  crewLeads?: ReadCrewLeads;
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

  function dataOf(
    widget: MonitorWidget,
    person: string,
    site: string,
    filters: BacklogFilters,
  ) {
    switch (widget) {
      case "assigned_work":
        return reading(person, site, (db, held) =>
          assignedWork(db, site, person, held, filters),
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
        return homePins.list(person, site);
      case "crew":
        return reading(person, site, (db, held) =>
          crewHome(db, site, person, held, crewLeads),
        );
    }
  }

  async function pinData(person: string, site: string, id: string) {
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
    ) {
      const as_of = new Date().toISOString();
      const data = await dataOf(widget, person, site, filters);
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
