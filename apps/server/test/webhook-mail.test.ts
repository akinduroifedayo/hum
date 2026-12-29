import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { removeRecord, withActor } from "@hum/db";
import { emitEvent } from "../src/events.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("switch-off mail reaches only current Admins and expires on recovery", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const pool = h.appPool;
  const retained = await h.person("Lee Dale");
  const removed = await h.person("Pat Hill");
  const site = (
    await h.createSite("River Mill", [retained, removed], ["Admin"])
  ).id;
  const resolve = async () => "127.0.0.1";
  const secretKey = randomBytes(32);
  const saved = await createMailSetup({
    pool,
    secretKey,
    sendTest: createSmtpTestSender(resolve),
  }).save(h.admin, site, {
    host: "smtp.example.test",
    port: smtp.port,
    security: "none",
    from_name: "Mill",
    from_address: "mill@example.test",
    username: "mailer",
    password: "canary-smtp",
  });
  assert.ok("status" in saved && saved.status === "on");
  const sender = createMailDispatcher({
    pool,
    secretKey,
    maySend: mayEmail,
    send: createSmtpSender(resolve),
  });
  let clock = Date.now();
  let repaired = false;
  const setup = createWebhookSetup({
    pool,
    secretKey: randomBytes(32),
    statement: { stated: "self_host" },
    now: () => new Date(clock),
    mailer: createNotificationMailer({
      secretKey,
      publicUrl: "https://hum.example.test",
    }),
    check: async () => ({ outcome: "ok", needs: "nothing" }),
    delivery: {
      maySend: async () => true,
      webhookPayload: async () => ({ private: "canary-body" }),
      send: async () =>
        repaired
          ? { outcome: "accepted", status: 202 }
          : { outcome: "no_answer" },
    },
  });
  const created = await setup.create(h.admin, site, {
    intent: randomUUID(),
    name: "Kiln",
    address: "https://canary-host.example.test/canary-address",
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  assert.ok("webhook" in created && created.secret);
  const id = created.webhook.id;
  async function exhaust() {
    await withActor(pool, h.admin, (tx) =>
      emitEvent(tx, {
        siteId: site,
        kind: "work_reopened",
        recordId: randomUUID(),
      }),
    );
    for (let i = 0; i < 11; i++) {
      await setup.drain();
      clock += 2 * 86400000;
    }
    return (
      await pool.query<{ id: string; recipient_person_id: string }>(
        `SELECT d.id,d.recipient_person_id FROM mail_delivery d JOIN mail_queue q ON q.delivery_id=d.id WHERE d.record_id=$1 AND q.next_attempt_at IS NOT NULL`,
        [id],
      )
    ).rows;
  }
  const queued = await exhaust();
  assert.deepEqual(
    new Set(queued.map((r) => r.recipient_person_id)),
    new Set([h.admin, retained, removed]),
  );
  const member = (
    await pool.query(
      "SELECT id FROM site_member WHERE site_id=$1 AND person_id=$2",
      [site, removed],
    )
  ).rows[0];
  await withActor(pool, h.admin, (tx) =>
    removeRecord(tx, "site_member", member.id),
  );
  await sender.dispatch();
  assert.equal(smtp.messages.length, 2);
  for (const [person, address] of [
    [h.admin, "ada@example.test"],
    [retained, "lee.dale@example.test"],
  ] as const) {
    const received = smtp.messages.find((m) => m.recipient.includes(address));
    assert.ok(received);
    const mail = readMessage(received.raw);
    const notice = queued.find((r) => r.recipient_person_id === person);
    assert.ok(notice);
    assert.ok(
      mail.text.includes(`https://hum.example.test/?notification=${notice.id}`),
    );
    assert.match(mail.text, /Kiln/);
    assert.match(mail.text, /Webhook switched off after 3 days/);
    assert.doesNotMatch(
      JSON.stringify(mail),
      /canary|whsec_|webhook-signature|pat.hill|secret_ciphertext/i,
    );
    assert.ok(!JSON.stringify(mail).includes(created.secret));
  }
  async function recover(version: number) {
    repaired = true;
    const by = () => ({ version, intent: randomUUID() });
    const result = await setup.test(h.admin, site, id, by());
    assert.ok("outcome" in result && result.outcome === "accepted");
    const resumed = await setup.changeState(h.admin, site, id, by(), "resume");
    assert.ok("webhook" in resumed && !resumed.webhook.off);
    repaired = false;
  }
  await recover(2);
  assert.equal((await exhaust()).length, 2);
  await recover(4);
  await sender.dispatch();
  assert.equal(smtp.messages.length, 2);
  assert.equal(
    (
      await pool.query(
        "SELECT FROM mail_queue WHERE payload_ciphertext IS NOT NULL",
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (await pool.query("SELECT FROM mail_delivery WHERE record_id=$1", [id]))
      .rowCount,
    5,
  );
});
