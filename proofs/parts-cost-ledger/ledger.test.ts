import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  availableInBin,
  cancelKit,
  checkInvariants,
  createPartLedger,
  cycleCount,
  ensureWorkOrder,
  holeQty,
  issueFromKit,
  issuePart,
  moveReservation,
  pickKit,
  receiveStock,
  reservedInBin,
  reservePart,
  returnPart,
  reviewLateEntry,
  setWorkOrderStatus,
  siteTotalStock,
  stockValueCents,
} from "./ledger.ts";
import type { PartLedgerState } from "./types.ts";

function assertClean(state: PartLedgerState, label = ""): void {
  const report = checkInvariants(state);
  assert.equal(
    report.ok,
    true,
    `${label ? `${label}: ` : ""}${report.violations.join("; ")}`,
  );
}

describe("Parts rules 4 & 9: moving average, below zero, and returns", () => {
  it("judges below zero for the site as a whole across multiple bins", () => {
    let s = createPartLedger({ partId: "BEAR-6205", binIds: ["BIN-A", "BIN-B"] });
    assertClean(s, "init");

    s = receiveStock(s, { binId: "BIN-A", qty: 5, unitPriceCents: 1000, happenedAt: 1 });
    assertClean(s, "receive BIN-A");

    s = issuePart(s, { issueId: "iss-1", binId: "BIN-B", qty: 2, happenedAt: 2 });
    assert.equal(s.bins["BIN-B"].onHand, -2);
    assert.equal(s.flaggedForCount, true);
    assert.equal(siteTotalStock(s), 3);
    assert.equal(holeQty(s), 0);
    assertClean(s, "issue BIN-B while site positive");

    s = receiveStock(s, { binId: "BIN-B", qty: 2, unitPriceCents: 2000, happenedAt: 3 });
    assert.equal(s.averageCostCents, 1400);
    assert.equal(s.costVarianceCents, 0);
    assertClean(s, "receive BIN-B normal average");

    s = issuePart(s, { issueId: "iss-2", binId: "BIN-A", qty: 6, happenedAt: 4 });
    assert.equal(siteTotalStock(s), -1);
    assert.equal(holeQty(s), 1);
    assert.equal(stockValueCents(s), -1400);
    assertClean(s, "cross zero");

    s = receiveStock(s, { binId: "BIN-A", qty: 3, unitPriceCents: 2000, happenedAt: 5 });
    assert.equal(siteTotalStock(s), 2);
    assert.equal(s.averageCostCents, 2000);
    assert.equal(s.costVarianceCents, 600);
    assert.equal(s.issues["iss-2"].totalCostCents, 8400);
    assertClean(s, "fill hole and cross back positive");
  });

  it("handles never-received parts with preferred vendor price or zero + no-cost flag", () => {
    let s1 = createPartLedger({
      partId: "BELT-A42",
      binIds: ["BIN-A"],
      preferredVendorLastPriceCents: 1250,
    });
    assert.equal(s1.averageCostCents, 1250);
    assert.equal(s1.noCostFlag, false);
    s1 = issuePart(s1, { issueId: "iss-v1", binId: "BIN-A", qty: 2, happenedAt: 1 });
    assert.equal(s1.issues["iss-v1"].totalCostCents, 2500);
    assertClean(s1, "vendor fallback issue");

    let s2 = createPartLedger({ partId: "SEAL-9", binIds: ["BIN-A"] });
    assert.equal(s2.averageCostCents, 0);
    assert.equal(s2.noCostFlag, true);
    s2 = issuePart(s2, { issueId: "iss-nc1", binId: "BIN-A", qty: 2, happenedAt: 1 });
    assert.equal(s2.issues["iss-nc1"].totalCostCents, 0);
    assert.equal(s2.issues["iss-nc1"].noCost, true);
    assertClean(s2, "no-cost issue");

    s2 = receiveStock(s2, { binId: "BIN-A", qty: 3, unitPriceCents: 1500, happenedAt: 2 });
    assert.equal(s2.noCostFlag, false);
    assert.equal(s2.averageCostCents, 1500);
    assert.equal(s2.costVarianceCents, 3000);
    assert.equal(s2.issues["iss-nc1"].totalCostCents, 0);
    assertClean(s2, "first receipt after no-cost");
  });

  it("fills below-zero hole FIFO across partial receipts with negative stock value = -sum(hole costs)", () => {
    let s = createPartLedger({
      partId: "FILTER-1",
      binIds: ["BIN-A"],
      preferredVendorLastPriceCents: 1000,
    });
    s = issuePart(s, { issueId: "iss-1", binId: "BIN-A", qty: 5, happenedAt: 1 });
    assert.equal(stockValueCents(s), -5000);
    assertClean(s, "issue 5");

    // Partial receipt 2 @ $15 -> fills 2 @ $10 (var +$10), sets avg = $15, remaining 3 @ $10 = -$30
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 1500, happenedAt: 2 });
    assert.equal(s.averageCostCents, 1500);
    assert.equal(s.costVarianceCents, 1000);
    assert.equal(stockValueCents(s), -3000);
    assertClean(s, "partial fill 2 @ $15");

    s = issuePart(s, { issueId: "iss-2", binId: "BIN-A", qty: 1, happenedAt: 3 });
    assert.equal(s.issues["iss-2"].totalCostCents, 1500);
    assert.equal(stockValueCents(s), -4500);
    assertClean(s, "issue 1 @ $15");

    s = receiveStock(s, { binId: "BIN-A", qty: 4, unitPriceCents: 2000, happenedAt: 4 });
    assert.equal(siteTotalStock(s), 0);
    assert.equal(s.averageCostCents, 2000);
    assert.equal(s.costVarianceCents, 4500);
    assertClean(s, "full fill FIFO");
  });

  it("treats returns as receipts at their original issue cost, including while below zero", () => {
    let s = createPartLedger({ partId: "VALVE-2", binIds: ["BIN-A"] });
    s = receiveStock(s, { binId: "BIN-A", qty: 1, unitPriceCents: 1000, happenedAt: 1 });
    s = issuePart(s, { issueId: "iss-10", binId: "BIN-A", qty: 1, happenedAt: 2 });
    s = receiveStock(s, { binId: "BIN-A", qty: 1, unitPriceCents: 2000, happenedAt: 3 });
    s = issuePart(s, { issueId: "iss-20", binId: "BIN-A", qty: 2, happenedAt: 4 });
    assert.equal(siteTotalStock(s), -1);
    assertClean(s, "below zero before return");

    s = returnPart(s, { issueId: "iss-10", binId: "BIN-A", qty: 1, happenedAt: 5 });
    assert.equal(siteTotalStock(s), 0);
    assert.equal(s.averageCostCents, 1000);
    assert.equal(s.costVarianceCents, -1000);
    assertClean(s, "return while below zero");
  });

  it("Proof fix (Parts rule 9): return of a no-cost issue goes back at current avg and never resets avg to 0", () => {
    let s = createPartLedger({ partId: "NC-RET-1", binIds: ["BIN-A"] });
    s = issuePart(s, { issueId: "nc", binId: "BIN-A", qty: 1, happenedAt: 1 });
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 2000, happenedAt: 2 });
    s = issuePart(s, { issueId: "paid", binId: "BIN-A", qty: 1, happenedAt: 3 });
    assert.equal(s.averageCostCents, 2000);
    assert.equal(s.costVarianceCents, 2000);
    assert.equal(s.chargesCents, 2000);

    // Return the $0 "no cost" issue while onHand = 0 -> enters at $20, avg stays $20,
    // and variance offset reverses the earlier $20 hole variance (keeping WO charge at $0).
    s = returnPart(s, { issueId: "nc", binId: "BIN-A", qty: 1, happenedAt: 4 });
    assert.equal(s.averageCostCents, 2000);
    assert.equal(stockValueCents(s), 2000);
    assert.equal(s.chargesCents, 2000);
    assert.equal(s.costVarianceCents, 0);
    assertClean(s, "no-cost return at current avg");
  });
});

describe("Parts rules 2 & 5: reservations, kitting, and exclusivity", () => {
  it("never double-kits a unit; sheds newest unpicked reservation first; picked kits keep parts", () => {
    let s = createPartLedger({ partId: "PUMP-KIT", binIds: ["BIN-A"], hasStorekeeper: true });
    s = receiveStock(s, { binId: "BIN-A", qty: 5, unitPriceCents: 5000, happenedAt: 1 });

    s = reservePart(s, { reservationId: "r1", workOrderId: "WO-1", binId: "BIN-A", qty: 3 });
    s = reservePart(s, { reservationId: "r2", workOrderId: "WO-2", binId: "BIN-A", qty: 2 });
    s = reservePart(s, { reservationId: "r3", workOrderId: "WO-3", binId: "BIN-A", qty: 2 });
    assert.equal(availableInBin(s, "BIN-A"), 0);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.shortageQty, 2);
    assertClean(s, "initial reservations");

    s = pickKit(s, { workOrderId: "WO-1", happenedAt: 2 });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.bins["BIN-A"].onHand, 2);
    assertClean(s, "after pick WO-1");

    s = issuePart(s, { issueId: "floor-1", binId: "BIN-A", qty: 2, happenedAt: 3 });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.reservations.find((r) => r.id === "r1")?.pickedQty, 3);
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 0);
    assert.equal(s.reservations.find((r) => r.id === "r2")?.shortageQty, 2);
    assert.equal(s.workOrders["WO-2"].partsKittedReady, false);
    assertClean(s, "after floor issue");

    s = receiveStock(s, { binId: "BIN-A", qty: 3, unitPriceCents: 5200, happenedAt: 4 });
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 2);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.reservedQty, 1);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.shortageQty, 1);
    assertClean(s, "FIFO refill");

    s = moveReservation(s, {
      fromReservationId: "r2",
      toReservationId: "r4",
      toWorkOrderId: "WO-3",
      qty: 1,
    });
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 1);
    assertClean(s, "move reservation");

    s = issueFromKit(s, { issueId: "kit-iss-1", workOrderId: "WO-1", happenedAt: 5 });
    assertClean(s, "issue from kit");

    s = cancelKit(s, { workOrderId: "WO-3", happenedAt: 6 });
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 2);
    assertClean(s, "cancel kit");
  });

  it("supports sites without a storekeeper (ready when fully reserved, Not ready on stock drop)", () => {
    let s = createPartLedger({ partId: "FUSE-10A", binIds: ["BIN-A"], hasStorekeeper: false });
    s = receiveStock(s, { binId: "BIN-A", qty: 4, unitPriceCents: 300, happenedAt: 1 });
    s = reservePart(s, { reservationId: "r1", workOrderId: "WO-1", binId: "BIN-A", qty: 2 });
    s = reservePart(s, { reservationId: "r2", workOrderId: "WO-2", binId: "BIN-A", qty: 2 });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.workOrders["WO-2"].partsKittedReady, true);

    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 3,
      countedAt: 2,
      reason: "shelf count",
      counterName: "Dana",
    });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.workOrders["WO-2"].partsKittedReady, false);
    assert.equal(reservedInBin(s, "BIN-A"), 3);
    assertClean(s, "no-storekeeper drop");
  });
});

describe("Proof fixes: Parts rule 10 (counts clear holes) & Work order rule 18 (arrival avg + pending charges)", () => {
  it("Parts rule 10: positive count lifting part from below zero to zero or above clears the hole", () => {
    let s = createPartLedger({
      partId: "COUNT-HOLE",
      binIds: ["BIN-A"],
      preferredVendorLastPriceCents: 1000,
    });
    s = issuePart(s, { issueId: "i1", binId: "BIN-A", qty: 2, happenedAt: 1 });
    s = receiveStock(s, { binId: "BIN-A", qty: 1, unitPriceCents: 1500, happenedAt: 2 });
    assert.equal(siteTotalStock(s), -1);
    assert.equal(holeQty(s), 1);
    assertClean(s, "partial hole before count");

    // Count finds 3 on the shelf (delta = +4) -> clears the hole completely
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 3,
      countedAt: 3,
      reason: "found unreceived stock",
      counterName: "Alex",
    });
    assert.equal(siteTotalStock(s), 3);
    assert.equal(holeQty(s), 0);
    assert.equal(stockValueCents(s), 4500);
    assertClean(s, "positive count cleared hole to +3");

    // Also test lifting from -2 to exactly 0
    s = issuePart(s, { issueId: "i2", binId: "BIN-A", qty: 5, happenedAt: 4 });
    assert.equal(siteTotalStock(s), -2);
    assert.equal(holeQty(s), 2);
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 0,
      countedAt: 5,
      reason: "shelf empty",
      counterName: "Alex",
    });
    assert.equal(siteTotalStock(s), 0);
    assert.equal(holeQty(s), 0);
    assertClean(s, "positive count cleared hole to 0");
  });

  it("WO rule 18 + Parts rule 9: late pre-count issue uses arrival avg, offsets count variance, and holds pendingCharges separately", () => {
    let shelfBinA = 0;
    let s = createPartLedger({ partId: "GASKET-7", binIds: ["BIN-A"] });
    s = ensureWorkOrder(s, "WO-10", "Open");

    // t=1: Receive 10 @ $10 (shelf = 10)
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    shelfBinA += 10;

    // t=2: Tech takes 2 offline from BIN-A (shelf = 8)
    shelfBinA -= 2;

    // t=3: Storekeeper counts BIN-A = 8 -> countVariance = +$20
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: shelfBinA,
      countedAt: 3,
      reason: "weekly cycle count",
      counterName: "Sam",
    });
    assert.equal(s.countVarianceCents, 2000);
    assertClean(s, "after count");

    // t=4: Receipt of 2 @ $20 changes avg from $10 to $12 (8*$10 + 2*$20 = $120 / 10 = $12)
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 2000, happenedAt: 4 });
    shelfBinA += 2;
    assert.equal(s.averageCostCents, 1200);
    assertClean(s, "after intervening receipt");

    // t=5: WO-10 Closed, then tech's t=2 offline issue arrives late
    s = setWorkOrderStatus(s, "WO-10", "Closed");
    s = issuePart(s, {
      issueId: "late-iss-1",
      binId: "BIN-A",
      qty: 2,
      workOrderId: "WO-10",
      happenedAt: 2,
      arrivedAt: 5,
    });
    assert.equal(s.bins["BIN-A"].onHand, shelfBinA); // 10 === 10
    assert.equal(s.issues["late-iss-1"].totalCostCents, 2400); // arrival avg $12 * 2
    assert.equal(s.chargesCents, 0); // NOT yet in accepted charges
    assert.equal(s.pendingChargesCents, 2400); // held in pendingCharges
    assert.equal(s.countVarianceCents, -400); // +$20 - $24 = -$4
    assertClean(s, "late pre-count issue pending across price change");

    // t=6: Supervisor accepts -> moves from pendingCharges to charges; recorded as reopen
    s = reviewLateEntry(s, { lateEntryId: s.lateEntries[0].id, decision: "accept" });
    assert.equal(s.chargesCents, 2400);
    assert.equal(s.pendingChargesCents, 0);
    assert.equal(s.lateEntries[0].reopenedClosedWo, true);
    assertClean(s, "late pre-count issue accepted");
  });

  it("WO rule 18: non-late offline issue dated before a count also keeps onHand unchanged and offsets count variance", () => {
    let s = createPartLedger({ partId: "SEAL-OPEN", binIds: ["BIN-A"] });
    s = ensureWorkOrder(s, "WO-OPEN", "Open");
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 8,
      countedAt: 3,
      reason: "count",
      counterName: "Sam",
    });

    // Open WO offline issue dated at t=2 arrives at t=4 -> NOT late, goes straight to chargesCents
    s = issuePart(s, {
      issueId: "open-precount",
      binId: "BIN-A",
      qty: 2,
      workOrderId: "WO-OPEN",
      happenedAt: 2,
      arrivedAt: 4,
    });
    assert.equal(s.bins["BIN-A"].onHand, 8);
    assert.equal(s.lateEntries.length, 0);
    assert.equal(s.chargesCents, 2000);
    assert.equal(s.pendingChargesCents, 0);
    assert.equal(s.countVarianceCents, 0);
    assertClean(s, "non-late pre-count issue");
  });

  it("handles late issue on Cancelled WO and rejected late issue re-charged to cost centre", () => {
    let s = createPartLedger({ partId: "HOSE-3", binIds: ["BIN-A"] });
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1500, happenedAt: 1 });
    s = ensureWorkOrder(s, "WO-CAN", "Cancelled");

    s = issuePart(s, {
      issueId: "late-can-1",
      binId: "BIN-A",
      qty: 1,
      workOrderId: "WO-CAN",
      happenedAt: 2,
      arrivedAt: 3,
    });
    assert.equal(s.bins["BIN-A"].onHand, 9);
    assert.equal(s.chargesCents, 0);
    assert.equal(s.pendingChargesCents, 1500);
    assertClean(s, "late issue on cancelled WO pending");

    s = reviewLateEntry(s, { lateEntryId: s.lateEntries[0].id, decision: "accept" });
    assert.equal(s.workOrders["WO-CAN"].status, "Cancelled");
    assert.equal(s.chargesCents, 1500);
    assert.equal(s.pendingChargesCents, 0);
    assertClean(s, "late issue on cancelled WO accepted");

    s = issuePart(s, {
      issueId: "late-can-2",
      binId: "BIN-A",
      qty: 1,
      workOrderId: "WO-CAN",
      happenedAt: 4,
      arrivedAt: 5,
    });
    assert.throws(() =>
      reviewLateEntry(s, {
        lateEntryId: s.lateEntries[1].id,
        decision: "reject",
        reason: "wrong WO",
        rechargeTarget: "",
      }),
    );
    s = reviewLateEntry(s, {
      lateEntryId: s.lateEntries[1].id,
      decision: "reject",
      reason: "wrong WO",
      rechargeTarget: "COST-CENTRE-LINE-2",
    });
    assert.equal(s.chargesCents, 3000);
    assert.equal(s.pendingChargesCents, 0);
    assert.equal(s.lateEntries[1].status, "rejected_recharged");
    assertClean(s, "late issue rejected and recharged");
  });
});

describe("Deterministic 2,000-step multi-bin simulation under written PR #41 rules", () => {
  it("passes all 4 invariants across 2,000 mixed operations with 0 violations", () => {
    let seed = 37_20261202;
    const nextRand = (): number => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const randInt = (min: number, max: number): number =>
      min + Math.floor(nextRand() * (max - min + 1));

    const binIds = ["BIN-A", "BIN-B", "BIN-C", "BIN-D"];
    let state = createPartLedger({
      partId: "SIM-PART-01",
      binIds,
      hasStorekeeper: true,
      preferredVendorLastPriceCents: 1200,
    });

    const stats = {
      steps: 0,
      receipts: 0,
      issues: 0,
      issuesBelowZero: 0,
      returns: 0,
      cycleCounts: 0,
      positiveCountsClearingHole: 0,
      reservations: 0,
      kitsPicked: 0,
      kitsIssued: 0,
      latePreCountIssues: 0,
      latePreCountWithPriceChange: 0,
      latePreCountShelfMatches: 0,
      stepsWithPendingCharges: 0,
      reconciliationFailures: 0,
      invalidAvgCount: 0,
      doubleKittedViolations: 0,
    };

    let now = 10;
    let idCounter = 0;

    for (let step = 1; step <= 2000; step++) {
      now += 3;
      const binId = binIds[randInt(0, binIds.length - 1)];
      const roll = nextRand();

      if (roll < 0.20) {
        const qty = randInt(1, 8);
        const price = randInt(500, 4500);
        state = receiveStock(state, { binId, qty, unitPriceCents: price, happenedAt: now });
        stats.receipts++;
      } else if (roll < 0.48) {
        const qty = randInt(2, 12);
        idCounter++;
        const woId = `WO-${randInt(1, 40)}`;
        state = ensureWorkOrder(state, woId, "Open");
        state = issuePart(state, {
          issueId: `iss-${idCounter}`,
          binId,
          qty,
          workOrderId: woId,
          happenedAt: now,
        });
        stats.issues++;
        if (siteTotalStock(state) < 0) stats.issuesBelowZero++;
      } else if (roll < 0.56) {
        const returnable = Object.values(state.issues).filter(
          (i) => i.qty - i.returnedQty > 0,
        );
        if (returnable.length > 0) {
          const picked = returnable[randInt(0, returnable.length - 1)];
          const qty = randInt(1, picked.qty - picked.returnedQty);
          state = returnPart(state, {
            issueId: picked.issueId,
            binId,
            qty,
            happenedAt: now,
          });
          stats.returns++;
        }
      } else if (roll < 0.70) {
        idCounter++;
        const woId = `WO-KIT-${idCounter}`;
        const qty = randInt(1, 5);
        state = reservePart(state, {
          reservationId: `res-${idCounter}`,
          workOrderId: woId,
          binId,
          qty,
        });
        stats.reservations++;
      } else if (roll < 0.78) {
        const pickableWos = Object.keys(state.workOrders).filter((woId) => {
          const rs = state.reservations.filter((r) => r.workOrderId === woId);
          return rs.length > 0 && rs.every((r) => r.shortageQty === 0 && r.reservedQty > 0);
        });
        const pickedWos = Object.keys(state.workOrders).filter((woId) =>
          state.reservations.some((r) => r.workOrderId === woId && r.pickedQty > 0),
        );
        if (pickableWos.length > 0 && (pickedWos.length === 0 || nextRand() < 0.5)) {
          const woId = pickableWos[randInt(0, pickableWos.length - 1)];
          state = pickKit(state, { workOrderId: woId, happenedAt: now });
          stats.kitsPicked++;
        } else if (pickedWos.length > 0) {
          idCounter++;
          const woId = pickedWos[randInt(0, pickedWos.length - 1)];
          state = issueFromKit(state, {
            issueId: `kit-iss-${idCounter}`,
            workOrderId: woId,
            happenedAt: now,
          });
          stats.kitsIssued++;
        }
      } else if (roll < 0.88) {
        const wasNegative = siteTotalStock(state) < 0;
        const countedQty = wasNegative ? randInt(10, 25) : randInt(0, 15);
        state = cycleCount(state, {
          binId,
          countedQty,
          countedAt: now,
          reason: "scheduled cycle count",
          counterName: "SimCounter",
        });
        stats.cycleCounts++;
        if (wasNegative && siteTotalStock(state) >= 0 && holeQty(state) === 0) {
          stats.positiveCountsClearingHole++;
        }
      } else {
        // Late offline issue dated BEFORE a count, optionally with a price-changing receipt in between
        const currentBin = state.bins[binId];
        const physicalShelf = Math.max(0, currentBin.onHand);
        const offlineQty = randInt(1, 3);
        const happenedAt = now - 2;
        const shelfAfterOfflineTake = Math.max(0, physicalShelf - offlineQty);

        state = cycleCount(state, {
          binId,
          countedQty: shelfAfterOfflineTake,
          countedAt: now - 1,
          reason: "post-offline shelf count",
          counterName: "SimCounter",
        });
        stats.cycleCounts++;

        let expectedShelf = shelfAfterOfflineTake;
        if (nextRand() < 0.5) {
          const recvQty = randInt(1, 4);
          const recvPrice = randInt(600, 4200);
          state = receiveStock(state, {
            binId,
            qty: recvQty,
            unitPriceCents: recvPrice,
            happenedAt: now,
          });
          expectedShelf += recvQty;
          stats.receipts++;
          stats.latePreCountWithPriceChange++;
        }

        idCounter++;
        const woId = `WO-LATE-${idCounter}`;
        state = ensureWorkOrder(state, woId, "Closed");
        state = issuePart(state, {
          issueId: `late-iss-${idCounter}`,
          binId,
          qty: offlineQty,
          workOrderId: woId,
          happenedAt,
          arrivedAt: now + 1,
        });
        stats.latePreCountIssues++;
        if (state.bins[binId].onHand === expectedShelf) {
          stats.latePreCountShelfMatches++;
        }

        // Review only half immediately so pendingCharges stays non-zero across subsequent steps
        if (nextRand() < 0.5) {
          const pending = state.lateEntries.find((e) => e.status === "pending");
          if (pending) {
            if (nextRand() < 0.5) {
              state = reviewLateEntry(state, { lateEntryId: pending.id, decision: "accept" });
            } else {
              state = reviewLateEntry(state, {
                lateEntryId: pending.id,
                decision: "reject",
                reason: "charged to line cost centre",
                rechargeTarget: "CC-LINE-1",
              });
            }
          }
        }
      }

      if (state.pendingChargesCents !== 0) {
        stats.stepsWithPendingCharges++;
      }

      stats.steps++;
      const inv = checkInvariants(state);
      if (inv.reconciliationDiffCents !== 0) stats.reconciliationFailures++;
      if (!Number.isFinite(inv.averageCostCents) || inv.averageCostCents < 0) {
        stats.invalidAvgCount++;
      }
      if (inv.doubleKittedUnits > 0 || inv.overReservedUnits > 0) {
        stats.doubleKittedViolations++;
      }
      assert.equal(inv.ok, true, `Step ${step}: ${inv.violations.join("; ")}`);
    }

    console.log("PROOF #37 SIMULATION SUMMARY:", JSON.stringify(stats));

    assert.equal(stats.steps, 2000);
    assert.equal(stats.reconciliationFailures, 0);
    assert.equal(stats.invalidAvgCount, 0);
    assert.equal(stats.doubleKittedViolations, 0);
    assert.equal(stats.latePreCountShelfMatches, stats.latePreCountIssues);
    assert.ok(stats.latePreCountIssues > 50, "expected >50 late pre-count issue checks");
    assert.ok(
      stats.latePreCountWithPriceChange > 25,
      "expected >25 late pre-count issues across price-changing receipts",
    );
    assert.ok(stats.issuesBelowZero > 50, "expected >50 below-zero issue steps");
    assert.ok(
      stats.positiveCountsClearingHole > 5,
      "expected >5 positive counts clearing below-zero holes",
    );
    assert.ok(
      stats.stepsWithPendingCharges > 100,
      "expected >100 steps checked with non-zero pendingCharges",
    );
  });
});
