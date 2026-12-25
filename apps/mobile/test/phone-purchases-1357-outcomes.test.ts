import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  directPurchaseCopy,
  purchaseCopy,
  purchaseExceptionCopy,
  receivingCopy as received,
} from "@hum/session";
import { platforms } from "./draw-part.ts";
import { asked, pageScroll, wentTo } from "./phone-purchases-1357-draw.ts";
import {
  allocations,
  catalogue,
  decisions,
  line,
  list,
  notice,
  ordered,
  press,
  preview,
  ready,
  receiving,
  receivingOrder,
  receivingShow,
  request,
  resolution,
  type Shown,
  secondLine,
  service,
  settle,
  splitOrder,
  splitReceiving,
  terms,
  type,
} from "./phone-purchases-1357-samples.ts";
import { heard, holds, saidBy } from "./phone-requests-1358-draw.ts";

// A purchase change whose answer was lost says that nobody knows, is read
// again, and is never offered a second time before it was (#1357). A no is a
// no, and what did not load says that it did not load.

const ok = (value: unknown) => ready({ kind: "ok", value });
const unknown =
  "Hum didn’t answer, so it isn’t known whether this change was saved. Check the recorded status before you try again.";
const nothingDue =
  "Nothing is due any more: the rest was received or closed first. This delivery wasn’t recorded.";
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
/** Answers the question a changed page asks before it closes. */
const discard = () => {
  const { title, choices = [] } = asked.pop() ?? {};
  assert.equal(title, "Discard your changes?");
  choices.find(({ text }) => text === "Discard")?.onPress?.();
};
/** The id the first line of a split order's delivery went out with. */
const sentFirst = ([call = []]: Call[]) =>
  (call[2] as { receipt: { operation_id: string } }[])[0]?.receipt.operation_id;
const offer = {
  id: "offer-1",
  part_id: "part-1",
  vendor_id: "vendor-1",
  vendor_name: "Example Seal Supply",
  last_price: "5.00",
  lead_time_days: 9,
};
const splitRow = {
  id: "split-1",
  code: "PO-0009",
  vendor_name: "Sample Supply",
  total_cost: "100.00",
  currency: "USD",
  first_part_name: "Mechanical seal, 45 mm",
  first_quantity: 12,
  line_count: 2,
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

    it("leaving a combined order asks about what isn't being saved", async () => {
      const waits = () => new Promise<never>(() => {});
      const opened = () =>
        notice(
          {
            allocatedOrder: () =>
              ok(splitOrder({}, { ...decisions, can_edit: true })),
            previewAllocatedRevision: waits,
            decideAllocation: waits,
          },
          { kind: "allocation", id: "split-1" },
        )(platform);
      const amend = press("Amend order, PR-0012, Mechanical seal, 45 mm");
      const reason = type(w.decisionReason, "Too many");
      const units = type(w.units, "16");
      for (const [asks, ...steps] of [
        [false, amend, reason, press(w.reject)],
        [true, amend, reason, units, press(w.reject)],
        [true, amend, units, press(w.review)],
      ] as const) {
        asked.length = 0;
        await does(opened(), ...steps, press("Close"));
        assert.equal(asked.length, asks ? 1 : 0);
      }
    });

    it("someone who may only reject an order rejects it", async () => {
      const { ask, calls } = answers({ kind: "ok", value: request() });
      const shown = notice(
        {
          record: () =>
            ok(
              ordered(
                { available_actions: ["edit", "reject"] },
                { status: "pending", dispatch: undefined },
              ),
            ),
          act: ask,
        },
        { kind: "order", id: "order-1" },
      )(platform);
      await does(shown, press(w.reject));
      assert.equal(calls.length, 1);
      assert.ok(calls[0]?.includes("reject"), JSON.stringify(calls[0]));
    });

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
      wentTo.length = 0;
      const reviewed = await does(shown, press(w.edit), press(w.review));
      assert.ok(reviewed.includes(`[${w.save}]`), reviewed.join(" | "));
      // The page goes to what the change comes to, below the form.
      assert.deepEqual(wentTo, ["review"]);
      const reached = shown.drawn.parts.find(
        (part) => part.type === "View" && part.props.ref === "at review",
      );
      assert.ok(reached?.props.accessible);
      const state = shown.drawn.parts.filter(
        (part) => part.type === "HumText" && saidBy(part) === w.pending,
      );
      assert.ok(state.some((part) => holds(reached.path, part.path)));
      const pages = shown.drawn.parts.filter(
        (part) => part.type === "View" && part.props.ref === pageScroll,
      );
      assert.equal(pages.length, 1);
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
                  vendors: [offer],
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
      // Changing the split doesn't settle what happened to the first one.
      const changed = await does(shown, press(w.back), type(w.units, "8"));
      assert.ok(changed.includes(unknown), changed.join(" | "));
      assert.ok(changed.includes(`[${w.reviewOrders}] dimmed`));
      await does(shown, type(w.units, "12"));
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

    it("a delivery Hum refused says so, before and after the order was read again", async () => {
      const receive = answers({ kind: "refused" });
      const read = answers(
        { kind: "unreachable" },
        { kind: "ok", value: { receivingOrder: receivingOrder() } },
      );
      const shown = receivingShow(receivingOrder(), {
        api: { receive: receive.ask, record: read.ask },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(refused), lines.join(" | "));
      assert.ok(!lines.includes(received.unconfirmed));
      assert.ok(lines.includes(`[${received.record}] dimmed`));
      const after = await does(shown, press(received.refresh));
      assert.ok(after.includes(refused), after.join(" | "));
      assert.ok(after.includes(`[${received.record}]`));
    });

    it("a split order's delivery Hum refused says so, before and after the order was read again", async () => {
      const before = splitOrder(
        { status: "dispatched" },
        { lines: [line({ receiving: receiving({ history: [], due: 12 }) })] },
      );
      const shown = splitReceiving({
        order: before,
        api: {
          receiveAllocated: answers({ kind: "refused" }).ask,
          allocatedOrder: answers(
            { kind: "unreachable" },
            { kind: "ok", value: before },
          ).ask,
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "2"),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(refused), lines.join(" | "));
      assert.ok(!lines.includes(received.unconfirmed));
      assert.ok(lines.includes(`[${received.record}] dimmed`));
      const after = await does(shown, press(received.refresh));
      assert.ok(after.includes(refused), after.join(" | "));
      assert.ok(after.includes(`[${received.record}]`));
    });

    it("a close Hum refused says so, before and after the order was read again", async () => {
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
        {
          api: {
            resolveDelivery: answers({ kind: "refused" }).ask,
            record: read.ask,
          },
        },
      )(platform);
      const close = "Close 4 units";
      const lines = await does(
        shown,
        press(returns.close),
        type(returns.reason, "Discontinued"),
        press(close),
      );
      assert.ok(lines.includes(refused), lines.join(" | "));
      assert.ok(!lines.includes(received.unconfirmed));
      assert.ok(lines.includes(`[${close}] dimmed`));
      const after = await does(shown, press(received.refresh));
      assert.ok(after.includes(refused), after.join(" | "));
      assert.ok(after.includes(`[${close}]`));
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

    it("a delivery someone else moved says so, and keeps what was typed", async () => {
      const receive = answers({ kind: "refused", error: "version_changed" });
      const read = answers(
        { kind: "unreachable" },
        {
          kind: "ok",
          value: {
            receivingOrder: receivingOrder({
              receiving: receiving({ due: 2 }),
            }),
          },
        },
      );
      const shown = receivingShow(receivingOrder(), {
        api: { receive: receive.ask, record: read.ask },
      })(platform);
      const packs = `${received.packs} = 1`;
      const lines = await does(
        shown,
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.equal(receive.calls.length, 1);
      // The order did not load, so what moved isn't known yet.
      assert.ok(lines.includes(refused), lines.join(" | "));
      const after = await does(shown, press(received.refresh));
      assert.ok(after.includes(received.changed), after.join(" | "));
      assert.ok(after.includes(packs), after.join(" | "));
      assert.ok(after.includes(`${received.due}, 2`), after.join(" | "));
      const typedOn = await does(shown, type(received.packs, "1"));
      assert.ok(!typedOn.includes(received.changed), typedOn.join(" | "));
    });

    it("a delivery someone else moved says so once, not again after its review", async () => {
      const shown = receivingShow(receivingOrder(), {
        api: {
          receive: answers({ kind: "refused", error: "version_changed" }).ask,
          record: answers({
            kind: "ok",
            value: { receivingOrder: receivingOrder() },
          }).ask,
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(received.changed), lines.join(" | "));
      const back = await does(
        shown,
        press(received.review),
        press(received.back),
      );
      assert.ok(back.includes(`${received.packs} = 1`), back.join(" | "));
      assert.ok(!back.includes(received.changed), back.join(" | "));
    });

    for (const [name, open] of [
      [
        "a delivery",
        (ask: unknown) =>
          receivingShow(receivingOrder(), {
            api: {
              receive: ask,
              record: async () => ({
                kind: "ok",
                value: { receivingOrder: receivingOrder() },
              }),
            },
          }),
      ],
      [
        "a split order's delivery",
        (ask: unknown) => {
          const order = splitOrder(
            { status: "dispatched" },
            {
              lines: [line({ receiving: receiving({ history: [], due: 12 }) })],
            },
          );
          return splitReceiving({
            order,
            api: {
              receiveAllocated: ask,
              allocatedOrder: async () => ({ kind: "ok", value: order }),
            },
          });
        },
      ],
    ] as const)
      it(`${name} that is sent again no longer says it was refused`, async () => {
        const sent = answers({ kind: "refused" });
        const shown = open((...asked: Call) =>
          sent.calls.length ? new Promise(() => {}) : sent.ask(...asked),
        )(platform);
        const lines = await does(
          shown,
          type(received.packs, "1"),
          press(received.review),
          press(received.record),
        );
        assert.ok(lines.includes(refused), lines.join(" | "));
        const again = await does(shown, press(received.record));
        assert.ok(!again.includes(refused), again.join(" | "));
        assert.ok(!again.includes(received.unconfirmed), again.join(" | "));
      });

    // Nothing is left to receive: `enabled` is off, and that isn't a refusal.
    const over = (more: object = {}) =>
      receiving({ history: [], due: 0, enabled: false, ...more });
    const splitDue = (first: object, second: object) =>
      splitOrder(
        { status: "dispatched" },
        {
          lines: [
            line({ receiving: receiving({ history: [], due: 12, ...first }) }),
            secondLine({
              receiving: receiving({ history: [], due: 8, ...second }),
            }),
          ],
        },
      );
    for (const answer of [
      { kind: "refused", error: "version_changed" },
      { kind: "unreachable" },
    ]) {
      it(`a delivery of what is no longer due says what happened, ${answer.kind}`, async () => {
        const shown = receivingShow(receivingOrder(), {
          api: {
            receive: answers(answer).ask,
            record: () =>
              ok({ receivingOrder: receivingOrder({ receiving: over() }) }),
          },
        })(platform);
        const lines = await does(
          shown,
          type(received.packs, "1"),
          press(received.review),
          press(received.record),
        );
        assert.ok(lines.includes(nothingDue), lines.join(" | "));
        assert.ok(!lines.includes(w.denied), lines.join(" | "));
        assert.ok(lines.includes(`${received.due}, 0`), lines.join(" | "));
        assert.ok(
          !lines.some((said) => said.startsWith(`${received.packs} =`)),
        );
        assert.ok(!lines.some((said) => said.includes(received.record)));
      });

      it(`a split order's delivery of what is no longer due says so too, ${answer.kind}`, async () => {
        const held: boolean[] = [];
        const shown = splitReceiving({
          onUnconfirmed: (unconfirmed: boolean) => held.push(unconfirmed),
          api: {
            receiveAllocated: answers(answer).ask,
            allocatedOrder: () =>
              ok(
                splitDue(
                  { due: 0, enabled: false },
                  { due: 0, enabled: false },
                ),
              ),
          },
        })(platform);
        const lines = await does(
          shown,
          type(received.packs, "2"),
          press(received.nextItem("Conveyor bearing")),
          press(received.review),
          press(received.record),
        );
        assert.ok(lines.includes(nothingDue), lines.join(" | "));
        assert.ok(!lines.includes(w.denied), lines.join(" | "));
        assert.ok(!lines.some((said) => said.includes(received.record)));
        // Nothing hangs on this delivery any more, so it can be left.
        assert.equal(held.at(-1), false);
      });
    }

    it("a delivery this person may no longer record isn't called received", async () => {
      const off = { enabled: false };
      const single = receivingShow(receivingOrder(), {
        api: {
          receive: answers({ kind: "refused" }).ask,
          record: () =>
            ok({
              receivingOrder: receivingOrder({ receiving: receiving(off) }),
            }),
        },
      })(platform);
      const several = splitReceiving({
        api: {
          receiveAllocated: answers({ kind: "refused" }).ask,
          allocatedOrder: () => ok(splitDue(off, { due: 0, ...off })),
        },
      })(platform);
      for (const [shown, ...steps] of [
        [single, type(received.packs, "1")],
        [
          several,
          type(received.packs, "2"),
          press(received.nextItem("Conveyor bearing")),
        ],
      ] as const) {
        const lines = await does(
          shown,
          ...steps,
          press(received.review),
          press(received.record),
        );
        assert.ok(lines.includes(w.denied), lines.join(" | "));
        assert.ok(!lines.includes(nothingDue), lines.join(" | "));
      }
    });

    it("a split order's delivery whose first line was received says that the balance changed", async () => {
      const shown = splitReceiving({
        api: {
          receiveAllocated: answers({
            kind: "refused",
            error: "version_changed",
          }).ask,
          allocatedOrder: () => ok(splitDue({ due: 0, enabled: false }, {})),
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "2"),
        press(received.nextItem("Conveyor bearing")),
        press(received.review),
        press(received.record),
      );
      assert.ok(lines.includes(received.changed), lines.join(" | "));
      assert.ok(!lines.includes(received.invalid), lines.join(" | "));
      const typedOn = await does(shown, type(received.packs, "3"));
      assert.ok(typedOn.includes(received.invalid), typedOn.join(" | "));
      assert.ok(!typedOn.includes(received.changed), typedOn.join(" | "));
    });

    it("the way back from a delivery shows the order as it is now", async () => {
      const single = (due: number) =>
        ordered(
          {
            receivingOrder: receivingOrder({
              receiving: receiving({ due, enabled: due > 0 }),
            }),
          },
          { status: "dispatched" },
        );
      const read = answers(
        { kind: "ok", value: single(12) },
        { kind: "ok", value: single(0) },
        { kind: "ok", value: single(0) },
      );
      const one = notice(
        {
          record: read.ask,
          receive: answers({ kind: "refused", error: "version_changed" }).ask,
        },
        { kind: "order", id: "order-1" },
      )(platform);
      const several = answers(
        { kind: "ok", value: splitDue({}, {}) },
        { kind: "ok", value: splitDue({}, { due: 3 }) },
        { kind: "ok", value: splitDue(over(), over()) },
      );
      const two = notice(
        {
          allocatedOrder: several.ask,
          receiveAllocated: answers({
            kind: "refused",
            error: "version_changed",
          }).ask,
        },
        { kind: "allocation", id: "split-1" },
      )(platform);
      const open = `[${received.open}]`;
      // With nothing left to receive there is nothing to discard.
      for (const [shown, reads, out, ...steps] of [
        [one, read, [press("Back to PO-0007")]],
        [
          two,
          several,
          [press(w.back), discard],
          press(received.nextItem("Conveyor bearing")),
        ],
      ] as const) {
        const before = await does(
          shown,
          press(received.open),
          type(received.packs, "1"),
          ...steps,
          press(received.review),
          press(received.record),
        );
        assert.equal(reads.calls.length, 2, before.join(" | "));
        const after = await does(shown, ...out);
        assert.equal(reads.calls.length, 3, after.join(" | "));
        assert.ok(!after.includes(open), after.join(" | "));
      }
    });

    it("a service line's delivery closes when its order may no longer be read", async () => {
      const order = splitOrder(
        { status: "dispatched" },
        {
          lines: [
            line({
              destination: service,
              jobs: [],
              receiving: receiving({ history: [], due: 1 }),
            }),
          ],
        },
      );
      const read = answers(
        { kind: "ok", value: order },
        { kind: "unreachable" },
        { kind: "refused" },
      );
      const shown = notice(
        { allocatedOrder: read.ask },
        { kind: "allocation", id: "split-1" },
      )(platform);
      const packs = `${received.packs} = 1`;
      const lines = await does(
        shown,
        press(directPurchaseCopy.completeService),
        type(received.packs, "1"),
      );
      assert.ok(lines.includes(packs), lines.join(" | "));
      const signal = (online: boolean) => () => {
        shown.show({ online });
      };
      // No answer leaves what was typed; a no does not.
      const after = await does(shown, signal(false), signal(true));
      assert.equal(read.calls.length, 2);
      assert.ok(after.includes(packs), after.join(" | "));
      const gone = await does(shown, signal(false), signal(true));
      assert.equal(read.calls.length, 3);
      assert.ok(!gone.includes(packs), gone.join(" | "));
      assert.ok(!gone.includes(`[Back to PO-0009]`), gone.join(" | "));
    });

    it("a delivery outlives a new read of its order, unless that is refused", async () => {
      const order = request({
        status: "approved",
        order: {
          id: "order-1",
          code: "PO-0007",
          version: 2,
          status: "dispatched",
          terms: terms(),
        },
        receivingOrder: receivingOrder(),
      });
      const back: ((state: string) => void)[] = [];
      const record = answers(
        { kind: "ok", value: order },
        { kind: "unreachable" },
        { kind: "refused" },
      );
      const shown = notice(
        { record: record.ask },
        { kind: "order", id: "order-1" },
        {},
        {
          AppState: {
            addEventListener: (_: string, listen: (state: string) => void) => {
              back.push(listen);
              return { remove: () => {} };
            },
          },
        },
      )(platform);
      const packs = `${received.packs} = 1`;
      const comesBack = () => back.at(-1)?.("active");
      const lines = await does(
        shown,
        press(received.open),
        type(received.packs, "1"),
      );
      assert.ok(lines.includes(packs), lines.join(" | "));
      const after = await does(shown, comesBack);
      assert.equal(record.calls.length, 2);
      assert.ok(after.includes(packs), after.join(" | "));
      assert.ok(after.includes("[Back to PO-0007]"), after.join(" | "));
      const gone = await does(shown, comesBack);
      assert.equal(record.calls.length, 3);
      assert.ok(!gone.includes(packs), gone.join(" | "));
    });

    it("a split order's delivery can't be left while nobody knows if it was recorded", async () => {
      const shown = splitReceiving({
        api: {
          receiveAllocated: answers({ kind: "unreachable" }).ask,
          allocatedOrder: answers({ kind: "unreachable" }).ask,
        },
      })(platform);
      const before = await does(
        shown,
        type(received.packs, "2"),
        press(received.nextItem("Conveyor bearing")),
        press(received.review),
      );
      assert.ok(before.includes(`[${received.back}]`), before.join(" | "));
      const lines = await does(shown, press(received.record));
      assert.ok(lines.includes(`[${received.back}] dimmed`));
    });

    it("a split order's delivery that was only half recorded is not sent again", async () => {
      const receiveAllocated = answers({ kind: "unreachable" });
      const due = (id: string, history: object[] = []) =>
        (id === "line-1" ? line : secondLine)({
          receiving: receiving({ history, due: id === "line-1" ? 12 : 8 }),
        });
      const order = (...lines: object[]) =>
        splitOrder({ status: "dispatched" }, { lines });
      const shown = splitReceiving({
        order: order(due("line-1"), due("line-2")),
        api: {
          receiveAllocated: receiveAllocated.ask,
          // Damaged units stay due, so the numbers alone look untouched.
          allocatedOrder: async () => ({
            kind: "ok",
            value: order(
              due("line-1", [
                {
                  operation_id: sentFirst(receiveAllocated.calls),
                },
              ]),
              due("line-2"),
            ),
          }),
        },
      })(platform);
      const lines = await does(
        shown,
        type(received.packs, "1"),
        type(received.damaged, "4"),
        press(received.nextItem("Conveyor bearing")),
        type(received.packs, "1"),
        press(received.review),
        press(received.record),
      );
      assert.equal(receiveAllocated.calls.length, 1);
      assert.ok(lines.includes(received.unconfirmed), lines.join(" | "));
      assert.ok(lines.includes(`[${received.record}] dimmed`));
    });

    it("an amendment for held units is decided again only once the order was read", async () => {
      const waiting = receiving({
        can_decide_amendment: true,
        history: [
          {
            id: "receipt-1",
            received_at: "2026-12-18T15:30:00.000Z",
            accepted: 6,
            damaged: 1,
            held: 2,
            due: 4,
            amendment: {
              id: "amendment-1",
              version: 1,
              status: "pending",
              units: 2,
              created_at: "2026-12-19T15:30:00.000Z",
              created_by: "Sample Buyer",
              order_total_minor: "7000",
              request_total_minor: "7000",
            },
          },
        ],
      });
      const save = answers({ kind: "unreachable" });
      const read = answers(
        { kind: "unreachable" },
        {
          kind: "ok",
          value: { receivingOrder: receivingOrder({ receiving: waiting }) },
        },
      );
      const shown = resolution(waiting, {
        api: { resolveDelivery: save.ask, record: read.ask },
      })(platform);
      const lines = await does(shown, press(w.approve));
      assert.equal(save.calls.length, 1);
      assert.ok(lines.includes(received.unconfirmed), lines.join(" | "));
      for (const action of [w.approve, w.reject])
        assert.ok(lines.includes(`[${action}] dimmed`), lines.join(" | "));
      const after = await does(shown, press(received.refresh));
      for (const action of [w.approve, w.reject])
        assert.ok(after.includes(`[${action}]`), after.join(" | "));
    });

    it("a close whose numbers have moved since can't be sent", async () => {
      const save = answers({ kind: "unreachable" });
      const shown = resolution(
        {},
        {
          api: {
            resolveDelivery: save.ask,
            record: answers({
              kind: "ok",
              value: {
                receivingOrder: receivingOrder({
                  receiving: receiving({ can_close: true, due: 2 }),
                }),
              },
            }).ask,
          },
        },
      )(platform);
      const lines = await does(
        shown,
        press(returns.close),
        type(returns.reason, "Discontinued"),
        press("Close 4 units"),
      );
      assert.equal(save.calls.length, 1);
      assert.ok(lines.includes(received.changed), lines.join(" | "));
      assert.ok(lines.includes("[Close 4 units] dimmed"));
    });

    it("an amendment that did not load says so, and nothing about a change", async () => {
      const lines = await does(
        resolution(
          {},
          {
            api: {
              previewHeldAmendment: answers({ kind: "unreachable" }).ask,
            },
          },
        )(platform),
        press(returns.reviewAmendment),
      );
      assert.ok(
        lines.includes("This purchase didn’t load."),
        lines.join(" | "),
      );
      assert.ok(!lines.includes(received.unconfirmed));
    });

    it("requests of which one was refused say that they aren't available", async () => {
      const open = (id: string, part_name: string) =>
        request({ id, part_name, status: "approved", allocation_remaining: 4 });
      const shown = notice({
        ...list({
          rows: [open("request-1", "Gear oil"), open("request-2", "V-belt")],
        }),
        record: answers({ kind: "unreachable" }, { kind: "refused" }).ask,
      })(platform);
      const lines = await does(
        shown,
        press("Gear oil"),
        press("V-belt"),
        press("Combine requests · 2 · 8 Stock units"),
      );
      assert.ok(lines.includes(w.denied), lines.join(" | "));
      assert.ok(!lines.includes("Couldn’t load purchases"));
    });

    it("split orders that were changed get a new id, and no total over two currencies", async () => {
      const order = (vendor_id: string, currency: string) => ({
        vendor_id,
        total_minor: "6000",
        total_cost: "60.00",
        currency,
        status: "approved",
        lines: [
          {
            request_id: "request-1",
            part_vendor_id: "offer-1",
            units: 6,
            jobs: [],
            terms: terms(),
          },
        ],
      });
      const preview = answers(
        ...["EUR", "USD"].map((currency) => ({
          kind: "ok",
          value: {
            token: `review-${currency}`,
            preview: [order("vendor-1", "USD"), order("vendor-2", currency)],
          },
        })),
      );
      const shown = allocations({
        api: { previewAllocation: preview.ask },
        catalogue: catalogue({
          partVendors: () => ({
            offers: () =>
              ready({
                ok: true,
                value: {
                  vendors: [offer],
                },
              }),
          }),
        }),
      })(platform);
      const overall = (lines: string[]) =>
        lines.filter((said) => said.startsWith(`${w.total} · `));
      const two = await does(
        shown,
        press("Example Seal Supply"),
        type(w.units, "12"),
        press(w.reviewOrders),
      );
      assert.ok(two.includes(`[${w.saveOrders}]`), two.join(" | "));
      assert.deepEqual(overall(two), []);
      const one = await does(
        shown,
        press(w.back),
        type(w.units, "8"),
        press(w.reviewOrders),
      );
      assert.deepEqual(overall(one), [`${w.total} · 120.00 USD`]);
      const ids = preview.calls.map(
        ([, body]) => (body as { batch_id: string }).batch_id,
      );
      assert.equal(ids.length, 2);
      assert.notEqual(ids[0], ids[1]);
    });

    it("a new request says what is missing while it can't be sent", async () => {
      const lines = await does(notice(list())(platform), press(w.newRequest));
      const missing =
        "Choose a part, where it goes, a vendor and the units first.";
      assert.ok(lines.includes(missing), lines.join(" | "));
    });

    it("a new request keeps its id and its words across a lost signal", async () => {
      const submit = answers(
        { kind: "unreachable" },
        { kind: "ok", value: request() },
      );
      const shown = notice({
        ...list(),
        preview,
        previewDirect: preview,
        submit: submit.ask,
        record: () => ok(request()),
      })(platform);
      const units = `${w.units} = 12`;
      const filled = await does(
        shown,
        press(w.newRequest),
        press("Mechanical seal, 45 mm"),
        press("Main store"),
        press("Example Seal Supply"),
        type(w.units, "12"),
        press(w.submit),
      );
      assert.equal(submit.calls.length, 1, filled.join(" | "));
      const without = await does(shown, () => {
        shown.show({ online: false });
      });
      assert.ok(without.includes(units), without.join(" | "));
      assert.ok(without.includes(`[${w.submit}] dimmed`), without.join(" | "));
      // Over the buttons too: the keyboard leaves the page's top out of sight.
      assert.ok(
        without.lastIndexOf(w.live) > without.indexOf(units),
        without.join(" | "),
      );
      const back = await does(shown, () => {
        shown.show({ online: true });
      });
      assert.ok(back.includes(units), back.join(" | "));
      await does(shown, press(w.submit));
      const [first, second] = submit.calls.map(([, body]) => body);
      assert.equal(submit.calls.length, 2);
      assert.deepEqual(second, first);
    });

    it("a change to an order keeps what was typed across a lost signal", async () => {
      const shown = notice(
        {
          record: () =>
            ok(ordered({ available_actions: ["edit"] }, { status: "pending" })),
        },
        { kind: "order", id: "order-1" },
      )(platform);
      const units = `${w.units} = 9`;
      const lines = await does(shown, press(w.edit), type(w.units, "9"));
      assert.ok(lines.includes(units), lines.join(" | "));
      const without = await does(shown, () => {
        shown.show({ online: false });
      });
      assert.ok(without.includes(units), without.join(" | "));
      const saves = without.indexOf(`[${w.save}] dimmed`);
      assert.equal(without[saves - 1], w.live, without.join(" | "));
      const back = await does(shown, () => {
        shown.show({ online: true });
      });
      assert.ok(back.includes(units), back.join(" | "));
    });

    it("vendors that did not load can be read again, whatever is typed", async () => {
      const offers = answers({ ok: false });
      const shown = allocations({
        catalogue: catalogue({ partVendors: () => ({ offers: offers.ask }) }),
      })(platform);
      const failed = "The parts, vendors or prices didn’t load. Try again.";
      const again = `[${w.refreshRequests}]`;
      const lines = await does(shown);
      assert.ok(lines.includes(failed), lines.join(" | "));
      const typedOn = await does(shown, type(w.units, "3"));
      assert.ok(typedOn.includes(failed), typedOn.join(" | "));
      assert.ok(typedOn.includes(again), typedOn.join(" | "));
      await does(shown, press(w.refreshRequests));
      assert.equal(offers.calls.length, 2);
    });

    it("an order is received only with a signal", async () => {
      const shown = notice(
        {
          record: () =>
            ok(
              request({
                status: "approved",
                order: {
                  id: "order-1",
                  code: "PO-0007",
                  version: 2,
                  status: "dispatched",
                  terms: terms(),
                },
                receivingOrder: receivingOrder(),
              }),
            ),
        },
        { kind: "order", id: "order-1" },
      )(platform);
      const lines = await does(shown);
      assert.ok(lines.includes(`[${received.open}]`), lines.join(" | "));
      shown.drawn = shown.show({ online: false });
      const without = await does(shown);
      assert.ok(!without.some((said) => said.startsWith(`[${received.open}]`)));
      assert.ok(without.some((said) => said.includes(w.live)));
    });

    it("a request whose order waits is listed as waiting under orders only", async () => {
      const amended = request({
        ...decisions,
        status: "approved",
        order: {
          id: "order-1",
          code: "PO-0007",
          version: 2,
          status: "pending",
          terms: terms(),
        },
      });
      const shown = notice(list({ rows: [amended] }))(platform);
      const waiting = "# Waiting for you · 1";
      const requests = await does(shown);
      assert.ok(requests.some((said) => said.includes("PR-0012")));
      assert.ok(!requests.includes(waiting), requests.join(" | "));
      const orders = await does(shown, press(w.orders));
      assert.ok(orders.includes(waiting), orders.join(" | "));
    });

    it("no number is given for what waits while a split order waits outside the group", async () => {
      const mine = request({
        ...decisions,
        status: "approved",
        order: {
          id: "order-1",
          code: "PO-0007",
          version: 2,
          status: "pending",
          terms: terms(),
        },
      });
      const shared = (status: string) =>
        ordered({
          id: "request-4",
          allocation_orders: [{ ...splitRow, status }],
        });
      const titles = async (status: string) => {
        const shown = notice(list({ rows: [mine, shared(status)] }))(platform);
        const lines = await does(shown, press(w.orders));
        assert.ok(lines.some((said) => said.includes(splitRow.code)));
        return lines.filter((said) => said.startsWith("# Waiting for you"));
      };
      assert.deepEqual(await titles("pending"), ["# Waiting for you"]);
      assert.deepEqual(await titles("approved"), ["# Waiting for you · 1"]);
    });

    it("what is left of an order is called held only where something is held", async () => {
      const titles = async (more: object) =>
        (await does(resolution(more)(platform))).filter((said) =>
          said.startsWith("# "),
        );
      assert.deepEqual(await titles({}), ["# Held and still due"]);
      assert.deepEqual(await titles({ history: [] }), [`# ${received.due}`]);
      // Closed, so nothing is due either: the row says it all.
      const closed = {
        history: [],
        due: 0,
        can_close: false,
        closure: {
          id: "closure-1",
          operation_id: "close-1",
          units: 4,
          reason: "No longer made.",
          created_at: "2026-02-05T09:00:00.000Z",
        },
      };
      assert.deepEqual(await titles(closed), []);
      const lines = await does(resolution(closed)(platform));
      assert.ok(
        lines.some((said) => said.includes("Closed 4 units. No longer made.")),
        lines.join(" | "),
      );
    });

    it("a split form says what is wrong with a field on the field itself", async () => {
      const shown = allocations({
        catalogue: catalogue({
          partVendors: () => ({
            offers: () => ready({ ok: true, value: { vendors: [offer] } }),
          }),
        }),
      })(platform);
      const hinted = () =>
        shown.drawn.parts
          // What a screen reader stops at: a row, or the box that is typed in.
          .filter((p) => p.type === "Press" || p.props.accessibilityLabel)
          .map(({ props }) => [
            props.label ?? props.accessibilityLabel,
            props.hint ?? props.accessibilityHint,
          ])
          .filter(([, hint]) => hint);
      await does(shown);
      assert.deepEqual(hinted(), []);
      await does(shown, press(w.reviewOrders));
      assert.deepEqual(hinted(), [[offer.vendor_name, w.allocationError]]);
      await does(shown, press(offer.vendor_name), press(w.reviewOrders));
      assert.deepEqual(hinted(), [[w.units, w.allocationError]]);
    });
  });
