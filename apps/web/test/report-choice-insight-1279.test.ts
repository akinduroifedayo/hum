import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import {
  type BacklogOrder,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportRun,
  reportBacklogResult,
  type SavedReport,
  startReportPages,
} from "@hum/session";
import ts from "typescript";
import {
  createReportViewer,
  type ViewerApi,
} from "../src/reports/viewer/report-viewer.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ReportPage } = await import("../src/reports/viewer/ReportPage.tsx");

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const REPORT = uuid(2);
const OTHER = uuid(3);
const SOURCE = uuid(10);
const NARROWED = uuid(11);
const MARKED = uuid(12);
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
const chartOf = (id: string, title: string): ReportChart => ({
  ...groupReportChart(newReportChart(id, "backlog_count"), "priority"),
  title,
});
const charts = [
  chartOf(SOURCE, "Chosen from"),
  chartOf(NARROWED, "Narrowed jobs"),
  chartOf(MARKED, "Marked jobs"),
];
let blocks = 200;
const definition: ReportDefinition = {
  charts,
  pages: {
    ...startReportPages(charts, () => uuid(blocks++)),
    connections: [
      { from: SOURCE, to: NARROWED, effect: "filter" },
      { from: SOURCE, to: MARKED, effect: "highlight" },
    ],
    links: [
      { from: SOURCE, report: OTHER, pass: { dates: false, filters: [] } },
    ],
  },
};
const resultOf = (chart: ReportChart) => {
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, {
    state: "available",
    site_id: uuid(1),
    as_of: AT,
    definition: "Open work orders.",
    orders: [order(1, 1), order(2, 1), order(3, 2)],
    limits: { count: null, hours: null },
  });
};

async function opened() {
  const saved = (id: string, name: string): SavedReport => ({
    id,
    name,
    revision: 1,
    access: "viewer",
    definition,
  });
  const reports = new Map([
    [REPORT, saved(REPORT, "Sample report")],
    [OTHER, saved(OTHER, "Sample linked report")],
  ]);
  const runs = new Map<string, ReportRun>();
  const no = { ok: false, error: { error: "not_found" } } as const;
  let ids = 1000;
  const api: ViewerApi = {
    open: async (_site, id) => {
      const report = reports.get(id);
      return report ? { ok: true, value: report } : no;
    },
    start: async (_site, id, source) => {
      const run: ReportRun = {
        id,
        report_id: "report_id" in source ? source.report_id : null,
        name: "Sample report",
        state: "ready",
        progress: { done: 3, total: 3 },
        started_at: AT,
        finished_at: AT,
        results: charts.map(resultOf),
      };
      runs.set(id, run);
      return { ok: true, value: run };
    },
    run: async (_site, id) => {
      const run = runs.get(id);
      return run ? { ok: true, value: run } : no;
    },
    cancel: async () => no,
    evidence: async () => no,
  };
  const viewer = createReportViewer({
    site: uuid(1),
    api,
    onSignedOut: () => assert.fail("signed out"),
    announce: () => {},
    newId: () => uuid(ids++),
    wait: async () => {},
  });
  await viewer.open(REPORT);
  const page = (): string =>
    renderToStaticMarkup(
      createElement(ReportPage, {
        control: { viewer, state: viewer.current() },
        site: uuid(1),
        siteName: "Sample site",
        timeZone: "UTC",
        online: true,
        headerActions: null,
        fileStatus: null,
        scroll: { current: null },
        leaveGuard: { current: null },
        onUnsaved: () => {},
        onBack: () => {},
        onOpenBuilder: () => {},
      }),
    );
  return { viewer, page };
}

const explained = (html: string) =>
  [...html.matchAll(/aria-label="Explain ([^"]+)"/g)].map(([, name]) => name);
const names = charts.map(({ title }) => title);

describe("Explain while a choice is on", () => {
  it("stays on every chart, and says which one still shows everything", async () => {
    const { viewer, page } = await opened();
    const whole = t("web.report-viewer.wholeChart");
    assert.deepEqual(explained(page()), names);
    assert.ok(!page().includes(whole));

    await viewer.select(SOURCE, { key: "1" });
    const html = page();
    assert.deepEqual(explained(html), names);
    assert.equal(html.split(whole).length, 2);
    assert.ok(html.indexOf(whole) > html.indexOf("Marked jobs"));
  });

  it("stays on the charts a followed link narrows, and knows where it came from", async () => {
    const { viewer, page } = await opened();
    const before = viewer.current();
    assert.ok(before.kind === "open" && before.run);
    await viewer.select(SOURCE, { key: "1" });
    await viewer.followLink();
    const state = viewer.current();
    assert.ok(state.kind === "open");
    assert.deepEqual(state.origin, { chart: SOURCE, run: before.run.id });
    assert.deepEqual(explained(page()), names);

    await viewer.select("", null);
    const cleared = viewer.current();
    assert.ok(cleared.kind === "open");
    assert.equal(cleared.origin, null);
  });
});
