import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogAnswer,
  type BacklogOrder,
  filterBacklog,
  judgeBacklogSelection,
  openingReportOverviewSettings,
  type PmComplianceAnswer,
  type SavedReportOverviewView,
} from "@hum/session";
import ts from "typescript";
import { createReportOverviewViewsApi } from "../src/report-overview-views-api.ts";
import {
  createOverviewHistoryApi,
  readOverviewHistory,
} from "../src/reports/overview/overview-history-api.ts";
import {
  chooseOverviewOpenedBy,
  type OverviewSource,
  type OverviewView,
  openingOverviewView,
  overviewGap,
  overviewGroups,
  overviewInstant,
  overviewInstants,
  overviewLead,
  overviewOpened,
  overviewOpenedOn,
  overviewOpenRecords,
  overviewPmRange,
  overviewSort,
  overviewTicks,
  overviewTrend,
  sameOverviewSettings,
  sortOverview,
  toggleOverviewFilter,
} from "../src/reports/overview/overview-model.ts";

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
const { ReportsOverview, OrdersTable } = await import(
  "../src/reports/overview/ReportsOverview.tsx"
);
const { OverviewInspector } = await import(
  "../src/reports/overview/OverviewInspector.tsx"
);
const { overviewCsv, overviewFile } = await import(
  "../src/reports/overview/overview-file.ts"
);
const { readOverviewLayout, saveOverviewLayout } = await import(
  "../src/reports/overview/useOverviewLayout.ts"
);

const AS_OF = "2026-12-21T15:00:00.000Z";
const order = (
  id: string,
  title: string,
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (
  orders: BacklogOrder[],
  over: Partial<Backlog> = {},
): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of: AS_OF,
  definition: "Definition words.",
  orders,
  limits: { count: null, hours: null },
  ...over,
});
const unavailable: BacklogAnswer = {
  state: "unavailable",
  site_id: "site-1",
  as_of: AS_OF,
  definition: "Definition words.",
  reason: "before_history",
  recorded_from: "2026-12-10T15:00:00.000Z",
};
const belt = order("1", "Inspect belt", {
  priority: 1,
  assigned: [{ id: "p-1", name: "Dana Reyes" }],
});
const guard = order("2", "Fix guard");
const gone = order("3", "Replace seal");
const readings = (byWeek: Record<number, BacklogAnswer>) =>
  new Map(
    Object.entries(byWeek).map(([ago, answer]) => [
      overviewInstant(AS_OF, Number(ago)),
      answer,
    ]),
  );
const four: OverviewView = { ...openingOverviewView, weeks: 4 };
const source = (over: Partial<OverviewSource> = {}): OverviewSource => ({
  backlog: backlog([belt, guard]),
  anchor: AS_OF,
  readings: new Map(),
  opened: null,
  view: four,
  timeZone: "America/Chicago",
  ...over,
});
/** Belt opened 20 days ago late in the site's evening, guard 3 days ago, seal never dated. */
const opened = overviewOpened(
  [
    { id: "1", target_from: "2026-12-02T03:00:00.000Z" },
    { id: "2", target_from: "2026-12-18T15:00:00.000Z" },
    { id: "closed", target_from: "2026-01-01T00:00:00.000Z" },
  ],
  [belt, guard, gone],
  "America/Chicago",
);
const ids = (orders: readonly { id: string }[]) => orders.map(({ id }) => id);
const pmAnswer = (rate: number, target: number | null) =>
  ({
    site: {
      due: 20,
      left_out: 0,
      rate,
      counts: { on_time: rate / 5 },
      target,
      state:
        target === null
          ? "no_target_set"
          : rate < target
            ? "below_target"
            : "on_target",
    },
  }) as unknown as PmComplianceAnswer;

describe("the overview's numbers", () => {
  it("keeps zero, a date without records and an unread date apart", () => {
    const points = overviewTrend(
      source({
        readings: readings({ 1: backlog([]), 2: unavailable }),
      }),
    );
    assert.deepEqual(
      points.map(({ ago, current }) => [ago, current.reading]),
      [
        [3, { kind: "unread" }],
        [2, { kind: "unrecorded" }],
        [1, { kind: "count", count: 0 }],
        [0, { kind: "count", count: 2 }],
      ],
    );
    assert.equal(points[2]?.current.day, "2026-12-14");
    assert.equal(points[2]?.previous.day, "2026-11-16");
  });

  it("says when records start, and only about dates it shows", () => {
    const early = source({ readings: readings({ 5: unavailable }) });
    assert.deepEqual(overviewGap(early, true), { recordedFrom: "2026-12-10" });
    assert.equal(overviewGap(early, false), null);
  });

  it("reads each earlier week of both periods once", () => {
    const instants = overviewInstants(AS_OF, 4);
    assert.equal(instants.length, 7);
    assert.equal(instants[0], "2026-12-14T15:00:00.000Z");
    assert.deepEqual(overviewPmRange("2026-12-21", 4), {
      kind: "dates",
      from: "2026-11-24",
      to: "2026-12-21",
    });
  });

  it("takes the opened date from the work order, on the site's own day", () => {
    assert.deepEqual([...opened.keys()], ["1", "2"]);
    const on = overviewOpenedOn(source({ opened }));
    assert.deepEqual(on?.("1"), { day: "2026-12-01", days: 20 });
    assert.deepEqual(on?.("2"), { day: "2026-12-18", days: 3 });
    assert.equal(on?.("3"), null);
    assert.equal(overviewOpenedOn(source()), null);
  });

  it("lists work opened on or before a date, and counts what has no date", () => {
    const view = chooseOverviewOpenedBy(four, 1);
    const all = { backlog: backlog([belt, guard, gone]), view };
    const picked = overviewOpenRecords(source({ ...all, opened }));
    assert.deepEqual(ids(picked.orders), ["1"]);
    assert.equal(picked.undated, 1);
    assert.equal(overviewOpenRecords(source(all)).orders.length, 3);
    assert.equal(chooseOverviewOpenedBy(view, 1).openedBy, null);
  });

  it("groups by age, narrows to one age and puts the oldest first", () => {
    const all = { backlog: backlog([gone, guard, belt]), opened };
    assert.deepEqual(
      overviewGroups(source(all), "age").map(({ id, orders }) => [
        id,
        ids(orders),
      ]),
      [
        ["week", ["2"]],
        ["fortnight", []],
        ["month", ["1"]],
        ["older", []],
        ["unknown", ["3"]],
      ],
    );
    assert.deepEqual(overviewGroups(source(), "age"), []);
    const month = toggleOverviewFilter(four, "age", "month");
    assert.deepEqual(
      ids(overviewOpenRecords(source({ ...all, view: month })).orders),
      ["1"],
    );
    const sorted = sortOverview(four, four.backlog.sort, "opened");
    const listed = source({ ...all, view: sorted });
    assert.deepEqual(ids(overviewOpenRecords(listed).orders), ["1", "2", "3"]);
    const turned = sortOverview(sorted, overviewSort(listed), "opened");
    assert.deepEqual(
      ids(overviewOpenRecords(source({ ...all, view: turned })).orders),
      ["2", "1", "3"],
    );
  });

  it("filters the trend and the records, but keeps every priority's bar", () => {
    const view = toggleOverviewFilter(four, "priority", "1");
    const filtered = source({
      view,
      readings: readings({ 4: backlog([belt, guard, gone]) }),
    });
    assert.equal(overviewOpenRecords(filtered).orders.length, 1);
    assert.deepEqual(overviewTrend(filtered).at(-1)?.current.reading, {
      kind: "count",
      count: 1,
    });
    assert.deepEqual(
      overviewGroups(filtered, "priority").map(({ orders, before }) => [
        orders.length,
        before,
      ]),
      [
        [1, 1],
        [1, 2],
        [0, 0],
        [0, 0],
      ],
    );
    assert.equal(
      toggleOverviewFilter(view, "priority", "1").backlog.filters.priority,
      null,
    );
  });

  it("keeps work with no one assigned in the people breakdown", () => {
    assert.deepEqual(
      overviewGroups(source(), "assignee").map(({ id, orders, before }) => [
        id,
        orders.length,
        before,
      ]),
      [
        ["p-1", 1, null],
        [null, 1, null],
      ],
    );
  });

  it("gives amber to the largest miss for its target, PM first on a tie", () => {
    const orders = [belt, guard, gone];
    const judged = (count: number) =>
      judgeBacklogSelection({ scope: "site", orders }, { count, hours: null });
    assert.equal(overviewLead(orders, judged(1), pmAnswer(80, 90)), "count");
    assert.equal(overviewLead(orders, judged(2), pmAnswer(50, 100)), "pm");
    assert.equal(overviewLead(orders, judged(9), pmAnswer(95, 90)), null);
    assert.equal(overviewLead(orders, null, null), null);
  });

  it("turns a column round, and opens labour with the most hours first", () => {
    const first = sortOverview(
      { ...four, openedSort: "asc" },
      { field: "opened", direction: "asc" },
      "labour",
    );
    assert.equal(first.openedSort, null);
    assert.deepEqual(first.backlog.sort, {
      field: "labour",
      direction: "desc",
    });
    assert.deepEqual(
      sortOverview(first, first.backlog.sort, "labour").backlog.sort,
      { field: "labour", direction: "asc" },
    );
  });

  it("draws whole-number ticks above the highest mark", () => {
    assert.deepEqual(overviewTicks(0), [0, 1]);
    for (const peak of [1, 7, 12, 99, 480]) {
      const ticks = overviewTicks(peak);
      assert.ok((ticks.at(-1) ?? 0) > peak, String(peak));
      assert.ok(ticks.every(Number.isInteger), String(peak));
      assert.ok(ticks.length <= 6, String(peak));
    }
  });
});

describe("the earlier readings", () => {
  it("asks for Backlog on that date", async () => {
    const asked: string[] = [];
    const answer = await createOverviewHistoryApi(async (path) => {
      asked.push(String(path));
      return new Response(JSON.stringify(unavailable), { status: 200 });
    }).at("site-1", AS_OF);
    assert.deepEqual(asked, [
      "/api/sites/site-1/backlog?at=2026-12-21T15%3A00%3A00.000Z",
    ]);
    assert.deepEqual(answer, { ok: true, value: unavailable });
  });

  it("keeps the dates that load when one fails, a few at a time", async () => {
    let running = 0;
    let most = 0;
    const answer = await readOverviewHistory(
      overviewInstants(AS_OF, 12),
      async (at) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((done) => setImmediate(done));
        running -= 1;
        return at === overviewInstant(AS_OF, 3)
          ? { ok: false, error: { error: "server_error" } }
          : { ok: true, value: backlog([]) };
      },
    );
    assert.equal(answer.readings.size, 22);
    assert.equal(answer.error, "server_error");
    assert.equal(most, 4);
  });

  it("stops and keeps nothing once access ends", async () => {
    let asked = 0;
    const answer = await readOverviewHistory(
      overviewInstants(AS_OF, 12),
      async () => {
        asked += 1;
        return asked === 1
          ? { ok: true, value: backlog([belt]) }
          : { ok: false, error: { error: "not_found" } };
      },
    );
    assert.equal(answer.error, "not_found");
    assert.equal(answer.readings.size, 0);
    assert.ok(asked < 23);
  });
});

describe("the CSV file", () => {
  it("quotes every cell and never lets one run as a formula", () => {
    assert.equal(
      overviewCsv([['Say "go"', "=SUM(A1)", " +1", "-2", "@x", "3, 4"]]),
      '\uFEFF"Say ""go""","\'=SUM(A1)","\' +1","\'-2","\'@x","3, 4"\r\n',
    );
  });

  it("holds the rows on screen in their order, with the same words", async () => {
    const shown = source({
      backlog: backlog([guard, belt, gone]),
      opened,
      view: { ...four, openedSort: "asc" },
    });
    const file = overviewFile(
      {
        records: "open",
        orders: overviewOpenRecords(shown).orders,
        openedOn: overviewOpenedOn(shown),
        day: "2026-12-21",
      },
      "America/Chicago",
    );
    assert.equal(file.name, "Hum open work 2026-12-21.csv");
    const lines = (await file.blob.text()).trimEnd().split("\r\n");
    assert.equal(lines.length, 4);
    assert.match(lines[0] ?? "", /"Opened","Days open","Labour"$/);
    assert.match(
      lines[1] ?? "",
      /^"WO-1","Inspect belt",.*"Dana Reyes",.*"1 Dec 2026","20",/,
    );
    assert.match(lines[2] ?? "", /"Fix guard"/);
    assert.match(lines[3] ?? "", /"Replace seal",.*"Not available","",/);
  });

  it("leaves the opened columns out while the screen does", async () => {
    const file = overviewFile(
      { records: "open", orders: [belt], openedOn: null, day: "2026-12-21" },
      "America/Chicago",
    );
    assert.doesNotMatch(await file.blob.text(), /Opened|Days open/);
  });
});

describe("the saved layout", () => {
  const mine: SavedReportOverviewView = {
    id: "layout-1",
    revision: 3,
    name: "overview",
    settings: { ...openingReportOverviewSettings, style: "bars" },
  };
  const answering = (status: number, body: unknown) => {
    const sent: { path: string; body: unknown }[] = [];
    const api = createReportOverviewViewsApi(async (path, init) => {
      sent.push({
        path: String(path),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify(body), { status });
    });
    return { api, sent };
  };

  it("tells no saved layout from one that didn't load", async () => {
    const none = await readOverviewLayout(
      answering(200, { views: [] }).api,
      "site-1",
    );
    assert.deepEqual(none, { ok: true, value: { saved: null } });
    const failed = await readOverviewLayout(answering(500, {}).api, "site-1");
    assert.equal(failed.ok, false);
    const found = await readOverviewLayout(
      answering(200, { views: [mine] }).api,
      "site-1",
    );
    assert.deepEqual(found, { ok: true, value: { saved: mine } });
  });

  it("saves over the revision it read, and names a first one itself", async () => {
    const draft = { ...openingReportOverviewSettings, title: " Line 3 " };
    const saved = {
      ...mine,
      revision: 4,
      settings: { ...draft, title: "Line 3" },
    };
    const { api, sent } = answering(200, saved);
    assert.deepEqual(
      await saveOverviewLayout(api, "site-1", { saved: mine }, "new", draft),
      { state: "saved", view: saved },
    );
    await saveOverviewLayout(api, "site-1", { saved: null }, "new", draft);
    assert.deepEqual(
      sent.map(({ path, body }) => [
        path,
        (body as { revision: number }).revision,
      ]),
      [
        ["/api/sites/site-1/report-overview-views/layout-1", 3],
        ["/api/sites/site-1/report-overview-views/new", 0],
      ],
    );
    assert.deepEqual(sent[0]?.body, {
      name: "overview",
      revision: 3,
      settings: { ...draft, title: "Line 3" },
    });
  });

  it("never calls a save that lost to another device saved", async () => {
    const save = (status: number, body: unknown) =>
      saveOverviewLayout(
        answering(status, body).api,
        "site-1",
        { saved: mine },
        "new",
        openingReportOverviewSettings,
      );
    for (const error of [
      "report_overview_view_changed",
      "report_overview_view_name_taken",
    ])
      assert.deepEqual(await save(409, { error }), { state: "changed" });
    assert.equal((await save(500, {})).state, "failed");
  });
});

const noop = () => {};
const layout = {
  settings: openingReportOverviewSettings,
  loaded: true,
  waiting: false,
  failed: null,
  busy: false,
  reload: noop,
  save: async () => ({ state: "failed", error: "unused" }),
};
const report = (over: Record<string, unknown> = {}) => ({
  layout,
  opened: { dates: opened, failed: null, busy: false, reload: noop },
  may: true,
  online: true,
  view: four,
  show: noop,
  backlog: backlog([belt, guard]),
  failed: null,
  loading: false,
  anchor: AS_OF,
  history: { readings: new Map(), failed: null, busy: false, reload: noop },
  range: overviewPmRange("2026-12-21", 4),
  pm: { value: pmAnswer(90, null), failed: null, busy: false },
  cycles: { value: null, failed: null, busy: false, reload: noop },
  retry: noop,
  place: { current: null },
  ...over,
});
const draw = (
  over: Record<string, unknown> = {},
  props: Record<string, unknown> = {},
) =>
  renderToStaticMarkup(
    createElement(ReportsOverview, {
      report: report(over),
      siteName: "Example Bottling",
      timeZone: "America/Chicago",
      onOpenOrder: noop,
      ...props,
    }),
  );

describe("the Reports overview", () => {
  it("shows the site, the four figures and the records behind them", () => {
    const html = draw();
    assert.match(html, /<h1[^>]*>Reports<\/h1>/);
    assert.match(html, /Example Bottling, 21 Dec 2026/);
    for (const label of [
      "Open backlog",
      "Priority 1",
      "PM compliance",
      "Labour to clear",
    ])
      assert.ok(html.includes(label), label);
    assert.match(html, /18 of 20 on time/);
    assert.match(html, /Inspect belt[\s\S]*Fix guard/);
    assert.match(html, /aria-sort="ascending"/);
  });

  it("draws amber once, and none while offline or filtered", () => {
    const over = backlog([belt, guard], { limits: { count: 1, hours: 1 } });
    const amber = (html: string) => html.match(/is-amber/g)?.length ?? 0;
    const shown = draw({
      backlog: over,
      pm: { value: pmAnswer(80, 90), failed: null, busy: false },
    });
    assert.equal(amber(shown), 1);
    assert.match(shown, /1 above the limit of 1/);
    assert.equal(amber(draw({ backlog: over, online: false })), 0);
    const filtered = draw({
      backlog: over,
      view: {
        ...four,
        backlog: filterBacklog(four.backlog, "priority", "1"),
      },
    });
    assert.equal(amber(filtered), 0);
    assert.match(filtered, /Targets apply to the whole site/);
    assert.match(filtered, /Clear filters/);
    assert.doesNotMatch(filtered, /Fix guard/);
  });

  it("gives the trend as text, with missing dates never read as zero", () => {
    const html = draw({
      history: {
        readings: readings({ 1: backlog([]), 2: unavailable }),
        failed: null,
        busy: false,
        reload: noop,
      },
    });
    assert.match(html, /14 Dec<\/th><td>0<\/td>/);
    assert.match(html, /7 Dec<\/th><td>No record<\/td>/);
    assert.match(html, /30 Nov<\/th><td>Not loaded<\/td>/);
    assert.match(html, /Backlog records start on 10 Dec 2026/);
  });

  it("offers only the actions the shell connects", () => {
    const actions = /Export CSV|Edit report|Open Backlog report|>Views</;
    assert.doesNotMatch(draw(), actions);
    const html = draw(
      {},
      {
        onOpenViews: noop,
        onExport: noop,
        onEdit: noop,
        onOpenBacklog: noop,
      },
    );
    for (const label of [
      "Views",
      "Export CSV",
      "Edit report",
      "Open Backlog report",
    ])
      assert.ok(html.includes(label), label);
  });

  it("tells access, loading, failure and an empty Backlog apart", () => {
    assert.doesNotMatch(draw({ may: false }), /Inspect belt|Priority 1/);
    assert.match(draw({ backlog: null }), /hum-skeleton/);
    assert.match(
      draw({ backlog: null, failed: "server_error" }),
      /Couldn’t load Backlog[\s\S]*Try again/,
    );
    assert.match(draw({ backlog: backlog([]) }), /Backlog is clear/);
    const none = draw({
      view: {
        ...four,
        backlog: filterBacklog(four.backlog, "priority", "4"),
      },
    });
    assert.match(none, /No work orders match these filters/);
    assert.doesNotMatch(none, /Backlog is clear/);
  });

  it("shows days open from real dates, and says when they didn't load", () => {
    const html = draw();
    assert.match(html, /1 Dec 2026<span class="rov-sub">20 days open<\/span>/);
    assert.match(html, /Opened on or before 14 Dec/);
    assert.doesNotMatch(html, /[Oo]pen since|Still open/);
    const without = draw({
      opened: {
        dates: null,
        failed: "server_error",
        busy: false,
        reload: noop,
      },
    });
    assert.match(without, /Opened dates didn’t load/);
    assert.doesNotMatch(without, /days open<|Opened on or before/);
  });

  it("never shows the standard layout as a saved one it couldn't read", () => {
    const failed = draw(
      { layout: { ...layout, loaded: false, failed: "server_error" } },
      { onEdit: noop },
    );
    assert.match(failed, /Your saved layout didn’t load/);
    assert.match(
      failed,
      /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Edit report/,
    );
    const waiting = draw({
      layout: { ...layout, loaded: false, waiting: true },
    });
    assert.match(waiting, /hum-skeleton/);
    assert.doesNotMatch(waiting, /Inspect belt/);
  });

  it("previews the draft's title, comparison and breakdown", () => {
    const html = draw(
      {},
      {
        settings: {
          ...openingReportOverviewSettings,
          title: "Line 3 backlog",
          compare: false,
          by: "age",
        },
      },
    );
    assert.match(html, /<h2[^>]*>Line 3 backlog<\/h2>/);
    assert.match(html, /Open by age/);
    assert.doesNotMatch(html, /Previous 4 weeks/);
  });

  it("opens a row's own work order", () => {
    const opened: string[] = [];
    const table = OrdersTable({
      orders: [guard],
      openedOn: null,
      sort: four.backlog.sort,
      onSort: noop,
      onOpen: (record: string, id: string) => opened.push(record, id),
    });
    const find = (node: unknown): { props: { onOpen: () => void } } | null => {
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = find(child);
          if (found) return found;
        }
        return null;
      }
      if (typeof node !== "object" || node === null || !("props" in node))
        return null;
      const { props } = node as { props: Record<string, unknown> };
      return "onOpen" in props
        ? (node as { props: { onOpen: () => void } })
        : find(props.children);
    };
    find(table)?.props.onOpen();
    assert.deepEqual(opened, ["2", "2"]);
  });
});

describe("the layout inspector", () => {
  const inspect = (over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(OverviewInspector, {
        draft: openingReportOverviewSettings,
        changed: false,
        saving: false,
        problem: null,
        online: true,
        siteName: "Example Bottling",
        limit: 12,
        heading: { current: null },
        onDraft: noop,
        onSave: noop,
        onCancel: noop,
        ...over,
      }),
    );
  const saveOff = (html: string) =>
    /<button type="submit"[^>]*disabled=""/.test(html);

  it("says whose layout it is, and saves only a change, online", () => {
    const html = inspect();
    assert.match(html, /This layout is yours, at Example Bottling/);
    assert.match(html, /Show the limit of 12/);
    assert.ok(saveOff(html));
    assert.doesNotMatch(html, /Unsaved changes/);
    const changed = inspect({ changed: true });
    assert.ok(!saveOff(changed));
    assert.match(changed, /Unsaved changes/);
    assert.ok(saveOff(inspect({ changed: true, online: false })));
    assert.match(
      inspect({ changed: true, problem: "changed" }),
      /saved somewhere else/,
    );
  });

  it("offers full authoring only when the shell connects it", () => {
    assert.doesNotMatch(inspect(), /Build a custom report/);
    assert.match(
      inspect({ onOpenCustomReport: noop }),
      /Build a custom report/,
    );
  });

  it("reads a layout as changed only when it would save differently", () => {
    const base = openingReportOverviewSettings;
    assert.ok(sameOverviewSettings(base, { ...base, title: "  " }));
    assert.ok(!sameOverviewSettings(base, { ...base, by: "age" }));
  });
});

describe("the Shell", () => {
  const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
  const start = shell.indexOf("<ReportsOverviewPage");
  const page = shell.slice(start, shell.indexOf("<PmComplianceReport", start));

  it("opens Reports on the overview, and asks before a draft is lost", () => {
    assert.match(shell, /useState<ReportView>\("overview"\)/);
    assert.match(page, /key=\{site\.id\}/);
    assert.match(page, /onDirty=\{dirtyFor\.reports\}/);
    assert.match(
      shell,
      /onView=\{\(view\) => guard\(\(\) => setReportView\(view\)\)\}/,
    );
    for (const way of ["onOpenBacklog", "onOpenPmCompliance", "onOpenOrder"])
      assert.match(page, new RegExp(`${way}=\\{[^}]*?guard\\(`), way);
  });

  it("returns from a work order to the overview", () => {
    assert.match(
      page,
      /openWorkOrder\(orderId\);\s*setReportSource\(\{\s*siteId: site\.id,\s*orderId,\s*view: "overview",/,
    );
  });
});
