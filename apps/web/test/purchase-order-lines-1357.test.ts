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
import { field, open as fields, question, settle, type } from "./drive-form.ts";

const { LiveAllocatedOrder } = await import("../src/LiveAllocatedOrder.tsx");

const SITE = "a0000000-0000-4000-8000-000000000001";
const ORDER = "e0000000-0000-4000-8000-000000000001";

const line = (part_name: string, total_minor: string, currency = "USD") => ({
  id: `line-${part_name}`,
  request_id: `request-${part_name}`,
  part_name,
  assigned_units: 4,
  jobs: [],
  terms: {
    pack_size: 1,
    whole_pack_only: false,
    pack_price: "10.00",
    unit_price: "10.00",
    unit_price_exact: true,
    packs: null,
    stock_units: 4,
    total_minor,
    total_cost: "40.00",
    currency,
    expected_date: "2026-08-14",
  },
});

const revision = {
  token: "reviewed",
  preview: {
    status: "pending",
    currency: "USD",
    lines: [line("Bearing", "24300")],
  },
};

const realFetch = globalThis.fetch;
const page = globalThis as { document?: unknown };
const realDocument = page.document;
let order: Record<string, unknown> = {};
let closed = 0;

beforeEach(() => {
  page.document = new EventTarget();
  order = {
    order: { id: ORDER, site_id: SITE, status: "pending", version: 1 },
    vendor_name: "Northwind Bearings",
    can_edit: false,
    vendors: [],
    available_actions: ["approve", "reject"],
  };
  closed = 0;
  globalThis.fetch = async (url) =>
    Response.json(String(url).endsWith("/preview") ? revision : order);
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
  page.document = realDocument;
});

async function open(...lines: unknown[]) {
  order.lines = lines;
  const view = mount(LiveAllocatedOrder as Drawn["type"], {
    site: SITE,
    zone: "America/Chicago",
    id: ORDER,
    siteCurrency: "USD",
    online: true,
    close() {
      closed += 1;
    },
    onSaved() {},
  });
  for (let i = 0; i < 10; i++) {
    view.tree();
    await new Promise((done) => setImmediate(done));
  }
  const part = (name: string) =>
    elements(view.tree()).find((element) => nameOf(element) === name)?.props;
  return {
    view,
    head: part("PurchaseHead"),
    order: part("PurchaseLines"),
    foot: JSON.stringify(part("PurchaseFoot")?.note),
  };
}

describe("an order made from several requests (#1357)", () => {
  it("lists every line under one total, which stands beside Approve too", async () => {
    const { head, order, foot } = await open(
      line("Bearing", "24300"),
      line("Shaft seal", "4960"),
      line("Grease", "11760"),
    );
    assert.deepEqual(
      order?.lines.map(({ part }: { part: string }) => part),
      ["Bearing", "Shaft seal", "Grease"],
    );
    assert.equal(order?.total, "410.20 USD");
    assert.deepEqual([head?.total, head?.currency], ["410.20", "USD"]);
    assert.ok(foot.includes(w.total) && foot.includes("410.20"));
  });

  it("makes up no total when the lines are in two currencies", async () => {
    const { head, order, foot } = await open(
      line("Bearing", "24300"),
      line("Shaft seal", "4960", "CAD"),
    );
    assert.equal(order?.lines.length, 2);
    assert.equal(order?.total, undefined);
    assert.equal(head?.total, undefined);
    assert.ok(!foot.includes(w.total));
  });
});

describe("why an order made from several requests can't be approved here", () => {
  const usd = [line("Bearing", "24300"), line("Shaft seal", "4960")];
  const cad = line("Grease", "11760", "CAD");
  const cases: [string, unknown[], string[], boolean][] = [
    ["says the limit is why", usd, ["reject"], true],
    [
      "doesn't when a line is in another currency",
      [...usd, cad],
      ["reject"],
      false,
    ],
    ["doesn't when the first line is", [cad, ...usd], ["reject"], false],
    ["doesn't without lines", [], ["reject"], false],
    ["doesn't when Approve is there", usd, ["approve", "reject"], false],
  ];
  for (const [name, lines, actions, said] of cases)
    it(name, async () => {
      order.available_actions = actions;
      const { view } = await open(...lines);
      const reasons = elements(view.tree()).filter(
        ({ type, props }) => type === "p" && props.children === w.over,
      );
      assert.equal(reasons.length, said ? 1 : 0);
    });
});
