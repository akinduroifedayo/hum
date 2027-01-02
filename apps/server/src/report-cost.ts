import { createHmac } from "node:crypto";
import { t } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  addDays,
  type BacklogPlace,
  type CostAccess,
  dayIn,
  isReportCostChart,
  type LabourAccess,
  type LabourSetting,
  type LabourView,
  labourAccess,
  labourViewOf,
  type OtherCostLine,
  otherCostLines,
  type ReportCostResult,
  type ReportDates,
  type ReportResult,
  reportPeriodGap,
  seesMoreLabour,
  siteToday,
  timeSheet,
  type WorkType,
  workOrderLabour,
  workOrderStatusLabels,
} from "@hum/session";
import type { CostJob, CostPageAnswer } from "@hum/session/cost-page";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
  withoutMissingRates,
} from "@hum/session/report-cost";
import {
  DEFAULT_REPORT_COMPARISON,
  type ReportEffectivePeriod,
  type ReportPeriod,
  resolveReportDates,
} from "@hum/session/report-period";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, heldList } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { directPurchaseCostRows } from "./direct-purchases.ts";
import {
  byOrder,
  costRows,
  readLabourSetting,
  type SiteRow,
} from "./labour.ts";
import { otherCostRows } from "./other-cost.ts";
import { siteStockPartRows } from "./part-cost.ts";
import { pmShared } from "./pms.ts";
import { siteHistory } from "./report-reliability.ts";
import { installKey } from "./requests.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

const { readablePmSite } = pmShared;
const NOT_FOUND = { error: "not_found" } as const;

export type MaintenanceCostReader = ReturnType<
  typeof createMaintenanceCostReader
>;

/** One site as one person may read it now. */
interface Reading {
  db: PoolClient;
  siteId: string;
  site: SiteRow & { cost_target: string | null };
  held: HeldRoles;
  setting: LabourSetting;
  access: LabourAccess;
}

type Charge = Pick<
  MaintenanceCostPosting,
  "work_order" | "assets" | "locations" | "cost_centre"
>;

/** Names a charge's currency only when it isn't the site's own. */
type InCurrency = (
  currency: string,
) => Pick<MaintenanceCostPosting, "currency">;

interface PlaceRow extends BacklogPlace {
  parent_id: string | null;
  deleted_at: Date | null;
}
type AssetRow = PlaceRow & { location_id: string | null };
type LocationRow = PlaceRow & { name_message_key: string | null };

const definition = (labour: boolean) =>
  labour
    ? t("server.cost.definition")
    : t("server.cost.definitionExcludingLabour");

/** A record and what it rolls up to, topmost first; a removed one rolls up no further. */
function pathTo(
  rows: ReadonlyMap<string, PlaceRow>,
  id: string | null,
): BacklogPlace[] {
  const path: BacklogPlace[] = [];
  for (let next = id; next !== null; ) {
    const row = rows.get(next);
    if (!row || path.some((place) => place.id === row.id)) break;
    path.unshift({ id: row.id, code: row.code, name: row.name });
    next = row.deleted_at === null ? row.parent_id : null;
  }
  return path;
}

async function placesAt({ db, siteId }: Reading) {
  const assets = await db.query<AssetRow>(
    `SELECT id, code, name, parent_id, location_id, deleted_at
     FROM asset WHERE site_id = $1`,
    [siteId],
  );
  const locations = await db.query<LocationRow>(
    `SELECT id, code, name, name_message_key, parent_id, deleted_at
     FROM location WHERE site_id = $1`,
    [siteId],
  );
  const assetsById = new Map(assets.rows.map((row) => [row.id, row]));
  const locationsById = new Map(
    locations.rows.map((row) => [
      row.id,
      { ...row, name: recordText(row.name_message_key, row.name) },
    ]),
  );
  return (assetId: string | null, locationId: string | null) => ({
    assets: pathTo(assetsById, assetId),
    locations: pathTo(
      locationsById,
      (assetId === null ? null : assetsById.get(assetId)?.location_id) ??
        locationId,
    ),
  });
}

interface CurrencyHistory {
  changed: boolean;
  at: (instant: string) => string;
}

/**
 * The site's currency at an instant. An Admin may change it, and time and
 * other cost name no currency of their own: each stays in the one the site
 * had when its money was set, whenever it reached Hum.
 */
async function currencyHistory({
  db,
  siteId,
  site,
}: Reading): Promise<CurrencyHistory> {
  const { rows } = await db.query<{
    at: Date;
    before: string | null;
    after: string;
  }>(
    `SELECT created_at AS at, before_value ->> 'currency' AS before,
            after_value ->> 'currency' AS after
     FROM audit_entry
     WHERE table_name = 'site' AND record_id = $1 AND action <> 'create'
       AND before_value ->> 'currency' <> after_value ->> 'currency'
     ORDER BY id`,
    [siteId],
  );
  return {
    changed: rows.length > 0,
    at: (instant) => {
      const when = Date.parse(instant);
      const last = rows.findLast((row) => row.at.getTime() <= when);
      return last?.after ?? rows[0]?.before ?? site.currency;
    },
  };
}

/**
 * When the rate behind each start or hand-added stretch was typed, so its cost
 * keeps the currency the site had then, however much later the work was done.
 * Work with no rate has only its own time. Matches `hum_labour_rate_at`.
 */
async function ratesSetAt(
  { db, site }: Reading,
  orders: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await db.query<{ time_id: string; at: Date }>(
    `SELECT c.time_id, coalesce(r.created_at, c.worked_at) AS at
     FROM work_order_time_cost c
     LEFT JOIN LATERAL (
       SELECT l.created_at FROM labour_rate l
       WHERE l.site_id = c.site_id
         AND CASE WHEN c.rate_source IN ('person', 'guest')
               THEN l.kind = 'person' AND l.person_id = c.person_id
               ELSE l.kind = c.rate_source END
         AND l.effective_from <= (c.worked_at AT TIME ZONE $2::text)::date
         AND l.created_at <= c.created_at
       ORDER BY l.effective_from DESC, l.sync_seq DESC LIMIT 1) r ON true
     WHERE c.work_order_id = ANY($1::uuid[])
       AND c.kind = 'recorded' AND c.rate_source IS NOT NULL`,
    [orders, site.time_zone],
  );
  return new Map(rows.map((row) => [row.time_id, row.at.toISOString()]));
}

/**
 * When an other cost's amount was typed: when it was spent, or when a
 * correction changed it. One that keeps the amount keeps its currency.
 */
function amountTypedAt({
  amount,
  corrections,
  recorded_at,
}: OtherCostLine): string {
  const typed = corrections.findLast(
    ({ was }, index) =>
      was.amount !== (corrections[index + 1]?.was.amount ?? amount),
  );
  return typed?.at ?? recorded_at;
}

/** The currency each receipt's purchase was priced in. */
async function receiptCurrencies(
  db: PoolClient,
  receipts: readonly string[],
): Promise<Map<string, string>> {
  if (receipts.length === 0) return new Map();
  const { rows } = await db.query<{ id: string; currency: string }>(
    `SELECT r.id, t.currency
     FROM purchase_receipt r
     LEFT JOIN purchase_order o ON o.site_id = r.site_id AND o.id = r.order_id
     LEFT JOIN purchase_order_allocation a
       ON a.site_id = r.site_id AND a.id = r.allocation_id
     JOIN purchase_terms t
       ON t.site_id = r.site_id AND t.id = coalesce(o.terms_id, a.terms_id)
     WHERE r.id = ANY($1::uuid[])`,
    [receipts],
  );
  return new Map(rows.map(({ id, currency }) => [id, currency]));
}

/** Live work orders with a charge in the range, or named by its stock movements. */
async function ordersWithin(
  { db, siteId, site, access }: Reading,
  range: { from: string; to: string },
  named: readonly string[],
) {
  const { rows } = await db.query<{
    id: string;
    code: string;
    work_type: WorkType;
    asset_id: string | null;
    location_id: string | null;
  }>(
    `WITH bounds AS (
       SELECT $2::date::timestamp AT TIME ZONE $4::text AS lo,
              ($3::date + 1)::timestamp AT TIME ZONE $4::text AS hi)
     SELECT w.id, w.code, w.work_type, w.asset_id, w.location_id
     FROM work_order w, bounds
     WHERE w.site_id = $1 AND w.deleted_at IS NULL
       AND (w.id = ANY($5::uuid[])
         OR ($6::boolean AND EXISTS (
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
                AND r.created_at >= bounds.lo AND r.created_at < bounds.hi))
     ORDER BY w.id`,
    [siteId, range.from, range.to, site.time_zone, named, access.cost],
  );
  return rows;
}

async function labourPostings(
  reading: Reading,
  charges: ReadonlyMap<string, Charge>,
  currency: CurrencyHistory,
  inCurrency: InCurrency,
  now: string,
  hours: boolean,
): Promise<MaintenanceCostPosting[]> {
  const { db, site, setting, access } = reading;
  if (!access.cost) return [];
  const ids = [...charges.keys()];
  const priced = currency.changed
    ? await ratesSetAt(reading, ids)
    : new Map<string, string>();
  const timeRows = await timeOf(db, ids);
  const times = byOrder(timeRows);
  const holds = byOrder(await holdsOf(db, ids));
  const costs = byOrder(await costRows(db, ids));
  const people = await db.query<{ id: string; name: string }>(
    "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
    [[...new Set(timeRows.map((row) => row.person_id))]],
  );
  const names = new Map(people.rows.map(({ id, name }) => [id, name]));
  return [...charges].flatMap(([id, charge]) => {
    const sheet = timeSheet(times.get(id) ?? [], holds.get(id) ?? [], now);
    const own = costs.get(id) ?? [];
    // A stretch is priced by its start, whichever mark that is now.
    const startOf = new Map(
      sheet.people.flatMap(({ person_id, intervals }) =>
        intervals.map(({ started_at, start_id }) => [
          `${person_id}:${started_at}`,
          start_id,
        ]),
      ),
    );
    return workOrderLabour({
      sheet,
      costs: own,
      names,
      categories: setting.categories,
      currency: site.currency,
      // The Cost page must know which work had no rate to keep it from
      // someone who may not: as a charge of nothing, it would tell them.
      access: hours ? { ...access, no_rate: true } : access,
    }).lines.flatMap((line): MaintenanceCostPosting[] => {
      if (line.ended_at === null) return [];
      const no_cost = line.cost == null || line.no_rate === true;
      if (hours && no_cost && !access.no_rate) return [];
      const start = startOf.get(`${line.person_id}:${line.started_at}`);
      return [
        {
          ...charge,
          id: line.time_id ?? `${id}:${line.person_id}:${line.started_at}`,
          source: "time",
          kind: "labour",
          at: line.started_at,
          amount: line.cost ?? "0.00",
          ...inCurrency(
            currency.at((start && priced.get(start)) ?? line.started_at),
          ),
          no_cost,
          ...(hours && access.no_rate && { worked_ms: line.ms }),
          name: line.person_name,
        },
      ];
    });
  });
}

async function postingsWithin(
  reading: Reading,
  range: { from: string; to: string },
  now: string,
  hours = false,
): Promise<MaintenanceCostPosting[]> {
  const { db, siteId, site } = reading;
  const placed = await placesAt(reading);
  const stock = await siteStockPartRows(db, siteId, range, site.time_zone);
  const orders = await ordersWithin(
    reading,
    range,
    stock.flatMap(({ work_order_id: id }) => (id === null ? [] : [id])),
  );
  const charges = new Map<string, Charge>(
    orders.map(({ id, code, work_type, asset_id, location_id }) => [
      id,
      {
        work_order: { id, code, work_type },
        ...placed(asset_id, location_id),
        cost_centre: null,
      },
    ]),
  );
  const chargeOf = (id: string): Charge => {
    const charge = charges.get(id);
    if (!charge) throw new Error(`cost names a missing work order: ${id}`);
    return charge;
  };
  const ids = [...charges.keys()];
  const purchases = await directPurchaseCostRows(db, ids);
  const otherRows = await otherCostRows(db, ids);
  const history = await currencyHistory(reading);
  const inCurrency: InCurrency = (currency) =>
    currency === site.currency ? {} : { currency };
  const priced = await receiptCurrencies(
    db,
    purchases.map(({ id }) => id),
  );
  const within = ({ at }: MaintenanceCostPosting) => {
    const day = dayIn(site.time_zone, new Date(at));
    return day >= range.from && day <= range.to;
  };
  return [
    ...(await labourPostings(
      reading,
      charges,
      history,
      inCurrency,
      now,
      hours,
    )),
    ...purchases.map(
      (line): MaintenanceCostPosting => ({
        ...chargeOf(line.work_order_id),
        id: line.id,
        source: "purchase",
        kind: line.kind,
        at: line.recorded_at,
        amount: line.amount,
        ...inCurrency(priced.get(line.id) ?? site.currency),
        no_cost: false,
        name: line.name,
      }),
    ),
    ...otherCostLines(otherRows).map(
      (line): MaintenanceCostPosting => ({
        ...chargeOf(line.work_order_id),
        id: line.id,
        source: "other_cost",
        kind: "other",
        at: line.recorded_at,
        amount: line.amount,
        ...inCurrency(history.at(amountTypedAt(line))),
        no_cost: false,
        name: line.description,
      }),
    ),
    ...stock.map(
      ({
        line,
        currency,
        no_cost,
        work_order_id,
        asset_id,
        cost_centre,
      }): MaintenanceCostPosting => {
        const order = work_order_id === null ? null : chargeOf(work_order_id);
        return {
          ...(order && asset_id === null ? order : placed(asset_id, null)),
          work_order: order?.work_order ?? null,
          cost_centre,
          id: line.id,
          source: "stock",
          kind: "parts",
          at: line.recorded_at,
          amount: line.amount,
          ...inCurrency(currency),
          no_cost,
          name: line.name,
        };
      },
    ),
  ]
    .filter(within)
    .sort(
      (a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1),
    );
}

/** Whether the person reads the site now, and what of its labour they may see. */
async function accessNow(
  db: Pool | PoolClient,
  person: string,
  siteId: string,
): Promise<Pick<Reading, "held" | "setting" | "access"> | null> {
  const held = await readablePmSite(db, person, siteId);
  if (!held) return null;
  const setting = await readLabourSetting(db, siteId);
  return {
    held,
    setting,
    access: labourAccess({ roles: heldList(held) }, setting.labour_cost_open),
  };
}

/**
 * The mark of the access someone reads a site's cost with. It is made of
 * versions that only go up, so access taken away and given back between two
 * questions still gives another mark. The site's labour setting counts only
 * for someone it can change anything for. Sealed, so it tells nothing else.
 */
async function accessStamp(
  db: PoolClient,
  person: string,
  siteId: string,
  held: HeldRoles,
): Promise<string> {
  const roles = heldList(held);
  const bySetting =
    labourAccess({ roles }, true).cost !== labourAccess({ roles }, false).cost;
  const { rows } = await db.query<{ made_of: string }>(
    `SELECT jsonb_build_array(
              p.id, s.id, p.access_generation,
              p.field_versions -> 'company_role',
              p.field_versions -> 'access_ended_at',
              p.field_versions -> 'deleted_at',
              s.field_versions -> 'deleted_at',
              m.id, m.field_versions -> 'roles', m.field_versions -> 'deleted_at',
              l.id, l.field_versions -> 'labour_cost_open')::text AS made_of
     FROM person p CROSS JOIN site s
     LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = p.id::text
       AND m.deleted_at IS NULL
     LEFT JOIN site_labour_setting l ON $3 AND l.site_id = s.id
       AND l.deleted_at IS NULL
     WHERE p.id = $1 AND s.id = $2`,
    [person, siteId, bySetting],
  );
  return (
    createHmac("sha256", await installKey(db))
      // i18n-ignore: domain separator for the derived mark
      .update(`cost-access:v1:${rows[0]?.made_of}`)
      .digest("hex")
      .slice(0, 32)
  );
}

function seenWith(
  { cost, no_rate }: Pick<LabourAccess, "cost" | "no_rate">,
  kept: MaintenanceCost,
): MaintenanceCost {
  if (kept.excludes_labour) return kept;
  if (!cost)
    return { ...withoutLabourCost(kept), definition: definition(false) };
  return no_rate ? kept : withoutMissingRates(kept);
}

/** The jobs behind these charges, each title in the words its reader gets. */
async function jobsBehind(
  { db, siteId }: Reading,
  costs: readonly (MaintenanceCost | null)[],
): Promise<CostJob[]> {
  const ids = new Set(
    costs.flatMap((cost) =>
      (cost?.postings ?? []).flatMap(({ work_order }) => work_order?.id ?? []),
    ),
  );
  const { rows } = await db.query<CostJob>(
    `SELECT id, code, title FROM work_order
     WHERE site_id = $1 AND id = ANY($2::uuid[]) AND undone_at IS NULL
     ORDER BY id`,
    [siteId, [...ids]],
  );
  return withTitleBy(db, rows, ({ id }) => id);
}

/** Whether something made with the `kept` view shows more than the person may see now. */
export async function withholdsLabour(
  db: Pool | PoolClient,
  person: string,
  siteId: string,
  kept: LabourView | null,
): Promise<boolean> {
  if (kept === null) return false;
  const may = await accessNow(db, person, siteId);
  return !may || seesMoreLabour(kept, labourViewOf(may.access));
}

/** A kept cost chart as the person may see it now, and the earlier period it compares with. */
function costResultNow(
  access: Pick<LabourAccess, "cost" | "no_rate">,
  result: ReportCostResult,
): ReportCostResult {
  const { period } = result;
  const previous = period?.previous;
  return {
    ...result,
    cost: seenWith(access, result.cost),
    ...(period &&
      previous?.source === "maintenance_cost" && {
        period: { ...period, previous: costResultNow(access, previous) },
      }),
  };
}

// i18n-ignore: matched in a kept result, never shown
const OLD_BACKLOG_STATUS = /(?<=^Backlog counts )Approved(?= and Planned)/;

/** A Backlog chart kept before its status `Approved` was named `To plan` (#1453) explains itself with today's name. */
function backlogWordsNow<R extends ReportResult>(result: R): R {
  if (result.source !== "backlog") return result;
  const { backlog, period } = result;
  return {
    ...result,
    backlog: {
      ...backlog,
      definition: backlog.definition.replace(
        OLD_BACKLOG_STATUS,
        workOrderStatusLabels.approved,
      ),
    },
    ...(period?.previous && {
      period: { ...period, previous: backlogWordsNow(period.previous) },
    }),
  };
}

/**
 * Kept report results as the person may see them now, with the labour view used
 * (null without a cost chart); null once they can't read the site.
 */
export async function reportResultsNow(
  db: Pool | PoolClient,
  person: string,
  siteId: string,
  results: ReportResult[],
): Promise<{ results: ReportResult[]; labour: LabourView | null } | null> {
  if (!results.some(({ chart }) => isReportCostChart(chart)))
    return { results: results.map(backlogWordsNow), labour: null };
  const may = await accessNow(db, person, siteId);
  return (
    may && {
      results: results.map((result) =>
        result.source === "maintenance_cost"
          ? costResultNow(may.access, result)
          : backlogWordsNow(result),
      ),
      labour: labourViewOf(may.access),
    }
  );
}

/** A site's maintenance cost for reports, each read with the reader's access now. */
export function createMaintenanceCostReader({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  /** Does `work` for someone who may read the site's cost, all at one moment. */
  async function allowed<T>(
    person: string,
    siteId: string,
    work: (
      db: PoolClient,
      may: NonNullable<Awaited<ReturnType<typeof accessNow>>>,
    ) => Promise<T>,
  ): Promise<T | typeof NOT_FOUND> {
    const db = await pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const may = await accessNow(db, person, siteId);
      return may ? await work(db, may) : NOT_FOUND;
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }

  const reading = <T>(
    person: string,
    siteId: string,
    work: (reading: Reading) => Promise<T>,
  ): Promise<T | typeof NOT_FOUND> =>
    allowed(person, siteId, async (db, may) => {
      const found = await db.query<Reading["site"]>(
        `SELECT currency, time_zone, cost_target_monthly::text AS cost_target
         FROM site WHERE id = $1`,
        [siteId],
      );
      const site = found.rows[0];
      if (!site) return NOT_FOUND;
      return work({ db, siteId, site, ...may });
    });

  return {
    /** Refuses only a range that starts after the site's today. */
    read: (
      person: string,
      siteId: string,
      dates: ReportDates,
    ): Promise<
      | MaintenanceCost
      | typeof NOT_FOUND
      | { error: "bad_request"; field: "dates"; problem: "after_today" }
    > =>
      reading(person, siteId, async (found) => {
        const { site, access } = found;
        const at = new Date(now());
        const today = siteToday(at, site.time_zone);
        const range =
          dates.kind === "days"
            ? { from: addDays(today, 1 - dates.days), to: today }
            : { from: dates.from, to: dates.to };
        if (range.from > today)
          return {
            error: "bad_request" as const,
            field: "dates" as const,
            problem: "after_today" as const,
          };
        const as_of = at.toISOString();
        return seenWith(access, {
          site_id: siteId,
          as_of,
          definition: definition(access.cost),
          currency: site.currency,
          time_zone: site.time_zone,
          range: { ...range, today },
          excludes_labour: !access.cost,
          ...(access.cost && { monthly_target: site.cost_target }),
          ...(access.cost && access.no_rate && { states_missing_rates: true }),
          postings: await postingsWithin(found, range, as_of),
        });
      }),

    /** What the Cost page would be given now, or that it would be refused. */
    async costAccess(person: string, siteId: string): Promise<CostAccess> {
      const may = await allowed(person, siteId, async (db, now) => ({
        labour: labourViewOf(now.access),
        stamp: await accessStamp(db, person, siteId, now.held),
      }));
      return "error" in may ? "refused" : may;
    },

    /**
     * The Cost page: a period and the one before it, in one reading with one
     * view of labour. What the reader may not see leaves before anything is
     * named or counted. Only someone who may know which hours have no rate
     * ever gets the earlier period, and why goes by access alone. `stamped` takes the mark of the access it was given under.
     */
    costPage: (
      person: string,
      siteId: string,
      { period, compare }: { period: ReportPeriod; compare: boolean },
      stamped?: (stamp: string) => void,
    ): Promise<
      | CostPageAnswer
      | typeof NOT_FOUND
      | { error: "bad_request"; field: "dates"; problem: "after_today" }
    > =>
      reading(
        person,
        siteId,
        async (
          found,
        ): Promise<
          | CostPageAnswer
          | { error: "bad_request"; field: "dates"; problem: "after_today" }
        > => {
          const { db, site, access } = found;
          stamped?.(await accessStamp(db, person, siteId, found.held));
          const at = new Date(now());
          const dates = resolveReportDates(
            {
              period,
              comparison: compare
                ? DEFAULT_REPORT_COMPARISON
                : { kind: "none" },
            },
            { time_zone: site.time_zone, now: at },
          );
          if (dates.state === "not_started")
            return {
              error: "bad_request",
              field: "dates",
              problem: "after_today",
            };
          const as_of = dates.as_of;
          const costOf = async (
            { from, to, end }: ReportEffectivePeriod,
            whole: boolean,
          ): Promise<MaintenanceCost> => {
            const postings = await postingsWithin(
              found,
              { from, to },
              as_of,
              true,
            );
            return seenWith(access, {
              site_id: siteId,
              as_of,
              definition: definition(access.cost),
              currency: site.currency,
              time_zone: site.time_zone,
              range: { from, to, today: siteToday(at, site.time_zone) },
              excludes_labour: !access.cost,
              ...(access.cost &&
                access.no_rate && { states_missing_rates: true }),
              postings: postings.filter(
                (row) => whole || Date.parse(row.at) < Date.parse(end),
              ),
            });
          };
          const current = await costOf(dates.current, true);
          const gap =
            dates.previous &&
            reportPeriodGap(
              dates.previous,
              (await siteHistory(db, siteId))?.recorded_from ?? null,
            );
          const withheld =
            dates.previous === null
              ? null
              : !access.cost
                ? "labour"
                : !access.no_rate
                  ? "rates"
                  : gap === "before_history" || gap === "incomplete_history"
                    ? "records"
                    : null;
          const previous =
            dates.previous && withheld === null
              ? await costOf(dates.previous, false)
              : null;
          return {
            dates: { current: dates.current, previous: dates.previous },
            current,
            previous,
            withheld,
            jobs: await jobsBehind(found, [current, previous]),
          };
        },
      ),

    /** A kept answer as this person may see it now; nothing withheld comes back. */
    recheck: (
      person: string,
      siteId: string,
      kept: MaintenanceCost,
    ): Promise<MaintenanceCost | typeof NOT_FOUND> =>
      reading(person, siteId, async ({ access }) => {
        if (kept.site_id !== siteId) return NOT_FOUND;
        return seenWith(access, kept);
      }),
  };
}
