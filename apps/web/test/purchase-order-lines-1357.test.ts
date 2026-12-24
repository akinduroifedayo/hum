import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { purchaseCopy as w } from "@hum/session";
import {
  button,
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

describe("leaving an amendment to an order made from several requests", () => {
  async function amend() {
    order.can_edit = true;
    order.vendors = [{ id: "vendor-2", name: "Lakeside Supply" }];
    const { view: page } = await open(line("Bearing", "24300"));
    button(page.tree(), w.edit).props.onClick();
    return page;
  }
  type Page = Awaited<ReturnType<typeof amend>>;
  const press = (page: Page, text: string) =>
    button(page.tree(), text).props.onClick();
  /** The form's own button: Review amendment, then Save. */
  const sends = (page: Page, text: string) =>
    elements(page.tree()).find(
      ({ type, props }) =>
        type === "button" && [props.children].flat().includes(text),
    );
  const send = (page: Page) => sends(page, w.review)?.props.onClick();
  const amending = (page: Page) =>
    elements(page.tree()).some(({ props }) => props.label === w.units);

  /** Each way out, and whether it has been taken. */
  const ways = {
    [w.cancel]: (page: Page) => !amending(page),
    [w.back]: () => closed === 1,
  };
  const changes = {
    [w.units]: "6",
    [w.expected]: "2026-08-20",
    [w.vendor]: "vendor-2",
  };

  for (const [way, left] of Object.entries(ways)) {
    it(`${way}: goes at once while nothing was changed`, async () => {
      const page = await amend();
      type(page, w.units, "6");
      type(page, w.units, "4");
      press(page, way);
      assert.equal(question(page), undefined);
      assert.ok(left(page));
    });

    for (const [label, value] of Object.entries(changes))
      it(`${way}: asks before a changed ${label} is lost`, async () => {
        const page = await amend();
        type(page, label, value);
        press(page, way);
        assert.ok(!left(page));
        question(page)?.props.onStay();
        assert.equal(question(page), undefined);
        assert.equal(field(page.tree(), label).props.value, value);

        press(page, way);
        assert.ok(question(page), "asks again");
        question(page)?.props.onLeave();
        assert.equal(question(page), undefined);
        assert.ok(left(page));
      });

    it(`${way}: asks after Review amendment too, if something was changed`, async () => {
      const untouched = await amend();
      send(untouched);
      await settle();
      assert.ok(sends(untouched, w.save));
      press(untouched, way);
      assert.equal(question(untouched), undefined);
      assert.ok(left(untouched));

      closed = 0;
      const page = await amend();
      type(page, w.units, "6");
      send(page);
      await settle();
      press(page, way);
      assert.ok(!left(page));
      question(page)?.props.onStay();
      assert.ok(sends(page, w.save), "the review is still there");
      press(page, way);
      question(page)?.props.onLeave();
      assert.ok(left(page));
    });

    it(`${way}: waits while the change is being sent`, async () => {
      const page = await amend();
      type(page, w.units, "6");
      globalThis.fetch = () => new Promise(() => {});
      send(page);
      assert.equal(button(page.tree(), way).props.disabled, true);
      assert.deepEqual(
        fields(page.tree()).filter(({ props }) => props.id === "row"),
        [],
      );
    });

    it(`${way}: the question goes when access does, with the change`, async () => {
      const page = await amend();
      type(page, w.units, "6");
      press(page, way);
      assert.ok(question(page));
      order.can_edit = false;
      Object.assign(globalThis.document as unknown as EventTarget, {
        visibilityState: "visible",
      });
      (globalThis.document as unknown as EventTarget).dispatchEvent(
        new Event("visibilitychange"),
      );
      for (let i = 0; i < 10; i++) {
        page.tree();
        await settle();
      }
      assert.ok(!amending(page));
      assert.equal(question(page), undefined);
      assert.equal(closed, 0);
    });
  }
});
