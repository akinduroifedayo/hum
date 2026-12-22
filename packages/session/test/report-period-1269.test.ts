import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_REPORT_COMPARISON,
  DEFAULT_WIDGET_DATES,
  MAX_REPORT_PERIOD_DAYS,
  parseReportDates,
  parseWidgetDates,
  type ReportComparison,
  type ReportDates,
  ReportDatesProblem,
  type ReportEffectivePeriod,
  type ReportPeriod,
  resolveReportDates,
  resolveWidgetDates,
} from "../src/report-period.ts";

const ZONE = "America/Chicago";
const NOW = "2026-12-15T15:00:00.000Z";
const MATCHED = DEFAULT_REPORT_COMPARISON;
const FULL: ReportComparison = { kind: "full_previous" };
const MONTH: ReportPeriod = { kind: "to_date", unit: "month" };
const fixed = (from: string, to: string): ReportPeriod => ({
  kind: "fixed",
  from,
  to,
});

function dated(
  period: ReportPeriod,
  comparison: ReportComparison = MATCHED,
  now = NOW,
  time_zone = ZONE,
) {
  const dates = resolveReportDates(
    { period, comparison },
    { time_zone, now: new Date(now) },
  );
  assert.ok(dates.state === "dated");
  return dates;
}

const days = (period: ReportEffectivePeriod | null) =>
  period && [period.from, period.to];

describe("comparing 1–15 December", () => {
  it("matches the month so far with 1–15 November, to the same point in the day", () => {
    assert.deepEqual(dated(MONTH), {
      state: "dated",
      time_zone: ZONE,
      as_of: NOW,
      current: {
        from: "2026-12-01",
        to: "2026-12-15",
        start: "2026-12-01T06:00:00.000Z",
        end: NOW,
        ended: false,
      },
      previous: {
        from: "2026-11-01",
        to: "2026-11-15",
        start: "2026-11-01T05:00:00.000Z",
        end: "2026-11-15T15:00:00.000Z",
        ended: true,
      },
    });
  });

  it("matches fixed dates with 1–15 November once they have ended", () => {
    const { current, previous } = dated(
      fixed("2026-12-01", "2026-12-15"),
      MATCHED,
      "2026-12-20T15:00:00.000Z",
    );
    assert.deepEqual(current, {
      from: "2026-12-01",
      to: "2026-12-15",
      start: "2026-12-01T06:00:00.000Z",
      end: "2026-12-16T06:00:00.000Z",
      ended: true,
    });
    assert.deepEqual(previous, {
      from: "2026-11-01",
      to: "2026-11-15",
      start: "2026-11-01T05:00:00.000Z",
      end: "2026-11-16T06:00:00.000Z",
      ended: true,
    });
  });

  it("compares with all of November on request, closing on 30 November", () => {
    for (const period of [MONTH, fixed("2026-12-01", "2026-12-15")]) {
      const { previous } = dated(period, FULL);
      assert.deepEqual(days(previous), ["2026-11-01", "2026-11-30"]);
      assert.equal(previous?.end, "2026-12-01T06:00:00.000Z");
      assert.equal(previous?.ended, true);
    }
  });

  it("covers only the elapsed days of a fixed month in progress", () => {
    const { current, previous } = dated(fixed("2026-12-01", "2026-12-31"));
    assert.deepEqual(days(current), ["2026-12-01", "2026-12-15"]);
    assert.equal(current.ended, false);
    assert.deepEqual(days(previous), ["2026-11-01", "2026-11-15"]);
  });
});

describe("the period before", () => {
  it("follows each calendar unit, matched and in full", () => {
    for (const [unit, current, matched, full] of [
      [
        "week",
        ["2026-12-14", "2026-12-15"],
        ["2026-12-07", "2026-12-08"],
        ["2026-12-07", "2026-12-13"],
      ],
      [
        "quarter",
        ["2026-10-01", "2026-12-15"],
        ["2026-07-01", "2026-09-14"],
        ["2026-07-01", "2026-09-30"],
      ],
      [
        "year",
        ["2026-01-01", "2026-12-15"],
        ["2025-01-01", "2025-12-15"],
        ["2025-01-01", "2025-12-31"],
      ],
    ] as const) {
      const period: ReportPeriod = { kind: "to_date", unit };
      assert.deepEqual(days(dated(period).current), current);
      assert.deepEqual(days(dated(period).previous), matched);
      assert.deepEqual(days(dated(period, FULL).previous), full);
    }
  });

  it("advances rolling dates with the site's day", () => {
    const rolling: ReportPeriod = { kind: "rolling", days: 7 };
    for (const [now, current, previous] of [
      [
        "2026-12-16T03:00:00.000Z",
        ["2026-12-09", "2026-12-15"],
        ["2026-12-02", "2026-12-08"],
      ],
      [
        "2026-12-16T06:00:00.000Z",
        ["2026-12-10", "2026-12-16"],
        ["2026-12-03", "2026-12-09"],
      ],
    ] as const) {
      const dates = dated(rolling, MATCHED, now);
      assert.deepEqual(days(dates.current), current);
      assert.deepEqual(days(dates.previous), previous);
    }
  });

  it("is the same number of days for fixed dates inside a month", () => {
    assert.deepEqual(days(dated(fixed("2026-12-10", "2026-12-14")).previous), [
      "2026-12-05",
      "2026-12-09",
    ]);
  });

  it("handles months of different lengths", () => {
    const february = fixed("2026-02-01", "2026-02-28");
    for (const [period, now, previous] of [
      [MONTH, "2026-02-28T15:00:00.000Z", ["2026-01-01", "2026-01-28"]],
      [february, "2026-03-05T15:00:00.000Z", ["2026-01-01", "2026-01-31"]],
      [MONTH, "2026-03-31T15:00:00.000Z", ["2026-02-01", "2026-02-28"]],
    ] as const)
      assert.deepEqual(days(dated(period, MATCHED, now).previous), previous);

    assert.equal(
      dated(MONTH, MATCHED, "2026-03-31T15:00:00.000Z").previous?.end,
      "2026-03-01T06:00:00.000Z",
    );
  });

  it("uses custom dates as given, or none", () => {
    const custom: ReportComparison = {
      kind: "custom",
      from: "2025-12-01",
      to: "2025-12-15",
    };
    assert.deepEqual(days(dated(MONTH, custom).previous), [
      "2025-12-01",
      "2025-12-15",
    ]);
    assert.equal(dated(MONTH, { kind: "none" }).previous, null);
  });
});

describe("clock changes", () => {
  it("compares equal elapsed time when the earlier last day lost an hour", () => {
    const { previous } = dated(MONTH, MATCHED, "2026-04-08T15:00:00.000Z");
    assert.deepEqual(days(previous), ["2026-03-01", "2026-03-08"]);
    assert.equal(previous?.start, "2026-03-01T06:00:00.000Z");
    assert.equal(previous?.end, "2026-03-08T16:00:00.000Z");
  });

  it("never runs a matched day into the next one", () => {
    const { previous } = dated(MONTH, MATCHED, "2026-11-02T05:30:00.000Z");
    assert.deepEqual(days(previous), ["2026-10-01", "2026-10-01"]);
    assert.equal(previous?.end, "2026-10-02T05:00:00.000Z");
  });

  it("matches nothing elapsed with an empty period, not the day before", () => {
    const midnight = "2026-12-01T06:00:00.000Z";
    const { current, previous } = dated(MONTH, MATCHED, midnight);
    assert.deepEqual([current.start, current.end], [midnight, midnight]);
    assert.deepEqual(previous, {
      from: "2026-11-01",
      to: "2026-11-01",
      start: "2026-11-01T05:00:00.000Z",
      end: "2026-11-01T05:00:00.000Z",
      ended: true,
    });
  });

  it("leaves a day the site skipped empty", () => {
    const { current } = dated(
      fixed("2011-12-30", "2011-12-30"),
      { kind: "none" },
      NOW,
      "Pacific/Apia",
    );
    assert.equal(current.start, "2011-12-30T10:00:00.000Z");
    assert.equal(current.end, current.start);
  });

  it("starts a day whose midnight is skipped at its first instant", () => {
    const { current, previous } = dated(
      fixed("2026-09-06", "2026-09-06"),
      MATCHED,
      NOW,
      "America/Santiago",
    );
    assert.equal(current.start, "2026-09-06T04:00:00.000Z");
    assert.equal(current.end, "2026-09-07T03:00:00.000Z");
    assert.equal(previous?.start, "2026-09-05T04:00:00.000Z");
    assert.equal(previous?.end, "2026-09-06T04:00:00.000Z");
  });
});

describe("dates that haven't come", () => {
  it("says which dates have not started instead of an empty period", () => {
    const clock = { time_zone: ZONE, now: new Date(NOW) };
    const later = { from: "2027-01-01", to: "2027-01-31" };
    const notStarted = {
      state: "not_started",
      time_zone: ZONE,
      as_of: NOW,
      from: "2027-01-01",
    };
    assert.deepEqual(
      resolveReportDates(
        { period: { kind: "fixed", ...later }, comparison: MATCHED },
        clock,
      ),
      { ...notStarted, which: "period" },
    );
    assert.deepEqual(
      resolveReportDates(
        { period: MONTH, comparison: { kind: "custom", ...later } },
        clock,
      ),
      { ...notStarted, which: "comparison" },
    );
  });
});

describe("a widget's dates", () => {
  const clock = { time_zone: ZONE, now: new Date(NOW) };
  const dashboard: ReportDates = { period: MONTH, comparison: MATCHED };

  it("follow the dashboard by default", () => {
    for (const dates of [
      dashboard,
      { period: { kind: "rolling", days: 30 }, comparison: FULL } as const,
    ])
      assert.deepEqual(
        resolveWidgetDates(DEFAULT_WIDGET_DATES, dates, clock),
        resolveReportDates(dates, clock),
      );
  });

  it("stay live or keep their own when the dashboard changes", () => {
    const own: ReportDates = {
      period: fixed("2026-11-01", "2026-11-30"),
      comparison: { kind: "none" },
    };
    for (const dates of [dashboard, { ...dashboard, comparison: FULL }]) {
      assert.deepEqual(resolveWidgetDates({ kind: "live" }, dates, clock), {
        state: "live",
        time_zone: ZONE,
        as_of: NOW,
      });
      assert.deepEqual(
        resolveWidgetDates({ kind: "own", dates: own }, dates, clock),
        resolveReportDates(own, clock),
      );
    }
  });
});

describe("reading saved dates", () => {
  it("keeps every supported choice", () => {
    for (const period of [
      { kind: "rolling", days: 1 },
      { kind: "rolling", days: MAX_REPORT_PERIOD_DAYS },
      { kind: "to_date", unit: "quarter" },
      { kind: "fixed", from: "2026-12-01", to: "2026-12-01" },
    ])
      for (const comparison of [
        { kind: "none" },
        { kind: "matched_elapsed" },
        { kind: "full_previous" },
        { kind: "custom", from: "2026-11-01", to: "2026-11-15" },
      ]) {
        const dates = { period, comparison };
        assert.deepEqual(parseReportDates(dates), dates);
        const own = { kind: "own", dates };
        assert.deepEqual(parseWidgetDates(own), own);
      }
    for (const widget of [{ kind: "inherit" }, { kind: "live" }])
      assert.deepEqual(parseWidgetDates(widget), widget);
  });

  it("refuses a period it can't use", () => {
    for (const period of [
      null,
      { kind: "live" },
      { kind: "rolling", days: 0 },
      { kind: "rolling", days: 1.5 },
      { kind: "rolling", days: "7" },
      { kind: "rolling", days: MAX_REPORT_PERIOD_DAYS + 1 },
      { kind: "to_date", unit: "fiscal_year" },
      { kind: "to_date", unit: "month", from: "2026-12-01" },
      { kind: "fixed", from: "2026-12-15", to: "2026-12-01" },
      { kind: "fixed", from: "2026-02-30", to: "2026-03-01" },
      { kind: "fixed", from: "0026-12-01", to: "0026-12-15" },
      { kind: "fixed", from: "2026-12-01", to: "9999-12-31" },
      { kind: "fixed", from: "2026-12-01" },
    ])
      assert.throws(
        () => parseReportDates({ period, comparison: MATCHED }),
        (error) =>
          error instanceof ReportDatesProblem && error.field === "period",
        JSON.stringify(period),
      );
  });

  it("refuses an unknown comparison, widget choice or extra setting", () => {
    for (const comparison of [
      undefined,
      { kind: "same_month_last_year" },
      { kind: "matched_elapsed", days: 7 },
      { kind: "custom", from: "2026-11-15", to: "2026-11-01" },
    ])
      assert.throws(
        () => parseReportDates({ period: MONTH, comparison }),
        (error) =>
          error instanceof ReportDatesProblem && error.field === "comparison",
      );
    const dates = { period: MONTH, comparison: MATCHED };
    assert.throws(
      () => parseReportDates({ ...dates, time_zone: ZONE }),
      ReportDatesProblem,
    );
    for (const widget of [
      null,
      { kind: "own" },
      { kind: "inherit", dates },
      { kind: "yesterday" },
    ])
      assert.throws(() => parseWidgetDates(widget), ReportDatesProblem);
  });
});
