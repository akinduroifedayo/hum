import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistFinding, FindingResponse } from "@hum/session";
import { createElement, useEffect } from "react";
import {
  type AnswerNow,
  answerStanding,
  type SentAnswer,
  sendAs,
  useFocusBack,
} from "../src/work-orders/finding-answer.ts";
import { mount } from "./client-root.ts";

// What the finding dialog makes of the checklist while it is open (#1701):
// its own answer comes back by id, whether or not its reply ever did.

const reason = (text: string) => ({ kind: "no_action", reason: text }) as const;
const link = (id: string | null) =>
  ({ kind: "link", linked_work_order_id: id }) as const;
const none: AnswerNow = {
  decision: null,
  work_order_id: null,
  answer_id: null,
};
const decided = (id: string): AnswerNow => ({
  decision: { id } as FindingResponse,
  work_order_id: null,
  answer_id: id,
});
const linked = (id: string | null): AnswerNow => ({
  decision: null,
  work_order_id: "repair",
  answer_id: id,
});
const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe("an answer whose reply was lost", () => {
  it("keeps one id for one answer, however often it is sent", () => {
    const make = ids();
    let sent: SentAnswer[] = [];
    const send = (input: ReturnType<typeof reason | typeof link>) => {
      const next = sendAs(sent, input, make);
      sent = next.sent;
      return next.id;
    };
    assert.equal(send(reason("Guard is back on")), "id-1");
    assert.equal(send(reason(" Guard is back on ")), "id-1");
    assert.equal(send(reason("Cleaned")), "id-2");
    assert.equal(send(reason("Guard is back on")), "id-1", "typed back again");
    assert.equal(send(link("repair")), "id-3");
    assert.equal(send(link("other")), "id-4");
    assert.equal(send(link("repair")), "id-3");
  });

  for (const [what, input, theirs] of [
    ["reason", reason("Guard is back on"), decided],
    ["link", link("repair"), linked],
  ] as const) {
    const { sent, id } = sendAs([], input, ids());
    const now = (answer: AnswerNow, more = {}) =>
      answerStanding(answer, { sent, input, mayAnswer: true, ...more });

    it(`knows its own ${what} when the checklist shows it`, () => {
      assert.equal(now(theirs(id)), "saved");
    });

    it(`says someone else answered when the ${what} there isn't its own`, () => {
      assert.equal(now(decided("theirs")), "decided");
      assert.equal(now(linked("theirs")), "linked");
      assert.equal(now(linked(null)), "linked", "a follow-up was raised");
    });

    it(`lets the ${what} be sent again when nothing answered`, () => {
      assert.equal(now(none), "open");
      assert.equal(sendAs(sent, input, ids()).id, id);
    });

    it(`doesn't pass a change made since off as the saved ${what}`, () => {
      const changed = what === "reason" ? reason("Cleaned") : link("other");
      assert.equal(now(theirs(id), { input: changed }), "earlier");
    });
  }

  it("stops when the person may no longer answer", () => {
    const input = reason("Guard is back on");
    const { sent, id } = sendAs([], input, ids());
    const now = { sent, input, mayAnswer: false };
    assert.equal(answerStanding(none, now), "not_yours");
    assert.equal(answerStanding(decided(id), now), "saved");
  });

  it("takes the page's newer list over a checklist that shows no answer", () => {
    const now = { sent: [], input: reason("x"), mayAnswer: true };
    assert.equal(
      answerStanding(none, { ...now, answered: true }),
      "linked",
      "a follow-up raised since",
    );
  });
});

describe("where focus goes when the dialog closes", () => {
  it("is moved after the dialog has given focus back", async () => {
    const moves: string[] = [];
    // The dialog's own return, as useModalDialog does it.
    const Dialog = () => {
      useEffect(() => () => void moves.push("page title"), []);
      return null;
    };
    let show = (_: string | null) => {};
    const { useState, act } = await import("react");
    await mount(() => {
      const [step, setStep] = useState<string | null>(null);
      show = setStep;
      useFocusBack(step, (id) => moves.push(`step ${id}`));
      return step ? createElement(Dialog) : null;
    });
    for (const id of ["a", "b"]) {
      await act(async () => show(id));
      assert.equal(moves.length, 0, "nothing moves while it is open");
      await act(async () => show(null));
      assert.deepEqual(moves.splice(0), ["page title", `step ${id}`]);
    }
  });
});
