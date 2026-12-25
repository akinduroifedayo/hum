import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { at } from "./phone-purchases-1357-draw.ts";
import {
  heard,
  isPress,
  saidBy,
  tap,
  typeIn,
} from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// The phone's Split and order screens, rendered as shipped (#1121 slots 20
// and 22): Remaining follows the units being typed, and a line with no pack
// count says Unavailable.

const ready = (
  value: unknown,
): { then: (done: (v: unknown) => unknown) => unknown } => ({
  // biome-ignore lint/suspicious/noThenProperty: answers at once, so a frame settles.
  then: (done: (value: unknown) => unknown) => ready(done(value)),
});
/** What a person reads, without the names of the controls. */
const said = (drawn: Drawn) => heard(drawn).filter((line) => !/^\[/.test(line));
const onAndroid = { platform: "android" } as const;
const leave = { to: "PR-0012", onPress: () => {} };
const words = session.purchaseCopy;

function split(
  source: Record<string, unknown>,
  vendors: unknown[] = [],
  api: Record<string, unknown> = {},
) {
  const offers = () => Promise.resolve({ ok: true, value: { vendors } });
  const draw = at("PhonePurchaseAllocations.tsx", "PhonePurchaseAllocations", {
    ...onAndroid,
    extra: { AbortController, newDeviceId: () => "batch-1" },
  });
  const catalogue = { partVendors: () => ({ offers }) };
  const show = () =>
    draw({
      api,
      catalogue,
      leave,
      site: "site-1",
      siteName: "Main Plant",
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
      onChanged: () => {},
      onSaved: () => {},
      refresh: () => {},
      loading: false,
    });
  return {
    show,
    /** The page once the vendor offers, which arrive a moment later, are in. */
    async settled() {
      show();
      await new Promise(setImmediate);
      return show();
    },
    type(units: string) {
      typeIn(show(), words.units, units);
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
  assert.ok(!said(form.show()).includes(words.noBalance));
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
  await form.settled();
  const inputs = () =>
    form
      .show()
      .parts.filter(
        (part) =>
          typeof part.type === "function" && part.type.name === "TextInput",
      );
  const type = (index: number, value: string) => {
    const change = inputs()[index]?.props.onChangeText;
    assert.ok(typeof change === "function", "nothing to type in");
    change(value);
  };
  /** Picks a vendor in the last row, which is the one just added. */
  const choose = (vendor: string) => {
    const choice = form
      .show()
      .parts.filter((part) => isPress(part) && saidBy(part) === vendor)
      .at(-1);
    assert.ok(choice, `no vendor ${vendor}`);
    (choice.props.onPress as () => void)();
  };
  /** The labels and the message on the page, in reading order. */
  const review = () => {
    tap(form.show(), words.reviewOrders);
    return said(form.show()).flatMap((line) => {
      if (line.includes(words.allocationError)) return ["wrong"];
      if (line === words.vendor) return ["vendor"];
      if (line.startsWith(`${words.units} =`)) return ["units"];
      return line.includes(words.jobUnits) ? ["job"] : [];
    });
  };

  assert.deepEqual(review(), ["vendor", "wrong", "units", "job"]);
  choose("one");
  type(0, "8");
  tap(form.show(), words.addVendor);
  choose("two");
  type(2, "1");
  assert.deepEqual(review(), [
    ...["vendor", "units", "wrong", "job"],
    ...["vendor", "units", "job"],
  ]);
  type(0, "7");
  type(1, "8");
  assert.deepEqual(review(), [
    ...["vendor", "units", "job", "wrong"],
    ...["vendor", "units", "job"],
  ]);
});

test("a chosen vendor on the phone shows its date, packs and cost, and the review says why approval is needed", async () => {
  const form = split(
    { allocation_remaining: 8 },
    [
      {
        id: "offer-1",
        vendor_id: "vendor-1",
        vendor_name: "Example Seal Supply",
        part_id: "part-1",
        pack_size: 5,
        whole_pack_only: true,
        last_price: "12.00",
        currency: "USD",
        expected_arrival_date: "2026-12-23",
      },
    ],
    {
      previewAllocation: () =>
        Promise.resolve({
          kind: "ok",
          value: {
            token: "token",
            preview: [
              {
                vendor_id: "vendor-1",
                status: "pending",
                approval_reasons: ["cost"],
                total_minor: "2400",
                currency: "USD",
                lines: [],
              },
            ],
          },
        }),
    },
  );
  await form.settled();
  const terms = () =>
    said(form.show()).filter((line) => /^(Packs|Expected)/.test(line));
  assert.deepEqual(terms(), []);
  tap(form.show(), "Example Seal Supply");
  assert.deepEqual(terms(), ["Expected arrival 2026-12-23"]);
  form.type("8");
  assert.deepEqual(terms(), [
    "Packs 2 · Stock units 10",
    "Expected arrival 2026-12-23 · Total 24.00 USD",
  ]);
  tap(form.show(), words.reviewOrders);
  await new Promise(setImmediate);
  const page = said(form.show()).join("\n");
  assert.match(page, /24\.00 USD/);
  assert.match(page, /Pending · Fresh approval required · Higher cost/);
});

for (const combined of [false, true])
  test(`receiving ${combined ? "a combined" : "an"} order on the phone totals packs, loose and damaged units`, () => {
    const terms = { pack_size: 5, whole_pack_only: false };
    const { packs, loose, damaged } = session.receivingCopy;
    const receiving = { enabled: true, due: 12, jobs: [], history: [] };
    const name = combined
      ? "PhoneAllocatedReceiving"
      : "PhonePurchaseReceiving";
    const draw = at(`${name}.tsx`, name, onAndroid);
    const show = () =>
      draw({
        api: {},
        leave,
        siteName: "Main Plant",
        order: combined
          ? {
              order: { id: "order-1", site_id: "site-1" },
              vendor_name: "Example Seal Supply",
              lines: [{ id: "line-1", part_name: "Seal", terms, receiving }],
            }
          : { id: "order-1", part: "Seal", terms, receiving },
        online: true,
        onChanged: () => {},
      });
    const total = () =>
      said(show()).filter((line) => line.startsWith("Total received"));
    assert.deepEqual(total(), []);
    typeIn(show(), packs, "2");
    typeIn(show(), loose, "2");
    assert.deepEqual(total(), ["Total received · 12 stock units"]);
    typeIn(show(), damaged, "2");
    assert.deepEqual(total(), [
      "Total received · 12 stock units (includes 2 damaged)",
    ]);
    typeIn(show(), damaged, "13");
    assert.deepEqual(total(), []);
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
      total_minor: "14400",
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
  const lines = said(
    at(
      "PhoneAllocatedOrder.tsx",
      "PhoneAllocatedOrder",
      onAndroid,
    )({
      api: { allocatedOrder: () => ready(answer) },
      leave,
      inner: { current: null },
      site: "site-1",
      siteName: "Main Plant",
      zone: "America/Chicago",
      currency: "USD",
      id: "order-1",
      online: true,
      revision: 0,
      message: null,
      onChanged: () => {},
      onOpenRequest: () => {},
      onReceiptUnconfirmed: () => {},
    }),
  ).filter((text) => text.includes("Packs"));
  assert.match(
    lines[0] ?? "",
    /^Seal, Stock part, Stock units 12, Packs Unavailable, 144\.00 USD$/,
  );
  assert.match(
    lines[1] ?? "",
    /^Filter, Stock part, Stock units 12, Packs 2, 144\.00 USD$/,
  );
});
