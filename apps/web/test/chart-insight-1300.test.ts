import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  type ChartInsightAnswer,
  type ChartObservation,
  explainReportChart,
  filterReportChart,
  homeReportPinFrom,
  isReportBacklogChart,
  type MonitorPin,
  monitorPinCard,
  newReportChart,
  openHomeLayout,
  openingBacklogView,
  openingPmComplianceView,
  plainHomeDesign,
  type ReportBacklogResult,
  type ReportRunSource,
  reportBacklogResult,
} from "@hum/session";
import ts from "typescript";
import { chartAskScope } from "../src/ask/ask-model.ts";
import { createChartInsightsApi } from "../src/chart-insights-api.ts";
import { pinExplained, pinRunInsight } from "../src/home/pin-insight.ts";
import {
  CLOSED_INSIGHT,
  createInsightReader,
  type InsightSource,
  type InsightState,
} from "../src/reports/chart-insight.ts";
import type { RunApi } from "../src/reports/delivery/follow.ts";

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
const { ChartInsightView } = await import("../src/reports/ChartInsight.tsx");
const { PinBoard } = await import("../src/home/HomePins.tsx");

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PIN = uuid(1);
const LINE_3 = uuid(3);
const AT = "2026-12-21T15:00:00.000Z";
const EARLIER = "2026-12-14T15:00:00.000Z";

const order = (n: number): BacklogOrder => ({
  id: uuid(100 + n),
  code: `WO-${n}`,
  title: `Inspect belt ${n}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: LINE_3, code: null, name: "Line 3" }],
  assigned: [],
});

function resultAt(as_of: string, location: string | null = null) {
  const chart = filterReportChart(newReportChart(PIN, "backlog_count"), {
    location,
  });
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, {
    state: "available",
    site_id: "site-1",
    as_of,
    definition: "Open work orders.",
    orders: [order(1), order(2)],
    limits: { count: null, hours: null },
  });
}

const seen: ChartObservation = {
  kind: "share",
  key: "1",
  label: "Urgent",
  value: 3,
  total: 4,
};
const answerWith = (
  observation: ChartObservation | null,
  ai = true,
): ChartInsightAnswer => ({
  explanation: explainReportChart(resultAt(AT)),
  insight: { ai, hidden: false, observation },
});

const no = (error: string) => ({ ok: false, error: { error } }) as const;
const yes = <T>(value: T) => ({ ok: true, value }) as const;
const settled = () => new Promise((resolve) => setImmediate(resolve));
const online = { online: true, reading: "" };

type Explained = Awaited<ReturnType<InsightSource["explain"]>>;

function setUp({ auto = false } = {}) {
  const world = {
    explained: yes(answerWith(seen)) as Explained,
    dismissed: yes(undefined) as Awaited<ReturnType<InsightSource["dismiss"]>>,
    reads: 0,
    stops: 0,
    refused: 0,
    sent: [] as ChartObservation[],
    hold: null as Promise<Explained> | null,
  };
  const reader = createInsightReader({
    auto,
    refused: () => {
      world.refused += 1;
    },
    source: {
      explain: async () => {
        world.reads += 1;
        return world.hold ?? world.explained;
      },
      dismiss: async (observation) => {
        world.sent.push(observation);
        return world.dismissed;
      },
      stop: () => {
        world.stops += 1;
      },
    },
  });
  return { reader, world };
}

describe("one chart's explanation", () => {
  it("reads nothing until asked, then checks access again each time it opens", async () => {
    const { reader, world } = setUp();
    reader.follow(online);
    await settled();
    assert.equal(world.reads, 0);
    await reader.show();
    assert.equal(reader.current().answer?.insight.observation, seen);
    reader.hide();
    await reader.show();
    assert.equal(world.reads, 2);
  });

  it("offers an observation before Explain only on a chart that reads by itself", async () => {
    const { reader, world } = setUp({ auto: true });
    reader.follow(online);
    await settled();
    assert.equal(reader.current().open, false);
    assert.equal(reader.current().answer?.insight.observation, seen);
    reader.follow({ ...online });
    assert.equal(world.reads, 1);
    reader.follow({ online: true, reading: "newer figures" });
    await settled();
    assert.equal(world.reads, 2);
  });

  it("keeps the explanation while the site's AI is off", async () => {
    const { reader, world } = setUp();
    world.explained = yes(answerWith(null, false));
    reader.follow(online);
    await reader.show();
    assert.equal(reader.current().answer?.explanation.total.value, 2);
    assert.equal(reader.current().problem, null);
  });

  it("drops everything on a refusal, and checks the page only when the person asked", async () => {
    const { reader, world } = setUp({ auto: true });
    world.explained = no("not_found");
    reader.follow(online);
    await settled();
    assert.equal(reader.current().problem, null);
    assert.equal(world.refused, 0);

    world.explained = yes(answerWith(seen));
    await reader.show();
    world.explained = no("access_refused");
    await reader.show();
    assert.equal(reader.current().answer, null);
    assert.equal(reader.current().problem, "gone");
    assert.equal(world.refused, 1);
  });

  it("shows nothing it can't check offline, and asks again when back", async () => {
    const { reader, world } = setUp();
    reader.follow(online);
    await reader.show();
    reader.follow({ online: false, reading: "" });
    assert.equal(reader.current().answer, null);
    assert.equal(reader.current().open, true);
    await reader.show();
    assert.equal(world.reads, 1);
    reader.follow(online);
    await settled();
    assert.equal(world.reads, 2);
    assert.ok(reader.current().answer);
  });

  it("ignores an answer that comes after Explain was closed", async () => {
    const { reader, world } = setUp();
    let give = (_: Explained) => {};
    world.hold = new Promise((resolve) => {
      give = resolve;
    });
    reader.follow(online);
    const reading = reader.show();
    const stops = world.stops;
    reader.hide();
    assert.equal(world.stops, stops + 1);
    give(yes(answerWith(seen)));
    await reading;
    assert.deepEqual(reader.current(), { ...CLOSED_INSIGHT, online: true });
  });

  it("dismisses the observation the person saw and keeps the explanation", async () => {
    const { reader, world } = setUp();
    reader.follow(online);
    await reader.show();
    assert.equal(await reader.dismiss(), true);
    assert.deepEqual(world.sent, [seen]);
    assert.equal(reader.current().answer?.insight.observation, null);
    assert.ok(reader.current().answer?.explanation);
    assert.equal(await reader.dismiss(), false);
  });

  it("reads again when the figure moved under a dismissal", async () => {
    const { reader, world } = setUp();
    reader.follow(online);
    await reader.show();
    const moved = { ...seen, value: 4 };
    world.dismissed = no("changed");
    world.explained = yes(answerWith(moved));
    assert.equal(await reader.dismiss(), false);
    assert.equal(reader.current().answer?.insight.observation, moved);
  });

  it("keeps the observation when a dismissal didn't get through", async () => {
    const { reader, world } = setUp();
    reader.follow(online);
    await reader.show();
    world.dismissed = no("no_connection");
    assert.equal(await reader.dismiss(), false);
    assert.equal(reader.current().problem, "not_dismissed");
    assert.equal(reader.current().answer?.insight.observation, seen);
  });
});

describe("a pin's explanation", () => {
  const source: ReportRunSource = { kind: "home", widgets: [PIN] };

  function desk(states: ("running" | "ready" | "failed" | "active")[]) {
    const calls: unknown[][] = [];
    let ids = 500;
    const next = (id: string) => {
      const state = states.shift() ?? "running";
      return state === "active"
        ? no("run_active")
        : yes({ id, state, progress: { done: 0, total: 1 } });
    };
    const runs = {
      start: async (_site: string, id: string, asked: ReportRunSource) => {
        calls.push(["start", id, asked]);
        return next(id);
      },
      run: async (_site: string, id: string) => {
        calls.push(["run", id]);
        return next(id);
      },
      cancel: async (_site: string, id: string) => {
        calls.push(["cancel", id]);
        return yes({ id, state: "cancelled" });
      },
    } as unknown as RunApi;
    const insight = pinRunInsight({
      runs,
      insights: {
        explainRun: async (_site, run, chart) => {
          calls.push(["explain", run, chart]);
          return yes(answerWith(seen));
        },
        dismissRun: async (_site, run, chart) => {
          calls.push(["dismiss", run, chart]);
          return yes(undefined);
        },
      },
      site: "site-1",
      chart: PIN,
      source,
      newId: () => uuid(ids++),
      wait: settled as () => Promise<void>,
    });
    return { insight, calls };
  }

  it("prepares the pin's own run, then explains and dismisses in it", async () => {
    const { insight, calls } = desk(["running", "ready"]);
    assert.ok((await insight.explain()).ok);
    await insight.dismiss(seen);
    assert.deepEqual(calls, [
      ["start", uuid(500), source],
      ["run", uuid(500)],
      ["explain", uuid(500), PIN],
      ["dismiss", uuid(500), PIN],
    ]);
  });

  it("waits for another run, and says so when it doesn't end", async () => {
    const freed = desk(["active", "ready"]);
    assert.ok((await freed.insight.explain()).ok);
    const stuck = desk(["active", "active", "active", "active"]);
    assert.deepEqual(await stuck.insight.explain(), no("run_active"));
  });

  it("cancels a run nobody is waiting for, and explains nothing from it", async () => {
    const { insight, calls } = desk([]);
    const explaining = insight.explain();
    await settled();
    insight.stop?.();
    assert.equal((await explaining).ok, false);
    assert.ok(calls.some(([what]) => what === "cancel"));
    assert.ok(!calls.some(([what]) => what === "explain"));
  });

  it("explains nothing from a run that failed", async () => {
    const { insight, calls } = desk(["failed"]);
    assert.equal((await insight.explain()).ok, false);
    assert.equal(calls.length, 1);
  });

  it("runs a Backlog view with the pin's filters, and keeps them for Ask Hum", () => {
    const filters = { ...openingBacklogView.filters, location: LINE_3 };
    const explained = pinExplained({
      state: "shown",
      id: PIN,
      name: "Line 3 jobs",
      view: { ...openingBacklogView, filters, measure: "hours" },
    } as unknown as Parameters<typeof pinExplained>[0]);
    assert.deepEqual(explained?.from, {
      kind: "run",
      chart: PIN,
      source: {
        kind: "definition",
        name: "Line 3 jobs",
        definition: {
          charts: [{ ...newReportChart(PIN, "backlog_hours"), filters }],
        },
      },
    });
    assert.deepEqual(explained?.ask, { source: "home", filters, from: null });
  });

  it("reads a PM pin with its own dates and filters, without an Ask Hum scope", () => {
    const explained = pinExplained({
      state: "shown",
      id: PIN,
      name: "PMs",
      view: openingPmComplianceView,
      answer: {},
    } as unknown as Parameters<typeof pinExplained>[0]);
    assert.deepEqual(explained?.from, {
      kind: "pm",
      view: openingPmComplianceView,
    });
    assert.equal(explained?.ask, null);
  });

  it("offers nothing where the pin shows no figure", () => {
    assert.equal(pinExplained({ state: "unavailable", id: PIN }), null);
    assert.equal(
      pinExplained({ state: "unread", id: PIN, name: "Line 3 jobs" }),
      null,
    );
  });
});

describe("a chart's Ask Hum scope", () => {
  const period = (
    ended: boolean,
  ): NonNullable<ReportBacklogResult["period"]> => {
    const days = {
      from: "2026-12-15",
      to: "2026-12-21",
      start: EARLIER,
      end: AT,
      ended,
    };
    return {
      dates: {
        state: "dated",
        time_zone: "UTC",
        as_of: AT,
        current: days,
        previous: { ...days, end: EARLIER, ended: true },
      },
      previous: resultAt(EARLIER, LINE_3),
    };
  };

  it("keeps the source, every filter and the date compared with", () => {
    const live = resultAt(AT, LINE_3);
    const filters = { ...openingBacklogView.filters, location: LINE_3 };
    assert.deepEqual(chartAskScope("reports", live), {
      source: "reports",
      filters,
      from: null,
    });
    assert.deepEqual(
      chartAskScope("home", { ...live, period: period(false) }),
      {
        source: "home",
        filters,
        from: EARLIER,
      },
    );
  });

  it("offers none for dates that ended, a formula or another measure", () => {
    const live = resultAt(AT);
    assert.equal(
      chartAskScope("reports", { ...live, period: period(true) }),
      null,
    );
    const formula = { ...live.chart, calculation: {} } as typeof live.chart;
    assert.equal(chartAskScope("reports", { ...live, chart: formula }), null);
    const stops = { ...live, source: "asset_stops" } as unknown;
    assert.equal(
      chartAskScope("reports", stops as Parameters<typeof chartAskScope>[1]),
      null,
    );
  });
});

describe("the chart insight routes", () => {
  it("names the run, chart, dates and filters it is about", async () => {
    const calls: unknown[][] = [];
    const api = createChartInsightsApi(async (path, init) => {
      calls.push([
        init?.method,
        String(path),
        init?.body ? JSON.parse(String(init.body)) : null,
      ]);
      return Response.json(
        init?.method === "PUT" ? { saved: true } : answerWith(seen),
      );
    });
    const { range, filters } = openingPmComplianceView;
    const line3 = { ...filters, location: LINE_3 };
    assert.deepEqual(
      await api.explainRun("s 1", uuid(9), PIN),
      yes(answerWith(seen)),
    );
    await api.dismissRun("s 1", uuid(9), PIN);
    await api.explainPm("s1", range, line3);
    await api.dismissPm("s1", range, line3, seen);
    const run = `/api/sites/s%201/report-runs/${uuid(9)}`;
    const pm = "/api/sites/s1/pm-compliance";
    const query = `days=30&location=${LINE_3}`;
    assert.deepEqual(calls, [
      ["GET", `${run}/explanation?chart=${PIN}`, null],
      ["PUT", `${run}/dismissal`, { chart: PIN }],
      ["GET", `${pm}/explanation?${query}`, null],
      ["PUT", `${pm}/dismissal?${query}`, { observation: seen }],
    ]);
  });
});

describe("what a chart offers", () => {
  const draw = (state: Partial<InsightState>, over: object = {}) =>
    renderToStaticMarkup(
      createElement(ChartInsightView, {
        state: { ...CLOSED_INSIGHT, online: true, ...state },
        name: "Open jobs",
        timeZone: "UTC",
        online: true,
        onAsk: () => {},
        onShow: () => {},
        onHide: () => {},
        onDismiss: async () => true,
        ...over,
      }),
    );

  it("names the chart on Explain, Ask Hum and Dismiss", () => {
    const html = draw({ answer: answerWith(seen) });
    assert.match(html, /aria-expanded="false" aria-label="Explain Open jobs"/);
    assert.match(html, /aria-label="Ask Hum about Open jobs"/);
    assert.match(html, /aria-label="Dismiss the observation on Open jobs"/);
    assert.doesNotMatch(html, /<li>/);
  });

  it("explains by hand with AI off, with no observation or Ask Hum", () => {
    const html = draw({ open: true, answer: answerWith(null, false) });
    assert.match(html, /aria-label="How Open jobs was worked out"/);
    assert.match(html, /<li>/);
    assert.doesNotMatch(html, /Ask Hum|Dismiss/);
  });

  it("holds the facts back until access is checked again", () => {
    const html = draw({
      open: true,
      work: "reading",
      answer: answerWith(null),
    });
    assert.match(html, /Working out the explanation/);
    assert.doesNotMatch(html, /<li>/);
  });

  it("shows no facts or observation while offline", () => {
    const html = draw(
      { open: true, answer: answerWith(seen) },
      { online: false },
    );
    assert.match(html, /when you’re connected/);
    assert.doesNotMatch(html, /<li>|Urgent|Dismiss/);
  });
});

describe("a linked pin on Home", () => {
  const source = newReportChart(uuid(31), "backlog_count");
  const pin = homeReportPinFrom(
    { id: PIN, report_id: uuid(30), chart_id: source.id },
    { name: "Shift backlog", definition: { charts: [source] } },
    {},
  );
  const unread = {
    report_pin: pin,
    home: {},
    result: null,
  } as unknown as MonitorPin;
  const card = monitorPinCard(unread);
  assert.ok("chart" in card);
  const { chart } = card;
  assert.ok(isReportBacklogChart(chart));
  const data = { ...unread, result: { ...resultAt(AT), chart } };

  const board = (editing: boolean, onAsk?: () => void) => {
    const content = { placements: [], design: plainHomeDesign };
    return renderToStaticMarkup(
      createElement(PinBoard, {
        editor: { change: () => {} },
        layout: { ...content, layout_id: null, to_add: [] },
        editing: editing ? content : null,
        view: openHomeLayout(null),
        onView: () => {},
        monitor: { retry: async () => {}, retryPin: async () => {} },
        pins: [
          {
            id: PIN,
            slot: {
              value: { site_id: "site-1", as_of: AT, filters: {}, data },
              failure: null,
              refreshing: false,
              stale: false,
              expired: false,
            },
          },
        ],
        context: {
          siteId: "site-1",
          timeZone: "UTC",
          online: true,
          now: new Date(AT),
          openOrder: undefined,
        },
        onReports: () => {},
        onOpenReport: () => {},
        onEditWidget: undefined,
        onStartReport: undefined,
        onAsk,
      }),
    );
  };

  it("offers Explain with AI off, and Ask Hum once it is on", () => {
    assert.match(board(false), /aria-label="Explain /);
    assert.doesNotMatch(board(false), /Ask Hum/);
    assert.match(
      board(false, () => {}),
      /aria-label="Ask Hum about /,
    );
  });

  it("offers neither while the layout is being arranged", () => {
    assert.doesNotMatch(
      board(true, () => {}),
      /aria-label="Explain |Ask Hum/,
    );
  });
});

describe("the Shell", () => {
  const shell = readFileSync(new URL("shell/Shell.tsx", src), "utf8");

  it("gives Home's pins and both report pages the one conversation", () => {
    assert.match(shell, /onAskPin=\{ask\.enabled \? ask\.open : undefined\}/);
    assert.equal(
      shell.match(/onAsk=\{ask\.enabled \? ask\.open : undefined\}/g)?.length,
      2,
    );
  });
});
