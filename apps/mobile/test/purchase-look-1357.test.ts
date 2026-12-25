import assert from "node:assert/strict";
import { test } from "node:test";
import { purchaseCopy as w } from "@hum/session";
import {
  nothingDue,
  purchaseDecisionNote,
  purchaseOrderTotal,
  waitsForYou,
} from "../src/parts/purchase-look.ts";

// What a purchase says before anything is pressed (#1357): whom it waits for,
// why it can't be approved here, and a total only when the lines add up.

test("a purchase waits for whoever may approve it, or only reject it", () => {
  assert.equal(waitsForYou({ available_actions: ["approve", "reject"] }), true);
  assert.equal(waitsForYou({ available_actions: ["reject"] }), true);
  assert.equal(waitsForYou({ available_actions: ["edit", "dispatch"] }), false);
  assert.equal(waitsForYou({ available_actions: [] }), false);
  assert.equal(waitsForYou({}), false);
});

test("the reason stands only where approving is off, and only while it waits", () => {
  const says = (status: string, actions: string[], sameCurrency = true) =>
    purchaseDecisionNote({ status, actions, sameCurrency });
  assert.equal(says("pending", []), w.required);
  assert.equal(says("pending", ["edit"]), w.required);
  assert.equal(says("pending", ["reject"]), w.over);
  // A limit is in the site's currency: nothing is claimed about another one.
  assert.equal(says("pending", ["reject"], false), null);
  assert.equal(says("pending", ["approve", "reject"]), null);
  for (const status of ["approved", "rejected", "dispatched"])
    assert.equal(says(status, []), null, status);
});

test("an order's total is its lines, and there is none over two currencies", () => {
  const line = (currency: string, total_minor: string) => ({
    terms: { currency, total_minor },
  });
  assert.deepEqual(
    purchaseOrderTotal([line("USD", "6000"), line("USD", "4000")]),
    { total: "100.00", currency: "USD" },
  );
  assert.equal(
    purchaseOrderTotal([line("USD", "6000"), line("EUR", "4000")]),
    null,
  );
  assert.equal(purchaseOrderTotal([]), null);
});

test("nothing is due only once the units are in, not while they can't be received", () => {
  assert.equal(nothingDue({ enabled: false, due: 0 }), true);
  assert.equal(nothingDue({ enabled: false, due: 4 }), false);
  assert.equal(nothingDue({ enabled: true, due: 0 }), false);
  assert.equal(nothingDue(undefined), false);
});
