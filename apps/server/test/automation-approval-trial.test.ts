import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, updateRecord } from "@hum/db";
import type {
  AutomationRuleInput,
  RaiseWorkOrderAction,
  RuleAction,
} from "@hum/session";
import {
  answer,
  approvalOf,
  call,
  h,
  history,
  id,
  input,
  line,
  make,
  objectAt,
  press,
  rule,
  ruleOf,
  schedule,
  site,
  start,
  WAITING,
  writeAs,
} from "./approval-harness.ts";
import { automationSteps } from "./automation-steps.ts";

/** Trial: work an automation rule raises or plans (#1501, #1502) where approval rules apply (#1481, #1488, #1491). */

const raises = (over: Partial<RaiseWorkOrderAction> = {}): RuleAction => ({
  kind: "raise_work_order",
  title: "Check the press seal",
  work_type: "corrective",
  urgency: "normal",
  ...over,
});
const steps = () => automationSteps(h.appPool, h.pool);
let made = 0;
const ruleOn = (
  over: Partial<AutomationRuleInput>,
  who: "Planner" | "Manager" = "Planner",
) =>
  steps().addOn(id(who), site, {
    name: `Press watch ${++made}`,
    event: "asset_changed",
    conditions: [],
    actions: [raises()],
    ...over,
  });
const eventOf = async (record: string, kind: string) =>
  (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1",
      [record, kind],
    )
  ).rows[0]?.id ?? assert.fail(`no ${kind}`);
const changed = async () => {
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "asset", press, { name: `Press ${++made}` }),
  );
  return eventOf(press, "asset_changed");
};
const raisedBy = async (automation: string) =>
  (
    await h.pool.query<{ order: string }>(
      `SELECT done ->> 'work_order_id' AS order FROM automation_rule_run,
              jsonb_array_elements(did) done
       WHERE rule_id = $1 AND done ->> 'did' = 'raised'`,
      [automation],
    )
  ).rows.map((row) => row.order);
async function raised(over: Partial<RaiseWorkOrderAction> = {}) {
  const automation = await ruleOn({ actions: [raises(over)] });
  await steps().deliver([await changed()]);
  const [order] = await raisedBy(automation);
  await steps().pause(id("Planner"), site, automation);
  return { order: order ?? assert.fail("nothing raised"), automation };
}

test("work a rule raises asks for approval as a person's does, once, and waits", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const byHand = await make();
  const { order } = await raised();
  assert.equal(await ruleOf(byHand), "Corrective work");
  assert.equal(await ruleOf(order), "Corrective work");
  assert.deepEqual(await history(order), ["Corrective work waiting"]);
  await schedule(order);
  assert.deepEqual(await answer(start(order)), WAITING);
});

test("work no approval rule matches asks nobody", async () => {
  await rule("Safety only", { work_type: "safety" });
  const { order } = await raised();
  assert.equal(await approvalOf(order), null);
});

test("Emergency work a rule raises still asks", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const { order } = await raised({ urgency: "emergency" });
  assert.deepEqual(await history(order), ["Corrective work waiting"]);
});

// Today's answer, for a decision: Approval rule 12 says such work waits like any other.
test("Emergency work a rule raised can start before anyone approves it, and is recorded so", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const { order } = await raised({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await answer(start(order)), [200, "in_progress"]);
  assert.deepEqual(await history(order), ["Corrective work waiting started"]);
});

test("a match on work that is already open asks no second time", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const automation = await ruleOn({});
  await steps().deliver([await changed()]);
  await steps().deliver([await changed()]);
  const orders = await raisedBy(automation);
  assert.equal(orders.length, 1);
  assert.deepEqual(await history(orders[0] ?? ""), ["Corrective work waiting"]);
  await steps().pause(id("Planner"), site, automation);
});

test("a raise that gives way to a busy record asks once, when it lands", async (t) => {
  t.mock.method(console, "error", () => {});
  await rule("Corrective work", { work_type: "corrective" });
  const automation = await ruleOn({});
  const event = await changed();
  await writeAs(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      line,
    ]);
    await steps().deliver([event]);
  });
  assert.deepEqual(await raisedBy(automation), []);
  await steps().deliver([event]);
  const [order] = await raisedBy(automation);
  assert.deepEqual(await history(order ?? ""), ["Corrective work waiting"]);
  await steps().pause(id("Planner"), site, automation);
});

test("filling in a crew leaves work that waits, or needs no approval, as it was", async () => {
  await rule("Corrective work", { work_type: "corrective" });
  const crew = await writeAs(
    h.admin,
    async (tx) =>
      (await createRecord(tx, "site_crew", { site_id: site, name: "Crew A" }))
        .id,
  );
  const automation = await ruleOn({
    event: "work_order_created",
    actions: [{ kind: "fill_crew", value: crew }],
  });
  const asks = await make();
  const free = await make({ work_type: "inspection" });
  await steps().deliver([
    await eventOf(asks, "work_order_created"),
    await eventOf(free, "work_order_created"),
  ]);
  assert.deepEqual(await history(asks), ["Corrective work waiting"]);
  assert.deepEqual(await history(free), []);
  const { rows } = await h.pool.query(
    "SELECT 1 FROM work_order WHERE id = ANY ($1::uuid[]) AND crew_id = $2",
    [[asks, free], crew],
  );
  assert.equal(rows.length, 2);
  await steps().pause(id("Planner"), site, automation);
});

// Today's answer, for a decision: the rule's author isn't one of the people who asked.
test("a rule against approving one's own request bars who raised the work by hand, and not the author of the rule that raised it", async () => {
  await rule("Corrective work", {
    work_type: "corrective",
    approver_person_id: id("Planner"),
    forbid_own_request: true,
  });
  const byHand = await make();
  const { order } = await raised();
  const asked = async (of: string) => (await approvalOf(of))?.waits_for;
  assert.equal(objectAt(await asked(byHand)).id, id("Supervisor"));
  assert.equal(objectAt(await asked(order)).id, id("Planner"));
});

test("a Manager can't make or plan work by hand, and a rule a Manager built does both until the Manager loses the role", async () => {
  const { status } = await call(
    "Manager",
    "POST",
    `/api/sites/${site}/work-orders`,
    input(),
  );
  assert.equal(status, 403);
  const automation = await ruleOn({}, "Manager");
  await steps().deliver([await changed()]);
  assert.equal((await raisedBy(automation)).length, 1);

  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, id("Manager")],
  );
  const role = (roles: string[]) =>
    writeAs(h.admin, (tx) =>
      updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
    );
  await role(["Technician"]);
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "asset", press, {
      name: `Press ${++made}`,
    }),
  );
  await steps().deliver([await eventOf(press, "asset_changed")]);
  const { rowCount } = await h.pool.query(
    "SELECT 1 FROM automation_rule_run WHERE rule_id = $1",
    [automation],
  );
  assert.equal(rowCount, 1);
  await role(["Manager"]);
});
