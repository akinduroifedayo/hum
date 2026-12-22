import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  applyReaderFilters,
  type Backlog,
  type BacklogOrder,
  filterReportChart,
  firstReportPage,
  groupReportChart,
  newReportChart,
  projectReportChart,
  type ReportBacklogResult,
  type ReportChart,
  type ReportDefinition,
  type ReportRun,
  type ReportRunSource,
  reportBacklogResult,
  reportEvidencePage,
  resolveReportDefinition,
  type SavedReport,
} from "@hum/session";
import { newCombination } from "../src/reports/combined/combined-edits.ts";
import { recordRows } from "../src/reports/viewer/record-rows.ts";
import {
  createReportViewer,
  type OpenViewer,
  type ViewerApi,
  viewerCharts,
  viewerCurrent,
  viewerDeliverable,
  viewerSource,
} from "../src/reports/viewer/report-viewer.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const OTHER = uuid(3);
const CHART = uuid(10);
const TABLE = uuid(11);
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
const orders = [order(1, 1), order(2, 1), order(3, 2)];

const byPriority = groupReportChart(
  newReportChart(CHART, "backlog_count"),
  "priority",
);
const definition: ReportDefinition = {
  charts: [byPriority, newReportChart(TABLE, "backlog_count")],
  pages: {
    tabs: [
      {
        id: uuid(20),
        title: "First",
        groups: [
          {
            id: uuid(30),
            title: null,
            blocks: [
              { kind: "chart", chart: CHART, size: { columns: 6, rows: 4 } },
            ],
          },
        ],
      },
      {
        id: uuid(21),
        title: "Second",
        groups: [
          {
            id: uuid(31),
            title: null,
            blocks: [
              { kind: "chart", chart: TABLE, size: { columns: 6, rows: 4 } },
            ],
          },
        ],
      },
    ],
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
  access: "owner",
  definition,
  ...over,
});

function resultOf(chart: ReportChart, first?: number): ReportBacklogResult {
  assert.ok(chart.measure === "backlog_count");
  const backlog: Backlog = {
    state: "available",
    site_id: SITE,
    as_of: AT,
    definition: "Open work orders.",
    orders,
    limits: { count: null, hours: null },
  } as Backlog;
  const whole = reportBacklogResult(chart, backlog);
  return first === undefined ? whole : firstReportPage(whole, first);
}

const refusal = (error: string) => ({ ok: false, error: { error } }) as const;
const settled = () => new Promise((resolve) => setImmediate(resolve));

function setUp({ first }: { first?: number } = {}) {
  const reports = new Map([
    [REPORT, saved()],
    [OTHER, saved({ id: OTHER, name: "Sample linked report" })],
  ]);
  const runs = new Map<string, ReportRun>();
  const sources: ReportRunSource[] = [];
  const cancelled: string[] = [];
  const evidence: unknown[] = [];
  const told: string[] = [];
  const hold = { running: false, outdated: false, offline: false };
  let clock = 0;
  let ids = 1000;

  const api: ViewerApi = {
    open: async (_site, id) => {
      const report = reports.get(id);
      return report ? { ok: true, value: report } : refusal("not_found");
    },
    start: async (_site, id, source) => {
      sources.push(source);
      if (hold.outdated && source.kind === "filtered")
        return refusal("view_outdated");
      const published = resolveReportDefinition(definition);
      const shown =
        source.kind === "filtered"
          ? applyReaderFilters(published, source.filters)
          : published;
      assert.ok(shown);
      const run: ReportRun = {
        id,
        report_id: REPORT,
        name: "Sample weekly report",
        state: hold.running ? "running" : "ready",
        progress: { done: 0, total: 2 },
        started_at: AT,
        finished_at: hold.running ? null : AT,
        results: hold.running
          ? null
          : shown.charts.map((chart) => resultOf(chart, first)),
      };
      runs.set(id, run);
      return { ok: true, value: run };
    },
    run: async (_site, id) => {
      if (hold.offline) return refusal("no_connection");
      const run = runs.get(id);
      return run && reports.has(REPORT)
        ? { ok: true, value: run }
        : refusal("not_found");
    },
    cancel: async (_site, id) => {
      cancelled.push(id);
      const run = runs.get(id);
      if (!run) return refusal("not_found");
      const ended: ReportRun = { ...run, state: "cancelled", results: null };
      runs.set(id, ended);
      return { ok: true, value: ended };
    },
    evidence: async (_site, run, chart, ask) => {
      evidence.push(ask);
      if (hold.offline) return refusal("no_connection");
      const given = runs
        .get(run)
        ?.results?.find((item) => item.chart.id === chart)?.chart;
      return given && reports.has(REPORT)
        ? { ok: true, value: reportEvidencePage(resultOf(given), ask) }
        : refusal("not_found");
    },
  };
  const viewer = createReportViewer({
    site: SITE,
    api,
    onSignedOut: () => told.push("signed out"),
    announce: (report) => told.push(report),
    newId: () => uuid(ids++),
    now: () => clock,
    wait: async () => {
      clock += 5000;
      await settled();
    },
  });
  const open = (): OpenViewer => {
    const state = viewer.current();
    assert.ok(state.kind === "open", state.kind);
    return state;
  };
  return {
    api,
    viewer,
    open,
    reports,
    runs,
    sources,
    cancelled,
    evidence,
    told,
    hold,
  };
}

describe("a custom report on the web", () => {
  it("opens the published report and offers its own run to export and keep", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT);
    assert.deepEqual(sources, [
      { kind: "report", report_id: REPORT, view_id: null },
    ]);
    const deliverable = viewerDeliverable(viewer.current());
    assert.equal(deliverable?.run?.id, open().run?.id);
    assert.deepEqual(deliverable?.saved, { id: REPORT, access: "owner" });
    const current = viewerCurrent(viewer.current());
    assert.ok(current?.kind === "report");
    assert.equal(current.run_id, open().run?.id);
    assert.equal(current.view, null);
  });

  it("counts the combined cards an export or handover leaves out", async () => {
    const { viewer, reports } = setUp();
    await viewer.open(REPORT);
    assert.equal(viewerDeliverable(viewer.current())?.combined, undefined);
    reports.set(
      REPORT,
      saved({
        revision: 2,
        definition: { ...definition, combined: [newCombination(uuid(40))] },
      }),
    );
    await viewer.refresh();
    assert.equal(viewerDeliverable(viewer.current())?.combined, 1);
  });

  it("runs the reader's own filters, and offers them as a view, not a snapshot", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT);
    await viewer.change((chart) => filterReportChart(chart, { priority: "1" }));
    const current = viewerCurrent(viewer.current());
    assert.ok(current?.kind === "report");
    assert.deepEqual(sources.at(-1), {
      kind: "filtered",
      report_id: REPORT,
      filters: { view: current.view, dates: null },
    });
    assert.deepEqual(
      viewerDeliverable(viewer.current())?.source,
      sources.at(-1),
    );
    assert.equal(current.run_id, null);
    assert.deepEqual(Object.keys(current.view?.charts[0] ?? {}).sort(), [
      "columns",
      "dates",
      "filters",
      "id",
      "measure",
      "sort",
    ]);
    const kept = current.view;
    assert.ok(kept);

    await viewer.clearChanges();
    assert.equal(sources.at(-1)?.kind, "report");
    const view = { id: uuid(5), name: "Urgent", revision: 1, definition: kept };
    await viewer.open(REPORT, view);
    assert.deepEqual(sources.at(-1), {
      kind: "report",
      report_id: REPORT,
      view_id: view.id,
    });
    assert.equal(open().savedView?.name, "Urgent");

    await viewer.change((chart) =>
      chart.id === TABLE ? filterReportChart(chart, { priority: "2" }) : null,
    );
    const both = sources.at(-1);
    assert.ok(both?.kind === "filtered");
    assert.deepEqual(
      both.filters.view.charts.map(({ filters }) =>
        "priority" in filters ? filters.priority : undefined,
      ),
      ["1", "2"],
    );
  });

  it("shows the report as published once the reader's filters no longer fit", async () => {
    const { viewer, open, sources, hold } = setUp();
    await viewer.open(REPORT);
    hold.outdated = true;
    await viewer.change((chart) => filterReportChart(chart, { priority: "1" }));
    assert.deepEqual(sources.at(-1), {
      kind: "report",
      report_id: REPORT,
      view_id: null,
    });
    assert.equal(open().notice, "filters_outdated");
    assert.equal(open().problem, null);
    assert.ok(open().run);
  });

  it("shows the report as published when a saved view no longer fits", async () => {
    const { viewer, open } = setUp();
    const gone = newReportChart(uuid(99), "backlog_count");
    const { title: _t, presentation: _p, group: _g, ...settings } = gone;
    assert.ok(settings.measure === "backlog_count");
    await viewer.open(REPORT, {
      id: uuid(5),
      name: "Old",
      revision: 1,
      definition: { charts: [settings] },
    });
    assert.equal(open().savedView, null);
    assert.equal(open().notice, "view_outdated");
  });
});

describe("a report opened from its pin on Home", () => {
  const pinned = { chart: TABLE, filters: { priority: "1" } };

  it("shows the pinned chart's page with the pin's filters on that chart", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT, null, pinned);
    assert.equal(open().tab, uuid(21));
    const source = sources.at(-1);
    assert.ok(source?.kind === "filtered");
    assert.deepEqual(
      source.filters.view.charts.map(({ id }) => id),
      [TABLE],
    );
    const totals = new Map(
      open().results?.map((result) => [
        result.chart.id,
        projectReportChart(result).total.value,
      ]),
    );
    assert.equal(totals.get(TABLE), 2);
    assert.equal(totals.get(CHART), 3);
    await viewer.openRecords({ chart: TABLE, group: null });
    assert.equal(viewer.records.current()?.ask.chart, TABLE);

    await viewer.recheck();
    assert.equal(sources.length, 1);
    assert.deepEqual(viewerSource(open()), source);

    await viewer.clearChanges();
    assert.equal(sources.at(-1)?.kind, "report");
  });

  it("runs the published report when the pin changes nothing", async () => {
    const { viewer, sources } = setUp();
    await viewer.open(REPORT, null, { chart: TABLE, filters: {} });
    assert.deepEqual(sources, [
      { kind: "report", report_id: REPORT, view_id: null },
    ]);
  });

  it("says so when the published report no longer has the chart", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT, null, { ...pinned, chart: uuid(99) });
    assert.equal(open().notice, "filters_outdated");
    assert.equal(open().tab, uuid(20));
    assert.equal(sources.at(-1)?.kind, "report");
  });

  it("shows and runs nothing once access has ended", async () => {
    const { viewer, reports, sources } = setUp();
    reports.delete(REPORT);
    await viewer.open(REPORT, null, pinned);
    assert.deepEqual(viewer.current(), { kind: "gone" });
    assert.deepEqual(sources, []);
  });
});

describe("access that ends", () => {
  it("keeps nothing of the report when a check on return is refused", async () => {
    const { viewer, reports } = setUp();
    await viewer.open(REPORT);
    await viewer.openRecords({ chart: CHART, group: null });
    reports.delete(REPORT);
    await viewer.recheck();
    assert.deepEqual(viewer.current(), { kind: "gone" });
    assert.equal(viewer.records.current(), null);
    assert.equal(viewerDeliverable(viewer.current()), null);
    assert.equal(viewerCurrent(viewer.current()), null);
  });

  it("closes the report when a page of its records is refused", async () => {
    const { viewer, reports } = setUp({ first: 1 });
    await viewer.open(REPORT);
    reports.delete(REPORT);
    await viewer.openRecords({ chart: CHART, group: null });
    await settled();
    assert.deepEqual(viewer.current(), { kind: "gone" });
  });

  for (const { name, picked } of [
    { name: "a whole chart", picked: false },
    { name: "a chart another one filters", picked: true },
  ]) {
    it(`never shows the first records of ${name} it already holds`, async () => {
      const { viewer, open, reports } = setUp();
      await viewer.open(REPORT);
      if (picked) await viewer.select(CHART, { key: "1" });
      assert.ok(
        open().results?.every(
          (result) => result.source === "backlog" && !result.page,
        ),
      );
      let shown = 0;
      viewer.records.subscribe(() => {
        shown += viewer.records.current()?.pages.length ?? 0;
      });
      reports.delete(REPORT);
      await viewer.openRecords({ chart: TABLE, group: null });
      await settled();
      assert.equal(shown, 0);
      assert.equal(viewer.records.current(), null);
      assert.deepEqual(viewer.current(), { kind: "gone" });
    });

    it(`shows no records of ${name} offline, and keeps the reader's place`, async () => {
      const { viewer, open, sources, hold } = setUp();
      await viewer.open(REPORT);
      await viewer.change((chart) =>
        chart.id === TABLE ? filterReportChart(chart, { priority: "1" }) : null,
      );
      if (picked) await viewer.select(CHART, { key: "1" });
      viewer.showTab(uuid(21));
      const before = open();
      const started = sources.length;
      hold.offline = true;
      await viewer.openRecords({ chart: TABLE, group: null });
      assert.equal(viewer.records.current()?.problem, "offline");
      assert.deepEqual(viewer.records.current()?.pages, []);
      assert.deepEqual(open(), before);

      hold.offline = false;
      await viewer.records.more();
      const [page] = viewer.records.current()?.pages ?? [];
      assert.equal(page?.rows.length, 2);
      assert.deepEqual(open(), before);
      assert.equal(sources.length, started);
    });
  }

  it("asks again each time records are opened", async () => {
    const { viewer, reports } = setUp();
    await viewer.open(REPORT);
    await viewer.openRecords({ chart: CHART, group: null });
    assert.equal(viewer.records.current()?.pages[0]?.rows.length, 3);
    viewer.records.close();
    reports.delete(REPORT);
    await viewer.openRecords({ chart: CHART, group: null });
    await settled();
    assert.deepEqual(viewer.current(), { kind: "gone" });
  });

  it("filters the rows the reader may see now, not the ones it holds", async () => {
    const { viewer, open, runs } = setUp();
    await viewer.open(REPORT);
    await viewer.select(CHART, { key: "1" });
    const { run } = open();
    assert.ok(run?.results);
    runs.set(run.id, {
      ...run,
      results: run.results.map((result) =>
        result.source === "backlog"
          ? {
              ...result,
              backlog: { ...result.backlog, orders: orders.slice(1) },
            }
          : result,
      ),
    });
    await viewer.openRecords({ chart: TABLE, group: null });
    const [page] = viewer.records.current()?.pages ?? [];
    assert.ok(page);
    assert.deepEqual(
      recordRows(page, "UTC").map(({ orders: [first] }) => first?.code),
      ["WO-2"],
    );
  });

  it("closes its report when a download from it is refused", () => {
    const hook = readFileSync(
      new URL("../src/reports/viewer/useReportViewer.ts", import.meta.url),
      "utf8",
    );
    assert.match(
      hook,
      /kind === "gone" && was !== "gone"\) void viewer\.recheck/,
    );
  });
});

describe("a role change at the same site", () => {
  const holding = <A extends unknown[], T>(read: (...at: A) => Promise<T>) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      read: async (...at: A) => {
        const answer = await read(...at);
        await held;
        return answer;
      },
      release,
    };
  };

  it("hides every figure at once, then shows what the person may see now", async () => {
    const { viewer, open, runs, sources } = setUp();
    await viewer.open(REPORT);
    await viewer.change((chart) => filterReportChart(chart, { priority: "1" }));
    await viewer.openRecords({ chart: TABLE, group: null });
    const { run, definition: chosen } = open();
    assert.ok(run?.results);
    const allowed = run.results.filter((result) => result.chart.id === TABLE);
    runs.set(run.id, { ...run, results: allowed });
    const started = sources.length;

    const reading = viewer.reauthorize();
    assert.deepEqual(viewer.current(), { kind: "opening" });
    assert.equal(viewer.records.current(), null);
    assert.equal(viewerDeliverable(viewer.current()), null);
    await reading;
    assert.deepEqual(open().results, allowed);
    assert.deepEqual(open().definition, chosen);
    assert.equal(viewer.records.current()?.ask.chart, TABLE);
    assert.equal(sources.length, started);
  });

  it("drops a run started under the old roles and says nothing of it", async () => {
    const { viewer, open, runs, cancelled, told, hold } = setUp();
    hold.running = true;
    const old = viewer.open(REPORT);
    await settled();
    const [first] = runs.keys();
    assert.ok(first && open().running);
    hold.running = false;
    await viewer.reauthorize();
    await old;
    assert.deepEqual(cancelled, [first]);
    assert.notEqual(open().run?.id, first);
    assert.deepEqual(told, []);
  });

  it("ignores a report the old roles were still opening", async () => {
    const { api, viewer } = setUp();
    const stale = holding(api.open);
    api.open = stale.read;
    const old = viewer.open(REPORT);
    api.open = async () => refusal("access_refused");
    await viewer.reauthorize();
    stale.release();
    await old;
    assert.deepEqual(viewer.current(), { kind: "gone" });
  });

  it("ignores the rest of a chart read under the old roles", async () => {
    const { api, viewer, open } = setUp({ first: 1 });
    await viewer.open(REPORT);
    const stale = holding(api.evidence);
    api.evidence = stale.read;
    const old = viewer.select(CHART, { key: "1" });
    assert.ok(
      viewerCharts(open()).some(({ effect }) => effect === "incomplete"),
    );
    api.evidence = async () => refusal("server_error");
    await viewer.reauthorize();
    const { results } = open();
    stale.release();
    await old;
    assert.equal(open().results, results);
  });

  it("opens nothing that was closed", async () => {
    const { viewer, sources } = setUp();
    await viewer.reauthorize();
    assert.deepEqual(viewer.current(), { kind: "closed" });
    assert.deepEqual(sources, []);
  });
});

describe("records and the way back", () => {
  it("returns to the same page, choice and records without a new run", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT);
    await viewer.select(CHART, { key: "1" });
    await viewer.openRecords({ chart: TABLE, group: null });
    const run = open().run?.id;
    assert.equal(open().tab, uuid(21));
    await viewer.recheck();
    assert.equal(open().run?.id, run);
    assert.equal(sources.length, 1);
    assert.equal(open().tab, uuid(21));
    assert.equal(open().selection?.key, "1");
    assert.equal(viewer.records.current()?.ask.chart, TABLE);
  });

  it("shows only the chosen group's records in a connected chart", async () => {
    const { viewer } = setUp({ first: 1 });
    await viewer.open(REPORT);
    await viewer.select(CHART, { key: "1" });
    await viewer.openRecords({ chart: TABLE, group: null });
    const [page] = viewer.records.current()?.pages ?? [];
    assert.ok(page);
    assert.deepEqual(
      recordRows(page, "UTC").map(({ orders: [first] }) => first?.code),
      ["WO-1", "WO-2"],
    );
  });

  it("opens a linked report and comes back to the choice it left", async () => {
    const { viewer, open, sources } = setUp();
    await viewer.open(REPORT);
    await viewer.select(CHART, { key: "1" });
    await viewer.followLink();
    assert.equal(open().report.id, OTHER);
    const source = sources.at(-1);
    assert.ok(source && "report_id" in source);
    assert.equal(source.report_id, OTHER);
    assert.equal(open().back, "Sample weekly report");
    assert.deepEqual(open().arrived, { field: "priority", key: "1" });
    assert.ok(viewerCharts(open()).every(({ effect }) => effect === "filter"));
    await viewer.goBack();
    assert.equal(open().report.id, REPORT);
    assert.equal(open().selection?.key, "1");
  });

  it("stays put when the linked report isn't open to the reader", async () => {
    const { viewer, open, reports } = setUp();
    await viewer.open(REPORT);
    await viewer.select(CHART, { key: "1" });
    reports.delete(OTHER);
    await viewer.followLink();
    assert.equal(open().report.id, REPORT);
    assert.equal(open().notice, "link_gone");
  });
});

describe("a long run", () => {
  it("goes on while the person is away, then tells them", async () => {
    const { viewer, open, runs, hold, told, sources } = setUp();
    hold.running = true;
    const opening = viewer.open(REPORT);
    await settled();
    assert.equal(open().running, true);
    await viewer.recheck();
    assert.equal(sources.length, 1);
    for (const [id, run] of runs)
      runs.set(id, {
        ...run,
        state: "ready",
        finished_at: AT,
        results: definition.charts.map((chart) => resultOf(chart)),
      });
    await opening;
    assert.equal(open().running, false);
    assert.deepEqual(told, ["Sample weekly report"]);
  });

  it("cancels on the server and says so", async () => {
    const { viewer, open, hold, cancelled } = setUp();
    hold.running = true;
    const opening = viewer.open(REPORT);
    await settled();
    viewer.cancel();
    await opening;
    assert.equal(cancelled.length, 1);
    assert.equal(open().problem, "cancelled");
    assert.equal(open().results, null);
  });
});

describe("the Shell", () => {
  const shell = readFileSync(
    new URL("../src/shell/Shell.tsx", import.meta.url),
    "utf8",
  );
  const between = (start: string, end: string) => {
    const from = shell.indexOf(start);
    assert.ok(from >= 0, start);
    return shell.slice(from, shell.indexOf(end, from));
  };

  it("mounts the library, viewer, run, builder and snapshot once each", () => {
    for (const part of [
      "ReportLibrary",
      "ReportPage",
      "ReportRunPage",
      "ReportAuthoringPage",
      "ReportSnapshotPage",
    ])
      assert.equal(
        shell.match(new RegExp(`<${part}\\b`, "g"))?.length,
        1,
        part,
      );
  });

  it("asks about unsaved edits before the library opens anything", () => {
    const library = between("<ReportLibrary", "<Toast");
    for (const way of [
      "onOpenBacklogView",
      "onOpenPmView",
      "onOpenReport",
      "onStartReport",
      "onOpenDraft",
      "onOpenSnapshot",
    ])
      assert.match(library, new RegExp(`${way}=\\{[^=]*=>\\s*guard\\(`), way);
  });

  it("checks access again on the way back from a record", () => {
    assert.match(
      shell,
      /if \(place\.kind === "report"\) void viewer\.recheck\(\);/,
    );
    assert.match(
      shell,
      /if \(place\.kind === "run"\) void runViewer\.recheck\(\);/,
    );
    assert.match(
      shell,
      /if \(reportSource\.view === "custom"\) \{\s*showReportPlace\(reportSource\.place\);/,
    );
  });

  it("opens an emailed report only at its own site", () => {
    assert.match(shell, /if \(pendingReport\?\.siteId !== site\.id\) return;/);
  });

  it("leaves Ask's backlog question to the Backlog report", () => {
    assert.match(shell, /reportView === "backlog" && !reportPage\s*\?/);
  });
});
