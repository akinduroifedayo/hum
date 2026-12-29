import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import type pg from "pg";
import { enqueueMail } from "../src/mail-delivery.ts";
import {
  createMailDispatcher,
  MAIL_CLAIM_LEASE_MS,
} from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  editArchive,
  exported,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What the delivery log says of an email Hum can't account for: one a restore
// brought back is never sent again (#1487). Every sender here is a double.

// The web app's own reader and words. Loaded by path: this project's types have
// no browser in them.
const webSource = "../../web/src";
const { parseDeliveryLogPage } = await import(
  `${webSource}/delivery-log-api.ts`
);
const { outcomeView } = await import(`${webSource}/delivery-log/model.ts`);

type Db = Awaited<ReturnType<typeof restoreDatabase>>;

const RESTORED =
  "Failed · Hum couldn’t confirm delivery. It won’t resend this email after restore.";
const ORDINARY =
  "Failed · Hum stopped before the server answered. Hum didn’t hear whether it left, and tries again while mail service is on.";
const HOUR = 3_600_000;
const secretKey = Buffer.alloc(32, 14);
const passwordHash = await hashPassword("Sample restore phrase 77!");

describe("the delivery log's words after a restore (#1487)", () => {
  let dir: string;
  let h: SyncHarness;
  let site = "";
  /** The Hum the export came back to. */
  let db: Db;
  /** The same export, said to be made by a clock a day ahead. */
  let early: Db;
  const mail = { midSend: "", already: "", timeout: "", delivered: "" };
  let queued = "";
  /** Made by the exporting Hum when its clock was hours ahead. */
  const ahead = randomUUID();
  const closing: (() => Promise<void>)[] = [];

  const setUpMail = async (pool: pg.Pool) => {
    const saved = await createMailSetup({
      pool,
      secretKey,
      sendTest: async () => null,
    }).save(h.admin, site, {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      from_name: "Sample Maintenance",
      from_address: "maintenance@example.test",
    });
    assert.ok("status" in saved, JSON.stringify(saved));
  };
  const dispatch = (
    pool: pg.Pool,
    send: MailSmtpSender,
    maySend: () => Promise<boolean> = async () => true,
  ) =>
    createMailDispatcher({
      pool,
      secretKey,
      maySend,
      send,
      startDeadline: () => new AbortController().signal,
    }).dispatch();
  async function enqueue(pool: pg.Pool): Promise<string> {
    const id = randomUUID();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const done = await enqueueMail(client, secretKey, {
        id,
        siteId: site,
        event: "invite",
        recipientAddress: "sample@example.test",
        message: { subject: "Sample", text: "Sample", html: "<p>Sample</p>" },
      });
      assert.ok(done);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    return id;
  }
  /** Queues an email whose server takes it and never answers. */
  async function cutOff(pool: pg.Pool): Promise<string> {
    const id = await enqueue(pool);
    await new Promise<void>((claimed) => {
      void dispatch(pool, () => {
        claimed();
        return new Promise(() => {});
      });
    });
    return id;
  }
  /** Lets the claim's lease pass. */
  const outlast = (owner: pg.Pool, id: string) =>
    owner.query(
      `UPDATE mail_delivery
       SET last_attempt_at = last_attempt_at - make_interval(secs => $2) WHERE id = $1`,
      [id, MAIL_CLAIM_LEASE_MS / 1000 + 1],
    );
  /** What the log's page shows of one email, from the service's own answer. */
  async function says(pool: pg.Pool, id: string): Promise<string> {
    const answer = await services(pool).deliveryLog.list(h.admin, site, {
      channel: "email",
    });
    const page = parseDeliveryLogPage(JSON.parse(JSON.stringify(answer)));
    const entry = page.entries.find((e: { id: string }) => e.id === id);
    assert.ok(entry, "the email isn't in the log");
    const { word, detail } = outcomeView(entry);
    return detail === null ? word : `${word} · ${detail}`;
  }
  async function restore(path: string): Promise<Db> {
    const target = await restoreDatabase();
    closing.push(() => target.close());
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    const client = await target.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check,
        admin: { personId: h.admin, passwordHash },
        restoreId: randomUUID(),
      });
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      client.release(true);
    }
    return target;
  }
  /** Mail on, and what a dispatcher run then sends of what the restore brought. */
  async function sentOnceMailIsOn(pool: pg.Pool): Promise<string[]> {
    await setUpMail(pool);
    const sent: string[] = [];
    await dispatch(pool, async ({ recipient }) => {
      sent.push(recipient);
      return null;
    });
    return sent;
  }
  /** An email cut off on this Hum: its words before the retry, which then sends it. */
  async function ordinary(pool: pg.Pool, owner: pg.Pool): Promise<string> {
    const id = await cutOff(pool);
    await outlast(owner, id);
    let words = "";
    const sent: string[] = [];
    await dispatch(
      pool,
      async ({ recipient }) => {
        sent.push(recipient);
        return null;
      },
      async () => {
        words = await says(pool, id);
        return true;
      },
    );
    assert.deepEqual(sent, ["sample@example.test"]);
    assert.equal(await says(pool, id), "Delivered");
    return words;
  }

  before(async () => {
    server.migrations = migrationFiles();
    dir = await mkdtemp(join(tmpdir(), "hum-restored-log-"));
    h = await startSyncHarness();
    site = (await h.createSite("Example Bottling", [])).id;
    const pool = h.appPool;
    await setUpMail(pool);
    mail.delivered = await enqueue(pool);
    await dispatch(pool, async () => null);
    // Hum heard nothing for the lease, then may not send it again.
    mail.already = await cutOff(pool);
    await outlast(h.pool, mail.already);
    await dispatch(
      pool,
      async () => assert.fail("sent"),
      async () => false,
    );
    mail.timeout = await enqueue(pool);
    await dispatch(pool, async () => ({
      reason: "timeout",
      mayHaveLeft: true,
    }));
    mail.midSend = await cutOff(pool);
    queued = await enqueue(pool);
    await h.pool.query(
      `INSERT INTO mail_delivery (id, site_id, event, recipient_address, created_at,
         outcome, attempt_count, last_attempt_at, failure_reason, may_have_left)
       VALUES ($1, $2, 'invite', 'sample@example.test', now() + interval '23 hours',
         'failed', 1, now() + interval '23 hours', 'interrupted', true)`,
      [ahead, site],
    );
    const zip = join(dir, "from.zip");
    await exported(h.pool, h.admin, zip);
    db = await restore(zip);
    const edited = await editArchive(await readArchive(zip), dir, (about) => {
      about.made_at = new Date(Date.now() + 24 * HOUR).toISOString();
    });
    early = await restore(edited);
  });
  after(async () => {
    for (const close of closing) await close();
    await h?.close();
    await rm(dir, { recursive: true });
  });

  it("says Hum won't resend an email the restore cut off, whatever mail does", async () => {
    const both = async () => [
      await says(db.app, mail.midSend),
      await says(db.app, mail.already),
    ];
    assert.deepEqual(await both(), [RESTORED, RESTORED]);
    assert.deepEqual(await sentOnceMailIsOn(db.app), []);
    assert.deepEqual(await both(), [RESTORED, RESTORED]);
  });

  it("keeps the words of every other restored email", async () => {
    assert.equal(await says(db.app, mail.delivered), "Delivered");
    assert.equal(
      await says(db.app, queued),
      "Not sent · mail service turned off",
    );
    assert.equal(
      await says(db.app, mail.timeout),
      "Failed · The server didn’t answer in 30 seconds. Check the host, port and any firewall between Hum and the server.",
    );
  });

  it("still says Hum tries again for an email cut off after the restore", async () => {
    assert.equal(await ordinary(db.app, db.owner), ORDINARY);
  });

  it("doesn't take an email newer than the restore for a restored one", async () => {
    assert.equal(await says(db.app, ahead), ORDINARY);
  });

  it("never says it on a Hum that wasn't restored, with or without a queue row", async () => {
    assert.equal(await says(h.appPool, mail.already), ORDINARY);
    await h.pool.query("DELETE FROM mail_queue WHERE delivery_id = $1", [
      mail.already,
    ]);
    assert.equal(await says(h.appPool, mail.already), ORDINARY);
  });

  it("knows an email from an export whose clock ran ahead, also after a second restore", async () => {
    assert.equal(await says(early.app, ahead), RESTORED);
    // An email made here is older than that export's time, but this Hum queued it.
    assert.deepEqual(await sentOnceMailIsOn(early.app), []);
    assert.equal(await ordinary(early.app, early.owner), ORDINARY);
    const path = join(dir, "again.zip");
    await exported(early.app, h.admin, path);
    const twice = await restore(path);
    for (const id of [ahead, mail.midSend, mail.already])
      assert.equal(await says(twice.app, id), RESTORED);
  });
});
