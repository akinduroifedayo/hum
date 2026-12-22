import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import {
  type AskedChart,
  askAboutChart,
  askedChartNote,
  askOpenChart,
} from "../src/ask/chart-scope.ts";
import { askReaderOf, askSession } from "../src/ask/session.ts";
import { isCompact } from "../src/home/arrange.ts";
import { askableChart, widgetFace } from "../src/home/figures.ts";
import { customReportStore } from "../src/reports/custom-report-store.ts";
import { mount } from "./render-bar.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const CHART = uuid(10);
const OTHER_CHART = uuid(11);
const ASSET = uuid(20);
const LINE = uuid(21);
const PIN = uuid(30);
const AT = "2026-12-20T10:00:00.000Z";
const none = session.openingBacklogView.filters;
const fromReport = { kind: "report", report: REPORT, chart: CHART } as const;

const job: session.BacklogOrder = {
  id: uuid(100),
  code: "WO-1",
  title: "Inspect belt",
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
};
const resultOf = (chart: session.ReportChart, as_of = AT) => {
  assert.ok(chart.measure === "backlog_count");
  return session.reportBacklogResult(chart, {
    state: "available",
    site_id: SITE,
    as_of,
    definition: "Open work orders.",
    orders: [job],
    limits: { count: null, hours: null },
  });
};
const backlogResult = (filters: Record<string, string>) =>
  resultOf(
    session.filterReportChart(
      session.newReportChart(CHART, "backlog_count"),
      filters,
    ),
  );
const readyState = ({ scope }: AskedChart): session.AskState => ({
  kind: "ready",
  view: "open",
  scope,
  names: [],
  as_of: AT,
  turns: [],
});
const settled = async () => {
  for (let turns = 0; turns < 5; turns += 1)
    await new Promise((done) => setImmediate(done));
};

/** A report open on this phone, which can be published again under it. */
async function openReport(charts: readonly session.ReportChart[]) {
  const unreachable = { kind: "unreachable" } as const;
  const missing = { kind: "refused", error: { error: "not_found" } } as const;
  let report: session.SavedReport | null = {
    id: REPORT,
    name: "Sample weekly report",
    revision: 1,
    access: "viewer",
    definition: { charts },
  };
  const runs = new Map<string, session.ReportRun>();
  const net = { down: false, opens: 0, held: Promise.resolve() };
  let ids = 1000;
  const store = customReportStore({
    api: {
      open: async () => {
        net.opens += 1;
        if (net.down) return unreachable;
        return report ? { kind: "ok", value: report } : missing;
      },
      views: async () => ({ kind: "ok", value: [] }),
      options: async () => unreachable,
      start: async ({ id, source }) => {
        await net.held;
        if (!report) return missing;
        const { definition } = report;
        const shown =
          source.kind === "filtered"
            ? session.applyReaderFilters(definition, source.filters)
            : definition;
        assert.ok(shown);
        const run: session.ReportRun = {
          id,
          report_id: REPORT,
          name: report.name,
          state: "ready",
          progress: { done: 1, total: 1 },
          started_at: AT,
          finished_at: AT,
          results: shown.charts.map((chart) => resultOf(chart)),
        };
        runs.set(id, run);
        return { kind: "ok", value: run };
      },
      run: async (id) => {
        const run = runs.get(id);
        return run ? { kind: "ok", value: run } : missing;
      },
      cancel: async () => missing,
      evidence: async () => unreachable,
      explanation: async () => unreachable,
      dismissInsight: async () => unreachable,
    },
    pins: {
      reportPins: async () => ({ kind: "ok", value: [] }),
      addReportPin: async () => unreachable,
    },
    newId: () => uuid(ids++),
    onLost: () => assert.fail("signed out"),
    wait: settled,
  });
  await store.open(REPORT);
  const open = () => {
    const state = store.state();
    return state.kind === "open" ? state : null;
  };
  return {
    store,
    net,
    shown: () => ({ report: open(), pins: [], layout: null }),
    ask(chart: string): AskedChart {
      const now = open();
      const asked = now && askOpenChart(now, chart);
      assert.ok(asked);
      return asked;
    },
    publish(change: Partial<session.SavedReport>) {
      assert.ok(report);
      report = { ...report, ...change, revision: report.revision + 1 };
    },
    withdraw() {
      report = null;
    },
  };
}
const used = (filters: string) => t("mobile.ask.chart.used", { filters });
const unused = (filters: string) => t("mobile.ask.pmUnused", { filters });

describe("asking about one chart", () => {
  it("starts from the chart's own filters and names its report", () => {
    const { scope, note } = askAboutChart(fromReport, {
      result: backlogResult({ asset: ASSET, priority: "1" }),
      report: "Sample weekly report",
    });
    assert.deepEqual(scope, {
      source: "reports",
      filters: { ...none, asset: ASSET, priority: "1" },
      from: null,
    });
    assert.match(note, /in Sample weekly report\./);
    assert.ok(note.includes(t("mobile.ask.chart.scope")));
    assert.ok(note.includes(used("Asset, Priority")));
  });

  it("carries the group the reader chose, or says it can't", () => {
    const result = backlogResult({ asset: ASSET });
    const asking = (choice: session.ReportPick) =>
      askAboutChart(fromReport, { result, report: null, choice });
    const urgent = asking({ field: "priority", key: "1" });
    assert.deepEqual(urgent.scope, {
      source: "reports",
      filters: { ...none, asset: ASSET, priority: "1" },
      from: null,
    });
    for (const choice of [
      { field: "status", key: "approved" },
      { field: "asset", key: null },
      { field: "asset", key: uuid(29) },
    ] as const) {
      const { scope, note } = asking(choice);
      assert.ok("filters" in scope);
      assert.deepEqual(scope.filters, { ...none, asset: ASSET });
      assert.ok(note.includes(t("mobile.ask.chart.choice")));
    }
  });

  it("asks a dated Backlog chart on both its dates, and says so", () => {
    const before = "2026-12-10T23:59:59.999Z";
    const days = {
      from: "2026-12-11",
      to: "2026-12-20",
      start: "2026-12-11T00:00:00.000Z",
      end: AT,
      ended: true,
    };
    const live = backlogResult({ asset: ASSET });
    const { scope, note } = askAboutChart(fromReport, {
      result: {
        ...live,
        period: {
          dates: {
            state: "dated",
            time_zone: "UTC",
            as_of: AT,
            current: days,
            previous: { ...days, from: "2026-12-01", to: "2026-12-10" },
          },
          previous: resultOf(live.chart, before),
        },
      },
      report: null,
    });
    assert.deepEqual(scope, {
      source: "reports",
      filters: { ...none, asset: ASSET },
      from: before,
      to: AT,
    });
    assert.ok(note.includes(t("mobile.ask.chart.scopeDated")));
    assert.ok(!note.includes(t("mobile.ask.chart.scope")));
  });

  it("gives a parts chart's dates, and the filters Backlog can't use", () => {
    const chart = session.filterReportChart(
      session.newReportChart(CHART, "parts_issued"),
      { part: uuid(40) },
    );
    assert.ok(chart.measure === "parts_issued");
    const result = session.reportPartsResult(chart, {
      as_of: AT,
      range: { from: "2026-12-01", to: "2026-12-20", today: "2026-12-20" },
      movements: [],
    });
    const { scope, note } = askAboutChart(fromReport, { result, report: null });
    assert.ok("filters" in scope);
    assert.deepEqual(scope.filters, none);
    assert.ok(note.includes(session.dayWithYear("2026-12-01")));
    assert.ok(note.includes(session.dayWithYear("2026-12-20")));
    assert.ok(note.includes(unused("Part")));
  });
});

describe("a second chart", () => {
  it("starts over, even with the same filters, and has its own note", async () => {
    const sent: session.AskRequest[] = [];
    const talk = askSession({
      async ask(_site, request) {
        sent.push(request);
        return {
          state: "ready",
          access: "stamp",
          names: [],
          as_of: AT,
          answers: request.questions.map(
            () => ({ kind: "unsupported" }) as const,
          ),
        };
      },
      onSignedOut: () => assert.fail("signed out"),
    });
    const reader = askReaderOf(uuid(50), SITE, ["Planner"]);
    talk.setReader(reader);
    const read = () => talk.readFor(reader.key);
    const urgent = (id: string, title: string) => ({
      ...session.filterReportChart(
        session.newReportChart(id, "backlog_count"),
        { priority: "1" },
      ),
      title,
    });
    const page = await openReport([
      urgent(CHART, "First"),
      urgent(OTHER_CHART, "Second"),
    ]);
    const shown = page.shown();
    const first = page.ask(CHART);
    const second = page.ask(OTHER_CHART);
    talk.start(first.scope);
    await settled();
    assert.ok(talk.ask("show jobs"));
    await settled();
    assert.equal(askedChartNote(first, read(), shown), first.note);

    talk.start(second.scope);
    assert.equal(askedChartNote(second, read(), shown), null);
    await settled();
    const state = read();
    assert.ok(state.kind === "ready");
    assert.deepEqual(state.turns, []);
    assert.deepEqual(sent.at(-1)?.questions, []);
    assert.equal(askedChartNote(first, state, shown), null);
    assert.equal(askedChartNote(second, state, shown), second.note);
    assert.equal(
      askedChartNote(second, state, { ...shown, report: null }),
      null,
      "the report closed or its access ended",
    );
  });
});

describe("a chart asked about, then its report changes", () => {
  const plain = session.newReportChart(CHART, "backlog_count");
  const other = session.newReportChart(OTHER_CHART, "backlog_count");
  const asking = async (chart: session.ReportChart = plain) => {
    const page = await openReport([chart, other]);
    const asked = page.ask(CHART);
    const note = () => askedChartNote(asked, readyState(asked), page.shown());
    assert.equal(note(), asked.note);
    return { ...page, asked, note };
  };
  const publications: Record<string, Partial<session.SavedReport>> = {
    "the chart removed": { definition: { charts: [other] } },
    "the chart renamed": {
      definition: { charts: [{ ...plain, title: "Sample title" }, other] },
    },
    "another filter": {
      definition: {
        charts: [session.filterReportChart(plain, { priority: "1" }), other],
      },
    },
    "another report name": { name: "Sample monthly report" },
  };
  for (const [change, publication] of Object.entries(publications))
    it(`drops the note on the read that finds ${change}`, async () => {
      const { store, net, note, publish, shown } = await asking();
      publish(publication);
      let figures = () => {};
      net.held = new Promise<void>((done) => {
        figures = done;
      });
      const checking = store.recheck();
      await settled();
      assert.equal(net.opens, 2, "one to open it, one to check it");
      assert.equal(shown().report?.report.revision, 2);
      assert.equal(note(), null, "before the new figures arrive");
      figures();
      await checking;
      assert.equal(note(), null);
    });

  it("drops a note whose filter now has another value", async () => {
    const urgent = session.filterReportChart(plain, { priority: "1" });
    const { store, note, publish } = await asking(urgent);
    publish({
      definition: {
        charts: [session.filterReportChart(plain, { priority: "2" }), other],
      },
    });
    await store.recheck();
    assert.equal(note(), null);
  });

  it("keeps it over a publication that leaves the chart alone", async () => {
    const { store, asked, note, publish } = await asking();
    publish({ definition: { charts: [plain] } });
    await store.recheck();
    assert.equal(note(), asked.note);
  });

  it("hides it while the report can't be checked", async () => {
    const { store, net, asked, note } = await asking();
    net.down = true;
    await store.recheck();
    assert.equal(note(), null);
    net.down = false;
    await store.recheck();
    assert.equal(note(), asked.note);
  });

  it("drops it once access to the report ends", async () => {
    const { store, note, withdraw } = await asking();
    withdraw();
    await store.recheck();
    assert.equal(note(), null);
  });

  it("goes with the reader's own filters and choice", async () => {
    const page = await openReport([
      session.groupReportChart(plain, "priority"),
    ]);
    await page.store.select(CHART, { key: "1" });
    const asked = page.ask(CHART);
    const note = () => askedChartNote(asked, readyState(asked), page.shown());
    assert.ok("filters" in asked.scope);
    assert.equal(asked.scope.filters.priority, "1");
    assert.equal(note(), asked.note);
    await page.store.select(CHART, null);
    assert.equal(note(), null);
    await page.store.select(CHART, { key: "1" });
    assert.equal(note(), asked.note);
    await page.store.change((chart) =>
      session.filterReportChart(chart, { asset: ASSET }),
    );
    assert.equal(note(), null);
  });
});

describe("asking from a pinned chart on Home", () => {
  const placed = { id: PIN, report_id: REPORT, chart_id: CHART };
  const report_pin: session.AvailableHomeReportPin = {
    ...placed,
    state: "available",
    report_name: "Sample weekly report",
    chart: session.newReportChart(CHART, "backlog_count"),
    filters: { location: { from: "home" } },
  };
  const slotOf = (
    data: session.MonitorPin,
  ): session.MonitorSlot<session.MonitorPin> => ({
    value: { site_id: SITE, as_of: AT, filters: none, data },
    failure: null,
    refreshing: false,
    stale: false,
    expired: false,
  });
  const home = { location: LINE };
  const chart = session.resolveHomeReportPin(report_pin, home);
  assert.ok(chart.measure === "backlog_count");
  const slot = slotOf({
    report_pin,
    home,
    result: { ...backlogResult({}), chart },
  });
  const gone = slotOf({
    report_pin: { ...placed, state: "unavailable" },
    home: {},
    result: null,
  });

  function draw() {
    const at = { slot };
    const asked: AskedChart[] = [];
    const retried: string[] = [];
    const mounted = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 360,
        sync: { kind: "synced" } as never,
      },
      "home/HomeWidgets.tsx",
      "HomeWidgets",
      {
        ...session,
        t,
        isCompact,
        widgetFace,
        askableChart,
        askAboutChart,
        PLAIN_LAYOUT: {
          layout_id: null,
          placements: [],
          design: session.plainHomeDesign,
          to_add: [],
        },
        useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
        homeScreen: () => ({
          tabs: [],
          tab_id: null,
          groups: [
            {
              section: null,
              folded: false,
              widgets: [
                {
                  pin: { id: PIN, slot: at.slot },
                  size: "medium",
                  title: null,
                },
              ],
            },
          ],
          out_of_sight: [],
          to_add: [],
        }),
      },
      ["home/HomeCards.tsx"],
    );
    const link = (offered = true) => {
      const parts =
        mounted
          .show(() => ({
            home: {
              monitor: {
                subscribe: () => () => {},
                current: () => ({
                  lost: null,
                  pins: [{ id: PIN, slot: at.slot }],
                  widgets: {
                    pins: { value: {}, failure: null, expired: false },
                  },
                }),
                retryPin: async (id: string) => retried.push(id),
              },
              arrange: {
                subscribe: () => () => {},
                state: () => ({ status: "ready", saved: null, editing: null }),
              },
            },
            timeZone: "UTC",
            onOpenBacklog: () => assert.fail("opened Backlog"),
            onOpenCompliance: () => assert.fail("opened PM compliance"),
            onAskChart: offered
              ? (chart: AskedChart) => asked.push(chart)
              : undefined,
          }))
          .at(-1)?.parts ?? [];
      const press = parts.find(
        ({ type, props }) =>
          type === "Press" &&
          props.label ===
            t("mobile.ask.chart.askNamed", {
              chart: widgetFace(PIN, slot).name,
            }),
      )?.props.onPress;
      return typeof press === "function" ? () => void press() : null;
    };
    return { at, asked, retried, link };
  }

  it("uses the Home filter the pin follows, and says where it is from", () => {
    const { asked, link } = draw();
    const press = link();
    assert.ok(press);
    press();
    const [first] = asked;
    assert.ok(first);
    assert.deepEqual(first.origin, { kind: "pin", pin: PIN });
    assert.deepEqual(first.source, { report: REPORT, chart: CHART });
    assert.deepEqual(first.scope, {
      source: "home",
      filters: { ...none, location: LINE },
      from: null,
    });
    assert.match(first.note, /Sample weekly report/);
    assert.ok(first.note.includes(used("Location")));
  });

  it("isn't offered with AI off, out of date, or once the chart is closed", () => {
    const { at, asked, retried, link } = draw();
    assert.equal(link(false), null);
    const press = link();
    assert.ok(press);
    at.slot = { ...slot, stale: true };
    assert.equal(link(), null);
    at.slot = gone;
    assert.equal(link(), null);
    press();
    assert.deepEqual(asked, []);
    assert.deepEqual(retried, [PIN]);
  });

  const pinSlot = (
    pin: Partial<session.AvailableHomeReportPin> = {},
    filters: session.HomeFilters = home,
    as_of = AT,
  ) => {
    const now = { ...report_pin, ...pin };
    return slotOf({
      report_pin: now,
      home: filters,
      result: resultOf(session.resolveHomeReportPin(now, filters), as_of),
    });
  };
  const titled = (
    title: string | null,
  ): Pick<session.HomeLayout, "design"> => ({
    design: {
      ...session.plainHomeDesign,
      widgets: [{ pin_id: PIN, title, color: "iris", section_id: null }],
    },
  });
  const askedAs = (title: string | null) => {
    const chart = askableChart(PIN, pinSlot(), title);
    assert.ok(chart);
    const asked = askAboutChart({ kind: "pin", pin: PIN }, chart);
    const note = (now: typeof slot | null, name = title) =>
      askedChartNote(asked, readyState(asked), {
        report: null,
        pins: now ? [{ id: PIN, slot: now }] : [],
        layout: titled(name),
      });
    return { asked, note };
  };

  it("takes its note away when the pin's report closes to the person", () => {
    const { asked, note } = askedAs(null);
    assert.equal(note(pinSlot()), asked.note);
    assert.equal(note(gone), null);
    assert.equal(note({ ...pinSlot(), stale: true }), null);
    assert.equal(note(null), null);
  });

  it("keeps its note over new figures for the same chart", () => {
    const { asked, note } = askedAs(null);
    const later = pinSlot({}, home, "2026-12-20T11:00:00.000Z");
    assert.equal(note(later), asked.note);
  });

  it("takes its note away when the pin shows something else", () => {
    const { note } = askedAs(null);
    const replaced = {
      "another chart that looks the same": pinSlot({ chart_id: OTHER_CHART }),
      "the same chart id in another report": pinSlot({ report_id: uuid(3) }),
      "a renamed report": pinSlot({ report_name: "Sample monthly report" }),
      "a changed chart": pinSlot({
        chart: session.filterReportChart(report_pin.chart, { priority: "1" }),
      }),
      "another Home filter": pinSlot({}, { location: uuid(22) }),
    };
    for (const [what, now] of Object.entries(replaced))
      assert.equal(note(now), null, what);
  });

  it("follows the title the person gave the widget", () => {
    const { asked, note } = askedAs("Sample title");
    assert.match(asked.note, /Sample title/);
    assert.equal(note(pinSlot()), asked.note);
    assert.equal(note(pinSlot(), "Sample new title"), null);
    assert.equal(note(pinSlot(), null), null);
  });
});

it("starts a new conversation in the shell, and only where AI answers", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    shell,
    /setAskedChart\(asked\);\s*ask\.startChart\(asked, askedTitle\(asked\.origin, homeLayout\)\);/,
  );
  assert.match(shell, /if \(chartUnseen\) askTalk\?\.synced\(\);/);
  assert.match(
    shell,
    /onAskChart=\{\s*homeAskDates !== undefined && status\.connection === "online"\s*\? askChart\s*: undefined\s*\}/,
  );
  assert.match(shell, /<CustomReportScreen\s[\s\S]*?onAskChart=\{askChart\}/);
});
