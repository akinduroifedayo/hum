import { t } from "@hum/i18n/server";
import { pmDay, pmIsoDay, siteToday } from "@hum/session";
import {
  type ReliabilityMeasure,
  reliabilityPeriods,
} from "@hum/session/report-reliability";
import {
  backlogSiteReading,
  costSiteReading,
  pmSiteReading,
  reliabilitySiteReading,
  SITE_MEASURES,
  type SiteBreakdown,
  type SiteFigure,
  type SiteJob,
  type SiteMeasure,
  type SitePerformance,
  type SiteReading,
  siteFigureIdsOf,
} from "@hum/session/site-performance";
import { costTargetText } from "@hum/session/site-targets";
import type { Pool } from "pg";
import { withTitleBy } from "./agent-fields.ts";
import type { BacklogService } from "./backlog.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { pmShared } from "./pms.ts";
import {
  createMaintenanceCostReader,
  type MaintenanceCostReader,
} from "./report-cost.ts";
import {
  createReliabilityService,
  type ReliabilityService,
} from "./report-reliability.ts";
import { siteHistory } from "./site-history.ts";
import { readReliabilityTargets } from "./site-targets.ts";

const { readablePmSite } = pmShared;

/** Home starts at the last 30 days, today included. */
const DAYS = 30;
const NOT_FOUND = { error: "not_found" } as const;

/** The person can't read the site any more, so no part of it is answered. */
class SiteUnreadable extends Error {}

function answered<T extends object>(answer: T): Exclude<T, { error: string }> {
  if ("error" in answer) {
    if (answer.error === "not_found") throw new SiteUnreadable();
    throw new Error(`refused: ${String(answer.error)}`);
  }
  return answer as Exclude<T, { error: string }>;
}

export type SitePerformanceService = ReturnType<
  typeof createSitePerformanceService
>;

/** The six site measures together, each from the reader its report uses. Reads only. */
export function createSitePerformanceService({
  pool,
  backlog,
  pmCompliance,
  now = Date.now,
  reliability = createReliabilityService({
    pool,
    targets: readReliabilityTargets,
    now,
  }),
  maintenanceCost = createMaintenanceCostReader({ pool, now }),
}: {
  pool: Pool;
  backlog: Pick<BacklogService, "read" | "readClose">;
  pmCompliance: Pick<PmComplianceService, "summary" | "cycles">;
  now?: () => number;
  reliability?: Pick<ReliabilityService, "read">;
  maintenanceCost?: Pick<MaintenanceCostReader, "read" | "recheck">;
}) {
  async function mustRead(person: string, site: string) {
    if (!(await readablePmSite(pool, person, site))) throw new SiteUnreadable();
  }

  async function start(person: string, site: string) {
    await mustRead(person, site);
    const history = await siteHistory(pool, site);
    if (!history) throw new SiteUnreadable();
    const { time_zone, recorded_from } = history;
    const clock = new Date(now());
    const today = pmDay(siteToday(clock, time_zone));
    const range = { from: today - DAYS + 1, to: today };
    const periods = reliabilityPeriods(range, clock, time_zone);
    const { period, previous } = periods;
    const dates = { from: pmIsoDay(range.from), to: pmIsoDay(range.to) };

    let stopsRead: ReturnType<ReliabilityService["read"]> | undefined;
    const stops = async (measure: ReliabilityMeasure) => {
      stopsRead ??= reliability.read(person, site, dates);
      return reliabilitySiteReading(answered(await stopsRead), measure);
    };

    let costRead: ReturnType<MaintenanceCostReader["read"]> | undefined;
    const readCost = () => {
      costRead ??= maintenanceCost.read(person, site, {
        kind: "fixed",
        from: previous.from,
        to: period.to,
      });
      return costRead;
    };

    const sources: Record<
      SiteMeasure,
      (jobs: boolean) => Promise<SiteReading>
    > = {
      pm_compliance: async (jobs) =>
        pmSiteReading(
          answered(await pmCompliance.summary(person, site, dates)),
          jobs
            ? answered(await pmCompliance.cycles(person, site, dates)).cycles
            : [],
        ),
      time_to_repair: () => stops("time_to_repair"),
      time_between_stops: () => stops("time_between_stops"),
      downtime: () => stops("downtime"),
      backlog: async () => {
        const current = answered(await backlog.read(person, site, undefined));
        const before = answered(
          await backlog.readClose(person, site, {
            start: previous.starts_at,
            end: previous.ends_at,
          }),
        );
        return backlogSiteReading(
          current,
          before.state === "empty_period" ? null : before,
        );
      },
      cost: async () => {
        const kept = answered(await readCost());
        const cost = answered(
          await maintenanceCost.recheck(person, site, kept),
        );
        const monthlyTarget = cost.monthly_target ?? null;
        return costSiteReading({
          cost,
          periods,
          recorded_from,
          monthlyTarget,
          targetDefinition:
            monthlyTarget === null
              ? null
              : t("server.cost.target", {
                  value: costTargetText(monthlyTarget, cost.currency),
                }),
        });
      },
    };
    return {
      sources,
      readCost,
      scope: {
        site_id: site,
        as_of: clock.toISOString(),
        range: { from: period.from, to: period.to },
        comparison: { from: previous.from, to: previous.to },
      },
    };
  }

  async function jobsOf(
    site: string,
    ids: readonly string[],
  ): Promise<SiteJob[]> {
    const { rows } = await pool.query<SiteJob>(
      `SELECT id, code, title FROM work_order
       WHERE site_id = $1 AND id = ANY($2::uuid[]) AND undone_at IS NULL`,
      [site, ids],
    );
    const known = new Map(
      (await withTitleBy(pool, rows, (row) => row.id)).map((row) => [
        row.id,
        row,
      ]),
    );
    return ids.flatMap((id) => known.get(id) ?? []);
  }

  async function orNotFound<T>(
    work: () => Promise<T>,
  ): Promise<T | typeof NOT_FOUND> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof SiteUnreadable) return NOT_FOUND;
      throw err;
    }
  }

  return {
    /**
     * Every measure; one whose source fails is marked failed on its own. The
     * site and then labour cost are checked last, after every slower read.
     */
    read: (
      person: string,
      site: string,
    ): Promise<SitePerformance | typeof NOT_FOUND> =>
      orNotFound(async () => {
        const { sources, readCost, scope } = await start(person, site);
        const figuresOf = async (
          measure: SiteMeasure,
        ): Promise<SiteFigure[]> => {
          try {
            return (await sources[measure](false)).figures;
          } catch (err) {
            if (err instanceof SiteUnreadable) throw err;
            console.error(`site performance: ${measure} failed:`, err);
            return siteFigureIdsOf(measure).map((id) => ({
              id,
              state: "failed",
            }));
          }
        };
        const [others] = await Promise.all([
          Promise.all(
            SITE_MEASURES.filter((measure) => measure !== "cost").map(
              figuresOf,
            ),
          ),
          readCost().catch(() => undefined),
        ]);
        await mustRead(person, site);
        const cost = await figuresOf("cost");
        return { ...scope, figures: [...others.flat(), ...cost] };
      }),

    /**
     * One measure's figures again, with their parts and the live jobs behind
     * them. Access is checked last, as in `read`.
     */
    breakdown: (
      person: string,
      site: string,
      measure: SiteMeasure,
    ): Promise<SiteBreakdown | typeof NOT_FOUND> =>
      orNotFound(async () => {
        const { sources, scope } = await start(person, site);
        const found = await sources[measure](true);
        const jobs = await jobsOf(site, found.orders);
        await mustRead(person, site);
        const { figures, groups, orders } =
          measure === "cost" ? await sources.cost(true) : found;
        const seen = new Set(orders);
        return {
          ...scope,
          measure,
          figures,
          groups,
          jobs: jobs.filter(({ id }) => seen.has(id)),
        };
      }),
  };
}
