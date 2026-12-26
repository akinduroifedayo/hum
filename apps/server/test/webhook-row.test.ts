import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { WebhookResult } from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";
import { webhookFixture } from "./webhook-fixture.ts";

// What a webhook's row says (#1490, #1499; DESIGN.md › Webhooks). Each count
// is the total of the list it opens.

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

async function fixture() {
  const f = await webhookFixture(h);
  /** A delivery written as an earlier pass left it. */
  const past = async (
    webhook: string,
    state: "waiting" | WebhookResult,
    at: Date,
    { epoch = null }: { epoch?: string | null } = {},
  ) => {
    await h.pool.query(
      `INSERT INTO webhook_delivery(webhook_id,created_at,test_epoch,state,skipped,due_at)
       SELECT $1,$2,coalesce($4::uuid,id),$3::text,
         CASE WHEN $3='skipped' THEN 'off' END,
         CASE WHEN $3 IN ('waiting','retry') THEN $2::timestamptz + interval '90 days' END
       FROM sync_epoch`,
      [webhook, at, state, epoch],
    );
  };
  const listed = async (
    webhook_id: string,
    result: WebhookResult[],
    since?: string,
  ) => (await f.log({ webhook_id, result, since })).total;
  const ago = (ms: number) => new Date(f.now().getTime() - ms);
  return { ...f, past, listed, ago };
}

test("trouble counts what the log is trying again, once one has had an answer", async () => {
  const { setup, delivery, add, emit, view, past, listed, ago } =
    await fixture();
  const id = await add();
  const other = await add("https://oven.example.test/in", "Oven");
  await past(id, "waiting", ago(MINUTE));
  assert.equal((await view(id)).retrying, undefined);
  delivery.send = async ({ address }) =>
    address.includes("oven")
      ? { outcome: "accepted", status: 200 }
      : { outcome: "not_accepted", status: 503 };
  await emit();
  await setup.drain();
  await past(id, "retry", ago(30 * DAY));
  await past(id, "retry", ago(30 * DAY - 1000));
  await past(id, "retry", ago(MINUTE), { epoch: randomUUID() });
  await past(id, "failed", ago(MINUTE));

  const { retrying } = await view(id);
  assert.equal(retrying?.count, 3);
  assert.equal(await listed(id, ["retry"]), 3);
  const { at, ...last } = retrying.last;
  assert.deepEqual(last, {
    outcome: "not_accepted",
    status: 503,
    refusal: null,
  });
  assert.ok(Date.parse(at) <= Date.now());
  assert.equal((await view(other)).retrying, undefined);
});

test("a pause keeps who made it through a later edit, and counts what it skipped", async () => {
  const f = await fixture();
  const { setup, site, add, emit, view, past, listed, settings, by, advance } =
    f;
  const id = await add();
  await past(id, "skipped", f.ago(5 * MINUTE));
  const priya = await h.person("Priya Natarajan", "Admin");
  await setup.changeState(priya, site, id, by(1), "pause");
  const paused = (await view(id)).off;
  assert.deepEqual(paused, {
    reason: "paused",
    since: f.now().toISOString(),
    by_name: "Priya Natarajan",
  });
  // The same millisecond is after the pause; the one before isn't.
  await past(id, "skipped", f.now());
  await past(id, "skipped", f.ago(1));
  await emit();
  await setup.drain();
  assert.ok(
    "webhook" in
      (await setup.edit(h.admin, site, id, {
        intent: randomUUID(),
        version: 2,
        ...settings("https://hooks.example.test/new"),
      })),
  );
  const edited = await view(id);
  assert.equal(edited.updated_by_name, "Ada Admin");
  assert.deepEqual(edited.off, paused);
  assert.equal(edited.skipped_count, 2);
  assert.equal(await listed(id, ["skipped"], paused.since), 2);
  assert.equal(await listed(id, ["skipped"]), 4);

  advance(30 * DAY - 1000);
  assert.equal((await view(id)).skipped_count, 2);
  assert.equal(await listed(id, ["skipped"], paused.since), 2);
  advance(1000);
  assert.equal((await view(id)).skipped_count, 0);
  assert.equal(await listed(id, ["skipped"], paused.since), 0);
});

test("one switched off after failures says how often it tried and the last answer", async () => {
  const f = await fixture();
  const { setup, site, delivery, add, emit, view, log, advance, by } = f;
  const id = await add();
  let status = 500;
  delivery.send = async () => ({ outcome: "not_accepted", status: status++ });
  await emit();
  const first = f.now().toISOString();
  for (let i = 0; i < 11; i++) {
    await setup.drain();
    if (i < 10)
      advance([1, 4, 10, 15, 30, 60, 120, 480, 1440, 2160][i]! * MINUTE);
  }
  const { off, version } = await view(id);
  const failed = {
    tries: 11,
    first_at: first,
    last: {
      at: f.now().toISOString(),
      outcome: "not_accepted",
      status: 510,
      refusal: null,
    },
  };
  assert.deepEqual(off, {
    reason: "failures",
    since: f.now().toISOString(),
    failed,
  });
  assert.equal(Date.parse(failed.last.at) - Date.parse(first), 3 * DAY);
  assert.equal((await log({ result: ["failed"] })).deliveries[0]?.attempts, 11);
  // A repair test is the newest failure, and not the one that switched it off.
  await setup.test(h.admin, site, id, by(version));
  assert.deepEqual((await view(id)).off?.failed, failed);
  advance(30 * DAY);
  assert.deepEqual(Object.keys((await view(id)).off ?? {}), [
    "reason",
    "since",
  ]);
});

test("what can still be sent by hand is the log's failed and skipped together, and all of it can be", async () => {
  const { setup, site, add, view, past, listed, ago, log, by } =
    await fixture();
  const id = await add();
  const other = await add("https://oven.example.test/in", "Oven");
  for (const state of ["failed", "skipped", "accepted", "waiting"] as const)
    await past(id, state, ago(MINUTE));
  await past(id, "skipped", ago(30 * DAY));
  await past(id, "failed", ago(MINUTE), { epoch: randomUUID() });
  await past(other, "failed", ago(MINUTE));
  await setup.changeState(h.admin, site, id, by(1), "pause");
  const resumed = await setup.changeState(h.admin, site, id, by(2), "resume");
  // The stop turned the waiting one into a skipped one.
  assert.ok("webhook" in resumed);
  assert.equal(resumed.webhook.resendable_count, 3);
  assert.equal(await listed(id, ["failed", "skipped"]), 3);
  const { deliveries } = await log({
    webhook_id: id,
    result: ["failed", "skipped"],
  });
  const ids = deliveries.map((d) => d.id);
  assert.deepEqual(
    await setup.resend(h.admin, site, { intent: randomUUID(), ids }),
    { sent: ids, skipped: [], replayed: false },
  );
  assert.equal((await view(id)).resendable_count, 0);
  assert.equal(await listed(id, ["failed", "skipped"]), 0);

  await setup.remove(h.admin, site, other, { intent: randomUUID() });
  assert.equal((await log({ result: ["failed"] })).total, 1);
});
