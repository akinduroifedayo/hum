import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import {
  applyReaderFilters,
  type Backlog,
  type BacklogOrder,
  filterReportChart,
  firstReportPage,
  groupReportChart,
  type HomeReportPin,
  type MonitorPin,
  type MonitorSlot,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  type ReportBacklogResult,
  type ReportChart,
  type ReportDefinition,
  type ReportEvidenceAsk,
  type ReportLibraryItem,
  type ReportRun,
  type ReportRunSource,
  reportComplianceResult,
  reportEvidencePage,
  resolveHomeReportPin,
  resolveReportDefinition,
  type SavedReport,
  showReportChartAs,
} from "@hum/session";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
} from "@hum/session/report-cost";
import { authorColor } from "../src/charts/author-color.ts";
import { isCompact } from "../src/home/arrange.ts";
import { widgetFace } from "../src/home/figures.ts";
import type { HomePinsApi } from "../src/home/pins-api.ts";
import { readStatus } from "../src/pms/contents.ts";
import {
  mayAskAboutChart,
  shownInsight,
} from "../src/reports/chart-insight-model.ts";
import {
  type CustomReportApi,
  customReportApi,
} from "../src/reports/custom-report-api.ts";
import {
  amountText,
  effectText,
  explanationOf,
  type PlotPicture,
  pictureOf,
  plotRates,
  plotRows,
  rangeProblem,
  recordRows,
  sharedFilter,
  withFilter,
} from "../src/reports/custom-report-model.ts";
import {
  customReportStore,
  type OpenReport,
  shownCharts,
} from "../src/reports/custom-report-store.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const OTHER = uuid(3);
const CHART = uuid(10);
const TABLE = uuid(11);
const SECOND_TAB = uuid(21);
const AT = "2026-12-20T10:00:00.000Z";

const order = (n: number, priority: 1 | 2): BacklogOrder => ({
  id: uuid(100 + n),
  code: `WO-${n}`,
  title: `Inspect belt ${n}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
});
const backlog: Backlog = {
  state: "available",
  site_id: SITE,
  as_of: AT,
  definition: "Open work orders.",
  orders: [order(1, 1), order(2, 1), order(3, 2)],
  limits: { count: null, hours: null },
};

const byPriority = groupReportChart(
  newReportChart(CHART, "backlog_count"),
  "priority",
);
const tabOf = (id: string, title: string, chart: string) => ({
  id,
  title,
  groups: [
    {
      id: `${id.slice(0, -2)}9${id.slice(-1)}`,
      title: null,
      blocks: [
        { kind: "chart" as const, chart, size: { columns: 6, rows: 4 } },
      ],
    },
  ],
});
const definition: ReportDefinition = {
  charts: [byPriority, newReportChart(TABLE, "backlog_count")],
  pages: {
    tabs: [tabOf(uuid(20), "First", CHART), tabOf(SECOND_TAB, "Second", TABLE)],
    filters: [],
    connections: [{ from: CHART, to: TABLE, effect: "filter" }],
    links: [
      { from: CHART, report: OTHER, pass: { dates: false, filters: [] } },
    ],
  },
};
const saved = (over: Partial<SavedReport> = {}): SavedReport => ({
  id: REPORT,
  name: "Sample weekly report",
  revision: 1,
  access: "viewer",
  definition,
  ...over,
});

function resultOf(chart: ReportChart): ReportBacklogResult {
  assert.ok(chart.measure === "backlog_count");
  return session.reportBacklogResult(chart, backlog);
}

const ok = <T>(value: T) => ({ kind: "ok", value }) as const;
const unreachable = { kind: "unreachable" } as const;
const refused = (
  error: "not_found" | "signed_out" | "view_outdated" | "changed",
) => ({ kind: "refused", error: { error } }) as const;
const homePin = (
  id: string,
  pin: { report_id: string; chart_id: string },
): HomeReportPin => ({ id, ...pin, state: "unavailable" });
function gate() {
  let open = () => {};
  const held = new Promise<void>((done) => {
    open = done;
  });
  return { held, open: () => open() };
}
const settled = async () => {
  for (let turns = 0; turns < 5; turns += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

function setUp({
  first,
  published = definition,
  read = resultOf,
}: {
  first?: number;
  published?: ReportDefinition;
  /** A chart's whole result, as this person may see it now. */
  read?: (chart: ReportChart) => session.ReportResult;
} = {}) {
  const sent = (chart: ReportChart) =>
    first === undefined ? read(chart) : firstReportPage(read(chart), first);
  const reports = new Map([
    [REPORT, saved({ definition: published })],
    [OTHER, saved({ id: OTHER, name: "Sample linked report" })],
  ]);
  const runs = new Map<string, ReportRun>();
  const sources: ReportRunSource[] = [];
  const cancelled: string[] = [];
  const evidence: ReportEvidenceAsk[] = [];
  const lost: string[] = [];
  const pinned: { id: string; report_id: string; chart_id: string }[] = [];
  const explained: string[] = [];
  const dismissed = new Set<string>();
  const listPins: HomePinsApi["reportPins"] = async () =>
    ok([homePin(uuid(60), { report_id: REPORT, chart_id: TABLE })]);
  const net = {
    listPins,
    addHeld: Promise.resolve(),
    down: false,
    signedOut: false,
    running: false,
    outdated: false,
    pinsDown: false,
    evidenceDown: false,
    ai: true,
    insightsGone: false,
    insightsDown: false,
    insightHeld: Promise.resolve(),
    held: Promise.resolve(),
  };
  let clock = 0;
  let ids = 1000;
  const contentOf = (id: string): session.ReportRunContent | null => {
    const run = runs.get(id);
    return run?.results
      ? {
          report_id: run.report_id,
          definition: published,
          results: run.results,
        }
      : null;
  };

  const api: CustomReportApi = {
    open: async (id) => {
      if (net.down) return unreachable;
      if (net.signedOut) return refused("signed_out");
      const report = reports.get(id);
      return report ? ok(report) : refused("not_found");
    },
    views: async () => ok([]),
    options: async () => ok([{ id: uuid(50), code: "L-1", name: "Line 1" }]),
    start: async ({ id, source }) => {
      if (net.down) return unreachable;
      sources.push(source);
      if (net.outdated && source.kind === "filtered")
        return refused("view_outdated");
      const resolved = resolveReportDefinition(published);
      const shown =
        source.kind === "filtered"
          ? applyReaderFilters(resolved, source.filters)
          : resolved;
      assert.ok(shown);
      const run: ReportRun = {
        id,
        report_id: "report_id" in source ? source.report_id : REPORT,
        name: "Sample weekly report",
        state: net.running ? "running" : "ready",
        progress: { done: 0, total: 2 },
        started_at: AT,
        finished_at: net.running ? null : AT,
        results: net.running ? null : shown.charts.map(sent),
      };
      runs.set(id, run);
      return ok(run);
    },
    run: async (id) => {
      await net.held;
      if (net.down) return unreachable;
      const run = runs.get(id);
      return run && reports.has(REPORT) ? ok(run) : refused("not_found");
    },
    cancel: async (id) => {
      cancelled.push(id);
      const run = runs.get(id);
      if (!run) return refused("not_found");
      const ended: ReportRun = { ...run, state: "cancelled", results: null };
      runs.set(id, ended);
      return ok(ended);
    },
    evidence: async (_run, chart, ask) => {
      evidence.push(ask);
      const given = published.charts.find(({ id }) => id === chart);
      const page = given && reportEvidencePage(read(given), ask);
      await net.held;
      if (net.down || net.evidenceDown) return unreachable;
      return page && reports.has(REPORT) ? ok(page) : refused("not_found");
    },
    explanation: async (id, chart, choice) => {
      explained.push(chart);
      const here = contentOf(id);
      const origin = choice?.run ? contentOf(choice.run) : null;
      await net.insightHeld;
      if (net.down || net.insightsDown) return unreachable;
      const whole = here?.results.find((each) => each.chart.id === chart);
      if (!here || !whole || net.insightsGone || !reports.has(REPORT))
        return refused("not_found");
      const part =
        choice && session.chosenReportChart(here, chart, choice, origin);
      if (choice && !part) return refused("changed");
      const result = part?.result ?? whole;
      const explanation = session.explainReportChart(result, part?.choice);
      const offered = net.ai && !dismissed.has(chart);
      return ok({
        explanation,
        insight: {
          ai: net.ai,
          hidden: false,
          observation: offered
            ? session.chartObservation(explanation, result)
            : null,
        },
      });
    },
    dismissInsight: async (_run, chart) => {
      if (net.down || net.insightsDown) return unreachable;
      if (!reports.has(REPORT)) return refused("not_found");
      dismissed.add(chart);
      return ok(null);
    },
  };
  const store = customReportStore({
    api,
    pins: {
      reportPins: () => net.listPins(),
      addReportPin: async (id, pin) => {
        pinned.push({ id, ...pin });
        await net.addHeld;
        return net.pinsDown ? unreachable : ok(homePin(id, pin));
      },
    },
    newId: () => uuid(ids++),
    onLost: (error) => lost.push(error),
    now: () => clock,
    wait: async () => {
      clock += 5000;
      await settled();
    },
  });
  const open = (): OpenReport => {
    const state = store.state();
    assert.ok(state.kind === "open", state.kind);
    return state;
  };
  const finish = () => {
    for (const [id, run] of runs)
      runs.set(id, {
        ...run,
        state: "ready",
        finished_at: AT,
        results: published.charts.map(sent),
      });
  };
  return {
    store,
    open,
    finish,
    reports,
    runs,
    sources,
    cancelled,
    evidence,
    lost,
    pinned,
    explained,
    net,
  };
}

const codes = (pages: readonly session.ReportEvidencePage[]) =>
  pages.flatMap((page) =>
    recordRows(page, "UTC").flatMap(({ orders }) =>
      orders.map(({ code }) => code),
    ),
  );

describe("the custom report requests", () => {
  it("asks only for what a reader may do, at this site", async () => {
    const calls: [method: string, url: string, body: unknown][] = [];
    const api = customReportApi("https://hum.example.test", "token", "s 1", {
      fetch: async (url: string, init: RequestInit) => {
        const sent = new Headers(init.headers);
        assert.equal(sent.get("authorization"), "Bearer token");
        calls.push([
          init.method ?? "GET",
          url,
          init.method !== "GET" && init.body
            ? JSON.parse(String(init.body))
            : null,
        ]);
        return new Response(JSON.stringify({ error: "not_found" }), {
          status: 404,
        });
      },
    });
    const source = {
      kind: "report",
      report_id: REPORT,
      view_id: null,
    } as const;
    assert.deepEqual(await api.open(REPORT), refused("not_found"));
    await api.views(REPORT);
    await api.start({ id: uuid(70), source });
    await api.run(uuid(70));
    await api.evidence(uuid(70), CHART, { from: 0, limit: 100 });
    await api.evidence(uuid(70), CHART, {
      from: 100,
      limit: 100,
      group: { key: null },
    });
    const choice = {
      chart: CHART,
      run: null,
      field: "priority",
      key: "1",
    } as const;
    await api.explanation(uuid(70), CHART, null);
    await api.dismissInsight(uuid(70), CHART, null);
    await api.explanation(uuid(70), TABLE, choice);
    await api.dismissInsight(uuid(70), TABLE, choice);
    const fields = [
      "asset",
      "location",
      "assignee",
      "crew",
      "part",
      "storeroom",
    ] as const;
    for (const field of fields) await api.options(field);
    const site = "https://hum.example.test/api/sites/s%201";
    const evidence = `${site}/report-runs/${uuid(70)}/evidence?chart=${CHART}`;
    assert.deepEqual(calls, [
      ["GET", `${site}/reports/${REPORT}`, null],
      ["GET", `${site}/reports/${REPORT}/views`, null],
      ["POST", `${site}/report-runs`, { id: uuid(70), source }],
      ["GET", `${site}/report-runs/${uuid(70)}`, null],
      ["GET", `${evidence}&from=0&limit=100`, null],
      ["GET", `${evidence}&from=100&limit=100&group=`, null],
      [
        "GET",
        `${site}/report-runs/${uuid(70)}/explanation?chart=${CHART}`,
        null,
      ],
      ["PUT", `${site}/report-runs/${uuid(70)}/dismissal`, { chart: CHART }],
      [
        "GET",
        `${site}/report-runs/${uuid(70)}/explanation?chart=${TABLE}&from=${CHART}&field=priority&key=1`,
        null,
      ],
      [
        "PUT",
        `${site}/report-runs/${uuid(70)}/dismissal`,
        { chart: TABLE, choice },
      ],
      ...[
        "assets",
        "locations",
        "schedule-setup",
        "schedule-setup",
        "parts",
        "storerooms",
      ].map((path) => ["GET", `${site}/${path}`, null]),
    ]);
  });
});

describe("reading a custom report on the phone", () => {
  it("opens it as published, filters it for this reader only and goes back", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT);
    const published = { kind: "report", report_id: REPORT, view_id: null };
    assert.deepEqual(sources, [published]);
    assert.equal(open().results?.length, 2);

    await store.change((chart) => filterReportChart(chart, { priority: "1" }));
    assert.equal(sources.at(-1)?.kind, "filtered");
    await store.refresh();
    assert.deepEqual(sources.at(-1), sources.at(-2));

    await store.clearChanges();
    assert.deepEqual(sources.at(-1), published);
  });

  it("shows it as published once the filters no longer fit", async () => {
    const { store, open, net } = setUp();
    await store.open(REPORT);
    net.outdated = true;
    await store.change((chart) => filterReportChart(chart, { priority: "1" }));
    assert.equal(open().notice, "filters_outdated");
    assert.equal(open().problem, null);
    assert.ok(open().run);
  });

  it("keeps the reader's place when it checks access again", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT);
    await store.select(CHART, { key: "1" });
    store.showTab(SECOND_TAB);
    await store.openRecords({ chart: TABLE, group: null });
    const run = open().run?.id;
    await store.recheck();
    assert.equal(open().run?.id, run);
    assert.equal(sources.length, 1);
    assert.equal(open().tab, SECOND_TAB);
    assert.equal(open().selection?.key, "1");
    assert.equal(store.records()?.ask.chart, TABLE);
  });

  it("says a report it couldn't check is as last read, until it can", async () => {
    const { store, open, net } = setUp();
    await store.open(REPORT);
    net.down = true;
    await store.recheck();
    assert.equal(open().unchecked, true);
    assert.equal(open().results?.length, 2);
    net.down = false;
    await store.recheck();
    assert.equal(open().unchecked, false);
  });

  it("opens after a first try with no connection", async () => {
    const { store, open, net } = setUp();
    net.down = true;
    await store.open(REPORT);
    assert.deepEqual(store.state(), { kind: "failed", offline: true });
    net.down = false;
    await store.retry();
    assert.equal(open().report.id, REPORT);
  });

  it("keeps nothing once access ends", async () => {
    const { store, reports } = setUp();
    await store.open(REPORT);
    await settled();
    await store.openRecords({ chart: CHART, group: null });
    reports.delete(REPORT);
    await store.recheck();
    assert.deepEqual(store.state(), { kind: "gone" });
    assert.equal(store.records(), null);
    assert.equal(store.pin(TABLE), "checking");
  });

  it("closes the report when a page of its records is refused", async () => {
    const { store, reports } = setUp({ first: 1 });
    await store.open(REPORT);
    reports.delete(REPORT);
    await store.openRecords({ chart: CHART, group: null });
    await settled();
    assert.deepEqual(store.state(), { kind: "gone" });
  });

  it("reports a lost sign-in once and drops the report", async () => {
    const { store, net, lost } = setUp();
    await store.open(REPORT);
    net.signedOut = true;
    await store.recheck();
    await store.recheck();
    assert.deepEqual(lost, ["signed_out"]);
    assert.deepEqual(store.state(), { kind: "closed" });
  });
});

describe("a report opened from its pin on Home", () => {
  const pinned = { chart: TABLE, filters: { priority: "1" } };
  const published = { kind: "report", report_id: REPORT, view_id: null };
  const totals = (state: OpenReport) =>
    Object.fromEntries(
      (state.results ?? []).map((result) => [
        result.chart.id,
        session.projectReportChart(result).total.value,
      ]),
    );
  const priorities = (state: OpenReport) =>
    state.definition.charts.map(({ filters }) =>
      "priority" in filters ? filters.priority : null,
    );

  it("shows the pinned chart's page, with the pin's filters on that chart alone", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT, null, pinned);
    assert.equal(open().tab, SECOND_TAB);
    assert.deepEqual(priorities(open()), [null, "1"]);
    const source = sources.at(-1);
    assert.ok(source?.kind === "filtered");
    assert.deepEqual(
      source.filters.view.charts.map(({ id }) => id),
      [TABLE],
    );
    assert.deepEqual(totals(open()), { [CHART]: 3, [TABLE]: 2 });

    await store.clearChanges();
    assert.deepEqual(sources.at(-1), published);
    assert.equal(open().tab, SECOND_TAB);
  });

  it("keeps the filters and page when access is checked again", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT, null, pinned);
    const { run, definition: shown } = open();
    await store.recheck();
    assert.equal(open().run?.id, run?.id);
    assert.deepEqual(open().definition, shown);
    assert.equal(open().tab, SECOND_TAB);
    assert.equal(sources.length, 1);
  });

  it("keeps them over a new publication, unless the reader cleared them", async () => {
    const { store, open, reports } = setUp();
    await store.open(REPORT, null, pinned);
    reports.set(REPORT, saved({ revision: 2 }));
    await store.recheck();
    assert.equal(open().report.revision, 2);
    assert.equal(open().tab, SECOND_TAB);
    assert.deepEqual(priorities(open()), [null, "1"]);

    await store.clearChanges();
    reports.set(REPORT, saved({ revision: 3 }));
    await store.recheck();
    assert.equal(open().report.revision, 3);
    assert.deepEqual(priorities(open()), [null, null]);
  });

  it("keeps them for another try after no connection", async () => {
    const { store, open, net } = setUp();
    net.down = true;
    await store.open(REPORT, null, pinned);
    assert.deepEqual(store.state(), { kind: "failed", offline: true });
    net.down = false;
    await store.retry();
    assert.equal(open().tab, SECOND_TAB);
    assert.deepEqual(priorities(open()), [null, "1"]);
  });

  it("runs the published report when the pin changes nothing", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT, null, { chart: TABLE, filters: {} });
    assert.deepEqual(sources, [published]);
    assert.equal(open().tab, SECOND_TAB);
  });

  it("says so when the published report no longer has the chart", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT, null, { ...pinned, chart: uuid(99) });
    assert.equal(open().notice, "filters_outdated");
    assert.equal(open().tab, uuid(20));
    assert.deepEqual(sources, [published]);
  });

  it("shows and runs nothing once access has ended", async () => {
    const { store, reports, sources } = setUp();
    reports.delete(REPORT);
    await store.open(REPORT, null, pinned);
    assert.deepEqual(store.state(), { kind: "gone" });
    assert.deepEqual(sources, []);
  });

  it("keeps nothing of the pin when access ends while it is open", async () => {
    const { store, open, reports } = setUp();
    await store.open(REPORT, null, pinned);
    const report = saved();
    reports.delete(REPORT);
    await store.recheck();
    assert.deepEqual(store.state(), { kind: "gone" });
    reports.set(REPORT, report);
    await store.open(REPORT);
    assert.equal(open().tab, uuid(20));
    assert.deepEqual(priorities(open()), [null, null]);
  });
});

describe("records and linked reports", () => {
  it("shows only the chosen group's records in a connected chart", async () => {
    const { store } = setUp({ first: 1 });
    await store.open(REPORT);
    await store.select(CHART, { key: "1" });
    await store.openRecords({ chart: TABLE, group: null });
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-1", "WO-2"]);
  });

  const readings = [
    { rows: "a whole chart's", chart: CHART, pick: null },
    { rows: "a connected chart's", chart: TABLE, pick: { key: "1" } },
  ];
  for (const { rows, chart, pick } of readings) {
    const opened = async () => {
      const page = setUp();
      await page.store.open(REPORT);
      await page.store.select(CHART, pick);
      await settled();
      return page;
    };

    it(`shows none of ${rows} loaded rows once sharing is withdrawn`, async () => {
      const { store, reports } = await opened();
      const seen: string[] = [];
      store.subscribe(() => seen.push(...codes(store.records()?.pages ?? [])));
      reports.delete(REPORT);
      await store.openRecords({ chart, group: null });
      await settled();
      assert.deepEqual(seen, []);
      assert.equal(store.records(), null);
      assert.deepEqual(store.state(), { kind: "gone" });
    });

    it(`shows none of ${rows} loaded rows offline, until Hum answers`, async () => {
      const { store, net } = await opened();
      net.down = true;
      await store.openRecords({ chart, group: null });
      assert.deepEqual(store.records()?.pages, []);
      assert.equal(store.records()?.problem, "offline");
      net.down = false;
      await store.moreRecords();
      assert.ok(codes(store.records()?.pages ?? []).includes("WO-1"));
    });

    it(`drops ${rows} rows that arrive after Records closes`, async () => {
      const { store, net } = await opened();
      let answer = () => {};
      net.held = new Promise<void>((done) => {
        answer = done;
      });
      const reading = store.openRecords({ chart, group: null });
      assert.deepEqual(store.records()?.pages, []);
      assert.equal(store.records()?.loading, true);
      store.closeRecords();
      answer();
      await reading;
      assert.equal(store.records(), null);
    });
  }

  it("shows a connected chart's rows as Hum gives them now", async () => {
    const { store, open, runs } = setUp();
    await store.open(REPORT);
    await store.select(CHART, { key: "1" });
    const { run } = open();
    assert.ok(run);
    runs.set(run.id, {
      ...run,
      results: definition.charts.map((chart) => {
        const result = resultOf(chart);
        return { ...result, backlog: { ...backlog, orders: [order(1, 1)] } };
      }),
    });
    await store.openRecords({ chart: TABLE, group: null });
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-1"]);
  });

  it("keeps the records asked for when a page fails, and reads it again", async () => {
    const { store, net, evidence } = setUp({ first: 1 });
    await store.open(REPORT);
    net.evidenceDown = true;
    await store.openRecords({ chart: CHART, group: { key: "1" } });
    assert.equal(store.records()?.problem, "offline");
    net.evidenceDown = false;
    await store.moreRecords();
    const records = store.records();
    assert.equal(records?.problem, null);
    assert.equal(records?.next, null);
    assert.deepEqual(codes(records?.pages ?? []), ["WO-1", "WO-2"]);
    assert.deepEqual(evidence.at(-1)?.group, { key: "1" });
  });

  it("follows a link and comes back to the choice it left, without a new run", async () => {
    const { store, open, sources } = setUp();
    await store.open(REPORT);
    await store.select(CHART, { key: "1" });
    await store.followLink();
    assert.equal(open().report.id, OTHER);
    assert.equal(open().back, "Sample weekly report");
    assert.deepEqual(open().arrived, { field: "priority", key: "1" });
    assert.ok(shownCharts(open()).every(({ effect }) => effect === "filter"));
    assert.equal(sources.length, 2);

    await store.goBack();
    assert.equal(open().report.id, REPORT);
    assert.equal(open().selection?.key, "1");
    assert.equal(open().back, null);
    assert.equal(sources.length, 2);
  });

  it("stays put when the linked report isn't open to the reader", async () => {
    const { store, open, reports } = setUp();
    await store.open(REPORT);
    await store.select(CHART, { key: "1" });
    reports.delete(OTHER);
    await store.followLink();
    assert.equal(open().report.id, REPORT);
    assert.equal(open().notice, "link_gone");
  });
});

describe("coming back from a job opened in Records", () => {
  const atJob = async () => {
    const page = setUp();
    await page.store.open(REPORT);
    await page.store.select(CHART, { key: "1" });
    await page.store.openRecords({ chart: TABLE, group: null });
    assert.deepEqual(codes(page.store.records()?.pages ?? []), [
      "WO-1",
      "WO-2",
    ]);
    page.store.cover(true);
    return page;
  };

  it("hides the rows until Hum allows them, then restores the place", async () => {
    const { store, open } = await atJob();
    assert.deepEqual(store.records()?.pages, []);
    const checking = store.recheck();
    assert.deepEqual(store.records()?.pages, []);
    assert.equal(store.records()?.loading, true);
    await checking;
    assert.equal(open().selection?.key, "1");
    assert.equal(store.records()?.ask.chart, TABLE);
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-1", "WO-2"]);
  });

  it("shows no row once access ended while the job was open", async () => {
    const { store, reports } = await atJob();
    const seen: string[] = [];
    store.subscribe(() => seen.push(...codes(store.records()?.pages ?? [])));
    reports.delete(REPORT);
    await store.recheck();
    assert.deepEqual(seen, []);
    assert.equal(store.records(), null);
    assert.deepEqual(store.state(), { kind: "gone" });
  });

  it("shows no row offline, and restores the place once back online", async () => {
    const { store, open, net } = await atJob();
    net.down = true;
    store.cover(false);
    assert.equal(store.records()?.problem, "offline");
    await store.recheck();
    assert.deepEqual(store.records()?.pages, []);
    assert.equal(store.records()?.problem, "offline");
    assert.equal(open().unchecked, true);
    assert.equal(open().results?.length, 2);

    net.down = false;
    await store.recheck();
    assert.equal(open().unchecked, false);
    assert.equal(open().selection?.key, "1");
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-1", "WO-2"]);
  });

  it("lets a check overtaken by the job show nothing", async () => {
    const { store, net } = await atJob();
    let answer = () => {};
    net.held = new Promise<void>((done) => {
      answer = done;
    });
    const checking = store.recheck();
    await settled();
    store.cover(false);
    answer();
    await checking;
    assert.deepEqual(store.records()?.pages, []);
    assert.equal(store.records()?.problem, "offline");
  });
});

describe("labour cost hidden while a cost report is open", () => {
  const WORKER = "Sample Fitter";
  const charge = (
    n: number,
    over: Pick<
      MaintenanceCostPosting,
      "source" | "kind" | "at" | "amount" | "name"
    >,
  ): MaintenanceCostPosting => ({
    id: uuid(400 + n),
    no_cost: false,
    work_order: { id: uuid(100 + n), code: `WO-${n}` },
    assets: [],
    locations: [],
    cost_centre: null,
    ...over,
  });
  const whole: MaintenanceCost = {
    site_id: SITE,
    as_of: AT,
    definition: "Cost of maintenance.",
    currency: "USD",
    time_zone: "UTC",
    range: { from: "2026-11-21", to: "2026-12-20", today: "2026-12-20" },
    excludes_labour: false,
    monthly_target: "777",
    postings: [
      charge(1, {
        source: "time",
        kind: "labour",
        at: "2026-12-19T10:00:00.000Z",
        amount: "40.00",
        name: WORKER,
      }),
      charge(2, {
        source: "stock",
        kind: "parts",
        at: "2026-12-18T10:00:00.000Z",
        amount: "10.00",
        name: "Sample bearing",
      }),
    ],
  };
  const costs: ReportDefinition = {
    ...definition,
    charts: [
      groupReportChart(newReportChart(CHART, "cost_total"), "kind"),
      newReportChart(TABLE, "cost_total"),
    ],
  };
  const opened = async (first?: number) => {
    let cost = whole;
    const page = setUp({
      first,
      published: costs,
      read: (chart) => {
        assert.ok(session.isReportCostChart(chart));
        return session.reportCostResult(chart, cost);
      },
    });
    await page.store.open(REPORT);
    const holdsLabour = () =>
      /Sample Fitter|"labour"|"777"/.test(
        JSON.stringify([page.store.state(), page.store.records()]),
      );
    return {
      ...page,
      holdsLabour,
      hideLabour: () => {
        cost = withoutLabourCost(whole);
        page.finish();
      },
    };
  };
  const totals = (state: OpenReport) =>
    shownCharts(state).map(({ shown }) => shown.total.value);

  it("replaces the run, its figures and its rows on the next check", async () => {
    const { store, open, hideLabour, holdsLabour, sources } = await opened();
    await store.openRecords({ chart: TABLE, group: null });
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-1", "WO-2"]);
    assert.deepEqual(totals(open()), [50, 50]);
    assert.equal(holdsLabour(), true);

    hideLabour();
    await store.recheck();
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-2"]);
    assert.deepEqual(totals(open()), [10, 10]);
    assert.equal(holdsLabour(), false);
    assert.equal(sources.length, 1);
  });

  it("replaces them when Records opens, before any check", async () => {
    const { store, open, hideLabour, holdsLabour } = await opened();
    hideLabour();
    await store.openRecords({ chart: TABLE, group: null });
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-2"]);
    assert.deepEqual(totals(open()), [10, 10]);
    assert.equal(holdsLabour(), false);
  });

  it("keeps a choice the report still has", async () => {
    const { store, open, hideLabour, holdsLabour } = await opened();
    await store.select(CHART, { key: "parts" });
    await store.openRecords({ chart: CHART, group: { key: "parts" } });
    hideLabour();
    await store.recheck();
    assert.equal(open().selection?.key, "parts");
    assert.deepEqual(store.records()?.ask.group, { key: "parts" });
    assert.deepEqual(codes(store.records()?.pages ?? []), ["WO-2"]);
    assert.equal(holdsLabour(), false);
  });

  it("drops a choice of labour and closes its records", async () => {
    const { store, open, hideLabour, holdsLabour } = await opened();
    await store.select(CHART, { key: "labour" });
    await store.openRecords({ chart: CHART, group: { key: "labour" } });
    hideLabour();
    await store.recheck();
    assert.equal(open().selection, null);
    assert.equal(store.records(), null);
    assert.equal(holdsLabour(), false);
  });

  it("ignores rows of the earlier reading that arrive after the check", async () => {
    const { store, open, net, hideLabour, holdsLabour } = await opened(1);
    let answer = () => {};
    net.held = new Promise<void>((done) => {
      answer = done;
    });
    const selecting = store.select(CHART, { key: "parts" });
    net.held = Promise.resolve();
    hideLabour();
    await store.recheck();
    assert.equal(holdsLabour(), false);
    answer();
    await selecting;
    assert.equal(holdsLabour(), false);
    assert.equal(open().selection?.key, "parts");
    assert.deepEqual(totals(open()), [10, 10]);
  });
});

describe("Insights on a report's charts", () => {
  const many: Backlog = {
    ...backlog,
    orders: [order(1, 1), order(2, 1), order(3, 1), order(4, 2)],
  };
  const read = (chart: ReportChart) => {
    assert.ok(chart.measure === "backlog_count");
    return session.reportBacklogResult(chart, many);
  };
  const opened = async () => {
    const page = setUp({ read });
    await page.store.open(REPORT);
    await settled();
    return page;
  };
  const shown = (
    { store, open }: Awaited<ReturnType<typeof opened>>,
    live = true,
  ) => {
    const chart = shownCharts(open()).find(
      ({ result }) => result.chart.id === CHART,
    );
    assert.ok(chart);
    return shownInsight(chart, store.insight(CHART), live);
  };

  it("reads one from the run on show, about the group that stands out", async () => {
    const page = await opened();
    await page.store.loadInsight(CHART);
    await page.store.loadInsight(CHART);
    assert.deepEqual(page.explained, [CHART]);
    const insight = shown(page);
    assert.ok(insight?.kind === "observed");
    assert.match(insight.text, /3/);
    assert.deepEqual(insight.about?.group, { key: "1" });
    assert.equal(mayAskAboutChart(page.store.insight(CHART), true), true);
  });

  const totalOf = (
    { store }: Awaited<ReturnType<typeof opened>>,
    chart = TABLE,
  ) => store.insight(chart)?.answer?.explanation.total.value;

  it("explains only what a choice leaves, and forgets it with the choice", async () => {
    const page = await opened();
    const { store } = page;
    await store.loadInsight(TABLE);
    assert.equal(totalOf(page), 4);
    const whole = store.insightKey(TABLE);

    await store.select(CHART, { key: "1" });
    assert.equal(store.insight(TABLE), null);
    assert.notEqual(store.insightKey(TABLE), whole);
    await store.loadInsight(TABLE);
    assert.equal(totalOf(page), 3);
    assert.partialDeepStrictEqual(
      store.insight(TABLE)?.answer?.explanation.choice,
      { field: "priority", key: "1" },
    );

    await store.select(CHART, { key: "2" });
    assert.equal(store.insight(TABLE), null);
    await store.loadInsight(TABLE);
    assert.equal(totalOf(page), 1);

    await store.select(CHART, null);
    assert.equal(store.insightKey(TABLE), whole);
    assert.equal(totalOf(page), 4);
  });

  it("drops an answer that arrives after its choice was left", async () => {
    const page = await opened();
    const { store } = page;
    const late = gate();
    await store.select(CHART, { key: "1" });
    page.net.insightHeld = late.held;
    const reading = store.loadInsight(TABLE);
    await store.select(CHART, { key: "2" });
    await store.select(CHART, { key: "1" });
    late.open();
    await reading;
    assert.equal(store.insight(TABLE), null);
  });

  it("explains a linked choice from the run it was made in, or not at all", async () => {
    const page = await opened();
    const { store, open, runs } = page;
    const from = open().run?.id;
    assert.ok(from);
    await store.select(CHART, { key: "1" });
    await store.followLink();
    assert.deepEqual(open().origin, { chart: CHART, run: from });
    await store.loadInsight(TABLE);
    assert.equal(totalOf(page), 3);

    runs.delete(from);
    await store.loadInsight(CHART);
    assert.deepEqual(shown(page), { kind: "failed" });
    assert.equal(open().report.id, OTHER);
    assert.ok(open().results);
  });

  it("says a marked chart, and what explains it, still covers everything", () => {
    const results = definition.charts.map(read);
    const connected = (effect: "filter" | "highlight") => {
      const chart = session
        .connectReportCharts(
          { connections: [{ from: CHART, to: TABLE, effect }] },
          results,
          { chart: CHART, field: "priority", key: "1" },
        )
        .find(({ result }) => result.chart.id === TABLE);
      assert.ok(chart);
      return chart;
    };
    const whole = t("mobile.customReport.wholeChart");
    assert.ok(effectText(connected("highlight"))?.includes(whole));
    assert.ok(!effectText(connected("filter"))?.includes(whole));

    const choice = { field: "priority", key: "1", label: "P1" } as const;
    const facts = explanationOf(connected("filter").result, "UTC", choice);
    assert.ok(facts.includes("Covers only your choice: P1."));
    assert.ok(!facts.includes("Covers the whole site."));
  });

  it("offers nothing offline, or until every record of a choice is read", async () => {
    const page = await opened();
    await page.store.loadInsight(CHART);
    assert.equal(shown(page, false), null);
    assert.equal(mayAskAboutChart(page.store.insight(CHART), false), false);
    const insight = page.store.insight(CHART);
    assert.equal(shownInsight({ effect: "incomplete" }, insight, true), null);
    assert.ok(shownInsight({ effect: "filter" }, insight, true));
    assert.ok(shownInsight({ effect: "highlight" }, insight, true));
  });

  it("leaves the chart and its records to use by hand with AI off", async () => {
    const page = await opened();
    page.net.ai = false;
    await page.store.loadInsight(CHART);
    assert.equal(shown(page), null);
    assert.equal(mayAskAboutChart(page.store.insight(CHART), true), false);
    await page.store.openRecords({ chart: CHART, group: { key: "1" } });
    assert.equal(codes(page.store.records()?.pages ?? []).length, 3);
  });

  it("drops a dismissed one, and keeps it after a save that failed", async () => {
    const page = await opened();
    await page.store.loadInsight(CHART);
    page.net.insightsDown = true;
    await page.store.dismissInsight(CHART);
    const kept = shown(page);
    assert.ok(kept?.kind === "observed");
    assert.equal(kept.dismissal, "failed");
    page.net.insightsDown = false;
    await page.store.dismissInsight(CHART);
    assert.equal(shown(page), null);
    assert.equal(mayAskAboutChart(page.store.insight(CHART), true), true);
  });

  it("says when it couldn't check, and tries again", async () => {
    const page = await opened();
    page.net.insightsDown = true;
    await page.store.loadInsight(CHART);
    assert.deepEqual(shown(page), { kind: "failed" });
    page.net.insightsDown = false;
    await page.store.loadInsight(CHART);
    assert.equal(shown(page)?.kind, "observed");
  });

  it("closes the report when access ended before the insight was read", async () => {
    const { store, reports } = await opened();
    reports.delete(REPORT);
    await store.loadInsight(CHART);
    assert.deepEqual(store.state(), { kind: "gone" });
    assert.equal(store.insight(CHART), null);
  });

  it("closes the report when access ended before a dismissal", async () => {
    const { store, reports } = await opened();
    await store.loadInsight(CHART);
    reports.delete(REPORT);
    await store.dismissInsight(CHART);
    assert.deepEqual(store.state(), { kind: "gone" });
    assert.equal(store.insight(CHART), null);
  });

  it("checks a refused chart once, not for ever", async () => {
    const page = await opened();
    page.net.insightsGone = true;
    await page.store.loadInsight(CHART);
    assert.equal(page.store.insight(CHART), null);
    await page.store.loadInsight(CHART);
    assert.deepEqual(shown(page), { kind: "failed" });
    assert.equal(page.explained.length, 2);
  });

  it("hides it while access is checked, and drops an answer from before", async () => {
    const page = await opened();
    await page.store.loadInsight(CHART);
    const late = gate();
    page.net.insightHeld = late.held;
    const reading = page.store.loadInsight(TABLE);
    const checking = page.store.recheck();
    assert.equal(page.store.insight(CHART), null);
    await checking;
    late.open();
    await reading;
    assert.equal(page.store.insight(TABLE), null);
    await page.store.loadInsight(CHART);
    assert.equal(shown(page)?.kind, "observed");
  });

  it("reads the figures again when the person may now see others", async () => {
    let orders = many.orders;
    const page = setUp({
      read: (chart) => {
        assert.ok(chart.measure === "backlog_count");
        return session.reportBacklogResult(chart, { ...many, orders });
      },
    });
    await page.store.open(REPORT);
    await settled();
    orders = [order(4, 2)];
    page.finish();
    await page.store.loadInsight(CHART);
    assert.equal(page.store.insight(CHART), null);
    assert.deepEqual(
      shownCharts(page.open()).map((chart) => chart.shown.total.value),
      [1, 1],
    );
  });

  it("draws the words, their records and Dismiss, or another try", () => {
    const pressed: unknown[] = [];
    const draw = (insight: unknown) =>
      last(
        mount(world, "reports/ChartInsight.tsx", "ChartInsight", {
          t,
          TextAction: stub("TextAction"),
        }).show(() => ({
          insight,
          chart: "Sample chart",
          onRetry: () => pressed.push("retry"),
          onRecords: (group: unknown) => pressed.push(group),
          onDismiss: () => pressed.push("dismiss"),
        })),
      );
    const observed = {
      kind: "observed",
      text: "Sample words",
      about: { group: { key: "1" }, label: "P1" },
      dismissal: null,
    };
    for (const { onPress } of named(draw(observed), "TextAction"))
      call(onPress);
    for (const { onPress } of named(draw({ kind: "failed" }), "TextAction"))
      call(onPress);
    assert.deepEqual(pressed, [{ key: "1" }, "dismiss", "retry"]);
    const saving = draw({ ...observed, about: null, dismissal: "saving" });
    assert.equal(named(saving, "TextAction").length, 0);
  });
});

describe("a long run", () => {
  it("goes on after the person leaves, then says it is ready once", async () => {
    const { store, open, net, finish, sources } = setUp();
    net.running = true;
    const opening = store.open(REPORT);
    await settled();
    assert.equal(open().running, true);
    store.leave();
    finish();
    await opening;
    assert.equal(sources.length, 1);
    assert.equal(open().running, false);
    assert.equal(store.ready(), "Sample weekly report");
    store.told();
    assert.equal(store.ready(), null);
  });

  it("cancels on the server and says so", async () => {
    const { store, open, net, cancelled } = setUp();
    net.running = true;
    const opening = store.open(REPORT);
    await settled();
    store.cancel();
    await opening;
    assert.equal(cancelled.length, 1);
    assert.equal(open().problem, "cancelled");
    assert.equal(open().results, null);
  });

  it("keeps nothing when a finished report is left", async () => {
    const { store } = setUp();
    await store.open(REPORT);
    assert.equal(store.ready(), null);
    store.leave();
    assert.deepEqual(store.state(), { kind: "closed" });
  });
});

describe("pinning a published chart", () => {
  it("knows what is pinned, and pins once after a lost answer", async () => {
    const { store, net, pinned } = setUp();
    await store.open(REPORT);
    await settled();
    assert.equal(store.pin(TABLE), "on");
    assert.equal(store.pin(CHART), "off");
    assert.equal(await store.addPin(TABLE), false);

    net.pinsDown = true;
    assert.equal(await store.addPin(CHART), false);
    assert.equal(store.pin(CHART), "failed");
    net.pinsDown = false;
    assert.equal(await store.addPin(CHART), true);
    assert.equal(store.pin(CHART), "on");
    assert.equal(pinned.length, 2);
    assert.deepEqual(pinned[1], pinned[0]);
    assert.equal(pinned[0]?.report_id, REPORT);
    assert.equal(pinned[0]?.chart_id, CHART);
  });

  it("stays closed when the list fails, until a refresh reads it", async () => {
    const { store, net, pinned } = setUp();
    const { listPins } = net;
    await store.open(REPORT);
    await settled();
    assert.equal(store.pin(CHART), "off");

    net.listPins = async () => unreachable;
    await store.refresh();
    await settled();
    assert.equal(store.pin(CHART), "checking");
    assert.equal(store.pin(TABLE), "checking");
    assert.equal(await store.addPin(CHART), false);
    assert.deepEqual(pinned, []);

    net.listPins = listPins;
    await store.refresh();
    await settled();
    assert.equal(store.pin(CHART), "off");
    assert.equal(store.pin(TABLE), "on");
    assert.equal(await store.addPin(CHART), true);
  });

  it("stays closed while the list is read again", async () => {
    const { store, net, pinned } = setUp();
    const { listPins } = net;
    await store.open(REPORT);
    await settled();
    const list = gate();
    net.listPins = async () => {
      await list.held;
      return listPins();
    };
    await store.recheck();
    assert.equal(store.pin(CHART), "checking");
    assert.equal(await store.addPin(CHART), false);
    assert.deepEqual(pinned, []);
    list.open();
    await settled();
    assert.equal(store.pin(CHART), "off");
  });

  it("never lends one report's pins to another with the same charts", async () => {
    const { store, net, open } = setUp();
    await store.open(REPORT);
    await settled();
    await store.select(CHART, { key: "1" });
    net.listPins = async () => unreachable;
    await store.followLink();
    await settled();
    assert.equal(open().report.id, OTHER);
    assert.equal(store.pin(TABLE), "checking");
    assert.equal(store.pin(CHART), "checking");

    net.listPins = async () =>
      ok([homePin(uuid(60), { report_id: REPORT, chart_id: TABLE })]);
    await store.refresh();
    await settled();
    assert.equal(store.pin(TABLE), "off");
  });

  it("ignores a list that answers after a newer one", async () => {
    const { store, net } = setUp();
    const { listPins } = net;
    const old = gate();
    net.listPins = async () => {
      await old.held;
      return ok([]);
    };
    await store.open(REPORT);
    net.listPins = listPins;
    await store.refresh();
    await settled();
    assert.equal(store.pin(TABLE), "on");
    old.open();
    await settled();
    assert.equal(store.pin(TABLE), "on");
  });

  it("keeps a saved pin when a list from before it answers last", async () => {
    const { store, net, pinned } = setUp();
    await store.open(REPORT);
    await settled();
    const add = gate();
    const list = gate();
    net.addHeld = add.held;
    const adding = store.addPin(CHART);
    assert.equal(await store.addPin(CHART), false);
    net.listPins = async () => {
      await list.held;
      return ok([]);
    };
    await store.recheck();
    assert.equal(store.pin(CHART), "saving");

    net.listPins = async () =>
      ok(pinned.map(({ id, ...pin }) => homePin(id, pin)));
    add.open();
    assert.equal(await adding, true);
    list.open();
    await settled();
    assert.equal(store.pin(CHART), "on");
    assert.equal(await store.addPin(CHART), false);
    assert.equal(pinned.length, 1);
  });

  it("holds a save to its report while another is open", async () => {
    const { store, net, open, pinned } = setUp();
    await store.open(REPORT);
    await settled();
    await store.select(CHART, { key: "1" });
    const add = gate();
    net.addHeld = add.held;
    const adding = store.addPin(CHART);
    await store.followLink();
    await settled();
    assert.equal(open().report.id, OTHER);
    assert.equal(store.pin(CHART), "off");
    add.open();
    assert.equal(await adding, true);
    assert.equal(store.pin(CHART), "off");

    net.listPins = async () =>
      ok(pinned.map(({ id, ...pin }) => homePin(id, pin)));
    await store.goBack();
    await settled();
    assert.equal(store.pin(CHART), "on");
  });
});

describe("figures on the phone", () => {
  it("never shows an unknown amount as zero", () => {
    const none = { currency: null };
    assert.notEqual(
      amountText(null, "hours", none),
      amountText(0, "hours", none),
    );
  });

  it("draws a grouped chart as labelled bars on one scale", () => {
    const picture = pictureOf(
      resultOf(showReportChartAs(byPriority, "bar")),
      "UTC",
    );
    assert.ok(picture.kind === "plot");
    assert.equal(picture.line, false);
    assert.deepEqual(picture.series[0]?.values, [2, 1]);
    assert.deepEqual(
      plotRows(picture).map(({ marks }) => marks[0]?.width),
      [1, 0.5],
    );
  });

  it("names each part of a pie", () => {
    const options = newReportChartOptions(byPriority, "pie");
    const picture = pictureOf(resultOf({ ...byPriority, options }), "UTC");
    assert.ok(picture.kind === "plot");
    assert.deepEqual(
      plotRows(picture).map(({ label, marks }) => [
        label,
        marks.map(({ text }) => text),
      ]),
      [
        ["P1", ["2 work orders"]],
        ["P2", ["1 work order"]],
      ],
    );
  });

  it("leaves a gap in a line where a figure is missing", () => {
    const plot: PlotPicture = {
      kind: "plot",
      line: true,
      places: ["Mon", "Tue", "Wed"],
      unfinished: false,
      series: [
        {
          key: "s0",
          label: "Hours",
          before: false,
          color: "iris",
          unit: "hours",
          values: [0, null, 10],
          texts: ["0 h", "No data", "10 h"],
        },
      ],
      notes: [],
    };
    assert.deepEqual(plotRates(plot).rates[0], [0, null, 100]);
    assert.equal(plotRates(plot).zero, 0);
    assert.deepEqual(
      plotRows(plot).map(({ label, marks }) => [label, marks[0]?.text]),
      [
        ["Wed", "10 h"],
        ["Tue", "No data"],
        ["Mon", "0 h"],
      ],
    );
  });

  it("shares one zero between two units, with a return below it", () => {
    const line = (key: string, unit: "hours" | "money", values: number[]) => ({
      key,
      label: key,
      before: false,
      color: "iris" as const,
      unit,
      values,
      texts: values.map(String),
    });
    const { zero, rates } = plotRates({
      kind: "plot",
      line: true,
      places: ["Mon", "Tue", "Wed"],
      unfinished: false,
      series: [
        line("cost", "money", [-50, 0, 100]),
        line("time", "hours", [0, 1, 2]),
      ],
      notes: [],
    });
    assert.equal(Math.round(zero), 33);
    assert.deepEqual(
      rates.map((line) => line.map((rate) => Math.round(rate ?? -1))),
      [
        [0, 33, 100],
        [33, 67, 100],
      ],
    );
  });

  it("says None due for a week with no PM due, and never a zero", () => {
    const cycle = (
      on: string,
      outcome: PmComplianceCycle["outcome"],
    ): PmComplianceCycle => ({
      pm: {
        id: uuid(200),
        number: "PM-1",
        name: "Sample plan",
        kind: "asset",
        mode: "fixed",
      },
      asset: { id: uuid(201), name: "Sample pump", code: null },
      crew: null,
      cycle: 1,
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
    const plain = newReportChart(CHART, "pm_compliance");
    // Dates read newest first, as lines and as columns.
    const rowsOf = (view: "line" | "combo") => {
      const chart = {
        ...plain,
        options: { ...newReportChartOptions(plain, view), interval: "week" },
      } as ReportChart;
      assert.ok(chart.measure === "pm_compliance");
      const picture = pictureOf(
        reportComplianceResult(chart, AT, {
          range: { from: "2026-11-30", to: "2026-12-20", today: "2026-12-20" },
          definition: {
            metric: "On time over due",
            target: null,
            route: "Per stop",
          },
          cycles: [
            cycle("2026-11-30", "overdue"),
            cycle("2026-12-14", "on_time"),
          ],
        }),
        "UTC",
      );
      assert.ok(picture.kind === "plot");
      return plotRows(picture).map(({ marks }) =>
        marks.map(({ text, width }) => [text, width]),
      );
    };
    assert.deepEqual(rowsOf("line"), [
      [["100%", null]],
      [["None due", null]],
      [["0%", null]],
    ]);
    assert.deepEqual(rowsOf("combo"), [
      [
        ["Due: 1 record", 1],
        ["PM compliance: 100%", 1],
      ],
      [
        ["Due: None due", null],
        ["PM compliance: None due", null],
      ],
      [
        ["Due: 1 record", 1],
        ["PM compliance: 0%", null],
      ],
    ]);
  });

  it("filters only the charts that have the field", () => {
    const urgent = withFilter("priority", "1")(byPriority);
    assert.ok(urgent);
    assert.equal(sharedFilter([urgent], "priority"), "1");
    assert.equal(sharedFilter([urgent, byPriority], "priority"), null);
    assert.equal(withFilter("storeroom", uuid(50))(byPriority), null);
  });

  it("refuses dates that run backwards or too long", () => {
    assert.equal(rangeProblem("2026-12-02", "2026-12-02"), null);
    assert.equal(rangeProblem("2026-12-02", "2026-12-01"), "wrongOrder");
    assert.equal(rangeProblem("2010-01-01", "2026-12-01"), "tooLong");
  });
});

const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};
const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter(({ type }) => typeof type === "function" && type.name === name)
    .map(({ props }) => props);
const last = (frames: Drawn[]): Drawn => {
  const drawn = frames.at(-1);
  assert.ok(drawn);
  return drawn;
};
const call = (fn: unknown, ...given: unknown[]) => {
  assert.ok(typeof fn === "function");
  fn(...given);
};

describe("the report library in Views", () => {
  const item = (
    n: number,
    over: Partial<ReportLibraryItem> = {},
  ): ReportLibraryItem => ({
    report_id: uuid(200 + n),
    name: `Sample report ${n}`,
    access: "viewer",
    owner: { person_id: uuid(300), name: "Sample Owner" },
    favorite: false,
    tags: [],
    opened_at: null,
    folder_ids: [],
    ...over,
  });
  const section = (read: () => Promise<unknown>) => {
    const opened: string[] = [];
    const lost: string[] = [];
    const mounted = mount(
      world,
      "reports/ReportLibrarySection.tsx",
      "ReportLibrarySection",
      {
        ...session,
        t,
        readStatus,
        FIRST_REPORTS: 10,
        ...Object.fromEntries(
          [
            "InfoRow",
            "LoadFailed",
            "SearchField",
            "Section",
            "Segments",
            "SkeletonRows",
            "TextAction",
          ].map((name) => [name, stub(name)]),
        ),
      },
    );
    const props = {
      api: { read },
      onOpen: (id: string) => opened.push(id),
      onLost: (error: string) => lost.push(error),
    };
    return { draw: () => last(mounted.show(() => props)), opened, lost };
  };

  it("lists the last opened first, narrows them and opens one", async () => {
    const reports = [
      item(1),
      item(2, { opened_at: AT }),
      item(3, { favorite: true }),
    ];
    const { draw, opened } = section(async () => ok({ reports, folders: [] }));
    assert.equal(named(draw(), "SkeletonRows").length, 1);
    await settled();
    const labels = () => named(draw(), "InfoRow").map(({ label }) => label);
    assert.deepEqual(labels(), [
      "Sample report 2",
      "Sample report 1",
      "Sample report 3",
    ]);
    call(named(draw(), "Segments")[0]?.onChange, "favorites");
    assert.deepEqual(labels(), ["Sample report 3"]);
    call(named(draw(), "InfoRow")[0]?.onPress);
    assert.deepEqual(opened, [uuid(203)]);
    call(named(draw(), "SearchField")[0]?.onChangeText, "no such report");
    assert.deepEqual(labels(), [t("mobile.customReport.library.noMatches")]);
  });

  it("offers another try after a failed read, and reports a lost sign-in", async () => {
    let answer: unknown = unreachable;
    const { draw, lost } = section(async () => answer);
    draw();
    await settled();
    const retry = named(draw(), "LoadFailed")[0]?.onRetry;
    answer = refused("signed_out");
    call(retry);
    await settled();
    assert.deepEqual(lost, ["signed_out"]);
  });
});

describe("a pinned report chart on Home", () => {
  const pin = (report_pin: HomeReportPin): MonitorPin => ({
    report_pin,
    home: {},
    result:
      report_pin.state === "available"
        ? resultOf(resolveHomeReportPin(report_pin, {}))
        : null,
  });
  const slotOf = (data: MonitorPin): MonitorSlot<MonitorPin> => ({
    value: {
      site_id: SITE,
      as_of: AT,
      filters: session.openingBacklogView.filters,
      data,
    },
    failure: null,
    refreshing: false,
    stale: false,
    expired: false,
  });
  const placed = { id: uuid(61), report_id: REPORT, chart_id: CHART };
  const slot = slotOf(
    pin({
      ...placed,
      state: "available",
      report_name: "Sample weekly report",
      chart: byPriority,
      filters: {},
    }),
  );

  it("names its report only while the person may read it", () => {
    const shown = widgetFace(placed.id, slot);
    assert.equal(shown.state, "shown");
    assert.deepEqual(shown.opens, {
      kind: "custom",
      report: REPORT,
      pinned: { chart: CHART, filters: {} },
    });
    const stale = widgetFace(placed.id, { ...slot, stale: true });
    assert.equal(stale.state, "shown");
    assert.equal(stale.opens, null);
    const gone = widgetFace(
      placed.id,
      slotOf(pin({ ...placed, state: "unavailable" })),
    );
    assert.equal(gone.state, "unavailable");
    assert.equal(gone.opens, null);
  });

  it("opens that report from its card", () => {
    const opened: string[] = [];
    const drawn = last(
      mount(
        world,
        "home/HomeWidgets.tsx",
        "HomeWidgets",
        {
          ...session,
          t,
          isCompact,
          authorColor,
          useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
          PLAIN_LAYOUT: {
            layout_id: null,
            placements: [],
            design: session.plainHomeDesign,
            to_add: [],
          },
          homeScreen: () => ({
            tabs: [],
            tab_id: null,
            groups: [
              {
                section: null,
                folded: false,
                widgets: [
                  {
                    pin: { id: placed.id, slot },
                    size: "medium",
                    title: null,
                  },
                ],
              },
            ],
            out_of_sight: [],
            to_add: [],
          }),
          widgetFace,
          TextButton: stub("TextButton"),
        },
        ["home/HomeCards.tsx"],
      ).show(() => ({
        home: {
          monitor: {
            subscribe: () => () => {},
            current: () => ({
              lost: null,
              pins: [{ id: placed.id, slot }],
              widgets: { pins: { value: {}, failure: null, expired: false } },
            }),
          },
          arrange: {
            subscribe: () => () => {},
            state: () => ({ status: "ready", editing: null, saved: null }),
          },
        },
        timeZone: "UTC",
        onOpenBacklog: () => assert.fail("opened Backlog"),
        onOpenCompliance: () => assert.fail("opened PM compliance"),
        onOpenReport: (id: string) => opened.push(id),
      })),
    );
    const link = drawn.parts.find(
      ({ type, props }) =>
        type === "Press" && props.label === t("mobile.customReport.open"),
    );
    call(link?.props.onPress);
    assert.deepEqual(opened, [REPORT]);
  });
});

describe("custom reports in the signed-in app", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const shell = source("shell/PhoneShell.tsx");

  it("open from Reports and from Home, over the tab they came from", () => {
    assert.equal(
      shell.match(/onOpenReport=\{openCustomReport\}/g)?.length,
      2,
      "Home and Reports",
    );
    assert.match(
      shell,
      /<CustomReportScreen\s[\s\S]*?covered=\{pmTrail\.length > 0 \|\| workOrderOpen !== null \|\| jobClosing\}\s*backLabel=\{tabLabels\[tab\]\}/,
    );
  });

  it("open at the chart and filters of the Home pin they came from", () => {
    assert.match(
      shell,
      /\(id: string, pinned: PinnedChart \| null = null\) => \{\s*void reader\.open\(id, null, pinned\);/,
    );
    assert.match(
      source("home/HomePanels.tsx"),
      /<HomeWidgets[\s\S]*?onOpenReport=\{onOpenReport\}/,
    );
  });

  it("hide their record rows while a job or PM covers them", () => {
    assert.match(
      shell,
      /const customCovered =\s*customOpen && \(pmTrail\.length > 0 \|\| workOrderOpen !== null\);/,
    );
    assert.match(shell, /if \(customCovered\) reader\?\.cover\(connected\);/);
  });

  it("belong to one person, site and access, and stop with them", () => {
    assert.match(
      shell,
      /const customOpen = reader !== null && customIn === reader;/,
    );
    assert.match(
      source("SignedIn.tsx"),
      /reportsOverview\?\.reader\.close\(\);/,
    );
  });

  it("read Home's layout again after a chart is pinned", () => {
    assert.match(
      shell,
      /<CustomReportScreen\s[\s\S]*?onPinned=\{\(\) => void phoneHome\?\.layoutChanged\(\)\}/,
    );
  });

  it("rest the tab behind them", () => {
    assert.match(
      shell,
      /const reportOpen =\s*complianceOpen \|\| backlogOpen \|\| customOpen \|\| workReportOpen;/,
    );
    assert.match(shell, /const backlogReading = \{[^}]*customOpen \|\|/);
  });
});
