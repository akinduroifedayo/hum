import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import { newReportChart, type ReportScheduleSettings } from "@hum/session";
import pg from "pg";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { hashPassword } from "../src/passwords.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { loadRestore } from "../src/restore-load.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { noonZone, services, startSyncHarness } from "./sync-harness.ts";

// An email Hum had handed to the mail server, with no answer yet, when a plant
// was exported (#1507). Its queue isn't in the package, so nothing on the
// restored server can settle it later: the restore has to. It ends as it does
// when Hum stops mid-send and mail is off: failed, interrupted, and never sent
// again, because it may have arrived.

const secretKey = randomBytes(32);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** What became of each scheduled report email, by who it was for. */
const PEOPLE = [
  "delivered",
  "uncertain",
  "refused",
  "dropped",
  "midsend",
  "waiting",
] as const;
type Who = (typeof PEOPLE)[number];
type Mail = Record<string, unknown> & { id: string };

function ok<T extends object>(result: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in result), JSON.stringify(result));
  return result as Exclude<T, { error: unknown }>;
}

const setUpMail = async (pool: pg.Pool, admin: string, site: string) => {
  const setup = createMailSetup({
    pool,
    secretKey,
    sendTest: async () => null,
  });
  const saved = await setup.save(admin, site, {
    host: "smtp.example.test",
    port: 587,
    security: "starttls",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
  });
  assert.ok("status" in saved, JSON.stringify(saved));
  return setup;
};

/** Hum's own report schedules and dispatcher, over a mail server that is a function. */
function mailer(pool: pg.Pool, clock: () => number, send: MailSmtpSender) {
  const schedules = createReportSchedules({
    pool,
    live: services(pool).reportRuns.live,
    mail: { secretKey, publicUrl: "https://hum.example.test" },
    now: clock,
  });
  const { dispatch } = createMailDispatcher({
    pool,
    secretKey,
    maySend: mayEmail,
    compose: schedules.compose,
    send,
  });
  return { schedules, dispatch };
}

describe("an email under way when the plant was exported", () => {
  let dir = "";
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
  let owner = "";
  let site = "";
  const report = randomUUID();
  const people = {} as Record<Who, string>;
  /** Each email's own schedule of the one report. */
  const schedule = {} as Record<Who, string>;

  /** Each email as stored, by who it was for. */
  async function mails(pool: pg.Pool) {
    const { rows } = await pool.query<{ person: string; mail: Mail }>(
      `SELECT recipient_person_id AS person, to_jsonb(d) AS mail FROM mail_delivery d
       WHERE event = 'report_schedule'`,
    );
    assert.equal(rows.length, PEOPLE.length);
    return Object.fromEntries(
      PEOPLE.map((who) => [
        who,
        rows.find(({ person }) => person === people[who])?.mail,
      ]),
    ) as Record<Who, Mail>;
  }

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-mid-send-"));
    [h, target] = await Promise.all([startSyncHarness(), restoreDatabase()]);
    owner = await h.person("Sample Owner");
    for (const who of PEOPLE) people[who] = await h.person(`Sample ${who}`);
    // Noon at the site, so yesterday's sweep and today's sit either side of 06:00.
    site = (
      await h.createSite(
        "Sample Plant",
        [owner, ...Object.values(people)],
        undefined,
        noonZone(),
      )
    ).id;
    const setup = await setUpMail(h.appPool, h.admin, site);
    const at = [owner, site, report] as const;
    const builder = createReportBuilderService({ pool: h.appPool });
    ok(
      await builder.save(...at, {
        name: "Sample backlog",
        revision: 0,
        definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
      }),
    );
    for (const person of Object.values(people))
      ok(await builder.grant(...at, person, "viewer"));

    let clock = 0;
    let answer: ReturnType<MailSmtpSender> | null = null;
    let sending = () => {};
    const { schedules, dispatch } = mailer(
      h.appPool,
      () => clock,
      async ({ recipient }) => {
        sending();
        if (answer) return answer;
        if (recipient.includes("uncertain"))
          return { reason: "timeout", mayHaveLeft: true };
        if (recipient.includes("refused"))
          return { reason: "connect", mayHaveLeft: false };
        return null;
      },
    );
    /** Schedules this morning's report for one person and runs the schedule. */
    const queue = async (who: Who) => {
      schedule[who] = randomUUID();
      const settings: ReportScheduleSettings = {
        cadence: { kind: "daily" },
        time: "06:00",
        recipient_ids: [people[who]],
        ai_summary: false,
      };
      clock = Date.now() - DAY;
      ok(
        await schedules.save(...at, schedule[who], {
          ...settings,
          revision: 0,
        }),
      );
      clock = Date.now();
      await schedules.sweep();
    };
    await queue("dropped");
    ok(await setup.turnOff(h.admin, site));
    await setUpMail(h.appPool, h.admin, site);
    for (const who of ["delivered", "uncertain", "refused"] as const)
      await queue(who);
    await dispatch();
    // The process is lost while the server still hasn't answered.
    await queue("midsend");
    answer = new Promise(() => {});
    await new Promise<void>((resolve) => {
      sending = resolve;
      void dispatch();
    });
    await queue("waiting");
    // Hum gives a send 10 minutes by the database's clock, so its start moves back.
    await h.pool.query(
      `UPDATE mail_delivery SET last_attempt_at = last_attempt_at - interval '11 minutes'
       WHERE outcome = 'sent'`,
    );
    const made = await mails(h.pool);
    assert.deepEqual(
      PEOPLE.map((who) => [
        who,
        made[who].outcome,
        made[who].failure_reason,
        made[who].may_have_left,
      ]),
      [
        ["delivered", "delivered", null, false],
        ["uncertain", "failed", "timeout", true],
        ["refused", "failed", "connect", false],
        ["dropped", "not_sent", null, false],
        ["midsend", "sent", null, false],
        ["waiting", null, null, false],
      ],
    );

    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, join(dir, "plant.zip"));
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: {
        personId: h.admin,
        passwordHash: await hashPassword("Glintmill red pin 2026!"),
      },
    });
    client.release(true);
    assert.ok(result.ok, JSON.stringify(result));
    // PostgreSQL copies only a database nobody is in.
    (await target.admin.connect()).release(true);
  });
  after(async () => {
    await target?.close();
    await h?.close();
    await rm(dir, { recursive: true, force: true });
  });

  /** Gives `use` Hum's own pool on a copy of the restored server. */
  async function onCopy(use: (pool: pg.Pool) => Promise<void>) {
    const name = `copy_${randomUUID().replaceAll("-", "")}`;
    const at = (url: string | undefined, database: string) => {
      const to = new URL(url ?? "");
      to.pathname = `/${database}`;
      return to.href;
    };
    const maker = new pg.Client(
      at(target.admin.options.connectionString, "postgres"),
    );
    await maker.connect();
    await maker.query(`CREATE DATABASE ${name} TEMPLATE target`);
    await maker.end();
    const pool = new pg.Pool({ connectionString: at(target.url, name) });
    try {
      await use(pool);
    } finally {
      await pool.end();
    }
  }

  it("comes back as interrupted, and its report says it failed for good", () =>
    onCopy(async (pool) => {
      const { schedules } = mailer(pool, Date.now, () => assert.fail("sent"));
      const list = ok(
        await schedules.deliveries(owner, site, report, schedule.midsend),
      );
      const restored = await mails(pool);
      const was = (await mails(h.pool)).midsend;
      assert.deepEqual(
        {
          email: restored.midsend,
          failed: list.failed.map(({ id, retryable }) => ({ id, retryable })),
          waiting: list.waiting.map(({ id }) => id),
        },
        {
          email: {
            ...was,
            outcome: "failed",
            failure_reason: "interrupted",
            may_have_left: true,
          },
          failed: [{ id: was.id, retryable: false }],
          waiting: [],
        },
      );
    }));

  it("leaves each email that had ended as it was, and closes one never started", () =>
    onCopy(async (pool) => {
      const { midsend: _, waiting, ...ended } = await mails(h.pool);
      const { midsend: __, ...restored } = await mails(pool);
      assert.deepEqual(restored, {
        ...ended,
        waiting: { ...waiting, outcome: "not_sent" },
      });
    }));

  it("sends none of them again once the restored server has mail", () =>
    onCopy(async (pool) => {
      const queued = async () =>
        (await pool.query("SELECT FROM mail_queue")).rowCount;
      assert.equal(await queued(), 0);
      await setUpMail(pool, h.admin, site);
      let clock = Date.now();
      const sent: string[] = [];
      const { schedules, dispatch } = mailer(
        pool,
        () => clock,
        async ({ recipient }) => {
          sent.push(recipient);
          return null;
        },
      );
      const restored = await mails(pool);
      // The cut-off send is already past its 10 minutes on the first pass.
      for (let pass = 0; pass < 3; pass += 1) {
        await schedules.sweep();
        await dispatch();
        clock += 11 * MINUTE;
      }
      assert.deepEqual(sent, []);
      assert.equal(await queued(), 0);
      assert.deepEqual(await mails(pool), restored);

      // The same dispatcher does send tomorrow's reports, so the silence is real.
      clock = Date.now() + DAY;
      await schedules.sweep();
      await dispatch();
      assert.equal(sent.length, PEOPLE.length);
    }));
});
