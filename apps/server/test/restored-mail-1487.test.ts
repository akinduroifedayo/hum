import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import { newReportChart } from "@hum/session";
import type pg from "pg";
import type { EmailDeliveryEntry } from "../src/delivery-log.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { hashPassword } from "../src/passwords.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { loadRestore, type RestoreInput } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Emails that were queued, being sent or done when the export was made
// (#1487). No email leaves this file: every sender is a double.

type Row = Record<string, unknown>;
type Db = Awaited<ReturnType<typeof restoreDatabase>>;

const secretKey = Buffer.alloc(32, 14);
const passwordHash = await hashPassword("Sample restore phrase 77!");
const mails = async (pool: pg.Pool): Promise<Row[]> =>
  (
    await pool.query<{ row: Row }>(
      "SELECT to_jsonb(d) AS row FROM mail_delivery d ORDER BY id",
    )
  ).rows.map(({ row }) => row);

describe("emails of an export restored at first run (#1487)", () => {
  let clock = Date.parse("2027-01-04T06:00:00Z");
  let dir: string;
  let zip: string;
  let h: SyncHarness;
  let db: Db;
  let site = "";
  let exportedMail: Row[];
  /** The report's schedule, and its email's id, for each reader. */
  const flying = { reader: "", schedule: randomUUID(), mail: "" };
  const trying = { reader: "", schedule: randomUUID(), mail: "" };
  const report = randomUUID();

  const schedulesOn = (pool: pg.Pool) =>
    createReportSchedules({
      pool,
      live: services(pool).reportRuns.live,
      mail: { secretKey, publicUrl: "https://hum.example.test" },
      now: () => clock,
    });
  const setUpMail = async (pool: pg.Pool) => {
    const setup = createMailSetup({
      pool,
      secretKey,
      sendTest: async () => null,
    });
    const saved = await setup.save(h.admin, site, {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      from_name: "Sample Maintenance",
      from_address: "maintenance@example.test",
    });
    assert.ok("status" in saved, JSON.stringify(saved));
  };
  const dispatcherOn = (pool: pg.Pool, send: MailSmtpSender) =>
    createMailDispatcher({
      pool,
      secretKey,
      maySend: mayEmail,
      compose: schedulesOn(pool).compose,
      send,
      startDeadline: () => new AbortController().signal,
    });
  async function deliveriesOn(pool: pg.Pool, of: typeof flying) {
    const found = await schedulesOn(pool).deliveries(
      h.admin,
      site,
      report,
      of.schedule,
    );
    assert.ok("failed" in found, JSON.stringify(found));
    return Object.entries(found).flatMap(([state, rows]) =>
      rows.map(({ id, retryable }) => ({ state, id, retryable })),
    );
  }
  const logOn = async (pool: pg.Pool, id: string) => {
    const page = await services(pool).deliveryLog.list(h.admin, site, {
      channel: "email",
    });
    assert.ok("entries" in page, JSON.stringify(page));
    const entry = page.entries.find((e) => e.id === id);
    return entry as EmailDeliveryEntry | undefined;
  };
  async function restoreInto(
    target: Db,
    path: string,
    beforeCommit?: RestoreInput["beforeCommit"],
  ) {
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    const client = await target.owner.connect();
    try {
      return await loadRestore({
        client,
        check,
        admin: { personId: h.admin, passwordHash },
        restoreId: randomUUID(),
        ...(beforeCommit && { beforeCommit }),
      });
    } finally {
      client.release(true);
    }
  }

  before(async () => {
    server.migrations = migrationFiles();
    dir = await mkdtemp(join(tmpdir(), "hum-restored-mail-"));
    zip = join(dir, "from.zip");
    h = await startSyncHarness();
    flying.reader = await h.person("Sample Reader");
    trying.reader = await h.person("Sample Second");
    const readers = [flying.reader, trying.reader];
    site = (await h.createSite("Example Bottling", readers)).id;
    await setUpMail(h.appPool);
    const at = [h.admin, site, report] as const;
    const builder = createReportBuilderService({ pool: h.appPool });
    const chart = newReportChart(randomUUID(), "backlog_count");
    const saved = await builder.save(...at, {
      name: "Backlog",
      revision: 0,
      definition: { charts: [chart] },
    });
    assert.ok(!("error" in saved), JSON.stringify(saved));
    for (const reader of readers)
      assert.ok(!("error" in (await builder.grant(...at, reader, "viewer"))));

    /** Runs a new daily schedule once and hands its email to `send`. */
    async function run(to: typeof flying, send: MailSmtpSender) {
      const schedules = schedulesOn(h.appPool);
      const made = await schedules.save(...at, to.schedule, {
        cadence: { kind: "daily" },
        time: "07:30",
        recipient_ids: [to.reader],
        ai_summary: false,
        revision: 0,
      });
      assert.ok(!("error" in made), JSON.stringify(made));
      clock += 24 * 3_600_000;
      await schedules.sweep();
      const { rows } = await h.pool.query(
        "SELECT id FROM report_delivery WHERE schedule_id = $1",
        [to.schedule],
      );
      assert.equal(rows.length, 1);
      to.mail = rows[0].id;
      return dispatcherOn(h.appPool, send).dispatch();
    }
    await run(trying, async () => ({ reason: "connect", mayHaveLeft: false }));
    const schedules = schedulesOn(h.appPool);
    await schedules.pause(...at, trying.schedule);
    // The server takes this one and never answers, so its claim stays open.
    await new Promise<void>((claimed) => {
      void run(flying, () => {
        claimed();
        return new Promise(() => {});
      });
    });
    await schedules.resume(...at, trying.schedule);
    // Each other way an email can have ended, and one that never went.
    await h.pool.query(
      `INSERT INTO mail_delivery (id, site_id, event, recipient_address, outcome,
         attempt_count, last_attempt_at, failure_reason, failure_code,
         failure_host, failure_port, may_have_left)
       SELECT gen_random_uuid(), $1, 'invite', 'sample@example.test', outcome, tries,
         CASE WHEN tries > 0 THEN now() - interval '1 day' END,
         reason, code, host, port, may_have_left
       FROM (VALUES
         (NULL, 0, NULL, NULL::int, NULL, NULL::int, false),
         ('delivered', 1, NULL, NULL, NULL, NULL, false),
         ('delivered', 3, NULL, NULL, NULL, NULL, true),
         ('not_sent', 0, NULL, NULL, NULL, NULL, false),
         ('not_sent', 2, NULL, NULL, NULL, NULL, false),
         ('failed', 1, 'timeout', NULL, NULL, NULL, true),
         ('failed', 1, 'tls', NULL, 'smtp.example.test', 465, false),
         ('failed', 2, 'sign_in', 535, NULL, NULL, false),
         ('failed', 2, 'sender', 550, NULL, NULL, true),
         ('failed', 4, 'interrupted', NULL, NULL, NULL, true)
       ) x (outcome, tries, reason, code, host, port, may_have_left)`,
      [site],
    );
    exportedMail = await mails(h.pool);
    assert.equal(exportedMail.length, 12);
    await exported(h.pool, h.admin, zip);
    db = await restoreDatabase();
  });
  after(async () => {
    await db?.close();
    await h?.close();
    await rm(dir, { recursive: true });
  });

  it("keeps nothing of a restore that fails after the emails are settled", async () => {
    const stop = new Error("stopped before COMMIT");
    await assert.rejects(
      restoreInto(db, zip, async (c) => {
        const { rows } = await c.query(
          "SELECT outcome FROM mail_delivery WHERE id = $1",
          [flying.mail],
        );
        assert.equal(rows.length, 1);
        assert.notEqual(rows[0].outcome, "sent");
        throw stop;
      }),
      (error) => error === stop,
    );
    assert.deepEqual(await mails(db.app), []);
  });

  it("shows an email that was being sent as interrupted, and doesn't offer it again", async () => {
    assert.deepEqual(await deliveriesOn(h.appPool, flying), [
      { state: "waiting", id: flying.mail, retryable: false },
    ]);
    const result = await restoreInto(db, zip);
    assert.ok(result.ok, JSON.stringify(result));
    assert.deepEqual(await deliveriesOn(db.app, flying), [
      { state: "failed", id: flying.mail, retryable: false },
    ]);
    const entry = await logOn(db.app, flying.mail);
    assert.equal(entry?.outcome, "failed");
    assert.equal(entry?.failure?.reason, "interrupted");
  });

  it("changes nothing else about any email", async () => {
    assert.deepEqual(
      await mails(db.app),
      exportedMail.map((mail) => {
        if (mail.outcome === null) return { ...mail, outcome: "not_sent" };
        if (mail.outcome !== "sent") return mail;
        assert.equal(mail.id, flying.mail);
        return {
          ...mail,
          outcome: "failed",
          failure_reason: "interrupted",
          may_have_left: true,
        };
      }),
    );
  });

  /** A failed email that offers no retry, and gets none. */
  async function noRetry(of: typeof flying) {
    assert.deepEqual(await deliveriesOn(db.app, of), [
      { state: "failed", id: of.mail, retryable: false },
    ]);
    assert.deepEqual(
      await schedulesOn(db.app).retry(
        h.admin,
        site,
        report,
        of.schedule,
        of.mail,
      ),
      { error: "not_retryable" },
    );
  }

  it("offers no retry of a report's failed email while mail is off", async () => {
    await noRetry(flying);
    await noRetry(trying);
  });

  it("sends none of them once mail is set up again", async () => {
    await setUpMail(db.app);
    await noRetry(flying);
    await noRetry(trying);
    const settled = await mails(db.app);
    const sent: string[] = [];
    await dispatcherOn(db.app, async ({ recipient }) => {
      sent.push(recipient);
      return null;
    }).dispatch();
    assert.deepEqual(sent, []);
    assert.equal((await db.app.query("SELECT FROM mail_queue")).rowCount, 0);
    assert.deepEqual(await mails(db.app), settled);
  });

  it("changes nothing more when the restored Hum is exported and restored", async (t) => {
    const path = join(dir, "again.zip");
    await exported(db.app, h.admin, path);
    const next = await restoreDatabase();
    t.after(() => next.close());
    const result = await restoreInto(next, path);
    assert.ok(result.ok, JSON.stringify(result));
    assert.deepEqual(await mails(next.app), await mails(db.app));
  });
});
