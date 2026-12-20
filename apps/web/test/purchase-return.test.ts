import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { purchaseReturnTarget } from "../src/purchase-return.ts";

const live = readFileSync(
  new URL("../src/LivePurchases.tsx", import.meta.url),
  "utf8",
);

const element = (name: string, state: "shown" | "hidden" | "gone") => ({
  name,
  isConnected: state !== "gone",
  getClientRects: () => ({ length: state === "shown" ? 1 : 0 }),
  focus() {},
});
const pageHeading = () => element("page heading", "shown");

describe("focus after Back in Purchases (#1121, DESIGN.md Purchases #1110)", () => {
  it("returns to the button that opened the pane while it is shown", () => {
    const target = purchaseReturnTarget({
      toRecord: false,
      opener: element("opener", "shown"),
      row: element("row", "shown"),
      record: element("record", "shown"),
      pageHeading,
    });
    assert.equal(target?.name, "opener");
  });

  it("finds the row again when the list loaded while the record was open", () => {
    const target = purchaseReturnTarget({
      toRecord: false,
      opener: element("old row", "gone"),
      row: element("row", "shown"),
      record: element("record", "hidden"),
      pageHeading,
    });
    assert.equal(target?.name, "row");
  });

  it("stays in the record when Back returns to it beside the list", () => {
    const target = purchaseReturnTarget({
      toRecord: true,
      opener: element("row", "shown"),
      row: element("row", "shown"),
      record: element("record", "shown"),
      pageHeading,
    });
    assert.equal(target?.name, "record");
  });

  it("uses the record when the list is hidden", () => {
    const target = purchaseReturnTarget({
      toRecord: false,
      opener: element("old split button", "gone"),
      row: element("row", "hidden"),
      record: element("record", "shown"),
      pageHeading,
    });
    assert.equal(target?.name, "record");
  });

  it("uses the page heading when the row has left the list", () => {
    const target = purchaseReturnTarget({
      toRecord: false,
      opener: element("old row", "gone"),
      row: null,
      record: element("record", "hidden"),
      pageHeading,
    });
    assert.equal(target?.name, "page heading");
  });

  const handler = (start: string, prop: string) => {
    const from = live.indexOf(start);
    assert.ok(from >= 0, `${start} is on the page`);
    const at = live.indexOf(prop, from);
    assert.ok(at >= 0, `${start} has ${prop}`);
    return live.slice(at, at + 320);
  };
  for (const [name, start, prop] of [
    ["a combined order", "<LiveAllocatedOrder", "close={"],
    ["an allocation", "<LivePurchaseAllocations", "onBack={"],
    ["a purchase order", "<PurchaseOrderPage", "onBack={"],
    ["a request form", "<LivePurchaseDraft", "onCancel={"],
    ["a request", 'className="purchase-link purchase-back"', "onClick={"],
  ] as const) {
    it(`Back from ${name} asks for focus`, () => {
      assert.match(handler(start, prop), /returnFocus\(\)/);
    });
  }

  it("a reload or a lost connection keeps the pages the reader had opened", () => {
    const reset = live.match(
      /loadedPages\.current = 1;\s*\}, \[([^\]]*)\]/,
    )?.[1];
    assert.ok(reset, "the page count starts again for a new list");
    assert.doesNotMatch(reset, /\b(reload|online)\b/);
  });
});
