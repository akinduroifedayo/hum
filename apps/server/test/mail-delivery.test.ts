import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withActor } from "@hum/db";
import {
  beginMailAttempt,
  enqueueMail,
  finishMailAttempt,
} from "../src/mail-delivery.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("mail attempts update one site-scoped row and turn-off drops just the waiting mail", async (t) => {
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const { admin, appPool, pool } = harness;
  const site = await harness.createSite("Sample Plant", []);
  const other = await harness.createSite("Other Plant", []);
  const key = Buffer.alloc(32, 8);
  const setup = createMailSetup({
    pool: appPool,
    secretKey: key,
    sendTest: async () => null,
  });
  const settings = {
    host: "smtp.example.test",
    port: 587,
    security: "starttls",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
  };
  const body = { subject: "Sample", text: "synthetic-link-token" };
  const enqueue = (id: string, siteId = site.id) =>
    withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, key, {
        id,
        siteId,
        event: "invite",
        recipientAddress: " Person@Example.test ",
        message: body,
      }),
    );

  const id = randomUUID();
  assert.equal(await enqueue(id), false);
  assert.ok("status" in (await setup.save(admin, site.id, settings)));
  assert.ok("status" in (await setup.save(admin, other.id, settings)));
  assert.equal(await enqueue(id), true);
  assert.equal(await enqueue(id), false);
  assert.equal(await beginMailAttempt(appPool, other.id, id), null);
  assert.deepEqual(await setup.waiting(admin, site.id), { count: 1 });

  const metadata = () =>
    pool
      .query(
        `SELECT id, site_id, created_at::text, event, recipient_address, record_id,
              outcome, attempt_count, failure_reason, failure_code
       FROM mail_delivery WHERE id = $1`,
        [id],
      )
      .then((result) => result.rows[0]);
  const original = await metadata();
  assert.equal(original.event, "invite");
  assert.equal(original.recipient_address, "Person@Example.test");
  assert.equal(original.record_id, null);
  assert.equal(original.outcome, null);

  const claims = await Promise.all([
    beginMailAttempt(appPool, site.id, id),
    beginMailAttempt(appPool, site.id, id),
  ]);
  const claim = claims.find(Boolean);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(claim?.attempt_count, 1);
  assert.doesNotMatch(claim?.payload_ciphertext ?? "", /synthetic-link-token/);
  assert.equal((await metadata()).outcome, "sent");

  const failure = {
    outcome: "failed" as const,
    failure: { reason: "sign_in" as const, code: 535 },
    server: settings,
    retryAt: new Date(0),
  };
  assert.equal(await finishMailAttempt(appPool, site.id, id, 1, failure), true);
  assert.equal((await metadata()).failure_code, 535);
  assert.deepEqual(await setup.waiting(admin, site.id), { count: 1 });
  const retry = await beginMailAttempt(appPool, site.id, id);
  assert.equal(retry?.attempt_count, 2);
  assert.equal(
    await finishMailAttempt(appPool, site.id, id, 1, failure),
    false,
  );
  assert.equal(
    await finishMailAttempt(appPool, site.id, id, 2, { outcome: "delivered" }),
    true,
  );
  assert.deepEqual(await metadata(), {
    ...original,
    outcome: "delivered",
    attempt_count: 2,
  });

  const waiting = randomUUID();
  const inFlight = randomUUID();
  const crossSite = randomUUID();
  assert.equal(await enqueue(waiting), true);
  assert.equal(await enqueue(inFlight), true);
  assert.equal(await enqueue(crossSite, other.id), true);
  assert.ok(await beginMailAttempt(appPool, site.id, inFlight));
  assert.deepEqual(await setup.waiting(admin, site.id), { count: 1 });
  const off = await setup.turnOff(admin, site.id);
  assert.ok("dropped" in off);
  assert.equal(off.dropped, 1);
  assert.deepEqual(await setup.waiting(admin, site.id), { count: 0 });
  assert.deepEqual(await setup.waiting(admin, other.id), { count: 1 });
  assert.equal(await enqueue(randomUUID()), false);

  assert.ok("status" in (await setup.save(admin, site.id, settings)));
  assert.equal(
    await finishMailAttempt(appPool, site.id, inFlight, 1, failure),
    true,
  );
  const { rows } = await pool.query(
    `SELECT d.id, d.outcome, q.payload_ciphertext FROM mail_delivery d
     JOIN mail_queue q ON q.delivery_id = d.id WHERE d.site_id = $1
     ORDER BY d.outcome`,
    [site.id],
  );
  assert.deepEqual(rows, [
    { id, outcome: "delivered", payload_ciphertext: null },
    { id: inFlight, outcome: "failed", payload_ciphertext: null },
    { id: waiting, outcome: "not_sent", payload_ciphertext: null },
  ]);
  assert.deepEqual(await setup.waiting(admin, site.id), { count: 0 });

  await pool.query(
    "UPDATE mail_delivery SET created_at = now() - interval '91 days' WHERE id = $1",
    [waiting],
  );
  await appPool.query("SELECT hum_prune_notifications()");
  const pruned = await pool.query(
    `SELECT id FROM mail_delivery WHERE id = $1
     UNION ALL SELECT delivery_id FROM mail_queue WHERE delivery_id = $1`,
    [waiting],
  );
  assert.equal(pruned.rowCount, 0);
});

test("a claim left by a crash comes back as interrupted and is sent again (#705)", async (t) => {
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const { admin, appPool, pool } = harness;
  const site = await harness.createSite("Sample Plant", []);
  const key = Buffer.alloc(32, 8);
  const setup = createMailSetup({
    pool: appPool,
    secretKey: key,
    sendTest: async () => null,
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host: "smtp.example.test",
        port: 587,
        security: "starttls",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const enqueue = (id: string) =>
    withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, key, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample", text: "synthetic-link-token" },
      }),
    );
  const sent: string[] = [];
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey: key,
    maySend: async () => true,
    send: async ({ recipient }) => {
      sent.push(recipient);
      return null;
    },
  });
  const row = async (id: string) =>
    (
      await pool.query(
        `SELECT d.outcome, d.attempt_count, d.failure_reason,
                q.next_attempt_at IS NOT NULL AS waiting
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
        [id],
      )
    ).rows[0];
  const crashAgo = (id: string, minutes: number) =>
    pool.query(
      `UPDATE mail_delivery SET last_attempt_at = now() - make_interval(mins => $2)
       WHERE id = $1`,
      [id, minutes],
    );

  // The process claims the send, then dies before SMTP answers.
  const id = randomUUID();
  assert.equal(await enqueue(id), true);
  assert.ok(await beginMailAttempt(appPool, site.id, id));

  // A send still inside its lease may be in flight: leave it alone.
  await crashAgo(id, 5);
  await dispatcher.dispatch();
  assert.deepEqual(sent, []);
  assert.equal((await row(id)).outcome, "sent");

  // Past the lease, the claim is interrupted and goes out on the next attempt.
  await crashAgo(id, 11);
  await dispatcher.dispatch();
  assert.deepEqual(sent, ["person@example.test"]);
  assert.deepEqual(await row(id), {
    outcome: "delivered",
    attempt_count: 2,
    failure_reason: null,
    waiting: false,
  });
  // A late reply to the crashed attempt can't overwrite the new one.
  assert.equal(
    await finishMailAttempt(appPool, site.id, id, 1, {
      outcome: "failed",
      failure: { reason: "timeout" },
      server: { host: "smtp.example.test", port: 587 },
      retryAt: new Date(0),
    }),
    false,
  );

  // With mail turned off since, the crashed claim shows as interrupted and stops.
  const stopped = randomUUID();
  assert.equal(await enqueue(stopped), true);
  assert.ok(await beginMailAttempt(appPool, site.id, stopped));
  assert.ok("dropped" in (await setup.turnOff(admin, site.id)));
  await crashAgo(stopped, 11);
  await dispatcher.dispatch();
  assert.deepEqual(sent, ["person@example.test"]);
  assert.deepEqual(await row(stopped), {
    outcome: "failed",
    attempt_count: 1,
    failure_reason: "interrupted",
    waiting: false,
  });
});

test("turning mail off while a crashed claim is being recovered still drops the queued message (#705)", async (t) => {
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const { admin, appPool, pool } = harness;
  const site = await harness.createSite("Sample Plant", []);
  const key = Buffer.alloc(32, 8);
  const setup = createMailSetup({
    pool: appPool,
    secretKey: key,
    sendTest: async () => null,
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host: "smtp.example.test",
        port: 587,
        security: "starttls",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const id = randomUUID();
  assert.equal(
    await withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, key, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample", text: "synthetic-link-token" },
      }),
    ),
    true,
  );
  assert.ok(await beginMailAttempt(appPool, site.id, id));
  await pool.query(
    "UPDATE mail_delivery SET last_attempt_at = now() - interval '11 minutes' WHERE id = $1",
    [id],
  );
  const sent: string[] = [];
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey: key,
    maySend: async () => true,
    send: async ({ recipient }) => {
      sent.push(recipient);
      return null;
    },
  });

  // Hold the queued row so recovery stalls on it, then turn mail off.
  // Release the holder inside the test: the harness closes its pool first.
  const holder = await pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query(
      "SELECT 1 FROM mail_queue WHERE delivery_id = $1 FOR UPDATE",
      [id],
    );
    const lockWaits = async () =>
      (
        await pool.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock'",
        )
      ).rows[0]?.n ?? 0;
    const waitFor = async (check: () => Promise<boolean>) => {
      for (let i = 0; i < 200 && !(await check()); i++)
        await new Promise((resolve) => setTimeout(resolve, 25));
    };
    const recovering = dispatcher.dispatch();
    await waitFor(async () => (await lockWaits()) >= 1);
    let turnedOff = false;
    const turningOff = setup.turnOff(admin, site.id).then((result) => {
      turnedOff = true;
      return result;
    });
    // Turn-off either finishes or queues behind recovery's site lock.
    await waitFor(async () => turnedOff || (await lockWaits()) >= 2);
    await holder.query("COMMIT");
    const off = await turningOff;
    // Whichever side wins, the interrupted email may have left: it is not
    // reported as dropped, so it never reads as Not sent.
    assert.ok("dropped" in off);
    assert.equal(off.dropped, 0);
    await recovering;
  } finally {
    await holder.query("ROLLBACK").catch(() => {});
    holder.release();
  }
  await dispatcher.dispatch();

  assert.deepEqual(sent, []);
  const { rows } = await pool.query(
    `SELECT d.outcome, d.failure_reason,
       q.next_attempt_at IS NOT NULL AS waiting, q.payload_ciphertext IS NOT NULL AS queued
     FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
    [id],
  );
  assert.deepEqual(rows[0], {
    outcome: "failed",
    failure_reason: "interrupted",
    waiting: false,
    queued: false,
  });
});

test("an email that may have left stays uncertain after a refused retry, so turn-off never calls it Not sent (#705)", async (t) => {
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const { admin, appPool, pool } = harness;
  const site = await harness.createSite("Sample Plant", []);
  const key = Buffer.alloc(32, 8);
  const setup = createMailSetup({
    pool: appPool,
    secretKey: key,
    sendTest: async () => null,
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host: "smtp.example.test",
        port: 587,
        security: "starttls",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const id = randomUUID();
  assert.equal(
    await withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, key, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample", text: "synthetic-link-token" },
      }),
    ),
    true,
  );
  // Attempt 1 reached SMTP, which may have accepted it, but its finish was
  // lost: the claim is still `sent` past its lease.
  assert.ok(await beginMailAttempt(appPool, site.id, id));
  await pool.query(
    "UPDATE mail_delivery SET last_attempt_at = now() - interval '11 minutes' WHERE id = $1",
    [id],
  );
  const dispatcher = createMailDispatcher({
    pool: appPool,
    secretKey: key,
    maySend: async () => true,
    // The retry is refused at MAIL FROM.
    send: async () => ({ reason: "sender", code: 550 }),
  });
  await dispatcher.dispatch();
  const retried = await pool.query(
    `SELECT d.attempt_count, d.failure_reason, q.next_attempt_at IS NOT NULL AS waiting
     FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
    [id],
  );
  assert.deepEqual(retried.rows[0], {
    attempt_count: 2,
    failure_reason: "sender",
    waiting: true,
  });

  const off = await setup.turnOff(admin, site.id);
  assert.ok("dropped" in off);
  assert.equal(off.dropped, 0);
  const { rows } = await pool.query(
    `SELECT d.outcome, q.next_attempt_at IS NOT NULL AS waiting,
       q.payload_ciphertext IS NOT NULL AS queued
     FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
    [id],
  );
  assert.deepEqual(rows[0], {
    outcome: "failed",
    waiting: false,
    queued: false,
  });
});

async function queuedSite(t: { after: (fn: () => Promise<void>) => void }) {
  const harness = await startSyncHarness();
  t.after(() => harness.close());
  const { admin, appPool } = harness;
  const site = await harness.createSite("Sample Plant", []);
  const key = Buffer.alloc(32, 8);
  const setup = createMailSetup({
    pool: appPool,
    secretKey: key,
    sendTest: async () => null,
  });
  assert.ok(
    "status" in
      (await setup.save(admin, site.id, {
        host: "smtp.example.test",
        port: 587,
        security: "starttls",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      })),
  );
  const id = randomUUID();
  assert.equal(
    await withActor(appPool, admin, ({ client }) =>
      enqueueMail(client, key, {
        id,
        siteId: site.id,
        event: "invite",
        recipientAddress: "person@example.test",
        message: { subject: "Sample", text: "synthetic-link-token" },
      }),
    ),
    true,
  );
  const row = async () =>
    (
      await harness.pool.query(
        `SELECT d.outcome, d.attempt_count, d.failure_reason,
           q.next_attempt_at IS NOT NULL AS waiting
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id WHERE d.id = $1`,
        [id],
      )
    ).rows[0];
  return { harness, site, key, setup, id, row };
}

for (const { name, failure, mayHaveLeft } of [
  {
    name: "a timed-out reply after DATA",
    failure: { reason: "timeout" } as const,
    mayHaveLeft: true,
  },
  {
    name: "a dropped connection with no reply",
    failure: { reason: "send", code: null } as const,
    mayHaveLeft: true,
  },
  {
    name: "an explicit refusal with a reply code",
    failure: { reason: "send", code: 550 } as const,
    mayHaveLeft: false,
  },
]) {
  test(`turn-off after ${name} ${mayHaveLeft ? "keeps the failure, not Not sent" : "drops it as Not sent"} (#705)`, async (t) => {
    const { harness, site, key, setup, row } = await queuedSite(t);
    const dispatcher = createMailDispatcher({
      pool: harness.appPool,
      secretKey: key,
      maySend: async () => true,
      send: async () => failure,
    });
    await dispatcher.dispatch();
    assert.deepEqual(await row(), {
      outcome: "failed",
      attempt_count: 1,
      failure_reason: failure.reason,
      waiting: true,
    });
    const off = await setup.turnOff(harness.admin, site.id);
    assert.ok("dropped" in off);
    assert.equal(off.dropped, mayHaveLeft ? 0 : 1);
    assert.deepEqual(await row(), {
      outcome: mayHaveLeft ? "failed" : "not_sent",
      attempt_count: 1,
      failure_reason: mayHaveLeft ? failure.reason : null,
      waiting: false,
    });
  });
}

test("a permission check that outlasts the send deadline never claims the send (#705)", async (t) => {
  const { harness, key, row } = await queuedSite(t);
  const sent: string[] = [];
  const dispatcher = createMailDispatcher({
    pool: harness.appPool,
    secretKey: key,
    sendDeadlineMs: 300,
    maySend: async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return true;
    },
    send: async ({ recipient }) => {
      sent.push(recipient);
      return null;
    },
  });
  await dispatcher.dispatch();
  assert.deepEqual(sent, []);
  assert.deepEqual(await row(), {
    outcome: null,
    attempt_count: 0,
    failure_reason: null,
    waiting: true,
  });
});
