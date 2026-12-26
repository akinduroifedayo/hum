import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import {
  approve,
  good,
  latest,
  orderAs,
  reject,
  submit,
} from "./approval-calls.ts";
import { cost, edit, h, make, push, rule } from "./approval-harness.ts";

/** Each approval the work order has had, by its rule, oldest first. */
async function asked(order: string): Promise<string[]> {
  const { rows } = await h.pool.query<{ said: string }>(
    `SELECT rule_name || ' ' || state AS said FROM work_order_approval
     WHERE work_order_id = $1 ORDER BY asked_order`,
    [order],
  );
  return rows.map((row) => row.said);
}

/** Inspection work a phone last saw as corrective work and calls safety work. */
async function clashed() {
  const order = await make();
  await edit(order, { work_type: "inspection" });
  const clash = await push(
    {
      op: "update",
      record_id: order,
      fields: { work_type: "safety" },
      base: { work_type: 1 },
      made_offline: true,
    },
    "Planner",
  );
  if (clash.outcome !== "conflict") assert.fail(JSON.stringify(clash));
  const conflict = clash.conflicts[0]?.id ?? assert.fail("no conflict");
  const answer = async (
    fields: Record<string, string | number>,
    change_id = randomUUID(),
  ) => {
    const sent = await push(
      { table: "sync_conflict", record_id: conflict, change_id, fields },
      "Planner",
    );
    assert.equal(sent.outcome, "applied", JSON.stringify(sent));
    return change_id;
  };
  const settle = () => answer({ kind: "settle", keep: "device", seen: 2 });
  return { order, settle, answer };
}

/** Work a rule asked about, and an edit that crosses into another rule. */
interface Crossing {
  order: string;
  cross: () => Promise<unknown>;
  now: { work_type?: string; estimated_cost?: number };
}

const CROSSINGS: Record<string, () => Promise<Crossing>> = {
  "a work type saved on the web": async () => {
    const order = await make({ work_type: "inspection" });
    const now = { work_type: "safety" };
    return { order, cross: () => edit(order, now), now };
  },
  "an estimated cost saved on the web": async () => {
    const order = await make({ work_type: "inspection" });
    return {
      order,
      cross: () => cost(order, 4850),
      now: { estimated_cost: 4850 },
    };
  },
  "a phone's edit": async () => {
    const order = await make({ work_type: "inspection" });
    const now = { work_type: "safety" };
    const cross = async () => {
      const sent = await push(
        {
          op: "update",
          record_id: order,
          fields: now,
          base: { work_type: 1 },
          made_offline: true,
        },
        "Planner",
      );
      assert.equal(sent.outcome, "applied", JSON.stringify(sent));
    };
    return { order, cross, now };
  },
  "a conflict settled": async () => {
    const { order, settle } = await clashed();
    return { order, cross: settle, now: { work_type: "safety" } };
  },
  "a settled conflict undone": async () => {
    const { order, settle, answer } = await clashed();
    const change_id = await settle();
    return {
      order,
      cross: () => answer({ kind: "undo", change_id }),
      now: { work_type: "inspection" },
    };
  },
};

for (const [what, setUp] of Object.entries(CROSSINGS)) {
  const ready = async () => {
    await rule("Safety work", { work_type: "safety" });
    await rule("Big jobs", { cost_over: 2500 });
    await rule("Inspections", { work_type: "inspection" });
    return setUp();
  };
  const holds = async ({ order, now }: Crossing) => {
    const work = await orderAs("Planner", order);
    for (const [field, value] of Object.entries(now))
      assert.equal(work[field as keyof typeof work], value, "it was written");
    return work.approval?.state;
  };

  it(`leaves rejected work rejected on ${what}, until it is submitted again`, async () => {
    const crossing = await ready();
    const { order, cross } = crossing;
    await good(reject("Manager", order));
    const { id: rejected } = await latest(order);
    const before = await asked(order);
    await cross();
    assert.equal(await holds(crossing), "rejected");
    assert.deepEqual(await asked(order), before);
    await good(submit(order, rejected));
    assert.equal(await holds(crossing), "waiting");
  });

  it(`asks again about approved work on ${what}`, async () => {
    const crossing = await ready();
    const { order, cross } = crossing;
    await good(approve("Manager", order));
    const before = await asked(order);
    assert.match(before.at(-1) ?? "", / approved$/);
    await cross();
    assert.equal(await holds(crossing), "waiting");
    const after = await asked(order);
    assert.deepEqual(after.slice(0, -1), before, "the decision is kept");
    assert.match(after.at(-1) ?? "", / waiting$/);
  });
}
