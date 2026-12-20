import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isApprovalHold,
  type LateReason,
  parseAllocatedOrder,
  parsePurchaseOrder,
  parsePurchaseRequest,
  purchaseDispatchActor,
} from "../src/index.ts";

const dispatch = {
  at: "2028-02-28T12:00:00.000Z",
  actor_name: "Example Purchasing Buyer",
  actor_role: "Storekeeper",
};

const terms = {
  vendor_id: "vendor",
  pack_size: 1,
  whole_pack_only: false,
  pack_price: "5.00",
  unit_price: "5.00",
  unit_price_exact: true,
  packs: null,
  stock_units: 2,
  total_minor: "1000",
  total_cost: "10.00",
  expected_date: null,
};

const order = (extra: object = {}) => ({
  order: {
    id: "order",
    site_id: "site",
    version: 3,
    status: "dispatched",
    part: "Seal",
    vendor: "Example Seals",
    currency: "USD",
    lead_days: null,
    terms,
    ...extra,
  },
});

const allocated = (extra: object = {}) => ({
  order: {
    id: "order",
    site_id: "site",
    status: "dispatched",
    version: 3,
    decision_reason: null,
  },
  vendor_name: "Example Seals",
  can_edit: false,
  vendors: [],
  available_actions: [],
  lines: [
    {
      id: "line",
      request_id: "request",
      assigned_units: 2,
      terms: { ...terms, currency: "USD", lead_time_days: null },
      jobs: [],
    },
  ],
  ...extra,
});

test("a single order keeps a recorded dispatch and drops a malformed one", () => {
  assert.deepEqual(
    parsePurchaseOrder(order({ dispatch }), "site", "order").dispatch,
    dispatch,
  );
  assert.equal(
    "dispatch" in parsePurchaseOrder(order(), "site", "order"),
    false,
  );
  for (const bad of [
    { ...dispatch, at: "not a date" },
    { ...dispatch, actor_name: 4 },
    null,
  ])
    assert.equal(
      "dispatch" in
        parsePurchaseOrder(order({ dispatch: bad }), "site", "order"),
      false,
    );
});

test("a combined order keeps a recorded dispatch and drops a malformed one", () => {
  assert.deepEqual(
    parseAllocatedOrder(allocated({ dispatch }), "site", "order").dispatch,
    dispatch,
  );
  assert.equal(
    "dispatch" in parseAllocatedOrder(allocated(), "site", "order"),
    false,
  );
  assert.equal(
    "dispatch" in
      parseAllocatedOrder(
        allocated({ dispatch: { ...dispatch, at: 7 } }),
        "site",
        "order",
      ),
    false,
  );
});

test("a request keeps its dispatched order's dispatch and drops a malformed one", () => {
  const base = {
    id: "req",
    site_id: "site",
    version: 2,
    status: "approved",
    terms: { ...terms, currency: "USD", lead_time_days: null },
    part_bin_id: "bin",
    part_name: "Seal",
    vendor_name: "Example Seals",
    jobs: [],
    available_actions: [],
    order: {
      id: "order",
      version: 3,
      status: "dispatched",
      terms: { ...terms, currency: "USD", lead_time_days: null },
    },
  };
  assert.deepEqual(
    parsePurchaseRequest(
      { ...base, order: { ...base.order, dispatch } },
      "site",
      "req",
    ).order?.dispatch,
    dispatch,
  );
  assert.equal(
    parsePurchaseRequest(
      { ...base, order: { ...base.order, dispatch: { at: "nope" } } },
      "site",
      "req",
    ).order?.dispatch,
    undefined,
  );
});

test("the dispatcher reads as name and role, or whichever the trail kept", () => {
  assert.equal(
    purchaseDispatchActor(dispatch),
    "Example Purchasing Buyer, Storekeeper",
  );
  assert.equal(
    purchaseDispatchActor({ ...dispatch, actor_role: null }),
    "Example Purchasing Buyer",
  );
  assert.equal(
    purchaseDispatchActor({ ...dispatch, actor_role: "Not a role" }),
    "Example Purchasing Buyer",
  );
  assert.equal(
    purchaseDispatchActor({ ...dispatch, actor_name: null }),
    "Storekeeper",
  );
  assert.equal(
    purchaseDispatchActor({ ...dispatch, actor_name: null, actor_role: null }),
    null,
  );
});

test("a count held for its value or an expired guest's count awaits approval; every other entry is late", () => {
  const late: LateReason[] = [
    "retired",
    "closed",
    "cancelled",
    "completed",
    "signed_off",
    "count_timing",
    "count_replayed",
  ];
  const holds = (table_name: string, late_reason: LateReason) =>
    isApprovalHold({ table_name, late_reason });
  assert.equal(holds("part_bin_count", "count_discrepancy"), true);
  assert.equal(holds("part_bin_count", "access_ended"), true);
  for (const table of ["part_movement", "meter_reading", "time_entry"])
    assert.equal(holds(table, "access_ended"), false);
  for (const reason of late)
    assert.equal(holds("part_bin_count", reason), false);
});
