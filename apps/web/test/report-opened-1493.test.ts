import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createReportOpenings,
  type ReportsScreen,
  reportOnScreen,
} from "../src/report-opened.ts";

const closed: ReportsScreen = {
  page: null,
  view: "overview",
  loaded: {
    overview: false,
    backlog: false,
    cost: false,
    "pm-compliance": false,
    work: false,
  },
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
      { key: "overview", report: null },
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
      loaded: {
        overview: true,
        backlog: true,
        cost: true,
        "pm-compliance": true,
        work: true,
      },
      report: { id: "r1", ready: true },
    };
    assert.equal(reportOnScreen({ ...behind, page: "builder" }), null);
    assert.equal(reportOnScreen({ ...behind, page: "snapshot" }), null);
    // Preparing on, while the person is elsewhere in Hum.
    assert.equal(reportOnScreen(null), null);
  });

  it("is told once for each opening, not for each read", () => {
    const told: (string | null)[] = [];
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
    openings.show({ key: "overview", report: null });
    assert.deepEqual(told, ["r1", "r1", null]);
  });

  it("isn't told again for one the library already recorded", () => {
    const told: (string | null)[] = [];
    const openings = createReportOpenings((report) => told.push(report));
    openings.recorded("r1");
    openings.show({ key: "report:r1", report: "r1" });
    assert.deepEqual(told, []);
    openings.show({ key: "report:r2", report: "r2" });
    assert.deepEqual(told, ["r2"]);
  });
});
