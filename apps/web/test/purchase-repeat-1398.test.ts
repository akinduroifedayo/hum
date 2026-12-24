import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { LivePurchaseDraft } = await import("../src/LivePurchaseDraft.tsx");

const SITE = "a0000000-0000-4000-8000-000000000001";
const PART = "f0000000-0000-4000-8000-000000000001";
const BIN = "d0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000002";
const ALERT = "aa000000-0000-4000-8000-000000000001";
const WORK = "ab000000-0000-4000-8000-000000000001";
const TOKEN = "a".repeat(64);

const terms = {
  vendor_id: "c0000000-0000-4000-8000-000000000001",
  part_vendor_id: OFFER,
  stock_units: 8,
  packs: 8,
  pack_size: 1,
  pack_price: "3.00",
  total_cost: "24.00",
  whole_pack_only: true,
  currency: "USD",
  expected_date: null,
};
const saved = {
  id: "b0000000-0000-4000-8000-000000000001",
  code: "PR-0012",
  site_id: SITE,
  version: 1,
  status: "pending",
  terms,
  part_id: PART,
  part_bin_id: BIN,
  part_name: "Conveyor bearing",
  part_unit: "each",
  vendor_name: "Northwind Bearings",
  jobs: [],
  available_actions: [],
  order: null,
};
const offer = {
  id: OFFER,
  site_id: SITE,
  part_id: PART,
  vendor_id: terms.vendor_id,
  vendor_name: "Northwind Bearings",
  vendor_scope: "local",
  vendor_site_id: SITE,
  vendor_part_number: null,
  is_preferred: true,
  pack_size: 1,
  pack_unit: null,
  whole_pack_only: true,
  last_price: "3.00",
  unit_price: "3.00",
  unit_price_exact: true,
  currency: "USD",
  lead_time_days: null,
  updated_at: "2026-08-01T00:00:00.000Z",
};
const part = {
  id: PART,
  code: "P-0012",
  name: "Conveyor bearing",
  stock_unit: "each",
  storerooms: [
    {
      bins: [
        {
          id: BIN,
          bin_name: "A1",
          storeroom_name: "Main store",
          on_hand: 0,
          available: 0,
          on_order: 0,
        },
      ],
    },
  ],
};
const suggestion = (moreToRequest: number) => ({
  part_id: PART,
  storeroom_id: "ac000000-0000-4000-8000-000000000001",
  part_bin_id: BIN,
  minimum: 4,
  maximum: 8,
  available: 0,
  onOrder: 0,
  matchingPending: 8 - moreToRequest,
  jobShortages: 0,
  moreToRequest,
  jobs: [],
});

type Body = Record<string, unknown> & { operation_id?: string };
const realFetch = globalThis.fetch;
/** What each Submit sent, and what is left to request when the page asks. */
let sent: Body[] = [];
let left = 8;
/** The next Submit's answer: a dropped connection unless a test sets one. */
let answer: () => Response;

beforeEach(() => {
  sent = [];
  left = 8;
  answer = () => {
    throw new TypeError("connection lost");
  };
  globalThis.fetch = async (input, init) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Body) : {};
    if ((init?.method ?? "GET") === "GET")
      return Response.json({ order_date: "2026-08-10", vendors: [offer] });
    if (!String(input).endsWith("/preview")) {
      sent.push(body);
      return answer();
    }
    const covered = Boolean(body.alert_id ?? body.pm_work_order_id);
    return Response.json({
      terms: covered && !left ? null : terms,
      currency: "USD",
      demand: null,
      projection: null,
      ...(covered && {
        replenishment: {
          units: left,
          review_token: left ? TOKEN : null,
          suggestion: suggestion(left),
        },
      }),
    });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
});

const answered = (status: number, body: unknown) => () =>
  Response.json(body, { status });
const settle = async (page: { tree: () => unknown }) => {
  for (let turn = 0; turn < 6; turn++) {
    page.tree();
    await new Promise((done) => setImmediate(done));
  }
  return page.tree();
};
const submit = (tree: unknown) =>
  elements(tree).find((e) => e.type === "button" && e.props.type === "submit");
const text = (tree: unknown) =>
  JSON.stringify(elements(tree).map((e) => e.props.children));

async function open(from: Record<string, unknown> = {}) {
  const results: unknown[] = [];
  const props = {
    site: { id: SITE, currency: "USD", time_zone: "America/Chicago" },
    parts: {
      listParts: async () => ({ ok: true, value: { parts: [part] } }),
      detail: async () => ({ ok: true, value: { part } }),
    },
    onSave: (value: unknown) => results.push(value),
    onCancel() {},
    ...from,
  };
  const page = mount(LivePurchaseDraft as Drawn["type"], props);
  const field = (match: (element: Drawn) => boolean) => {
    const found = elements(page.tree()).find(match);
    assert.ok(found, "nothing drawn matches");
    return found.props;
  };
  await settle(page);
  if (!from.alertId) {
    if (!from.shortage) {
      one(page.tree(), "RecordPicker").props.onChange(PART);
      field((e) => e.props.inputMode === "numeric").onChange({
        target: { value: "8" },
      });
    }
    await settle(page);
    field((e) => e.type === "select").onChange({ target: { value: BIN } });
  }
  one(page.tree(), "RadioGroup").props.onChange(OFFER);
  await settle(page);
  return {
    page,
    results,
    /** The connection drops and comes back, so the page asks again. */
    async reconnect() {
      page.update({ ...props, offline: true });
      await settle(page);
      page.update(props);
      return settle(page);
    },
    async press() {
      const shown = submit(page.tree());
      assert.ok(shown, "Submit is not on the page");
      assert.equal(shown.props.disabled, false);
      void field((e) => e.type === "form").onSubmit({ preventDefault() {} });
      return settle(page);
    },
  };
}

describe("Submit pressed again after its answer was lost (#1398)", () => {
  it("sends one id for a draft, and another for the next draft", async () => {
    const first = await open();
    await first.press();
    assert.equal(first.results.length, 0);
    answer = answered(201, { request: saved });
    await first.press();
    assert.deepEqual(first.results, [saved]);
    assert.match(String(sent[0]?.operation_id), /^[0-9a-f-]{36}$/);
    assert.deepEqual(sent[1], sent[0]);

    await (await open()).press();
    assert.notEqual(sent[2]?.operation_id, sent[0]?.operation_id);
  });

  for (const [name, from] of [
    ["a low-stock alert", { alertId: ALERT, suggestion: suggestion(8) }],
    [
      "a PM shortage",
      {
        shortage: {
          workOrderId: WORK,
          partId: PART,
          partName: part.name,
          units: 8,
          job: "WO-0042",
        },
      },
    ],
  ] as const) {
    it(`sends ${name} again as it was, though its need now reads as covered`, async () => {
      const { results, press, reconnect } = await open(from);
      const lost = await press();
      assert.equal(results.length, 0);
      assert.ok(one(lost, "TryAgain"));
      assert.equal(submit(lost)?.props.disabled, false);

      left = 0;
      await reconnect();
      assert.equal(sent.length, 1);
      answer = answered(201, { request: saved });
      await press();
      assert.deepEqual(sent[1], sent[0]);
      assert.deepEqual(results, [saved]);
    });

    it(`reads the need again when ${name} is refused`, async () => {
      const { results, press } = await open(from);
      await press();
      left = 0;
      answer = answered(409, { error: "receipt_conflict" });
      const refused = await press();
      assert.equal(results.length, 0);
      assert.equal(submit(refused), undefined);
      assert.ok(
        text(refused).includes(t("session.parts.replenishment.refresh")),
      );
    });
  }
});
