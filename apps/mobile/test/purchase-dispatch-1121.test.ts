import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { at } from "./phone-purchases-1357-draw.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// The phone's order screens, rendered as shipped (#1121 slot 22): a recorded
// dispatch shows in order Activity with its result, who sent it and when.

const ready = (
  value: unknown,
): { then: (done: (v: unknown) => unknown) => unknown } => ({
  // biome-ignore lint/suspicious/noThenProperty: answers at once, so a frame settles.
  then: (done: (value: unknown) => unknown) => ready(done(value)),
});
/** What a person reads, a heading like any other line. */
const said = (drawn: Drawn) =>
  heard(drawn).map((line) => line.replace(/^# /, ""));

const zone = "America/Chicago";
const dispatch = {
  at: "2026-12-18T15:30:00.000Z",
  actor_name: "Example Purchasing Buyer",
  actor_role: "Storekeeper",
};
const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: zone,
}).format(new Date(dispatch.at));

function combined(extra: object) {
  const answer = {
    kind: "ok",
    value: {
      order: { id: "order-1", version: 2, status: "dispatched" },
      vendor_name: "Example Seal Supply",
      available_actions: [],
      lines: [],
      ...extra,
    },
  };
  return said(
    at("PhoneAllocatedOrder.tsx", "PhoneAllocatedOrder", {
      platform: "android",
    })({
      api: { allocatedOrder: () => ready(answer) },
      leave: { to: null, onPress: () => {} },
      inner: { current: null },
      site: "site-1",
      siteName: "Main Plant",
      zone,
      currency: "USD",
      id: "order-1",
      online: true,
      revision: 0,
      message: null,
      onChanged: () => {},
      onOpenRequest: () => {},
      onReceiptUnconfirmed: () => {},
    }),
  );
}

function single(props: object, thread: unknown = null) {
  return said(
    at("PhoneOrderActivity.tsx", "PhoneOrderActivity", {
      platform: "android",
      extra: { usePhoneComments: () => thread },
    })({
      timeZone: zone,
      comments: { id: "order-1", siteId: "site-1", label: "Seal" },
      ...props,
    }),
  );
}

test("a dispatched combined order shows who sent it and when under the shared Activity section", () => {
  const lines = combined({ dispatch });
  const activity = lines.indexOf(session.purchaseCopy.activity);
  assert.ok(activity >= 0, JSON.stringify(lines));
  assert.deepEqual(lines.slice(activity, activity + 3), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer, Storekeeper · ${when}`,
  ]);
  assert.ok(!combined({}).includes(session.purchaseCopy.activity));
});

test("a dispatched order shows its dispatch in Activity even with no comment thread", () => {
  assert.deepEqual(single({ dispatch: { ...dispatch, actor_role: null } }), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer · ${when}`,
  ]);
  // With comments, the dispatch sits right under the heading, before them.
  const withThread = single({ dispatch }, { views: [] });
  assert.deepEqual(withThread.slice(0, 3), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer, Storekeeper · ${when}`,
  ]);
});

const dispatched = {
  id: "req-1",
  site_id: "site-1",
  version: 2,
  status: "approved",
  terms: {
    vendor_id: "v-1",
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
    currency: "USD",
    lead_time_days: null,
  },
  part_bin_id: "bin-1",
  part_name: "Seal",
  vendor_name: "Example Seal Supply",
  jobs: [],
  available_actions: [],
  order: {
    id: "order-1",
    version: 2,
    status: "dispatched",
    terms: {
      vendor_id: "v-1",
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
      currency: "USD",
      lead_time_days: null,
    },
    dispatch,
  },
};

/** The order screen over `api`, kept mounted so a press can be followed. */
function notice(api: object, target: object, thread: unknown = null) {
  const show = at("PurchaseOrderNotice.tsx", "PurchaseOrderNotice", {
    platform: "android",
    extra: { usePhoneComments: () => thread },
  });
  return () =>
    show({
      api,
      target,
      siteId: "site-1",
      siteName: "Main Plant",
      timeZone: zone,
      prepare: undefined,
      jobs: [],
      canReceive: false,
      renderReceiptFab: () => null,
      online: true,
      onClose: () => {},
    });
}

function assertDispatchInActivity(lines: string[]) {
  const activity = lines.indexOf(session.purchaseCopy.activity);
  assert.ok(activity >= 0, JSON.stringify(lines));
  assert.deepEqual(lines.slice(activity, activity + 3), [
    "Activity",
    "Dispatched",
    `Example Purchasing Buyer, Storekeeper · ${when}`,
  ]);
}

test("opening a dispatched order from Requests shows dispatch in Activity without receivingOrder", () => {
  const show = notice(
    { record: () => ready({ kind: "ok", value: dispatched }) },
    { id: "req-1", kind: "request" },
  );
  assertDispatchInActivity(said(show()));
});

for (const kind of ["order", "request"] as const)
  test(`recording a dispatch on an open ${kind} keeps it on screen with the dispatch in Activity`, async () => {
    const { dispatch: _, ...order } = dispatched.order;
    const draft = {
      ...dispatched,
      available_actions: ["dispatch"],
      order: { ...order, version: 1, status: "draft" },
    };
    let reads = 0;
    const show = notice(
      {
        // Only the opening read answers: the result can't wait for another.
        record: () =>
          reads++ === 0
            ? ready({ kind: "ok", value: draft })
            : new Promise(() => {}),
        act: async () => ({ kind: "ok", value: dispatched }),
      },
      { id: kind === "order" ? "order-1" : "req-1", kind },
      { views: [] },
    );
    const press = (label: string) => tap(show(), label);
    press(session.purchaseCopy.dispatch);
    press(session.purchaseCopy.confirm);
    await new Promise((done) => setImmediate(done));
    const lines = said(show());
    assert.ok(lines.includes(session.purchaseCopy.recorded));
    assertDispatchInActivity(lines);
  });
