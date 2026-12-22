import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PmOrderSource } from "../src/pm-meter-cycle.ts";
import {
  type PmRecoveryJob,
  parsePmRecoveryAnswer,
  pmRecoveryRows,
} from "../src/pm-recovery.ts";
import {
  type PmMeterTrigger,
  type PmPlan,
  type PmState,
  type PmTimeTrigger,
  pmIsoDay,
  pmMeterWindow,
  pmTimeWindow,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";
import { readPmRowOpenOrder } from "../src/pms.ts";

const PM = "b1000000-0000-4000-8000-000000000001";
const ORDER = "b2000000-0000-4000-8000-000000000001";
const uuid = (n: number) =>
  `b2000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const time = (over: Partial<PmTimeTrigger> = {}): PmTimeTrigger => ({
  interval_days: 10,
  lead_days: 4,
  start_day: 0,
  tolerance_share: 0.1,
  ...over,
});
const meter = (over: Partial<PmMeterTrigger> = {}): PmMeterTrigger => ({
  interval: 500,
  lead_share: 0.1,
  start_reading: 1000,
  tolerance_share: 0.1,
  ...over,
});
const plan = (over: Partial<PmPlan> = {}): PmPlan => ({
  kind: "asset",
  mode: "fixed",
  time: time(),
  meter: null,
  asset_ids: ["filler"],
  ...over,
});

function opened(over: Partial<PmPlan>, day: number, reading?: number): PmState {
  const { state } = startPm(plan(over), {
    day,
    ...(reading !== undefined && { reading }),
    assets: { filler: "in_service" },
  });
  assert.ok(state.open, "the PM has an open work order");
  return state;
}

function sourceOf(
  state: PmState,
  over: Record<string, unknown> = {},
): PmOrderSource {
  const open = state.open;
  const { time, meter } = state.plan;
  const order = readPmRowOpenOrder({
    id: ORDER,
    code: "WO-2391",
    status: "approved",
    pm_cycle_index: open?.cycle ?? state.cycle,
    pm_version: 1,
    pm_due_on:
      time && open && open.due_day !== null ? pmIsoDay(open.due_day) : null,
    pm_tolerance_days: time ? pmTimeWindow(time) : null,
    pm_due_reading: meter ? (open?.due_reading ?? null) : null,
    pm_tolerance_reading: meter ? pmMeterWindow(meter) : null,
    ...over,
  });
  assert.ok(order);
  return {
    pmId: PM,
    code: "PM-0121",
    title: "Inspect seals",
    unit: meter ? "hr" : null,
    order,
  };
}

const job = (
  state: PmState,
  reading: number | null = null,
  over: Record<string, unknown> = {},
): PmRecoveryJob => ({ source: sourceOf(state, over), state, reading });

const statusOn = (work: PmRecoveryJob, day: number) =>
  pmRecoveryRows([work], pmIsoDay(day))[0]?.status;

describe("PM work needing attention", () => {
  it("is upcoming before the window, at risk on both its edges and late after it, fixed or floating", () => {
    for (const mode of ["fixed", "floating"] as const) {
      const work = job(opened({ mode }, 6));
      assert.deepEqual(
        [6, 8, 9, 10, 11, 12].map((day) => statusOn(work, day)),
        ["upcoming", "upcoming", "at_risk", "at_risk", "at_risk", "late"],
        mode,
      );
    }
  });

  it("names the records and the governing dates recorded on the order", () => {
    const [row] = pmRecoveryRows([job(opened({}, 6))], pmIsoDay(12));
    assert.deepEqual(row, {
      pm: { id: PM, number: "PM-0121", name: "Inspect seals" },
      work_order: { id: ORDER, number: "WO-2391" },
      window: {
        kind: "time",
        due_on: pmIsoDay(10),
        from: pmIsoDay(9),
        through: pmIsoDay(11),
      },
      status: "late",
      missing_reading: false,
    });
  });

  it("keeps the order's own window after the PM's tolerance changes", () => {
    const work = job(opened({}, 6), null, { pm_tolerance_days: 3 });
    assert.equal(statusOn(work, 7), "at_risk");
    assert.equal(statusOn(work, 13), "at_risk");
    assert.equal(statusOn(work, 14), "late");
  });

  it("leaves scored Overdue cycles with no order in history and lists their open order once", () => {
    const { state, records } = stepPm(opened({}, 6), {
      type: "advance",
      day: 31,
    });
    assert.deepEqual(
      records.map((r) => [r.outcome, r.work_order]),
      [
        ["overdue", false],
        ["overdue", false],
      ],
    );
    const rows = pmRecoveryRows([job(state)], pmIsoDay(31));
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0]?.window, {
      kind: "time",
      due_on: pmIsoDay(10),
      from: pmIsoDay(9),
      through: pmIsoDay(11),
    });
    assert.deepEqual(
      pmRecoveryRows(
        [job(state, null, { pm_cycle_index: state.cycle })],
        pmIsoDay(31),
      ),
      [],
      "an order that is not the open cycle's",
    );
  });

  it("drops a job once its cycle or its order ends", () => {
    const state = opened({}, 6);
    const done = stepPm(state, { type: "complete", day: 12 }).state;
    assert.equal(done.open, null);
    assert.deepEqual(
      pmRecoveryRows(
        [{ source: sourceOf(state), state: done, reading: null }],
        pmIsoDay(12),
      ),
      [],
    );
    for (const status of ["complete", "closed", "cancelled"])
      assert.deepEqual(
        pmRecoveryRows([job(state, null, { status })], pmIsoDay(12)),
        [],
        status,
      );
  });

  it("lists one order once and leaves its input alone", () => {
    const work = job(opened({}, 6));
    const before = structuredClone(work);
    assert.equal(pmRecoveryRows([work, work], pmIsoDay(12)).length, 1);
    assert.deepEqual(work, before);
  });

  it("judges a meter PM by its confirmed reading and gives it no date", () => {
    const state = opened({ time: null, meter: meter() }, 0, 1460);
    assert.deepEqual(
      [1449, 1450, 1500, 1550, 1550.5].map(
        (reading) => pmRecoveryRows([job(state, reading)], pmIsoDay(0))[0],
      ),
      (
        [
          [1449, "upcoming"],
          [1450, "at_risk"],
          [1500, "at_risk"],
          [1550, "at_risk"],
          [1550.5, "late"],
        ] as const
      ).map(([reading, status]) => ({
        pm: { id: PM, number: "PM-0121", name: "Inspect seals" },
        work_order: { id: ORDER, number: "WO-2391" },
        window: {
          kind: "meter",
          due: 1500,
          from: 1450,
          through: 1550,
          reading,
          unit: "hr",
        },
        status,
        missing_reading: false,
      })),
    );
  });

  it("flags a meter PM with no confirmed reading, showing its threshold and no status", () => {
    const state = opened({ time: null, meter: meter() }, 0, 1460);
    const [row] = pmRecoveryRows([job(state)], pmIsoDay(400));
    assert.equal(row?.status, null);
    assert.equal(row?.missing_reading, true);
    assert.deepEqual(row?.window, {
      kind: "meter",
      due: 1500,
      from: 1450,
      through: 1550,
      reading: null,
      unit: "hr",
    });
  });

  it("judges a combined PM by the trigger further through its interval; a tie goes to time", () => {
    const state = opened(
      { time: time({ interval_days: 100 }), meter: meter() },
      96,
      1000,
    );
    const at = (day: number, reading: number | null) => {
      const [row] = pmRecoveryRows([job(state, reading)], pmIsoDay(day));
      return [row?.window.kind, row?.status, row?.missing_reading];
    };
    assert.deepEqual(at(96, 1010), ["time", "at_risk", false]);
    assert.deepEqual(at(96, 1600), ["meter", "late", false]);
    assert.deepEqual(at(100, 1500), ["time", "at_risk", false]);
    assert.deepEqual(at(111, 1500), ["time", "late", false]);
    assert.deepEqual(at(111, null), ["time", "late", true]);
  });

  it("puts late first, then at risk, then what it can't judge, then upcoming", () => {
    const late = opened({}, 6);
    const unread = opened({ time: null, meter: meter() }, 0, 1460);
    const upcoming = opened({ time: time({ interval_days: 20 }) }, 16);
    const atRisk = opened({ time: time({ interval_days: 14 }) }, 10);
    const rows = pmRecoveryRows(
      [upcoming, unread, atRisk, late].map((state, i) =>
        job(state, null, { id: uuid(i + 10) }),
      ),
      pmIsoDay(14),
    );
    assert.deepEqual(
      rows.map((r) => r.status),
      ["late", "at_risk", null, "upcoming"],
    );
  });

  it("puts dated work by due day before meter work, then goes by order number and id", () => {
    const dated = opened({}, 6);
    const metered = opened({ time: null, meter: meter() }, 0, 1460);
    const on = (due: number, code: string, id: number) =>
      job(dated, null, { pm_due_on: pmIsoDay(due), code, id: uuid(id) });
    const at = (code: string, id: number) =>
      job(metered, 1600, { code, id: uuid(id) });
    const jobs = [
      at("WO-1002", 1),
      on(10, "WO-1003", 2),
      at("WO-1001", 3),
      on(10, "WO-1002", 5),
      on(5, "WO-1009", 6),
      on(10, "WO-1002", 4),
    ];
    for (const given of [jobs, [...jobs].reverse()]) {
      const rows = pmRecoveryRows(given, pmIsoDay(12));
      assert.ok(rows.every((row) => row.status === "late"));
      assert.deepEqual(
        rows.map((row) => row.work_order.id),
        [6, 4, 5, 2, 3, 1].map(uuid),
      );
    }
  });
});

describe("the recovery answer", () => {
  const rows = pmRecoveryRows(
    [
      job(opened({}, 6)),
      job(opened({ time: null, meter: meter() }, 0, 1460), null, {
        id: uuid(2),
      }),
    ],
    pmIsoDay(12),
  );
  const answer = { today: pmIsoDay(12), rows };

  it("reads back what the server sends", () => {
    assert.deepEqual(
      parsePmRecoveryAnswer(JSON.parse(JSON.stringify(answer))),
      answer,
    );
  });

  it("refuses another shape", () => {
    const [row] = rows;
    for (const body of [
      null,
      { rows },
      { ...answer, rows: [{ ...row, status: "overdue" }] },
      { ...answer, rows: [{ ...row, window: { kind: "guess" } }] },
      { ...answer, rows: [{ ...row, work_order: null }] },
    ])
      assert.throws(() => parsePmRecoveryAnswer(body));
  });
});
