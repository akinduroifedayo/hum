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
import { RECONCILING_POLICY, type PartLedgerState } from "./types.ts";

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

    // Receive 5 @ $10 into BIN-A
    s = receiveStock(s, { binId: "BIN-A", qty: 5, unitPriceCents: 1000, happenedAt: 1 });
    assertClean(s, "receive BIN-A");

    // Issue 2 from BIN-B (which has 0): BIN-B goes to -2, flagged for count,
    // but site total is +3 so NO below-zero hole is created.
    s = issuePart(s, { issueId: "iss-1", binId: "BIN-B", qty: 2, happenedAt: 2 });
    assert.equal(s.bins["BIN-B"].onHand, -2);
    assert.equal(s.flaggedForCount, true);
    assert.equal(siteTotalStock(s), 3);
    assert.equal(holeQty(s), 0);
    assertClean(s, "issue BIN-B while site positive");

    // Receive 2 @ $20 into BIN-B -> normal weighted average (3*$10 + 2*$20)/5 = $14
    s = receiveStock(s, { binId: "BIN-B", qty: 2, unitPriceCents: 2000, happenedAt: 3 });
    assert.equal(s.averageCostCents, 1400);
    assert.equal(s.costVarianceCents, 0);
    assertClean(s, "receive BIN-B normal average");

    // Issue 6 from BIN-A -> crosses site zero (5 from stock, 1 into hole @ $14)
    s = issuePart(s, { issueId: "iss-2", binId: "BIN-A", qty: 6, happenedAt: 4 });
    assert.equal(siteTotalStock(s), -1);
    assert.equal(holeQty(s), 1);
    assert.equal(stockValueCents(s), -1400);
    assertClean(s, "cross zero");

    // Receive 3 @ $20 into BIN-A -> fills 1-unit hole (+$6 variance), 2 units @ $20, avg=$20
    s = receiveStock(s, { binId: "BIN-A", qty: 3, unitPriceCents: 2000, happenedAt: 5 });
    assert.equal(siteTotalStock(s), 2);
    assert.equal(s.averageCostCents, 2000);
    assert.equal(s.costVarianceCents, 600);
    assert.equal(s.issues["iss-2"].totalCostCents, 8400); // issue cost never rewritten
    assertClean(s, "fill hole and cross back positive");
  });

  it("handles never-received parts with preferred vendor price or zero + no-cost flag", () => {
    // Preferred vendor price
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

    // No preferred vendor price -> costed at 0, flagged "no cost" until first receipt
    let s2 = createPartLedger({ partId: "SEAL-9", binIds: ["BIN-A"] });
    assert.equal(s2.averageCostCents, 0);
    assert.equal(s2.noCostFlag, true);
    s2 = issuePart(s2, { issueId: "iss-nc1", binId: "BIN-A", qty: 2, happenedAt: 1 });
    assert.equal(s2.issues["iss-nc1"].totalCostCents, 0);
    assert.equal(s2.issues["iss-nc1"].noCost, true);
    assertClean(s2, "no-cost issue");

    // First receipt fills the 2-unit hole at $15 -> variance = +$30, noCostFlag clears
    s2 = receiveStock(s2, { binId: "BIN-A", qty: 3, unitPriceCents: 1500, happenedAt: 2 });
    assert.equal(s2.noCostFlag, false);
    assert.equal(s2.averageCostCents, 1500);
    assert.equal(s2.costVarianceCents, 3000);
    assert.equal(s2.issues["iss-nc1"].totalCostCents, 0); // never rewritten
    assertClean(s2, "first receipt after no-cost");
  });

  it("fills below-zero hole FIFO across multiple partial receipts and never lets avg go negative", () => {
    let s = createPartLedger({
      partId: "FILTER-1",
      binIds: ["BIN-A"],
      preferredVendorLastPriceCents: 1000,
    });
    // Issue 5 @ $10 -> hole = [5 @ $10]
    s = issuePart(s, { issueId: "iss-1", binId: "BIN-A", qty: 5, happenedAt: 1 });
    assertClean(s, "issue 5");

    // Partial receipt 2 @ $15 -> fills 2 @ $10 (var +$10), sets avg = $15, hole = [3 @ $10]
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 1500, happenedAt: 2 });
    assert.equal(s.averageCostCents, 1500);
    assert.equal(s.costVarianceCents, 1000);
    assertClean(s, "partial fill 2 @ $15");

    // Issue 1 more while still below zero -> uses new avg $15! hole = [3 @ $10, 1 @ $15]
    s = issuePart(s, { issueId: "iss-2", binId: "BIN-A", qty: 1, happenedAt: 3 });
    assert.equal(s.issues["iss-2"].totalCostCents, 1500);
    assertClean(s, "issue 1 @ $15");

    // Receipt 4 @ $20 -> fills 3 @ $10 (var +$30) + 1 @ $15 (var +$5) -> total var = $45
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

    // Return iss-10 (issued @ $10) while site is at -1 (hole @ $20)
    s = returnPart(s, { issueId: "iss-10", binId: "BIN-A", qty: 1, happenedAt: 5 });
    assert.equal(siteTotalStock(s), 0);
    assert.equal(s.averageCostCents, 1000);
    assert.equal(s.costVarianceCents, -1000);
    assertClean(s, "return while below zero");
  });
});

describe("Parts rules 2 & 5: reservations, kitting, and exclusivity", () => {
  it("never double-kits a unit; sheds newest unpicked reservation first; picked kits keep parts", () => {
    let s = createPartLedger({ partId: "PUMP-KIT", binIds: ["BIN-A"], hasStorekeeper: true });
    s = receiveStock(s, { binId: "BIN-A", qty: 5, unitPriceCents: 5000, happenedAt: 1 });

    // WO-1 reserves 3, WO-2 reserves 2, WO-3 tries to reserve 2 -> gets 0 reserved, 2 shortage
    s = reservePart(s, { reservationId: "r1", workOrderId: "WO-1", binId: "BIN-A", qty: 3 });
    s = reservePart(s, { reservationId: "r2", workOrderId: "WO-2", binId: "BIN-A", qty: 2 });
    s = reservePart(s, { reservationId: "r3", workOrderId: "WO-3", binId: "BIN-A", qty: 2 });
    assert.equal(availableInBin(s, "BIN-A"), 0);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.shortageQty, 2);
    assertClean(s, "initial reservations");

    // Storekeeper picks WO-1's kit -> 3 units move to staging; WO-1 is Ready
    s = pickKit(s, { workOrderId: "WO-1", happenedAt: 2 });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.bins["BIN-A"].onHand, 2); // 3 are in staging, 2 remain on shelf for WO-2
    assertClean(s, "after pick WO-1");

    // Floor issue of 2 from BIN-A drops shelf to 0 -> WO-2 (newest unpicked) loses cover,
    // becomes shortage and Not ready; WO-1's picked kit keeps its 3 units untouched!
    s = issuePart(s, { issueId: "floor-1", binId: "BIN-A", qty: 2, happenedAt: 3 });
    assert.equal(s.workOrders["WO-1"].partsKittedReady, true);
    assert.equal(s.reservations.find((r) => r.id === "r1")?.pickedQty, 3);
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 0);
    assert.equal(s.reservations.find((r) => r.id === "r2")?.shortageQty, 2);
    assert.equal(s.workOrders["WO-2"].partsKittedReady, false);
    assertClean(s, "after floor issue");

    // Receive 3 -> fills shortages FIFO (WO-2 gets 2 first, then WO-3 gets 1)
    s = receiveStock(s, { binId: "BIN-A", qty: 3, unitPriceCents: 5200, happenedAt: 4 });
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 2);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.reservedQty, 1);
    assert.equal(s.reservations.find((r) => r.id === "r3")?.shortageQty, 1);
    assertClean(s, "FIFO refill");

    // Planner moves 1 reserved unit from WO-2 to WO-3 -> WO-3 now fully reserved
    s = moveReservation(s, {
      fromReservationId: "r2",
      toReservationId: "r4",
      toWorkOrderId: "WO-3",
      qty: 1,
    });
    assert.equal(s.reservations.find((r) => r.id === "r2")?.reservedQty, 1);
    assertClean(s, "move reservation");

    // Issue WO-1's picked kit and verify cost + reconciliation
    s = issueFromKit(s, { issueId: "kit-iss-1", workOrderId: "WO-1", happenedAt: 5 });
    assertClean(s, "issue from kit");

    // Cancel WO-3 -> releases reservation back to WO-2 FIFO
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

    // Cycle count drops BIN-A from 4 to 3 -> WO-2 (newest) loses 1 and becomes Not ready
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

describe("Work order rule 18: late offline entries and cycle counts", () => {
  it("keeps onHand equal to the physical shelf when a late issue arrives after a count", () => {
    let shelfBinA = 0;
    let s = createPartLedger({ partId: "GASKET-7", binIds: ["BIN-A"] });
    s = ensureWorkOrder(s, "WO-10", "Open");

    // t=1: Receive 10 @ $10 (shelf = 10)
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    shelfBinA += 10;

    // t=2: Tech takes 2 offline from BIN-A (physical shelf = 8; server unaware)
    shelfBinA -= 2;

    // t=3: Storekeeper counts BIN-A and sees 8 on the shelf
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: shelfBinA,
      countedAt: 3,
      reason: "weekly cycle count",
      counterName: "Sam",
    });
    assert.equal(s.bins["BIN-A"].onHand, shelfBinA);
    assertClean(s, "after count");

    // t=4: WO-10 is Closed before tech's phone syncs
    s = setWorkOrderStatus(s, "WO-10", "Closed");

    // t=5: Tech's offline issue from t=2 arrives late
    s = issuePart(s, {
      issueId: "late-iss-1",
      binId: "BIN-A",
      qty: 2,
      workOrderId: "WO-10",
      happenedAt: 2,
      arrivedAt: 5,
    });
    assert.equal(s.bins["BIN-A"].onHand, shelfBinA); // 8 === 8!
    assert.equal(s.lateEntries.length, 1);
    assert.equal(s.lateEntries[0].appliedToOnHand, false);
    assert.equal(s.lateEntries[0].status, "pending");
    assertClean(s, "late pre-count issue pending");

    // Supervisor accepts -> recorded as reopen on Closed WO
    s = reviewLateEntry(s, { lateEntryId: s.lateEntries[0].id, decision: "accept" });
    assert.equal(s.lateEntries[0].status, "accepted");
    assert.equal(s.lateEntries[0].reopenedClosedWo, true);
    assert.equal(s.bins["BIN-A"].onHand, shelfBinA);
    assertClean(s, "late pre-count issue accepted");
  });

  it("handles late issue on Cancelled WO and rejected late issue re-charged to cost centre", () => {
    let s = createPartLedger({ partId: "HOSE-3", binIds: ["BIN-A"] });
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1500, happenedAt: 1 });
    s = ensureWorkOrder(s, "WO-CAN", "Cancelled");

    // Late issue after no count -> moves onHand immediately, waits in review queue
    s = issuePart(s, {
      issueId: "late-can-1",
      binId: "BIN-A",
      qty: 1,
      workOrderId: "WO-CAN",
      happenedAt: 2,
      arrivedAt: 3,
    });
    assert.equal(s.bins["BIN-A"].onHand, 9);
    assertClean(s, "late issue on cancelled WO pending");

    // Accepting attaches without changing Cancelled status
    s = reviewLateEntry(s, { lateEntryId: s.lateEntries[0].id, decision: "accept" });
    assert.equal(s.workOrders["WO-CAN"].status, "Cancelled");
    assert.equal(s.lateEntries[0].reopenedClosedWo, false);
    assertClean(s, "late issue on cancelled WO accepted");

    // Second late issue rejected -> must specify reason + recharge target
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
    assert.equal(s.lateEntries[1].status, "rejected_recharged");
    assert.equal(s.lateEntries[1].dispositionTarget, "COST-CENTRE-LINE-2");
    assertClean(s, "late issue rejected and recharged");
  });
});

describe("SPEC GAPS PROVED BY MINIMAL REPRODUCERS (do not pick silently)", () => {
  it("Spec Problem 1: omitting cycle-count variance breaks Purchases = StockValue + Charges + Variance", () => {
    let s = createPartLedger({
      partId: "GAP-1",
      binIds: ["BIN-A"],
      policy: { ...RECONCILING_POLICY, bookCountAdjustmentToVariance: false },
    });
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 8,
      countedAt: 2,
      reason: "shrinkage",
      counterName: "Alex",
    });
    const report = checkInvariants(s);
    assert.equal(report.ok, false);
    assert.equal(report.reconciliationDiffCents, 2000); // $20.00 unaccounted
  });

  it("Spec Problem 2: valuing negative stock as onHand * avgCost breaks after partial hole-fill receipt", () => {
    let s = createPartLedger({
      partId: "GAP-2",
      binIds: ["BIN-A"],
      preferredVendorLastPriceCents: 1000,
      policy: { ...RECONCILING_POLICY, valueNegativeStockByHoleLiabilities: false },
    });
    s = issuePart(s, { issueId: "i1", binId: "BIN-A", qty: 5, happenedAt: 1 });
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 1500, happenedAt: 2 });
    const report = checkInvariants(s);
    assert.equal(report.ok, false);
    assert.equal(report.reconciliationDiffCents, 1500); // $15.00 mismatch
  });

  it("Spec Problem 3a: pre-count late issue without count-variance offset double-counts $20", () => {
    let s = createPartLedger({
      partId: "GAP-3A",
      binIds: ["BIN-A"],
      policy: { ...RECONCILING_POLICY, offsetCountVarianceOnPreCountLateMovement: false },
    });
    s = ensureWorkOrder(s, "WO-1", "Open");
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    s = cycleCount(s, {
      binId: "BIN-A",
      countedQty: 8,
      countedAt: 3,
      reason: "count",
      counterName: "Sam",
    });
    s = setWorkOrderStatus(s, "WO-1", "Closed");
    s = issuePart(s, {
      issueId: "late-1",
      binId: "BIN-A",
      qty: 2,
      workOrderId: "WO-1",
      happenedAt: 2,
      arrivedAt: 5,
    });
    const report = checkInvariants(s);
    assert.equal(report.ok, false);
    assert.equal(report.reconciliationDiffCents, -2000); // $20.00 double-counted
  });

  it("Spec Problem 3b: excluding pending review-queue late charges breaks reconciliation until reviewed", () => {
    let s = createPartLedger({
      partId: "GAP-3B",
      binIds: ["BIN-A"],
      policy: { ...RECONCILING_POLICY, includePendingLateChargesInLedger: false },
    });
    s = receiveStock(s, { binId: "BIN-A", qty: 10, unitPriceCents: 1000, happenedAt: 1 });
    s = ensureWorkOrder(s, "WO-1", "Closed");
    s = issuePart(s, {
      issueId: "late-2",
      binId: "BIN-A",
      qty: 2,
      workOrderId: "WO-1",
      happenedAt: 2,
      arrivedAt: 3,
    });
    const report = checkInvariants(s);
    assert.equal(report.ok, false);
    assert.equal(report.reconciliationDiffCents, 2000); // $20.00 missing while pending
  });

  it("Spec Problem 4: returning a $0 no-cost issue at onHand=0 resets averageCostCents to $0", () => {
    let s = createPartLedger({ partId: "GAP-4", binIds: ["BIN-A"] });
    s = issuePart(s, { issueId: "nc", binId: "BIN-A", qty: 1, happenedAt: 1 });
    s = receiveStock(s, { binId: "BIN-A", qty: 2, unitPriceCents: 2000, happenedAt: 2 });
    s = issuePart(s, { issueId: "paid", binId: "BIN-A", qty: 1, happenedAt: 3 });
    assert.equal(s.averageCostCents, 2000);
    s = returnPart(s, { issueId: "nc", binId: "BIN-A", qty: 1, happenedAt: 4 });
    // Ledger still reconciles and avg is non-negative, but avg silently resets to 0.
    assert.equal(s.averageCostCents, 0);
    assertClean(s, "no-cost return still reconciles");
  });
});

describe("Deterministic 2,000-step multi-bin simulation (all 4 pass checks at every step)", () => {
  it("passes all 4 invariants across 2,000 mixed operations with 0 violations", () => {
    // Simple deterministic LCG (no external deps)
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
      reservations: 0,
      kitsPicked: 0,
      kitsIssued: 0,
      latePreCountIssues: 0,
      latePreCountShelfMatches: 0,
      reconciliationFailures: 0,
      invalidAvgCount: 0,
      doubleKittedViolations: 0,
    };

    let now = 10;
    let idCounter = 0;

    for (let step = 1; step <= 2000; step++) {
      now += 2;
      const binId = binIds[randInt(0, binIds.length - 1)];
      const roll = nextRand();

      if (roll < 0.20) {
        // Receipt
        const qty = randInt(1, 8);
        const price = randInt(500, 4500);
        state = receiveStock(state, { binId, qty, unitPriceCents: price, happenedAt: now });
        stats.receipts++;
      } else if (roll < 0.50) {
        // Direct issue (drives site below zero frequently)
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
      } else if (roll < 0.58) {
        // Return from an existing issue with remaining returnable qty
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
      } else if (roll < 0.72) {
        // Reserve for a work order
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
      } else if (roll < 0.80) {
        // Pick a ready-to-pick kit or issue an already picked kit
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
      } else if (roll < 0.90) {
        // Cycle count
        const countedQty = randInt(0, 15);
        state = cycleCount(state, {
          binId,
          countedQty,
          countedAt: now,
          reason: "scheduled cycle count",
          counterName: "SimCounter",
        });
        stats.cycleCounts++;
      } else {
        // Late offline issue dated BEFORE a count (shelf sync check)
        const currentBin = state.bins[binId];
        const physicalShelf = Math.max(0, currentBin.onHand);
        const offlineQty = randInt(1, 3);
        const happenedAt = now - 1; // happened before the count at `now`
        const shelfAfterOfflineTake = Math.max(0, physicalShelf - offlineQty);

        // Count sees the shelf after the offline take
        state = cycleCount(state, {
          binId,
          countedQty: shelfAfterOfflineTake,
          countedAt: now,
          reason: "post-offline shelf count",
          counterName: "SimCounter",
        });
        stats.cycleCounts++;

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
        if (state.bins[binId].onHand === shelfAfterOfflineTake) {
          stats.latePreCountShelfMatches++;
        }

        // Review the pending late entry
        const pending = state.lateEntries[state.lateEntries.length - 1];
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
    assert.ok(stats.issuesBelowZero > 50, "expected >50 below-zero issue steps");
  });
});
