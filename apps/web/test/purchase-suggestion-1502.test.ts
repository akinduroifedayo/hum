import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type NotificationView, suggestedByWords } from "@hum/session";
import { recordTarget, rowText } from "../src/notifications-model.ts";
import { byRule, resolveStockAlert } from "../src/purchase-stock-alert.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

const { LivePurchaseDraft } = await import("../src/LivePurchaseDraft.tsx");

/** What a rule suggested, from the Inbox to the request form (#1502). */

const SITE = "a0000000-0000-4000-8000-000000000001";
const RUN = "b0000000-0000-4000-8000-000000000001";
const PART = "f0000000-0000-4000-8000-000000000001";
const BIN = "d0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000001";
const suggestion = {
  id: RUN,
  site_id: SITE,
  part_id: PART,
  units: 7,
  suggested_by: { rule: "Seal kits", author: "Priya Sample" },
  request_id: null,
};

const realFetch = globalThis.fetch;
let sent: { url: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  sent = [];
  globalThis.fetch = async (input, init) => {
    if ((init?.method ?? "GET") === "GET")
      return Response.json({
        order_date: "2026-12-24",
        vendors: [
          {
            id: OFFER,
            site_id: SITE,
            part_id: PART,
            vendor_id: OFFER,
            vendor_name: "Example Seal Trade",
            vendor_scope: "local",
            vendor_site_id: SITE,
            vendor_part_number: null,
            pack_unit: null,
            expected_arrival_date: "2026-12-26",
            is_preferred: true,
            pack_size: 5,
            whole_pack_only: true,
            last_price: "50.00",
            unit_price: "10.00",
            unit_price_exact: true,
            currency: "USD",
            lead_time_days: 2,
          },
        ],
        can_manage: false,
      });
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return Response.json({ error: "receipt_conflict" }, { status: 409 });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
});

const bin = {
  id: BIN,
  bin_name: "A1",
  storeroom_name: "Main store",
  available: 3,
};
const part = {
  id: PART,
  code: "P-7",
  name: "Shaft seal",
  stock_unit: "each",
  storerooms: [{ id: "room", name: "Main store", bins: [bin] }],
};

describe("a rule's suggestion in the request form (#1502)", () => {
  it("fills in the part and quantity, and leaves the vendor and the bin to choose", async () => {
    const page = mount(LivePurchaseDraft as Drawn["type"], {
      site: { id: SITE, currency: "USD", time_zone: "America/Chicago" },
      parts: {
        listParts: async () => ({ ok: true, value: { parts: [part] } }),
      },
      jobs: undefined,
      record: undefined,
      before: undefined,
      fromRule: suggestion,
      onRefused() {},
      onSave() {},
      onCancel() {},
    });
    // The parts, then the vendor offers.
    page.tree();
    await settle();
    page.tree();
    await settle();
    const drawn = elements(page.tree());
    const named = (name: string) =>
      drawn.find((e) => (e.type as { name?: string }).name === name)?.props ??
      assert.fail(name);
    assert.equal(named("RecordPicker").value, PART);
    assert.equal(named("RecordPicker").disabled, true);
    const units = drawn.find(
      (e) => e.type === "input" && e.props.inputMode === "numeric",
    );
    assert.equal(units?.props.value, "7");
    assert.equal(units?.props.disabled, false);
    assert.equal(named("RadioGroup").value, null);
    assert.ok(
      drawn.some(
        (e) =>
          e.props.children === "Suggested by rule “Seal kits”, by Priya Sample",
      ),
    );
    const button = drawn.find(
      (e) => e.type === "button" && e.props.type === "submit",
    );
    assert.equal(button?.props.disabled, true);
    assert.deepEqual(sent, [], "opening it sends nothing");
  });

  it("opens from its notice, which comes from Hum", () => {
    const row = {
      id: "n1",
      site_id: SITE,
      kind: "purchase_suggested",
      record_table: "automation_rule_run",
      record_id: RUN,
      code: "P-7",
      title: "Shaft seal",
      at: "2026-12-24T18:00:00Z",
      read: false,
      update_count: 1,
      what: { kind: "purchase_suggested", params: { rule: "Seal kits" } },
      actor: null,
      items: [],
    } as unknown as NotificationView;
    assert.deepEqual(recordTarget(row), {
      kind: "purchase_suggestion",
      id: RUN,
      siteId: SITE,
    });
    const text = rowText(row, new Date("2026-12-24T18:05:00Z"), "UTC");
    assert.equal(text.icon, "source-automation");
    assert.equal(text.what, "Purchase request suggested · rule “Seal kits”");
    assert.equal(text.who, "Hum");
  });

  it("is dropped once left, as a stock alert is", () => {
    const ready = resolveStockAlert(
      { kind: "loading", alertId: RUN },
      RUN,
      suggestion,
    );
    assert.ok(ready.kind === "ready" && byRule(ready.suggestion));
    assert.deepEqual(resolveStockAlert({ kind: "none" }, RUN, suggestion), {
      kind: "none",
    });
    assert.equal(
      suggestedByWords(suggestion.suggested_by),
      "Suggested by rule “Seal kits”, by Priya Sample",
    );
  });
});
