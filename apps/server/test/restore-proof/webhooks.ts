import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { updateRecord, withActor } from "@hum/db";
import type pg from "pg";
import { emitEvent } from "../../src/events.ts";
import { createMailSetup } from "../../src/mail-setup.ts";
import { createNotificationMailer } from "../../src/notification-mail.ts";
import { dispatchEvents } from "../../src/notifications.ts";
import { createWebhookSetup } from "../../src/webhook-setup.ts";
import type { SyncHarness } from "../sync-harness.ts";
import { HUM_MAIL } from "./mail-key.ts";

function good<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  if ("error" in answer) assert.fail(JSON.stringify(answer.error));
  return answer as Exclude<T, { error: unknown }>;
}

export async function seedWebhooks(h: SyncHarness) {
  const { admin, appPool } = h;
  const site = (await h.createSite("Spindle Mill", [])).id;
  good(
    await createMailSetup({
      pool: appPool,
      secretKey: HUM_MAIL.secretKey,
      sendTest: () => assert.fail("the plant sends no email"),
    }).save(admin, site, {
      host: "smtp.example.test",
      port: 25,
      security: "none",
      from_name: "Spindle",
      from_address: "mill@example.test",
    }),
  );
  let clock = Date.now();
  const sent: string[] = [];
  let needs: "nothing" | "private" | "private_http" = "nothing";
  let builds = 0;
  let outcome: "accepted" | "no_answer" | "refused" | "not_accepted" =
    "no_answer";
  const setup = (pool: pg.Pool) =>
    createWebhookSetup({
      pool,
      statement: { stated: "self_host" },
      secretKey: randomBytes(32),
      now: () => new Date(clock),
      check: async () => ({ outcome: "ok", needs }),
      mailer: createNotificationMailer(HUM_MAIL),
      delivery: {
        maySend: async () => true,
        webhookPayload: async () => ({ sequence: ++builds }),
        send: async ({ headers }) => {
          sent.push(headers["webhook-id"]);
          switch (outcome) {
            case "refused":
              return { outcome, reason: "certificate", problem: "untrusted" };
            case "no_answer":
              return { outcome };
            default:
              return { outcome, status: outcome === "accepted" ? 204 : 503 };
          }
        },
      },
    });
  const hooks = setup(appPool);
  for (const private_addresses of ["http", "https", "refused"] as const) {
    const id =
      private_addresses === "http"
        ? site
        : (await h.createSite(`Spindle ${private_addresses}`, [])).id;
    good(
      await hooks.changePrivateAddresses(admin, id, {
        intent: randomUUID(),
        version: 0,
        private_addresses,
      }),
    );
  }
  const host = randomUUID().replaceAll("-", "");
  const path = randomUUID();
  const hidden: string[] = [host, path];
  async function create(name: string) {
    const protocol = needs === "private_http" ? "http" : "https";
    const intent = randomUUID();
    const made = good(
      await hooks.create(admin, site, {
        intent,
        name,
        address: `${protocol}://${host}.example.test/${path}`,
        events: ["work_reopened"],
        account: { role: "Planner" },
      }),
    );
    assert.ok(made.secret);
    hidden.push(made.secret);
    return intent;
  }
  const raise = () =>
    withActor(appPool, admin, (tx) =>
      emitEvent(tx, {
        siteId: site,
        kind: "work_reopened",
        recordId: randomUUID(),
      }),
    );
  const by = async (id: string) => ({
    intent: randomUUID(),
    version: good(await hooks.detail(admin, site, id)).webhook.version,
  });
  const failed = await create("Silent board");
  await raise();
  for (let i = 0; i < 11; i++) {
    await hooks.drain();
    clock += 2 * 86400000;
  }
  assert.equal(
    good(await hooks.detail(admin, site, failed)).webhook.off?.reason,
    "failures",
  );
  clock = Date.now();
  needs = "private_http";
  const paused = await create("Paused board");
  outcome = "refused";
  assert.equal(
    good(await hooks.test(admin, site, paused, await by(paused))).outcome,
    "not_accepted",
  );
  good(await hooks.changeState(admin, site, paused, await by(paused), "pause"));
  needs = "private";
  const previous = await create("Previously restored");
  await withActor(appPool, admin, (tx) =>
    updateRecord(tx, "webhook", previous, {
      off_reason: "restore",
      off_since: new Date(),
      address: null,
      address_host: null,
    }),
  );
  const removed = await create("Old board");
  good(await hooks.remove(admin, site, removed, { intent: randomUUID() }));
  const live = await create("Line board");
  outcome = "not_accepted";
  await raise();
  assert.equal(await hooks.drain(), 1);
  // A leased retry holds up the next delivery. A third event is still unread.
  assert.equal(
    (
      await h.pool.query(
        "UPDATE webhook_delivery SET claim=gen_random_uuid(),claimed_until=now()+interval '1 hour' WHERE state='retry'",
      )
    ).rowCount,
    1,
  );
  await raise();
  assert.equal(await hooks.drain(), 0);
  await raise();
  assert.equal(
    (await h.pool.query("SELECT FROM webhook_delivery WHERE state='waiting'"))
      .rowCount,
    1,
  );
  // Recent tries on either side of the retention cutoff for their deliveries.
  outcome = "accepted";
  for (const age of [719, 721]) {
    assert.equal(
      good(await hooks.test(admin, site, live, await by(live))).outcome,
      "accepted",
    );
    assert.equal(
      (
        await h.pool.query(
          "UPDATE webhook_delivery SET created_at=now()-$2*interval '1 hour' WHERE id=$1",
          [sent.at(-1), age],
        )
      ).rowCount,
      1,
    );
  }
  const sealed = await h.pool.query(
    "SELECT secret_ciphertext FROM webhook_secret WHERE secret_ciphertext IS NOT NULL",
  );
  assert.ok(sealed.rowCount);
  hidden.push(...sealed.rows.map((row) => row.secret_ciphertext));
  assert.ok((await h.pool.query("SELECT FROM webhook_command")).rowCount);
  return {
    hidden,
    /** One more event that no worker has read, for once the plant's others have been. */
    raise,
    async quiet(pool: pg.Pool) {
      const restored = setup(pool);
      const history = async () =>
        (
          await pool.query(`SELECT
      (SELECT jsonb_agg(d ORDER BY id) FROM webhook_delivery d) deliveries,
      (SELECT jsonb_agg(t ORDER BY delivery_id,attempt) FROM webhook_try t) tries,
      (SELECT jsonb_agg(n ORDER BY id) FROM notification n) notices,
      (SELECT count(*) FROM notification_item) items,
      (SELECT count(*) FROM mail_queue) queued,
      (SELECT count(*) FROM mail_delivery) mail`)
        ).rows;
      const before = await history();
      assert.ok(
        (
          await pool.query(
            "SELECT FROM notification WHERE kind='webhook_switched_off' AND record_id=$1",
            [failed],
          )
        ).rowCount,
      );
      assert.ok(
        (
          await pool.query(
            "SELECT FROM mail_delivery WHERE event='webhook_switched_off' AND record_id=$1",
            [failed],
          )
        ).rowCount,
      );
      const calls = [builds, sent.length];
      for (let i = 0; i < 2; i++) {
        clock += 86400000;
        assert.deepEqual(await dispatchEvents(pool), []);
        assert.equal(await restored.drain(), 0);
        assert.deepEqual([builds, sent.length], calls);
        assert.deepEqual(await history(), before);
      }
    },
  };
}
