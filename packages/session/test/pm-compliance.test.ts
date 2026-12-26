import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmAssetState,
  type PmComplianceEnded,
  type PmComplianceFacts,
  type PmComplianceOpen,
  type PmCompliancePmFacts,
  type PmComplianceReport,
  type PmComplianceStop,
  type PmCycleOutcome,
  type PmCycleRecord,
  type PmEvent,
  type PmPlan,
  type PmState,
  pmComplianceCycles,
  pmComplianceRange,
  pmComplianceReport,
  pmComplianceShare,
  pmComplianceTargetProblem,
  pmDay,
  startPm,
  stepPm,
} from "../src/index.ts";

const B = pmDay("2026-01-01");
const day = (n: number) => B + n;
const iso = (n: number) =>
  new Date((B + n) * 86_400_000).toISOString().slice(0, 10);

const ASSETS = [
  { id: "pump-1", name: "Feed pump 1", code: "FP-01" },
  { id: "pump-2", name: "Feed pump 2", code: "FP-02" },
  { id: "pump-3", name: "Feed pump 3", code: "FP-03" },
  { id: "filler", name: "Filler", code: "FL-01" },
];
const CREWS = [
  { id: "crew-day", name: "Day crew" },
  { id: "crew-night", name: "Night crew" },
];

const monthly = (start: number) => ({
  interval_days: 30,
  lead_days: 5,
  start_day: day(start),
  tolerance_share: 0.1,
});

class Pm {
  id: string;
  state: PmState;
  records: PmCycleRecord[] = [];

  constructor(
    id: string,
    plan: Omit<PmPlan, "mode"> & { mode?: PmPlan["mode"] },
    assets: Record<string, PmAssetState>,
    reading: number | null = null,
  ) {
    const step = startPm(
      { mode: "fixed", ...plan },
      { day: day(0), reading, assets },
    );
    this.id = id;
    this.state = step.state;
    this.records.push(...step.records);
  }

  step(event: PmEvent) {
    const step = stepPm(this.state, event);
    this.state = step.state;
    this.records.push(...step.records);
    return this;
  }

  tick(n: number, reading?: number) {
    return this.step({
      type: "advance",
      day: day(n),
      ...(reading !== undefined && { reading }),
    });
  }

  complete(
    n: number,
    more: Omit<Extract<PmEvent, { type: "complete" }>, "type" | "day"> = {},
  ) {
    return this.step({
      type: "complete",
      day: day(n),
      window_days: 3,
      ...more,
    });
  }
}

const order = (cycle: number) => ({
  id: `wo-${cycle}`,
  number: `WO-${1000 + cycle}`,
  window_days: 3,
});

function facts(
  pm: Pm,
  more: Partial<PmCompliancePmFacts> & {
    open_more?: Partial<PmComplianceOpen>;
  } = {},
): PmCompliancePmFacts {
  const { open_more, ...rest } = more;
  const s = pm.state;
  return {
    id: pm.id,
    number: pm.id.toUpperCase(),
    name: `${pm.id} service`,
    kind: s.plan.kind,
    mode: s.plan.mode,
    asset_id: s.plan.kind === "asset" ? (s.plan.asset_ids[0] ?? null) : null,
    state: s,
    open: s.open
      ? {
          work_order: order(s.open.cycle),
          stops: [],
          asset_changes: {},
          ...open_more,
        }
      : null,
    versions: [{ day: day(0), default_crew_id: "crew-day" }],
    ended: pm.records.map((r) => ({
      cycle: r.cycle,
      due_day: r.due_day,
      due_reading: r.due_reading,
      governing: r.governing,
      outcome: r.outcome,
      ended_day: r.day,
      work_order: r.work_order ? order(r.cycle) : null,
      checkpoints: r.checkpoints,
      stops: [],
      reason: r.reason,
      by: null,
      at: null,
      switched_off_at: null,
    })),
    switches: [],
    switched_off: null,
    ...rest,
  };
}

function report(
  pms: PmCompliancePmFacts[],
  today: number,
  more: Partial<Omit<PmComplianceFacts, "pms" | "today">> = {},
): PmComplianceReport {
  return pmComplianceReport({
    range: { from: day(0), to: day(today) },
    today: day(today),
    target: 95,
    pms,
    assets: ASSETS,
    crews: CREWS,
    ...more,
  });
}

function recorded(
  id: string,
  assetId: string,
  cycles: [number, PmCycleOutcome][],
  more: Partial<PmCompliancePmFacts> = {},
): PmCompliancePmFacts {
  return {
    id,
    number: id.toUpperCase(),
    name: `${id} service`,
    kind: "asset",
    mode: "fixed",
    asset_id: assetId,
    state: null,
    open: null,
    versions: [{ day: day(0), default_crew_id: "crew-day" }],
    ended: cycles.map(
      ([due, outcome], i): PmComplianceEnded => ({
        cycle: i + 1,
        due_day: day(due),
        due_reading: null,
        governing: "time",
        outcome,
        ended_day: day(due),
        work_order: null,
        checkpoints: [],
        stops: [],
        reason: null,
        by: null,
        at: null,
        switched_off_at: null,
      }),
    ),
    switches: [],
    switched_off: null,
    ...more,
  };
}

const pumpPm = (mode: PmPlan["mode"] = "fixed") =>
  new Pm(
    "pm-0101",
    {
      kind: "asset",
      mode,
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    },
    { "pump-1": "in_service" },
  );

const outcomes = (r: PmComplianceReport) => r.cycles.map((c) => c.outcome);

describe("PM compliance (#523)", () => {
  it("rule 1: a fixed PM's order still open when its window passes counts late from then, once; later due points count overdue, one each", () => {
    const pm = pumpPm().tick(25);
    assert.deepEqual(outcomes(report([facts(pm.tick(33))], 33)), []);

    const late = report([facts(pm.tick(34))], 34);
    assert.deepEqual(outcomes(late), ["late"]);
    const [row] = late.cycles;
    assert.equal(row?.still_open, true);
    assert.equal(row?.due_on, iso(30));
    assert.equal(row?.on, iso(30));
    assert.equal(row?.window_closed_on, iso(33));
    assert.equal(row?.days_after_window, 1);
    assert.deepEqual(row?.work_order, { id: "wo-1", number: "WO-1001" });
    assert.equal(late.site.due, 1);

    const later = report([facts(pm.tick(95))], 95);
    assert.equal(later.site.counts.late, 1);
    assert.equal(later.site.counts.overdue, 2);
    assert.equal(
      later.cycles.find((c) => c.outcome === "late")?.days_after_window,
      62,
    );

    const done = report([facts(pm.complete(96))], 96);
    assert.equal(
      done.site.counts.late,
      1,
      "completing it does not count it again",
    );
    assert.equal(done.site.counts.overdue, 2);
    const [completed] = pmComplianceCycles(done, { outcome: "late" });
    assert.equal(completed?.still_open, false);
    assert.equal(completed?.done_on, iso(96));
    assert.equal(completed?.days_after_window, 63);
  });

  it("rule 1: a floating PM's open order counts late once and never shows overdue", () => {
    const pm = pumpPm("floating").tick(25).tick(100);
    const open = report([facts(pm)], 100);
    assert.deepEqual(outcomes(open), ["late"]);

    const done = report([facts(pm.complete(101))], 101);
    assert.deepEqual(outcomes(done), ["late"]);
    assert.equal(done.site.counts.overdue, 0);
  });

  it("rule 2: a late cycle stays late when its asset is taken out of service, and leaves the number when skipped as not in service", () => {
    const pm = pumpPm().tick(25).tick(36);
    pm.step({
      type: "asset_state",
      day: day(37),
      asset_id: "pump-1",
      state: "out_of_service",
    });
    const stillLate = report([facts(pm)], 38);
    assert.deepEqual(outcomes(stillLate), ["late"]);
    assert.equal(stillLate.site.due, 1);

    pm.step({
      type: "skip",
      day: day(39),
      reason: "Pump sent for rebuild",
      because: "asset_not_in_service",
    });
    const paused = report([facts(pm)], 39);
    assert.deepEqual(outcomes(paused), ["paused"]);
    assert.equal(paused.site.due, 0);
    assert.equal(paused.site.left_out, 1);
    assert.equal(paused.cycles[0]?.reason, "Pump sent for rebuild");
  });

  describe("rule 3: route checkpoints", () => {
    const route = () =>
      new Pm(
        "pm-0200",
        {
          kind: "route",
          time: monthly(0),
          meter: null,
          asset_ids: ["pump-1", "pump-2", "pump-3"],
        },
        {
          "pump-1": "in_service",
          "pump-2": "in_service",
          "pump-3": "in_service",
        },
      ).tick(25);

    it("each counts against its own asset, by the day it was done; while open past the window only stops not yet done count late", () => {
      const pm = route().tick(40);
      const r = report(
        [
          facts(pm, {
            open_more: {
              stops: [
                {
                  asset_id: "pump-1",
                  status: "done",
                  day: day(31),
                  reason: null,
                  by: null,
                  at: null,
                },
                {
                  asset_id: "pump-2",
                  status: "skipped",
                  reason: "Guard locked",
                  by: { name: "Sam Reyes", role: "Technician" },
                  at: "2026-02-01T09:00:00Z",
                },
              ],
            },
          }),
        ],
        40,
      );
      const by = new Map(r.cycles.map((c) => [c.asset.id, c]));
      assert.equal(by.get("pump-1")?.outcome, "on_time");
      assert.equal(by.get("pump-1")?.done_on, iso(31));
      assert.equal(by.get("pump-2")?.outcome, "skipped");
      assert.equal(by.get("pump-2")?.by?.name, "Sam Reyes");
      assert.equal(by.get("pump-3")?.outcome, "late");
      assert.equal(by.get("pump-3")?.days_after_window, 7);
      assert.ok(r.cycles.every((c) => c.still_open));
      assert.deepEqual(
        r.assets.map((a) => [a.asset.id, a.due, a.rate]),
        [
          ["pump-2", 1, 0],
          ["pump-3", 1, 0],
          ["pump-1", 1, 100],
        ],
      );
    });

    it("groups checkpoint outcomes by asset location and PM identity", () => {
      const line = { id: "line-1", name: "Line 1" };
      const routeFacts = facts(route().tick(40), {
        open_more: {
          stops: [
            {
              asset_id: "pump-1",
              status: "done",
              day: day(31),
              reason: null,
              by: null,
              at: null,
            },
          ],
        },
      });
      const r = report(
        [
          routeFacts,
          recorded("pm-0300", "pump-1", [[30, "skipped"]], {
            name: routeFacts.name,
          }),
          recorded("pm-0400", "missing-asset", [[30, "paused"]]),
        ],
        40,
        {
          assets: ASSETS.map((asset) => ({
            ...asset,
            location: asset.id === "pump-3" ? null : line,
          })),
        },
      );

      assert.deepEqual(
        r.locations.map(({ location, due, left_out, rate }) => [
          location,
          due,
          left_out,
          rate,
        ]),
        [
          [null, 1, 1, 0],
          [line, 3, 0, 33],
        ],
      );
      assert.deepEqual(
        r.plans.map(({ plan, due, left_out, rate }) => [
          plan.id,
          due,
          left_out,
          rate,
        ]),
        [
          ["pm-0300", 1, 0, 0],
          ["pm-0200", 3, 0, 33],
          ["pm-0400", 0, 1, null],
        ],
      );
      assert.equal(r.site.due, 4);
      assert.equal(r.site.rate, 25);
      assert.equal(r.site.state, "below_target");
      for (const row of [...r.locations, ...r.plans]) {
        assert.equal("target" in row, false);
        assert.equal("state" in row, false);
      }
      assert.deepEqual(
        pmComplianceCycles(r, { location: null }).map(({ asset }) => asset.id),
        ["pump-3", "missing-asset"],
      );
      assert.deepEqual(
        pmComplianceCycles(r, {
          location: line.id,
          plan: routeFacts.id,
          crew: "crew-day",
          asset: "pump-2",
          outcome: "late",
        }).map(({ asset }) => asset.id),
        ["pump-2"],
      );
      assert.deepEqual(
        pmComplianceCycles(r, { plan: routeFacts.id, outcome: "skipped" }),
        [],
      );
    });

    it("a left-out stop is late only if it was left out after the window passed, else paused", () => {
      const pm = route();
      pm.step({
        type: "asset_state",
        day: day(28),
        asset_id: "pump-2",
        state: "out_of_service",
      });
      pm.step({
        type: "asset_state",
        day: day(36),
        asset_id: "pump-3",
        state: "in_storage",
      });
      pm.tick(40);
      const r = report(
        [
          facts(pm, {
            open_more: {
              asset_changes: {
                "pump-2": [
                  { day: day(10), to: "out_of_service" },
                  { day: day(12), to: "in_service" },
                  { day: day(28), to: "out_of_service" },
                ],
                "pump-3": [
                  { day: day(36), to: "in_storage" },
                  { day: day(38), to: "out_of_service" },
                ],
              },
            },
          }),
        ],
        40,
      );
      const by = new Map(r.cycles.map((c) => [c.asset.id, c.outcome]));
      assert.equal(by.get("pump-1"), "late");
      assert.equal(by.get("pump-2"), "paused");
      assert.equal(by.get("pump-3"), "late");
    });

    it("a stop left out after the window passed keeps its own decision; one left out before it is paused", () => {
      const done = (asset_id: string) => ({
        asset_id,
        status: "done" as const,
        day: day(31),
        reason: null,
        by: null,
        at: null,
      });
      const outcomes = (
        left: Record<string, number>,
        stops: PmComplianceStop[],
      ) => {
        const pm = route();
        for (const [asset_id, n] of Object.entries(left))
          pm.step({
            type: "asset_state",
            day: day(n),
            asset_id,
            state: "out_of_service",
          });
        pm.tick(40);
        const asset_changes = Object.fromEntries(
          Object.entries(left).map(([a, n]) => [
            a,
            [{ day: day(n), to: "out_of_service" as const }],
          ]),
        );
        const r = report(
          [facts(pm, { open_more: { stops, asset_changes } })],
          40,
        );
        const by = new Map(r.cycles.map((c) => [c.asset.id, c.outcome]));
        return ["pump-1", "pump-2", "pump-3"].map((a) => by.get(a));
      };
      assert.deepEqual(
        outcomes({ "pump-1": 36, "pump-2": 36 }, [
          done("pump-1"),
          { ...done("pump-2"), status: "skipped", reason: "Guard locked" },
        ]),
        ["on_time", "skipped", "late"],
      );
      assert.deepEqual(
        outcomes({ "pump-1": 32, "pump-3": 36 }, [done("pump-1")]),
        ["paused", "late", "late"],
      );
    });

    it("a route late and still open counts late per stop; cancelled because every asset is paused, its cycle is paused and out of the number", () => {
      const pm = route().tick(40);
      const late = report([facts(pm)], 40);
      assert.deepEqual(
        late.cycles.map((c) => c.outcome),
        ["late", "late", "late"],
      );
      for (const asset of ["pump-1", "pump-2", "pump-3"])
        pm.step({
          type: "asset_state",
          day: day(41),
          asset_id: asset,
          state: "out_of_service",
        });
      assert.equal(pm.state.open, null);
      const r = report([facts(pm)], 41);
      assert.deepEqual(
        r.cycles.map((c) => [c.outcome, c.still_open]),
        [
          ["paused", false],
          ["paused", false],
          ["paused", false],
        ],
      );
      assert.deepEqual([r.site.due, r.site.left_out], [0, 3]);
    });

    it("its crew is the route's default crew when the cycle fell due, not after", () => {
      const pm = route().tick(40);
      const r = report(
        [
          facts(pm, {
            versions: [
              { day: day(0), default_crew_id: "crew-day" },
              { day: day(31), default_crew_id: "crew-night" },
            ],
          }),
        ],
        40,
      );
      assert.ok(r.cycles.every((c) => c.crew?.id === "crew-day"));
      assert.deepEqual(
        r.crews.map((c) => c.crew?.id),
        ["crew-day"],
      );
    });
  });

  it("rule 3: an asset PM and a route on one asset both count against it", () => {
    const own = pumpPm().tick(25).complete(30);
    const walk = new Pm(
      "pm-0200",
      {
        kind: "route",
        time: monthly(0),
        meter: null,
        asset_ids: ["pump-1", "pump-2"],
      },
      { "pump-1": "in_service", "pump-2": "in_service" },
    )
      .tick(25)
      .complete(36, {
        checkpoints: [
          { asset_id: "pump-1", status: "done", day: day(29) },
          { asset_id: "pump-2", status: "done", day: day(36) },
        ],
      });
    const r = report([facts(own), facts(walk)], 40);
    const pump1 = r.assets.find((a) => a.asset.id === "pump-1");
    assert.equal(pump1?.due, 2);
    assert.equal(pump1?.counts.on_time, 2);
    assert.equal(r.assets.find((a) => a.asset.id === "pump-2")?.counts.late, 1);
    assert.equal(r.site.due, 3);
  });

  it("rule 4: early and late are separate and never on time; skipped and overdue are missed; paused and switched off are left out", () => {
    const pm = pumpPm().tick(25).complete(26);
    pm.tick(55).complete(70);
    pm.tick(85).step({
      type: "skip",
      day: day(86),
      reason: "Line shut for audit",
    });
    pm.step({
      type: "switch_off",
      day: day(100),
      reason: "Pump replaced by new line",
    });
    pm.tick(125);
    const r = report([facts(pm)], 125);
    assert.deepEqual(r.site.counts, {
      on_time: 0,
      early: 1,
      late: 1,
      overdue: 0,
      skipped: 1,
      paused: 0,
      switched_off: 1,
    });
    assert.equal(r.site.due, 3);
    assert.equal(r.site.left_out, 1);
    assert.equal(r.site.rate, 0);
    assert.deepEqual(r.site.shares, {
      on_time: 0,
      early: 33,
      late: 33,
      overdue: 0,
      skipped: 33,
    });
  });

  it("rule 4: a meter PM is placed on the day its cycle ended, a combined one by the trigger that governed", () => {
    const pm = new Pm(
      "pm-0300",
      {
        kind: "asset",
        time: null,
        meter: {
          interval: 1000,
          lead_share: 0.1,
          start_reading: 0,
          tolerance_share: 0.1,
        },
        asset_ids: ["filler"],
      },
      { filler: "in_service" },
      0,
    );
    pm.tick(20, 920).tick(44, 1150);
    const open = report([facts(pm)], 45);
    assert.deepEqual(outcomes(open), ["late"]);
    assert.equal(open.cycles[0]?.on, iso(45));
    assert.equal(open.cycles[0]?.due_reading, 1000);
    assert.equal(open.cycles[0]?.window_closed_on, null);

    const done = report([facts(pm.complete(46, { reading: 1160 }))], 46);
    assert.deepEqual(outcomes(done), ["late"]);
    assert.equal(done.cycles[0]?.on, iso(46));

    const both = new Pm(
      "pm-0301",
      {
        kind: "asset",
        time: monthly(0),
        meter: {
          interval: 1000,
          lead_share: 0.1,
          start_reading: 0,
          tolerance_share: 0.1,
        },
        asset_ids: ["filler"],
      },
      { filler: "in_service" },
      0,
    );
    both.tick(25, 100).complete(31, { reading: 120 });
    const timed = report([facts(both)], 40);
    assert.equal(timed.cycles[0]?.on, iso(30));
    assert.equal(timed.cycles[0]?.outcome, "on_time");
  });

  it("rule 5: the switched-off list comes from the PM's own state, one row per PM with its periods newest first", () => {
    const ops = { name: "Dana Ortiz", role: "Admin" };
    const pm = pumpPm().tick(10);
    pm.step({ type: "switch_off", day: day(10), reason: "Seal kit on order" });
    pm.step({ type: "switch_on", day: day(20) });
    pm.step({
      type: "asset_state",
      day: day(26),
      asset_id: "pump-1",
      state: "out_of_service",
    });
    pm.step({ type: "switch_off", day: day(40), reason: "Line mothballed" });
    pm.tick(100);
    const offNow = facts(pm, {
      switches: [
        {
          off: true,
          day: day(10),
          at: "2026-01-11T08:00:00Z",
          by: { name: "Lee Park", role: "Planner" },
          reason: "Seal kit on order",
          imported: false,
          copy_waiting: false,
        },
        {
          off: false,
          day: day(20),
          at: "2026-01-21T08:00:00Z",
          by: ops,
          reason: null,
          imported: false,
          copy_waiting: false,
        },
        {
          off: true,
          day: day(40),
          at: "2026-02-10T08:00:00Z",
          by: ops,
          reason: "Line mothballed",
          imported: false,
          copy_waiting: false,
        },
      ],
      switched_off: {
        day: day(40),
        at: "2026-02-10T08:00:00Z",
        by_name: "Dana Ortiz",
        reason: "Line mothballed",
        imported: false,
        copy_waiting: false,
      },
    });
    const byHum = recorded("pm-0600", "pump-2", [], {
      switches: [
        {
          off: true,
          day: day(40),
          at: "2026-02-10T08:00:00Z",
          by: { name: "system:pm", role: null },
          reason: "A replacement was approved",
          imported: false,
          copy_waiting: false,
        },
      ],
      switched_off: {
        day: day(40),
        at: "2026-02-10T08:00:00Z",
        by_name: "system:pm",
        reason: "A replacement was approved",
        imported: false,
        copy_waiting: false,
      },
    });
    assert.deepEqual(
      report([byHum], 100).switched_off.list[0]?.periods.map((p) => p.by),
      [{ name: "Hum", role: null }],
    );
    const waiting = recorded("pm-0400", "pump-2", [], {
      switched_off: {
        day: day(5),
        at: "2026-01-06T08:00:00Z",
        by_name: null,
        reason: null,
        imported: false,
        copy_waiting: true,
      },
      switches: [
        {
          off: true,
          day: day(5),
          at: "2026-01-06T08:00:00Z",
          by: null,
          reason: null,
          imported: false,
          copy_waiting: true,
        },
      ],
    });
    const imported = recorded("pm-0500", "pump-3", [[60, "switched_off"]], {
      switched_off: {
        day: day(0),
        at: "2026-01-01T00:00:00Z",
        by_name: null,
        reason: "Off in the old system",
        imported: true,
        copy_waiting: false,
      },
    });
    const r = report([offNow, waiting, imported], 100);

    assert.deepEqual(
      r.switched_off.list.map((p) => p.pm.id),
      ["pm-0101", "pm-0500"],
    );
    const [row] = r.switched_off.list;
    assert.deepEqual(
      row?.periods.map((p) => [p.from, p.to, p.reason, p.by]),
      [
        [iso(40), null, "Line mothballed", ops],
        [
          iso(10),
          iso(20),
          "Seal kit on order",
          { name: "Lee Park", role: "Planner" },
        ],
      ],
    );
    assert.ok(row?.periods[0]?.cycles.length);
    assert.ok(
      row?.periods[0]?.cycles.every(
        (c) => c.outcome === "paused" || c.outcome === "switched_off",
      ),
    );
    assert.equal(r.switched_off.list[1]?.periods[0]?.imported, true);
    assert.equal(r.switched_off.pms, 2);
    assert.equal(
      r.switched_off.cycles,
      r.switched_off.list.reduce((n, p) => n + p.cycles, 0),
    );
  });

  it("rule 5: an off period outside the range is not listed", () => {
    const pm = recorded("pm-0600", "pump-1", [], {
      switches: [
        {
          off: true,
          day: day(1),
          at: "2026-01-02T08:00:00Z",
          by: null,
          reason: "Trial",
          imported: false,
          copy_waiting: false,
        },
        {
          off: false,
          day: day(3),
          at: "2026-01-04T08:00:00Z",
          by: null,
          reason: null,
          imported: false,
          copy_waiting: false,
        },
      ],
    });
    const r = report([pm], 40, { range: { from: day(10), to: day(40) } });
    assert.deepEqual(r.switched_off.list, []);
  });

  describe("rule 6: every number, its cycles and its state", () => {
    it("an empty range gives no judgement, keeps the left-out count and the target", () => {
      const r = report(
        [
          recorded("pm-0700", "pump-1", [
            [5, "paused"],
            [6, "switched_off"],
          ]),
        ],
        10,
      );
      assert.equal(r.site.state, "no_data");
      assert.equal(r.site.rate, null);
      assert.equal(r.site.due, 0);
      assert.equal(r.site.left_out, 2);
      assert.equal(r.site.target, 95);
      assert.equal(r.site.more_on_time_needed, null);
      assert.equal(
        report([], 10, { target: null }).site.state,
        "no_target_set",
      );
    });

    it("109 of 120 due at a 95% target needs 5 more on time", () => {
      const cycles: [number, PmCycleOutcome][] = Array.from(
        { length: 120 },
        (_, i) => [i % 60, i < 109 ? "on_time" : "late"],
      );
      const r = report([recorded("pm-0800", "pump-1", cycles)], 60);
      assert.equal(r.site.due, 120);
      assert.equal(r.site.counts.on_time, 109);
      assert.equal(r.site.rate, 91);
      assert.equal(r.site.state, "below_target");
      assert.equal(r.site.more_on_time_needed, 5);
      assert.equal(
        report([recorded("pm-0800", "pump-1", cycles)], 60, { target: 91 }).site
          .state,
        "on_target",
      );
    });

    it("shares round on their own, halves up, no decimals", () => {
      assert.equal(pmComplianceShare(1, 8), 13);
      assert.equal(pmComplianceShare(5, 8), 63);
      assert.equal(pmComplianceShare(1, 3), 33);
      assert.equal(pmComplianceShare(2, 3), 67);
      assert.equal(pmComplianceShare(0, 0), null);
    });

    it("the cycles behind each number add up to it", () => {
      const pm = pumpPm().tick(25).complete(26);
      pm.tick(55).complete(70);
      pm.tick(85).step({
        type: "skip",
        day: day(86),
        reason: "Line shut for audit",
      });
      const r = report(
        [
          facts(pm),
          recorded(
            "pm-0900",
            "pump-2",
            [
              [5, "on_time"],
              [9, "paused"],
            ],
            {
              versions: [{ day: day(0), default_crew_id: null }],
            },
          ),
        ],
        100,
      );
      for (const outcome of Object.keys(r.site.counts) as PmCycleOutcome[]) {
        assert.equal(
          pmComplianceCycles(r, { outcome }).length,
          r.site.counts[outcome],
          outcome,
        );
        for (const c of r.crews)
          assert.equal(
            pmComplianceCycles(r, { outcome, crew: c.crew?.id ?? null }).length,
            c.counts[outcome],
          );
        for (const a of r.assets)
          assert.equal(
            pmComplianceCycles(r, { outcome, asset: a.asset.id }).length,
            a.counts[outcome],
          );
      }
    });
  });

  it("crews and assets list lowest rate first, nothing due last, ties by name then id, No crew a row of its own", () => {
    const crewed = (
      id: string,
      assetId: string,
      crew: string | null,
      cycles: [number, PmCycleOutcome][],
    ) =>
      recorded(id, assetId, cycles, {
        versions: [{ day: day(0), default_crew_id: crew }],
      });
    const r = report(
      [
        crewed("pm-1", "pump-1", "crew-night", [
          [5, "on_time"],
          [6, "late"],
        ]),
        crewed("pm-2", "pump-2", "crew-day", [
          [5, "on_time"],
          [6, "skipped"],
        ]),
        crewed("pm-3", "pump-3", null, [[5, "on_time"]]),
        crewed("pm-4", "filler", null, [[7, "paused"]]),
      ],
      10,
      { crews: [...CREWS, { id: "crew-z", name: "Day crew" }] },
    );
    assert.deepEqual(
      r.crews.map((c) => [c.crew?.name ?? null, c.rate]),
      [
        ["Day crew", 50],
        ["Night crew", 50],
        [null, 100],
      ],
    );
    assert.deepEqual(
      r.assets.map((a) => [a.asset.id, a.rate]),
      [
        ["pump-1", 50],
        ["pump-2", 50],
        ["pump-3", 100],
        ["filler", null],
      ],
    );
  });

  it("range: the last 30 days by default, 7, 30 or 90, or from and to, never past today", () => {
    const today = pmDay("2026-12-14");
    assert.deepEqual(pmComplianceRange({}, today), {
      from: pmDay("2026-11-15"),
      to: today,
    });
    assert.deepEqual(pmComplianceRange({ days: "7" }, today), {
      from: pmDay("2026-12-08"),
      to: today,
    });
    assert.deepEqual(
      pmComplianceRange({ from: "2026-12-14", to: "2026-12-14" }, today),
      { from: today, to: today },
    );
    assert.deepEqual(pmComplianceRange({ days: "14" }, today), {
      field: "days",
      problem: "not_allowed",
    });
    assert.deepEqual(
      pmComplianceRange({ days: "7", from: "2026-12-01" }, today),
      { field: "days", problem: "two_ranges" },
    );
    assert.deepEqual(pmComplianceRange({ from: "2026-12-01" }, today), {
      field: "to",
      problem: "missing",
    });
    assert.deepEqual(
      pmComplianceRange({ from: "2026-02-30", to: "2026-12-01" }, today),
      { field: "from", problem: "not_a_date" },
    );
    assert.deepEqual(
      pmComplianceRange({ from: "2026-12-01", to: "2026-12-15" }, today),
      { field: "to", problem: "after_today" },
    );
    assert.deepEqual(
      pmComplianceRange({ from: "2026-12-10", to: "2026-12-01" }, today),
      { field: "from", problem: "after_to" },
    );
  });

  it("range edges: a cycle on the first or last day is in, a day either side is out", () => {
    const pm = recorded("pm-1000", "pump-1", [
      [9, "late"],
      [10, "on_time"],
      [20, "on_time"],
      [21, "late"],
    ]);
    const r = report([pm], 30, { range: { from: day(10), to: day(20) } });
    assert.deepEqual(
      r.cycles.map((c) => c.on),
      [iso(20), iso(10)],
    );
    assert.equal(r.site.rate, 100);
  });

  it("target: a whole percent from 1 to 100, or null to clear it", () => {
    for (const ok of [1, 100, null])
      assert.equal(pmComplianceTargetProblem(ok), null, String(ok));
    assert.equal(pmComplianceTargetProblem(0), "out_of_range");
    assert.equal(pmComplianceTargetProblem(101), "out_of_range");
    assert.equal(pmComplianceTargetProblem(1.5), "not_whole_percent");
    assert.equal(pmComplianceTargetProblem("95"), "not_whole_percent");
    assert.equal(pmComplianceTargetProblem(undefined), "not_whole_percent");
  });
});
