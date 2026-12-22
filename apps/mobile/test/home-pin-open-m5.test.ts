import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, type TestContext } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { BacklogError } from "../src/backlog/api.ts";
import { backlogStore } from "../src/backlog/store.ts";
import { isCompact } from "../src/home/arrange.ts";
import { widgetFace } from "../src/home/figures.ts";
import { h, mount } from "./render-bar.ts";

const NOW = "2026-12-12T18:00:00.000Z";
const LINE = "10000000-0000-4000-8000-000000000001";
const CREW = "10000000-0000-4000-8000-000000000002";
const settle = () => new Promise((resolve) => setImmediate(resolve));

const backlog: session.Backlog = {
  state: "available",
  site_id: "s1",
  as_of: NOW,
  definition: "Definition words.",
  orders: [],
  limits: { count: null, hours: null },
};
const backlogSettings: session.BacklogViewSettings = {
  ...session.backlogViewSettings(session.openingBacklogView),
  measure: "hours",
  presentation: "table",
  filters: { ...session.openingBacklogView.filters, priority: "1" },
};
const backlogPin: session.MonitorViewPin = {
  pin: {
    id: "pin-1",
    kind: "backlog",
    view_id: "view-1",
    link: "linked",
    state: "available",
    name: "Urgent on Line 3",
    settings: backlogSettings,
    filters: { location: { from: "home" } },
  },
  home: { location: LINE },
  backlog,
  compliance: null,
};

const none = { early: 0, late: 0, overdue: 0, skipped: 0 };
const pmSettings: session.PmComplianceViewSettings = {
  range: { kind: "dates", from: "2026-10-01", to: "2026-10-31" },
  filters: { ...session.openingPmComplianceView.filters, crew: CREW },
  presentation: "timeline",
};
const pmPin: session.MonitorViewPin = {
  pin: {
    id: "pin-1",
    kind: "pm_compliance",
    view_id: "view-2",
    link: "copy",
    state: "available",
    name: "Day crew",
    settings: pmSettings,
  },
  home: {},
  backlog: null,
  compliance: session.parsePmComplianceAnswer({
    scope: "subset",
    range: { from: "2026-10-01", to: "2026-10-31", today: "2026-12-12" },
    site: {
      due: 4,
      left_out: 0,
      rate: 100,
      counts: { ...none, on_time: 4, paused: 0, switched_off: 0 },
      shares: { ...none, on_time: 100 },
      target: null,
      state: "no_target_set",
      more_on_time_needed: null,
    },
    crews: [],
    assets: [],
    switched_off: { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: 0,
    definition: { metric: "Counted.", target: null, route: "By asset." },
  }),
};

const REPORT = "10000000-0000-4000-8000-000000000003";
const CHART = "10000000-0000-4000-8000-000000000004";
const ASSET = "10000000-0000-4000-8000-000000000006";
const OTHER_LINE = "10000000-0000-4000-8000-000000000007";
const reportPin: session.AvailableHomeReportPin = {
  id: "10000000-0000-4000-8000-000000000005",
  report_id: REPORT,
  chart_id: CHART,
  state: "available",
  report_name: "Sample weekly report",
  chart: session.newReportChart(CHART, "backlog_count"),
  filters: {},
};
const pinnedChart = session.resolveHomeReportPin(reportPin, {});
assert.ok(pinnedChart.measure === "backlog_count");
const customPin: session.MonitorReportPin = {
  report_pin: reportPin,
  home: {},
  result: { source: "backlog", chart: pinnedChart, backlog },
};

const labels = {
  backlog: t("mobile.home.m5.backlog.report"),
  pm_compliance: t("mobile.home.m5.widgets.openCompliance"),
  custom: t("mobile.customReport.open"),
};
type Shown = session.MonitorViewPin | session.MonitorReportPin;
const kindOf = (shown: Shown) =>
  "pin" in shown ? shown.pin.kind : ("custom" as const);

async function home(test: TestContext, shown: Shown) {
  const reading = <T>(data: T) => ({
    kind: "ok" as const,
    value: {
      site_id: "s1",
      as_of: NOW,
      filters: session.openingBacklogView.filters,
      data,
    },
  });
  const failed = { kind: "failed", reason: "no_connection" } as const;
  const server: {
    listed: session.MonitorListedPin[];
    pin: session.MonitorRead<session.MonitorPin>;
  } = {
    listed: [
      "pin" in shown
        ? shown.pin
        : { id: shown.report_pin.id, kind: "report" as const },
    ],
    pin: reading(shown),
  };
  const monitor = session.createMonitor({
    reads: {
      widget: async (widget) =>
        (widget === "pins" ? reading(server.listed) : failed) as never,
      pin: async () => server.pin,
    },
    filters: session.openingBacklogView.filters,
  });
  test.after(() => monitor.close());
  await settle();
  await settle();

  const opened: unknown[] = [];
  const nothing = ({ children = [] }: { children?: unknown }) =>
    h("View", { children });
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
      PLAIN_LAYOUT: {
        layout_id: null,
        placements: [],
        design: session.plainHomeDesign,
        to_add: [],
      },
      useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
      TextButton: nothing,
      Segments: nothing,
    },
    ["home/HomeCards.tsx"],
  );
  const link = () => {
    const parts =
      mounted
        .show(() => ({
          home: {
            monitor,
            arrange: {
              subscribe: () => () => {},
              state: () => ({ status: "ready", saved: null, editing: null }),
            },
          },
          timeZone: "America/Chicago",
          onOpenBacklog: (view: unknown) => opened.push(["backlog", view]),
          onOpenCompliance: (view: unknown) =>
            opened.push(["pm_compliance", view]),
          onOpenReport: (report: string, pinned: unknown) =>
            opened.push(["custom", report, pinned]),
        }))
        .at(-1)?.parts ?? [];
    assert.ok(parts.length > 0);
    const press = parts.find(
      ({ type, props }) =>
        type === "Press" && props.label === labels[kindOf(shown)],
    )?.props.onPress;
    return typeof press === "function" ? () => void press() : null;
  };
  return { monitor, server, opened, link, failed, reading };
}

describe("opening the report behind a Home pin", () => {
  it("opens Backlog with the pin's settings and the Home filter it follows", async (test) => {
    const { link, opened } = await home(test, backlogPin);
    const press = link();
    assert.ok(press);
    press();
    assert.deepEqual(opened, [
      [
        "backlog",
        {
          ...backlogSettings,
          filters: { ...backlogSettings.filters, location: LINE },
          listed: null,
        },
      ],
    ]);
  });

  it("opens PM compliance with the pin's range, filters and presentation", async (test) => {
    const { link, opened } = await home(test, pmPin);
    const press = link();
    assert.ok(press);
    press();
    assert.deepEqual(opened, [["pm_compliance", pmSettings]]);
  });

  it("opens the published report a pinned chart comes from", async (test) => {
    const { link, opened } = await home(test, customPin);
    const press = link();
    assert.ok(press);
    press();
    assert.deepEqual(opened, [
      ["custom", REPORT, { chart: CHART, filters: {} }],
    ]);
  });

  it("opens a pinned chart with the Home filters it follows and its own", async (test) => {
    const pin: session.AvailableHomeReportPin = {
      ...reportPin,
      chart: session.filterReportChart(reportPin.chart, {
        asset: ASSET,
        location: LINE,
      }),
      filters: {
        priority: { from: "home" },
        location: { from: "own", value: null },
      },
    };
    const following = { priority: "1", location: OTHER_LINE };
    const chart = session.resolveHomeReportPin(pin, following);
    assert.ok(chart.measure === "backlog_count");
    const { link, opened } = await home(test, {
      report_pin: pin,
      home: following,
      result: { source: "backlog", chart, backlog },
    });
    const press = link();
    assert.ok(press);
    press();
    assert.deepEqual(opened, [
      [
        "custom",
        REPORT,
        { chart: CHART, filters: { priority: "1", location: null } },
      ],
    ]);
  });

  it("opens no custom report once it is closed to the person", async (test) => {
    const { monitor, server, link, opened, reading } = await home(
      test,
      customPin,
    );
    const press = link();
    assert.ok(press);
    const { id, report_id, chart_id } = reportPin;
    const closed: session.MonitorReportPin = {
      report_pin: { id, report_id, chart_id, state: "unavailable" },
      home: {},
      result: null,
    };
    server.pin = reading(closed);
    await monitor.refresh();
    assert.equal(link(), null);
    press();
    assert.deepEqual(opened, []);
  });

  for (const shown of [backlogPin, pmPin, customPin]) {
    const kind = kindOf(shown);

    it(`${kind}: offers no link while its figures are out of date`, async (test) => {
      const { monitor, server, link, opened, failed } = await home(test, shown);
      const before = link();
      assert.ok(before);
      server.pin = failed;
      await monitor.refresh();
      assert.equal(link(), null);
      before();
      assert.deepEqual(opened, []);
    });

    it(`${kind}: opens nothing once access has gone unconfirmed too long`, async (test) => {
      const { link, opened } = await home(test, shown);
      const press = link();
      assert.ok(press);
      const later = Date.now() + session.MONITOR_EXPIRES_MS;
      test.mock.method(Date, "now", () => later);
      press();
      assert.deepEqual(opened, []);
    });

    it(`${kind}: opens nothing after Hum refuses the pin`, async (test) => {
      const { monitor, server, link, opened } = await home(test, shown);
      const press = link();
      assert.ok(press);
      server.listed = [];
      server.pin = { kind: "lost", loss: "access" };
      await monitor.refresh();
      await settle();
      press();
      assert.deepEqual(opened, []);
    });
  }
});

describe("Backlog's own view around a pin's", () => {
  const own = session.filterBacklog(
    session.openingBacklogView,
    "priority",
    "3",
  );
  const pinned = session.openSavedBacklogView({ settings: backlogSettings });
  function phone() {
    const answers: { next: Answer<session.Backlog, BacklogError> } = {
      next: { kind: "ok", value: backlog },
    };
    const store = backlogStore({
      api: { read: async () => answers.next },
      now: () => 1,
      onLost: () => assert.fail("no session ends here"),
    });
    return { store, answers };
  }

  it("comes back when the pin's report closes, whatever changed there", () => {
    const { store } = phone();
    store.show(own);
    store.visit(pinned);
    assert.deepEqual(store.view(), pinned);
    store.show(session.clearBacklogFilters(pinned));
    store.leave();
    assert.deepEqual(store.view(), own);
  });

  it("keeps changes made in a Backlog that no pin opened", () => {
    const { store } = phone();
    store.show(own);
    store.leave();
    assert.deepEqual(store.view(), own);
  });

  it("stays cleared when Hum refuses the read before the report closes", async () => {
    const { store, answers } = phone();
    store.show(own);
    store.visit(pinned);
    answers.next = { kind: "refused", error: { error: "not_found" } };
    assert.equal(await store.load(), "gone");
    store.leave();
    assert.deepEqual(store.view(), session.openingBacklogView);
  });
});

it("wires a pin's settings into the shell's reports, and restores Backlog on close", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const shell = source("shell/PhoneShell.tsx");
  const panels = shell.match(/<HomePanels\s[\s\S]*?onOpenApproval=/)?.[0] ?? "";
  assert.match(
    panels,
    /onOpenBacklog=\{\(view\) => \{\s*if \(!backlog\) return;\s*backlog\.visit\(view\);\s*setBacklogSite\(site\.id\);/,
  );
  assert.match(
    panels,
    /onOpenCompliance=\{\(view\) => \{\s*if \(!compliance\) return;\s*setComplianceView\(view\);\s*setComplianceSite\(site\.id\);/,
  );
  assert.match(
    shell,
    /if \(backlogOpen\) return;\s*backlog\?\.leave\(\);\s*backlogChange\?\.compareNow\(\);/,
  );
  assert.match(
    source("home/HomePanels.tsx"),
    /<HomeWidgets[\s\S]*?onOpenBacklog=\{onOpenBacklog\}\s*onOpenCompliance=\{onOpenCompliance\}/,
  );
});
