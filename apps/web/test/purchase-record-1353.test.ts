import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { purchaseCopy } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { LivePurchases } = await import("../src/LivePurchases.tsx");

const SITE = "a0000000-0000-4000-8000-000000000001";
const WANTED = "b0000000-0000-4000-8000-000000000001";
const OTHER = "b0000000-0000-4000-8000-000000000002";
const ORDER = "e0000000-0000-4000-8000-000000000001";
const root = `/api/sites/${SITE}/purchase-requests`;

const request = (id: string, code: string, vendor: string) => ({
  id,
  code,
  site_id: SITE,
  version: 1,
  status: "pending",
  terms: {
    vendor_id: "c0000000-0000-4000-8000-000000000001",
    total_cost: "84.00",
    stock_units: 2,
    currency: "USD",
    lead_time_days: 4,
  },
  part_bin_id: "d0000000-0000-4000-8000-000000000001",
  part_name: "Conveyor bearing",
  part_unit: "each",
  bin_name: "A-04",
  vendor_name: vendor,
  jobs: [],
  allocation_remaining: 2,
  available_actions: ["approve", "reject", "edit"],
  order: null,
});
const wanted = request(WANTED, "PR-0012", "Northwind Bearings");
const other = request(OTHER, "PR-0011", "Example Seal Supply");

/** What was sent to the server, reads and writes. */
let sent: { method: string; path: string }[] = [];
let record: { status: number; body?: unknown };
let list: { status: number; rows?: unknown[] };
/** The page shows the list or a record, not both. */
let oneColumn = false;

const before = {
  document: globalThis.document,
  matchMedia: globalThis.matchMedia,
  fetch: globalThis.fetch,
};
beforeEach(() => {
  sent = [];
  oneColumn = false;
  record = { status: 200, body: { request: wanted } };
  list = { status: 200, rows: [wanted, other] };
  Object.assign(globalThis, {
    document: {
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      visibilityState: "visible",
      activeElement: null,
      body: null,
    },
    matchMedia: () => ({
      matches: oneColumn,
      addEventListener() {},
      removeEventListener() {},
    }),
    fetch: async (input: unknown, init?: { method?: string }) => {
      const { pathname } = new URL(String(input), "http://hum.test");
      sent.push({ method: init?.method ?? "GET", path: pathname });
      if (pathname === root)
        return Response.json(
          { requests: list.rows ?? [], next: null },
          { status: list.status },
        );
      return Response.json(record.body ?? {}, { status: record.status });
    },
  });
});
afterEach(() => {
  unmountAll();
  Object.assign(globalThis, before);
});

async function open(props: Props = {}) {
  const now = {
    site: { id: SITE, name: "North plant", currency: "USD", time_zone: "UTC" },
    online: true,
    viewer: {},
    initialId: WANTED,
    prepare: true,
    parts: {},
    ...props,
  };
  const page = mount(LivePurchases as Drawn["type"], now);
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      page.tree();
      await new Promise((done) => setImmediate(done));
    }
  };
  await settle();
  const words = (value: unknown): string =>
    Array.isArray(value)
      ? value.map(words).join("")
      : value && typeof value === "object" && "props" in value
        ? words((value as Drawn).props.children)
        : typeof value === "string" || typeof value === "number"
          ? String(value)
          : "";
  const button = (text: string) =>
    elements(page.tree()).find(
      (element) =>
        element.type === "button" &&
        words(element.props.children).trim().startsWith(text),
    );
  return {
    settle,
    button,
    /** What the app knows about the person or the connection changes. */
    async change(next: Props) {
      page.update({ ...now, ...next });
      await settle();
    },
    async press(text: string) {
      const found = button(text);
      assert.ok(found, `no ${text} button`);
      found.props.onClick({ currentTarget: {} });
      await settle();
    },
    async tab(id: "requests" | "orders") {
      const tabs = elements(page.tree()).find(
        (element) => element.props.selectedKeys && element.props["aria-label"],
      );
      tabs?.props.onSelectionChange(new Set([id]));
      await settle();
    },
    /** What the page says beside the list. */
    alert: () =>
      elements(page.tree())
        .filter((element) => element.type === "p")
        .filter((element) => element.props.role === "alert")
        .map((element) => element.props.children),
    says: (text: string) =>
      elements(page.tree()).some(
        ({ type, props }) => type === "p" && props.children === text,
      ),
    listed: () =>
      elements(page.tree()).flatMap((element) =>
        element.props["data-purchase-row"]
          ? [element.props["data-purchase-row"]]
          : [],
      ),
    row: (id: string) =>
      elements(page.tree()).find(
        (element) => element.props["data-purchase-row"] === id,
      )?.props,
    /** The parts it draws of this name, by their props. */
    parts: (name: string) =>
      elements(page.tree())
        .filter((element) => nameOf(element) === name)
        .map((element) => element.props),
    /** The commands a record offers. */
    commands: () => ["Approve", "Reject"].filter((text) => button(text)),
  };
}
const writes = () => sent.filter((call) => call.method !== "GET");

const refusedWords =
  "These records aren’t available to you. Ask an Admin for access.";

describe("A purchase opened by its own link (#1353)", () => {
  it("shows the record and its commands when it loads", async () => {
    const page = await open();
    assert.deepEqual(page.listed(), [WANTED, OTHER]);
    assert.deepEqual(page.commands(), ["Approve", "Reject"]);
    assert.ok(page.button("New request"));
  });

  it("says who can help when only that record is refused", async () => {
    record = { status: 404 };
    const page = await open();
    assert.deepEqual(page.alert(), [refusedWords]);
    assert.deepEqual(page.listed(), [OTHER]);
    assert.deepEqual(page.commands(), []);
  });

  it("closes the whole page when the role or the sign-in is refused", async () => {
    for (const status of [401, 403]) {
      record = { status };
      const page = await open();
      assert.deepEqual(page.listed(), [], String(status));
      assert.equal(page.button("New request"), undefined, String(status));
      assert.deepEqual(page.commands(), []);
      assert.ok(page.parts("PurchasesNotLoaded").length);
    }
    assert.deepEqual(writes(), []);
  });

  it("offers no command for a record that did not load, from any way back to it", async () => {
    record = { status: 500 };
    list.rows = [wanted];
    oneColumn = true;
    const page = await open();
    assert.deepEqual(page.alert(), ["This purchase didn’t load."]);
    assert.deepEqual(page.commands(), []);
    await page.press("Back to Purchases");
    assert.deepEqual(page.commands(), []);
    await page.tab("orders");
    await page.tab("requests");
    assert.deepEqual(page.listed(), [WANTED]);
    assert.deepEqual(page.commands(), []);
    assert.deepEqual(writes(), []);
  });

  it("goes Back to the list as it was searched and filtered", async () => {
    oneColumn = true;
    const page = await open({ initialId: undefined });
    page.parts("RecordSearch")[0]?.onChange("bearing");
    page
      .parts("MenuOption")
      .find((option) => option.id === "pending")
      ?.onPick();
    page.row(OTHER)?.onClick({ currentTarget: {} });
    await page.settle();
    assert.deepEqual(page.commands(), ["Approve", "Reject"]);
    await page.press("Back to Purchases");
    assert.equal(page.parts("RecordSearch")[0]?.query, "bearing");
    assert.deepEqual(page.parts("ChipMenuRows")[0]?.selected, ["pending"]);
  });

  it("offers its commands once a second try loads it", async () => {
    record = { status: 500 };
    const page = await open();
    record = { status: 200, body: { request: wanted } };
    page.parts("TryAgain")[0]?.onClick();
    await page.settle();
    assert.deepEqual(page.commands(), ["Approve", "Reject"]);
  });

  it("keeps New request to people who prepare purchases, online", async () => {
    record = { status: 500 };
    assert.ok((await open()).button("New request"));
    assert.equal(
      (await open({ prepare: false })).button("New request"),
      undefined,
    );
    assert.equal(
      (await open({ parts: undefined })).button("New request"),
      undefined,
    );
    const offline = await open({ online: false });
    assert.equal(offline.button("New request"), undefined);
    assert.deepEqual(offline.listed(), []);
    assert.deepEqual(offline.commands(), []);
  });

  it("takes an open new request away, unsent, once the person may not prepare purchases", async () => {
    const page = await open();
    await page.press("New request");
    assert.equal(page.parts("LivePurchaseDraft").length, 1);
    await page.change({ prepare: false });
    assert.equal(page.parts("LivePurchaseDraft").length, 0);
    assert.equal(page.button("New request"), undefined);
    assert.deepEqual(writes(), []);
  });

  it("combines requests only for people who prepare, and never without fresh sources", async () => {
    record = { status: 500 };
    const reader = await open({ prepare: false });
    assert.equal(reader.parts("Checkbox").length, 0);
    const page = await open();
    // The purchase that didn't load has no tick box, so only the other has one.
    const ticks = page.parts("Checkbox");
    assert.equal(ticks.length, 1);
    ticks[0]?.onChange(true);
    await page.press("Combine requests · 1");
    // Neither loads when it is asked for again, so there is nothing to send.
    const [pane] = page.parts("LivePurchaseAllocations");
    assert.deepEqual(pane?.sources, []);
    assert.equal(pane?.loading, false);
    assert.deepEqual(writes(), []);
  });
});

describe("why a purchase can't be approved here, on its page", () => {
  const usd = wanted.terms;
  const cad = { ...usd, currency: "CAD" };
  const order = { id: ORDER, version: 1, status: "pending" };
  const cases: [string, "requests" | "orders", object, boolean][] = [
    ["a request in the site's currency", "requests", { terms: usd }, true],
    ["a request in another currency", "requests", { terms: cad }, false],
    [
      "an order in the site's currency",
      "orders",
      { terms: usd, order: { ...order, terms: usd } },
      true,
    ],
    [
      "an order whose request was in another currency",
      "orders",
      { terms: cad, order: { ...order, terms: usd } },
      false,
    ],
  ];
  for (const [name, tab, own, said] of cases)
    it(`${name}: ${said ? "names" : "doesn't name"} the limit`, async () => {
      const shown = { ...wanted, ...own, available_actions: ["reject"] };
      record = { status: 200, body: { request: shown } };
      list.rows = [shown];
      const page = await open();
      await page.tab(tab);
      page.row(WANTED)?.onClick({ currentTarget: {} });
      await page.settle();
      assert.deepEqual(page.commands(), ["Reject"]);
      assert.equal(page.says(purchaseCopy.over), said);
    });
});
