import assert from "node:assert/strict";
import test from "node:test";
import { type AllocatedOrderRecord, allocatedReceiptOrder } from "@hum/session";
import { purchaseReceivingHeading } from "../src/purchase-receiving-heading.ts";

const baseRecord: AllocatedOrderRecord = {
  order: {
    id: "order-1",
    site_id: "site-1",
    status: "dispatched",
    version: 2,
    decision_reason: null,
  },
  vendor_name: "Example Seal Supply",
  can_edit: false,
  vendors: [],
  available_actions: [],
  lines: [
    {
      id: "line-1",
      request_id: "22b4e216-4a8f-4245-b4a0-a4e5e55d6470",
      part_name: "Flange Gasket",
      assigned_units: 3,
      terms: {
        vendor_id: "vendor-1",
        pack_size: 1,
        whole_pack_only: false,
        pack_price: "6.00",
        unit_price: "6.00",
        unit_price_exact: true,
        packs: 3,
        stock_units: 3,
        total_minor: "1800",
        total_cost: "18.00",
        expected_date: "2026-12-22",
        currency: "USD",
        lead_time_days: 4,
      },
      jobs: [],
      receiving: {
        enabled: true,
        due: 3,
        request_id: "22b4e216-4a8f-4245-b4a0-a4e5e55d6470",
        jobs: [],
        history: [],
      },
    },
    {
      id: "line-2",
      request_id: "7af5db57-fbe6-479c-a71a-47e4a8ac88d7",
      assigned_units: 15,
      terms: {
        vendor_id: "vendor-1",
        pack_size: 5,
        whole_pack_only: false,
        pack_price: "60.00",
        unit_price: "12.00",
        unit_price_exact: true,
        packs: 3,
        stock_units: 15,
        total_minor: "18000",
        total_cost: "180.00",
        expected_date: "2026-12-23",
        currency: "USD",
        lead_time_days: 4,
      },
      jobs: [],
      receiving: {
        enabled: true,
        due: 15,
        request_id: "7af5db57-fbe6-479c-a71a-47e4a8ac88d7",
        jobs: [],
        history: [],
      },
    },
  ],
};

test("purchaseReceivingHeading uses the line part name and falls back to the request ID", () => {
  const [namedLine, unnamedLine] = baseRecord.lines;
  assert.ok(namedLine);
  const namedOrder = allocatedReceiptOrder(baseRecord, namedLine);
  assert.ok(namedOrder);
  assert.equal(
    purchaseReceivingHeading(namedOrder, namedLine.request_id),
    "Flange Gasket",
  );

  assert.ok(unnamedLine);
  const unnamedOrder = allocatedReceiptOrder(baseRecord, unnamedLine);
  assert.ok(unnamedOrder);
  assert.equal(
    purchaseReceivingHeading(unnamedOrder, unnamedLine.request_id),
    "7af5db57-fbe6-479c-a71a-47e4a8ac88d7",
  );

  assert.equal(
    purchaseReceivingHeading({ part: "   " }, "req-fallback"),
    "req-fallback",
  );
});
