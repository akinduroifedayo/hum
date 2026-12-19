import assert from "node:assert/strict";
import { test } from "node:test";
import {
  purchaseReceiptInput,
  purchaseReceiptsPath,
  receiptQuantities,
} from "../src/purchase-receiving.ts";

test("purchase receiving review keeps damage, held and due separate", () => {
  const terms = { packSize: 12, outstanding: 12 };
  assert.deepEqual(
    receiptQuantities({ packs: 1, looseUnits: 0, damagedUnits: 2 }, terms),
    { delivered: 12, accepted: 10, damaged: 2, held: 0, due: 2 },
  );
  const excess = { packs: 1, looseUnits: 2, damagedUnits: 0 };
  assert.deepEqual(receiptQuantities(excess, terms), {
    delivered: 14,
    accepted: 12,
    damaged: 0,
    held: 2,
    due: 0,
  });
  assert.equal(
    receiptQuantities(excess, { ...terms, wholePackOnly: true }),
    null,
  );
  assert.equal(
    receiptQuantities({ packs: 1, looseUnits: 0, damagedUnits: 13 }, terms),
    null,
  );
  assert.equal(
    purchaseReceiptsPath("site a", "order b"),
    "/api/sites/site%20a/purchase-orders/order%20b/receipts",
  );
  assert.deepEqual(purchaseReceiptInput("operation", 12, excess), {
    operation_id: "operation",
    due_before: 12,
    packs: 1,
    loose_units: 2,
    damaged_units: 0,
  });
});
