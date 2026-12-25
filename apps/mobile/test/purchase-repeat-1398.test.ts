import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { newDeviceId } from "../src/auth/device-id.ts";
import { at } from "./phone-purchases-1357-draw.ts";
import { heard, tap, typeIn } from "./phone-requests-1358-draw.ts";

const PART = "part-a";
const BIN = "bin-a";
const OFFER = "offer-a";
const saved = { id: "request-a", code: "PR-0012" };
const terms = {
  vendor_id: "vendor-a",
  part_vendor_id: OFFER,
  stock_units: 8,
  packs: 8,
  pack_size: 1,
  pack_price: "3.00",
  unit_price: "3.00",
  unit_price_exact: true,
  total_minor: "2400",
  total_cost: "24.00",
  whole_pack_only: true,
  currency: "USD",
  expected_date: null,
  lead_time_days: null,
};
const part = {
  id: PART,
  code: "P-0012",
  name: "Conveyor bearing",
  stock_unit: "each",
  storerooms: [
    { bins: [{ id: BIN, bin_name: "A1", storeroom_name: "Main store" }] },
  ],
};
const approved = {
  id: "request-b",
  part_id: PART,
  part_bin_id: BIN,
  vendor_name: "Northwind Bearings",
  order: {
    version: 3,
    status: "approved",
    terms: { ...terms, lead_time_days: 5 },
  },
};
const suggestion = (moreToRequest: number) => ({
  part_id: PART,
  storeroom_id: "room-a",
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
type Answer = { kind: "ok"; value: unknown } | { kind: string };
const lost: Answer = { kind: "unreachable" };
const ok: Answer = { kind: "ok", value: saved };

/** A draft filled in and ready to submit, on a phone. */
async function draft(
  platform: "ios" | "android",
  from: Record<string, unknown> = {},
) {
  const sent: Body[] = [];
  const results: unknown[] = [];
  const state = { answer: lost, left: 8, offline: false, recorded: lost };
  const screen = at("PurchaseDraftScreen.tsx", "PurchaseDraftScreen", {
    platform,
    extra: { newDeviceId },
  });
  const preview = async (_site: string, body: Body) => {
    const covered = Boolean(body.alert_id ?? body.pm_work_order_id);
    return {
      kind: "ok",
      value: {
        terms: covered && !state.left ? null : terms,
        currency: "USD",
        demand: null,
        projection: null,
        ...(covered && {
          replenishment: {
            units: state.left,
            review_token: state.left ? "token-a" : null,
            suggestion: suggestion(state.left),
          },
        }),
      },
    };
  };
  const api = {
    preview,
    previewDirect: preview,
    submit: async (_site: string, body: Body) => {
      sent.push(body);
      return state.answer;
    },
    amend: async (_record: unknown, body: Body) => {
      sent.push(body);
      return state.answer;
    },
    record: async () => state.recorded,
  };
  const parts = {
    listParts: async () => ({ kind: "ok", value: { parts: [part] } }),
    detail: async () => ({ kind: "ok", value: { part } }),
    partVendors: () => ({
      offers: async () => ({
        ok: true,
        value: {
          vendors: [
            {
              id: OFFER,
              vendor_name: "Northwind Bearings",
              is_preferred: true,
              last_price: "3.00",
              lead_time_days: null,
            },
          ],
        },
      }),
    }),
  };
  const site = {
    id: "site-a",
    name: "Main Plant",
    timeZone: "America/Chicago",
  };
  const jobs: unknown[] = [];
  const onSave = (value: unknown) => results.push(value);
  const onChanged = () => {};
  const leave = { to: "Purchases", onPress: () => {} };
  const told: string[] = [];
  const onUnknown = () => told.push("unknown");
  const onMoved = () => told.push("moved");
  const frame = () =>
    screen({
      api,
      parts,
      jobs,
      site,
      leave,
      record: null,
      onSave,
      onChanged,
      onUnknown,
      onMoved,
      offline: state.offline,
      ...from,
    });
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      frame();
      await new Promise((done) => setImmediate(done));
    }
    return frame();
  };
  /** What a button says, with how it stands. */
  const shown = (label: string) =>
    heard(frame()).find((line) => line.startsWith(`[${label}`));
  const choose = async (label: string) => {
    await settle();
    const line = shown(label);
    assert.ok(line, `${label} is not on the screen`);
    tap(frame(), line.slice(1, line.lastIndexOf("]")));
  };
  const says = (words: string) => heard(frame()).includes(words);
  const label = from.record
    ? session.purchaseCopy.save
    : session.purchaseCopy.submit;
  if (!from.alertId && !from.record) {
    if (!from.shortage) {
      await choose(part.name);
      typeIn(await settle(), session.purchaseCopy.units, "8");
    }
    await choose("Main store");
  }
  if (!from.record) await choose("Northwind Bearings");
  await settle();
  return {
    sent,
    results,
    state,
    told,
    says,
    settle,
    button: (name = label) => shown(name),
    async press(name = label) {
      assert.equal(shown(name), `[${name}]`);
      tap(frame(), name);
      await settle();
    },
  };
}

const unknown =
  "Hum didn’t answer, so it isn’t known whether this change was saved. Check the recorded status before you try again.";
const refused =
  "This change didn’t go through. Check what you entered and try again.";
const again = "That didn’t save. Try again.";
/** A new request has an id of its own, so sending it twice raises it once. */
const unanswered =
  "Hum didn’t answer, so it isn’t known whether this request was saved. Submit it again from here and it won’t be raised twice.";
const moved = {
  kind: "ok",
  value: { ...approved, order: { ...approved.order, version: 4 } },
};

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: Submit pressed again after its answer was lost (#1398)`, () => {
    it("sends one id for a draft, and another for the next draft", async () => {
      const first = await draft(platform);
      await first.press();
      assert.deepEqual(first.results, []);
      assert.ok(first.says(unanswered));
      first.state.answer = ok;
      await first.press();
      assert.deepEqual(first.results, [saved]);
      assert.match(String(first.sent[0]?.operation_id), /^[0-9a-f-]{36}$/);
      assert.deepEqual(first.sent[1], first.sent[0]);

      const next = await draft(platform);
      await next.press();
      assert.notEqual(next.sent[0]?.operation_id, first.sent[0]?.operation_id);
    });

    it("says no when Hum refuses a new draft, and that nobody knows when it didn't answer", async () => {
      const { results, state, says, button, press } = await draft(platform);
      state.answer = { kind: "refused" };
      await press();
      assert.ok(says(refused));
      assert.ok(!says(unanswered));

      state.answer = lost;
      await press();
      assert.ok(says(unanswered));
      assert.ok(!says(refused));
      // Submit sends it again. A second button would only take the words away.
      assert.equal(button(), `[${session.purchaseCopy.submit}]`);
      assert.equal(button(session.purchaseCopy.retry), undefined);
      assert.deepEqual(results, []);
    });

    // A change to an order has no id of its own to be found by, so it is read
    // again before the same change can be sent twice (#1357).
    it("says no when Hum refuses a change to an order, and sends it again only after it was read", async () => {
      const { sent, results, told, state, says, button, press } = await draft(
        platform,
        { record: approved },
      );
      state.answer = { kind: "refused" };
      await press();
      assert.ok(says(refused));
      assert.ok(!says(unknown));
      assert.deepEqual(told, []);

      state.answer = lost;
      await press();
      assert.ok(says(unknown));
      assert.ok(!says(again));
      assert.equal(button(), "[Save changes] dimmed");
      assert.deepEqual(told, ["unknown"]);

      // Not read yet: still not known, and still locked.
      await press("Refresh order");
      assert.ok(says(unknown));
      assert.equal(button(), "[Save changes] dimmed");

      // The order is as it was, so the change was not saved.
      state.recorded = { kind: "ok", value: approved };
      await press("Refresh order");
      assert.ok(says(again));
      assert.equal(sent.length, 2);
      state.answer = ok;
      await press();
      assert.deepEqual(sent[2], sent[1]);
      assert.deepEqual(results, [saved]);
    });

    it("leaves a change to an order that was saved after all", async () => {
      const { sent, told, state, press } = await draft(platform, {
        record: approved,
      });
      await press();
      state.recorded = moved;
      await press("Refresh order");
      assert.deepEqual(told, ["unknown", "moved"]);
      assert.equal(sent.length, 1);
    });

    for (const [name, from] of [
      ["a low-stock alert", { alertId: "alert-a", suggestion: suggestion(8) }],
      [
        "a PM shortage",
        {
          shortage: {
            workOrderId: "work-a",
            partId: PART,
            partName: part.name,
            units: 8,
            job: "WO-0042",
          },
        },
      ],
    ] as const) {
      it(`sends ${name} again as it was, though its need now reads as covered`, async () => {
        const { sent, results, state, says, settle, press } = await draft(
          platform,
          from,
        );
        await press();
        assert.deepEqual(results, []);
        assert.ok(says(unanswered));

        // The connection drops and comes back, so the screen asks again.
        state.left = 0;
        state.offline = true;
        await settle();
        state.offline = false;
        await settle();
        assert.equal(sent.length, 1);
        state.answer = ok;
        await press();
        assert.deepEqual(sent[1], sent[0]);
        assert.deepEqual(results, [saved]);
      });

      it(`reads the need again when ${name} is refused`, async () => {
        const { results, state, says, button, press } = await draft(
          platform,
          from,
        );
        await press();
        state.left = 0;
        state.answer = { kind: "refused" };
        await press();
        assert.deepEqual(results, []);
        assert.equal(button(), undefined);
        assert.ok(says(session.replenishmentWords.refresh()));
      });
    }
  });
