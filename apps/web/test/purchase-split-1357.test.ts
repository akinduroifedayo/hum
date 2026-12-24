import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { purchaseCopy as w } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";

const { LivePurchaseAllocations } = await import(
  "../src/LivePurchaseAllocations.tsx"
);

const SITE = "a0000000-0000-4000-8000-000000000001";
const REQUEST = "b0000000-0000-4000-8000-000000000001";
const VENDOR = "c0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000002";
const PART = "f0000000-0000-4000-8000-000000000001";
const ORDER = "e0000000-0000-4000-8000-000000000001";

const source = {
  id: REQUEST,
  code: "PR-0012",
  site_id: SITE,
  version: 2,
  status: "approved",
  terms: { stock_units: 2, total_cost: "84.00", currency: "USD" },
  part_id: PART,
  part_name: "Conveyor bearing",
  jobs: [],
  allocation_remaining: 2,
};
const offer = {
  id: OFFER,
  site_id: SITE,
  part_id: PART,
  vendor_id: VENDOR,
  vendor_name: "Northwind Bearings",
  vendor_scope: "shared",
  vendor_site_id: null,
  vendor_part_number: null,
  is_preferred: true,
  pack_size: 1,
  pack_unit: null,
  whole_pack_only: false,
  currency: "USD",
  last_price: "42.00",
  unit_price: "42.00",
  unit_price_exact: true,
  lead_time_days: 4,
  expected_arrival_date: "2026-08-14",
};
const preview = {
  token: "example-review",
  preview: [
    {
      vendor_id: VENDOR,
      currency: "USD",
      total_minor: "8400",
      status: "approved",
      lines: [
        {
          request_id: REQUEST,
          units: 2,
          terms: { ...source.terms, expected_date: "2026-08-14" },
        },
      ],
    },
  ],
};

const realFetch = globalThis.fetch;
let vendors: unknown[] = [];
let saves: { batch_id: string }[] = [];
let saveStatus = 200;

beforeEach(() => {
  vendors = [offer];
  saves = [];
  saveStatus = 200;
  globalThis.fetch = async (input, init) => {
    if ((init?.method ?? "GET") === "GET")
      return Response.json({ order_date: "2026-08-10", vendors });
    if (String(input).endsWith("/preview")) return Response.json(preview);
    saves.push(JSON.parse(String(init?.body)));
    return Response.json({ orders: [{ id: ORDER }] }, { status: saveStatus });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
});

async function open(sources: unknown[]) {
  const saved: string[] = [];
  const props = {
    site: SITE,
    sources,
    online: true,
    loading: false,
    onBack() {},
    onSaved: (id: string) => saved.push(id),
    refresh() {},
  };
  const page = mount(LivePurchaseAllocations as Drawn["type"], props);
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      page.tree();
      await new Promise((done) => setImmediate(done));
    }
  };
  await settle();
  const button = (text: string) =>
    elements(page.tree()).find(
      (e) => e.type === "button" && [e.props.children].flat().includes(text),
    );
  return {
    saved,
    settle,
    button,
    rows: () =>
      elements(page.tree()).filter((e) => nameOf(e) === "AllocationRow"),
    says: (text: string) =>
      elements(page.tree()).some(
        (e) =>
          nameOf(e) === "PurchaseFoot" &&
          JSON.stringify(e.props.note ?? "").includes(text),
      ),
    async press(text: string) {
      const found = button(text);
      assert.ok(found, `no ${text} button`);
      assert.equal(found.props.disabled, false);
      found.props.onClick();
      await settle();
    },
    async reread(next: unknown[]) {
      page.update({ ...props, sources: next });
      await settle();
    },
  };
}

describe("splitting a request across vendors (#1357)", () => {
  it("says why a request with nothing left can't be split", async () => {
    const page = await open([{ ...source, allocation_remaining: 0 }]);
    assert.equal(page.button(w.reviewOrders)?.props.disabled, true);
    assert.ok(page.says(w.noBalance));
    assert.equal(page.rows().length, 0);
  });

  it("says why it can't be split when no vendor offers the part", async () => {
    vendors = [];
    const page = await open([source]);
    assert.equal(page.button(w.reviewOrders)?.props.disabled, true);
    assert.ok(page.says(w.noOffers));
  });

  it("sends the same reviewed split again when its first answer was lost", async () => {
    const page = await open([source]);
    page.rows()[0]?.props.onChange({ offer: OFFER, units: "2", jobs: {} });
    await page.press(w.reviewOrders);
    saveStatus = 500;
    await page.press(w.saveOrders);
    assert.deepEqual(page.saved, []);

    // The orders were made all the same, so the next read has nothing left.
    await page.reread([{ ...source, version: 3, allocation_remaining: 0 }]);
    saveStatus = 200;
    await page.press(w.saveOrders);
    assert.deepEqual(page.saved, [ORDER]);
    assert.equal(saves.length, 2);
    assert.equal(saves[0]?.batch_id, saves[1]?.batch_id);
  });
});
