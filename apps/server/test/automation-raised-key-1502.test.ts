import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { parseAgentWithKey, type RuleAction } from "@hum/session";
import { emitEvent } from "../src/events.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** What a program's key reads of the rule behind a work order (#1502): nothing an approval started (#1494). */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const RAISE: RuleAction = {
  kind: "raise_work_order",
  title: "Check the seal",
  work_type: "corrective",
  urgency: "normal",
};

test("a key isn't told of the rule, or the matches, that an approval started", async () => {
  const at = await automationPlant(h);
  const { person: manager } = await at.member("Max Sample", "Manager");
  const made = await at.call(h.admin, "POST", "/api/agents", {
    kind: "agent",
    name: "Sample reader",
    acts_for_id: null,
    sites: [{ site_id: at.site, roles: ["Manager"] }],
    company_role: null,
  });
  const key = h.bearer(parseAgentWithKey(made.json()).key.key);
  const raisedOn = async (rule: string) => {
    const { rows } = await h.pool.query<{ id: string }>(
      `SELECT done ->> 'work_order_id' AS id FROM automation_rule_run,
              jsonb_array_elements(did) done
       WHERE rule_id = $1 AND done ->> 'did' = 'raised'`,
      [rule],
    );
    return rows[0]?.id ?? assert.fail("nothing raised");
  };
  const seen = async (who: string | Record<string, string>, order: string) => {
    const answer = await at.call(who, "GET", `/api/work-orders/${order}`);
    assert.equal(answer.status, 200, answer.text);
    return answer.json().raised_by_rule;
  };
  const waits = async (order: string) => {
    await at.as(at.planner, (tx) =>
      emitEvent(tx, {
        kind: "approval_waiting",
        siteId: at.site,
        recordId: order,
      }),
    );
    await at.run([order], "approval_waiting");
  };

  // Started by an approval: a person is told, the key isn't.
  const approvals = await at.addOn(
    at.planner,
    at.site,
    at.rule({
      name: "Approval watch",
      event: "approval_waiting",
      actions: [RAISE],
    }),
  );
  await waits(await at.raise("Seal leaks"));
  const hidden = await raisedOn(approvals);
  assert.equal((await seen(manager, hidden)).rule, "Approval watch");
  assert.equal(await seen(key, hidden), undefined);

  // Raised by plain work, then matched by an approval once the rule was edited.
  const plain = await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Breakdown watch", actions: [RAISE] }),
  );
  await at.run([await at.raise("Belt slips")]);
  const order = await raisedOn(plain);
  const before = await seen(key, order);
  assert.equal(before.rule, "Breakdown watch");
  await at.run([await at.raise("Belt slips again")]);
  await at.change(
    at.planner,
    at.site,
    plain,
    at.rule({
      name: "Breakdown watch",
      event: "approval_waiting",
      actions: [RAISE],
    }),
  );
  await at.switchOn(at.planner, at.site, plain);
  await waits(await at.raise("Guard is loose"));
  const [person, program] = [
    await seen(manager, order),
    await seen(key, order),
  ];
  assert.deepEqual([person.again, person.matched_again.length], [2, 2]);
  assert.deepEqual([program.again, program.matched_again.length], [1, 1]);
  assert.deepEqual(program.match, person.match);
});
