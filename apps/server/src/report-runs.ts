import { createRecord, updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import {
  compareReportCalculation,
  firstReportPage,
  isReportBacklogChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  type OpenedReportRun,
  parseReportDefinition,
  previousReportResult,
  projectReportChart,
  REPORT_PAGE_ROWS,
  type ReportChart,
  type ReportChartDates,
  type ReportComplianceResult,
  type ReportCostResult,
  type ReportDatedChart,
  type ReportDates,
  type ReportDefinition,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportPartsResult,
  type ReportRefusal,
  type ReportReliabilityResult,
  type ReportResult,
  type ReportResultPeriod,
  type ReportRun,
  type ReportRunContent,
  type ReportRunSource,
  type ReportRunState,
  type ReportUnavailableReason,
  type ReportUnavailableResult,
  reportChartDetails,
  reportChartPeriod,
  reportComparedDates,
  reportComplianceResult,
  reportCostResult,
  reportCostResultBefore,
  reportEvidence,
  reportEvidencePage,
  reportPartsResult,
  reportPartsResultBefore,
  reportPeriodGap,
  reportRecordFilters,
  reportReliabilityResult,
  reportReliabilityResultBefore,
  resolveReportDefinition,
} from "@hum/session";
import {
  type ReportClock,
  type ReportEffectivePeriod,
  type ReportPeriod,
  type ReportPeriodDates,
  resolveReportDates,
  widgetDatesIn,
} from "@hum/session/report-period";
import type { Pool, PoolClient } from "pg";
import { actAs } from "./access.ts";
import {
  BACKGROUND_EXPORT_ABOVE,
  EXPORT_LIFE_MS,
  STALE_EXPORT_MS,
} from "./audit.ts";
import { emitEvent } from "./events.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { pmShared } from "./pms.ts";
import { openReport } from "./report-access.ts";
import { brokenConstraint, reportToRun } from "./report-builder.ts";
import {
  createMaintenanceCostReader,
  type MaintenanceCostReader,
  reportResultsNow,
} from "./report-cost.ts";
import {
  createPartUsageReportService,
  type PartUsageReportService,
} from "./report-parts.ts";
import {
  type BacklogReader,
  readBacklogChart,
} from "./report-period-backlog.ts";
import {
  createReportRelationshipsService,
  type ReportRelationshipsService,
} from "./report-relationships.ts";
import {
  createReliabilityService,
  type ReliabilityService,
} from "./report-reliability.ts";
import { reportVersionToRun } from "./report-versions.ts";
import { recordsHere } from "./site-records.ts";
import { readReliabilityTargets } from "./site-targets.ts";

const { readablePmSite } = pmShared;

const daysAsked = (dates: ReportDates) =>
  dates.kind === "days"
    ? { days: String(dates.days) }
    : { from: dates.from, to: dates.to };

/** Loads each key once, so charts over the same dates share one answer. */
function remembered<K, T>(load: (key: K) => Promise<T>, now: () => number) {
  const reads = new Map<string, { as_of: string; answer: T }>();
  return async (key: K) => {
    const at = JSON.stringify(key);
    const seen = reads.get(at);
    if (seen) return seen;
    const made = {
      as_of: new Date(now()).toISOString(),
      answer: await load(key),
    };
    reads.set(at, made);
    return made;
  };
}

/** Dates still ahead are the chart's answer; any other refusal fails the run. */
const refusedChart = (
  chart: ReportChart,
  as_of: string,
  { problem }: { error: string; problem?: string },
): ReportResult | null =>
  problem === "after_today"
    ? { source: "unavailable", chart, as_of, reason: "dates_not_reached" }
    : null;

const REPORTS_ACTOR = "system:reports";
const NOT_FOUND = { error: "not_found" } as const satisfies ReportRefusal;
const RUN_ACTIVE: ReportRefusal = { error: "run_active" };

export type ReportRunsService = ReturnType<typeof createReportRuns>;

interface Job {
  id: string;
  person: string;
  site: string;
}

interface Row {
  id: string;
  report_id: string | null;
  name: string;
  state: ReportRunState;
  charts_done: number;
  charts_total: number;
  created_at: Date;
  finished_at: Date | null;
  expires_at: Date | null;
  content: ReportResult[] | null;
}

type Change =
  | { charts_done: number; background: boolean }
  | {
      state: "ready";
      charts_done: number;
      background: boolean;
      expires_at: Date;
      content: string;
    }
  | { state: "failed" };

/** Prepares a report's results outside the request; each run belongs to one person at one site. */
export function createReportRuns({
  pool,
  backlog,
  pmCompliance,
  backgroundAbove = BACKGROUND_EXPORT_ABOVE,
  staleAfterMs = STALE_EXPORT_MS,
  lifeMs = EXPORT_LIFE_MS,
  now = Date.now,
  reliability = createReliabilityService({
    pool,
    targets: readReliabilityTargets,
    now,
  }),
  maintenanceCost = createMaintenanceCostReader({ pool, now }),
  partUsage = createPartUsageReportService({ pool, now }),
  relationships = createReportRelationshipsService({ pool, now }),
  schedule = (job) => setImmediate(job),
  step,
}: {
  pool: Pool;
  backlog: BacklogReader;
  pmCompliance: Pick<PmComplianceService, "cycles">;
  reliability?: Pick<ReliabilityService, "read">;
  maintenanceCost?: Pick<MaintenanceCostReader, "read">;
  partUsage?: Pick<PartUsageReportService, "read">;
  relationships?: Pick<ReportRelationshipsService, "answer">;
  /** Above this many records the owner is told when the run finishes. */
  backgroundAbove?: number;
  staleAfterMs?: number;
  lifeMs?: number;
  now?: () => number;
  schedule?: (job: () => void) => void;
  /** Tests: held or thrown between two charts, once `done` are prepared. */
  step?: (done: number) => Promise<void>;
}) {
  const running = new Set<Promise<void>>();

  /** The person's run, while they may still open every report it was prepared from. */
  async function ownRow(
    db: Pool | PoolClient,
    person: string,
    site: string,
    id: string,
  ): Promise<Row | null> {
    const { rows } = await db.query<Row>(
      `SELECT id, report_id, name, state, charts_done, charts_total,
         created_at, finished_at, expires_at, content
       FROM report_run
       WHERE id = $1 AND site_id = $2 AND hum_report_run_open(id, $3)`,
      [id, site, person],
    );
    const row = rows[0];
    if (!row) return null;
    const expired =
      row.state === "ready" &&
      row.expires_at !== null &&
      row.expires_at.getTime() <= now();
    if (expired) return { ...row, state: "expired", content: null };
    if (row.content === null) return row;
    const seen = await reportResultsNow(db, person, site, row.content);
    return seen && { ...row, content: seen.results };
  }

  async function ownRun(
    db: Pool | PoolClient,
    person: string,
    site: string,
    id: string,
    limit = REPORT_PAGE_ROWS,
  ): Promise<ReportRun | null> {
    const row = await ownRow(db, person, site, id);
    return (
      row && {
        id: row.id,
        report_id: row.report_id,
        name: row.name,
        state: row.state,
        progress: { done: row.charts_done, total: row.charts_total },
        started_at: row.created_at.toISOString(),
        finished_at: row.finished_at?.toISOString() ?? null,
        results:
          row.content?.map((result) => firstReportPage(result, limit)) ?? null,
      }
    );
  }

  async function read(
    person: string,
    site: string,
    id: string,
    limit?: number,
  ): Promise<ReportRun | ReportRefusal> {
    if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
    return (await ownRun(pool, person, site, id, limit)) ?? NOT_FOUND;
  }

  function expireReady(which: string, values: unknown[]): Promise<void> {
    return withActor(pool, REPORTS_ACTOR, async ({ client }) => {
      await client.query("SELECT set_config('hum.source', 'hum', true)");
      await client.query(
        `UPDATE report_run SET state = 'expired', content = NULL
         WHERE state = 'ready' AND ${which}`,
        values,
      );
    });
  }

  function advance(job: Job, change: Change, before?: Date): Promise<boolean> {
    return withActor(pool, REPORTS_ACTOR, async (tx) => {
      const open = await tx.client.query<{ background: boolean }>(
        `SELECT background FROM report_run
         WHERE id = $1 AND state = 'running'
           AND ($2::timestamptz IS NULL OR updated_at < $2)
         FOR UPDATE`,
        [job.id, before ?? null],
      );
      const row = open.rows[0];
      if (!row) return false;
      await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
      const allowed =
        (await readablePmSite(tx.client, job.person, job.site)) &&
        (await ownRun(tx.client, job.person, job.site, job.id));
      const next: Change = allowed ? change : { state: "failed" };
      const finished = "state" in next;
      await updateRecord(tx, "report_run", job.id, {
        ...next,
        ...(finished && { finished_at: new Date(now()) }),
      });
      if (!finished) return true;
      if (row.background || ("background" in next && next.background)) {
        const about = { siteId: job.site, recordId: job.id };
        await emitEvent(
          tx,
          next.state === "ready"
            ? { kind: "report_ready", ...about }
            : { kind: "report_failed", ...about },
        );
      }
      return false;
    });
  }

  function chartReader(
    { person, site }: Omit<Job, "id">,
    definition: Pick<ReportDefinition, "dates">,
  ) {
    const dashboard = definition.dates ?? null;
    const perDates = <T>(load: (dates: ReportDates) => Promise<T>) =>
      remembered(load, now);
    const cyclesIn = perDates((dates) =>
      pmCompliance.cycles(person, site, daysAsked(dates)),
    );
    const stops = remembered(
      (ask: { dates: ReportDates; asset_type: string | null }) =>
        reliability.read(person, site, daysAsked(ask.dates), ask.asset_type),
      now,
    );
    const costs = perDates((dates) =>
      maintenanceCost.read(person, site, dates),
    );
    const usage = perDates((dates) => partUsage.read(person, site, dates));
    const orders = remembered(
      (_: null) => backlog.read(person, site, undefined),
      now,
    );
    const closes = remembered(
      (period: Pick<ReportEffectivePeriod, "start" | "end">) =>
        backlog.readClose(person, site, period),
      now,
    );
    const sharedBacklog: BacklogReader = {
      read: async () => (await orders(null)).answer,
      readClose: async (_person, _site, { start, end }) =>
        (await closes({ start, end })).answer,
    };
    const siteHistory = remembered(async (_: null) => {
      const { rows } = await pool.query<{
        time_zone: string;
        recorded_from: Date | null;
      }>(
        `SELECT time_zone, (SELECT created_at FROM audit_entry
           WHERE site_id = $1 ORDER BY id LIMIT 1) AS recorded_from
         FROM site WHERE id = $1 AND deleted_at IS NULL`,
        [site],
      );
      return rows[0] ?? null;
    }, now);
    /** One instant for the whole run, so its charts agree on what today is. */
    const siteClock = async (): Promise<ReportClock | null> => {
      const { as_of, answer } = await siteHistory(null);
      return answer && { time_zone: answer.time_zone, now: new Date(as_of) };
    };

    /** The days to read; ones still ahead are left for the reader to refuse. */
    async function daysOf(
      dates: ReportChartDates,
    ): Promise<ReportDates | null> {
      if (dates.kind === "fixed") return dates;
      const clock = await siteClock();
      const period: ReportPeriod | undefined =
        dates.kind === "days"
          ? { kind: "rolling", days: dates.days }
          : widgetDatesIn(dates, dashboard)?.period;
      if (!clock || !period) return null;
      const resolved = resolveReportDates(
        { period, comparison: { kind: "none" } },
        clock,
      );
      const { from, to } =
        resolved.state === "dated"
          ? resolved.current
          : { from: resolved.from, to: resolved.from };
      return { kind: "fixed", from, to };
    }

    /** What a chart compares with: `read` over the earlier period, or why it has no figure. */
    async function comparedPeriod<R extends ReportResult>(
      chart: ReportDatedChart,
      dates: ReportPeriodDates,
      clock: ReportClock,
      as_of: string,
      read: (before: ReportEffectivePeriod) => Promise<R | null>,
    ): Promise<ReportResultPeriod<R | ReportUnavailableResult> | null> {
      const { answer: history } = await siteHistory(null);
      if (!history) return null;
      const recorded_from = history.recorded_from?.toISOString() ?? null;
      const unavailable = (
        reason: ReportUnavailableReason,
      ): ReportUnavailableResult => ({
        source: "unavailable",
        chart,
        as_of,
        reason,
      });
      const earlier = async (): Promise<R | ReportUnavailableResult | null> => {
        const before = dates.state === "dated" ? dates.previous : null;
        if (!before) return unavailable("dates_not_reached");
        const gap = reportPeriodGap(before, recorded_from);
        return gap ? unavailable(gap) : read(before);
      };
      const previous = await earlier();
      if (!previous) return null;
      const ahead =
        dates.state === "not_started" && reportChartPeriod(chart, dashboard);
      return {
        dates: ahead
          ? resolveReportDates(
              { period: ahead, comparison: { kind: "none" } },
              clock,
            )
          : dates,
        previous,
      };
    }

    /** Adds the earlier period a stops, cost or parts chart's dates ask for. */
    async function besideEarlier<
      R extends ReportReliabilityResult | ReportCostResult | ReportPartsResult,
    >(
      result: R,
      read: (before: ReportEffectivePeriod) => Promise<R | null>,
    ): Promise<R | null> {
      const clock = await siteClock();
      if (!clock) return null;
      const dates = reportComparedDates(result.chart, clock, dashboard);
      if (!dates) return result;
      const as_of = clock.now.toISOString();
      const period = await comparedPeriod(
        result.chart,
        dates,
        clock,
        as_of,
        read,
      );
      return period && { ...result, period };
    }

    /** Adds the comparison, read with the same access and filters as the chart. */
    async function compared(
      result: ReportComplianceResult,
    ): Promise<ReportResult | null> {
      const { chart, as_of } = result;
      const { answer: history } = await siteHistory(null);
      const clock = await siteClock();
      if (!history || !clock) return null;
      const dates = reportComparedDates(chart, clock, dashboard);
      if (!dates) return result;
      const recorded_from = history.recorded_from?.toISOString() ?? null;
      const readings = new Map<ReportEffectivePeriod, ReportComplianceResult>();
      const periods =
        dates.state === "dated" ? [dates.current, dates.previous] : [];
      for (const period of periods) {
        if (!period) continue;
        const { from, to } = period;
        const { range } = result.compliance;
        if (range.from === from && range.to === to) {
          readings.set(period, result);
          continue;
        }
        const read = await cyclesIn({ kind: "fixed", from, to });
        if ("error" in read.answer) return null;
        readings.set(
          period,
          reportComplianceResult(chart, read.as_of, read.answer),
        );
      }

      const period = await comparedPeriod(
        chart,
        dates,
        clock,
        as_of,
        async (before) => readings.get(before) ?? null,
      );
      if (!period) return null;
      const { calculation } = chart;
      return {
        ...result,
        ...(calculation &&
          calculation.comparison.kind !== "none" && {
            comparison: compareReportCalculation(calculation, dates, {
              recorded_from,
              cycles: (period) => readings.get(period)?.compliance.cycles ?? [],
            }),
          }),
        period,
      };
    }

    return async (chart: ReportChart): Promise<ReportResult | null> => {
      if (isReportBacklogChart(chart)) {
        const clock = await siteClock();
        if (!clock) return null;
        const read = await readBacklogChart(
          sharedBacklog,
          person,
          site,
          chart,
          dashboard,
          clock,
        );
        return "error" in read ? null : read;
      }
      const dates = await daysOf(chart.dates);
      if (!dates) return null;
      if (isReportReliabilityChart(chart)) {
        const asset_type = chart.filters.asset_type ?? null;
        const { as_of, answer } = await stops({ dates, asset_type });
        if ("error" in answer) return refusedChart(chart, as_of, answer);
        return besideEarlier(
          reportReliabilityResult(chart, answer),
          async ({ from, to, end }) => {
            const before = await stops({
              dates: { kind: "fixed", from, to },
              asset_type,
            });
            return "error" in before.answer
              ? null
              : reportReliabilityResultBefore(chart, before.answer, end);
          },
        );
      }
      if (isReportCostChart(chart)) {
        const { as_of, answer } = await costs(dates);
        if ("error" in answer) return refusedChart(chart, as_of, answer);
        return besideEarlier(
          reportCostResult(chart, answer),
          async ({ from, to, end }) => {
            const before = await costs({ kind: "fixed", from, to });
            return "error" in before.answer
              ? null
              : reportCostResultBefore(chart, before.answer, end);
          },
        );
      }
      if (isReportPartsChart(chart)) {
        const { as_of, answer } = await usage(dates);
        if ("error" in answer) return refusedChart(chart, as_of, answer);
        return besideEarlier(
          reportPartsResult(chart, answer),
          async ({ from, to, end }) => {
            const before = await usage({ kind: "fixed", from, to });
            return "error" in before.answer
              ? null
              : reportPartsResultBefore(chart, before.answer, end);
          },
        );
      }
      const { as_of, answer } = await cyclesIn(dates);
      return "error" in answer
        ? refusedChart(chart, as_of, answer)
        : compared(reportComplianceResult(chart, as_of, answer));
    };
  }

  async function prepare(job: Job, definition: ReportDefinition) {
    const { charts } = definition;
    const readChart = chartReader(job, definition);
    const results: ReportResult[] = [];
    let records = 0;
    for (const chart of charts) {
      const moved = await advance(job, {
        charts_done: results.length,
        background: records > backgroundAbove,
      });
      if (!moved) return;
      if (results.length > 0) await step?.(results.length);
      const result = await readChart(chart);
      if (!result) {
        await advance(job, { state: "failed" });
        return;
      }
      results.push(result);
      const previous = previousReportResult(result);
      records += reportEvidence(result).length;
      if (previous) records += reportEvidence(previous).length;
    }
    await advance(job, {
      state: "ready",
      charts_done: charts.length,
      background: records > backgroundAbove,
      expires_at: new Date(now() + lifeMs),
      content: JSON.stringify(results),
    });
  }

  function begin(job: Job, definition: ReportDefinition): void {
    const work = new Promise<void>((resolve) => schedule(resolve))
      .then(() => prepare(job, definition))
      .catch(async (err) => {
        console.error("report run failed:", err);
        await advance(job, { state: "failed" });
      })
      .catch((err) => console.error("could not fail report run:", err))
      .finally(() => running.delete(work));
    running.add(work);
  }

  return {
    read,

    async numbers(person: string, site: string, id: string) {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const report = await openReport(pool, person, site, id);
      if (!report) return NOT_FOUND;
      const definition = resolveReportDefinition(report.definition);
      // One stale filter must not hide the report's other cards.
      const charts: ReportChart[] = [];
      for (const chart of definition.charts)
        if (await recordsHere(pool, site, reportRecordFilters(chart)))
          charts.push(chart);
      const results = await this.live(person, site, { ...definition, charts });
      if (!results) return NOT_FOUND;
      const combined = [];
      for (const asked of report.definition.combined ?? []) {
        const answer = await relationships.answer(person, site, asked);
        if ("error" in answer && answer.error === "not_found") return NOT_FOUND;
        // One that can't be answered says why, as its card on the page does.
        combined.push({ id: asked.id, ...answer });
      }
      const current = await openReport(pool, person, site, id);
      if (
        current?.revision !== report.revision ||
        !(await readablePmSite(pool, person, site))
      )
        return NOT_FOUND;
      const visible = await reportResultsNow(pool, person, site, results);
      if (!visible) return NOT_FOUND;
      const shown = new Map(
        visible.results.map((result) => [result.chart.id, result]),
      );
      const figures = (result: ReportResult) => ({
        ...projectReportChart(result),
        details: reportChartDetails(result),
      });
      return {
        labour: visible.labour,
        results: definition.charts.map(({ id, measure }) => {
          const result = shown.get(id);
          if (!result)
            return {
              id,
              measure,
              error: "record_not_here" as const,
              message: t("server.report-numbers.recordNotHere"),
            };
          const previous = previousReportResult(result);
          return {
            id,
            measure,
            figures: figures(result),
            ...(previous && { previous: figures(previous) }),
          };
        }),
        combined,
      };
    },

    /** The run and its settings, to show it as it was or prepare it again. */
    async opened(
      person: string,
      site: string,
      id: string,
    ): Promise<OpenedReportRun | ReportRefusal> {
      const run = await read(person, site, id);
      if ("error" in run) return run;
      const { rows } = await pool.query<{ definition: unknown }>(
        `SELECT definition FROM report_run
         WHERE id = $1 AND site_id = $2 AND hum_report_run_open(id, $3)`,
        [id, site, person],
      );
      return rows[0]
        ? { run, definition: parseReportDefinition(rows[0].definition) }
        : NOT_FOUND;
    },

    /** What the definition shows this person now, kept nowhere; null when they can't read it. */
    async live(
      person: string,
      site: string,
      definition: ReportDefinition,
    ): Promise<ReportResult[] | null> {
      const readChart = chartReader({ person, site }, definition);
      const results: ReportResult[] = [];
      for (const chart of definition.charts) {
        const result = await readChart(chart);
        if (!result) return null;
        results.push(result);
      }
      return results;
    },

    /**
     * One standalone chart's whole result, read as a run reads it but without
     * keeping one. Before showing it, the caller checks the chart is still the
     * person's to see and applies `reportResultsNow`. Null when it can't be read.
     */
    standaloneChart: (
      person: string,
      site: string,
      chart: ReportChart,
    ): Promise<ReportResult | null> => chartReader({ person, site }, {})(chart),

    /** One chart's whole result as the person may see it on `db`; null when it isn't open to them. */
    async chart(
      db: PoolClient,
      person: string,
      site: string,
      id: string,
      chart: string,
    ): Promise<ReportResult | null> {
      if (!(await readablePmSite(db, person, site))) return null;
      const row = await ownRow(db, person, site, id);
      return row?.content?.find((each) => each.chart.id === chart) ?? null;
    },

    /** A ready run's settings and whole results as the person may see them on `db`; null when it isn't open to them. */
    async content(
      db: PoolClient,
      person: string,
      site: string,
      id: string,
    ): Promise<ReportRunContent | null> {
      if (!(await readablePmSite(db, person, site))) return null;
      const row = await ownRow(db, person, site, id);
      if (!row?.content) return null;
      const { rows } = await db.query<{ definition: unknown }>(
        "SELECT definition FROM report_run WHERE id = $1",
        [id],
      );
      return rows[0]
        ? {
            report_id: row.report_id,
            definition: parseReportDefinition(rows[0].definition),
            results: row.content,
          }
        : null;
    },

    async evidence(
      person: string,
      site: string,
      id: string,
      chart: string,
      ask: ReportEvidenceAsk,
    ): Promise<ReportEvidencePage | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const row = await ownRow(pool, person, site, id);
      const kept = row?.content?.find((each) => each.chart.id === chart);
      const result =
        kept && ask.period === "previous" ? previousReportResult(kept) : kept;
      return result ? reportEvidencePage(result, ask) : NOT_FOUND;
    },

    /** A repeat of a start that already landed answers with that run. */
    async start(
      person: string,
      site: string,
      id: string,
      source: ReportRunSource,
    ): Promise<ReportRun | ReportRefusal> {
      try {
        const started = await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
            person,
          ]);
          const held = await readablePmSite(client, person, site);
          if (!held) return NOT_FOUND;
          const known = await ownRun(client, person, site, id);
          if (known) return { run: known, definition: null };
          const plan =
            source.kind === "version"
              ? await reportVersionToRun(client, person, site, source)
              : await reportToRun(client, person, site, source);
          if ("error" in plan) return plan;
          const active = await client.query(
            "SELECT 1 FROM report_run WHERE person_id = $1 AND state = 'running'",
            [person],
          );
          if (active.rowCount) return RUN_ACTIVE;
          await actAs(tx, held, "readSiteRecords");
          await createRecord(tx, "report_run", {
            id,
            site_id: site,
            person_id: person,
            report_id: plan.report_id,
            from_home: plan.repeats?.from_home ?? source.kind === "home",
            home_report_ids: plan.home_report_ids ?? [],
            editors_only:
              plan.repeats?.editors_only ??
              (source.kind === "draft" || source.kind === "version"),
            published: plan.published,
            reader_filters: plan.reader_filters
              ? JSON.stringify(plan.reader_filters)
              : null,
            name: plan.name,
            definition: JSON.stringify(plan.definition),
            charts_total: plan.definition.charts.length,
          });
          const run = await ownRun(client, person, site, id);
          return run ? { run, definition: plan.definition } : NOT_FOUND;
        });
        if ("error" in started) return started;
        if (started.definition) begin({ id, person, site }, started.definition);
        return started.run;
      } catch (err) {
        switch (brokenConstraint(err)) {
          case "report_run_one_active":
            return RUN_ACTIVE;
          case "report_run_pkey":
            return read(person, site, id);
        }
        throw err;
      }
    },

    /** Stops the run for good; one already finished stays as it is. */
    cancel(
      person: string,
      site: string,
      id: string,
    ): Promise<ReportRun | ReportRefusal> {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        if (!(await ownRun(tx.client, person, site, id))) return NOT_FOUND;
        const open = await tx.client.query(
          `SELECT 1 FROM report_run
           WHERE id = $1 AND site_id = $2 AND person_id = $3
             AND state = 'running' FOR UPDATE`,
          [id, site, person],
        );
        if (open.rowCount) {
          await actAs(tx, held, "readSiteRecords");
          await updateRecord(tx, "report_run", id, {
            state: "cancelled",
            finished_at: new Date(now()),
          });
        }
        return (await ownRun(tx.client, person, site, id)) ?? NOT_FOUND;
      });
    },

    /**
     * Fails runs no process finished in time, and clears results that expired
     * or whose owner can't read the site any more.
     */
    async sweep(): Promise<void> {
      const before = new Date(now() - staleAfterMs);
      const stale = await pool.query<Job>(
        `SELECT id, person_id AS person, site_id AS site FROM report_run
         WHERE state = 'running' AND updated_at < $1`,
        [before],
      );
      for (const job of stale.rows)
        await advance(job, { state: "failed" }, before);
      await expireReady("expires_at <= $1", [new Date(now())]);
      const owners = await pool.query<Omit<Job, "id">>(
        `SELECT DISTINCT person_id AS person, site_id AS site FROM report_run
         WHERE state = 'ready'`,
      );
      for (const { person, site } of owners.rows)
        if (!(await readablePmSite(pool, person, site)))
          await expireReady("person_id = $1 AND site_id = $2", [person, site]);
    },

    /** Resolves when no run is going in this process (tests). */
    async idle(): Promise<void> {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}
