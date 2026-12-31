import assert from "node:assert/strict";
import * as session from "@hum/session";
import type { HomePinsApi } from "../src/home/pins-api.ts";
import type { CombinedReportSource } from "../src/reports/combined-report-api.ts";
import type { CustomReportApi } from "../src/reports/custom-report-api.ts";
import {
  type CustomReportStore,
  customReportStore,
} from "../src/reports/custom-report-store.ts";
import { settle } from "./phone-reports-1350-draw.ts";
import {
  assets,
  backlog,
  down,
  goOffline,
  NOW,
  never,
  ok,
  orders,
  pmCycle,
  refused,
  type Show,
  type Step,
  says,
  uuid,
  walk,
  ZONE,
} from "./phone-reports-1350-samples.ts";

// A report somebody at the site built, read on a phone. Invented, as the rest.

const AT = new Date(NOW).toISOString();
export const REPORT = uuid(400);
const OTHER = uuid(401);
export const chartId = (n: number) => uuid(410 + n);
const tabId = (n: number) => uuid(430 + n);

const plain = (n: number, measure: session.ReportMeasure) =>
  session.newReportChart(chartId(n), measure);
const shownAs = (
  chart: session.ReportChart,
  view: session.ReportChartView,
  over: Record<string, unknown> = {},
) =>
  ({
    ...chart,
    options: { ...session.newReportChartOptions(chart, view), ...over },
  }) as session.ReportChart;

/** Open work by priority, its records, and what each kind of chart draws. */
const charts: session.ReportChart[] = [
  session.showReportChartAs(
    session.groupReportChart(plain(1, "backlog_count"), "priority"),
    "bar",
  ),
  { ...plain(2, "backlog_count"), presentation: "table", title: "The records" },
  { ...plain(3, "backlog_hours"), presentation: "headline" },
  shownAs(plain(4, "pm_compliance"), "line", { interval: "week" }),
  shownAs(plain(5, "pm_compliance"), "stacked_bar", { interval: "week" }),
  {
    ...plain(6, "backlog_count"),
    presentation: "table",
    title: "By line and status",
    pivot: {
      rows: ["location", "priority"],
      columns: ["status"],
      measures: ["backlog_count"],
      sort: null,
      limit: null,
    },
  } as session.ReportChart,
  session.showReportChartAs(
    session.groupReportChart(plain(7, "backlog_count"), "asset"),
    "bar",
  ),
];
const group = (n: number, title: string | null, ...ids: number[]) => ({
  id: uuid(440 + n),
  title,
  blocks: ids.map((id) => ({
    kind: "chart" as const,
    chart: chartId(id),
    size: { columns: 6, rows: 4 },
  })),
});
export const definition = {
  charts,
  dates: {
    period: { kind: "rolling", days: 30 },
    comparison: { kind: "full_previous" },
  },
  pages: {
    tabs: [
      {
        id: tabId(1),
        title: "Open work",
        groups: [group(1, "By priority", 1, 2)],
      },
      {
        id: tabId(2),
        title: "Every chart",
        groups: [group(2, null, 3, 4, 5, 6, 7)],
      },
    ],
    filters: [],
    connections: [{ from: chartId(1), to: chartId(2), effect: "filter" }],
    links: [
      { from: chartId(1), report: OTHER, pass: { dates: false, filters: [] } },
    ],
  },
} as unknown as session.ReportDefinition;

/** Fourteen machines, so a chart by asset has more rows than it shows. */
const manyMachines: session.BacklogOrder[] = orders
  .concat(orders.slice(0, 2))
  .map((order, i) => ({
    ...order,
    id: uuid(100 + i),
    asset: {
      id: uuid(50 + i),
      code: `CV-${String(i + 1).padStart(2, "0")}`,
      name: `Conveyor ${i + 1}`,
    },
  }));
const weeks = (from: number, ...outcomes: (number | null)[]) =>
  outcomes.flatMap((late, week) =>
    late === null
      ? []
      : [0, 1, 2].map((n) =>
          pmCycle(week * 3 + n, {
            on: new Date(from + (week * 7 + n) * 86_400_000)
              .toISOString()
              .slice(0, 10),
            outcome: n < late ? "overdue" : "on_time",
          }),
        ),
  );
const compliance = (
  from: string,
  to: string,
  cycles: session.PmComplianceCycle[],
): session.PmComplianceCyclesAnswer =>
  ({
    range: { from, to, today: "2026-12-22" },
    definition: {
      metric: "On time over due",
      target: 90,
      route: "Per stop",
    },
    cycles,
  }) as unknown as session.PmComplianceCyclesAnswer;
const then = (from: string, to: string) => ({
  from,
  to,
  start: `${from}T06:00:00.000Z`,
  end: `${to}T06:00:00.000Z`,
  ended: true,
});
/** One chart's figures, as Hum works them out. */
export function resultOf(
  chart: session.ReportChart,
  list: session.BacklogOrder[] = manyMachines,
  alone = false,
): session.ReportResult {
  if (chart.measure === "pm_compliance") {
    const now = session.reportComplianceResult(
      chart as session.ReportComplianceChart,
      AT,
      compliance(
        "2026-11-23",
        "2026-12-22",
        alone
          ? weeks(Date.parse("2026-11-23"), null, 1)
          : weeks(Date.parse("2026-11-23"), 1, 0, null, 2, 1),
      ),
    );
    const before = session.reportComplianceResult(
      chart as session.ReportComplianceChart,
      AT,
      compliance(
        "2026-10-24",
        "2026-11-22",
        weeks(Date.parse("2026-10-24"), 2, 1, 1, 0, 2),
      ),
    );
    return {
      ...now,
      period: {
        dates: {
          state: "dated",
          time_zone: ZONE,
          as_of: AT,
          current: { ...then("2026-11-23", "2026-12-22"), ended: false },
          previous: alone ? null : then("2026-10-24", "2026-11-22"),
        },
        previous: alone ? null : before,
      },
    } as unknown as session.ReportResult;
  }
  return session.reportBacklogResult(
    chart as session.ReportBacklogChart,
    backlog(list) as session.Backlog & { state: "available" },
  );
}

const combination: session.ReportCombination = {
  id: uuid(460),
  title: "Work and hours by status",
  chart: "table",
  dates: { kind: "days", days: 7 },
  report: {
    activity: "with_work_orders",
    filters: [],
    group: "work_order.status",
    measures: [{ kind: "count", record: "asset" }, { kind: "hours_worked" }],
  },
  credit: "hours",
};
const counted = (value: number) => ({
  value,
  unit: { kind: "count" as const },
  missing: 0,
});
const worked = (value: number | null, missing = 0) => ({
  value,
  unit: { kind: "hours" as const },
  missing,
});
const scope = (count: number, from = 0) => ({
  count,
  rows: orders.slice(from, from + Math.min(count, 12)).map((order) => ({
    id: order.id,
    code: order.code,
    name: order.title,
  })),
});
const listed = {
  count: 2,
  rows: assets.map(({ id, code, name }) => ({ id, code, name })),
};
export const combinedAnswer = {
  as_of: AT,
  period: { from: "2026-12-16", to: "2026-12-22" },
  words: {
    measures: ["Assets", "Hours worked"],
    group: "Status",
    filters: ["Priority: 1"],
  },
  figures: {
    state: "available",
    coverage: { complete: true },
    totals: [counted(2), worked(14.5, 1)],
    overlaps: [true, false],
    groups: [
      {
        label: "To plan",
        figures: [counted(1), worked(null, 1)],
        assets: listed,
        work_orders: scope(12),
      },
      {
        label: "In progress",
        figures: [counted(1), worked(14.5)],
        assets: listed,
        work_orders: scope(2, 3),
      },
    ],
    groups_count: 2,
    assets: listed,
    work_orders: scope(12),
    left_out: { labour: 0, parts: 0 },
  },
  credit: {
    method: "hours",
    work_orders: 2,
    credited: 1,
    uncredited: scope(1, 4),
    running: 0,
    overlaps: false,
    people: [
      {
        id: uuid(301),
        name: "Sample Dana",
        credit: 0.75,
        work_orders: scope(1),
      },
    ],
  },
} as unknown as session.ReportCombinationAnswer;

export interface Net {
  /** What the server does with each question. Change one between two steps. */
  open: () => Promise<unknown>;
  /** "running" keeps the figures on their way. */
  runs: "ready" | "running" | "failed";
  down: boolean;
  evidenceDown: boolean;
  /** What an answer with records waits for. */
  evidenceWaits: () => Promise<void>;
  options: () => Promise<unknown>;
  views: () => Promise<unknown>;
  pins: HomePinsApi["reportPins"];
  addPin: () => Promise<unknown>;
  orders: session.BacklogOrder[];
  /** PM compliance has one week with cycles, and nothing before it. */
  alone: boolean;
  /** What Hum adds to a chart: nothing, its observation, or no answer. */
  insight: "none" | "said" | "lost";
  combined: CombinedReportSource["answer"];
  /** A page of records of another kind than the chart's own figures. */
  page?: (ask: session.ReportEvidenceAsk) => session.ReportEvidencePage;
  /** Each page of records asked for, oldest first. */
  asked: session.ReportEvidenceAsk[];
}
export interface CustomAsked {
  net?: Partial<Net>;
  published?: session.ReportDefinition;
  combined?: boolean;
  props?: Record<string, unknown>;
}

/** The report's own page over an API that answers from the figures above. */
export function customProps({
  net: over = {},
  published = definition,
  combined = false,
  props = {},
}: CustomAsked = {}) {
  const net: Net = {
    open: async () =>
      ok({
        id: REPORT,
        name: "Line 3 weekly",
        revision: 1,
        access: "viewer",
        definition: {
          ...published,
          ...(combined ? { combined: [combination] } : {}),
        },
      }),
    runs: "ready",
    down: false,
    evidenceDown: false,
    evidenceWaits: async () => {},
    options: async () => ok(assets),
    views: async () => ok([]),
    pins: async () => ok([]),
    addPin: async () => down,
    orders: manyMachines,
    alone: false,
    insight: "none",
    combined: async () => ({ kind: "ok", value: combinedAnswer }),
    asked: [],
    ...over,
  };
  const runs = new Map<string, session.ReportRun>();
  let ids = 1000;
  const ran = (
    id: string,
    shown: session.ReportDefinition,
  ): session.ReportRun => {
    const kept = runs.get(id);
    const run = {
      id,
      report_id: REPORT,
      name: "Line 3 weekly",
      state: net.runs,
      progress: { done: 2, total: 7 },
      started_at: AT,
      finished_at: net.runs === "ready" ? AT : null,
      results:
        net.runs === "ready"
          ? (kept?.results?.length
              ? kept.results.map(({ chart }) => chart)
              : shown.charts
            ).map((chart) => resultOf(chart, net.orders, net.alone))
          : null,
      ...(net.runs === "failed" ? { problem: "server_error" } : {}),
    } as unknown as session.ReportRun;
    runs.set(id, run);
    return run;
  };
  const shownFor = new Map<string, session.ReportDefinition>();
  const api = {
    open: async () => (net.down ? down : net.open()),
    views: async () => net.views(),
    options: async () => net.options(),
    start: async ({
      id,
      source,
    }: {
      id: string;
      source: session.ReportRunSource;
    }) => {
      if (net.down) return down;
      const resolved = session.resolveReportDefinition(published);
      const shown =
        source.kind === "filtered"
          ? session.applyReaderFilters(resolved, source.filters)
          : resolved;
      assert.ok(shown);
      shownFor.set(id, shown);
      return ok(ran(id, shown));
    },
    run: async (id: string) => {
      const shown = shownFor.get(id);
      if (net.down) return down;
      return shown ? ok(ran(id, shown)) : refused("not_found");
    },
    cancel: async (id: string) => {
      const run = { ...runs.get(id), state: "cancelled", results: null };
      runs.set(id, run as session.ReportRun);
      return ok(run);
    },
    evidence: async (
      run: string,
      chart: string,
      ask: session.ReportEvidenceAsk,
    ) => {
      net.asked.push(ask);
      await net.evidenceWaits();
      if (net.down || net.evidenceDown) return down;
      if (net.page) return ok(net.page(ask));
      const given = shownFor.get(run)?.charts.find(({ id }) => id === chart);
      assert.ok(given);
      return ok(
        session.reportEvidencePage(resultOf(given, net.orders, net.alone), ask),
      );
    },
    explanation: async (run: string, chart: string) => {
      const given = shownFor.get(run)?.charts.find(({ id }) => id === chart);
      if (net.insight === "lost") return down;
      assert.ok(given);
      const result = resultOf(given, net.orders, net.alone);
      const explanation = session.explainReportChart(result);
      const observation =
        net.insight === "said"
          ? session.chartObservation(explanation, result)
          : null;
      return ok({
        explanation,
        insight: { ai: true, hidden: false, observation },
      });
    },
    dismissInsight: async () => ok(null),
  } as unknown as CustomReportApi;
  let clock = NOW;
  const store = customReportStore({
    api,
    pins: {
      reportPins: (...asked) => net.pins(...asked),
      addReportPin: async () => (await net.addPin()) as never,
    },
    newId: () => uuid(ids++),
    onLost: () => {},
    now: () => clock,
    wait: async () => {
      clock += 5000;
      await (net.runs === "running" ? never() : settle());
    },
  });
  return {
    net,
    store,
    combined: combined
      ? {
          answer: (...asked: Parameters<CombinedReportSource["answer"]>) =>
            net.combined(...asked),
          onLost: () => {},
        }
      : null,
    siteName: "Dallas Plant 02",
    timeZone: ZONE,
    online: true,
    covered: false,
    backLabel: "Reports",
    openable: new Set(orders.slice(0, 11).map(({ id }) => id)),
    ask: null,
    onAskChart: undefined,
    onOpenOrder: () => {},
    onPinned: () => {},
    onClose: () => {},
    ...props,
  };
}
export const openCustom = async (
  asked: CustomAsked,
  steps: readonly Step[] = [],
  look: Parameters<Show>[0] = {},
) => {
  const props = customProps(asked);
  void (props.store as CustomReportStore).open(REPORT, null);
  await settle();
  return walk(
    "reports/CustomReportScreen.tsx",
    "CustomReportScreen",
    props,
    steps,
    look,
  );
};
const custom =
  (asked: CustomAsked = {}, ...steps: Step[]): Show =>
  async (look) =>
    says(await openCustom(structuredCloneNet(asked), steps, look));
/** Each drawing starts from the same answers. */
const structuredCloneNet = (asked: CustomAsked): CustomAsked => ({
  ...asked,
  net: { ...asked.net },
});
const FOCUS = "Focus on a group in Work orders";
const RECORDS = "View records behind Work orders";
const PIN = "Pin Work orders";
const net =
  (change: Partial<Net>): Step =>
  ({ props }) => {
    Object.assign(props.net as Net, change);
  };
/** Opens a record over the report, and comes back from it. */
export const cover: Step = ({ props }) => {
  props.covered = true;
  (props.store as CustomReportStore).cover(true);
};
export const uncover: Step = ({ props }) => {
  props.covered = false;
};

const many = Array.from({ length: 230 }, (_, i) => ({
  ...(orders[i % 12] as session.BacklogOrder),
  id: uuid(5000 + i),
  code: `WO-${5000 + i}`,
  title: `Sample job ${i + 1}`,
}));

export { many };
/** The sample jobs as one line: first, last and how many. */
export const jobsOf = (lines: readonly string[]) => {
  const jobs = lines.filter((line) => /Sample job \d+,/.test(line));
  const name = (line = "") => /Sample job \d+/.exec(line)?.[0];
  return `(${name(jobs[0])} to ${name(jobs.at(-1))}, ${jobs.length} rows)`;
};
const folded =
  (show: Show): Show =>
  async (look) => {
    const lines = await show(look);
    const at = lines.findIndex((line) => line.includes("Sample job"));
    const rest = lines.filter((line) => !line.includes("Sample job"));
    return [...rest.slice(0, at), jobsOf(lines), ...rest.slice(at)];
  };

const savedView = {
  id: uuid(470),
  name: "Urgent only",
  filters: { dates: null, charts: [] },
};

export const customShows: Record<string, Show> = {
  "A report": custom(),
  "A report, its second page": custom({}, "Every chart"),
  "A report, a priority chosen": custom({}, FOCUS, "P1"),
  "A report, choosing a priority": custom({}, FOCUS),
  "A report, how a figure is counted": custom({}, "How"),
  "A report, a crossed group opened": custom({}, "Every chart", "Line 4"),
  "A report, its period": custom({}, "Period"),
  "A report, its own dates": custom({}, "Period", "Choose dates"),
  "A report, what it compares with": custom({}, "Compare"),
  "A report, a filter": custom({}, "Priority"),
  "A report, one priority filtered": custom({}, "Priority", "P1"),
  "A report, a filter that didn’t load": custom(
    { net: { options: async () => down } },
    "Asset",
  ),
  "A report, saved views": custom(
    { net: { views: async () => ok([savedView]) } },
    "Saved views",
  ),
  "A report, saved views lost": custom({ net: { views: async () => down } }),
  "A report, a chart already on Home": custom({
    net: {
      pins: async () =>
        ok([
          {
            id: uuid(480),
            report_id: REPORT,
            chart_id: chartId(1),
            state: "unavailable",
          },
        ]),
    },
  }),
  "A report, a pin that didn’t save": custom({}, PIN),
  "A report, what Hum noticed": custom({ net: { insight: "said" } }),
  "A report, what Hum noticed didn’t load": custom({
    net: { insight: "lost" },
  }),
  "A report, still opening": custom({ net: { open: never } }),
  "A report that didn’t open": custom({ net: { open: async () => down } }),
  "A report no longer shared": custom({
    net: { open: async () => refused("not_found") },
  }),
  "A report, figures on their way": custom({ net: { runs: "running" } }),
  "A report, figures that failed": custom({ net: { runs: "failed" } }),
  "A report, no signal": custom({}, goOffline),
  "A report, nothing in it": custom({ net: { orders: [] } }),
  Records: custom({}, RECORDS),
  "Records, more of them": folded(
    custom({ net: { orders: many } }, RECORDS, "Show more"),
  ),
  "Records that didn’t load": custom({ net: { evidenceDown: true } }, RECORDS),
  "Records, none": custom({}, RECORDS, net({ orders: [] }), cover, uncover),
  "Records, back from one": custom({}, RECORDS, cover, uncover),
  "Combined records": custom({ combined: true }),
  "Combined records, still loading": custom({
    combined: true,
    net: { combined: never },
  }),
  "Combined records that didn’t load": custom({
    combined: true,
    net: { combined: async () => ({ kind: "unreachable" }) },
  }),
  "Combined records no longer allowed": custom({
    combined: true,
    net: {
      combined: async () =>
        ({ kind: "refused", error: { error: "not_found" } }) as never,
    },
  }),
  "Combined records, the work behind one": custom(
    { combined: true },
    "To plan",
  ),
  "Combined records, no signal": custom({ combined: true }, goOffline),
};
