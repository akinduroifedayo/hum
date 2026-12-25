import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { wrongLimits } from "../src/purchase-limits.ts";

// Settings › Purchasing (#1361): the amount that can't be sent is named at its
// own field. A Manager with neither amount decides nothing, which is allowed.

const view = {
  currency: "USD",
  version: 3,
  escalation_person_id: null,
  limits: null,
  managers: [
    { id: "m1", name: "Priya Sharma" },
    { id: "m2", name: "Dana Reyes" },
  ],
};
const wrong = (request: string, order: string) =>
  wrongLimits(
    view,
    { enabled: true, escalation: "", limits: { m1: { request, order } } },
    "m1",
  );

describe("which amount is wrong", () => {
  it("takes two amounts, or none", () => {
    assert.deepEqual(wrong("500", "1200.50"), []);
    assert.deepEqual(wrong("", ""), []);
    assert.deepEqual(wrong("  ", ""), []);
  });

  it("names the one that is missing", () => {
    assert.deepEqual(wrong("500", ""), ["order"]);
    assert.deepEqual(wrong(" ", "1200"), ["request"]);
  });

  it("names the one that is no amount", () => {
    assert.deepEqual(wrong("5oo", "1200"), ["request"]);
    assert.deepEqual(wrong("500", "12.505"), ["order"]);
    assert.deepEqual(wrong("-1", "abc"), ["request", "order"]);
  });

  it("reads a Manager with nothing typed as one with no limits", () => {
    assert.deepEqual(
      wrongLimits(view, { enabled: true, escalation: "", limits: {} }, "m2"),
      [],
    );
  });
});
