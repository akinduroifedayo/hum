import assert from "node:assert/strict";
import { it } from "node:test";
import { withActor } from "@hum/db";
import { AUTOMATIC_READ_HEADER, approvalPaths } from "@hum/session";
import { ask, FINE, item, latest, said } from "./approval-calls.ts";
import { cost, h, id, make, rule, site, type Who } from "./approval-harness.ts";

// The Approvals page asks again every 15 seconds. Left alone it still signs
// out at the idle limit, and what a person does there still counts (#1488).

const TIMER = { [AUTOMATIC_READ_HEADER]: "1" };

async function session(who: Who) {
  const { token, device_id } = await h.signIn(id(who));
  const row = async () =>
    (
      await h.pool.query<{ last_seen_at: Date; ended_reason: string | null }>(
        "SELECT last_seen_at, ended_reason FROM auth_session WHERE device_id = $1",
        [device_id],
      )
    ).rows[0] ?? assert.fail("no session");
  return {
    by: h.bearer(token),
    seen: async () => (await row()).last_seen_at.getTime(),
    ended: async () => (await row()).ended_reason,
    /** As if this much time went by since the session was last used. */
    pass: (time: string) =>
      withActor(h.pool, "test:clock", (tx) =>
        tx.client.query(
          `UPDATE auth_session SET last_seen_at = last_seen_at - $2::interval
           WHERE device_id = $1`,
          [device_id, time],
        ),
      ),
  };
}

/** Work that waits for the Manager, with the Supervisor as backup. */
async function waiting() {
  await rule("Big jobs", { cost_over: 1000 });
  const order = await make();
  await cost(order, 2000);
  return order;
}
const READS = {
  "the queue": () => approvalPaths.queue(site),
  "an item": async () => approvalPaths.item((await latest(await waiting())).id),
};

for (const [what, pathOf] of Object.entries(READS)) {
  it(`lets a session end while a timer keeps reading ${what}`, async () => {
    const path = await pathOf();
    const at = await session("Manager");
    const old = await at.seen();
    for (const day of [10, 20, 30]) {
      await at.pass("10 days");
      const read = ask({ ...at.by, ...TIMER }, "GET", path);
      assert.deepEqual(await said(read), FINE, `day ${day}`);
    }
    assert.equal(await at.seen(), old - 30 * 24 * 60 * 60 * 1000);
    await at.pass("2 minutes");
    const over = [401, "session_ended"];
    assert.deepEqual(
      await said(ask({ ...at.by, ...TIMER }, "GET", path)),
      over,
    );
    assert.equal(await at.ended(), "idle");
    assert.deepEqual(await said(ask(at.by, "GET", path)), over);
  });

  it(`keeps a session while a person keeps reading ${what}`, async () => {
    const path = await pathOf();
    const at = await session("Manager");
    for (const day of [10, 20, 30, 40]) {
      await at.pass("10 days");
      const before = await at.seen();
      assert.deepEqual(await said(ask(at.by, "GET", path)), FINE, `day ${day}`);
      assert.ok((await at.seen()) > before, `day ${day}`);
    }
    assert.equal(await at.ended(), null);
  });
}

it("counts every answer as activity, whatever it says about itself", async () => {
  const order = await waiting();
  const send = async (who: Who, path: string, body: object) => {
    const at = await session(who);
    await at.pass("10 days");
    const before = await at.seen();
    const sent = ask({ ...at.by, ...TIMER }, "POST", path, body);
    assert.deepEqual(await said(sent), FINE, path);
    assert.ok((await at.seen()) > before, path);
  };
  const { approval_id, version, facts_version } = await item(order);
  await send("Admin", approvalPaths.reassign(approval_id), {
    version,
    approver_person_id: id("Planner"),
  });
  await send("Supervisor", approvalPaths.decision(approval_id), {
    facts_version,
    decision: "rejected",
    reason: "Too dear this month",
  });
  await cost(order, 1500);
  await send("Planner", approvalPaths.submitAgain(order), { approval_id });
});
