import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import {
  type Backlog,
  type BacklogAnswer,
  type BacklogOrder,
  filterBacklog,
  judgeBacklogSelection,
  openingReportOverviewSettings,
  type PmComplianceAnswer,
  type ReportOverviewSettings,
  type SavedReportOverviewView,
  splitReportOverviewSettings,
} from "@hum/session";
import {
  reportOverviewDates,
  reportOverviewInstants,
} from "@hum/session/report-overview-dates";
import type { ReportPeriod } from "@hum/session/report-period";
import ts from "typescript";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import { createReportOverviewViewsApi } from "../src/report-overview-views-api.ts";
import {
  createOverviewHistoryApi,
  keepOverviewHistory,
  overviewHistoryOf,
  readOverviewHistory,
} from "../src/reports/overview/overview-history-api.ts";
import {
  chooseOverviewOpenedBy,
  type OverviewSource,
  openingOverviewView,
  overviewEarlier,
  overviewGap,
  overviewGroups,
  overviewLead,
  overviewOpened,
  overviewOpenedOn,
  overviewOpenRecords,
  overviewPeriodRead,
  overviewSort,
  overviewTicks,
  overviewTrend,
  sameOverviewSettings,
  sortOverview,
  toggleOverviewFilter,
} from "../src/reports/overview/overview-model.ts";
import { choices, deep, unmountAll } from "./drive-component.ts";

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
const { ReportsOverview, OrdersTable, OpenedChoice } = await import(
  "../src/reports/overview/ReportsOverview.tsx"
);
const { OverviewInspector } = await import(
  "../src/reports/overview/OverviewInspector.tsx"
);
const { overviewFilterChips } = await import(
  "../src/reports/overview/overview-copy.ts"
);
const { overviewCsv, overviewFile } = await import(
  "../src/reports/overview/overview-file.ts"
);
const { readOverviewLayout, saveOverviewDates, saveOverviewLayout } =
  await import("../src/reports/overview/useOverviewLayout.ts");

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
/** Belt opened 20 days ago late in the site's evening, guard 3 days ago, seal never dated. */
const belt = order("1", "Inspect belt", {
  priority: 1,
  assigned: [{ id: "p-1", name: "Dana Reyes" }],
  opened_at: "2026-12-02T03:00:00.000Z",
});
const guard = order("2", "Fix guard", {
  opened_at: "2026-12-18T15:00:00.000Z",
});
const gone = order("3", "Replace seal", { opened_at: null });
const opened = overviewOpened([belt, guard, gone], "America/Chicago");
const datesOf = (period: ReportPeriod, compare = true, at = AS_OF) =>
  reportOverviewDates(period, compare, {
    time_zone: "America/Chicago",
    now: new Date(at),
  });
/** Ten points three days apart, each period ending on the 21st. */
const dates = datesOf({ kind: "rolling", days: 30 });
/** Answers by how many points back they are, in one period or the other. */
const readings = (
  byPoint: Record<number, BacklogAnswer>,
  line: "current" | "previous" = "current",
) =>
  new Map(
    Object.entries(byPoint).map(([back, answer]) => [
      dates.points.at(-1 - Number(back))?.[line]?.at ?? "",
      answer,
    ]),
  );
const start = openingOverviewView;
const source = (over: Partial<OverviewSource> = {}): OverviewSource => ({
  backlog: backlog([belt, guard]),
  dates,
  readings: new Map(),
  opened,
  view: start,
  timeZone: "America/Chicago",
  ...over,
});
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
      points.slice(-4).map(({ current }) => [current.day, current.reading]),
      [
        ["2026-12-12", { kind: "unread" }],
        ["2026-12-15", { kind: "unrecorded" }],
        ["2026-12-18", { kind: "count", count: 0 }],
        ["2026-12-21", { kind: "count", count: 2 }],
      ],
    );
    assert.equal(points.at(-1)?.current.now, true);
    assert.equal(points.at(-2)?.previous?.day, "2026-11-18");
  });

  it("says when records start, and only about dates it shows", () => {
    const early = source({
      readings: readings({ 5: unavailable }, "previous"),
    });
    assert.deepEqual(overviewGap(early, true), { recordedFrom: "2026-12-10" });
    assert.equal(overviewGap(early, false), null);
  });

  it("compares now with the matching moment, and an ended period with nothing", () => {
    const then = readings({ 0: backlog([belt]) }, "previous");
    assert.deepEqual(overviewEarlier(source({ readings: then })), {
      day: "2026-11-21",
      now: false,
      reading: { kind: "count", count: 1 },
    });
    for (const period of [
      datesOf({ kind: "rolling", days: 30 }, false),
      datesOf({ kind: "fixed", from: "2026-11-01", to: "2026-11-30" }),
    ])
      assert.equal(
        overviewEarlier(source({ dates: period, readings: then })),
        null,
      );
  });

  it("takes the opened date from the work order, on the site's own day", () => {
    const on = overviewOpenedOn(source());
    assert.deepEqual(on("1"), { day: "2026-12-01", days: 20 });
    assert.deepEqual(on("2"), { day: "2026-12-18", days: 3 });
    assert.equal(on("3"), null);
    const absent = overviewOpened([order("4", "Grease chain")], "UTC");
    assert.equal(overviewOpenedOn(source({ opened: absent }))("4"), null);
  });

  it("lists work opened on or before a date, and counts what has no date", () => {
    const view = chooseOverviewOpenedBy(start, "2026-12-14");
    const all = { backlog: backlog([belt, guard, gone]) };
    const picked = overviewOpenRecords(source({ ...all, view }));
    assert.deepEqual(ids(picked.orders), ["1"]);
    assert.equal(picked.undated, 1);
    assert.equal(overviewOpenRecords(source(all)).orders.length, 3);
    assert.equal(chooseOverviewOpenedBy(view, "2026-12-14").openedBy, null);
  });

  it("groups by age, narrows to one age and puts the oldest first", () => {
    const all = { backlog: backlog([gone, guard, belt]) };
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
    const month = toggleOverviewFilter(start, "age", "month");
    assert.deepEqual(
      ids(overviewOpenRecords(source({ ...all, view: month })).orders),
      ["1"],
    );
    const sorted = sortOverview(start, start.backlog.sort, "opened");
    const listed = source({ ...all, view: sorted });
    assert.deepEqual(ids(overviewOpenRecords(listed).orders), ["1", "2", "3"]);
    const turned = sortOverview(sorted, overviewSort(sorted), "opened");
    assert.deepEqual(
      ids(overviewOpenRecords(source({ ...all, view: turned })).orders),
      ["2", "1", "3"],
    );
  });

  it("filters the trend and the records, but keeps every priority's bar", () => {
    const view = toggleOverviewFilter(start, "priority", "1");
    const filtered = source({
      view,
      readings: readings({ 0: backlog([belt, guard, gone]) }, "previous"),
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
      { ...start, openedSort: "asc" },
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

  it("keeps the last period's answer only while the new one loads here", () => {
    const held = { siteId: "site-1", value: 90 };
    const kept = { value: 90, stale: true };
    const none = { value: null, stale: false };
    assert.deepEqual(overviewPeriodRead(null, true, "site-1", held), kept);
    assert.deepEqual(overviewPeriodRead(80, true, "site-1", held), {
      value: 80,
      stale: false,
    });
    assert.deepEqual(overviewPeriodRead(null, false, "site-1", held), none);
    assert.deepEqual(overviewPeriodRead(null, true, "site-2", held), none);
    assert.deepEqual(overviewPeriodRead(null, true, "site-1", null), none);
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
  const instants = reportOverviewInstants(dates);
  const answers = (site_id: string, asked: readonly string[] = instants) =>
    asked.map((as_of) => backlog([belt], { as_of, site_id }));
  const refusal = (error: string) => ({ ok: false, error: { error } }) as const;
  const loaded = (site: string) =>
    keepOverviewHistory(null, site, {
      ok: true,
      value: new Map([[AS_OF, backlog([belt], { site_id: site })]]),
    });

  it("asks for every date in one request, without counting as a write", async () => {
    const asked: { path: string; method?: string; body: unknown }[] = [];
    const before = writeSignal.current();
    const answer = await createOverviewHistoryApi(
      observeWrites(async (path, init) => {
        asked.push({
          path: String(path),
          method: init?.method,
          body: JSON.parse(String(init?.body)),
        });
        return Response.json({ readings: answers("site-1") });
      }),
    ).read("site-1", instants);
    assert.equal(instants.length, 19);
    assert.deepEqual(asked, [
      {
        path: "/api/sites/site-1/backlog/history",
        method: "POST",
        body: { instants },
      },
    ]);
    assert.ok(answer.ok);
    assert.deepEqual([...answer.value.keys()], instants);
    assert.equal(writeSignal.current(), before);
  });

  it("refuses an answer of another site or for other dates", async () => {
    const read = (readings: BacklogAnswer[]) =>
      createOverviewHistoryApi(async () => Response.json({ readings })).read(
        "site-1",
        instants,
      );
    assert.equal((await read(answers("site-2"))).ok, false);
    assert.equal((await read(answers("site-1").slice(1))).ok, false);
    assert.equal((await read(answers("site-1").reverse())).ok, false);
  });

  it("drops an answer that lands after the site changed", async () => {
    const waiting = new Map<string, () => void>();
    const api = createOverviewHistoryApi(async (path) => {
      const site = String(path).split("/")[3] ?? "";
      await new Promise<void>((done) => waiting.set(site, done));
      return Response.json({ readings: answers(site) });
    });
    const taken: string[] = [];
    const stop = readOverviewHistory(api, "site-1", instants, () =>
      taken.push("site-1"),
    );
    stop();
    const second = new Promise<void>((done) => {
      readOverviewHistory(api, "site-2", instants, () => {
        taken.push("site-2");
        done();
      });
    });
    waiting.get("site-1")?.();
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(taken, []);
    waiting.get("site-2")?.();
    await second;
    assert.deepEqual(taken, ["site-2"]);
  });

  it("never shows or keeps one site's readings under another", () => {
    const first = loaded("site-1");
    assert.equal(overviewHistoryOf(first, "site-1").readings.size, 1);
    assert.equal(overviewHistoryOf(first, "site-2").readings.size, 0);
    const failed = keepOverviewHistory(
      first,
      "site-2",
      refusal("server_error"),
    );
    assert.equal(failed.siteId, "site-2");
    assert.equal(failed.readings.size, 0);
    assert.equal(overviewHistoryOf(failed, "site-1").error, null);
  });

  it("adds dates to its own site, and keeps them through a failed read", () => {
    const earlier = "2026-12-14T15:00:00.000Z";
    const more = keepOverviewHistory(loaded("site-1"), "site-1", {
      ok: true,
      value: new Map([[earlier, backlog([], { as_of: earlier })]]),
    });
    assert.deepEqual([...more.readings.keys()], [AS_OF, earlier]);
    const failed = keepOverviewHistory(more, "site-1", refusal("server_error"));
    assert.equal(failed.error, "server_error");
    assert.equal(failed.readings.size, 2);
  });

  it("clears the readings once access is refused", async () => {
    for (const [status, error] of [
      [403, "role_refused"],
      [404, "not_found"],
    ] as const) {
      const result = await createOverviewHistoryApi(async () =>
        Response.json({ error }, { status }),
      ).read("site-1", instants);
      const after = keepOverviewHistory(loaded("site-1"), "site-1", result);
      assert.equal(after.error, error);
      assert.equal(after.readings.size, 0);
    }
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
      view: { ...start, openedSort: "asc" },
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

  const layoutOf = (settings: ReportOverviewSettings) =>
    splitReportOverviewSettings(settings).layout;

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
        path.split("?")[0],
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
      settings: layoutOf({ ...draft, title: "Line 3" }),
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

  const fixed: ReportPeriod = {
    kind: "fixed",
    from: "2026-11-01",
    to: "2026-11-30",
  };
  const kept = { period: fixed, compare: false };
  const keeping = (answers: { status: number; body: unknown }[]) => {
    const sent: { method: string; body: Record<string, unknown> | null }[] = [];
    const api = createReportOverviewViewsApi(async (_path, init) => {
      sent.push({
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      const { status, body } = answers.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(body), { status });
    });
    const names = ["new", "newer"];
    return {
      sent,
      save: () =>
        saveOverviewDates(
          api,
          "site-1",
          { saved: mine },
          () => names.shift() ?? "none",
          kept,
        ),
    };
  };

  it("keeps the chosen dates over the rest of the saved layout", async () => {
    const view = {
      ...mine,
      revision: 4,
      settings: { ...mine.settings, ...kept },
    };
    const { sent, save } = keeping([{ status: 200, body: view }]);
    assert.deepEqual(await save(), { state: "saved", view });
    assert.deepEqual(sent[0]?.body?.settings, layoutOf(view.settings));
  });

  it("sends the period beside settings an older Hum can read", async () => {
    const paths: string[] = [];
    let settings: Record<string, unknown> = {};
    const { period, ...older } = { ...mine.settings, ...kept };
    const api = createReportOverviewViewsApi(async (path, init) => {
      paths.push(String(path));
      if (init?.body) settings = JSON.parse(String(init.body)).settings;
      return new Response(JSON.stringify({ ...mine, settings: older }));
    });
    const result = await saveOverviewDates(
      api,
      "site-1",
      { saved: mine },
      () => "new",
      kept,
    );
    assert.deepEqual(settings, older);
    const { searchParams } = new URL(paths[0] ?? "", "http://hum.test");
    assert.deepEqual(JSON.parse(searchParams.get("period") ?? ""), period);
    // It answered without the period, so the choice stays unsaved on screen.
    assert.deepEqual(result, { state: "failed", error: "dates_not_kept" });
  });

  it("takes another device's newer layout, and changes only its dates", async () => {
    const theirs = {
      ...mine,
      revision: 7,
      settings: { ...mine.settings, title: "Night shift", by: "age" as const },
    };
    const both = {
      ...theirs,
      revision: 8,
      settings: { ...theirs.settings, ...kept },
    };
    const { sent, save } = keeping([
      { status: 409, body: { error: "report_overview_view_changed" } },
      { status: 200, body: { views: [theirs] } },
      { status: 200, body: both },
    ]);
    assert.deepEqual(await save(), { state: "saved", view: both });
    assert.deepEqual(
      sent.map(({ method, body }) => [method, body?.revision]),
      [
        ["PUT", 3],
        ["GET", undefined],
        ["PUT", 7],
      ],
    );
    assert.deepEqual(sent[2]?.body?.settings, layoutOf(both.settings));
  });

  it("says a choice isn't kept when Hum can't save it or access has ended", async () => {
    for (const [status, error] of [
      [500, "server_error"],
      [401, "session_ended"],
    ] as const)
      assert.partialDeepStrictEqual(
        await keeping([{ status, body: { error } }]).save(),
        { state: "failed" },
      );
    const lost = await keeping([
      { status: 409, body: { error: "report_overview_view_changed" } },
      { status: 500, body: {} },
    ]).save();
    assert.equal(lost.state, "failed");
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
  saveDates: async () => ({ state: "failed", error: "unused" }),
};
const report = (over: Record<string, unknown> = {}) => ({
  layout,
  opened,
  may: true,
  online: true,
  view: start,
  show: noop,
  backlog: backlog([belt, guard]),
  failed: null,
  loading: false,
  dates,
  settings: openingReportOverviewSettings,
  chooseDates: noop,
  preview: noop,
  settleDates: noop,
  datesUnsaved: null,
  retryDates: noop,
  pmFilters: undefined,
  history: { readings: new Map(), failed: null, busy: false, reload: noop },
  pm: { value: pmAnswer(90, null), stale: false, failed: null, busy: false },
  cycles: {
    value: null,
    stale: false,
    failed: null,
    busy: false,
    reload: noop,
  },
  retry: noop,
  place: { current: null },
  ...over,
});
const given = (over: Record<string, unknown> = {}) => ({
  report: report(over),
  siteName: "Example Bottling",
  timeZone: "America/Chicago",
  onOpenOrder: noop,
});
const draw = (
  over: Record<string, unknown> = {},
  props: Record<string, unknown> = {},
) =>
  renderToStaticMarkup(
    createElement(ReportsOverview, { ...given(over), ...props }),
  );
afterEach(unmountAll);

describe("the Reports overview", () => {
  it("shows the site, the start figures and the records behind them", () => {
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
        ...start,
        backlog: filterBacklog(start.backlog, "priority", "1"),
      },
    });
    assert.equal(amber(filtered), 0);
    assert.match(filtered, /Targets apply to the whole site/);
    assert.match(filtered, /Clear filters/);
    assert.doesNotMatch(filtered, /Fix guard/);
  });

  const notes = (html: string) =>
    [...html.matchAll(/<span class="rov-stat-note[^"]*">(.*?)<\/span>/g)].map(
      ([, note]) => (note ?? "").replace(/<[^>]*>/g, ""),
    );
  const unestimated = order("4", "Grease chain", { estimated_hours: null });
  const nothingDue = (target: number | null) => ({
    value: {
      site: {
        due: 0,
        left_out: 0,
        rate: null,
        counts: { on_time: 0 },
        target,
        state: target === null ? "no_target_set" : "no_data",
      },
    },
    failed: null,
    busy: false,
  });

  it("says when no target is set, and still counts missing estimates", () => {
    for (const pm of [undefined, nothingDue(null)]) {
      const html = draw({
        backlog: backlog([belt, unestimated]),
        ...(pm ? { pm } : {}),
      });
      const [count, , labour, compliance] = notes(html);
      assert.deepEqual(
        [count, compliance, labour],
        ["No target set", "No target set", "No target set"],
      );
      assert.match(html, /<strong>3\.0 h<\/strong>/);
      assert.match(html, /<small>1 missing estimate<\/small>/);
    }
  });

  it("shows a target it can't judge, unless the known hours are already over", () => {
    const labour = (hours: number) =>
      notes(
        draw({
          backlog: backlog([belt, unestimated], {
            limits: { count: null, hours },
          }),
          pm: nothingDue(90),
        }),
      ).slice(2);
    assert.deepEqual(labour(5), [
      "target at most 5.0 h · No data",
      "target at least 90%",
    ]);
    assert.equal(labour(2)[0], "1.0 h above the limit of 2.0 h");
  });

  it("judges no part of the site, with or without a limit", () => {
    const subset = "Targets apply to the whole site";
    const view = {
      ...start,
      backlog: filterBacklog(start.backlog, "asset", "as-1"),
    };
    for (const limits of [
      { count: null, hours: null },
      { count: 1, hours: 1 },
    ]) {
      const html = draw({
        backlog: backlog([belt, guard], { limits }),
        view,
        pm: {
          value: { ...pmAnswer(50, 90), scope: "subset" },
          failed: null,
          busy: false,
        },
      });
      const [count, , labour, compliance] = notes(html);
      assert.deepEqual([count, compliance, labour], [subset, subset, subset]);
      assert.doesNotMatch(html, /is-amber/);
    }
  });

  it("says one target line for the panel when every figure has the same", () => {
    const line = (html: string) =>
      html.match(/<p class="rov-stats-note"[^>]*>(.*?)<\/p>/)?.[1];
    const none = draw();
    assert.equal(line(none), "No targets set");
    assert.equal(none.match(/rov-stat-note sr-only/g)?.length, 3);
    const some = draw({
      backlog: backlog([belt, guard], { limits: { count: 9, hours: null } }),
    });
    assert.equal(line(some), undefined);
    assert.doesNotMatch(some, /rov-stat-note sr-only/);
  });

  it("draws labour as words only when no order has an estimate", () => {
    const plain = (orders: BacklogOrder[]) =>
      /<span class="rov-stat-value" data-plain="true">/.test(
        draw({ backlog: backlog(orders) }),
      );
    assert.ok(plain([unestimated]));
    assert.ok(!plain([belt, unestimated]));
    assert.ok(!plain([]));
  });

  const row = (html: string) =>
    (html.split('<div class="rov-filters">')[1] ?? "").split(
      /class="rov-(?:stats|loading)/,
    )[0] ?? "";

  it("holds the period, the comparison and the active filters in one row", () => {
    const html = row(
      draw({
        view: {
          ...toggleOverviewFilter(start, "age", "month"),
          backlog: filterBacklog(start.backlog, "assignee", "p-1"),
        },
      }),
    );
    const places = [
      "Last 30 days",
      'aria-label="Comparison"',
      'aria-label="Opened"',
      'aria-label="Remove filter: 15 to 28 days"',
      'aria-label="Remove filter: Dana Reyes"',
      "Clear filters",
      "22 Nov to 21 Dec 2026, today so far. Compared with 23 Oct to 21 Nov 2026, up to 09:00",
    ].map((part) => html.indexOf(part));
    assert.ok(!places.includes(-1), String(places));
    assert.deepEqual(
      places,
      [...places].sort((a, b) => a - b),
    );
    assert.doesNotMatch(draw(), /Clear filters|Remove filter/);
  });

  it("takes out one filter and leaves the others", () => {
    const view = {
      ...toggleOverviewFilter(start, "age", "month"),
      backlog: filterBacklog(start.backlog, "assignee", "p-1"),
    };
    const [age, person] = overviewFilterChips(view, [belt]);
    assert.equal(age?.without.age, null);
    assert.equal(age?.without.backlog.filters.assignee, "p-1");
    assert.equal(person?.without.age, "month");
    assert.equal(person?.without.backlog.filters.assignee, null);
  });

  it("keeps the period and filters usable while it loads", () => {
    for (const over of [
      { backlog: null },
      { layout: { ...layout, loaded: false, waiting: true } },
    ]) {
      const html = draw(over);
      assert.match(row(html), /Last 30 days/);
      assert.doesNotMatch(row(html), / disabled=""/);
      assert.equal(
        html.match(/role="status"[^>]*aria-busy="true"/g)?.length,
        1,
      );
    }
    const lost = draw({ backlog: null, failed: "server_error" });
    assert.doesNotMatch(lost, /rov-filters|hum-skeleton/);
  });

  it("never exports the last period's cycles as the new period's", () => {
    const exports = (stale: boolean) => {
      const html = draw(
        {
          view: { ...start, records: "pm" },
          cycles: {
            value: { cycles: [] },
            stale,
            failed: null,
            busy: stale,
            reload: noop,
          },
        },
        { onExport: noop },
      );
      return !/disabled=""[^>]*>(?:(?!<\/button>).)*Export CSV/.test(html);
    };
    assert.ok(exports(false));
    assert.ok(!exports(true));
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
    assert.match(html, /18 Dec(?:<[^>]+>)+0</);
    assert.match(html, /15 Dec(?:<[^>]+>)+No record</);
    assert.match(html, /30 Nov(?:<[^>]+>)+Not loaded</);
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
        ...start,
        backlog: filterBacklog(start.backlog, "priority", "4"),
      },
    });
    assert.match(none, /No work orders match these filters/);
    assert.doesNotMatch(none, /Backlog is clear/);
  });

  it("shows days open from real dates, and says when there is none", () => {
    const html = draw();
    assert.match(html, /1 Dec 2026<span class="rov-sub">20 days open<\/span>/);
    assert.match(
      html,
      /rov-compact">[^<]*<span class="rov-opened">, Opened 1 Dec 2026<\/span>, 20 days open</,
    );
    assert.ok(
      choices(
        deep(OpenedChoice, { source: source(), view: start, onChange: noop }),
        "Opened",
      ).some(({ words }) => words === "Opened on or before 18 Dec"),
    );
    assert.doesNotMatch(html, /[Oo]pen since|Still open/);
    const without = draw({ backlog: backlog([gone]) });
    assert.match(without, /Replace seal[\s\S]*Not available/);
    assert.match(
      without,
      /<span class="rov-opened">, Opened date not available<\/span></,
    );
    assert.doesNotMatch(without, /days? open/);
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
    assert.doesNotMatch(html, /Previous period/);
  });

  it("opens a row's own work order", () => {
    const opened: string[] = [];
    const table = OrdersTable({
      orders: [guard],
      openedOn: () => null,
      sort: start.backlog.sort,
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

describe("the overview's dates and filter scope", () => {
  const filtered = (field: "priority" | "assignee" | "asset", id: string) => ({
    view: { ...start, backlog: filterBacklog(start.backlog, field, id) },
  });
  const parts = (html: string) => {
    const at = html.indexOf('class="rov-apart"');
    return at < 0
      ? { group: html, apart: "" }
      : { group: html.slice(0, at), apart: html.slice(at) };
  };

  it("dates current conditions apart from the period's PM cycles", () => {
    const html = draw();
    assert.match(
      html,
      /Now, 21 Dec 2026, 09:00<\/h2>[\s\S]*Open backlog[\s\S]*Labour to clear[\s\S]*PM cycles due, 22 Nov to 21 Dec 2026, today so far<\/h2>[\s\S]*PM compliance/,
    );
  });

  it("compares nothing when comparison is off", () => {
    const html = draw({
      dates: datesOf({ kind: "rolling", days: 30 }, false),
      settings: { ...openingReportOverviewSettings, compare: false },
      history: {
        readings: readings({ 0: backlog([belt]) }, "previous"),
        failed: null,
        busy: false,
        reload: noop,
      },
    });
    assert.doesNotMatch(html, /Compared with|Up from|Previous period/);
  });

  it("moves PM compliance below a priority filter, named and unjudged by it", () => {
    const answer = { ...pmAnswer(50, 90), scope: "site" };
    const html = draw({
      ...filtered("priority", "1"),
      pm: {
        value: answer,
        comparison: null,
        stale: false,
        failed: null,
        busy: false,
      },
    });
    const { group, apart } = parts(html);
    assert.doesNotMatch(group, /PM compliance|PM cycles due/);
    assert.match(apart, /Not filtered by priority<\/h2>/);
    assert.match(apart, /PM compliance[\s\S]*10 of 20 on time/);
    assert.doesNotMatch(html, /is-amber/);
    assert.match(
      parts(draw(filtered("assignee", "p-1"))).apart,
      /Not filtered by assigned person/,
    );
  });

  it("keeps PM compliance in the group for an asset it can follow", () => {
    const { apart } = parts(draw(filtered("asset", "as-1")));
    assert.equal(apart, "");
  });

  it("counts priority 1 among the work the other filters leave", () => {
    const html = draw({
      ...filtered("assignee", "p-1"),
      backlog: backlog([belt, order("5", "Swap valve", { priority: 1 })]),
    });
    assert.match(html, /<strong>1<\/strong> <small>of 1 open<\/small>/);
  });

  it("says when the dates aren't kept yet", () => {
    assert.match(
      draw({ datesUnsaved: "offline", online: false }),
      /These dates will be saved when you reconnect/,
    );
    assert.match(
      draw({ datesUnsaved: "failed" }),
      /weren’t saved for next time[\s\S]*Try again/,
    );
    assert.doesNotMatch(draw(), /dates will be saved|weren’t saved/);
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
    const other: ReportPeriod = { kind: "rolling", days: 84 };
    assert.ok(sameOverviewSettings(base, { ...base, period: other }));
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
    assert.match(page, /guard\(\(\) => openOverviewOrder\(orderId\)\)/);
    assert.match(
      shell,
      /openWorkOrder\(orderId\);\s*setReportSource\(\{\s*siteId: site\.id,\s*orderId,\s*view: "overview",/,
    );
  });
});
