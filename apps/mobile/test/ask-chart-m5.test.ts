import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import {
  type AskedChart,
  askAboutChart,
  askedChartNote,
} from "../src/ask/chart-scope.ts";
import { askReaderOf, askSession } from "../src/ask/session.ts";
import { isCompact } from "../src/home/arrange.ts";
import { askableChart, widgetFace } from "../src/home/figures.ts";
import { mount } from "./render-bar.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = uuid(1);
const REPORT = uuid(2);
const CHART = uuid(10);
const ASSET = uuid(20);
const LINE = uuid(21);
const PIN = uuid(30);
const AT = "2026-12-20T10:00:00.000Z";
const none = session.openingBacklogView.filters;
const fromReport = { kind: "report", report: REPORT } as const;

const backlogResult = (filters: Record<string, string>) => {
  const chart = session.filterReportChart(
    session.newReportChart(CHART, "backlog_count"),
    filters,
  );
  assert.ok(chart.measure === "backlog_count");
  return session.reportBacklogResult(chart, {
    state: "available",
    site_id: SITE,
    as_of: AT,
    definition: "Open work orders.",
    orders: [],
    limits: { count: null, hours: null },
  });
};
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
    ] as const) {
      const { scope, note } = asking(choice);
      assert.ok("filters" in scope);
      assert.deepEqual(scope.filters, { ...none, asset: ASSET });
      assert.ok(note.includes(t("mobile.ask.chart.choice")));
    }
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
  const settled = () => new Promise((done) => setImmediate(done));
  const shown = { report: REPORT, pins: [] };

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
    const about = (name: string) =>
      askAboutChart(fromReport, {
        result: backlogResult({ priority: "1" }),
        name,
        report: null,
      });
    const first = about("First");
    const second = about("Second");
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
      askedChartNote(second, state, { report: null, pins: [] }),
      null,
      "the report closed or its access ended",
    );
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

  it("takes its note away when the pin's report closes to the person", () => {
    const asked = askAboutChart(
      { kind: "pin", pin: PIN },
      { result: backlogResult({}), report: "Sample weekly report" },
    );
    const state: session.AskState = {
      kind: "ready",
      view: "open",
      scope: asked.scope,
      names: [],
      as_of: AT,
      turns: [],
    };
    const note = (now: typeof slot) =>
      askedChartNote(asked, state, {
        report: null,
        pins: [{ id: PIN, slot: now }],
      });
    assert.equal(note(slot), asked.note);
    assert.equal(note(gone), null);
  });
});

it("starts a new conversation in the shell, and only where AI answers", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    shell,
    /setAskedChart\(asked\);\s*ask\.session\.start\(asked\.scope\);/,
  );
  assert.match(
    shell,
    /onAskChart=\{\s*backlogAskFrom !== undefined && status\.connection === "online"\s*\? askChart\s*: undefined\s*\}/,
  );
  assert.match(shell, /<CustomReportScreen\s[\s\S]*?onAskChart=\{askChart\}/);
});
