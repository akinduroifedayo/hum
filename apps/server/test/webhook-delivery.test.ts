import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { updateRecord, withActor } from "@hum/db";
import { emitEvent } from "../src/events.ts";
import { drainWebhooks, type WebhookQueue } from "../src/webhook-delivery.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());
const minute = 60_000;
const day = 1440 * minute;
async function fixture() {
  const siteId = (await h.createSite(`Maple ${randomUUID()}`, [])).id;
  const pool = h.appPool;
  let time = Date.now();
  const now = () => new Date(time);
  const setup = createWebhookSetup({
    pool,
    statement: { stated: "self_host" },
    secretKey: randomBytes(32),
    now,
    check: async () => ({ outcome: "ok", needs: "nothing" }),
  });
  const sent: Parameters<WebhookQueue["send"]>[0][] = [];
  const queue: WebhookQueue = {
    pool,
    setup,
    now,
    maySend: async () => true,
    webhookPayload: async (_, { event, deliveryId, target }) => {
      assert.deepEqual(Object.keys(target).sort(), [
        "accountId",
        "held",
        "siteId",
      ]);
      return { deliveryId, time: event.created_at, type: event.kind };
    },
    send: async (request) => {
      sent.push(request);
      return { outcome: "accepted", status: 204 };
    },
  };
  const register = async (name = "Packing") => {
    const id = randomUUID();
    const saved = await setup.create(h.admin, siteId, {
      intent: id,
      name,
      address: `https://hooks.example.test/${name}`,
      events: ["work_reopened"],
      account: { role: "Planner" },
    });
    assert.ok("webhook" in saved, JSON.stringify(saved));
    return id;
  };
  const emit = () =>
    withActor(pool, h.admin, (tx) =>
      emitEvent(tx, { siteId, kind: "work_reopened", recordId: randomUUID() }),
    );
  const log = async (id: string) =>
    (
      await pool.query(
        "SELECT * FROM webhook_delivery WHERE webhook_id=$1 ORDER BY created_at",
        [id],
      )
    ).rows;
  const state = async (id: string, reason: string | null) =>
    withActor(pool, h.admin, (tx) =>
      updateRecord(tx, "webhook", id, {
        off_reason: reason,
        off_since: reason ? now() : null,
      }),
    );
  return {
    siteId,
    queue,
    setup,
    sent,
    register,
    emit,
    log,
    state,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

test("only new subscriptions, once across drains, with independent receivers", async () => {
  const { queue, register, emit, log } = await fixture();
  await emit();
  const slow = await register("Slow");
  const fast = await register("Fast");
  await emit();
  let started!: () => void;
  let release!: () => void;
  const both = new Promise<void>((resolve) => {
    started = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ids = new Set<string>();
  queue.send = async ({ address, headers }) => {
    ids.add(headers["webhook-id"]);
    if (ids.size === 2) started();
    if (address.endsWith("Slow")) await released;
    return { outcome: "accepted", status: 200 };
  };
  const pending = drainWebhooks(queue);
  try {
    await Promise.race([both, pending]);
    assert.equal(ids.size, 2);
    assert.equal(await drainWebhooks(queue), 0);
  } finally {
    release();
    await pending;
  }
  for (const id of [slow, fast]) {
    const entries = await log(id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].state, "accepted");
  }
});

test("ten retries in three days, fresh signatures, one audited switch-off and no further sends", async () => {
  const { queue, register, emit, advance, log, sent } = await fixture();
  const id = await register();
  const start = queue.now().getTime();
  let notices = 0;
  queue.switchedOff = async () => {
    notices++;
  };
  queue.send = async (request) => {
    sent.push(request);
    throw Error("private receiver details");
  };
  await emit();
  let previous = 0;
  for (let i = 0; i <= 10; i++) {
    assert.equal(await drainWebhooks(queue), 1);
    const [row] = await log(id);
    assert.equal(row.attempts, i + 1);
    if (i === 10) {
      assert.equal(row.state, "failed");
      break;
    }
    assert.equal(row.state, "retry");
    const gap = row.due_at.getTime() - queue.now().getTime();
    assert.ok(gap > previous);
    previous = gap;
    advance(gap - 1);
    assert.equal(await drainWebhooks(queue), 0);
    advance(1);
  }
  assert.equal(queue.now().getTime() - start, 3 * day);
  assert.equal(new Set(sent.map((r) => r.headers["webhook-id"])).size, 1);
  assert.equal(
    new Set(sent.map((r) => r.headers["webhook-signature"])).size,
    11,
  );
  assert.equal(new Set(sent.map((r) => r.body.toString())).size, 1);
  assert.equal(notices, 1);
  assert.deepEqual(await queue.setup.deliveryTarget(id), { notSent: "off" });
  await emit();
  await drainWebhooks(queue);
  assert.equal((await log(id))[1].skipped, "off");
  const tries = await h.pool.query(
    "SELECT * FROM webhook_try WHERE delivery_id=$1",
    [sent[0]?.headers["webhook-id"]],
  );
  assert.equal(tries.rowCount, 11);
  assert.doesNotMatch(
    JSON.stringify(tries.rows),
    /private|whsec|hooks.example/,
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT FROM audit_entry WHERE record_id=$1 AND created_by='system:webhooks'",
        [id],
      )
    ).rowCount,
    1,
  );
});

test("workspace denial stops a retry; manual replay checks current visibility and account again", async () => {
  const { queue, siteId, register, emit, log, advance, sent } = await fixture();
  const id = await register();
  await emit();
  await drainWebhooks({
    ...queue,
    send: async () => ({ outcome: "not_accepted", status: 503 }),
  });
  advance(minute);
  await drainWebhooks({ ...queue, maySend: async () => false });
  const [row] = await log(id);
  assert.equal(row.skipped, "workspace");
  assert.equal(row.attempts, 1);
  const replay = { siteId, deliveryId: row.id };
  await drainWebhooks({ ...queue, webhookPayload: async () => null }, replay);
  assert.equal(sent.length, 0);
  await drainWebhooks(queue, replay);
  assert.equal(sent.length, 1);
  const target = await queue.setup.deliveryTarget(id);
  assert.ok("accountId" in target);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", target.accountId, {
      access_ended_at: queue.now(),
      access_ended_by: h.admin,
    }),
  );
  await drainWebhooks(queue, replay);
  assert.equal(sent.length, 1);
  advance(30 * day);
  assert.equal(await drainWebhooks(queue, replay), 0);
});

test("pause ends retries; restore excludes queued and unread events, and records new skips until re-enabled", async () => {
  const { queue, setup, siteId, register, emit, log, state, sent } =
    await fixture();
  const id = await register();
  await emit();
  await drainWebhooks({
    ...queue,
    send: async () => ({ outcome: "no_answer" }),
  });
  await state(id, "paused");
  await emit();
  await state(id, null);
  await drainWebhooks(queue);
  assert.deepEqual(
    (await log(id)).map((r) => r.skipped),
    ["off", "off"],
  );
  await emit();
  await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
  await state(id, "restore");
  await emit();
  await drainWebhooks(queue);
  const entries = await log(id);
  assert.equal(entries.length, 3);
  const current = await h.pool.query(
    "SELECT d.id FROM webhook_delivery d JOIN webhook_event e ON e.event_id=d.event_id WHERE d.webhook_id=$1 AND e.epoch=(SELECT id FROM sync_epoch)",
    [id],
  );
  const replay = { siteId, deliveryId: current.rows[0].id };
  await drainWebhooks(queue, replay);
  assert.equal(sent.length, 0);
  const enabled = await setup.switchOn(h.admin, siteId, id, {
    intent: randomUUID(),
  });
  assert.ok("secret" in enabled && enabled.secret);
  await drainWebhooks(queue, replay);
  assert.equal(sent.length, 1);
});

test("a retry projects again, uses both signatures during rotation and only the new one after 24 hours", async () => {
  const { queue, setup, siteId, register, emit, advance, sent } =
    await fixture();
  const id = await register();
  let projection = 0;
  queue.webhookPayload = async () => ({ revision: ++projection });
  queue.send = async (request) => {
    sent.push(request);
    return { outcome: "no_answer" };
  };
  await emit();
  await Promise.all([drainWebhooks(queue), drainWebhooks(queue)]);
  assert.equal(sent.length, 1);
  const rotated = await setup.rotateSecret(h.admin, siteId, id, {
    intent: randomUUID(),
  });
  assert.ok("secret" in rotated && rotated.secret);
  advance(minute);
  await drainWebhooks(queue);
  advance(day - minute);
  await drainWebhooks({
    ...queue,
    send: async (request) => {
      sent.push(request);
      return { outcome: "accepted", status: 200 };
    },
  });
  assert.deepEqual(
    sent.map((r) => JSON.parse(r.body.toString()).revision),
    [1, 2, 3],
  );
  assert.deepEqual(
    sent.map((r) => r.headers["webhook-signature"].split(" ").length),
    [1, 2, 1],
  );
});

test("a pause during projection cancels the claim without counting a try", async () => {
  const { queue, register, emit, state, log, sent } = await fixture();
  const id = await register();
  await emit();
  await drainWebhooks({
    ...queue,
    webhookPayload: async () => {
      await state(id, "paused");
      await state(id, null);
      return { visible: true };
    },
  });
  await drainWebhooks(queue);
  assert.equal(sent.length, 0);
  const [entry] = await log(id);
  assert.equal(entry.skipped, "off");
  assert.equal(entry.attempts, 0);
});

test("thirty-day pruning removes tries with the delivery outside the audit trail", async () => {
  const { queue, register, emit, log } = await fixture();
  const id = await register();
  await emit();
  await drainWebhooks(queue);
  const [entry] = await log(id);
  await h.pool.query(
    "UPDATE webhook_delivery SET created_at=now()-interval '720 hours' WHERE id=$1",
    [entry.id],
  );
  await drainWebhooks(queue);
  assert.deepEqual(await log(id), []);
  assert.equal(
    (
      await h.pool.query("SELECT FROM webhook_try WHERE delivery_id=$1", [
        entry.id,
      ])
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT FROM audit_entry WHERE table_name IN ('webhook_delivery','webhook_try','webhook_event')",
      )
    ).rowCount,
    0,
  );
});

test("a workspace that cannot send records the missed event without a try or automatic catch-up", async () => {
  const { queue, siteId, register, emit, log, sent } = await fixture();
  const id = await register();
  await emit();
  await drainWebhooks({
    ...queue,
    maySend: async (site) => {
      assert.equal(site, siteId);
      return false;
    },
  });
  await drainWebhooks(queue);
  const [row] = await log(id);
  assert.equal(row.skipped, "workspace");
  assert.equal(row.attempts, 0);
  assert.equal(sent.length, 0);
  assert.equal(
    await drainWebhooks(queue, { siteId: randomUUID(), deliveryId: row.id }),
    0,
  );
  await drainWebhooks(queue, { siteId, deliveryId: row.id });
  assert.equal(sent.length, 1);
});

test("a stalled projection loses its lease; another drain delivers once with the original ID", async () => {
  const { queue, register, emit, log, sent, advance } = await fixture();
  const id = await register();
  await emit();
  await drainWebhooks({
    ...queue,
    webhookPayload: async () => {
      advance(minute);
      await drainWebhooks(queue);
      return { obsolete: true };
    },
  });
  const [row] = await log(id);
  assert.equal(row.attempts, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.headers["webhook-id"], row.id);
  assert.ok(!sent[0]?.body.toString().includes("obsolete"));
});

test("a pause racing enqueue stays skipped after immediate resume", async () => {
  const { queue, register, emit, state, log, sent } = await fixture();
  const id = await register();
  await emit();

  const { drain } = await withActor(h.appPool, h.admin, async (tx) => {
    await updateRecord(tx, "webhook", id, {
      off_reason: "paused",
      off_since: queue.now(),
    });
    const drain = drainWebhooks(queue);
    // Commit once the other connection has either finished or blocked on us.
    const finished = drain.then(() => true);
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const waiting = await tx.client.query(
        `SELECT FROM pg_locks WHERE NOT granted
         AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
      );
      if (waiting.rowCount || (await Promise.race([finished, delay(10)])))
        return { drain };
    }
    assert.fail("the drain never reached the pause");
  });
  await state(id, null);
  await drain;
  await drainWebhooks(queue);
  assert.equal(sent.length, 0);
  const entries = await log(id);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].state, "skipped");
  assert.equal(entries[0].skipped, "off");
  assert.equal(entries[0].attempts, 0);
});
