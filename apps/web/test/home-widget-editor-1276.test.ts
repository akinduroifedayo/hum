import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import {
  type HomeFilters,
  type HomeWidget,
  homeReportPinFrom,
  isReportBacklogChart,
  newReportChart,
  openHomeLayout,
  parseSaveHomeWidget,
  plainHomeDesign,
  type ReportChart,
  type ReportRunSource,
  type ReportRunState,
  reportBacklogResult,
  reportMeasureLabel,
  type SaveHomeWidget,
} from "@hum/session";
import ts from "typescript";
import { homeWidgetCopy } from "../src/home/home-model.ts";
import {
  asksBeforeClosing,
  createHomeWidgetAuthor,
  interruptedWidget,
  keepWidgetDraft,
  newHomeWidget,
  reportFromHomeWidget,
  type WidgetAuthorApi,
  type WidgetDraft,
  type WidgetLeft,
  type WidgetStart,
} from "../src/home/home-widget-author.ts";
import {
  changeMeasure,
  editChart,
  remakeChart,
} from "../src/reports/builder/builder-edits.ts";
import { newCalculation } from "../src/reports/builder/formula-edits.ts";
import { createFormulaLibrary } from "../src/reports/builder/formula-library.ts";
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
const { DiscardWidgetEdits, HomeWidgetEditor } = await import(
  "../src/home/HomeWidgetPanel.tsx"
);
const { PinBoard, PinCard } = await import("../src/home/HomePins.tsx");

const uuid = (n: number) =>
  `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line3 = uuid(3);
const line4 = uuid(4);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** One person's widgets as the server keeps them, and what was asked of it. */
function server() {
  const kept = new Map<string, HomeWidget>();
  const runs: { id: string; chart: ReportChart }[] = [];
  const cancelled: string[] = [];
  const saves: SaveHomeWidget[] = [];
  /** Answers to give in place of the next saves; `lost` keeps the save first. */
  const saveRefusals: string[] = [];
  const world = {
    runState: "ready" as ReportRunState,
    startRefusal: null as string | null,
  };
  const no = (error: string) => ({ ok: false, error: { error } });
  const yes = (value: unknown) => ({ ok: true, value });
  const keep = (id: string, body: SaveHomeWidget) => {
    const { revision, chart, home } = parseSaveHomeWidget(id, body);
    const now = kept.get(id);
    if (!now && revision > 0) return no("not_found");
    if (
      now &&
      JSON.stringify([now.chart, now.home]) === JSON.stringify([chart, home])
    )
      return yes(now);
    if ((now?.revision ?? 0) !== revision) return no("changed");
    const next = { id, revision: revision + 1, chart, home };
    kept.set(id, next);
    return yes(next);
  };
  const run = (id: string, chart: ReportChart) =>
    yes({
      id,
      state: world.runState,
      results: world.runState === "ready" ? [{ chart }] : null,
    });
  const api = {
    save: async (_site: string, id: string, body: SaveHomeWidget) => {
      saves.push(body);
      const refusal = saveRefusals.shift();
      if (refusal === "lost") keep(id, body);
      return refusal
        ? no(refusal === "lost" ? "no_connection" : refusal)
        : keep(id, body);
    },
    remove: async (_site: string, id: string) =>
      kept.delete(id) ? yes(undefined) : no("not_found"),
    start: async (_site: string, id: string, source: ReportRunSource) => {
      if (world.startRefusal) return no(world.startRefusal);
      assert.ok(source.kind === "definition");
      const [chart] = source.definition.charts;
      assert.ok(chart);
      runs.push({ id, chart });
      return run(id, chart);
    },
    run: async (_site: string, id: string) => {
      const known = runs.find((each) => each.id === id);
      assert.ok(known);
      return run(id, known.chart);
    },
    cancel: async (_site: string, id: string) => {
      cancelled.push(id);
      return yes({ id, state: "cancelled", results: null });
    },
  } as unknown as WidgetAuthorApi;
  return { api, kept, runs, cancelled, saves, saveRefusals, world };
}
type Server = ReturnType<typeof server>;

const costOf = (id: string, title: string, location: string): ReportChart => {
  const chart = remakeChart(newReportChart(id, "cost_total"), {
    title,
    filters: { asset: null, location },
  });
  assert.ok(chart);
  return chart;
};

function open(
  { api }: Server,
  start: WidgetStart,
  {
    filters = {},
    wait = async () => {},
    draft,
  }: {
    filters?: HomeFilters;
    wait?: (ms: number) => Promise<void>;
    draft?: WidgetDraft;
  } = {},
) {
  let runs = 100;
  const author = createHomeWidgetAuthor({
    site: "site-1",
    start,
    draft,
    filters,
    api,
    newId: () => {
      runs += 1;
      return uuid(runs);
    },
    wait,
  });
  return { author, onChart: editChart(author.edit, start.id) };
}

async function saved(desk: Server, start: WidgetStart): Promise<HomeWidget> {
  const widget = await open(desk, start).author.save();
  assert.ok(widget);
  return widget;
}
const pinned = (desk: Server, n: number, title: string, location: string) =>
  saved(desk, {
    ...newHomeWidget(uuid(n)),
    chart: costOf(uuid(n), title, location),
  });

describe("making a standalone widget", () => {
  it("saves nothing until asked, then makes the widget with the builder's settings", async () => {
    const desk = server();
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)));
    assert.equal(author.current().isNew, true);
    onChart((chart) => changeMeasure(chart, "cost_total"));
    onChart((chart) =>
      remakeChart(chart, {
        title: "Line 3 cost",
        filters: { asset: null, location: line3 },
      }),
    );
    await settle();
    assert.equal(desk.saves.length, 0);

    const widget = await author.save();
    assert.equal(desk.saves[0]?.revision, 0);
    assert.deepEqual(widget, desk.kept.get(uuid(1)));
    assert.partialDeepStrictEqual(widget, {
      id: uuid(1),
      revision: 1,
      chart: {
        measure: "cost_total",
        title: "Line 3 cost",
        dates: { kind: "days", days: 30 },
        filters: { location: line3 },
      },
      home: [],
    });
  });

  it("names a widget left untitled after its measure", async () => {
    const widget = await saved(server(), newHomeWidget(uuid(1)));
    assert.equal(widget.chart.title, reportMeasureLabel("backlog_count"));
  });
});

describe("editing a standalone widget", () => {
  it("changes Line 3 and leaves Line 4 as it was", async () => {
    const desk = server();
    const three = await pinned(desk, 1, "Line 3 cost", line3);
    const four = await pinned(desk, 2, "Line 4 cost", line4);

    const { author, onChart } = open(desk, three);
    assert.equal(author.current().changed, false);
    onChart((chart) =>
      remakeChart(chart, { dates: { kind: "days", days: 90 } }),
    );
    assert.equal(author.current().changed, true);
    assert.ok(await author.save());

    assert.partialDeepStrictEqual(desk.kept.get(three.id), {
      revision: 2,
      chart: {
        dates: { kind: "days", days: 90 },
        filters: { location: line3 },
      },
    });
    assert.deepEqual(desk.kept.get(four.id), four);
  });

  it("previews Home's value only for a filter that follows Home", async () => {
    const desk = server();
    const { author } = open(
      desk,
      { ...newHomeWidget(uuid(1)), chart: costOf(uuid(1), "Cost", line3) },
      { filters: { location: line4 } },
    );
    await author.preview();
    assert.partialDeepStrictEqual(desk.runs.at(-1)?.chart.filters, {
      location: line3,
    });
    author.follow("location", true);
    await settle();
    assert.partialDeepStrictEqual(desk.runs.at(-1)?.chart.filters, {
      location: line4,
    });
    const widget = await author.save();
    assert.deepEqual(widget?.home, ["location"]);
    assert.partialDeepStrictEqual(widget?.chart.filters, { location: line3 });
  });

  it("stops following a filter the new measure doesn't have", async () => {
    const desk = server();
    const { author, onChart } = open(desk, {
      ...newHomeWidget(uuid(1)),
      chart: costOf(uuid(1), "Cost", line3),
      home: ["location"],
    });
    onChart((chart) => changeMeasure(chart, "downtime"));
    assert.deepEqual(author.current().home, []);
    assert.ok(await author.save());
  });

  it("runs a new preview for new settings, not for a new title", async () => {
    const desk = server();
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)));
    await author.preview();
    onChart((chart) => remakeChart(chart, { title: "Open work" }));
    await settle();
    assert.equal(desk.runs.length, 1);
    assert.equal(author.current().preview.running, false);
    onChart((chart) => changeMeasure(chart, "backlog_hours"));
    await settle();
    assert.equal(desk.runs.length, 2);
    assert.equal(
      author.current().preview.result?.chart.measure,
      "backlog_hours",
    );
  });

  it("stops a preview the settings have moved past", async () => {
    const desk = server();
    desk.world.runState = "running";
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)), {
      wait: () => new Promise(() => {}),
    });
    void author.preview();
    await settle();
    const [first] = desk.runs;
    assert.ok(first);
    onChart((chart) => changeMeasure(chart, "backlog_hours"));
    assert.deepEqual(desk.cancelled, [first.id]);
  });
});

describe("a save that doesn't go through", () => {
  it("carries on after an answer was lost, without a second widget", async () => {
    const desk = server();
    desk.saveRefusals.push("lost");
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)));
    assert.equal(await author.save(), null);
    assert.equal(author.current().problem, "no_connection");
    onChart((chart) => remakeChart(chart, { title: "Open work" }));
    const widget = await author.save();
    assert.partialDeepStrictEqual(widget, {
      revision: 2,
      chart: { title: "Open work" },
    });
    assert.equal(desk.kept.size, 1);
  });

  it("takes another record once the first has left the site", async () => {
    const desk = server();
    desk.saveRefusals.push("no_connection", "record_not_here");
    const { author, onChart } = open(desk, {
      ...newHomeWidget(uuid(1)),
      chart: costOf(uuid(1), "Cost", line3),
    });
    assert.equal(await author.save(), null);
    onChart((chart) =>
      remakeChart(chart, { filters: { asset: null, location: line4 } }),
    );
    assert.partialDeepStrictEqual(await author.save(), {
      revision: 1,
      chart: { filters: { location: line4 } },
    });
  });

  it("never writes over a change made somewhere else", async () => {
    const desk = server();
    const widget = await pinned(desk, 1, "Line 3 cost", line3);
    const here = open(desk, widget);
    const there = open(desk, widget);
    there.onChart((chart) => remakeChart(chart, { title: "Theirs" }));
    assert.ok(await there.author.save());
    here.onChart((chart) => remakeChart(chart, { title: "Mine" }));
    assert.equal(await here.author.save(), null);
    assert.equal(here.author.current().problem, "changed");
    assert.equal(desk.kept.get(widget.id)?.chart.title, "Theirs");
  });

  it("clears the figures once the person can't read the widget", async () => {
    const desk = server();
    const widget = await pinned(desk, 1, "Line 3 cost", line3);
    const { author, onChart } = open(desk, widget);
    await author.preview();
    assert.ok(author.current().preview.result);
    desk.world.startRefusal = "role_refused";
    onChart((chart) =>
      remakeChart(chart, { dates: { kind: "days", days: 7 } }),
    );
    await settle();
    assert.equal(author.current().closed, true);
    assert.equal(author.current().preview.result, null);
    assert.equal(await author.save(), null);
  });

  it("counts a widget someone already removed as removed", async () => {
    const desk = server();
    const widget = await pinned(desk, 1, "Line 3 cost", line3);
    assert.equal(await open(desk, widget).author.remove(), true);
    assert.equal(await open(desk, widget).author.remove(), true);
    assert.equal(desk.kept.size, 0);
  });
});

it("copies a widget to a new report as Home shows it, with nothing linked", async () => {
  const desk = server();
  const widget = await saved(desk, {
    ...newHomeWidget(uuid(1)),
    chart: costOf(uuid(1), "Line cost", line3),
    home: ["location"],
  });
  const report = reportFromHomeWidget(widget, { location: line4 }, () =>
    uuid(9),
  );
  assert.equal(report.name, "Line cost");
  assert.equal(report.definition.charts.length, 1);
  const before = structuredClone(report);
  assert.partialDeepStrictEqual(report.definition.charts[0], {
    id: uuid(9),
    filters: { location: line4 },
  });

  const { author, onChart } = open(desk, widget);
  onChart((chart) => remakeChart(chart, { title: "Changed later" }));
  assert.ok(await author.save());
  assert.deepEqual(report, before);
});

it("keeps a widget's formula when it is saved and copied to a report", async () => {
  const chart = remakeChart(newReportChart(uuid(1), "backlog_count"), {
    calculation: newCalculation("Open jobs"),
  });
  assert.ok(chart);
  const widget = await saved(server(), { ...newHomeWidget(uuid(1)), chart });
  assert.equal(widget.chart.calculation?.name, "Open jobs");
  const report = reportFromHomeWidget(widget, {}, () => uuid(9));
  assert.partialDeepStrictEqual(report.definition.charts[0], {
    id: uuid(9),
    calculation: widget.chart.calculation,
  });
});

describe("a role change while a widget is being edited", () => {
  const visiting = () => ({ widget: null as WidgetLeft | null });

  it("goes on with the unsaved settings, without the figures read before", async () => {
    const desk = server();
    const three = await pinned(desk, 1, "Line 3 cost", line3);
    const { author, onChart } = open(desk, three);
    await author.preview();
    assert.ok(author.current().preview.result);
    const visit = visiting();
    const stop = keepWidgetDraft(author, visit, "manager", {
      start: three,
      filters: {},
    });
    assert.equal(visit.widget, null);
    onChart((chart) =>
      remakeChart(chart, { dates: { kind: "days", days: 90 } }),
    );
    assert.equal(interruptedWidget(visit, "manager"), null);
    const ask = interruptedWidget(visit, "planner");
    assert.ok(ask?.draft);
    assert.deepEqual(Object.keys(ask.draft).sort(), ["chart", "home"]);
    stop();
    author.close();

    const next = open(desk, ask.start, { draft: ask.draft }).author;
    assert.equal(next.current().changed, true);
    assert.equal(next.current().preview.result, null);
    assert.ok(await next.save());
    assert.partialDeepStrictEqual(desk.kept.get(three.id), {
      revision: 2,
      chart: { dates: { kind: "days", days: 90 } },
    });
  });

  it("keeps nothing of a widget the person can't open any more", async () => {
    const desk = server();
    const start = newHomeWidget(uuid(1));
    const { author, onChart } = open(desk, start);
    const visit = visiting();
    keepWidgetDraft(author, visit, "manager", { start, filters: null });
    desk.world.startRefusal = "role_refused";
    onChart((chart) => changeMeasure(chart, "backlog_hours"));
    assert.ok(visit.widget);
    await settle();
    assert.equal(author.current().closed, true);
    assert.equal(visit.widget, null);
  });
});

describe("duplicating a widget", () => {
  const source = (desk: Server) =>
    saved(desk, {
      ...newHomeWidget(uuid(1)),
      chart: costOf(uuid(1), "Line cost", line3),
      home: ["location"],
    });

  it("saves a second widget with the same settings, and links neither to the other", async () => {
    const desk = server();
    const widget = await source(desk);
    const { author, onChart } = open(desk, homeWidgetCopy(widget, uuid(2)));
    assert.equal(author.current().isNew, true);
    assert.equal(desk.kept.size, 1);

    const copy = await author.save();
    assert.deepEqual(copy, {
      id: uuid(2),
      revision: 1,
      chart: { ...widget.chart, id: uuid(2), title: "Copy of Line cost" },
      home: ["location"],
    });
    assert.deepEqual(desk.kept.get(widget.id), widget);

    onChart((chart) => changeMeasure(chart, "downtime"));
    assert.ok(await author.save());
    assert.deepEqual(desk.kept.get(widget.id), widget);
    const changed = desk.kept.get(uuid(2));
    assert.equal(await open(desk, widget).author.remove(), true);
    assert.deepEqual([...desk.kept.values()], [changed]);
  });

  it("makes one copy when the first answer was lost", async () => {
    const desk = server();
    const widget = await source(desk);
    desk.saveRefusals.push("lost");
    const { author } = open(desk, homeWidgetCopy(widget, uuid(2)));
    assert.equal(await author.save(), null);
    assert.equal(author.stale(), true);
    assert.partialDeepStrictEqual(await author.save(), { revision: 1 });
    assert.deepEqual([...desk.kept.keys()], [widget.id, uuid(2)]);
  });

  it("adds nothing and clears the figures once the person loses access", async () => {
    const desk = server();
    const widget = await source(desk);
    const { author } = open(desk, homeWidgetCopy(widget, uuid(2)));
    await author.preview();
    assert.ok(author.current().preview.result);
    desk.saveRefusals.push("not_found");
    assert.equal(await author.save(), null);
    assert.equal(author.current().closed, true);
    assert.equal(author.current().preview.result, null);
    assert.equal(author.stale(), true);
    assert.deepEqual([...desk.kept.values()], [widget]);
  });
});

describe("closing the widget panel", () => {
  it("asks only while something would be lost", () => {
    const { author, onChart } = open(server(), {
      ...newHomeWidget(uuid(1)),
      chart: costOf(uuid(1), "Cost", line3),
    });
    const asks = (formulaUnused = false) =>
      asksBeforeClosing(author.current(), formulaUnused);
    assert.equal(asks(), false);
    assert.equal(asks(true), true);
    onChart((chart) => remakeChart(chart, { title: "Open work" }));
    assert.equal(asks(), true);
    onChart((chart) => remakeChart(chart, { title: "Cost" }));
    assert.equal(asks(), false);
  });

  it("doesn't ask once the widget is gone", async () => {
    const desk = server();
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)));
    desk.world.startRefusal = "role_refused";
    onChart((chart) => changeMeasure(chart, "backlog_hours"));
    await settle();
    assert.equal(author.current().closed, true);
    assert.equal(asksBeforeClosing(author.current(), true), false);
  });

  it("has Home read again after a save whose answer was lost, even once edited", async () => {
    const desk = server();
    desk.saveRefusals.push("lost");
    const { author, onChart } = open(desk, newHomeWidget(uuid(1)));
    assert.equal(author.stale(), false);
    assert.equal(await author.save(), null);
    onChart((chart) => remakeChart(chart, { title: "Open work" }));
    assert.equal(author.current().problem, null);
    assert.equal(author.stale(), true);
    assert.ok(await author.save());
    assert.equal(author.stale(), false);
  });

  it("offers to keep editing before Discard", () => {
    const html = renderToStaticMarkup(
      createElement(DiscardWidgetEdits, {
        onKeep: () => {},
        onDiscard: () => {},
      }),
    );
    assert.match(html, /role="alertdialog"/);
    assert.match(html, /Your changes to this widget aren’t saved/);
    const keep = html.indexOf("Keep editing");
    assert.ok(keep >= 0 && keep < html.indexOf(">Discard<"));
  });
});

const buttonNamed = (html: string, words: string) =>
  html
    .match(/<button[^>]*>.*?<\/button>/gs)
    ?.find((button) => button.replace(/<[^>]*>/g, "").trim() === words) ?? "";
const isOff = (button: string) => /<button[^>]* disabled=""/.test(button);

afterEach(unmountAll);

describe("the widget panel", () => {
  const mine = { ...newCalculation("My count"), id: uuid(40), revision: 1 };
  const library = () =>
    createFormulaLibrary("site-1", {
      list: async () => ({ ok: true, value: [mine] }),
      save: async () => ({ ok: false, error: { error: "no_connection" } }),
    });
  const given = (
    start: WidgetStart,
    mayFollow = true,
    formulas = library(),
  ) => {
    const { author } = open(server(), start);
    return {
      author,
      now: author.current(),
      records: {
        current: () => ({ state: "loading" }),
        load: () => {},
        subscribe: () => () => {},
      },
      formulas,
      timeZone: "America/Chicago",
      mayFollow,
      onClose: () => {},
      onSaved: () => {},
      onRemoved: () => {},
    };
  };
  const panel = (...start: Parameters<typeof given>) =>
    renderToStaticMarkup(createElement(HomeWidgetEditor, given(...start)));

  it("offers the builder's chart settings, without a report's connections", () => {
    const html = panel(newHomeWidget(uuid(1)));
    assert.match(html, /<h2[^>]*>New widget<\/h2>/);
    assert.match(html, /Chart title/);
    assert.match(html, /Break down by/);
    assert.match(html, /<summary>Home filters<\/summary>/);
    assert.doesNotMatch(html, /When a group is selected/);
    assert.ok(buttonNamed(html, "Add to Home"));
    assert.equal(isOff(buttonNamed(html, "Add to Home")), false);
    assert.equal(buttonNamed(html, "Remove from Home"), "");
  });

  it("lists the person's own formulas for the widget's chart", async () => {
    const formulas = library();
    await formulas.load();
    const chart = remakeChart(newReportChart(uuid(1), "backlog_count"), {
      calculation: newCalculation("Open jobs"),
    });
    assert.ok(chart);
    const start = { ...newHomeWidget(uuid(1)), chart };
    const html = panel(start, true, formulas);
    const offered = choices(
      deep(HomeWidgetEditor, given(start, true, formulas)),
      "Start from a formula",
    );
    assert.ok(offered.some(({ value }) => value === `personal:${mine.id}`));
    assert.equal(isOff(buttonNamed(html, "Save to my formulas")), false);
  });

  it("saves a kept widget only once it changed, and can remove it", () => {
    const html = panel({ ...newHomeWidget(uuid(1)), revision: 3 });
    assert.match(html, /<h2[^>]*>Edit widget<\/h2>/);
    assert.ok(isOff(buttonNamed(html, "Save changes")));
    assert.ok(buttonNamed(html, "Remove from Home"));
  });

  it("offers no Home filter while Home's own are unread", () => {
    assert.doesNotMatch(
      panel(newHomeWidget(uuid(1)), false),
      /<summary>Home filters<\/summary>/,
    );
  });
});

describe("a standalone widget's card", () => {
  const chart = { ...newReportChart(uuid(1), "backlog_count"), title: "Mine" };
  assert.ok(isReportBacklogChart(chart));
  const result = reportBacklogResult(chart, {
    state: "available",
    site_id: "site-1",
    as_of: "2026-12-21T15:00:00.000Z",
    definition: "Definition words.",
    orders: [
      {
        id: uuid(20),
        code: "WO-20",
        title: "Inspect belt",
        status: "approved",
        priority: 2,
        scheduled_day: null,
        scheduled_shift_id: null,
        estimated_hours: 1.5,
        planned_headcount: 2,
        labour_hours_override: null,
        asset: { id: uuid(21), code: "AST-0001", name: "Filler F-1" },
        locations: [],
        assigned: [],
      },
    ],
    limits: { count: null, hours: null },
  });
  const pinOf = (id: string, data: object) => ({
    id,
    slot: {
      value: {
        site_id: "site-1",
        as_of: "2026-12-21T15:00:00.000Z",
        filters: {},
        data,
      },
      failure: null,
      refreshing: false,
      stale: false,
      expired: false,
    },
  });
  const widgetPin = pinOf(uuid(1), {
    widget: { id: uuid(1), revision: 1, chart, home: [] },
    home: {},
    result,
  });
  const monitor = { retry: async () => {}, retryPin: async () => {} };
  const contextWhen = (online: boolean) => ({
    siteId: "site-1",
    timeZone: "America/Chicago",
    online,
    now: new Date("2026-12-21T15:00:00.000Z"),
    openOrder: undefined,
  });
  const card = (online: boolean, actions: object) =>
    renderToStaticMarkup(
      createElement(PinCard, {
        widget: { pin: widgetPin, size: "medium", title: null, color: "iris" },
        monitor,
        context: contextWhen(online),
        ...actions,
      }),
    );
  const both = { onEditWidget: () => {}, onStartReport: () => {} };

  const board = (editing: boolean, placed: readonly string[] = []) => {
    const source = newReportChart(uuid(31), "backlog_count");
    const reportPin = pinOf(uuid(2), {
      report_pin: homeReportPinFrom(
        { id: uuid(2), report_id: uuid(30), chart_id: source.id },
        { name: "Shift backlog", definition: { charts: [source] } },
        {},
      ),
      home: {},
      result: null,
    });
    const content = {
      placements: placed.map((pin_id) => ({ pin_id, size: "medium" })),
      design: plainHomeDesign,
    };
    return renderToStaticMarkup(
      createElement(PinBoard, {
        editor: { change: () => {} },
        layout: { ...content, layout_id: null, to_add: [] },
        editing: editing ? content : null,
        view: openHomeLayout(null),
        onView: () => {},
        monitor,
        pins: [widgetPin, reportPin],
        context: contextWhen(true),
        onReports: () => {},
        onOpenReport: () => {},
        ...both,
      }),
    );
  };

  it("sits on Home beside a report pin, each with its own way to Reports", () => {
    const html = board(false);
    const count = (words: string) => html.split(words).length - 1;
    assert.equal(count("Open in Reports"), 1);
    assert.equal(count('aria-label="Edit widget: '), 1);
    assert.equal(count('aria-label="Duplicate widget: '), 1);
    assert.equal(count('aria-label="Copy to a report: '), 1);
  });

  it("can't be edited or copied while the layout is being arranged", () => {
    const html = board(true);
    assert.match(html, /Mine/);
    assert.doesNotMatch(html, /Edit widget|Duplicate widget|Copy to a report/);
  });

  it("keeps its content and gains a handle and move buttons while arranged", () => {
    const html = board(true, [uuid(1), uuid(2)]);
    assert.equal(
      html.match(
        /<li class="home-widget"[^>]*data-home-widget="[^"]+"[^>]*><div class="home-widget-frame"><fieldset class="home-tools">/g,
      )?.length,
      2,
    );
    assert.equal(html.match(/data-home-move="/g)?.length, 4);
    assert.match(html, /<div inert="">[\s\S]*?<strong>1 /);
    assert.doesNotMatch(html, /data-dragging|data-moving|draggable/);
    assert.doesNotMatch(board(false), /home-tools|data-home-widget/);
  });

  it("draws the chart as the report builder does", () => {
    const html = card(true, both);
    assert.match(html, /<strong>1 /);
    assert.match(html, /How this is worked out/);
  });

  it("offers Edit, Duplicate and Copy by name, and locks them while offline", () => {
    for (const online of [true, false]) {
      const html = card(online, both);
      for (const words of [
        "Edit widget",
        "Duplicate widget",
        "Copy to a report",
      ]) {
        assert.ok(html.includes(`aria-label="${words}: Mine"`));
        assert.equal(isOff(buttonNamed(html, words)), !online);
      }
    }
  });

  it("offers no copy to someone who can't open the builder", () => {
    const html = card(true, { onEditWidget: () => {} });
    assert.ok(buttonNamed(html, "Edit widget"));
    assert.ok(buttonNamed(html, "Duplicate widget"));
    assert.equal(buttonNamed(html, "Copy to a report"), "");
  });
});

it("opens the copy in the builder from Home, for a person who reads reports", () => {
  const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");
  assert.match(
    shell,
    /onStartReport=\{\s*pms\.may\.read\s*\?\s*\(report\) =>\s*openFromHome\("reports", \(\) => \{\s*setPage\("reports"\);\s*showBuilder\(\{ kind: "new", \.\.\.report \}\);/,
  );
});
