import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { purchaseCopy } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";
import { leave, problem, question, settle, type } from "./drive-form.ts";

const { LivePurchaseDraft } = await import("../src/LivePurchaseDraft.tsx");

const SITE = "a0000000-0000-4000-8000-000000000001";
const REQUEST = "b0000000-0000-4000-8000-000000000001";
const ORDER = "e0000000-0000-4000-8000-000000000001";
const PART = "f0000000-0000-4000-8000-000000000001";

const terms = {
  vendor_id: "c0000000-0000-4000-8000-000000000001",
  part_vendor_id: "c0000000-0000-4000-8000-000000000002",
  stock_units: 10,
  packs: 1,
  pack_size: 10,
  pack_price: "84.00",
  total_cost: "84.00",
  whole_pack_only: true,
  currency: "USD",
  expected_date: "2026-08-14",
};
const order = {
  id: ORDER,
  site_id: SITE,
  version: 3,
  part: "Conveyor bearing",
  vendor: "Northwind Bearings",
  status: "approved" as const,
  currency: "USD",
  lead_days: 4,
  terms,
};
const record = {
  id: REQUEST,
  code: "PR-0012",
  site_id: SITE,
  version: 2,
  status: "approved" as const,
  terms,
  part_id: PART,
  part_bin_id: "d0000000-0000-4000-8000-000000000001",
  part_name: "Conveyor bearing",
  part_unit: "each",
  vendor_name: "Northwind Bearings",
  jobs: [],
  available_actions: ["edit"],
  order: null,
};

const realFetch = globalThis.fetch;
/** Each change sent to the server, and the answer it still waits for. */
let changes: { body: unknown; answer: (reply: Response) => void }[] = [];

beforeEach(() => {
  changes = [];
  globalThis.fetch = async (_input, init) => {
    if ((init?.method ?? "GET") === "GET")
      return Response.json({ vendors: [], can_manage: false });
    return new Promise<Response>((answer) => {
      changes.push({ body: JSON.parse(String(init?.body)), answer });
    });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
});

const find = (tree: unknown, match: (element: Drawn) => boolean) => {
  const found = elements(tree).find(match);
  assert.ok(found, "nothing drawn matches");
  return found;
};
const units = (tree: unknown) =>
  find(tree, (e) => e.type === "input" && e.props.inputMode === "numeric");
const submit = (tree: unknown) =>
  find(tree, (e) => e.type === "button" && e.props.type === "submit");
const alertText = (tree: unknown) =>
  JSON.stringify(
    elements(tree)
      .filter((e) => e.props.role === "alert")
      .map((e) => elements(e).map((inner) => inner.props.children)),
  );

function open() {
  const saved: unknown[] = [];
  let cancelled = 0;
  const event = { preventDefault() {} };
  const page = mount(
    LivePurchaseDraft as Drawn["type"],
    {
      site: { id: SITE, currency: "USD", time_zone: "America/Chicago" },
      parts: {},
      jobs: undefined,
      record,
      before: order,
      onSave: (value: unknown) => saved.push(value),
      onCancel: () => {
        cancelled += 1;
      },
    },
    ({ type, props }) =>
      type === "form" ? { requestSubmit: () => props.onSubmit(event) } : null,
  );
  const send = () =>
    find(page.tree(), (e) => e.type === "form").props.onSubmit(event);
  return { page, saved, send, cancelled: () => cancelled };
}

describe("a purchase change while it is being sent (#1357)", () => {
  it("is sent once, can't be edited and shows it is busy until the answer", async () => {
    const { page, saved, send } = open();
    units(page.tree()).props.onChange({ target: { value: "20" } });
    assert.equal(units(page.tree()).props.disabled, false);

    void send();
    void send();
    await settle();
    assert.equal(changes.length, 1);
    assert.deepEqual(changes[0]?.body, { version: 3, units: 20 });

    const sending = page.tree();
    assert.equal(units(sending).props.value, "20");
    for (const field of elements(sending).filter((e) => e.type === "input"))
      assert.equal(field.props.disabled, true);
    assert.equal(submit(sending).props.disabled, true);
    assert.equal(submit(sending).props["aria-busy"], true);

    changes[0]?.answer(Response.json({ request: record }));
    await settle();
    await settle();
    assert.equal(saved.length, 1);
    assert.equal(changes.length, 1);
  });

  it("keeps the number typed and says so when the change is not saved", async () => {
    const { page, saved, send } = open();
    units(page.tree()).props.onChange({ target: { value: "20" } });
    void send();
    await settle();
    changes[0]?.answer(Response.json({ error: "internal" }, { status: 500 }));
    await settle();
    await settle();

    const failed = page.tree();
    assert.equal(saved.length, 0);
    assert.equal(units(failed).props.value, "20");
    assert.equal(units(failed).props.disabled, false);
    assert.equal(submit(failed).props["aria-busy"], undefined);
    assert.ok(alertText(failed).includes(t("web.purchases.changeFailed")));

    void send();
    await settle();
    assert.equal(changes.length, 2);
  });

  it("is sent again by Try again, not only read again", async () => {
    const { page, saved, send } = open();
    units(page.tree()).props.onChange({ target: { value: "20" } });
    void send();
    await settle();
    changes[0]?.answer(Response.json({ error: "internal" }, { status: 500 }));
    await settle();
    await settle();

    one(page.tree(), "TryAgain").props.onClick();
    await settle();
    assert.equal(changes.length, 2);
    assert.deepEqual(changes[1]?.body, changes[0]?.body);
    changes[1]?.answer(Response.json({ request: record }));
    await settle();
    await settle();
    assert.equal(saved.length, 1);
    assert.ok(
      !alertText(page.tree()).includes(t("web.purchases.changeFailed")),
    );
  });
});

describe("a purchase change that isn't right or isn't sent (#1360)", () => {
  const label = purchaseCopy.units;
  const wrong = t("web.purchases.invalidUnits");

  it("says a wrong number once the field is left or Enter is pressed", () => {
    const { page } = open();
    type(page, label, "0");
    assert.equal(problem(page.tree(), label), undefined);
    leave(page, label, "press");
    assert.equal(problem(page.tree(), label), undefined);
    leave(page, label, "keyboard");
    assert.equal(problem(page.tree(), label), wrong);
    type(page, label, "20");
    assert.equal(problem(page.tree(), label), undefined);

    type(page, label, "0");
    units(page.tree()).props.onKeyDown({ key: "Enter" });
    assert.equal(problem(page.tree(), label), wrong);
  });

  it("asks before what was entered is lost", () => {
    const { page, cancelled } = open();
    const cancel = () =>
      find(
        page.tree(),
        (e) => e.type === "button" && e.props.children === purchaseCopy.cancel,
      ).props.onClick();
    cancel();
    assert.equal(cancelled(), 1, "nothing entered, nothing asked");
    type(page, label, "20");
    cancel();
    assert.equal(cancelled(), 1);
    question(page)?.props.onStay();
    assert.equal(units(page.tree()).props.value, "20");
    cancel();
    question(page)?.props.onLeave();
    assert.equal(cancelled(), 2);
  });
});
