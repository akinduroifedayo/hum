import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CreditMethod,
  creditMethods,
  creditWork,
  type ReportLabour,
  type ReportOrder,
} from "../src/index.ts";

const HOUR = 3_600_000;
const order = (
  id: string,
  lead_id: string | null = null,
  others: string[] = [],
): ReportOrder => ({
  id,
  code: `WO-${id}`,
  name: `Work ${id}`,
  values: {},
  asset_id: null,
  asset_ids: [],
  lead_id,
  assigned_ids: lead_id === null ? others : [lead_id, ...others],
});
const time = (
  work_order_id: string,
  person_id: string,
  hours: number | null,
): ReportLabour => ({
  work_order_id,
  person_id,
  started_at: "2026-12-01T08:00:00.000Z",
  ms: hours === null ? null : hours * HOUR,
});

const credits = (
  orders: ReportOrder[],
  labour: ReportLabour[],
  method: CreditMethod,
) =>
  Object.fromEntries(
    creditWork(orders, labour, method).people.map((person) => [
      person.person_id,
      person.credit,
    ]),
  );

describe("crediting one shared work order", () => {
  const shared = [order("1", "dana", ["marco", "ines"])];
  const logged = [
    time("1", "dana", 1),
    time("1", "dana", 2),
    time("1", "marco", 1),
  ];

  it("offers the lead, everyone assigned, everyone who logged time, or hours", () => {
    assert.deepEqual(
      Object.fromEntries(
        creditMethods.map((method) => [
          method,
          credits(shared, logged, method),
        ]),
      ),
      {
        lead: { dana: 1 },
        assigned: { dana: 1, ines: 1, marco: 1 },
        logged: { dana: 1, marco: 1 },
        hours: { dana: 0.75, marco: 0.25 },
      },
    );
  });

  it("counts the work order once whatever the credits add up to", () => {
    for (const method of creditMethods) {
      const credit = creditWork(shared, logged, method);
      assert.equal(credit.work_orders, 1, method);
      assert.equal(credit.credited, 1, method);
      assert.equal(
        credit.overlaps,
        method === "assigned" || method === "logged",
        method,
      );
    }
  });

  it("credits someone who logged time without being assigned", () => {
    const helped = [time("1", "sam", 2)];
    assert.deepEqual(credits(shared, helped, "hours"), { sam: 1 });
    assert.deepEqual(credits(shared, helped, "logged"), { sam: 1 });
  });
});

describe("work nobody can be credited for yet", () => {
  const orders = [order("1", "dana", ["marco"]), order("2", "dana")];
  const before = [time("1", "dana", 3), time("1", "marco", 1)];

  it("keeps unlogged work apart, never credited to its lead", () => {
    const credit = creditWork(orders, before, "hours");
    assert.equal(credit.work_orders, 2);
    assert.equal(credit.credited, 1);
    assert.deepEqual(credit.uncredited, ["2"]);
    assert.deepEqual(credits(orders, before, "hours"), {
      dana: 0.75,
      marco: 0.25,
    });
  });

  it("works the shares out again once time is added", () => {
    const after = [...before, time("2", "marco", 2), time("1", "marco", 2)];
    const credit = creditWork(orders, after, "hours");
    assert.deepEqual(credit.uncredited, []);
    assert.deepEqual(credits(orders, after, "hours"), {
      marco: 1.5,
      dana: 0.5,
    });
  });

  it("holds a running timer apart until it stops", () => {
    const running = [time("1", "dana", 3), time("1", "marco", null)];
    const credit = creditWork([order("1", "dana")], running, "hours");
    assert.deepEqual(credit.running, ["1"]);
    assert.deepEqual(credits([order("1")], running, "hours"), { dana: 1 });
    assert.deepEqual(
      creditWork([order("2")], [time("2", "dana", null)], "logged").uncredited,
      ["2"],
    );
  });

  it("treats a zero-length entry as no time, not a share of nothing", () => {
    const credit = creditWork([order("1")], [time("1", "dana", 0)], "hours");
    assert.deepEqual(credit.people, []);
    assert.deepEqual(credit.uncredited, ["1"]);
  });

  it("keeps work with no lead or nobody assigned apart too", () => {
    const open = [order("1"), order("2", null, ["marco"])];
    assert.deepEqual(creditWork(open, [], "lead").uncredited, ["1", "2"]);
    assert.deepEqual(creditWork(open, [], "assigned").uncredited, ["1"]);
  });
});
