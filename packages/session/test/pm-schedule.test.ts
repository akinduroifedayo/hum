import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmAssetState,
  type PmCycleRecord,
  type PmEffect,
  type PmEvent,
  type PmPlan,
  PmScheduleError,
  type PmState,
  pmCompliance,
  pmDay,
  pmIsoDay,
  pmPlanError,
  samePmWeek,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";

// The PM scheduling engine (#516), against PM rules 1 to 9 and WO rule 1.
// Ported from proofs/pm-scheduling/test/rules.test.ts (the proof's reading
// flag tests go to #517 with PM rule 10's wording), plus Switched off and the
// cancellation causes. Northgate Bottling's plant: pumps, a compressor, a
// boiler and a press line.

/** One site's PMs: each keeps its own state; asset changes reach every PM on that asset. */
class Plant {
  assets: Record<string, PmAssetState> = {};
  readings: Record<string, number> = {};
  pms = new Map<string, PmState>();
  records = new Map<string, PmCycleRecord[]>();
  effects = new Map<string, PmEffect[]>();
  day = 0;

  asset(id: string, reading?: number) {
    this.assets[id] = "in_service";
    if (reading !== undefined) this.readings[id] = reading;
  }

  add(id: string, plan: Omit<PmPlan, "mode"> & { mode?: PmPlan["mode"] }) {
    const full: PmPlan = { mode: "fixed", ...plan };
    const reading = full.meter
      ? (this.readings[full.asset_ids[0] as string] ?? null)
      : null;
    const step = startPm(full, {
      day: this.day,
      reading,
      assets: this.assets,
    });
    this.pms.set(id, step.state);
    this.records.set(id, [...step.records]);
    this.effects.set(id, [...step.effects]);
    return step;
  }

  step(id: string, event: PmEvent) {
    const step = stepPm(this.pm(id), event);
    this.pms.set(id, step.state);
    this.records.get(id)?.push(...step.records);
    this.effects.get(id)?.push(...step.effects);
    return step;
  }

  pm(id: string): PmState {
    const pm = this.pms.get(id);
    assert.ok(pm, id);
    return pm;
  }

  tick(day: number) {
    this.day = day;
    for (const id of this.pms.keys()) this.step(id, { type: "advance", day });
  }

  read(assetId: string, day: number, value: number) {
    this.day = day;
    this.readings[assetId] = value;
    for (const [id, pm] of this.pms)
      if (pm.plan.meter && pm.plan.asset_ids[0] === assetId)
        this.step(id, { type: "advance", day, reading: value });
  }

  setAsset(assetId: string, state: PmAssetState, day: number) {
    this.day = day;
    this.assets[assetId] = state;
    for (const [id, pm] of this.pms)
      if (pm.plan.asset_ids.includes(assetId))
        this.step(id, { type: "asset_state", day, asset_id: assetId, state });
  }

  last(id: string): PmCycleRecord {
    const r = this.records.get(id)?.at(-1);
    assert.ok(r, `no cycle ended on ${id}`);
    return r;
  }
}

const monthly = (start_day: number, lead_days = 5) => ({
  interval_days: 30,
  lead_days,
  start_day,
  tolerance_share: 0.1,
});

const meter = (interval: number, start_reading: number) => ({
  interval,
  lead_share: 0.1,
  start_reading,
  tolerance_share: 0.1,
});

const throwsCode = (fn: () => unknown, code: string) =>
  assert.throws(
    fn,
    (e: unknown) => e instanceof PmScheduleError && e.code === code,
  );

describe("PM scheduling rules (#516, ported from the proof)", () => {
  it("PM rule 1: a route is scored per checkpoint; paused left out, Retired drops off, all paused cancels as paused", () => {
    const p = new Plant();
    for (const id of ["pump-1", "pump-2", "pump-3"]) p.asset(id);
    p.add("row", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1", "pump-2", "pump-3"],
    });

    p.tick(25);
    assert.equal(p.pm("row").open?.cycle, 1);
    p.setAsset("pump-2", "out_of_service", 27);

    throwsCode(
      () =>
        p.step("row", {
          type: "complete",
          day: 30,
          checkpoints: [
            { asset_id: "pump-1", status: "done" },
            { asset_id: "pump-3", status: "skipped" },
          ],
        }),
      "reason_required",
    );
    throwsCode(
      () =>
        p.step("row", {
          type: "complete",
          day: 30,
          checkpoints: [{ asset_id: "pump-1", status: "done" }],
        }),
      "checkpoint_undecided",
    );
    p.step("row", {
      type: "complete",
      day: 30,
      checkpoints: [
        { asset_id: "pump-1", status: "done" },
        { asset_id: "pump-3", status: "skipped", reason: "Guard locked" },
      ],
    });
    const c1 = p.last("row");
    assert.equal(c1.outcome, "on_time");
    assert.deepEqual(
      c1.checkpoints.map((cp) => [cp.asset_id, cp.outcome]),
      [
        ["pump-1", "on_time"],
        ["pump-2", "paused"],
        ["pump-3", "skipped"],
      ],
    );
    assert.equal(pmCompliance(p.records.get("row") ?? []).rate, 0.5);

    p.tick(55);
    const wo2 = p.pm("row").open;
    assert.equal(wo2?.due_day, 60);
    p.setAsset("pump-3", "retired", 56);
    assert.deepEqual(p.pm("row").open?.checkpoints, ["pump-1", "pump-2"]);

    p.setAsset("pump-1", "out_of_service", 57);
    assert.equal(p.pm("row").open, null);
    assert.deepEqual(p.effects.get("row")?.at(-1), {
      type: "cancel_work_order",
      cycle: wo2?.cycle,
      cause: "route_paused",
      reason: null,
    });
    assert.equal(p.last("row").outcome, "paused");
    assert.equal(p.pm("row").time_due, 90);
  });

  it("PM rule 3: whichever comes first, tie to time; a fixed meter-only PM never falls behind", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });

    p.read("compressor-1", 60, 450);
    assert.ok(p.pm("service").open);
    p.step("service", { type: "complete", day: 60 });
    const c1 = p.last("service");
    assert.equal(c1.governing, "meter"); // 450 of 500 is 90%, day 60 of 90 is 67%
    assert.equal(c1.outcome, "on_time");
    assert.equal(p.pm("service").meter_due, 1000);
    assert.equal(p.pm("service").time_due, 150);

    p.tick(141);
    assert.ok(p.pm("service").open);
    p.read("compressor-1", 150, 1000);
    p.step("service", { type: "complete", day: 150 });
    assert.equal(p.last("service").governing, "time"); // 100% and 100%
    assert.equal(p.pm("service").time_due, 240);
    assert.equal(p.pm("service").meter_due, 1500);

    // A 500-cycle PM completed at 1,100 is next due at 1,500.
    p.asset("press-2", 0);
    p.add("cycles", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["press-2"],
    });
    p.read("press-2", 180, 450);
    p.read("press-2", 210, 1100);
    p.step("cycles", { type: "complete", day: 210 });
    assert.equal(p.pm("cycles").meter_due, 1500);
  });

  it("PM rule 4: a time lead must be shorter than the interval; a meter lead is a share, with no forecast", () => {
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: monthly(0, 30),
        meter: null,
        asset_ids: ["fan-1"],
      }),
      "time_lead_not_shorter",
    );
    const p = new Plant();
    p.asset("fan-1", 0);
    throwsCode(
      () =>
        p.add("bad", {
          kind: "asset",
          time: monthly(0, 30),
          meter: null,
          asset_ids: ["fan-1"],
        }),
      "time_lead_not_shorter",
    );
    p.add("units", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["fan-1"],
    });
    p.read("fan-1", 5, 449);
    assert.equal(p.pm("units").open, null);
    p.read("fan-1", 6, 450);
    assert.equal(p.pm("units").open?.due_reading, 500);
  });

  it("PM rules 5 and 6: one open work order, Complete doesn't hold up the next, fixed catch-up, same-week grouping", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });

    p.tick(95);
    const creates = p.effects
      .get("monthly")
      ?.filter((e) => e.type === "create_work_order");
    assert.equal(creates?.length, 1);
    assert.deepEqual(
      p.records
        .get("monthly")
        ?.filter((r) => r.outcome === "overdue")
        .map((r) => r.due_day),
      [60, 90],
    );

    p.step("monthly", { type: "complete", day: 116 });
    assert.equal(p.last("monthly").outcome, "late");
    // The next work order is for the next due point still ahead, made at once.
    assert.equal(p.pm("monthly").open?.due_day, 120);

    p.add("weekly", {
      kind: "asset",
      time: {
        interval_days: 10,
        lead_days: 3,
        start_day: 112,
        tolerance_share: 0.1,
      },
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(119);
    const open = [p.pm("monthly").open, p.pm("weekly").open].filter(
      (o) => o !== null,
    );
    assert.deepEqual(
      samePmWeek(open, 119).map((g) => g.map((o) => o.due_day)),
      [[120, 122]],
    );
  });

  it("PM rules 8 and 9: a brief pause keeps floating and meter due points; Retired cancels the open work order as paused", () => {
    const p = new Plant();
    p.asset("turbine-1", 0);
    p.add("annual", {
      kind: "asset",
      mode: "floating",
      time: {
        interval_days: 365,
        lead_days: 14,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: null,
      asset_ids: ["turbine-1"],
    });
    p.add("hours", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["turbine-1"],
    });
    p.read("turbine-1", 40, 400);
    p.setAsset("turbine-1", "out_of_service", 300);
    p.setAsset("turbine-1", "in_service", 302);
    assert.equal(p.pm("annual").time_due, 365);
    assert.equal(p.pm("hours").meter_due, 500);

    p.asset("lathe-1");
    p.add("lathe", {
      kind: "asset",
      time: monthly(302),
      meter: null,
      asset_ids: ["lathe-1"],
    });
    p.tick(328);
    const cycle = p.pm("lathe").open?.cycle;
    p.setAsset("lathe-1", "retired", 329);
    assert.deepEqual(p.effects.get("lathe")?.at(-1), {
      type: "cancel_work_order",
      cycle,
      cause: "asset_retired",
      reason: null,
    });
    assert.equal(p.last("lathe").outcome, "paused");
    assert.equal(p.pm("lathe").ended, true);
    assert.equal(pmCompliance(p.records.get("lathe") ?? []).due, 0);
  });

  it("PM rule 10 (scheduling side): a reading confirmed late updates the open work order in place", () => {
    const p = new Plant();
    p.asset("motor-1", 0);
    p.add("motor", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["motor-1"],
    });
    p.read("motor-1", 20, 460);
    // Completed while a reading of 1,200 was flagged (#517 ignores it): starts at 460.
    p.step("motor", { type: "complete", day: 22 });
    assert.equal(p.pm("motor").meter_due, 960);
    p.read("motor-1", 42, 920);
    const wo2 = p.pm("motor").open;
    assert.equal(wo2?.due_reading, 960);
    const step = p.step("motor", {
      type: "completion_reading_confirmed",
      reading: 1200,
    });
    assert.equal(p.pm("motor").open?.cycle, wo2?.cycle);
    assert.equal(p.pm("motor").open?.due_reading, 1700);
    assert.deepEqual(
      step.effects.map((e) => e.type),
      ["update_work_order"],
      "never cancelled and recreated",
    );
    assert.deepEqual(step.records, [], "the finished cycle is not re-scored");
  });

  it("PM rule 10 (scheduling side): a meter rollover or replacement shifts every due point by the difference", () => {
    const p = new Plant();
    p.asset("generator-1", 9500);
    p.add("h500", {
      kind: "asset",
      time: null,
      meter: meter(500, 9500),
      asset_ids: ["generator-1"],
    });
    p.add("h1000", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(1000, 9500),
      asset_ids: ["generator-1"],
    });
    p.read("generator-1", 10, 9800);
    // Replaced at an old final reading of 9,900, new meter starting at 50.
    p.read("generator-1", 20, 9900);
    for (const id of ["h500", "h1000"])
      p.step(id, { type: "meter_shift", delta: 50 - 9900 });
    assert.equal(p.pm("h500").reading, 50);
    assert.equal(p.pm("h500").meter_due, 150); // 100 left, as before
    assert.equal(p.pm("h1000").meter_due, 650); // 600 left
    p.read("generator-1", 25, 100);
    assert.ok(p.pm("h500").open);
    assert.equal(p.pm("h1000").open, null);
  });
});

describe("skips, cancels and pauses (#516)", () => {
  it("a person cancelling the work order skips its cycle with the same reason (WO rule 1)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    const step = p.step("monthly", {
      type: "skip",
      day: 27,
      reason: "Line down for changeover",
    });
    assert.deepEqual(step.effects, [
      {
        type: "cancel_work_order",
        cycle: 1,
        cause: "person",
        reason: "Line down for changeover",
      },
    ]);
    assert.equal(step.records[0]?.outcome, "skipped");
    assert.equal(step.records[0]?.work_order, true);
    assert.equal(p.pm("monthly").time_due, 60);
    throwsCode(
      () => p.step("monthly", { type: "skip", day: 28, reason: "  " }),
      "reason_required",
    );
  });

  it("the planner skipping a paused asset's work order records paused, not missed (PM rule 9)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    p.setAsset("pump-1", "out_of_service", 27);
    assert.equal(p.pm("monthly").open?.asset_paused, true);
    p.step("monthly", {
      type: "skip",
      day: 28,
      reason: "Pump away for rebuild",
      because: "asset_not_in_service",
    });
    assert.equal(p.last("monthly").outcome, "paused");
    assert.equal(p.last("monthly").cause, "asset_paused");
    assert.equal(pmCompliance(p.records.get("monthly") ?? []).due, 0);
  });

  it("a floating skip counts from the later of the due point and the skip (PM rule 8)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.step("floating", {
      type: "skip",
      day: 10,
      reason: "Done on a breakdown",
    });
    assert.equal(p.pm("floating").time_due, 60); // from the due point, 30
    p.tick(55);
    p.step("floating", { type: "skip", day: 70, reason: "Shutdown" });
    assert.equal(p.pm("floating").time_due, 100); // from the skip, 70
  });

  it("a combined skip moves the governing trigger on and restarts the other from the skip", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.read("compressor-1", 30, 460); // meter 92%, time 33%
    p.step("service", { type: "skip", day: 30, reason: "Contractor visit" });
    assert.equal(p.last("service").governing, "meter");
    assert.equal(p.pm("service").meter_due, 1000);
    assert.equal(p.pm("service").time_due, 120);
  });

  it("paused wins over overdue: a due point passing during a pause is never also overdue (PM rule 9)", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(40);
    p.setAsset("boiler-1", "in_storage", 41);
    p.tick(70);
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => [r.due_day, r.outcome]),
      [[60, "paused"]],
    );
    // The older work order's own cycle is scored by what happens to it.
    p.setAsset("boiler-1", "in_service", 75);
    p.step("monthly", { type: "complete", day: 76 });
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => r.outcome),
      ["paused", "late"],
    );
    assert.equal(p.pm("monthly").time_due, 90);
  });

  it("a floating PM records nothing overdue while its work order is open (PM rule 5)", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(200);
    assert.deepEqual(p.records.get("floating"), []);
    p.step("floating", { type: "complete", day: 200 });
    assert.equal(p.last("floating").outcome, "late");
    assert.equal(p.pm("floating").time_due, 230);
  });

  it("a floating time PM with a cycle due during the pause counts a full interval from the return", () => {
    const p = new Plant();
    p.asset("chiller-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["chiller-1"],
    });
    p.setAsset("chiller-1", "out_of_service", 10);
    p.tick(50);
    assert.equal(p.last("floating").outcome, "paused");
    p.setAsset("chiller-1", "in_service", 52);
    assert.equal(p.pm("floating").time_due, 82);
  });

  it("a fixed PM resumes at its next future grid point and flags a stale last completion", () => {
    const p = new Plant();
    p.asset("chiller-1");
    p.add("fixed", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["chiller-1"],
    });
    p.tick(26);
    p.step("fixed", { type: "complete", day: 29 });
    p.setAsset("chiller-1", "out_of_service", 31);
    p.tick(100);
    p.setAsset("chiller-1", "in_service", 101);
    assert.equal(p.pm("fixed").time_due, 120);
    assert.equal(p.pm("fixed").needs_attention, true);
    assert.deepEqual(
      p.records.get("fixed")?.map((r) => r.outcome),
      ["on_time", "paused", "paused"],
    );
  });
});

describe("Switched off (#516; GLOSSARY, Ife's decision on #520)", () => {
  it("makes no work orders; its cycles are left out of compliance; switching on picks up ahead", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    throwsCode(
      () => p.step("monthly", { type: "switch_off", day: 1, reason: "" }),
      "reason_required",
    );
    p.step("monthly", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.tick(95);
    assert.deepEqual(
      p.effects.get("monthly")?.filter((e) => e.type === "create_work_order"),
      [],
    );
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => [r.due_day, r.outcome, r.cause]),
      [
        [30, "switched_off", "switched_off"],
        [60, "switched_off", "switched_off"],
        [90, "switched_off", "switched_off"],
      ],
    );
    const c = pmCompliance(p.records.get("monthly") ?? []);
    assert.equal(c.switched_off, 3);
    assert.equal(c.due, 0);
    assert.equal(c.rate, null);
    p.step("monthly", { type: "switch_on", day: 100 });
    assert.equal(p.pm("monthly").time_due, 120);
    throwsCode(
      () => p.step("monthly", { type: "switch_on", day: 101 }),
      "not_switched_off",
    );
  });

  it("a cycle due while the asset is also paused is paused: paused wins over switched off", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.step("monthly", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.setAsset("pump-1", "out_of_service", 2);
    p.tick(31);
    assert.deepEqual(
      [p.last("monthly").outcome, p.last("monthly").cause],
      ["paused", "asset_paused"],
    );
  });

  it("leaves an open work order open; its passed due points are switched off, not overdue", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    p.step("monthly", { type: "switch_off", day: 27, reason: "Under review" });
    p.tick(65);
    assert.equal(p.pm("monthly").open?.cycle, 1);
    assert.equal(p.last("monthly").outcome, "switched_off");
  });
});

describe("the engine's shape (#516)", () => {
  it("never changes the state it is given", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    const before = structuredClone(p.pm("monthly"));
    stepPm(p.pm("monthly"), { type: "advance", day: 200 });
    assert.deepEqual(p.pm("monthly"), before);
  });

  it("refuses a day behind, a meter on a route, and a PM with no trigger", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(10);
    throwsCode(
      () => p.step("monthly", { type: "advance", day: 9 }),
      "day_behind",
    );
    assert.equal(
      pmPlanError({
        kind: "route",
        mode: "fixed",
        time: monthly(0),
        meter: meter(500, 0),
        asset_ids: ["pump-1"],
      }),
      "route_meter_trigger",
    );
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: null,
        meter: null,
        asset_ids: ["pump-1"],
      }),
      "no_trigger",
    );
  });

  it("counts site days the same in every time zone", () => {
    assert.equal(pmDay("1970-01-01"), 0);
    assert.equal(pmIsoDay(pmDay("2027-03-14")), "2027-03-14");
    assert.equal(pmDay("2028-03-01") - pmDay("2028-02-28"), 2);
  });
});
