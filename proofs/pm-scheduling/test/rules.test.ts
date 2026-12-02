import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PmScheduler } from "../src/scheduler.ts";
import { RECOMMENDED_SPEC_POLICY } from "../src/types.ts";

describe("PM Rules 1-10", () => {
  it("Rule 1: route compliance is per checkpoint, paused left out, retired drops off, all-paused cancels open WO as paused", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Pump 1");
    s.addAsset("a2", "Pump 2");
    s.addAsset("a3", "Pump 3");
    s.addPm({
      kind: "route",
      id: "r1",
      name: "Pump Row",
      locationId: "loc-1",
      assetIds: ["a1", "a2", "a3"],
      scheduleMode: "fixed",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    // Pause a2 before completion, complete on time with a1 done and a3 skipped
    s.tick(25);
    const wo1 = [...s.workOrders.values()][0]!;
    assert.equal(wo1.status, "open");
    s.setAssetState("a2", "out_of_service", 27);

    // Skipping a checkpoint without a reason must fail
    assert.throws(() =>
      s.completeWorkOrder(wo1.id, 30, [
        { assetId: "a1", status: "done" },
        { assetId: "a3", status: "skipped" },
      ])
    );

    const c1 = s.completeWorkOrder(wo1.id, 30, [
      { assetId: "a1", status: "done" },
      { assetId: "a3", status: "skipped", reason: "Guard locked" },
    ]);
    assert.equal(c1.outcome, "on_time");
    assert.deepEqual(
      c1.checkpointOutcomes.map((cp) => [cp.assetId, cp.outcome]),
      [
        ["a1", "on_time"],
        ["a2", "paused"],
        ["a3", "skipped"],
      ]
    );
    // Compliance: 1 on_time / (1 on_time + 1 skipped), paused excluded = 0.5
    assert.equal(s.getCompliance({ pmId: "r1" }).rate, 0.5);

    // Next cycle opens at day 55 (due 60). Retire a3 -> drops off. Pause a1 -> all remaining paused -> cancels WO as paused.
    s.tick(55);
    const wo2Id = s.pms.get("r1")!.openWorkOrderId!;
    s.setAssetState("a3", "retired", 56);
    assert.deepEqual(s.pms.get("r1")!.routeAssetIds, ["a1", "a2"]);

    s.setAssetState("a1", "out_of_service", 57);
    const wo2 = s.workOrders.get(wo2Id)!;
    assert.equal(wo2.status, "cancelled");
    const lastCycle = s.dueCycles[s.dueCycles.length - 1]!;
    assert.equal(lastCycle.outcome, "paused");
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 3 & 7: fixed vs floating single trigger and combined whichever-comes-first (tie goes to time)", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Compressor 1", 0);
    // Combined Fixed: 90 days or 500 hours
    s.addPm({
      kind: "asset",
      id: "pm-comb",
      name: "Compressor Service",
      assetId: "a1",
      scheduleMode: "fixed",
      time: { intervalDays: 90, leadDays: 9, startDate: 0 },
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });

    // Day 60 (66.7%), reading 450h (90%) -> meter reaches lead (450h) and creates WO
    s.tick(60);
    s.recordMeterReading("a1", 60, 450);
    const wo1Id = s.pms.get("pm-comb")!.openWorkOrderId!;
    assert.ok(wo1Id);

    // Complete at Day 60, 450h -> meter governs (90% > 66.7%), 450h is inside [450, 550] -> on_time
    const c1 = s.completeWorkOrder(wo1Id, 60);
    assert.equal(c1.governingTrigger, "meter");
    assert.equal(c1.outcome, "on_time");
    // Fixed combined: governing (meter) moves by 1 interval (start 500, due 1000);
    // other (time) restarts from completion date (start 60, due 150).
    const pm = s.pms.get("pm-comb")!;
    assert.equal(pm.active.meterStartReading, 500);
    assert.equal(pm.active.meterDueReading, 1000);
    assert.equal(pm.active.timeStartDate, 60);
    assert.equal(pm.active.timeDueDate, 150);

    // Tie test: 50% of 90d = day 105, 50% of 500h = 750h -> tie goes to time!
    // Reach lead first at day 141, complete at day 150 (100%), reading 1000 (100%) -> tie goes to time.
    s.tick(141);
    const wo2Id = pm.openWorkOrderId!;
    s.recordMeterReading("a1", 150, 1000);
    const c2 = s.completeWorkOrder(wo2Id, 150);
    assert.equal(c2.governingTrigger, "time");
    assert.equal(c2.outcome, "on_time");
    assert.equal(pm.active.timeDueDate, 240);
    assert.equal(pm.active.meterDueReading, 1500);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 4: rejects time lead time >= interval; meter lead creates at due minus share without forecast", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Fan 1", 0);

    assert.throws(() =>
      s.addPm({
        kind: "asset",
        id: "bad-lead",
        name: "Invalid Lead",
        assetId: "a1",
        time: { intervalDays: 30, leadDays: 30, startDate: 0 },
      })
    );

    s.addPm({
      kind: "asset",
      id: "m1",
      name: "500h Meter PM",
      assetId: "a1",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });

    s.recordMeterReading("a1", 5, 449);
    assert.equal(s.pms.get("m1")!.openWorkOrderId, null);
    s.recordMeterReading("a1", 6, 450);
    assert.ok(s.pms.get("m1")!.openWorkOrderId);
  });

  it("Rule 5: one open WO per PM, Complete does not block next WO, fixed catch-up records overdue once each", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Boiler 1", 0);
    s.addPm({
      kind: "asset",
      id: "f1",
      name: "30d Fixed PM",
      assetId: "a1",
      scheduleMode: "fixed",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    // WO1 created on day 25 (due 30). Leave open past day 60 and day 90!
    s.tick(95);
    assert.equal(s.workOrders.size, 1);
    const overdueCycles = s.dueCycles.filter((c) => c.outcome === "overdue");
    assert.equal(overdueCycles.length, 2); // day 60 and day 90
    assert.deepEqual(
      overdueCycles.map((c) => c.dueDate),
      [60, 90]
    );

    // Complete WO1 on day 116 (after lead day 115 for due day 120), do NOT close WO1.
    const wo1Id = s.pms.get("f1")!.openWorkOrderId!;
    const c1 = s.completeWorkOrder(wo1Id, 116);
    assert.equal(c1.outcome, "late");
    assert.equal(s.workOrders.get(wo1Id)!.status, "complete"); // still not closed!

    // Next WO for day 120 must be created immediately even though WO1 is not yet Closed.
    const wo2Id = s.pms.get("f1")!.openWorkOrderId;
    assert.ok(wo2Id);
    assert.notEqual(wo2Id, wo1Id);
    assert.equal(s.workOrders.get(wo2Id!)!.dueDate, 120);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 6: same-week PMs on one asset stay separate work orders, shown grouped", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Line 1 Motor");
    s.addPm({
      kind: "asset",
      id: "pm-a",
      name: "Grease",
      assetId: "a1",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });
    s.addPm({
      kind: "asset",
      id: "pm-b",
      name: "Belt Check",
      assetId: "a1",
      time: { intervalDays: 32, leadDays: 5, startDate: 0 },
    });

    s.tick(28);
    const grouped = s.getSameWeekGroupedWorkOrders("a1", 28);
    assert.equal(grouped.length, 2);
    assert.notEqual(grouped[0]!.id, grouped[1]!.id);
  });

  it("Rule 8 & WO Rule 1: cancelling a PM work order skips its cycle with same reason; floating skip uses max(due, skip)", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Chiller 1");
    s.addPm({
      kind: "asset",
      id: "fl-1",
      name: "Floating 30d",
      assetId: "a1",
      scheduleMode: "floating",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    s.tick(26);
    const wo1Id = s.pms.get("fl-1")!.openWorkOrderId!;
    const skipped = s.cancelWorkOrder(wo1Id, 26, "Line running nonstop");
    assert.equal(skipped.outcome, "skipped");
    assert.equal(skipped.reason, "Line running nonstop");
    assert.equal(s.workOrders.get(wo1Id)!.status, "cancelled");
    // Floating skip on day 26 (before due day 30) counts from max(30, 26) = 30 -> next due 60
    assert.equal(s.pms.get("fl-1")!.active.timeDueDate, 60);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 9: paused wins over overdue; open WO flagged & skippable as paused; resume flags stale PM", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Press 1");
    s.addPm({
      kind: "asset",
      id: "p1",
      name: "30d Fixed",
      assetId: "a1",
      scheduleMode: "fixed",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    // Complete cycle 1 on day 30
    s.tick(30);
    s.completeWorkOrder(s.pms.get("p1")!.openWorkOrderId!, 30);

    // WO2 opens day 55 (due 60). Pause asset day 58. Stay paused past day 90 (cycle 3 due).
    s.tick(58);
    const wo2Id = s.pms.get("p1")!.openWorkOrderId!;
    s.setAssetState("a1", "out_of_service", 58);
    assert.equal(s.workOrders.get(wo2Id)!.flaggedAssetPaused, true);

    s.tick(95);
    // Day 90 fell due while paused with WO2 open -> must be PAUSED, never OVERDUE!
    const day90Cycle = s.dueCycles.find((c) => c.dueDate === 90)!;
    assert.equal(day90Cycle.outcome, "paused");
    assert.equal(s.dueCycles.filter((c) => c.outcome === "overdue").length, 0);

    // Planner skips WO2 because asset is not in service -> paused, not missed
    const skippedAsPaused = s.skipCycle("p1", 96, "Asset out of service", { pausedAssetSkip: true });
    assert.equal(skippedAsPaused.outcome, "paused");

    // Resume on day 100 -> last completion was day 30 (70d ago > 30d interval) -> flagged for planner attention
    s.setAssetState("a1", "in_service", 100);
    assert.equal(s.pms.get("p1")!.resumeAttentionFlagged, true);
    assert.equal(s.pms.get("p1")!.active.timeDueDate, 120);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 10: flagged readings ignored until confirmed, new readings compared to last confirmed, forecast uses 30d window", () => {
    const s = new PmScheduler(RECOMMENDED_SPEC_POLICY, 0);
    s.addAsset("a1", "Generator 1", 100);
    s.addPm({
      kind: "asset",
      id: "m1",
      name: "500h Gen PM",
      assetId: "a1",
      scheduleMode: "floating",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 100 }, // due 600, lead 550
    });

    // Only 1 confirmed reading -> no forecast
    assert.equal(s.forecastDueDate("m1", 0).status, "no_forecast");

    // Day 10: 200h (10h/day) -> forecast due 600h is day 10 + 400/10 = day 50
    s.recordMeterReading("a1", 10, 200);
    const fc = s.forecastDueDate("m1", 10);
    assert.equal(fc.status, "forecast");
    assert.equal(fc.avgPerDay, 10);
    assert.equal(fc.forecastDay, 50);

    // Day 15: backwards reading 150 -> flagged, saved, ignored
    const rBack = s.recordMeterReading("a1", 15, 150);
    assert.equal(rBack.flagged, true);
    assert.equal(rBack.flagReason, "backwards");
    assert.equal(s.assets.get("a1")!.lastConfirmedReading, 200);

    // Day 20: 560h compared to 200h (not 150h) -> confirmed, triggers WO (lead 550h)
    const rOk = s.recordMeterReading("a1", 20, 560);
    assert.equal(rOk.flagged, false);
    const wo1Id = s.pms.get("m1")!.openWorkOrderId!;
    assert.ok(wo1Id);

    // Day 22: odd jump reading 2000h (> 1000 jump) -> flagged, ignored; complete WO1 while flagged
    const rJump = s.recordMeterReading("a1", 22, 2000);
    assert.equal(rJump.flagged, true);
    assert.equal(rJump.flagReason, "odd_jump");
    const c1 = s.completeWorkOrder(wo1Id, 22);
    assert.equal(c1.outcome, "on_time"); // 560 in [550, 650]
    assert.equal(s.pms.get("m1")!.active.meterDueReading, 1060); // 560 + 500 before confirmation

    // Day 24: confirm the 2000h reading -> corrects next cycle start to 2000 (due 2500), does NOT re-score c1
    s.confirmFlaggedReading("a1", rJump.id, 24);
    assert.equal(s.pms.get("m1")!.active.meterStartReading, 2000);
    assert.equal(s.pms.get("m1")!.active.meterDueReading, 2500);
    assert.equal(s.dueCycles[0]!.outcome, "on_time"); // unchanged!
    assert.equal(s.checkInvariants().ok, true);
  });
});
