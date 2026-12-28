import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { currentLocale } from "@hum/i18n";
import { forReader, t } from "@hum/i18n/server";
import {
  type AssetCostLines,
  type AssetCostLinesQuery,
  assetCostLines,
  type CategoryCorrection,
  costInPeriod,
  creditedWords,
  dayIn,
  defaultLabourSetting,
  inRoleOrder,
  isDay,
  isLocked,
  isRole,
  type LabourLine,
  type LabourRateInput,
  type LabourSetting,
  type LabourSettingError,
  type LabourSettingInput,
  labourAccess,
  mayAddOtherCostOn,
  type OtherCostCategories,
  type OtherCostCategoriesError,
  type OtherCostCategoryInput,
  type OtherCostCorrection,
  type OtherCostInput,
  type OtherCostLine,
  otherCostKind,
  otherCostLines,
  type PeriodCost,
  parseLabourSetting,
  type RateSource,
  type Role,
  type StockPartCostLine,
  savedOtherCostCategories,
  savedTimeCategories,
  sumDirectPurchaseCosts,
  sumPartsCost,
  type TimeCostRow,
  timeSheet,
  type WorkOrderCost,
  type WorkOrderLabour,
  type WorkOrderStatus,
  workOrderCost,
  workOrderLabour,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  mayManagePeople,
  rolesAt,
  rolesOf,
  rolesOnWorkOrder,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { csvCell } from "./csv.ts";
import { directPurchaseCostRows } from "./direct-purchases.ts";
import {
  applyOtherCost,
  assetTreeWorkOrders,
  locationTreeWorkOrders,
  otherCostRows,
  readOtherCostCategories,
} from "./other-cost.ts";
import {
  assetTreeCheckpointStockPartRows,
  assetTreeDirectStockPartRows,
  locationTreeCheckpointStockPartRows,
  locationTreeDirectStockPartRows,
  workOrderStockPartRows,
} from "./part-cost.ts";
import { crewsOf } from "./schedule.ts";
import {
  holdsOf,
  restoreUneditedNames,
  setEditedStarterNames,
  timeOf,
} from "./work-order-time.ts";

// Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8): the
// site's rates and time categories, a work order's labour, and a
// Supervisor's category correction. Every read that carries labour money
// goes through `labourAccess` (rule 7).

type Db = Pool | PoolClient;

/** Refusals the database names (0053). */
const LABOUR_REFUSALS = [
  "labour_rate_backdated",
  "labour_rate_person_invalid",
  "labour_rate_role_refused",
  "time_category_kept",
  "time_category_changed",
  "time_category_unchanged",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
  // Other cost (0055).
  "other_cost_invalid",
  "other_cost_category_invalid",
  "other_cost_category_kept",
  "other_cost_receipt_invalid",
  "other_cost_role_refused",
  "other_cost_changed",
  "other_cost_unchanged",
  "work_order_locked",
] as const;
type LabourRefusal = (typeof LABOUR_REFUSALS)[number];

export type LabourError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "labour_changed" }
  | { error: "other_cost_categories_changed" }
  | { error: "work_order_not_assigned" }
  | { error: "id_taken" }
  | { error: LabourRefusal }
  | LabourSettingError
  | OtherCostCategoriesError;

function refusalOf(err: unknown): { error: LabourRefusal } | null {
  if (!(err instanceof Error)) return null;
  const name = err.message as LabourRefusal;
  return LABOUR_REFUSALS.includes(name) ? { error: name } : null;
}

/** A site's labour setting now: its row, or the defaults. */
export async function readLabourSetting(
  db: Db,
  siteId: string,
): Promise<LabourSetting> {
  const res = await db.query(
    `SELECT labour_cost_open, categories, name_keys, version
     FROM site_labour_setting WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return { ...defaultLabourSetting };
  const setting = parseLabourSetting(res.rows[0]);
  if (!setting) throw new Error("site_labour_setting row does not read");
  return setting;
}

export interface LabourRate {
  id: string;
  kind: "person" | "site_default" | "guest_default";
  person_id: string | null;
  /** Null ends an earlier rate from that day. */
  rate: string | null;
  from: string;
  set_by_name: string;
  set_at: string;
}

export interface LabourPerson {
  person_id: string;
  name: string;
  guest: boolean;
  /** Their roles at the site, in the spec's order; none for a guest. */
  roles: Role[];
  /** The rate their time costs today and where it comes from. */
  rate: string;
  source: RateSource;
}

/** What an Admin's (or a Manager's) labour page reads. */
export interface SiteLabour {
  currency: string;
  time_zone: string;
  setting: LabourSetting;
  people: LabourPerson[];
  /** Every rate set at the site, newest first, the future ones included. */
  rates: LabourRate[];
  /** Admins only: whether they may change rates and categories. */
  may_edit: boolean;
}

export interface LabourService {
  /** The categories a person picks from when they stop or add time. */
  categories(
    personId: string,
    siteId: string,
  ): Promise<LabourSetting | LabourError>;
  site(personId: string, siteId: string): Promise<SiteLabour | LabourError>;
  saveSetting(
    personId: string,
    siteId: string,
    input: LabourSettingInput,
  ): Promise<SiteLabour | LabourError>;
  setRate(
    personId: string,
    siteId: string,
    input: LabourRateInput,
  ): Promise<SiteLabour | LabourError>;
  workOrder(
    personId: string,
    workOrderId: string,
  ): Promise<WorkOrderLabour | LabourError>;
  correct(
    personId: string,
    timeId: string,
    input: CategoryCorrection,
  ): Promise<WorkOrderLabour | LabourError>;
  /** A work order's cost by kind, labour only by rule 7 (rule 6). */
  cost(
    personId: string,
    workOrderId: string,
  ): Promise<WorkOrderCost | LabourError>;
  /** A site's time sheet as CSV, for a Manager or Admin (rule 9). */
  timeSheetCsv(
    personId: string,
    siteId: string,
    query: TimeSheetQuery,
  ): Promise<string | LabourError>;
  /** The export's People picker for a period: who, and their CSV rows (#416). */
  timeSheetPeople(
    personId: string,
    siteId: string,
    period: CostPeriod,
  ): Promise<TimeSheetPeople | LabourError>;
  /** The categories a person picks an other cost's from (rule 5). */
  otherCostCategories(
    personId: string,
    siteId: string,
  ): Promise<OtherCostCategories | LabourError>;
  /** An Admin saves the whole list, keys kept (rule 5). */
  saveOtherCostCategories(
    personId: string,
    siteId: string,
    input: { version: number; categories: OtherCostCategoryInput[] },
  ): Promise<OtherCostCategories | LabourError>;
  /** A work order's other costs, for everyone who reads the site (rule 5). */
  otherCosts(
    personId: string,
    workOrderId: string,
  ): Promise<OtherCosts | LabourError>;
  addOtherCost(
    personId: string,
    workOrderId: string,
    input: OtherCostInput & { id: string },
  ): Promise<OtherCosts | LabourError>;
  /** A Supervisor's correction of a line, with a reason, before Close. */
  correctOtherCost(
    personId: string,
    lineId: string,
    input: OtherCostCorrection,
  ): Promise<OtherCosts | LabourError>;
  /** An asset's cost in a period: its work orders and its children's (rule 6). */
  assetCost(
    personId: string,
    assetId: string,
    period: CostPeriod,
  ): Promise<PeriodCost | LabourError>;
  /** The lines behind an asset's period cost, a page of groups at a time. */
  assetCostLines(
    personId: string,
    assetId: string,
    period: CostPeriod,
    query: AssetCostLinesQuery,
    size?: number,
  ): Promise<AssetCostLines | LabourError>;
  /** A location's cost in a period: every work order in its tree (rule 6). */
  locationCost(
    personId: string,
    locationId: string,
    period: CostPeriod,
  ): Promise<PeriodCost | LabourError>;
}

/** A work order's other costs and what the reader may do with them. */
export interface OtherCosts {
  currency: string;
  lines: OtherCostLine[];
  categories: OtherCostCategories["categories"];
  may: { add: boolean; correct: boolean };
}

/** Days in the site's time zone, both included. */
export interface CostPeriod {
  from: string;
  to: string;
}

/** One person in the export's People picker, with their rows in the period. */
export interface TimeSheetPerson {
  person_id: string;
  name: string;
  guest: boolean;
  /** Their roles at the site; none for a guest or once access ended. */
  roles: Role[];
  /** Listed only for their time in the period: they no longer have access. */
  access_ended: boolean;
  /** The CSV's rows for this person in the period. Never money (rule 9). */
  entries: number;
  /** The sign-in email, for an Admin only. */
  email?: string | null;
}

/** The People picker's Period answer: one request feeds the whole dialog. */
export interface TimeSheetPeople {
  people: TimeSheetPerson[];
  /** The CSV's rows for everyone in the period. */
  total: number;
  /** Whether the site holds any finished time at all. */
  any_entries: boolean;
}

/** Days in the site's time zone, both included, and optionally one person. */
export interface TimeSheetQuery {
  from: string;
  to: string;
  person: string | null;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The longest period one export covers. */
const MAX_TIME_SHEET_DAYS = 366;

/** The time sheet's query from the URL, or null when it doesn't read. */
export function parseTimeSheetQuery(query: {
  from?: string;
  to?: string;
  person?: string;
}): TimeSheetQuery | null {
  const period = parseCostPeriod(query);
  const { person } = query;
  if (!period) return null;
  if (person !== undefined && !ID.test(person)) return null;
  return { ...period, person: person?.toLowerCase() ?? null };
}

/** A period from the URL, a year at most, or null when it doesn't read. */
export function parseCostPeriod(query: {
  from?: unknown;
  to?: unknown;
}): CostPeriod | null {
  const { from, to } = query;
  if (!isDay(from) || !isDay(to)) return null;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return null;
  if (end - start > MAX_TIME_SHEET_DAYS * 86_400_000) return null;
  return { from, to };
}

export interface SiteRow {
  currency: string;
  time_zone: string;
}

async function visibleSite(
  db: Db,
  personId: string,
  siteId: string,
): Promise<SiteRow | null> {
  const res = await db.query<SiteRow>(
    `SELECT s.currency, s.time_zone FROM site s
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0] ?? null;
}

async function siteLabour(
  db: Db,
  siteId: string,
  site: SiteRow,
  held: HeldRoles,
): Promise<SiteLabour> {
  const people = await db.query<{
    person_id: string;
    name: string;
    guest: boolean;
    roles: string[];
    rate: string;
    source: RateSource;
  }>(
    `SELECT p.id AS person_id, p.name, w.guest, w.roles, r.rate::text AS rate, r.source
     FROM (SELECT m.person_id::uuid AS id, false AS guest, m.roles FROM site_member m
           WHERE m.site_id = $1 AND m.deleted_at IS NULL AND cardinality(m.roles) > 0
           UNION
           SELECT g.person_id, true, '{}'::text[] FROM site_guest g
           WHERE g.site_id = $1 AND g.deleted_at IS NULL) w
     JOIN person p ON p.id = w.id AND p.deleted_at IS NULL
       -- An outside agent logs no time and has no rate (issue 571).
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     CROSS JOIN LATERAL hum_labour_rate_at($1, p.id, clock_timestamp()) r
     ORDER BY p.name, p.id`,
    [siteId],
  );
  const rates = await db.query<{
    id: string;
    kind: LabourRate["kind"];
    person_id: string | null;
    rate: string | null;
    from: string;
    set_by_name: string;
    set_at: Date;
  }>(
    `SELECT id, kind, person_id, rate::text AS rate,
            effective_from::text AS "from", set_by_name, created_at AS set_at
     FROM labour_rate WHERE site_id = $1
     ORDER BY effective_from DESC, sync_seq DESC`,
    [siteId],
  );
  return {
    currency: site.currency,
    time_zone: site.time_zone,
    setting: await readLabourSetting(db, siteId),
    people: people.rows.map((p) => ({
      ...p,
      roles: inRoleOrder(p.roles.filter(isRole)),
    })),
    rates: rates.rows.map((r) => ({ ...r, set_at: r.set_at.toISOString() })),
    may_edit: mayDo(held, "setLabourRates"),
  };
}

export async function costRows(db: Db, orders: string | readonly string[]) {
  const res = await db.query<
    Omit<TimeCostRow, "worked_at" | "created_at"> & {
      work_order_id: string;
      worked_at: Date;
      created_at: Date;
    }
  >(
    `SELECT id, work_order_id, time_id, kind, worked_at, rate::text AS rate, rate_source,
            category_key, multiplier::text AS multiplier, replaces_id, reason,
            actor_name, created_by, created_at
     FROM work_order_time_cost WHERE work_order_id = ANY($1::uuid[])
     ORDER BY created_at, id`,
    [typeof orders === "string" ? [orders] : orders],
  );
  return res.rows.map((r) => ({
    ...r,
    worked_at: r.worked_at.toISOString(),
    created_at: r.created_at.toISOString(),
  }));
}

/**
 * The live work orders in an asset's tree with a line in the period's site
 * days, each with the asset in scope it counts under: the asset itself, or
 * the child whose branch holds it. Time only counts when labour shows.
 */
async function periodWorkOrders(
  db: Db,
  assetId: string,
  period: CostPeriod,
  timeZone: string,
  labour: boolean,
) {
  const res = await db.query<{
    id: string;
    code: string;
    asset_id: string;
    scope: string;
  }>(
    `WITH RECURSIVE tree AS (
       SELECT id, id AS scope FROM asset WHERE id = $1
       UNION
       SELECT a.id, CASE WHEN tree.id = $1 THEN a.id ELSE tree.scope END
       FROM asset a JOIN tree ON a.parent_id = tree.id
       WHERE a.deleted_at IS NULL),
     bounds AS (
       SELECT $2::date::timestamp AT TIME ZONE $4::text AS lo,
              ($3::date + 1)::timestamp AT TIME ZONE $4::text AS hi)
     SELECT w.id, w.code, w.asset_id, tree.scope
     FROM work_order w JOIN tree ON tree.id = w.asset_id, bounds
     WHERE w.deleted_at IS NULL
       AND (($5::boolean AND EXISTS (
              SELECT 1 FROM work_order_time t WHERE t.work_order_id = w.id
              AND t.started_at >= bounds.lo AND t.started_at < bounds.hi))
         OR EXISTS (
              SELECT 1 FROM work_order_other_cost o WHERE o.work_order_id = w.id
              AND o.kind = 'added'
              AND o.recorded_at >= bounds.lo AND o.recorded_at < bounds.hi)
         OR EXISTS (
              SELECT 1 FROM purchase_request q
              JOIN purchase_receipt r ON r.site_id = q.site_id AND r.request_id = q.id
              WHERE q.site_id = w.site_id AND q.destination_work_order_id = w.id
                AND q.line_kind IN ('item', 'service') AND r.accepted_units > 0
                AND r.created_at >= bounds.lo AND r.created_at < bounds.hi)
         OR EXISTS (
              SELECT 1 FROM part_movement m
              LEFT JOIN part_movement i ON i.id = m.issue_id
              WHERE m.work_order_id = w.id
                AND coalesce(m.recharged_asset_id, i.recharged_asset_id) IS NULL
                AND (CASE WHEN m.recharged_asset_id IS NOT NULL THEN NULL
                          ELSE coalesce(m.recharged_cost_centre, i.recharged_cost_centre) END) IS NULL
                AND m.made_at >= bounds.lo AND m.made_at < bounds.hi))
     ORDER BY w.id`,
    [assetId, period.from, period.to, timeZone, labour],
  );
  return res.rows;
}

/** A work order's labour as `personId` may see it (rule 7), or null when they can't. */
async function labourOf(
  db: Db,
  personId: string,
  workOrderId: string,
): Promise<WorkOrderLabour | null> {
  const found = await db.query<{ site_id: string; currency: string }>(
    `SELECT w.site_id, s.currency FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}`,
    [personId, workOrderId],
  );
  const order = found.rows[0];
  if (!order) return null;
  const held = await rolesOnWorkOrder(db, personId, {
    id: workOrderId,
    site_id: order.site_id,
  });
  if (!mayDo(held, "readSiteRecords")) return null;
  const setting = await readLabourSetting(db, order.site_id);
  const access = labourAccess(
    { roles: heldList(held), guest: held.guest },
    setting.labour_cost_open,
  );
  const sheet = timeSheet(
    await timeOf(db, workOrderId),
    await holdsOf(db, workOrderId),
    new Date().toISOString(),
  );
  if (held.guest)
    sheet.people = sheet.people.filter((p) => p.person_id === personId);
  const names = await db.query<{ id: string; name: string }>(
    "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
    [sheet.people.map((p) => p.person_id)],
  );
  return workOrderLabour({
    sheet,
    costs: await costRows(db, workOrderId),
    names: new Map(names.rows.map((p) => [p.id, p.name])),
    categories: setting.categories,
    currency: order.currency,
    access,
  });
}

/** A work order's other costs as one person reads them, or null when they can't. */
async function otherCostsOf(
  db: Db,
  personId: string,
  workOrderId: string,
): Promise<OtherCosts | null> {
  const found = await db.query(
    `SELECT w.site_id, w.status, w.lead_id, w.assignee_ids, w.crew_id, s.currency
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
    [personId, workOrderId],
  );
  const order = found.rows[0];
  if (!order) return null;
  const held = await rolesAt(db, personId, order.site_id);
  if (!mayDo(held, "readSiteRecords")) return null;
  const open = !isLocked(order.status);
  return {
    currency: order.currency,
    lines: otherCostLines(await otherCostRows(db, [workOrderId])),
    categories: (await readOtherCostCategories(db, order.site_id)).categories,
    may: {
      add:
        open &&
        mayAddOtherCostOn(
          workOrderPlanOf(order),
          personId,
          await crewsOf(db, order.site_id),
          heldList(held),
        ),
      correct: open && mayDo(held, "correctOtherCost"),
    },
  };
}

export function byOrder<T extends { work_order_id: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.work_order_id);
    if (group) group.push(row);
    else grouped.set(row.work_order_id, [row]);
  }
  return grouped;
}

export function createLabourService({ pool }: { pool: Pool }): LabourService {
  /** The site and the person's roles there, when they read it. */
  async function at(personId: string, siteId: string) {
    const site = await visibleSite(pool, personId, siteId);
    if (!site) return null;
    const held = await rolesAt(pool, personId, siteId);
    if (!mayDo(held, "readSiteRecords")) return null;
    return { site, held };
  }

  /** A live asset's site, when the person sees it. */
  async function assetSite(personId: string, assetId: string) {
    const found = await pool.query<{ site_id: string }>(
      `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
       WHERE a.id = $2 AND a.deleted_at IS NULL AND a.undone_at IS NULL
         AND ${siteVisibleTo("$1")}`,
      [personId, assetId],
    );
    return found.rows[0]?.site_id ?? null;
  }

  /**
   * The cost of some of a site's work orders in a period, by kind (rule
   * 6): labour's money only with rule 7's access, else left out and flagged.
   */
  async function periodCost(
    personId: string,
    siteId: string,
    workOrderIds: readonly string[],
    period: CostPeriod,
    extra: {
      excludeCheckpoints?: boolean;
      checkpointParts?: readonly {
        work_order_id: string;
        line: StockPartCostLine;
      }[];
      directParts?: readonly StockPartCostLine[];
    } = {},
  ): Promise<PeriodCost | LabourError> {
    const found = await at(personId, siteId);
    if (!found) return { error: "not_found" };
    const setting = await readLabourSetting(pool, siteId);
    const access = labourAccess(
      { roles: heldList(found.held) },
      setting.labour_cost_open,
    );
    const times = byOrder(await timeOf(pool, workOrderIds));
    const holds = byOrder(await holdsOf(pool, workOrderIds));
    const costs = byOrder(await costRows(pool, workOrderIds));
    const other = byOrder(await otherCostRows(pool, workOrderIds));
    const purchases = byOrder(
      await directPurchaseCostRows(
        pool,
        workOrderIds,
        mayDo(found.held, "readPurchases"),
      ),
    );
    const stock = byOrder(
      await workOrderStockPartRows(
        pool,
        workOrderIds,
        extra.excludeCheckpoints ? { excludeCheckpoints: true } : {},
      ),
    );
    const knownOrders = new Set(workOrderIds);
    const extraCheckpoints = new Map<string, StockPartCostLine[]>();
    for (const row of extra.checkpointParts ?? []) {
      if (knownOrders.has(row.work_order_id)) {
        const list = stock.get(row.work_order_id);
        if (list) list.push({ work_order_id: row.work_order_id, ...row.line });
        else
          stock.set(row.work_order_id, [
            { work_order_id: row.work_order_id, ...row.line },
          ]);
      } else {
        const list = extraCheckpoints.get(row.work_order_id);
        if (list) list.push(row.line);
        else extraCheckpoints.set(row.work_order_id, [row.line]);
      }
    }
    const now = new Date().toISOString();
    const names = new Map<string, string>();
    const emptyLabour: WorkOrderLabour = {
      currency: found.site.currency,
      lines: [],
      total_ms: 0,
      ...(access.cost ? { total_cost: "0.00" } : {}),
      excludes_labour: !access.cost,
    };
    const workOrders = [
      ...workOrderIds.map((id) => ({
        labour: workOrderLabour({
          sheet: timeSheet(times.get(id) ?? [], holds.get(id) ?? [], now),
          costs: costs.get(id) ?? [],
          categories: setting.categories,
          names,
          currency: found.site.currency,
          access,
        }),
        other: otherCostLines(other.get(id) ?? []),
        purchases: purchases.get(id) ?? [],
        stockParts: (stock.get(id) ?? []).map(
          ({ work_order_id: _, ...line }) => line,
        ),
      })),
      ...[...extraCheckpoints.values()].map((stockParts) => ({
        labour: emptyLabour,
        other: [] as OtherCostLine[],
        purchases: [],
        stockParts,
      })),
    ];
    return costInPeriod({
      currency: found.site.currency,
      timeZone: found.site.time_zone,
      ...period,
      access,
      workOrders,
      ...(extra.directParts ? { directParts: extra.directParts } : {}),
    });
  }

  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T | LabourError>,
  ): Promise<T | LabourError> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refused = refusalOf(err);
      if (refused) return refused;
      // Two saves at once: the first to reach Hum stands.
      const { code, constraint } = err as {
        code?: string;
        constraint?: string;
      };
      if (code === "23505" && constraint === "work_order_time_cost_replaces")
        return { error: "time_category_changed" };
      if (code === "23505" && constraint === "site_labour_setting_once")
        return { error: "labour_changed" };
      if (code === "23505" && constraint === "work_order_other_cost_replaces")
        return { error: "other_cost_changed" };
      if (code === "23505" && constraint === "site_other_cost_setting_once")
        return { error: "other_cost_categories_changed" };
      throw err;
    }
  }

  return {
    async categories(personId, siteId) {
      if (!(await at(personId, siteId))) return { error: "not_found" };
      return readLabourSetting(pool, siteId);
    },

    async site(personId, siteId) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, ["seeLabourCost", "setLabourRates"]))
        return { error: "role_refused" };
      return siteLabour(pool, siteId, found.site, found.held);
    },

    async saveSetting(personId, siteId, input) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, "setLabourRates"))
        return { error: "role_refused" };
      return write(personId, async (tx) => {
        const row = await tx.client.query<{ id: string; version: number }>(
          `SELECT id, version FROM site_labour_setting
           WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [siteId],
        );
        const existing = row.rows[0];
        if ((existing?.version ?? 0) !== input.version)
          return { error: "labour_changed" };
        const before = await readLabourSetting(tx.client, siteId);
        const saved = savedTimeCategories(before.categories, input.categories, {
          by: tx.actor,
          at: new Date().toISOString(),
          newKey: () => `c-${randomUUID().slice(0, 8)}`,
        });
        if ("error" in saved) return saved;
        if (currentLocale() !== "en") {
          await forReader("en", async () => {
            const canonical = await readLabourSetting(tx.client, siteId);
            await setEditedStarterNames(
              tx,
              restoreUneditedNames(
                saved,
                before.categories,
                canonical.categories,
              ),
            );
          });
        }
        await actAs(tx, found.held, "setLabourRates");
        const fields = {
          labour_cost_open: input.labour_cost_open,
          categories: JSON.stringify(saved),
        };
        if (existing)
          await updateRecord(tx, "site_labour_setting", existing.id, fields);
        else
          await createRecord(tx, "site_labour_setting", {
            site_id: siteId,
            ...fields,
          });
        return siteLabour(tx.client, siteId, found.site, found.held);
      });
    },

    async setRate(personId, siteId, input) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, "setLabourRates"))
        return { error: "role_refused" };
      // Rule 1: from today in the site's time zone, never earlier.
      if (input.from < dayIn(found.site.time_zone, new Date()))
        return { error: "labour_rate_backdated" };
      return write(personId, async (tx) => {
        await actAs(tx, found.held, "setLabourRates");
        await tx.client.query(
          `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            siteId,
            input.target.kind,
            input.target.kind === "person" ? input.target.person_id : null,
            input.rate,
            input.from,
          ],
        );
        return siteLabour(tx.client, siteId, found.site, found.held);
      });
    },

    async workOrder(personId, workOrderId) {
      return (
        (await labourOf(pool, personId, workOrderId)) ?? { error: "not_found" }
      );
    },

    async correct(personId, timeId, input) {
      const found = await pool.query<{
        site_id: string;
        work_order_id: string;
        time_id: string;
      }>(
        `SELECT c.site_id, c.work_order_id, c.time_id
         FROM work_order_time_cost c JOIN site s ON s.id = c.site_id
         WHERE c.id = $2 AND ${siteVisibleTo("$1")}`,
        [personId, input.replaces],
      );
      const cost = found.rows[0];
      if (!cost || cost.time_id !== timeId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, cost.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      if (!mayDo(held, "correctTimeCategory")) return { error: "role_refused" };
      return write(personId, async (tx) => {
        // The work order's lock keeps a correction apart from new time on it.
        await tx.client.query(
          "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
          [cost.work_order_id],
        );
        await actAs(tx, held, "correctTimeCategory");
        await tx.client.query(
          `INSERT INTO work_order_time_cost (time_id, kind, replaces_id, category_key, reason)
           VALUES ($1, 'corrected', $2, $3, $4)`,
          [timeId, input.replaces, input.category, input.reason],
        );
        const labour = await labourOf(tx.client, personId, cost.work_order_id);
        if (!labour) throw new Error("corrected work order does not read");
        return labour;
      });
    },

    async cost(personId, workOrderId) {
      const labour = await labourOf(pool, personId, workOrderId);
      if (!labour) return { error: "not_found" };
      const [otherRaw, stockRaw] = await Promise.all([
        otherCostRows(pool, [workOrderId]),
        workOrderStockPartRows(pool, [workOrderId]),
      ]);
      const other = otherCostLines(otherRaw);
      const partLines = stockRaw.map(({ work_order_id: _, ...line }) => line);
      const orderSite = (
        await pool.query<{ site_id: string }>(
          "SELECT site_id FROM work_order WHERE id = $1",
          [workOrderId],
        )
      ).rows[0]?.site_id;
      const held = orderSite
        ? await rolesOnWorkOrder(pool, personId, {
            id: workOrderId,
            site_id: orderSite,
          })
        : null;
      const purchases = await directPurchaseCostRows(
        pool,
        [workOrderId],
        !!held && mayDo(held, "readPurchases"),
      );
      return {
        ...workOrderCost(labour, {
          parts: sumPartsCost(purchases, partLines),
          services: sumDirectPurchaseCosts(purchases, "services"),
          other: otherCostKind(other),
        }),
        ...(purchases.length > 0 && { purchase_lines: purchases }),
        ...(partLines.length > 0 && { part_lines: partLines }),
      };
    },

    async otherCostCategories(personId, siteId) {
      if (!(await at(personId, siteId))) return { error: "not_found" };
      return readOtherCostCategories(pool, siteId);
    },

    async saveOtherCostCategories(personId, siteId, input) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, "editSites")) return { error: "role_refused" };
      return write(personId, async (tx) => {
        const row = await tx.client.query<{ id: string; version: number }>(
          `SELECT id, version FROM site_other_cost_setting
           WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [siteId],
        );
        const existing = row.rows[0];
        if ((existing?.version ?? 0) !== input.version)
          return { error: "other_cost_categories_changed" };
        const before = await readOtherCostCategories(tx.client, siteId);
        const saved = savedOtherCostCategories(
          before.categories,
          input.categories,
          {
            by: tx.actor,
            at: new Date().toISOString(),
            newKey: () => `c-${randomUUID().slice(0, 8)}`,
          },
        );
        if ("error" in saved) return saved;
        if (currentLocale() !== "en") {
          await forReader("en", async () => {
            const canonical = await readOtherCostCategories(tx.client, siteId);
            await setEditedStarterNames(
              tx,
              restoreUneditedNames(
                saved,
                before.categories,
                canonical.categories,
              ),
            );
          });
        }
        await actAs(tx, found.held, "editSites");
        const fields = { categories: JSON.stringify(saved) };
        if (existing)
          await updateRecord(
            tx,
            "site_other_cost_setting",
            existing.id,
            fields,
          );
        else
          await createRecord(tx, "site_other_cost_setting", {
            site_id: siteId,
            ...fields,
          });
        return readOtherCostCategories(tx.client, siteId);
      });
    },

    async otherCosts(personId, workOrderId) {
      return (
        (await otherCostsOf(pool, personId, workOrderId)) ?? {
          error: "not_found",
        }
      );
    },

    async addOtherCost(personId, workOrderId, input) {
      return write(personId, async (tx) => {
        const result = await applyOtherCost(tx, personId, {
          ...input,
          work_order_id: workOrderId,
        });
        if (result)
          return { error: result === "wrong_site" ? "not_found" : result };
        const view = await otherCostsOf(tx.client, personId, workOrderId);
        if (!view) throw new Error("other cost's work order does not read");
        return view;
      });
    },

    async correctOtherCost(personId, lineId, input) {
      const found = await pool.query<{
        site_id: string;
        work_order_id: string;
      }>(
        `SELECT c.site_id, c.work_order_id
         FROM work_order_other_cost c JOIN site s ON s.id = c.site_id
         WHERE c.id = $2 AND c.kind = 'added' AND ${siteVisibleTo("$1")}`,
        [personId, lineId],
      );
      const line = found.rows[0];
      if (!line) return { error: "not_found" };
      const held = await rolesAt(pool, personId, line.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      if (!mayDo(held, "correctOtherCost")) return { error: "role_refused" };
      return write(personId, async (tx) => {
        const order = await tx.client.query<{ status: WorkOrderStatus }>(
          "SELECT status FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
          [line.work_order_id],
        );
        if (isLocked(order.rows[0]?.status ?? "closed"))
          return { error: "work_order_locked" };
        // The row the Supervisor saw must still be the line's newest.
        const current = otherCostLines(
          await otherCostRows(tx.client, [line.work_order_id]),
        ).find((l) => l.id === lineId);
        if (current?.cost_id !== input.replaces)
          return { error: "other_cost_changed" };
        await actAs(tx, held, "correctOtherCost", {
          siteId: line.site_id,
          madeAt: null,
        });
        await tx.client.query(
          `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind, replaces_id,
             description, amount, category_key, receipt_media_id, reason)
           VALUES ($1, $2, $3, 'corrected', $4, $5, $6, $7, $8, $9)`,
          [
            randomUUID(),
            line.site_id,
            line.work_order_id,
            input.replaces,
            input.description,
            input.amount,
            input.category_key,
            input.receipt_media_id,
            input.reason,
          ],
        );
        const view = await otherCostsOf(
          tx.client,
          personId,
          line.work_order_id,
        );
        if (!view) throw new Error("corrected work order does not read");
        return view;
      });
    },

    async assetCost(personId, assetId, period) {
      const siteId = await assetSite(personId, assetId);
      if (!siteId) return { error: "not_found" };
      const [workOrderIds, checkpointParts, directRows] = await Promise.all([
        assetTreeWorkOrders(pool, assetId),
        assetTreeCheckpointStockPartRows(pool, assetId),
        assetTreeDirectStockPartRows(pool, assetId),
      ]);
      return periodCost(personId, siteId, workOrderIds, period, {
        checkpointParts,
        directParts: directRows.map((row) => row.line),
      });
    },

    async assetCostLines(personId, assetId, period, query, size) {
      const siteId = await assetSite(personId, assetId);
      const found = siteId ? await at(personId, siteId) : null;
      if (!siteId || !found) return { error: "not_found" };
      const setting = await readLabourSetting(pool, siteId);
      const access = labourAccess(
        { roles: heldList(found.held) },
        setting.labour_cost_open,
      );
      const children = await pool.query<{ id: string }>(
        `SELECT id FROM asset WHERE parent_id = $1 AND deleted_at IS NULL AND undone_at IS NULL
         ORDER BY name, id`,
        [assetId],
      );
      const orders = await periodWorkOrders(
        pool,
        assetId,
        period,
        found.site.time_zone,
        access.cost,
      );
      const ids = orders.map((o) => o.id);
      const [
        timeRows,
        holdRows,
        costRowsRead,
        otherRows,
        purchaseRows,
        stockRows,
        checkpointRows,
        directRows,
      ] = await Promise.all([
        access.cost ? timeOf(pool, ids) : [],
        access.cost ? holdsOf(pool, ids) : [],
        access.cost ? costRows(pool, ids) : [],
        otherCostRows(pool, ids),
        directPurchaseCostRows(pool, ids, mayDo(found.held, "readPurchases")),
        workOrderStockPartRows(pool, ids),
        assetTreeCheckpointStockPartRows(pool, assetId),
        assetTreeDirectStockPartRows(pool, assetId),
      ]);
      const people = await pool.query<{ id: string; name: string }>(
        "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
        [[...new Set(timeRows.map((t) => t.person_id))]],
      );
      const names = new Map(people.rows.map((p) => [p.id, p.name]));
      const times = byOrder(timeRows);
      const holds = byOrder(holdRows);
      const costs = byOrder(costRowsRead);
      const other = byOrder(otherRows);
      const purchases = byOrder(purchaseRows);
      const stock = byOrder(stockRows);
      const now = new Date().toISOString();
      const emptyLabour: WorkOrderLabour = {
        currency: found.site.currency,
        lines: [],
        total_ms: 0,
        ...(access.cost ? { total_cost: "0.00" } : {}),
        excludes_labour: !access.cost,
      };
      const checkpointGroups = new Map<
        string,
        {
          id: string;
          code: string;
          asset_id: string;
          scope: string;
          lines: StockPartCostLine[];
        }
      >();
      for (const row of checkpointRows) {
        const key = `${row.work_order_id}:${row.scope}`;
        const existing = checkpointGroups.get(key);
        if (existing) existing.lines.push(row.line);
        else
          checkpointGroups.set(key, {
            id: row.work_order_id,
            code: row.code,
            asset_id: row.asset_id,
            scope: row.scope,
            lines: [row.line],
          });
      }
      const directByAsset = new Map<
        string,
        { asset_id: string; scope: string; lines: StockPartCostLine[] }
      >();
      for (const row of directRows) {
        const existing = directByAsset.get(row.asset_id);
        if (existing) existing.lines.push(row.line);
        else
          directByAsset.set(row.asset_id, {
            asset_id: row.asset_id,
            scope: row.scope,
            lines: [row.line],
          });
      }
      return assetCostLines({
        timeZone: found.site.time_zone,
        ...period,
        access,
        scopes: [assetId, ...children.rows.map((c) => c.id)],
        workOrders: [
          ...orders.map((o) => ({
            ...o,
            labour: workOrderLabour({
              sheet: timeSheet(
                times.get(o.id) ?? [],
                holds.get(o.id) ?? [],
                now,
              ),
              costs: costs.get(o.id) ?? [],
              categories: setting.categories,
              names,
              currency: found.site.currency,
              access,
            }),
            other: otherCostLines(other.get(o.id) ?? []),
            purchases: purchases.get(o.id) ?? [],
            stockParts: (stock.get(o.id) ?? []).map(
              ({ work_order_id: _, ...line }) => line,
            ),
          })),
          ...[...checkpointGroups.values()].map((cp) => ({
            id: cp.id,
            code: cp.code,
            asset_id: cp.asset_id,
            scope: cp.scope,
            checkpoint: true,
            labour: emptyLabour,
            other: [] as OtherCostLine[],
            purchases: [],
            stockParts: cp.lines,
          })),
        ],
        directParts: [...directByAsset.values()],
        query,
        size,
      });
    },

    async locationCost(personId, locationId, period) {
      const found = await pool.query<{ site_id: string }>(
        `SELECT l.site_id FROM location l JOIN site s ON s.id = l.site_id
         WHERE l.id = $2 AND l.deleted_at IS NULL AND l.undone_at IS NULL AND ${siteVisibleTo("$1")}`,
        [personId, locationId],
      );
      const place = found.rows[0];
      if (!place) return { error: "not_found" };
      const [workOrderIds, checkpointParts, directParts] = await Promise.all([
        locationTreeWorkOrders(pool, locationId),
        locationTreeCheckpointStockPartRows(pool, locationId),
        locationTreeDirectStockPartRows(pool, locationId),
      ]);
      return periodCost(personId, place.site_id, workOrderIds, period, {
        excludeCheckpoints: true,
        checkpointParts,
        directParts,
      });
    },

    async timeSheetCsv(personId, siteId, query) {
      const found = await timeSheetExporter(pool, personId, siteId);
      if ("error" in found) return found;
      const rows = await timeSheetRows(
        pool,
        siteId,
        found.site,
        found.held,
        query,
        query.person === null ? null : [query.person],
      );
      return timeSheetCsv(found.site, found.held, rows);
    },

    async timeSheetPeople(personId, siteId, period) {
      const found = await timeSheetExporter(pool, personId, siteId);
      if ("error" in found) return found;
      const rows = await timeSheetRows(
        pool,
        siteId,
        found.site,
        found.held,
        period,
        null,
      );
      return timeSheetPeople(pool, siteId, found.held, rows);
    },
  };
}

/** Rule 9: Managers and Admins; opening labour cost doesn't extend it. */
export async function timeSheetExporter(
  db: Db,
  personId: string,
  siteId: string,
): Promise<
  | { site: SiteRow; held: HeldRoles }
  | { error: "not_found" }
  | { error: "role_refused" }
> {
  const site = await visibleSite(db, personId, siteId);
  if (!site) return { error: "not_found" };
  const held = await rolesAt(db, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, "seeLabourCost")) return { error: "role_refused" };
  return { site, held };
}

/**
 * Everyone with current access to the site, plus whoever has rows in the
 * period without it, each with their rows; the sum is the total (#416).
 */
async function timeSheetPeople(
  db: Db,
  siteId: string,
  held: HeldRoles,
  rows: readonly TimeSheetRow[],
): Promise<TimeSheetPeople> {
  const entries = new Map<string, number>();
  for (const row of rows)
    entries.set(row.line.person_id, (entries.get(row.line.person_id) ?? 0) + 1);
  // Current access as the rest of Hum reads it: a company role or roles at
  // the site (heldAt), or a contractor guest's standing grant.
  const found = await db.query<{
    person_id: string;
    name: string;
    guest_login: boolean;
    site_guest: boolean;
    email: string | null;
  }>(
    `SELECT p.id AS person_id, p.name, l.kind = 'guest' AS guest_login,
            hum_site_guest(s.id, p.id::text) AS site_guest, l.email
     FROM site s
     JOIN person p ON p.organisation_id = s.organisation_id AND p.deleted_at IS NULL
     LEFT JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
     WHERE s.id = $1 AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     ORDER BY p.name, p.id`,
    [siteId],
  );
  const recorded = await rolesOf(
    db,
    found.rows.map((row) => row.person_id),
  );
  const listed = found.rows.flatMap((row) => {
    const person = recorded.get(row.person_id);
    const roles = person ? heldList(heldAt(person, siteId)) : [];
    const current = row.site_guest || roles.length > 0;
    if (!current && !entries.has(row.person_id)) return [];
    const guest = row.site_guest || row.guest_login === true;
    return [
      {
        ...row,
        guest,
        roles: guest || !current ? [] : roles,
        access_ended: !current,
      },
    ];
  });
  const emails = mayManagePeople(held);
  const any = await db.query(
    `SELECT 1 FROM work_order_time t
     JOIN work_order w ON w.id = t.work_order_id AND w.deleted_at IS NULL
     WHERE t.site_id = $1 AND t.kind IN ('stop', 'manual') LIMIT 1`,
    [siteId],
  );
  return {
    people: listed.map((row) => ({
      person_id: row.person_id,
      name: row.name,
      guest: row.guest,
      roles: inRoleOrder(row.roles),
      access_ended: row.access_ended,
      entries: entries.get(row.person_id) ?? 0,
      ...(emails ? { email: row.email } : {}),
    })),
    total: rows.length,
    any_entries: any.rows.length > 0,
  };
}

export interface TimeSheetRow {
  code: string;
  title: string;
  line: LabourLine;
}

/**
 * The time sheet's rows: one per finished stretch of time that started in
 * the period, as recorded (rule 9), for `people` or, when null, everyone.
 * The CSV and its count both read these.
 */
export async function timeSheetRows(
  db: Db,
  siteId: string,
  site: SiteRow,
  held: HeldRoles,
  query: CostPeriod,
  people: readonly string[] | null,
): Promise<TimeSheetRow[]> {
  const zone = site.time_zone;
  const access = labourAccess({ roles: heldList(held) }, false);
  const setting = await readLabourSetting(db, siteId);
  const orders = await db.query<{ id: string; code: string; title: string }>(
    `SELECT w.id, w.code, w.title FROM work_order w
     WHERE w.site_id = $1 AND w.deleted_at IS NULL AND EXISTS (
       SELECT 1 FROM work_order_time t
       WHERE t.work_order_id = w.id AND t.started_at IS NOT NULL
         AND t.started_at >= ($2::date::timestamp AT TIME ZONE $4)
         AND t.started_at < (($3::date + 1)::timestamp AT TIME ZONE $4))
     ORDER BY w.code`,
    [siteId, query.from, query.to, zone],
  );
  const titled = await withTitleBy(db, orders.rows, (w) => w.id);
  const now = new Date().toISOString();
  const selected = people === null ? null : new Set(people);
  const rows: TimeSheetRow[] = [];
  for (const order of titled) {
    const sheet = timeSheet(
      await timeOf(db, order.id),
      await holdsOf(db, order.id),
      now,
    );
    const names = await db.query<{ id: string; name: string }>(
      "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
      [sheet.people.map((p) => p.person_id)],
    );
    const labour = workOrderLabour({
      sheet,
      costs: await costRows(db, order.id),
      names: new Map(names.rows.map((p) => [p.id, p.name])),
      categories: setting.categories,
      currency: site.currency,
      access,
    });
    for (const line of labour.lines) {
      if (line.ended_at === null) continue;
      const day = dayIn(zone, new Date(line.started_at));
      if (day < query.from || day > query.to) continue;
      if (selected !== null && !selected.has(line.person_id)) continue;
      rows.push({
        code: order.code,
        title: creditedWords(order.title, order.title_by),
        line,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.line.person_name.localeCompare(b.line.person_name) ||
      a.line.person_id.localeCompare(b.line.person_id) ||
      Date.parse(a.line.started_at) - Date.parse(b.line.started_at),
  );
}

/**
 * The time sheet as CSV, with category, hours, rate, multiplier and cost as
 * recorded (rule 9). The No rate column is the Admin's only (DESIGN.md, #411).
 */
export function timeSheetCsv(
  site: SiteRow,
  held: HeldRoles,
  rows: readonly TimeSheetRow[],
): string {
  const zone = site.time_zone;
  const access = labourAccess({ roles: heldList(held) }, false);
  const clock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const header = [
    t("server.labour.timeSheet.person"),
    t("server.labour.timeSheet.workOrder"),
    t("server.labour.timeSheet.title"),
    t("server.labour.timeSheet.started", { timeZone: zone }),
    t("server.labour.timeSheet.ended", { timeZone: zone }),
    t("server.labour.timeSheet.category"),
    t("server.labour.timeSheet.hours"),
    t("server.labour.timeSheet.rate", { currency: site.currency }),
    t("server.labour.timeSheet.multiplier"),
    t("server.labour.timeSheet.cost", { currency: site.currency }),
    ...(access.no_rate ? [t("server.labour.timeSheet.noRate")] : []),
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const { code, title, line } of rows)
    lines.push(
      [
        line.person_name,
        code,
        title,
        clock.format(new Date(line.started_at)),
        clock.format(new Date(line.ended_at ?? line.started_at)),
        line.category?.name ?? "",
        (line.ms / 3_600_000).toFixed(2),
        line.rate ?? "",
        line.category?.multiplier ?? "",
        line.cost ?? "",
        ...(access.no_rate
          ? [
              line.no_rate
                ? t("server.labour.timeSheet.yes")
                : t("server.labour.timeSheet.no"),
            ]
          : []),
      ]
        .map((v) => csvCell(v))
        .join(","),
    );
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
