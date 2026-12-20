import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { type Drawn, mount } from "./render-bar.ts";

// The phone's Split and order screens, rendered as shipped (#1121 slots 20
// and 22): Remaining follows the units being typed, and a line with no pack
// count says Unavailable.

const ready = (value: unknown) => ({
  // biome-ignore lint/suspicious/noThenProperty: answers at once, so a frame settles.
  then: (done: (value: unknown) => void) => void done(value),
});
const said = (frames: Drawn[]) =>
  (frames.at(-1)?.parts ?? [])
    .map((part) => [part.props.children].flat(9))
    .filter((kids) => kids.some((kid) => typeof kid === "string"))
    .map((kids) => kids.join(""));

const world = {
  platform: "android",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
} as const;
const stands = {
  ...session,
  w: session.purchaseCopy,
  TextInput: "View",
  Button: "View",
  HumText: "View",
  Note: "View",
};

function split(source: Record<string, unknown>, vendors: unknown[] = []) {
  const offers = () => ready({ ok: true, value: { vendors } });
  const catalogue = { partVendors: () => ({ offers }) };
  const screen = mount(
    world,
    "parts/PhonePurchaseAllocations.tsx",
    "PhonePurchaseAllocations",
    {
      ...stands,
      empty: () => ({ offer: "", units: "", jobs: {} }),
      Pressable: "View",
      Icon: "View",
      ui: {},
    },
    ["parts/PurchaseFixtureScreen.tsx", "parts/purchase-code.tsx"],
  );
  const show = () =>
    screen.show(() => ({
      api: {},
      catalogue,
      site: "site-1",
      sources: [
        {
          id: "request-1",
          version: 1,
          part_id: "part-1",
          part_name: "Conveyor V-Belt",
          terms: { stock_units: 8 },
          allocation_jobs: [],
          ...source,
        },
      ],
      online: true,
      onBack: () => {},
      onSaved: () => {},
      refresh: () => {},
      loading: false,
    }));
  return {
    show,
    type(units: string) {
      const field = show()
        .at(-1)
        ?.parts.find((part) => part.props.keyboardType === "number-pad");
      assert.ok(field, "no units field");
      (field.props.onChangeText as (units: string) => void)(units);
      return said(show()).find((line) => line.includes("Remaining")) ?? "";
    },
  };
}

test("Remaining on the phone follows the units typed and never goes below zero", () => {
  const form = split({ allocation_remaining: 8 });
  const typed = (units: string) =>
    form.type(units).split(" · ").slice(-2).join(" · ");
  assert.equal(typed("4"), "Assigned 4 · Remaining 4");
  assert.equal(typed("8"), "Assigned 8 · Remaining 0");
  assert.equal(typed("12"), "Assigned 12 · Remaining 0");
  assert.equal(typed(""), "Assigned 0 · Remaining 8");
  // All 8 assigned is a complete draft, not a request with no balance left.
  form.type("8");
  assert.ok(!said(form.show()).includes(session.purchaseCopy.noBalance));
});

test("a wrong quantity on the phone is named under the field to correct", async () => {
  const form = split(
    {
      allocation_remaining: 8,
      allocation_jobs: [{ work_order_id: "job-1", code: "WO-1", units: 8 }],
    },
    ["one", "two"].map((id) => ({
      id,
      vendor_id: id,
      vendor_name: id,
      part_id: "part-1",
      last_price: "1.00",
    })),
  );
  form.show();
  // The vendor offers arrive a moment after the first frame.
  await new Promise(setImmediate);
  const { allocationError, units, vendor, addVendor, reviewOrders } =
    session.purchaseCopy;
  const parts = () => form.show().at(-1)?.parts ?? [];
  const inputs = () =>
    parts().filter((part) => part.props.keyboardType === "number-pad");
  const choices = () =>
    parts().filter((part) => part.props.accessibilityRole === "button");
  const call = (handler: unknown, ...args: unknown[]) => {
    assert.ok(typeof handler === "function", "nothing to press or type in");
    handler(...args);
  };
  const choose = (at: number) => call(choices()[at]?.props.onPress);
  const type = (at: number, value: string) =>
    call(inputs()[at]?.props.onChangeText, value);
  const press = (label: string) =>
    call(
      parts().find(
        (part) => part.props.onPress && part.props.children === label,
      )?.props.onPress,
    );
  /** The labels and the message on screen, in reading order. */
  const review = () => {
    press(reviewOrders);
    const lines = said(form.show()).filter((line) =>
      [allocationError, units, vendor].includes(line),
    );
    return {
      lines,
      choices: choices().map((part) => part.props.accessibilityHint),
      hinted: inputs().map((part) => part.props.accessibilityHint),
    };
  };
  const none = undefined;

  assert.deepEqual(review(), {
    lines: [vendor, allocationError, units],
    choices: [allocationError, allocationError],
    hinted: [none, none],
  });
  choose(0);
  type(0, "8");
  press(addVendor);
  choose(3);
  type(2, "1");
  assert.deepEqual(review(), {
    lines: [vendor, units, allocationError, vendor, units],
    choices: [none, none, none, none],
    hinted: [allocationError, none, none, none],
  });
  type(0, "7");
  type(1, "8");
  assert.deepEqual(review().hinted, [none, allocationError, none, none]);
});

test("a line with no recorded pack count says Packs Unavailable on the phone", () => {
  const line = (id: string, packs: number | null) => ({
    id,
    part_name: id,
    jobs: [],
    terms: {
      packs,
      stock_units: 12,
      total_cost: "144.00",
      currency: "USD",
      expected_date: null,
    },
  });
  const answer = {
    kind: "ok",
    value: {
      order: { id: "order-1", version: 1, status: "dispatched" },
      vendor_name: "Example Seal Supply",
      available_actions: [],
      lines: [line("Seal", null), line("Filter", 2)],
    },
  };
  const screen = mount(
    world,
    "parts/PhoneAllocatedOrder.tsx",
    "PhoneAllocatedOrder",
    { ...stands, AbortController },
    ["parts/purchase-code.tsx"],
  );
  const lines = said(
    screen.show(() => ({
      api: { allocatedOrder: () => ready(answer) },
      site: "site-1",
      zone: "America/Chicago",
      id: "order-1",
      online: true,
      revision: 0,
      onOpenRequest: () => {},
      onReceiptUnconfirmed: () => {},
    })),
  ).filter((text) => text.includes("Packs"));
  assert.deepEqual(lines, [
    "Stock units 12 · Packs Unavailable · 144.00 USD",
    "Stock units 12 · Packs 2 · 144.00 USD",
  ]);
});
