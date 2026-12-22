import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  backlogViewSettings,
  filterReportChart,
  type HomePin,
  type HomePinFilters,
  homeReportPinFrom,
  type MonitorPin,
  newReportChart,
  openingBacklogView,
  openingPmComplianceView,
} from "@hum/session";
import { pinReport } from "../src/home/home-model.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE_3 = id(3);
const LINE_4 = id(4);
const REPORT = id(20);
const CHART = id(40);
const placed = { id: id(1), report_id: REPORT, chart_id: CHART };
const chart = filterReportChart(newReportChart(CHART, "backlog_count"), {
  location: LINE_3,
});

const published = (
  filters: HomePinFilters,
  home: MonitorPin["home"] = {},
): MonitorPin => ({
  report_pin: homeReportPinFrom(
    placed,
    { name: "Shift backlog", definition: { charts: [chart] } },
    filters,
  ),
  home,
  result: null,
});

describe("the report behind a pin", () => {
  it("leaves the report's own filters to its latest publication", () => {
    assert.deepEqual(pinReport(published({}, { location: LINE_4 })), {
      kind: "report",
      report_id: REPORT,
      pinned: { chart: CHART, filters: {} },
    });
  });

  it("passes the filters that follow Home and the pin's own", () => {
    const rules: HomePinFilters = {
      location: { from: "home" },
      priority: { from: "own", value: "1" },
    };
    for (const [home, location] of [
      [{ location: LINE_4 }, LINE_4],
      [{}, null],
    ] as const) {
      const report = pinReport(published(rules, home));
      assert.ok(report?.kind === "report");
      assert.deepEqual(report.pinned.filters, { location, priority: "1" });
    }
  });

  it("opens a pinned view with Home's filters where it follows them", () => {
    const base = {
      id: id(1),
      view_id: id(2),
      link: "linked",
      state: "available",
      name: "Line view",
      filters: { location: { from: "home" } },
    } as const;
    const backlog: HomePin = {
      ...base,
      kind: "backlog",
      settings: backlogViewSettings(openingBacklogView),
    };
    const compliance: HomePin = {
      ...base,
      kind: "pm_compliance",
      settings: openingPmComplianceView,
    };
    const shown = (pin: HomePin): MonitorPin => ({
      pin,
      home: { location: LINE_3 },
      backlog: null,
      compliance: null,
    });
    const jobs = pinReport(shown(backlog));
    assert.ok(jobs?.kind === "backlog");
    assert.equal(jobs.view.filters.location, LINE_3);
    const pms = pinReport(shown(compliance));
    assert.ok(pms?.kind === "pm_compliance");
    assert.equal(pms.settings.filters.location, LINE_3);
  });

  it("offers nothing for a source that is gone or a standalone widget", () => {
    assert.equal(
      pinReport({
        report_pin: homeReportPinFrom(placed, null, {}),
        home: {},
        result: null,
      }),
      null,
    );
    assert.equal(
      pinReport({
        pin: {
          id: id(1),
          kind: "backlog",
          view_id: id(2),
          link: "linked",
          state: "source_removed",
        },
        home: {},
        backlog: null,
        compliance: null,
      }),
      null,
    );
    assert.equal(
      pinReport({
        widget: {
          id: CHART,
          revision: 1,
          chart: { ...chart, title: "Line 3 backlog" },
          home: [],
        },
        home: {},
        result: null,
      }),
      null,
    );
  });
});
