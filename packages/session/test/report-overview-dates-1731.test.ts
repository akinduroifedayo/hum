import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_BACKLOG_HISTORY_INSTANTS,
  openingReportOverviewSettings,
  parseReportOverviewSettings,
  SavedViewProblem,
} from "@hum/session";
import {
  overviewPmComparison,
  overviewPmFilters,
  overviewPmRange,
  overviewPmReportRange,
  overviewPmUnfollowed,
  reportOverviewDates,
  reportOverviewInstants,
} from "@hum/session/report-overview-dates";
import type { ReportPeriod } from "@hum/session/report-period";

const ZONE = "America/Chicago";
const NOW = new Date("2026-12-22T15:00:00.000Z"); // 09:00 at the site
const last30: ReportPeriod = { kind: "rolling", days: 30 };
const open = { priority: null, assignee: null, asset: null, location: null };
const dates = (period: ReportPeriod, compare = true, now = NOW) =>
  reportOverviewDates(period, compare, { time_zone: ZONE, now });

describe("the overview's saved dates", () => {
  it("opens a layout saved before dates on the last 30 days", () => {
    const { period, ...before } = openingReportOverviewSettings;
    assert.deepEqual(period, last30);
    assert.deepEqual(
      parseReportOverviewSettings(before),
      openingReportOverviewSettings,
    );
  });

  it("keeps rolling, to-date and fixed intent apart", () => {
    for (const period of [
      { kind: "rolling", days: 84 },
      { kind: "to_date", unit: "month" },
      { kind: "fixed", from: "2026-11-23", to: "2026-12-22" },
    ])
      assert.deepEqual(
        parseReportOverviewSettings({
          ...openingReportOverviewSettings,
          period,
        }).period,
        period,
      );
  });

  it("refuses a period Hum can't read", () => {
    for (const period of [
      null,
      "last_30",
      { kind: "rolling", days: 0 },
      { kind: "rolling", days: 30, from: "2026-12-01" },
      { kind: "to_date", unit: "day" },
      { kind: "fixed", from: "2026-12-22", to: "2026-12-01" },
    ])
      assert.throws(
        () =>
          parseReportOverviewSettings({
            ...openingReportOverviewSettings,
            period,
          }),
        (err: unknown) =>
          err instanceof SavedViewProblem && err.field === "settings",
      );
  });
});

describe("the overview's effective dates", () => {
  it("compares 30 site days with the 30 before, up to the same time", () => {
    const { current, previous } = dates(last30);
    assert.partialDeepStrictEqual(current, {
      from: "2026-11-23",
      to: "2026-12-22",
      end: NOW.toISOString(),
      ended: false,
    });
    assert.partialDeepStrictEqual(previous, {
      from: "2026-10-24",
      to: "2026-11-22",
      end: "2026-11-22T15:00:00.000Z",
    });
  });

  it("has no earlier period with comparison off", () => {
    const { previous, points } = dates(last30, false);
    assert.equal(previous, null);
    assert.ok(points.every((point) => point.previous === null));
  });

  it("reads the close of site days, ending on now", () => {
    const { points } = dates(last30);
    assert.deepEqual(points.at(-1), {
      current: { day: "2026-12-22", at: null },
      previous: { day: "2026-11-22", at: "2026-11-22T15:00:00.000Z" },
    });
    assert.deepEqual(points.at(-2), {
      current: { day: "2026-12-19", at: "2026-12-20T06:00:00.000Z" },
      previous: { day: "2026-11-19", at: "2026-11-20T06:00:00.000Z" },
    });
    assert.equal(points[0]?.current.day, "2026-11-25");
  });

  it("keeps site days whole across a clock change", () => {
    const { points } = dates(
      { kind: "fixed", from: "2026-10-31", to: "2026-11-02" },
      false,
    );
    assert.deepEqual(
      points.map(({ current }) => current),
      [
        { day: "2026-10-31", at: "2026-11-01T05:00:00.000Z" },
        { day: "2026-11-01", at: "2026-11-02T06:00:00.000Z" },
        { day: "2026-11-02", at: "2026-11-03T06:00:00.000Z" },
      ],
    );
  });

  it("moves rolling dates at the site's midnight, not UTC's, and never fixed ones", () => {
    const before = new Date("2026-12-23T05:59:59.000Z");
    const after = new Date("2026-12-23T06:00:00.000Z");
    assert.equal(dates(last30, true, before).current.to, "2026-12-22");
    assert.equal(dates(last30, true, after).current.to, "2026-12-23");
    const fixed: ReportPeriod = {
      kind: "fixed",
      from: "2026-11-23",
      to: "2026-12-22",
    };
    assert.equal(dates(fixed, true, before).current.ended, false);
    const ended = dates(fixed, true, after).current;
    assert.deepEqual(
      [ended.from, ended.to, ended.ended],
      ["2026-11-23", "2026-12-22", true],
    );
  });

  it("leaves a gap where the earlier period is shorter", () => {
    const { points } = dates({
      kind: "fixed",
      from: "2026-03-01",
      to: "2026-03-31",
    });
    assert.equal(points.at(-1)?.previous?.day, "2026-02-28");
    assert.ok(
      points.every(
        ({ previous }) => previous === null || previous.day >= "2026-02-01",
      ),
    );
  });

  it("never needs more readings than one request brings", () => {
    for (const days of [1, 7, 30, 84, 90, 365, 3660])
      for (const now of [NOW, new Date("2026-12-22T06:00:00.000Z")]) {
        const answer = dates({ kind: "rolling", days }, true, now);
        assert.ok(
          reportOverviewInstants(answer).length <= MAX_BACKLOG_HISTORY_INSTANTS,
        );
      }
    const ended = dates({
      kind: "fixed",
      from: "2026-01-01",
      to: "2026-11-30",
    });
    assert.ok(
      reportOverviewInstants(ended).length <= MAX_BACKLOG_HISTORY_INSTANTS,
    );
  });

  it("opens the default for a period that hasn't started at the site yet", () => {
    const answer = dates({
      kind: "fixed",
      from: "2026-12-23",
      to: "2026-12-23",
    });
    assert.deepEqual(answer.period, last30);
  });
});

describe("PM compliance beside work order filters", () => {
  it("follows an asset or location and names what it can't", () => {
    assert.equal(overviewPmFilters(open), undefined);
    assert.deepEqual(overviewPmFilters({ ...open, asset: "a" }), {
      asset: "a",
      location: null,
      crew: null,
      plan: null,
    });
    assert.deepEqual(overviewPmUnfollowed({ ...open, asset: "a" }), []);
    assert.deepEqual(
      overviewPmUnfollowed({ ...open, priority: "1", assignee: "p" }),
      ["priority", "assignee"],
    );
  });

  it("opens the PM compliance report on rolling days where it has them", () => {
    assert.deepEqual(overviewPmReportRange(dates(last30)), {
      kind: "days",
      days: 30,
    });
    assert.deepEqual(
      overviewPmReportRange(dates({ kind: "rolling", days: 84 })),
      {
        kind: "dates",
        from: "2026-09-30",
        to: "2026-12-22",
      },
    );
    assert.deepEqual(
      overviewPmReportRange(dates({ kind: "to_date", unit: "month" })),
      { kind: "dates", from: "2026-12-01", to: "2026-12-22" },
    );
  });

  it("asks for the exact days the report compares with", () => {
    assert.deepEqual(
      overviewPmRange(dates({ kind: "to_date", unit: "month" })),
      {
        kind: "dates",
        from: "2026-12-01",
        to: "2026-12-22",
        compare: { from: "2026-11-01", to: "2026-11-22" },
      },
    );
    assert.deepEqual(overviewPmRange(dates(last30, false)), {
      kind: "dates",
      from: "2026-11-23",
      to: "2026-12-22",
    });
  });

  it("compares only with days measured as the report says", () => {
    const answer = (previous: {
      from: string;
      to: string;
      until?: string;
    }) => ({
      comparison: {
        previous: { due: 2, on_time: 1, left_out: 0, ...previous },
        recorded_from: "2026-01-01",
        trend: { current: [], previous: [] },
      },
    });
    const days = { from: "2026-10-24", to: "2026-11-22" };
    const until = "2026-11-22T18:00:00.000Z";
    const known = answer({ ...days, until });
    assert.equal(overviewPmComparison(known, dates(last30)), known.comparison);
    assert.equal(overviewPmComparison(known, dates(last30, false)), null);
    assert.equal(
      overviewPmComparison(known, dates({ kind: "to_date", unit: "month" })),
      null,
    );
    // An older Hum ignores the days asked for and measures them whole.
    assert.equal(overviewPmComparison(answer(days), dates(last30)), null);
  });
});

describe("a refresh later the same day", () => {
  const at = (now: string) =>
    reportOverviewDates(last30, true, {
      time_zone: "America/Chicago",
      now: new Date(now),
    });
  it("moves now and what it compares with together, and no day's end", () => {
    const morning = at("2026-12-30T14:00:00.000Z");
    const evening = at("2026-12-30T23:00:00.000Z");
    assert.equal(morning.previous?.end, "2026-11-30T14:00:00.000Z");
    assert.equal(evening.previous?.end, "2026-11-30T23:00:00.000Z");
    const [before, after] = [morning, evening].map(reportOverviewInstants);
    assert.deepEqual(
      after?.filter((instant) => !before?.includes(instant)),
      ["2026-11-30T23:00:00.000Z"],
    );
  });
});
