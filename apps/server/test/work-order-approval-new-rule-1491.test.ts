import assert from "node:assert/strict";
import { it } from "node:test";
import { setAuditContext } from "@hum/db";
import { applyWorkOrderUpdate } from "../src/work-orders.ts";
import {
  approve,
  begin,
  FINE,
  good,
  latest,
  pushed,
  reject,
  said,
} from "./approval-calls.ts";
import {
  cost,
  edit,
  history,
  id,
  make,
  rule,
  rules,
  schedule,
  writeAs,
} from "./approval-harness.ts";

// A rule made or changed after the work order (#1491; Approval rules 1, 4 and
// 9). It reaches work nobody decided on at that work's next edit that a rule
// reads, and work with a decision only when an edit crosses a rule.

const BIG = { cost_over: 2500 };
const change = async (rule_id: string, over: object) => {
  const now = (await rules("GET")).rules.find((r) => r.id === rule_id);
  await rules("PUT", `/${rule_id}`, {
    name: "Big jobs",
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    ...over,
    version: now?.version,
  });
};
const flip = (rule_id: string, enabled: boolean) =>
  rules("PATCH", `/${rule_id}`, { enabled });

/** A rule that covers work at 3,000 only after that work was made. */
const SINCE: Record<string, (work: () => Promise<string>) => Promise<string>> =
  {
    "was added": async (work) => {
      const order = await work();
      await rule("Big jobs", BIG);
      return order;
    },
    "had its limit lowered": async (work) => {
      const by = await rule("Big jobs", { cost_over: 9000 });
      const order = await work();
      await change(by, BIG);
      return order;
    },
    "was switched on": async (work) => {
      const by = await rule("Big jobs", BIG);
      await flip(by, false);
      const order = await work();
      await flip(by, true);
      return order;
    },
    "was there when the site switched approvals on": async (work) => {
      await rules("PATCH", "", { on: false });
      await rule("Big jobs", BIG);
      const order = await work();
      await rules("PATCH", "", { on: true });
      return order;
    },
  };
const dear = async () => {
  const order = await make();
  await cost(order, 3000);
  return order;
};

for (const [how, since] of Object.entries(SINCE))
  it(`asks about work nobody decided on at its next edit once a rule ${how}`, async () => {
    const order = await since(dear);
    assert.deepEqual(await history(order), [], "saving a rule asks nobody");
    await edit(order, { title: "Replace press seal and gasket" });
    assert.deepEqual(await history(order), [], "no rule reads the title");
    await cost(order, 2600);
    assert.deepEqual(await history(order), ["Big jobs waiting"]);
  });

it("asks for a phone's edit too, and carries on work that has started", async () => {
  const order = await dear();
  await schedule(order);
  assert.deepEqual(await said(begin("Technician", order)), FINE);
  await rule("Big jobs", BIG);
  const sent = await pushed("Planner", {
    op: "update",
    record_id: order,
    fields: { work_type: "inspection" },
    base: { work_type: 1 },
  });
  assert.deepEqual(sent, ["applied", null]);
  assert.deepEqual(await history(order), ["Big jobs waiting started"]);
});

const ENDS: Record<string, (by: string, on: boolean) => Promise<unknown>> = {
  rule: flip,
  site: (_, on) => rules("PATCH", "", { on }),
};
for (const [what, turn] of Object.entries(ENDS))
  it(`asks anew at the next edit when the ${what} that ended a wait is on again`, async () => {
    const by = await rule("Big jobs", BIG);
    const order = await dear();
    await turn(by, false);
    await turn(by, true);
    const ended = `Big jobs ended ${what}_off`;
    assert.deepEqual(await history(order), [ended]);
    await cost(order, 3100);
    assert.deepEqual(await history(order), [ended, "Big jobs waiting"]);
  });

for (const [state, decide] of Object.entries({
  approved: approve,
  rejected: reject,
}))
  it(`leaves ${state} work alone until an edit crosses a rule`, async () => {
    const by = await rule("Big jobs", BIG);
    const order = await make({ urgency: "emergency" });
    await cost(order, 3000);
    await schedule(order);
    await good(begin("Technician", order));
    await good(decide("Manager", order));
    const decided = [`Big jobs ${state} started`];
    await change(by, { cost_over: 1000 });
    await rule("Repairs", { work_type: "corrective" });
    await edit(order, { title: "Replace press seal and gasket" });
    await cost(order, 3100);
    assert.deepEqual(await history(order), decided);

    await rule("Safety work", { work_type: "safety" });
    await edit(order, { work_type: "safety" });
    const again = await latest(order);
    assert.equal(again.state, "waiting", "it crossed Safety work");
    await rules("PATCH", "", { on: false });
    await rules("PATCH", "", { on: true });
    await cost(order, 3200);
    assert.deepEqual(
      await history(order),
      [...decided, "Big jobs ended site_off started"],
      "the first in the list asked, and what a person decided still counts",
    );
  });

it("leaves work that waits alone when a rule above now covers it", async () => {
  const above = await rule("All repairs", { work_type: "corrective" });
  await flip(above, false);
  await rule("Big jobs", BIG);
  const order = await dear();
  await flip(above, true);
  await cost(order, 3100);
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("leaves work an import changed alone until an edit crosses a rule", async () => {
  const order = await dear();
  await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    await applyWorkOrderUpdate(tx, id("Planner"), order, {
      title: "Imported again",
    });
  });
  await rule("Big jobs", BIG);
  await cost(order, 3100);
  assert.deepEqual(await history(order), []);
  await cost(order, 2500);
  await cost(order, 2501);
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});
