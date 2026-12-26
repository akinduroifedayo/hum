import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFirstWeekApi } from "../src/first-week-api.ts";
import {
  createReportOpenings,
  type ReportOpening,
  type ReportsScreen,
  reportOnScreen,
} from "../src/report-opened.ts";

const closed: ReportsScreen = {
  page: null,
  view: "overview",
  loaded: { overview: false, backlog: false, "pm-compliance": false },
  report: null,
  run: null,
  snapshot: null,
};

describe("A report the first Admin opened (#1493)", () => {
  it("is one that loaded on the Reports page", () => {
    assert.equal(reportOnScreen(null), null);
    assert.equal(reportOnScreen(closed), null);
    assert.deepEqual(
      reportOnScreen({
        ...closed,
        loaded: { ...closed.loaded, overview: true },
      }),
      { key: "overview", report: { own: "overview" } },
    );
    // Another tab's old answer isn't this one's.
    assert.equal(
      reportOnScreen({
        ...closed,
        view: "backlog",
        loaded: { ...closed.loaded, overview: true },
      }),
      null,
    );
  });

  it("is a saved report only once its results are there", () => {
    const report = { ...closed, page: "report" as const };
    assert.equal(reportOnScreen(report), null);
    assert.equal(
      reportOnScreen({ ...report, report: { id: "r1", ready: false } }),
      null,
    );
    assert.deepEqual(
      reportOnScreen({ ...report, report: { id: "r1", ready: true } }),
      { key: "report:r1", report: "r1" },
    );
    assert.deepEqual(
      reportOnScreen({
        ...closed,
        page: "run",
        run: { id: "r2", ready: true },
      }),
      { key: "run:r2", report: "r2" },
    );
    assert.deepEqual(
      reportOnScreen({
        ...closed,
        page: "snapshot",
        snapshot: { id: "r3", ready: true },
      }),
      { key: "snapshot:r3", report: "r3" },
    );
  });

  it("is never the builder, nor a saved report behind another page", () => {
    const behind = {
      ...closed,
      loaded: { overview: true, backlog: true, "pm-compliance": true },
      report: { id: "r1", ready: true },
    };
    assert.equal(reportOnScreen({ ...behind, page: "builder" }), null);
    assert.equal(reportOnScreen({ ...behind, page: "snapshot" }), null);
    // Preparing on, while the person is elsewhere in Hum.
    assert.equal(reportOnScreen(null), null);
  });

  it("is told once for each opening, not for each read", () => {
    const told: ReportOpening["report"][] = [];
    const openings = createReportOpenings((report) => told.push(report));
    const r1 = { key: "report:r1", report: "r1" };
    openings.show(r1);
    openings.show(r1);
    // Prepared again with other filters: still the same opening.
    openings.show(null);
    openings.show(r1);
    assert.deepEqual(told, ["r1"]);
    openings.left();
    openings.show(r1);
    assert.deepEqual(told, ["r1", "r1"]);
    const own = { own: "overview" } as const;
    openings.show({ key: "overview", report: own });
    assert.deepEqual(told, ["r1", "r1", own]);
  });

  it("isn't told again for one the library already recorded", () => {
    const told: ReportOpening["report"][] = [];
    const openings = createReportOpenings((report) => told.push(report));
    openings.recorded("r1");
    openings.show({ key: "report:r1", report: "r1" });
    assert.deepEqual(told, []);
    openings.show({ key: "report:r2", report: "r2" });
    assert.deepEqual(told, ["r2"]);
  });

  it("sends a saved report's id, or the key of one of Hum's own", async () => {
    const sent: unknown[] = [];
    const api = createFirstWeekApi(async (_, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ saved: true });
    });
    await api.reportOpened("i", "s", "r1");
    await api.reportOpened("i", "s", { own: "backlog" });
    assert.deepEqual(sent, [
      { install: "i", site_id: "s", report_id: "r1" },
      {
        install: "i",
        site_id: "s",
        report_id: null,
        own_report: "backlog",
      },
    ]);
  });
});
