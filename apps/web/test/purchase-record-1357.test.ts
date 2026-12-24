import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PurchaseReceiptEntry,
  type PurchaseReceiving,
  type PurchaseTerms,
  purchaseCopy as w,
} from "@hum/session";
import { nextPurchaseRead, purchaseReadState } from "../src/purchase-read.ts";
import {
  filledPurchaseAction,
  purchaseDecisionNote,
  purchaseLine,
  purchaseOrderTotal,
  purchaseQuantities,
} from "../src/purchase-record.ts";

const receipt = (entry: Partial<PurchaseReceiptEntry>): PurchaseReceiptEntry =>
  ({
    id: "receipt-1",
    operation_id: "operation-1",
    received_at: "2026-12-20T15:00:00.000Z",
    accepted: 0,
    damaged: 0,
    held: 0,
    due: 0,
    ...entry,
  }) as PurchaseReceiptEntry;

const order = (due: number, history: PurchaseReceiptEntry[]) => ({
  terms: { stock_units: 12 },
  receiving: { due, history } as PurchaseReceiving,
});

describe("quantities on a purchase stay apart (DESIGN.md Purchase)", () => {
  it("counts a delivery with extras as accepted, held and nothing due", () => {
    assert.deepEqual(
      purchaseQuantities(order(0, [receipt({ accepted: 12, held: 2 })])),
      { ordered: 12, accepted: 12, due: 0, held: 2, damaged: 0 },
    );
  });

  it("keeps damaged units due", () => {
    assert.deepEqual(
      purchaseQuantities(order(2, [receipt({ accepted: 10, damaged: 2 })])),
      { ordered: 12, accepted: 10, due: 2, held: 0, damaged: 2 },
    );
  });

  it("adds up the receipts of an order that arrives in parts", () => {
    const parts = [
      receipt({ accepted: 5, damaged: 1 }),
      receipt({ id: "receipt-2", accepted: 7, held: 1 }),
    ];
    assert.deepEqual(purchaseQuantities(order(0, parts)), {
      ordered: 12,
      accepted: 12,
      due: 0,
      held: 1,
      damaged: 1,
    });
  });

  it("holds nothing once the extras went back to the vendor", () => {
    const returned = receipt({
      accepted: 12,
      held: 2,
      supplier_return: {
        units: 2,
        created_at: "2026-12-21T15:00:00.000Z",
        operation_id: "operation-2",
      } as NonNullable<PurchaseReceiptEntry["supplier_return"]>,
    });
    assert.equal(purchaseQuantities(order(0, [returned]))?.held, 0);
  });

  it("holds the extras until their amendment is accepted, then counts them once", () => {
    const amended = (status: string) =>
      receipt({
        accepted: 12,
        held: 2,
        amendment: { id: "amendment-1", status, units: 2 } as NonNullable<
          PurchaseReceiptEntry["amendment"]
        >,
      });
    assert.equal(
      purchaseQuantities(order(0, [amended("approved")]))?.held,
      2,
      "approval alone moves nothing",
    );
    const taken = receipt({
      id: "receipt-2",
      accepted: 2,
      held_source_receipt_id: "receipt-1",
    });
    assert.deepEqual(
      purchaseQuantities(order(0, [amended("accepted"), taken])),
      { ordered: 12, accepted: 14, due: 0, held: 0, damaged: 0 },
    );
  });

  it("says nothing before an order can be received", () => {
    assert.equal(purchaseQuantities({ terms: { stock_units: 12 } }), null);
  });
});

describe("reading one order again (#1357)", () => {
  const now = (attempt: number, online = true) => ({
    key: "order-1",
    attempt,
    online,
  });
  const read = nextPurchaseRead(undefined, now(0), { value: "order" });

  it("says an order did not load instead of leaving the record empty", () => {
    const failed = nextPurchaseRead(undefined, now(0), { problem: "failed" });
    assert.deepEqual(purchaseReadState(failed, now(0)), {
      value: undefined,
      problem: "failed",
      loading: false,
      hold: "blocked",
    });
  });

  it("keeps what was read when a later read fails, and locks its actions", () => {
    const failed = nextPurchaseRead(read, now(1), { problem: "failed" });
    const state = purchaseReadState(failed, now(1));
    assert.equal(state.value, "order");
    assert.equal(state.problem, "failed");
    assert.equal(state.hold, "blocked");
  });

  it("drops what was read when the reader loses access", () => {
    const refused = nextPurchaseRead(read, now(1), { problem: "refused" });
    const state = purchaseReadState(refused, now(1));
    assert.equal(state.value, undefined);
    assert.equal(state.problem, "refused");
  });

  it("never shows one order's answer under another", () => {
    const other = { ...now(0), key: "order-2" };
    assert.deepEqual(purchaseReadState(read, other), {
      value: undefined,
      problem: undefined,
      loading: true,
      hold: "checking",
    });
    assert.equal(
      nextPurchaseRead(read, other, { problem: "failed" }).value,
      undefined,
    );
  });

  it("locks the actions while it reads again and frees them after", () => {
    assert.equal(purchaseReadState(read, now(0)).hold, undefined);
    const again = purchaseReadState(read, now(1));
    assert.equal(again.value, "order");
    assert.equal(again.hold, "checking");
  });

  it("keeps the order offline with its actions locked", () => {
    const offline = purchaseReadState(read, now(0, false));
    assert.equal(offline.value, "order");
    assert.equal(offline.loading, false);
    assert.equal(offline.hold, "blocked");
    assert.equal(purchaseReadState(undefined, now(0, false)).loading, false);
  });
});

describe("the money on a purchase line (DESIGN.md Purchase)", () => {
  const terms: PurchaseTerms = {
    vendor_id: "vendor-1",
    pack_size: 6,
    whole_pack_only: true,
    pack_price: "120.00",
    unit_price: "20.00",
    unit_price_exact: true,
    packs: 2,
    stock_units: 12,
    total_minor: "24000",
    total_cost: "240.00",
    expected_date: null,
  };
  const line = (change: Partial<PurchaseTerms>, currency?: string) =>
    purchaseLine({
      id: "line-1",
      part: "Bearing 6205",
      currency,
      terms: { ...terms, ...change },
    });

  it("gives the price for each and the amount in the order's currency", () => {
    const { units, each, amount } = line({}, "USD");
    assert.deepEqual([units, each, amount], ["12", "20.00 USD", "240.00 USD"]);
  });

  it("marks a price for each that was rounded", () => {
    const rounded = { unit_price: "1.67", unit_price_exact: false };
    assert.equal(line(rounded, "USD").each, "≈ 1.67 USD");
  });

  it("tells a missing price from a price of zero", () => {
    assert.equal(line({ unit_price: null }, "USD").each, w.unknown);
    assert.equal(line({ unit_price: "0.00" }, "USD").each, "0.00 USD");
  });

  const priced = (total_minor: string, currency = "USD") => ({
    terms: { ...terms, total_minor, currency },
  });

  it("adds up the lines of an order made from several requests", () => {
    assert.deepEqual(
      purchaseOrderTotal([priced("24300"), priced("4960"), priced("11760")]),
      { total: "410.20", currency: "USD" },
    );
  });

  it("gives no order total across two currencies or before the lines load", () => {
    assert.equal(
      purchaseOrderTotal([priced("24300"), priced("4960", "CAD")]),
      null,
    );
    assert.equal(purchaseOrderTotal([]), null);
  });
});

describe("one filled button on a purchase (DESIGN.md Purchase)", () => {
  it("fills the next step and outlines the rest", () => {
    assert.equal(filledPurchaseAction(["reject", "approve"]), "approve");
    assert.equal(filledPurchaseAction(["edit", "create", "split"]), "create");
    assert.equal(filledPurchaseAction(["edit", "dispatch"]), "dispatch");
    assert.equal(filledPurchaseAction(["edit", "split"]), "split");
    assert.equal(filledPurchaseAction(["edit", "receive"]), "receive");
    assert.equal(filledPurchaseAction(["edit"]), "edit");
  });

  it("never fills Reject", () => {
    assert.equal(filledPurchaseAction(["reject"]), undefined);
    assert.equal(filledPurchaseAction([]), undefined);
  });
});

describe("why a purchase can't be decided here (#1357)", () => {
  const pending = {
    status: "pending",
    siteCurrency: "USD",
    currencies: ["USD", "USD"],
  } as const;

  it("names the approval limit to a Manager who may reject but not approve", () => {
    assert.equal(
      purchaseDecisionNote({ ...pending, actions: ["reject"] }),
      w.over,
    );
  });

  it("does not blame the limit when another currency may be why", () => {
    for (const currencies of [
      ["USD", "CAD"],
      ["CAD", "USD"],
      [undefined, "USD"],
    ])
      assert.equal(
        purchaseDecisionNote({ ...pending, currencies, actions: ["reject"] }),
        null,
        String(currencies),
      );
  });

  it("says who decides to anyone who can't", () => {
    assert.equal(
      purchaseDecisionNote({ ...pending, actions: ["edit"] }),
      w.required,
    );
  });

  it("stays quiet when the reader can approve or nothing waits", () => {
    assert.equal(
      purchaseDecisionNote({ ...pending, actions: ["approve", "reject"] }),
      null,
    );
    assert.equal(
      purchaseDecisionNote({
        ...pending,
        status: "dispatched",
        actions: [],
      }),
      null,
    );
  });
});
