import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  parseReportRun,
  parseSavedReport,
  previousReportResult,
  projectReportChart,
  type ReportBacklogChart,
  type ReportComplianceChart,
  type ReportComplianceResult,
  reportChartDetails,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const DAY_MS = 86_400_000;

let h: SyncHarness;
let owner = "";
let site = "";
let token = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  site = (await h.createSite("Example Bottling 1", [owner])).id;
  token = (await h.signIn(owner)).token;
});
after(() => h?.close());

const total = (field: string) => ({
  kind: "sum" as const,
  of: { kind: "field" as const, field },
  where: null,
});

function rateChart(): ReportComplianceChart {
  const chart = newReportChart(randomUUID(), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return {
    ...chart,
    dates: { kind: "days", days: 7 },
    options: newReportChartOptions(chart, "gauge"),
    pivot: {
      rows: ["asset"],
      columns: [],
      measures: ["pm_compliance"],
      sort: null,
      limit: null,
    },
    calculation: {
      name: "On-time rate",
      description: null,
      formula: {
        expression: {
          kind: "percentage",
          left: total("on_time"),
          right: total("due"),
        },
        classes: null,
        formats: [],
      },
      comparison: { kind: "matched_elapsed" },
    },
  };
}

const cycle = (
  n: number,
  on: string,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: "10000000-0000-4000-8000-000000000200",
    number: "PM-1",
    name: "Sample plan",
    kind: "asset",
    mode: "fixed",
  },
  asset: {
    id: "10000000-0000-4000-8000-000000000031",
    name: "Filler",
    code: "AST-1",
  },
  crew: null,
  cycle: n,
  due_on: on,
  due_reading: null,
  on,
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
});

/** Three of four on time in the chart's dates, one of two before them. */
async function firstRowOf(at: number): Promise<ReportComplianceResult> {
  const now = () => at;
  const pms = createPmComplianceService({ pool: h.appPool, now });
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: {
      async cycles(person, where, query) {
        const answer = await pms.cycles(person, where, query);
        if ("error" in answer) return answer;
        const { from, to, today } = answer.range;
        const outcomes =
          to === today
            ? (["on_time", "on_time", "on_time", "late"] as const)
            : (["on_time", "overdue"] as const);
        return {
          ...answer,
          cycles: outcomes.map((outcome, n) => cycle(n, from, outcome)),
        };
      },
    },
    now,
  });
  const id = randomUUID();
  const started = await runs.start(owner, site, id, {
    kind: "definition",
    name: "Rate",
    definition: { charts: [rateChart()] },
  });
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const sent = await runs.read(owner, site, id, 1);
  const run = parseReportRun(JSON.parse(JSON.stringify(sent)));
  assert.equal(run.state, "ready");
  const [result] = run.results ?? [];
  assert.ok(result?.source === "pm_compliance");
  assert.equal(result.compliance.cycles.length, 1);
  return result;
}

it("compares a run's whole periods before it cuts the first page", async () => {
  const result = await firstRowOf(Date.now() + 60 * DAY_MS);
  const { comparison } = result;
  assert.ok(comparison?.state === "dated");
  assert.deepEqual(comparison.change, {
    value: "25",
    unit: { kind: "percent" },
  });
  const { drawing, pivot, calculation } = reportChartDetails(result);
  assert.ok(drawing?.state === "drawn");
  assert.equal(drawing.series[0]?.marks[0]?.value, 75);
  assert.ok(pivot?.state === "ready");
  assert.equal(pivot.rows[0]?.cells[0]?.[0]?.denominator, 4);
  assert.ok(calculation?.total.state === "known");
  assert.equal(calculation.total.value, "75");

  const previous = previousReportResult(result);
  assert.ok(previous?.source === "pm_compliance");
  assert.equal(previous.compliance.cycles.length, 1);
  assert.deepEqual(projectReportChart(previous).total, {
    value: 50,
    records: 2,
    counted: 2,
  });
  const { from, to } = previous.compliance.range;
  assert.partialDeepStrictEqual(comparison.previous?.dates, { from, to });
});

it("discloses dates from before the site's records instead of comparing them", async () => {
  const result = await firstRowOf(Date.now());
  const { comparison } = result;
  assert.ok(comparison?.state === "dated");
  assert.equal(comparison.change, null);
  assert.deepEqual(comparison.previous?.figure, {
    state: "unavailable",
    reason: "before_history",
  });
  assert.partialDeepStrictEqual(previousReportResult(result), {
    source: "unavailable",
    reason: "before_history",
  });
  const { calculation } = reportChartDetails(result);
  assert.ok(calculation?.total.state === "known");
  assert.equal(calculation.total.value, "75");
});

it("keeps the site's Backlog limits beside a chart's pivot and calculation", async () => {
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site", site, {
      backlog_count_limit: 20,
      backlog_hours_limit: 150.5,
    }),
  );
  const chart = newReportChart(randomUUID(), "backlog_hours");
  assert.ok(isReportBacklogChart(chart));
  const hours: ReportBacklogChart = {
    ...chart,
    pivot: {
      rows: ["asset"],
      columns: [],
      measures: ["backlog_count"],
      sort: null,
      limit: null,
    },
    calculation: {
      name: "Labour hours",
      description: null,
      formula: {
        expression: total("labour_hours"),
        classes: null,
        formats: [],
      },
      comparison: { kind: "none" },
    },
  };
  const runs = createReportRuns({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
  });
  const id = randomUUID();
  const started = await runs.start(owner, site, id, {
    kind: "definition",
    name: "Hours",
    definition: { charts: [hours] },
  });
  assert.ok(!("error" in started), JSON.stringify(started));
  await runs.idle();
  const sent = await runs.read(owner, site, id);
  const run = parseReportRun(JSON.parse(JSON.stringify(sent)));
  const [result] = run.results ?? [];
  assert.ok(result?.source === "backlog");
  assert.deepEqual(result.backlog.limits, { count: 20, hours: 150.5 });
  const { pivot, calculation } = reportChartDetails(result);
  assert.ok(pivot?.state === "ready");
  assert.equal(pivot.rows[0]?.cells[0]?.[0]?.value, 0);
  assert.ok(calculation?.total.state === "known");
  assert.equal(calculation.total.value, "0");
});

it("saves the settings whole and refuses broken ones by name", async () => {
  const save = async (chart: object) => {
    const id = randomUUID();
    const res = await h.app.request(`/api/sites/${site}/reports/${id}`, {
      method: "PUT",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({
        name: `Report ${id}`,
        revision: 0,
        definition: { charts: [chart] },
      }),
    });
    return { status: res.status, body: await res.json() };
  };
  const chart = rateChart();
  const kept = await save(chart);
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.deepEqual(parseSavedReport(kept.body).definition.charts, [chart]);

  for (const [change, field] of [
    [{ options: { ...chart.options, max: 101 } }, "options"],
    [{ pivot: { ...chart.pivot, rows: ["salary"] } }, "pivot"],
    [
      { calculation: { ...chart.calculation, formula: "1 + 1" } },
      "calculation",
    ],
  ] as const) {
    const refused = await save({ ...chart, ...change });
    assert.deepEqual(
      [refused.status, refused.body],
      [400, { error: "bad_request", field }],
    );
  }
});
