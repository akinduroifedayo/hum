import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  purchaseCopy,
  receivingCopy as received,
  replenishmentWords,
} from "@hum/session";
import { platforms } from "./draw-part.ts";
import {
  decisions,
  drafting,
  line,
  notice,
  ordered,
  press,
  ready,
  receiving,
  receivingOrder,
  receivingShow,
  type Shown,
  secondLine,
  settle,
  split,
  splitOrder,
  splitReceiving,
  suggestion,
  type,
} from "./phone-purchases-1357-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";

// #1363: what a purchase says about its buttons, only for as long as it is so.

const w = purchaseCopy;
const lines = async (shown: Shown, ...steps: ((shown: Shown) => void)[]) => {
  await settle(shown);
  for (const step of steps) {
    step(shown);
    await settle(shown);
  }
  return heard(shown.drawn);
};
const boxes = (said: string[]) =>
  said.filter((one) => one.startsWith(`${w.decisionReason} =`)).length;
const askReason = t("mobile.purchases.rejectReason");
const enter = t("mobile.purchases.enterDelivery");
const nothingDue = t("mobile.purchases.nothingDue");
/** What is drawn in the red of a problem. */
const problems = ({ drawn }: Shown) =>
  drawn.parts.flatMap(({ type, props }) =>
    typeof type === "function" &&
    type.name === "Note" &&
    props.tone === "redline"
      ? [props.body]
      : [],
  );

for (const platform of platforms)
  describe(`${platform}: a purchase's buttons`, () => {
    it("ask why a split order is rejected until a reason is there, and wait while the answer is sent", async () => {
      const shown = notice(
        {
          allocatedOrder: () =>
            ready({ kind: "ok", value: splitOrder({}, decisions) }),
          decideAllocation: () => new Promise(() => {}),
        },
        { kind: "allocation", id: "split-1" },
      )(platform);
      const before = await lines(shown);
      assert.equal(boxes(before), 1);
      assert.ok(before.join(" | ").includes(askReason), before.join(" | "));
      assert.ok(before.includes(`[${w.reject}] dimmed`), before.join(" | "));
      const after = await lines(shown, type(w.decisionReason, "Too many"));
      assert.ok(!after.join(" | ").includes(askReason), after.join(" | "));
      assert.ok(after.includes(`[${w.reject}]`), after.join(" | "));
      const sent = await lines(shown, press(w.approve));
      for (const button of [w.approve, w.reject])
        assert.ok(sent.includes(`[${button}] dimmed`), sent.join(" | "));
    });

    it("ask for no reason where nobody can reject", async () => {
      const approves = await lines(
        split(splitOrder({}, { available_actions: ["approve"] }))(platform),
      );
      assert.equal(boxes(approves), 1);
      assert.ok(!approves.join(" | ").includes(askReason));
      assert.equal(boxes(await lines(split(splitOrder())(platform))), 0);
    });

    it("say each thing once while a line of a split order is amended", async () => {
      const said = await lines(
        split(
          splitOrder({}, { available_actions: ["reject"], can_edit: true }),
        )(platform),
        press(w.edit),
      );
      assert.equal(boxes(said), 1, said.join(" | "));
      assert.equal(said.filter((one) => one === w.over).length, 1);
    });

    it("ask for the units of a delivery only until some are typed", async () => {
      const shown = receivingShow(receivingOrder())(platform);
      assert.ok((await lines(shown)).includes(enter));
      const typed = await lines(shown, type(received.packs, "1"));
      assert.ok(!typed.includes(enter), typed.join(" | "));
      const review = await lines(shown, press(received.review));
      assert.ok(!review.includes(enter), review.join(" | "));
    });

    it("don't call a split order's delivery wrong while its units are right", async () => {
      const shown = splitReceiving()(platform);
      const typed = await lines(shown, type(received.packs, "1"));
      assert.ok(!typed.includes(received.invalid), typed.join(" | "));
    });

    it("give way to why nothing can be recorded: nothing is due, or no signal", async () => {
      const over = receiving({ history: [], due: 0, enabled: false });
      const single = receivingShow(receivingOrder(), {
        api: {
          receive: () => ready({ kind: "refused", error: "version_changed" }),
          record: () =>
            ready({
              kind: "ok",
              value: { receivingOrder: receivingOrder({ receiving: over }) },
            }),
        },
      })(platform);
      const order = (due: object) =>
        splitOrder(
          { status: "dispatched" },
          {
            lines: [line({ receiving: due }), secondLine({ receiving: null })],
          },
        );
      const several = splitReceiving({
        order: order(receiving({ history: [], due: 12 })),
        api: {
          receiveAllocated: () =>
            ready({ kind: "refused", error: "version_changed" }),
          allocatedOrder: () => ready({ kind: "ok", value: order(over) }),
        },
      })(platform);
      for (const shown of [single, several]) {
        const said = await lines(
          shown,
          type(received.packs, "1"),
          press(received.review),
          press(received.record),
        );
        assert.deepEqual(problems(shown), [nothingDue]);
        assert.ok(!said.includes(enter), said.join(" | "));
        const without = await lines(shown, () => {
          shown.show({ online: false });
        });
        assert.ok(without.includes(w.live), without.join(" | "));
        for (const other of [nothingDue, w.denied])
          assert.ok(!without.includes(other), without.join(" | "));
      }
      // One that could still be received says no more than that, either.
      const unread = await lines(splitReceiving({ online: false })(platform));
      assert.ok(unread.includes(w.live));
      assert.ok(!unread.includes(w.denied), unread.join(" | "));
    });

    it("say what a draft still needs only while it needs it, and what no signal means for it", async () => {
      const incomplete = t("mobile.purchases.draftIncomplete");
      const record = ordered(
        { available_actions: ["edit"] },
        { status: "approved", dispatch: undefined },
      );
      const amend = await lines(drafting({ record })(platform));
      assert.ok(!amend.includes(incomplete), amend.join(" | "));
      // On top of the page and over its buttons.
      for (const [props, says] of [
        [{}, w.live],
        [{ suggestion, alertId: "alert-1" }, replenishmentWords.offline()],
      ] as const) {
        const said = await lines(
          drafting({ ...props, offline: true })(platform),
        );
        assert.equal(
          said.filter((one) => one.includes(says)).length,
          2,
          said.join(" | "),
        );
      }
    });
  });
