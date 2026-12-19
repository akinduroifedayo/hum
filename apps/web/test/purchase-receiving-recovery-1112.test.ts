import assert from "node:assert/strict";
import test from "node:test";
import { type PurchaseReceiving, purchaseReceiptInput } from "@hum/session";
import { recoverPurchaseReceipt } from "../src/purchase-receiving-recovery.ts";

const delivery = { packs: 0, looseUnits: 2, damagedUnits: 2 };
const submitted = purchaseReceiptInput("first-operation", 12, delivery);
const order: PurchaseReceiving = {
  due: 12,
  enabled: true,
  request_id: "request",
  jobs: [],
  history: [],
};

test("lost damage-only receipt stays locked while signed-in history fails or loads", async () => {
  let complete!: (data: PurchaseReceiving) => void;
  const delayedRefresh = new Promise<PurchaseReceiving>((resolve) => {
    complete = resolve;
  });

  assert.deepEqual(recoverPurchaseReceipt(submitted, undefined), {
    state: "unconfirmed",
  });
  const failedRefresh = await Promise.reject(new Error("offline")).catch(
    () => undefined,
  );
  assert.deepEqual(recoverPurchaseReceipt(submitted, failedRefresh), {
    state: "unconfirmed",
  });

  complete({
    ...order,
    history: [
      {
        id: "saved-receipt",
        operation_id: submitted.operation_id,
        received_at: "2026-12-19T08:00:00Z",
        accepted: 0,
        damaged: 2,
        held: 0,
        due: 12,
      },
    ],
  });
  assert.deepEqual(recoverPurchaseReceipt(submitted, await delayedRefresh), {
    state: "recorded",
  });
});

test("fresh empty history permits retrying only the original operation and delivery", () => {
  assert.deepEqual(recoverPurchaseReceipt(submitted, order), {
    state: "retry",
    input: submitted,
  });
  assert.deepEqual(
    recoverPurchaseReceipt(submitted, { ...order, enabled: false }),
    {
      state: "unconfirmed",
    },
  );
});
