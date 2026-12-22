import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  newReportChart,
  nextReportRun,
  parseReportDeliveries,
  parseReportSchedulePreview,
  parseReportScheduleSettings,
  parseReportSchedules,
  parseSaveReportSchedule,
  ReportProblem,
  type ReportResult,
  reportLink,
  sharedReportResults,
} from "../src/index.ts";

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
});
