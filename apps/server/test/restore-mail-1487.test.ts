import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { localClock } from "@hum/session";
import type { Pool } from "pg";
import { sweepDueWork } from "../src/due-work.ts";
import { emitEvent } from "../src/events.ts";
import { enqueueMail } from "../src/mail-delivery.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";

// Mail that never had a password is on after a restore (#1487). The sweeps
// below are the server's own, with a recorder in place of SMTP.
const secretKey = Buffer.alloc(32, 5);
const HOUR = 60 * 60 * 1000;

async function sweep(pool: Pool) {
  const sent: string[] = [];
  await sweepDueWork(pool, new Date());
  await dispatchEvents(pool, {
    mailer: createNotificationMailer({
      secretKey,
      publicUrl: "https://hum.example.test",
    }),
  });
  const { rows: queued } = await pool.query<{ event: string }>(
    "SELECT d.event FROM mail_queue q JOIN mail_delivery d ON d.id=q.delivery_id",
  );
  await createMailDispatcher({
    pool,
    secretKey,
    maySend: mayEmail,
    async send({ recipient }) {
      sent.push(recipient);
      return null;
    },
  }).dispatch();
  return { queued: queued.map((q) => q.event), sent };
}

/** A lead on shift, with work due today, who chose email at a site whose mail has no password. */
async function seed(pool: Pool, admin: string, site: string, lead: string) {
  const saved = await createMailSetup({
    pool,
    secretKey,
    sendTest: async () => null,
  }).save(admin, site, {
    host: "relay.example.test",
    port: 25,
    security: "none",
    from_name: "Tinmill",
    from_address: "tinmill@example.test",
  });
  assert.ok("status" in saved && saved.status === "on");
  await withActor(pool, admin, async (tx) => {
    const { rows } = await tx.client.query(
      `SELECT s.time_zone, s.organisation_id, l.id AS location_id
       FROM site s JOIN location l ON l.site_id=s.id WHERE s.id=$1 LIMIT 1`,
      [site],
    );
    const { time_zone, organisation_id, location_id } = rows[0];
    const at = (hours: number) =>
      localClock(new Date(Date.now() + hours * HOUR), time_zone);
    const clock = (hours: number) =>
      new Date(Date.now() + hours * HOUR).toLocaleTimeString("en-GB", {
        timeZone: time_zone,
        hour: "2-digit",
        minute: "2-digit",
      });
    const member = await tx.client.query(
      "SELECT id FROM site_member WHERE site_id=$1 AND person_id=$2",
      [site, lead],
    );
    await updateRecord(tx, "site_member", member.rows[0].id, {
      roles: ["Admin", "Technician"],
    });
    await createRecord(tx, "person_notification_setting", {
      organisation_id,
      person_id: lead,
      choices: { work_due: { email: true }, work_assigned: { email: true } },
    });
    const shift = await createRecord(tx, "site_shift", {
      site_id: site,
      name: "Now",
      start_time: clock(-1),
      end_time: clock(3),
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site,
      location_id,
      title: "Check seal",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
    await updateRecord(tx, "work_order", order.id, {
      lead_id: lead,
      assignee_ids: JSON.stringify([]),
      scheduled_day: at(-1).day,
      scheduled_shift_id: shift.id,
    });
    await emitEvent(tx, {
      kind: "work_assigned",
      siteId: site,
      recordId: order.id,
      payload: { person_ids: [lead] },
    });
    await enqueueMail(tx.client, secretKey, {
      id: randomUUID(),
      siteId: site,
      event: "work_assigned",
      record: { table: "work_order", id: order.id },
      recipientPersonId: lead,
      recipientAddress: "ivo.west@example.test",
      message: { subject: "Work", text: "Work", html: "<p>Work</p>" },
    });
  });
}

test("mail left on sends nothing the package had waiting", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-restored-mail-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "export.zip");
  const personId = await fixture(path, async (pool, admin, site, lead) => {
    await seed(pool, admin, site, lead);
    // Without this, the first sweep after the restore finds the work due,
    // writes a new event and emails the lead (open on #1487).
    assert.equal(await sweepDueWork(pool, new Date()), 1);
  });
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok);
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  assert.ok(result.ok);
  const { rows: kept } = await h.app.query(
    `SELECT (SELECT count(*)::int FROM site_mail_setting WHERE deleted_at IS NULL) AS mail,
      (SELECT count(*)::int FROM mail_delivery WHERE outcome='not_sent') AS stopped,
      (SELECT count(*)::int FROM hum_event WHERE kind IN ('work_assigned','work_due')) AS events`,
  );
  assert.deepEqual(kept, [{ mail: 1, stopped: 1, events: 2 }]);
  assert.deepEqual(await sweep(h.app), { queued: [], sent: [] });
  // The same events, had the restore left them waiting, do send.
  await client.query(
    `ALTER TABLE hum_event DISABLE TRIGGER USER;
     UPDATE hum_event SET dispatched_at=NULL WHERE kind IN ('work_assigned','work_due');
     ALTER TABLE hum_event ENABLE TRIGGER USER`,
  );
  const control = await sweep(h.app);
  assert.deepEqual(control.queued.sort(), ["work_assigned", "work_due"]);
  assert.equal(control.sent.length, 2);
});
