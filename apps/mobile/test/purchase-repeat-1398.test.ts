import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { newDeviceId } from "../src/auth/device-id.ts";
import { type Drawn, mount } from "./render-bar.ts";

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
  total_cost: "24.00",
  whole_pack_only: true,
  currency: "USD",
  expected_date: null,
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

const open: { unmount(): void }[] = [];
afterEach(() => {
  for (const screen of open.splice(0)) screen.unmount();
});

/** A draft filled in and ready to submit, on a phone. */
async function draft(
  platform: "ios" | "android",
  from: Record<string, unknown> = {},
) {
  const sent: Body[] = [];
  const results: unknown[] = [];
  const state = { answer: lost, left: 8, offline: false };
  const screen = mount(
    {
      platform,
      width: 390,
      fontScale: 1,
      sync: { kind: "synced", ago: "just-now" },
    },
    "parts/PurchaseDraftScreen.tsx",
    "PurchaseDraftScreen",
    {
      ...session,
      t,
      newDeviceId,
      w: session.purchaseCopy,
      direct: session.directPurchaseCopy,
      ui: {},
      Button: "View",
      Note: "View",
      InfoRow: "View",
      OptionSheet: "View",
      PurchaseChoice: "View",
      PurchaseDateField: "View",
      PurchaseField: "View",
      PurchaseQuoteView: "View",
    },
  );
  open.push(screen);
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
  const site = { id: "site-a", timeZone: "America/Chicago" };
  const jobs: unknown[] = [];
  const onSave = (value: unknown) => results.push(value);
  const onCancel = () => {};
  const frame = () =>
    (
      screen
        .show(() => ({
          api,
          parts,
          jobs,
          site,
          record: null,
          onSave,
          onCancel,
          offline: state.offline,
          ...from,
        }))
        .at(-1) as Drawn
    ).parts.map((drawn) => drawn.props);
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      frame();
      await new Promise((done) => setImmediate(done));
    }
    return frame();
  };
  const choose = async (label: string) => {
    const choice = (await settle()).find((p) =>
      String(p.label).includes(label),
    );
    assert.ok(choice, `${label} is not on the screen`);
    (choice.choose as () => void)();
  };
  const says = (words: string) =>
    frame().some((props) => props.children === words);
  const button = () => {
    const covered = Boolean(from.alertId ?? from.shortage);
    const words = covered
      ? session.purchaseCopy.submit
      : session.purchaseCopy.save;
    return frame().find((p) => p.onPress && p.children === words);
  };
  if (!from.alertId && !from.record) {
    if (!from.shortage) {
      await choose(part.name);
      const units = frame().find((p) => p.label === session.purchaseCopy.units);
      assert.ok(units, "the units field is not on the screen");
      (units.change as (value: string) => void)("8");
    }
    await choose("Main store");
  }
  if (!from.record) await choose("Northwind Bearings");
  await settle();
  return {
    sent,
    results,
    state,
    says,
    button,
    settle,
    async press() {
      const shown = button();
      assert.ok(shown, "Submit is not on the screen");
      assert.equal(shown.disabled, false);
      (shown.onPress as () => void)();
      await settle();
    },
  };
}

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: Submit pressed again after its answer was lost (#1398)`, () => {
    it("sends one id for a draft, and another for the next draft", async () => {
      const first = await draft(platform);
      await first.press();
      assert.deepEqual(first.results, []);
      assert.ok(first.says("That didn’t save. Try again."));
      first.state.answer = ok;
      await first.press();
      assert.deepEqual(first.results, [saved]);
      assert.match(String(first.sent[0]?.operation_id), /^[0-9a-f-]{36}$/);
      assert.deepEqual(first.sent[1], first.sent[0]);

      const next = await draft(platform);
      await next.press();
      assert.notEqual(next.sent[0]?.operation_id, first.sent[0]?.operation_id);
    });

    for (const [name, from] of [
      ["a new draft", {}],
      ["a change to an order", { record: approved }],
    ] as const)
      it(`says no when Hum refuses ${name}, and asks to try again only when nobody knows`, async () => {
        const { results, state, says, press } = await draft(platform, from);
        state.answer = { kind: "refused" };
        await press();
        assert.ok(says(session.purchaseCopy.conflict));
        assert.ok(!says("That didn’t save. Try again."));

        state.answer = lost;
        await press();
        assert.ok(says("That didn’t save. Try again."));
        assert.ok(!says(session.purchaseCopy.conflict));
        assert.deepEqual(results, []);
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
        assert.ok(says("That didn’t save. Try again."));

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
