import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type { Role } from "@hum/session";
import { rolesAt } from "../src/access.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import { inside } from "../src/webhook-changes.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import {
  approve,
  good,
  latest,
  reassign,
  reject,
  someone,
} from "./approval-calls.ts";
import { cost, h, id, make, rule, site } from "./approval-harness.ts";

// What a webhook sends of an approval Hum really asked for and decided (#1488,
// #1490; Event rule 2). `webhook-approvals.test.ts` has the shapes Hum never
// makes.

const REASON = "Too dear for this quarter";
const COST = 918_273;

/** The one event of a kind about a work order, as its reader gets it. */
async function eventOf(order: string, kind: string): Promise<ReadEvent> {
  const { rows } = await h.pool.query<ReadEvent>(
    "SELECT * FROM hum_event WHERE record_id = $1 AND kind = $2",
    [order, kind],
  );
  const [event, ...more] = rows;
  assert.ok(event, `no ${kind} event`);
  assert.equal(more.length, 0, `one ${kind} event`);
  return event;
}
async function sent(event: ReadEvent, accountId: string) {
  const envelope = await webhookPayload(h.appPool, {
    deliveryId: randomUUID(),
    event,
    target: {
      siteId: site,
      accountId,
      held: await rolesAt(h.appPool, accountId, site),
    },
  });
  if (!envelope) return null;
  // The work order's own estimate is any reader's; what it was decided on isn't.
  const body = JSON.stringify(envelope.data.event);
  for (const kept of [REASON, String(COST), "matched", "decided_on"])
    assert.ok(!body.includes(kept), `${kept} in ${body}`);
  assert.ok(!JSON.stringify(envelope).includes(REASON));
  assert.equal(envelope.data.record.id, event.record_id);
  const { work_order } = envelope.data.record.detail;
  assert.equal(inside(work_order, "estimated_cost"), COST);
  assert.equal(inside(work_order, "approval"), undefined);
  return envelope.data.event;
}
type Sent = NonNullable<Awaited<ReturnType<typeof sent>>>;
const fieldsOf = (event: Sent | null, type: string) => {
  const found = event?.changes?.filter(({ record }) => record.type === type);
  assert.equal(found?.length, 1, `one ${type} in ${JSON.stringify(event)}`);
  return found[0]?.fields;
};
const reader = async (role: Role) =>
  (await someone(`Example ${role} feed`, role)).person;

it("sends who is asked, a new approver and each decision, and never its reason or cost", async () => {
  await rule("Big jobs", { cost_over: 100 });
  const [viewer, admin, requester] = [
    await reader("Viewer"),
    await reader("Admin"),
    await reader("Requester"),
  ];
  const order = await make();
  await cost(order, COST);
  const { id: approval } = await latest(order);
  const asked = await sent(await eventOf(order, "approval_waiting"), viewer);
  const first = fieldsOf(asked, "work_order_approval");
  assert.deepEqual(first?.state, { before: null, after: "waiting" });
  assert.deepEqual(first?.rule_name, { before: null, after: "Big jobs" });
  assert.deepEqual(first?.approver_person_id, {
    before: null,
    after: id("Manager"),
  });

  const next = await someone("Sample Second Manager", "Manager");
  await good(reassign("Admin", order, next.person));
  assert.deepEqual(
    fieldsOf(
      await sent(await eventOf(order, "approval_reassigned"), viewer),
      "work_order_approval",
    )?.approver_person_id,
    { before: id("Manager"), after: next.person },
  );

  await good(reject(next.by, order, REASON));
  const rejected = await eventOf(order, "approval_rejected");
  for (const who of [viewer, admin]) {
    const event = await sent(rejected, who);
    assert.deepEqual(fieldsOf(event, "work_order_approval")?.state, {
      before: "waiting",
      after: "rejected",
    });
    assert.deepEqual(fieldsOf(event, "work_order_approval_decision"), {
      approval_id: { before: null, after: approval },
      work_order_id: { before: null, after: order },
      decision: { before: null, after: "rejected" },
    });
  }
  assert.equal(await sent(rejected, requester), null);

  const other = await make({ title: "Replace the gearbox" });
  await cost(other, COST);
  await good(approve("Manager", other));
  const approved = await sent(await eventOf(other, "approval_approved"), admin);
  assert.deepEqual(fieldsOf(approved, "work_order_approval")?.state, {
    before: "waiting",
    after: "approved",
  });
  assert.deepEqual(
    fieldsOf(approved, "work_order_approval_decision")?.decision,
    { before: null, after: "approved" },
  );
});
