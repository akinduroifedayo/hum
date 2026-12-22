import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  newReportChart,
  nextReportRun,
  parseReportDeliveries,
  parseReportSchedulePreview,
  parseReportScheduleSettings,
  parseReportSchedules,
  parseSaveReportSchedule,
  ReportProblem,
  type ReportResult,
  reportComplianceResult,
  reportEvidenceText,
  reportLink,
  reportScheduleText,
  sharedReportResults,
} from "../src/index.ts";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
  withoutMissingRates,
} from "../src/report-cost.ts";
import type { PartUsageReportMovement } from "../src/report-parts.ts";
import type { ReliabilityEvent } from "../src/report-reliability.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const settings = {
  cadence: { kind: "weekly", weekday: 1 },
  time: "07:30",
  recipient_ids: [id(1), id(2)],
  ai_summary: true,
};

describe("when a scheduled report runs next, in site time", () => {
  const next = (
    cadence: Parameters<typeof nextReportRun>[0]["cadence"],
    time: string,
    zone: string,
    after: string,
  ) => nextReportRun({ cadence, time }, zone, new Date(after)).toISOString();

  it("runs daily at the site's clock, strictly after now", () => {
    const daily = { kind: "daily" } as const;
    const zone = "America/Chicago";
    assert.equal(
      next(daily, "07:30", zone, "2026-12-22T13:29:00Z"),
      "2026-12-22T13:30:00.000Z",
    );
    assert.equal(
      next(daily, "07:30", zone, "2026-12-22T13:30:00Z"),
      "2026-12-23T13:30:00.000Z",
    );
    assert.equal(
      next(daily, "20:00", zone, "2026-12-23T01:00:00Z"),
      "2026-12-23T02:00:00.000Z",
    );
  });

  it("runs weekly on the chosen weekday, Monday first", () => {
    const at = "2026-12-22T12:00:00Z";
    assert.equal(
      next({ kind: "weekly", weekday: 1 }, "06:00", "Etc/UTC", at),
      "2026-12-28T06:00:00.000Z",
    );
    assert.equal(
      next({ kind: "weekly", weekday: 7 }, "06:00", "Etc/UTC", at),
      "2026-12-27T06:00:00.000Z",
    );
  });

  it("runs monthly, on the last day of a month too short for the date", () => {
    const monthly = { kind: "monthly", day: 31 } as const;
    assert.equal(
      next(monthly, "06:00", "Etc/UTC", "2027-01-31T06:00:00Z"),
      "2027-02-28T06:00:00.000Z",
    );
    assert.equal(
      next(monthly, "06:00", "Etc/UTC", "2027-02-28T06:00:00Z"),
      "2027-03-31T06:00:00.000Z",
    );
  });

  it("runs once when the clock skips or repeats the chosen time", () => {
    const daily = { kind: "daily" } as const;
    const zone = "Europe/Berlin";
    assert.equal(
      next(daily, "02:30", zone, "2026-03-28T12:00:00Z"),
      "2026-03-29T01:00:00.000Z",
    );
    assert.equal(
      next(daily, "02:30", zone, "2026-10-24T12:00:00Z"),
      "2026-10-25T00:30:00.000Z",
    );
    assert.equal(
      next(daily, "02:30", zone, "2026-10-25T00:30:00Z"),
      "2026-10-26T01:30:00.000Z",
    );
  });
});

describe("reading a schedule", () => {
  const refuses = (over: object, field: string) =>
    assert.throws(
      () => parseReportScheduleSettings({ ...settings, ...over }),
      (err) => err instanceof ReportProblem && err.field === field,
    );

  it("keeps the settings whole and refuses broken ones", () => {
    assert.deepEqual(parseReportScheduleSettings(settings), settings);
    assert.deepEqual(parseSaveReportSchedule({ ...settings, revision: 0 }), {
      ...settings,
      revision: 0,
    });
    refuses({ cadence: { kind: "hourly" } }, "cadence");
    refuses({ cadence: { kind: "weekly", weekday: 8 } }, "cadence");
    refuses({ cadence: { kind: "monthly", day: 0 } }, "cadence");
    refuses({ cadence: { kind: "daily", day: 1 } }, "cadence");
    refuses({ time: "24:00" }, "time");
    refuses({ recipient_ids: [] }, "recipients");
    refuses({ recipient_ids: [id(1), id(1)] }, "recipients");
    refuses({ recipient_ids: ["someone@example.test"] }, "recipients");
    refuses({ ai_summary: "yes" }, "summary");
  });

  it("reads what the server answers", () => {
    const schedule = {
      ...settings,
      id: id(3),
      report_id: id(4),
      revision: 2,
      time_zone: "Etc/UTC",
      next_run_at: "2026-12-28T07:30:00.000Z",
      paused: null,
    };
    assert.deepEqual(parseReportSchedules({ schedules: [schedule] }), [
      schedule,
    ]);
    assert.throws(() =>
      parseReportSchedules({ schedules: [{ ...schedule, paused: "person" }] }),
    );
    const preview = {
      next_run_at: schedule.next_run_at,
      time_zone: "Etc/UTC",
      mail_ready: true,
      recipients: [
        { person_id: id(1), name: "Ana", state: "ready", summary: null },
        { person_id: id(2), name: null, state: "no_access", summary: null },
      ],
    };
    assert.deepEqual(parseReportSchedulePreview(preview), preview);
    const sent = {
      id: id(5),
      person_id: id(1),
      name: "Ana",
      run_at: schedule.next_run_at,
      last_attempt_at: null,
      skipped: null,
      retryable: false,
    };
    const deliveries = {
      delivered: [sent],
      failed: [{ ...sent, id: id(6), retryable: true }],
      waiting: [],
      skipped: [{ ...sent, id: id(7), skipped: "no_access" }],
    };
    assert.deepEqual(parseReportDeliveries(deliveries), deliveries);
  });

  it("links to the live report by its own id, and nothing else", () => {
    assert.equal(
      reportLink("https://hum.example.test/", id(8), id(4)),
      `https://hum.example.test/?report=${id(4)}&site=${id(8)}`,
    );
  });
});

describe("the data a sender and a recipient both see", () => {
  const order = (n: number, title = `Job ${n}`): BacklogOrder => ({
    id: id(n),
    code: `WO-${n}`,
    title,
    status: "approved",
    priority: 3,
    scheduled_day: null,
    scheduled_shift_id: null,
    estimated_hours: 1,
    planned_headcount: 1,
    labour_hours_override: null,
    asset: null,
    locations: [],
    assigned: [],
  });
  const chart = newReportChart(id(9), "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  const backlog = (orders: BacklogOrder[], as_of: string): ReportResult => ({
    source: "backlog",
    chart,
    backlog: {
      state: "available",
      site_id: id(8),
      as_of,
      definition: "Backlog",
      orders,
      limits: { count: null, hours: null },
    },
  });
  const seen = (results: ReportResult[]) =>
    results.map((result) =>
      result.source === "backlog"
        ? result.backlog.orders.map((each) => each.id)
        : result.source,
    );

  it("keeps only records the same for both, whoever sees more", () => {
    const few = [backlog([order(1), order(2)], "2026-12-22T07:00:00.000Z")];
    const more = [
      backlog(
        [order(1), order(2, "Another title"), order(3)],
        "2026-12-22T07:00:01.000Z",
      ),
    ];
    assert.deepEqual(seen(sharedReportResults(few, more)), [[id(1)]]);
    assert.deepEqual(seen(sharedReportResults(more, few)), [[id(1)]]);
  });

  it("leaves out a chart either of them can't have", () => {
    const missing: ReportResult = {
      source: "unavailable",
      chart,
      as_of: "2026-12-22T07:00:00.000Z",
      reason: "incomplete_history",
    };
    const full = backlog([order(1)], "2026-12-22T07:00:00.000Z");
    assert.deepEqual(sharedReportResults([missing], [full]), []);
    assert.deepEqual(sharedReportResults([full], [missing]), []);
    assert.deepEqual(sharedReportResults([full], []), []);
  });

  it("keeps a Backlog chart's dates but not the close it compares with", () => {
    const at = (as_of: string, ended = false) => {
      const own = backlog([order(1)], as_of);
      assert.ok(own.source === "backlog");
      const days = (from: string, to: string) => ({
        from,
        to,
        start: `${from}T00:00:00.000Z`,
        end: as_of,
        ended,
      });
      const dates = {
        state: "dated",
        time_zone: "Etc/UTC",
        as_of,
        current: days("2026-12-16", "2026-12-22"),
        previous: days("2026-12-09", "2026-12-15"),
      } as const;
      return { ...own, period: { dates, previous: own } };
    };
    const [early, late] = [
      at("2026-12-22T07:00:00.000Z"),
      at("2026-12-22T07:00:01.000Z"),
    ];
    assert.deepEqual(sharedReportResults([early], [late]), [
      { ...late, period: { ...late.period, previous: null } },
    ]);
    assert.equal(reportEvidenceText(early), reportEvidenceText(late));
    assert.notEqual(
      reportEvidenceText(at("2026-12-22T07:00:00.000Z", true)),
      reportEvidenceText(at("2026-12-22T07:00:01.000Z", true)),
    );
  });

  it("leaves out the earlier period a PM chart compares with", () => {
    const rate = newReportChart(id(11), "pm_compliance");
    assert.ok(rate.measure === "pm_compliance");
    const as_of = "2026-12-22T07:00:00.000Z";
    const over = (from: string, to: string) =>
      reportComplianceResult(rate, as_of, {
        range: { from, to, today: "2026-12-22" },
        definition: { metric: "On time", target: null, route: "Per stop" },
        cycles: [],
      });
    const days = (from: string, to: string) => ({
      from,
      to,
      start: `${from}T00:00:00.000Z`,
      end: as_of,
      ended: false,
    });
    const own = over("2026-12-16", "2026-12-22");
    const compared: ReportResult = {
      ...own,
      period: {
        dates: {
          state: "dated",
          time_zone: "Etc/UTC",
          as_of,
          current: days("2026-12-16", "2026-12-22"),
          previous: days("2026-12-09", "2026-12-15"),
        },
        previous: over("2026-12-09", "2026-12-15"),
      },
    };
    assert.deepEqual(sharedReportResults([compared], [compared]), [own]);
  });

  const stop = (n: number, to: string, ongoing: boolean): ReliabilityEvent => ({
    asset: {
      id: id(20),
      code: "A-20",
      name: "Sample Mixer",
      recorded_from: "2026-01-01T00:00:00.000Z",
      retired: [],
    },
    from: `2026-12-2${n}T01:00:00.000Z`,
    to,
    ongoing,
    counted: true,
    stops: [],
  });
  const stopChart = newReportChart(id(10), "downtime");
  assert.ok(isReportReliabilityChart(stopChart));
  const stops = (at: string, events: ReliabilityEvent[]): ReportResult => ({
    source: "asset_stops",
    chart: stopChart,
    reliability: {
      as_of: at,
      recorded_from: "2026-01-01T00:00:00.000Z",
      period: {
        from: "2026-11-23",
        to: "2026-12-22",
        starts_at: "2026-11-23T00:00:00.000Z",
        ends_at: at,
        so_far: true,
      },
      calculation: "Downtime",
      events,
    },
  });

  it("keeps a stop still going on, though each read ends it at its own time", () => {
    const [early, late] = [
      "2026-12-22T07:00:00.000Z",
      "2026-12-22T07:00:01.000Z",
    ];
    const ended = "2026-12-21T02:00:00.000Z";
    const mine = [stops(early, [stop(1, ended, false), stop(2, early, true)])];
    const theirs = [stops(late, [stop(2, late, true)])];
    assert.deepEqual(sharedReportResults(mine, theirs), theirs);
    assert.equal(
      reportEvidenceText(sharedReportResults(theirs, mine)),
      reportEvidenceText(theirs),
    );
    assert.notEqual(
      reportEvidenceText(stops(late, [stop(2, late, false)])),
      reportEvidenceText(theirs[0]),
    );
  });

  const charge = (
    n: number,
    over: Partial<MaintenanceCostPosting> = {},
  ): MaintenanceCostPosting => ({
    id: id(n),
    source: "stock",
    kind: "parts",
    at: "2026-12-21T07:00:00.000Z",
    amount: "12.5000",
    no_cost: false,
    name: "Sample Bearing",
    work_order: null,
    assets: [],
    locations: [],
    cost_centre: null,
    ...over,
  });
  const labour: Partial<MaintenanceCostPosting> = {
    source: "time",
    kind: "labour",
    amount: "0.0000",
    no_cost: true,
    name: "Sample Technician",
  };
  const costChart = newReportChart(id(11), "cost_total");
  assert.ok(isReportCostChart(costChart));
  const costResult = (cost: MaintenanceCost): ReportResult => ({
    source: "maintenance_cost",
    chart: costChart,
    cost,
  });
  const cost: MaintenanceCost = {
    site_id: id(8),
    as_of: "2026-12-22T07:00:00.000Z",
    definition: "Cost",
    currency: "EUR",
    time_zone: "Etc/UTC",
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    excludes_labour: false,
    postings: [charge(1), charge(2, labour)],
  };

  it("leaves labour cost out, and says so, when either of them can't see it", () => {
    const without = withoutLabourCost(cost);
    for (const [mine, theirs] of [
      [cost, without],
      [without, cost],
    ] as const)
      assert.deepEqual(
        sharedReportResults([costResult(mine)], [costResult(theirs)]),
        [costResult(without)],
      );
  });

  it("leaves the site's cost target off the charges two people share", () => {
    const targeted = { ...cost, monthly_target: "777.00" };
    for (const [mine, theirs, shared] of [
      [targeted, targeted, cost],
      [targeted, withoutLabourCost(targeted), withoutLabourCost(cost)],
      [withoutLabourCost(targeted), targeted, withoutLabourCost(cost)],
    ] as const)
      assert.deepEqual(
        sharedReportResults([costResult(mine)], [costResult(theirs)]),
        [costResult(shared)],
      );
  });

  it("keeps labour without a rate, and names the gap only when both see it", () => {
    const hidden = withoutMissingRates(cost);
    for (const [mine, theirs, shared] of [
      [cost, cost, cost],
      [cost, hidden, hidden],
      [hidden, cost, hidden],
    ] as const)
      assert.deepEqual(
        sharedReportResults([costResult(mine)], [costResult(theirs)]),
        [costResult(shared)],
      );
  });

  it("leaves out a charge the two read differently", () => {
    const other = { ...cost, postings: [charge(1, { cost_centre: "Line 2" })] };
    assert.deepEqual(
      sharedReportResults([costResult(cost)], [costResult(other)]),
      [costResult({ ...cost, postings: [] })],
    );
  });

  it("keeps only the part movements both see", () => {
    const partsChart = newReportChart(id(12), "parts_issued");
    assert.ok(isReportPartsChart(partsChart));
    const movement = (n: number): PartUsageReportMovement => ({
      id: id(n),
      kind: "issue",
      made_at: "2026-12-21T07:00:00.000Z",
      quantity: "2.000",
      part: {
        id: id(30),
        code: "P-30",
        name: "Sample Bearing",
        stock_unit: "each",
      },
      storeroom: { id: id(31), name: "Sample Store" },
      bin: { id: id(32), name: "A1" },
      original_issue: null,
      work_order: null,
      asset: null,
      cost_centre: null,
      pending: false,
    });
    const parts = (movements: PartUsageReportMovement[]): ReportResult => ({
      source: "part_usage",
      chart: partsChart,
      usage: {
        as_of: "2026-12-22T07:00:00.000Z",
        range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
        movements,
      },
    });
    assert.deepEqual(
      sharedReportResults(
        [parts([movement(1), movement(2)])],
        [parts([movement(2), movement(3)])],
      ),
      [parts([movement(2)])],
    );
  });
});

it("says when a schedule runs", () => {
  const time = "07:30";
  assert.deepEqual(
    [
      reportScheduleText({ cadence: { kind: "daily" }, time }),
      reportScheduleText({ cadence: { kind: "weekly", weekday: 7 }, time }),
      reportScheduleText({ cadence: { kind: "monthly", day: 31 }, time }),
    ],
    [
      "Every day at 07:30",
      "Every Sunday at 07:30",
      "Monthly on day 31 at 07:30",
    ],
  );
});
