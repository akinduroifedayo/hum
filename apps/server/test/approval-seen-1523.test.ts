import assert from "node:assert/strict";
import { it } from "node:test";
import {
  approve,
  ask,
  cancel,
  good,
  latest,
  peopleTold,
  reject,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  byKey,
  edit,
  guestOn,
  h,
  id,
  make,
  rule,
  schedule,
  setRoles,
  site,
  statusOf,
} from "./approval-harness.ts";

async function rejected() {
  await rule("Large jobs");
  const order = await make();
  await schedule(order);
  await good(reject("Manager", order));
  return { order, approval: (await latest(order)).id };
}
const path = (approval: string) => `/api/work-order-approvals/${approval}/seen`;
const seen = (approval: string) =>
  good(
    ask("Technician", "POST", path(approval), {
      site_id: site,
      person_id: id("Technician"),
    }),
  );
const told = async (approval: string) =>
  (await peopleTold(approval)).filter((p) => p === id("Technician"));

it("opening the old approval after a second rejection tells nothing of the second", async () => {
  const { order, approval } = await rejected();
  await edit(order, { title: "Change the spare" });
  await good(submit(order, approval));
  await good(reject("Manager", order));
  const next = (await latest(order)).id;
  assert.notEqual(next, approval);
  const { body } = await good(
    ask("Supervisor", "GET", `/api/work-order-approvals/${approval}`),
  );
  assert.equal((body as { state: string }).state, "rejected");
  assert.ok(!(await peopleTold(next)).includes(id("Supervisor")));
  await seen(approval);
  assert.deepEqual(await told(next), []);
  assert.deepEqual(await told(approval), []);
  await Promise.all([seen(next), seen(next)]);
  await seen(next);
  assert.deepEqual(await told(next), [id("Technician")]);
});

it("a card report stops a later offline start until a planner changes and resubmits and it is approved", async () => {
  const { order, approval } = await rejected();
  await seen(approval);
  assert.deepEqual(await startByPhone("Technician", order), [
    "refused",
    "work_order_approval_rejected",
  ]);
  await edit(order, { title: "Use the smaller pump" });
  await good(submit(order, approval));
  await good(approve("Manager", order));
  await seen(approval);
  await seen((await latest(order)).id);
  assert.deepEqual(await told((await latest(order)).id), []);
  assert.deepEqual(await startByPhone("Technician", order), ["applied", null]);
});

it("orders a report against a concurrent offline start on separate connections", async () => {
  for (let i = 0; i < 8; i++) {
    const { order, approval } = await rejected();
    const [, start] = await Promise.all([
      seen(approval),
      startByPhone("Technician", order),
    ]);
    const stopped = start[0] === "refused";
    assert.deepEqual(
      start,
      stopped ? ["refused", "work_order_approval_rejected"] : ["applied", null],
    );
    assert.equal(await statusOf(order), stopped ? "scheduled" : "in_progress");
    await seen(approval);
    assert.equal((await told(approval)).length, stopped ? 1 : 0);
  }
});

it("reveals nothing to another scope, a guest, an ended session or a key", async () => {
  const { order, approval } = await rejected();
  const guest = await guestOn(order);
  const { person, by } = await someone("Reese Sample", "Technician");
  const body = { site_id: site, person_id: person };
  const url = path(approval);
  const elsewhere = (await h.createSite("East Jetty", [])).id;
  const before = await peopleTold(approval);
  for (const wrong of [
    { ...body, person_id: id("Manager") },
    { ...body, site_id: elsewhere },
  ]) {
    const result = await ask(by, "POST", url, wrong);
    assert.deepEqual(
      [result.status, result.body],
      [404, { error: "not_found" }],
    );
  }
  for (const target of [url, path(order)]) {
    const reply = await guest.call("POST", target, {
      ...body,
      person_id: guest.person,
    });
    assert.deepEqual([reply.status, reply.body], [404, { error: "not_found" }]);
    assert.ok(
      [401, 403].includes((await ask(byKey(), "POST", target, body)).status),
    );
  }
  await setRoles(person);
  assert.equal((await ask(by, "POST", url, body)).status, 404);
  const other = await someone("Jo Sample", "Technician");
  assert.equal(
    (
      await h.app.request("/api/auth/sign-out", {
        method: "POST",
        headers: { ...other.by, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    204,
  );
  assert.equal(
    (await ask(other.by, "POST", url, { ...body, person_id: other.person }))
      .status,
    401,
  );
  assert.deepEqual(await peopleTold(approval), before);
});

it("a cancelled order ends the rejection before a delayed report", async () => {
  const { order, approval } = await rejected();
  await good(cancel(order, "scheduled"));
  assert.equal((await latest(order)).state, "ended");
  await seen(approval);
  assert.deepEqual(await told(approval), []);
});
