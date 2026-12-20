import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPurchaseAllocations } from "../src/purchase-allocations.ts";

const request = {
  id: "request-a",
  siteId: "site-a",
  vendorId: "vendor-a",
  units: 6,
  totalMinor: 30000n,
};
const other = { ...request, id: "request-b" };
const allocation = {
  requestId: request.id,
  vendorId: request.vendorId,
  units: 6,
  totalMinor: 30000n,
};
const limits = { enabled: true, request: 50000n, order: 50000n };

test("combining two covered requests still checks the complete order", () => {
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [request, other],
      [],
      [
        {
          allocations: [allocation, { ...allocation, requestId: other.id }],
        },
      ],
      limits,
    ),
    {
      requestLimitExceeded: [],
      orderLimitExceeded: [0],
      changedApproval: new Map(),
    },
  );
});

test("splitting an order checks the original request against the request limit", () => {
  const original = { ...request, totalMinor: 60000n };
  const half = { ...allocation, units: 3 };
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [original],
      [],
      [{ allocations: [half] }, { allocations: [half] }],
      limits,
    ),
    {
      requestLimitExceeded: [request.id],
      orderLimitExceeded: [],
      changedApproval: new Map(),
    },
  );
});

test("same-cost vendor changes and aggregate cost increases require reapproval", () => {
  const used = { ...allocation, units: 2, totalMinor: 12000n };
  const newVendor = {
    ...allocation,
    units: 4,
    totalMinor: 19000n,
    vendorId: "vendor-b",
  };
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [request],
      [used],
      [{ allocations: [newVendor] }],
      { enabled: false, request: null, order: null },
    ),
    {
      requestLimitExceeded: [],
      orderLimitExceeded: [],
      changedApproval: new Map([[request.id, ["vendor", "cost"]]]),
    },
  );
  for (const { reasons, ...changed } of [
    { ...newVendor, vendorId: request.vendorId, reasons: ["cost"] },
    { ...newVendor, totalMinor: 18000n, reasons: ["vendor"] },
  ]) {
    assert.deepEqual(
      checkPurchaseAllocations(
        "site-a",
        [request],
        [used],
        [{ allocations: [changed] }],
        limits,
      ),
      {
        requestLimitExceeded: [],
        orderLimitExceeded: [],
        changedApproval: new Map([[request.id, reasons]]),
      },
    );
  }
});

test("rejects cross-site requests and double allocation, including prior reservations", () => {
  assert.equal(
    checkPurchaseAllocations(
      "site-a",
      [{ ...request, siteId: "site-b" }],
      [],
      [{ allocations: [allocation] }],
      limits,
    ),
    null,
  );
  assert.equal(
    checkPurchaseAllocations(
      "site-a",
      [request],
      [{ ...allocation, units: 1 }],
      [{ allocations: [allocation] }],
      limits,
    ),
    null,
  );
});

test("an unchanged split and a reduction can reuse approval", () => {
  const half = { ...allocation, units: 3, totalMinor: 15000n };
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [request],
      [half],
      [{ allocations: [{ ...half, units: 2, totalMinor: 10000n }] }],
      limits,
    ),
    {
      requestLimitExceeded: [],
      orderLimitExceeded: [],
      changedApproval: new Map(),
    },
  );
});

test("units above the approved quote require fresh approval within demand capacity", () => {
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [{ ...request, approvedUnits: 5 }],
      [],
      [{ allocations: [allocation] }],
      limits,
    ),
    {
      requestLimitExceeded: [],
      orderLimitExceeded: [],
      changedApproval: new Map([[request.id, ["units"]]]),
    },
  );
});

test("a missing ceiling cannot authorize an order when limits are enabled", () => {
  assert.deepEqual(
    checkPurchaseAllocations(
      "site-a",
      [request],
      [],
      [{ allocations: [allocation] }],
      { enabled: true, request: null, order: null },
    ),
    {
      requestLimitExceeded: [request.id],
      orderLimitExceeded: [0],
      changedApproval: new Map(),
    },
  );
});
