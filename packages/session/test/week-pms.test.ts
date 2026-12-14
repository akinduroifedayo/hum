import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmMeterInfo,
  pmPlacementReading,
  type WeekPm,
  type WorkOrder,
  weekPmGroups,
  weekPms,
} from "../src/index.ts";

// PMs in the planner's week (#533; PM rules 6, 7 and 10): the facts the
// week shows for each PM work order, from what the work order recorded.

const WEEK = "2026-12-14";
const TODAY = "2026-12-14";

function order(over: Partial<WorkOrder>): WorkOrder {
  return {
    id: "wo-1",
    site_id: "site-1",
    code: "WO-2550",
    asset_id: "a-press",
    location_id: "loc-1",
    follow_up_of: null,
    title: "Monthly grease",
    work_type: "preventive",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-07T00:00:00Z",
    finish_by: "2026-12-21T00:00:00Z",
    status: "approved",
    status_since: "2026-12-07T00:00:00Z",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    created_at: "2026-12-07T00:00:00Z",
    created_by: "p-1",
    version: 1,
    ...over,
  };
}

/** A time PM's order with the window it recorded. */
function dated(
  id: string,
  dueOn: string,
  window: [string, string],
  over: Partial<WorkOrder> = {},
): WorkOrder {
  return order({
    id,
    code: id.toUpperCase(),
    pm: {
      id: `pm-${id}`,
      cycle_index: 1,
      due_on: dueOn,
      version: 1,
      tolerance_days: 3,
      on_time_from: window[0],
      on_time_through: window[1],
      group_key: "recorded-key",
    },
    ...over,
  });
}

/** A meter PM's order, due at 1,000 hr with 100 hr each side. */
function metered(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return order({
    id,
    code: id.toUpperCase(),
    pm_meter: {
      pm_id: `pm-${id}`,
      cycle_index: 1,
      due_reading: 1000,
      tolerance_reading: 100,
      reading_from: 900,
      reading_through: 1100,
      unit: "hr",
    },
    ...over,
  });
}

function meter(
  last: number | null,
  average: number | null,
  noForecast: PmMeterInfo["no_forecast"] = null,
): PmMeterInfo {
  return {
    id: "m-1",
    name: "Run hours",
    unit: "hr",
    kind: "hours",
    last_confirmed:
      last === null ? null : { value: last, at: "2026-12-13T12:00:00Z" },
    average_per_day: average,
    no_forecast: noForecast,
    readings_to_check: 0,
  };
}

function read(
  orders: WorkOrder[],
  meters: Record<string, PmMeterInfo> = {},
  weekStart = WEEK,
): Map<string, WeekPm> {
  const pms = weekPms({
    weekStart,
    today: TODAY,
    orders,
    meters: new Map(Object.entries(meters)),
  });
  return new Map(pms.map((pm) => [pm.work_order_id, pm]));
}

const days = (from: string, through: string | null, opened = false) => ({
  kind: "days" as const,
  from,
  through,
  forecast: true,
  opened,
});

describe("a dated PM in the week (#533)", () => {
  it("is due in the week with the window its work order recorded, not one worked out again from the tolerance", () => {
    // Three days each side would give Sun 13 – Sat 19; the work order recorded Tue 15 – Thu 17.
    const pm = read([
      dated("wo-a", "2026-12-16", ["2026-12-15", "2026-12-17"]),
    ]).get("wo-a");
    assert.deepEqual(pm, {
      work_order_id: "wo-a",
      asset_id: "a-press",
      due_this_week: true,
      due_on: "2026-12-16",
      due_reading: null,
      forecast: null,
      governing: "time",
      day: "2026-12-16",
      window: {
        kind: "days",
        from: "2026-12-15",
        through: "2026-12-17",
        forecast: false,
        opened: false,
      },
      no_forecast: null,
      group_key: "a-press:2026-12-14",
    });
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-14"), "early");
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-15"), "on_time");
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-17"), "on_time");
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-18"), "late");
  });
});

describe("a meter PM in the week (#533; PM rules 7 and 10)", () => {
  it("is forecast from today at the average, with the forecast days of both tolerance points as its window", () => {
    // 150 hr to go at 40 a day is about 4 days; 900 is about 1, 1,100 about 6.
    const pm = read([metered("wo-m")], { "wo-m": meter(850, 40) }).get("wo-m");
    assert.equal(pm?.due_this_week, true);
    assert.deepEqual(pm?.due_reading, {
      value: 1000,
      from: 900,
      through: 1100,
      unit: "hr",
    });
    assert.deepEqual(pm?.forecast, {
      kind: "date",
      on: "2026-12-18",
      average: 40,
    });
    assert.equal(pm?.governing, "meter");
    assert.equal(pm?.day, "2026-12-18");
    assert.deepEqual(pm?.window, days("2026-12-15", "2026-12-20"));
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-14"), "early");
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-20"), "on_time");
  });

  it("opens the window today once the lower point is reached, so no day reads early", () => {
    const pm = read([metered("wo-m")], { "wo-m": meter(920, 40) }).get("wo-m");
    assert.equal(pm?.day, "2026-12-16");
    assert.deepEqual(pm?.window, days(TODAY, "2026-12-19", true));
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-12"), "on_time");
    assert.equal(pmPlacementReading(pm as WeekPm, "2026-12-21"), "late");
  });

  it("has ended past the upper point, so every day reads late", () => {
    const pm = read([metered("wo-m")], { "wo-m": meter(1150, 40) }).get("wo-m");
    assert.equal(pm?.day, TODAY);
    assert.equal(pm?.due_this_week, true);
    assert.deepEqual(pm?.window, { kind: "ended" });
    for (const day of ["2026-12-01", TODAY, "2026-12-20"])
      assert.equal(pmPlacementReading(pm as WeekPm, day), "late");
  });

  it("with zero use: no day before the due point; past it, a window with no end", () => {
    const before = read([metered("wo-m")], { "wo-m": meter(950, 0) }).get(
      "wo-m",
    );
    assert.deepEqual(
      [
        before?.forecast?.kind,
        before?.day,
        before?.window,
        before?.no_forecast,
        before?.governing,
        before?.due_this_week,
        before?.group_key,
      ],
      ["zero_use", null, null, "zero_use", null, true, null],
    );
    assert.equal(pmPlacementReading(before as WeekPm, TODAY), null);

    const past = read([metered("wo-m")], { "wo-m": meter(1020, 0) }).get(
      "wo-m",
    );
    assert.equal(past?.day, TODAY);
    assert.deepEqual(past?.window, days(TODAY, null, true));
    assert.equal(pmPlacementReading(past as WeekPm, "2027-03-01"), "on_time");
  });

  it("counts a PM with no forecast as due this week, with no day, no window and no reading, for each reason", () => {
    const orders = ["few", "short", "unconfirmed", "missing"].map((id) =>
      metered(id),
    );
    const pms = read(orders, {
      few: meter(950, null, "few_readings"),
      short: meter(950, null, "short_span"),
      unconfirmed: meter(null, null, "no_confirmed"),
    });
    assert.deepEqual(
      ["few", "short", "unconfirmed", "missing"].map((id) => {
        const pm = pms.get(id) as WeekPm;
        return [
          pm.no_forecast,
          pm.due_this_week,
          pm.day,
          pm.window,
          pmPlacementReading(pm, TODAY),
        ];
      }),
      [
        ["few_readings", true, null, null, null],
        ["short_span", true, null, null, null],
        ["no_confirmed", true, null, null, null],
        ["no_readings", true, null, null, null],
      ],
    );
  });

  it("counts a placed PM with no forecast in the week it is placed in, not another", () => {
    const placed = [
      metered("wo-m", {
        status: "scheduled",
        scheduled_day: "2026-12-22",
        scheduled_shift_id: "s-day",
      }),
    ];
    const meters = { "wo-m": meter(950, null, "few_readings") };
    assert.equal(
      read(placed, meters, "2026-12-21").get("wo-m")?.due_this_week,
      true,
    );
    assert.equal(read(placed, meters).get("wo-m"), undefined);
  });
});

describe("a combined PM (#533; PM rule 7)", () => {
  const combined = (dueOn: string, window: [string, string]) =>
    metered("wo-c", {
      pm: dated("wo-c", dueOn, window).pm as WorkOrder["pm"],
    });

  it("is governed by the trigger whose day comes first, a tie going to time", () => {
    const at = (dueOn: string, window: [string, string]) =>
      read([combined(dueOn, window)], { "wo-c": meter(850, 40) }).get("wo-c");
    const meterFirst = at("2026-12-19", ["2026-12-18", "2026-12-20"]);
    assert.deepEqual(
      [meterFirst?.governing, meterFirst?.day, meterFirst?.window],
      ["meter", "2026-12-18", days("2026-12-15", "2026-12-20")],
    );
    const timeFirst = at("2026-12-16", ["2026-12-15", "2026-12-17"]);
    assert.deepEqual(
      [timeFirst?.governing, timeFirst?.day, timeFirst?.window?.kind],
      ["time", "2026-12-16", "days"],
    );
    assert.equal(
      timeFirst?.window?.kind === "days" && timeFirst.window.forecast,
      false,
    );
    const tie = at("2026-12-18", ["2026-12-17", "2026-12-19"]);
    assert.deepEqual([tie?.governing, tie?.day], ["time", "2026-12-18"]);
    assert.deepEqual(tie?.forecast, {
      kind: "date",
      on: "2026-12-18",
      average: 40,
    });
  });

  it("is governed by time when the meter has no forecast", () => {
    const pm = read([combined("2026-12-16", ["2026-12-15", "2026-12-17"])], {
      "wo-c": meter(950, null, "few_readings"),
    }).get("wo-c");
    assert.deepEqual(
      [pm?.governing, pm?.day, pm?.no_forecast, pm?.forecast?.kind],
      ["time", "2026-12-16", null, "no_forecast"],
    );
  });
});

describe("same asset, same week (#533; PM rule 6)", () => {
  it("groups PMs on one asset due in one week, with the days inside every member's window", () => {
    const pms = [
      ...read(
        [
          dated("wo-a", "2026-12-15", ["2026-12-13", "2026-12-17"]),
          dated("wo-b", "2026-12-18", ["2026-12-16", "2026-12-20"]),
          metered("wo-m"),
          dated("wo-x", "2026-12-16", ["2026-12-15", "2026-12-17"], {
            asset_id: "a-fan",
          }),
          dated("wo-n", "2026-12-23", ["2026-12-22", "2026-12-24"]),
        ],
        { "wo-m": meter(850, 40) },
      ).values(),
    ];
    const groups = weekPmGroups(pms);
    assert.deepEqual(
      groups.map((g) => [
        g.key,
        g.asset_id,
        g.members.map((m) => m.work_order_id),
        g.shared,
      ]),
      [
        [
          "a-press:2026-12-14",
          "a-press",
          ["wo-a", "wo-b", "wo-m"],
          {
            kind: "days",
            from: "2026-12-16",
            through: "2026-12-17",
            forecast: true,
            opened: false,
          },
        ],
      ],
    );
  });

  it("keeps a dated member's early days out of the shared window when a meter member's window is already open", () => {
    const pms = [
      ...read(
        [
          dated("wo-a", "2026-12-14", ["2026-12-13", "2026-12-15"]),
          metered("wo-m"),
        ],
        { "wo-m": meter(920, 40) },
      ).values(),
    ];
    const [group] = weekPmGroups(pms);
    assert.deepEqual(group?.shared, days(TODAY, "2026-12-15"));
    const shared = { window: group?.shared ?? null };
    assert.equal(pmPlacementReading(shared, "2026-12-12"), "early");
    assert.equal(pmPlacementReading(shared, TODAY), "on_time");
  });

  it("has no shared window when the members' windows don't meet, and each member still reads on its own", () => {
    const pms = [
      ...read([
        dated("wo-a", "2026-12-14", ["2026-12-13", "2026-12-15"]),
        dated("wo-b", "2026-12-19", ["2026-12-18", "2026-12-20"]),
      ]).values(),
    ];
    const [group] = weekPmGroups(pms);
    assert.equal(group?.shared, null);
    assert.deepEqual(
      group?.members.map((m) => pmPlacementReading(m, "2026-12-18")),
      ["late", "on_time"],
    );
  });

  it("has no shared window when a member's window has ended", () => {
    const pms = [
      ...read(
        [
          dated("wo-a", "2026-12-14", ["2026-12-13", "2026-12-15"]),
          metered("wo-m"),
        ],
        { "wo-m": meter(1150, 40) },
      ).values(),
    ];
    assert.equal(weekPmGroups(pms)[0]?.shared, null);
  });

  it("never groups a route's work order: no asset, even one carrying a recorded group key", () => {
    const route = (id: string) =>
      dated(id, "2026-12-16", ["2026-12-15", "2026-12-17"], {
        asset_id: null,
      });
    const pms = read([
      route("wo-r1"),
      {
        ...route("wo-r2"),
        pm: {
          ...(route("wo-r2").pm as NonNullable<WorkOrder["pm"]>),
          group_key: "loc-1:2026-12-14",
        },
      },
    ]);
    assert.deepEqual(
      [...pms.values()].map((pm) => [pm.work_order_id, pm.group_key]),
      [
        ["wo-r1", null],
        ["wo-r2", null],
      ],
    );
    assert.deepEqual(weekPmGroups([...pms.values()]), []);
  });
});

describe("which PM work orders the week lists (#533)", () => {
  it("lists them by day, those with no day last, then by code", () => {
    const pms = weekPms({
      weekStart: WEEK,
      today: TODAY,
      orders: [
        metered("wo-unread"),
        dated("wo-b", "2026-12-16", ["2026-12-15", "2026-12-17"]),
        dated("wo-a", "2026-12-16", ["2026-12-15", "2026-12-17"]),
        dated("wo-c", "2026-12-14", ["2026-12-13", "2026-12-15"]),
      ],
      meters: new Map(),
    });
    assert.deepEqual(
      pms.map((pm) => pm.work_order_id),
      ["wo-c", "wo-a", "wo-b", "wo-unread"],
    );
  });

  it("lists one placed here but due in another week, and backlog work due later, neither counted as due", () => {
    const pms = read([
      dated("wo-pulled", "2026-12-23", ["2026-12-20", "2026-12-26"], {
        status: "scheduled",
        scheduled_day: "2026-12-17",
        scheduled_shift_id: "s-day",
      }),
      dated("wo-later", "2026-12-30", ["2026-12-27", "2027-01-02"]),
      dated("wo-elsewhere", "2026-12-30", ["2026-12-27", "2027-01-02"], {
        status: "scheduled",
        scheduled_day: "2026-12-29",
        scheduled_shift_id: "s-day",
      }),
    ]);
    assert.deepEqual(
      [...pms.values()].map((pm) => [pm.work_order_id, pm.due_this_week]),
      [
        ["wo-pulled", false],
        ["wo-later", false],
      ],
    );
  });

  it("keeps a finished dated PM due in the week with no forecast or group; leaves out a finished meter PM and a cancelled one", () => {
    const pms = read(
      [
        dated("wo-done", "2026-12-15", ["2026-12-14", "2026-12-16"], {
          status: "complete",
          scheduled_day: "2026-12-15",
          scheduled_shift_id: "s-day",
        }),
        dated("wo-mate", "2026-12-16", ["2026-12-15", "2026-12-17"]),
        metered("wo-both", {
          status: "closed",
          pm: dated("x", "2026-12-17", ["2026-12-16", "2026-12-18"])
            .pm as WorkOrder["pm"],
        }),
        metered("wo-meter-done", { status: "complete" }),
        dated("wo-cancelled", "2026-12-16", ["2026-12-15", "2026-12-17"], {
          status: "cancelled",
        }),
      ],
      {
        "wo-meter-done": meter(850, 40),
        "wo-both": meter(850, 40),
      },
    );
    assert.deepEqual(
      [...pms.values()].map((pm) => [
        pm.work_order_id,
        pm.due_this_week,
        pm.governing,
        pm.forecast,
        pm.group_key,
      ]),
      [
        ["wo-done", true, "time", null, null],
        ["wo-mate", true, "time", null, "a-press:2026-12-14"],
        ["wo-both", true, "time", null, null],
      ],
    );
    assert.deepEqual(weekPmGroups([...pms.values()]), []);
  });
});
