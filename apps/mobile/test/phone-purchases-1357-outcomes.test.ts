import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  purchaseCopy,
  purchaseExceptionCopy,
  receivingCopy as received,
} from "@hum/session";
import { platforms } from "./draw-part.ts";
import {
  allocations,
  catalogue,
  decisions,
  line,
  list,
  notice,
  press,
  ready,
  receiving,
  receivingOrder,
  receivingShow,
  request,
  resolution,
  type Shown,
  service,
  settle,
  splitOrder,
  splitReceiving,
  terms,
  type,
} from "./phone-purchases-1357-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";

// A purchase change whose answer was lost says that nobody knows, is read
// again, and is never offered a second time before it was (#1357). A no is a
// no, and what did not load says that it did not load.

const ok = (value: unknown) => ready({ kind: "ok", value });
const unknown =
  "Hum didn’t answer, so it isn’t known whether this change was saved. Check the recorded status before you try again.";
const refused =
  "This change didn’t go through. Check the latest version before you try again.";
type Call = unknown[];
/** Answers each call in turn, and keeps what it was asked. */
const answers = (...kinds: object[]) => {
  const calls: Call[] = [];
  const left = [...kinds];
  const ask = async (...asked: Call) => {
    calls.push(asked);
    return left.shift() ?? { kind: "unreachable" };
  };
  return { ask, calls };
};
const does = async (shown: Shown, ...steps: ((shown: Shown) => void)[]) => {
  await settle(shown);
  for (const step of steps) {
    step(shown);
    await settle(shown);
  }
  return heard(shown.drawn);
};
const w = purchaseCopy;
const returns = purchaseExceptionCopy;

for (const platform of platforms)
  describe(`${platform}: a purchase change that went wrong`, () => {
    for (const [kind, says] of [
      ["unreachable", unknown],
      ["refused", refused],
    ] as const) {
      it(`a decision, ${kind}: says so, and the request is read again`, async () => {
        const { ask, calls } = answers({ kind });
        let reads = 0;
        const shown = notice(
          {
            record: () => {
              reads += 1;
              return ok(
                reads === 1
                  ? request(decisions)
                  : request({ status: "approved", version: 3 }),
              );
            },
            act: ask,
          },
          { kind: "request", id: "request-1" },
        )(platform);
        const lines = await does(shown, press(w.approve));
        assert.ok(lines.includes(says), lines.join(" | "));
        assert.equal(calls.length, 1);
        assert.equal(reads, 2);
        // It was approved after all, so nobody can approve it again.
        assert.ok(!lines.some((said) => said.startsWith(`[${w.approve}]`)));
      });

      it(`a decision on a split order, ${kind}: says so, and the order is read again`, async () => {
        const { ask, calls } = answers({ kind });
        let reads = 0;
        const shown = notice(
          {
            allocatedOrder: () => {
              reads += 1;
              return ok(
                reads === 1
                  ? splitOrder({}, decisions)
                  : splitOrder({ status: "approved", version: 4 }),
              );
            },
            decideAllocation: ask,
          },
          { kind: "allocation", id: "split-1" },
        )(platform);
        const lines = await does(shown, press(w.approve));
        assert.ok(lines.includes(says), lines.join(" | "));
        assert.equal(calls.length, 1);
        assert.equal(reads, 2);
        assert.ok(!lines.some((said) => said.startsWith(`[${w.approve}]`)));
      });
    }

    it("a change to a split order is reviewed again before it can be sent again", async () => {
      const save = answers({ kind: "unreachable" });
      const amended = {
        token: "review-1",
        preview: {
          status: "pending",
          currency: "USD",
          lines: [
            {
              id: "line-1",
              assigned_units: 12,
              terms: terms({ stock_units: 8, total_cost: "40.00" }),
            },
          ],
        },
      };
      const review = answers({ kind: "ok", value: amended });
      const shown = notice(
        {
          allocatedOrder: () =>
            ok(splitOrder({ status: "approved" }, { can_edit: true })),
          previewAllocatedRevision: review.ask,
          saveAllocatedRevision: save.ask,
        },
        { kind: "allocation", id: "split-1" },
      )(platform);
      const reviewed = await does(shown, press(w.edit), press(w.review));
      assert.ok(reviewed.includes(`[${w.save}]`), reviewed.join(" | "));
      const lines = await does(shown, press(w.save));
      assert.ok(lines.includes(unknown), lines.join(" | "));
      assert.equal(save.calls.length, 1);
      assert.ok(!lines.includes(`[${w.save}]`));
      assert.ok(lines.includes(`[${w.review}]`));
    });

    it("split orders are sent again with the same id, and only once the requests were read", async () => {
      const save = answers({ kind: "unreachable" }, { kind: "refused" });
      const preview = answers(
        ...[1, 2].map((n) => ({
          kind: "ok",
          value: {
            token: `review-${n}`,
            preview: [
              {
                vendor_id: "vendor-1",
                total_minor: "6000",
                currency: "USD",
                status: "approved",
                lines: [
                  {
                    request_id: "request-1",
                    part_vendor_id: "offer-1",
                    units: 12,
                    jobs: [],
                    terms: terms(),
                  },
                ],
              },
            ],
          },
        })),
      );
      let refreshed = 0;
      const shown = allocations({
        api: { previewAllocation: preview.ask, saveAllocation: save.ask },
        catalogue: catalogue({
          partVendors: () => ({
            offers: () =>
              ready({
                ok: true,
                value: {
                  vendors: [
                    {
                      id: "offer-1",
                      part_id: "part-1",
                      vendor_id: "vendor-1",
                      vendor_name: "Example Seal Supply",
                      last_price: "5.00",
                      lead_time_days: 9,
                    },
                  ],
                },
              }),
          }),
        }),
        refresh: () => {
          refreshed += 1;
        },
      })(platform);
      const lines = await does(
        shown,
        press("Example Seal Supply"),
        type(w.units, "12"),
        press(w.reviewOrders),
        press(w.saveOrders),
      );
      assert.ok(lines.includes(unknown), lines.join(" | "));
      assert.ok(lines.includes(`[${w.saveOrders}] dimmed`));
      assert.equal(refreshed, 0);
      const again = await does(shown, press(w.refreshRequests));
      assert.equal(refreshed, 1);
      assert.ok(!again.includes(unknown));
      await does(shown, press(w.reviewOrders), press(w.saveOrders));
      assert.equal(save.calls.length, 2);
      const ids = save.calls.map(
        ([, body]) => (body as { batch_id: string }).batch_id,
      );
      assert.equal(ids[0], ids[1]);
    });

    it("units are closed again with the same id, and only once the order was read", async () => {
      const save = answers({ kind: "unreachable" }, { kind: "ok", value: {} });
      const read = answers(
        { kind: "unreachable" },
        {
          kind: "ok",
          value: {
            receivingOrder: receivingOrder({
              receiving: receiving({ can_close: true }),
            }),
          },
        },
      );
      const shown = resolution(
        {},
        { api: { resolveDelivery: save.ask, record: read.ask } },
      )(platform);
      const close = "Close 4 units";
      const lines = await does(
        shown,
        press(returns.close),
        type(returns.reason, "Discontinued"),
        press(close),
      );
      assert.ok(lines.includes(`[${close}] dimmed`), lines.join(" | "));
      assert.ok(lines.some((said) => /confirm/i.test(said)));
      const after = await does(shown, press("Refresh order"));
      assert.ok(after.includes(`[${close}]`), after.join(" | "));
      await does(shown, press(close));
      assert.equal(save.calls.length, 2);
      const ids = save.calls.map(
        ([, body]) => (body as { operation_id: string }).operation_id,
      );
      assert.equal(ids[0], ids[1]);
    });

    it("a service's date is read again when nobody knows if it was saved", async () => {
      const saveServiceDate = answers({ kind: "unreachable" });
      let reads = 0;
      const shown = notice(
        {
          allocatedOrder: () => {
            reads += 1;
            return ok(
              splitOrder(
                { status: "dispatched" },
                {
                  lines: [
                    line({
                      destination: service,
                      jobs: [],
                      can_record_service_date: true,
                      service_date: {
                        vendor_date: "2027-01-11",
                        version: 1,
                        updated_at: "2026-12-19T15:30:00.000Z",
                        activity: [],
                      },
                      receiving: receiving({ history: [], due: 1 }),
                    }),
                  ],
                },
              ),
            );
          },
          saveServiceDate: saveServiceDate.ask,
        },
        { kind: "allocation", id: "split-1" },
      )(platform);
      const lines = await does(shown, press("Remove vendor date"));
      assert.equal(saveServiceDate.calls.length, 1);
      assert.equal(reads, 2);
      assert.ok(lines.includes(unknown), lines.join(" | "));
    });

    it("requests that did not load for an order say so, and are read again", async () => {
      const read = answers(
        { kind: "unreachable" },
        { kind: "refused" },
        {
          kind: "ok",
          value: request({ status: "approved", allocation_remaining: 8 }),
        },
      );
      const shown = notice({ ...list(), record: read.ask })(platform);
      const lines = await does(
        shown,
        press("Conveyor bearing"),
        press("Combine requests · 1 · 8 Stock units"),
      );
      assert.ok(lines.includes("Couldn’t load purchases"), lines.join(" | "));
      assert.ok(!lines.includes(w.denied));
      assert.ok(!lines.includes(w.noOffers));
      const gone = await does(shown, press(w.retry));
      assert.ok(gone.includes(w.denied), gone.join(" | "));
    });

    it("a low stock alert that did not load says so, and is read again", async () => {
      const read = answers({ kind: "unreachable" }, { kind: "refused" });
      const shown = notice(
        {},
        { kind: "stockAlert", id: "alert-1" },
        { prepare: catalogue({ stockAlert: read.ask }) },
      )(platform);
      const lines = await does(shown);
      const failed = "The parts, vendors or prices didn’t load. Try again.";
      assert.ok(lines.includes(failed), lines.join(" | "));
      assert.ok(!lines.includes(w.denied));
      const gone = await does(shown, press(w.retry));
      assert.equal(read.calls.length, 2);
      assert.ok(gone.includes(w.denied), gone.join(" | "));
    });

    it("a low stock alert with no signal says to reconnect, not that it isn't allowed", async () => {
      const read = answers({ kind: "unreachable" });
      const lines = await does(
        notice(
          {},
          { kind: "stockAlert", id: "alert-1" },
          { prepare: catalogue({ stockAlert: read.ask }), online: false },
        )(platform),
      );
      assert.equal(read.calls.length, 0);
      assert.ok(
        lines.some((said) => said.includes(w.live)),
        lines.join(" | "),
      );
      assert.ok(!lines.includes(w.denied));
    });

    it("a delivery whose answer was lost is checked first, and sent again with the same id", async () => {
      const receive = answers({ kind: "unreachable" }, { kind: "ok" });
      const read = answers(
        { kind: "unreachable" },
        { kind: "ok", value: { receivingOrder: receivingOrder() } },
      );
      let saved = 0;
      const shown = receivingShow(receivingOrder(), {
        api: { receive: receive.ask, record: read.ask },
        onSaved: () => {
          saved += 1;
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(received.unconfirmed), lines.join(" | "));
      assert.ok(lines.includes(`[${received.record}] dimmed`));
      assert.ok(lines.includes(`[${received.back}] dimmed`));
      await does(shown, press(received.refresh), press(received.record));
      assert.equal(saved, 1);
      const ids = receive.calls.map(([, id]) => id);
      assert.equal(ids.length, 2);
      assert.equal(ids[0], ids[1]);
    });

    it("a delivery that was recorded after all is not sent again", async () => {
      const receive = answers({ kind: "unreachable" });
      let saved = 0;
      const shown = receivingShow(receivingOrder(), {
        api: {
          receive: receive.ask,
          record: async () => ({
            kind: "ok",
            value: {
              receivingOrder: receivingOrder({
                receiving: receiving({
                  history: [{ operation_id: receive.calls[0]?.[1] }],
                }),
              }),
            },
          }),
        },
        onSaved: () => {
          saved += 1;
        },
      })(platform);
      await does(
        shown,
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.equal(receive.calls.length, 1);
      assert.equal(saved, 1);
    });

    it("a split order's delivery is checked first, and sent again with the same ids", async () => {
      const receiveAllocated = answers({ kind: "unreachable" }, { kind: "ok" });
      const before = splitOrder(
        { status: "dispatched" },
        { lines: [line({ receiving: receiving({ history: [], due: 12 }) })] },
      );
      const allocatedOrder = answers(
        { kind: "unreachable" },
        { kind: "ok", value: before },
      );
      let saved = 0;
      const shown = splitReceiving({
        order: before,
        api: {
          receiveAllocated: receiveAllocated.ask,
          allocatedOrder: allocatedOrder.ask,
        },
        onSaved: () => {
          saved += 1;
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "2"),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(received.unconfirmed), lines.join(" | "));
      assert.ok(lines.includes(`[${received.record}] dimmed`));
      await does(shown, press(received.refresh), press(received.record));
      assert.equal(saved, 1);
      const sent = receiveAllocated.calls.map(([, , payload]) => payload);
      assert.equal(sent.length, 2);
      assert.deepEqual(sent[0], sent[1]);
    });
  });
