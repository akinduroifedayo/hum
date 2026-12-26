import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import { newReportChart } from "@hum/session";
import type pg from "pg";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { hashPassword } from "../src/passwords.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import { noonZone, services, startSyncHarness } from "./sync-harness.ts";

// Report emails on a restored server (#1507): Hum offers and makes no retry of
// one, sends none again, and a second restore changes none. What the restore
// makes of each email is in restore-mail-mid-send.test.ts. No email leaves this
// file: every sender is a function.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const secretKey = randomBytes(32);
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

const each = <T>(of: (who: Who) => T) =>
  Object.fromEntries(PEOPLE.map((who) => [who, of(who)])) as Record<Who, T>;

function ok<T extends object>(result: T): Exclude<T, { error: unknown }> {
  assert.ok(!("error" in result), JSON.stringify(result));
  return result as Exclude<T, { error: unknown }>;
}

const rowsOf = async (pool: pg.Pool, table: string) =>
  (
    await pool.query<{ row: Record<string, unknown> }>(
      `SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY id`,
    )
  ).rows.map(({ row }) => row);
const queued = async (pool: pg.Pool) =>
  (await pool.query("SELECT FROM mail_queue")).rowCount;

/** Every table's rows, as one digest each. */
async function everything(pool: pg.Pool) {
  const { rows } = await pool.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
  );
  const found: Record<string, string> = {};
  for (const { name } of rows)
    found[name] = (
      await pool.query(
        `SELECT count(*) || ' ' || md5(coalesce(string_agg(t::text, ',' ORDER BY t::text), '')) AS held
         FROM "${name}" t`,
      )
    ).rows[0].held;
  return found;
}

describe("report emails on a restored server", () => {
  let dir = "";
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
  let site = "";
  const report = randomUUID();
  /** Each email's own schedule of the one report. */
  const schedule = each(() => randomUUID());

  const setupOn = (pool: pg.Pool) =>
    createMailSetup({ pool, secretKey, sendTest: async () => null });
  const setUpMail = async (pool: pg.Pool) =>
    ok(
      await setupOn(pool).save(h.admin, site, {
        host: "smtp.example.test",
        port: 587,
        security: "starttls",
        from_name: "Sample Maintenance",
        from_address: "maintenance@example.test",
      }),
    );
  /** Hum's own report schedules and dispatcher, over a mail server that is a function. */
  function mailer(pool: pg.Pool, now: () => number, send: MailSmtpSender) {
    const schedules = createReportSchedules({
      pool,
      live: services(pool).reportRuns.live,
      mail: { secretKey, publicUrl: "https://hum.example.test" },
      now,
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
  /** The same, over a mail server that takes every email and notes who for. */
  function taking(pool: pg.Pool, now: () => number = Date.now) {
    const sent: string[] = [];
    const server = async ({ recipient }: { recipient: string }) => {
      sent.push(recipient);
      return null;
    };
    return { sent, ...mailer(pool, now, server) };
  }
  type Schedules = ReturnType<typeof mailer>["schedules"];
  /** Where a report lists each email, and whether it offers Retry. */
  async function listed(schedules: Schedules) {
    const found = {} as Record<
      Who,
      { state: string; id: string; retryable: boolean }
    >;
    for (const who of PEOPLE) {
      const all = Object.entries(
        ok(await schedules.deliveries(h.admin, site, report, schedule[who])),
      ).flatMap(([state, rows]) =>
        rows.map(({ id, retryable }) => ({ state, id, retryable })),
      );
      assert.equal(all.length, 1);
      found[who] = all[0] as (typeof found)[Who];
    }
    return found;
  }
  async function restoreInto(
    to: typeof target,
    check: Awaited<ReturnType<typeof exported>>,
  ) {
    const client = await to.owner.connect();
    try {
      return await loadRestore({
        client,
        check,
        restoreId: randomUUID(),
        admin: {
          personId: h.admin,
          passwordHash: await hashPassword("Glintmill red pin 2026!"),
        },
      });
    } finally {
      client.release(true);
    }
  }

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-mail-retry-"));
    h = await startSyncHarness();
    target = await restoreDatabase();
    const people = each(() => "");
    for (const who of PEOPLE) people[who] = await h.person(`Sample ${who}`);
    // Noon at the site, so yesterday's sweep and today's sit either side of 06:00.
    const readers = Object.values(people);
    site = (await h.createSite("Sample Plant", readers, undefined, noonZone()))
      .id;
    await setUpMail(h.appPool);
    const at = [h.admin, site, report] as const;
    const builder = createReportBuilderService({ pool: h.appPool });
    const chart = newReportChart(randomUUID(), "backlog_count");
    ok(
      await builder.save(...at, {
        name: "Sample backlog",
        revision: 0,
        definition: { charts: [chart] },
      }),
    );
    for (const reader of readers)
      ok(await builder.grant(...at, reader, "viewer"));

    let clock = 0;
    let claimed: (() => void) | null = null;
    const { schedules, dispatch } = mailer(
      h.appPool,
      () => clock,
      async ({ recipient }) => {
        claimed?.();
        if (claimed) return new Promise(() => {});
        if (recipient.includes("uncertain"))
          return { reason: "timeout", mayHaveLeft: true };
        if (recipient.includes("refused"))
          return { reason: "connect", mayHaveLeft: false };
        return null;
      },
    );
    /** Queues this morning's report for one person. */
    const queue = async (who: Who) => {
      clock = Date.now() - DAY;
      ok(
        await schedules.save(...at, schedule[who], {
          cadence: { kind: "daily" },
          time: "06:00",
          recipient_ids: [people[who]],
          ai_summary: false,
          revision: 0,
        }),
      );
      clock = Date.now();
      await schedules.sweep();
    };
    await queue("dropped");
    ok(await setupOn(h.appPool).turnOff(h.admin, site));
    await setUpMail(h.appPool);
    for (const who of ["delivered", "uncertain", "refused"] as const)
      await queue(who);
    await dispatch();
    // The mail server never answers this one.
    await queue("midsend");
    await new Promise<void>((resolve) => {
      claimed = resolve;
      void dispatch();
    });
    await queue("waiting");

    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, join(dir, "plant.zip"));
    const result = await restoreInto(target, check);
    assert.ok(result.ok, JSON.stringify(result));
  });
  after(async () => {
    await target?.close();
    await h?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("refuses the same package a second time, and changes nothing", async () => {
    const check = await checkRestore(join(dir, "plant.zip"), server, limits);
    assert.ok(check.ok);
    const before = await everything(target.admin);
    assert.deepEqual(await restoreInto(target, check), {
      ok: false,
      failure: { kind: "not_clean" },
    });
    assert.deepEqual(await everything(target.admin), before);
  });

  it("keeps every email as it is when the restored server is restored again", async (t) => {
    const check = await exported(target.app, h.admin, join(dir, "again.zip"));
    const next = await restoreDatabase();
    t.after(() => next.close());
    const result = await restoreInto(next, check);
    assert.ok(result.ok, JSON.stringify(result));
    const first = await rowsOf(target.app, "mail_delivery");
    assert.equal(first.length, PEOPLE.length);
    assert.deepEqual(await rowsOf(next.app, "mail_delivery"), first);
    assert.equal(await queued(next.app), 0);

    await setUpMail(next.app);
    const { sent, schedules, dispatch } = taking(next.app);
    await schedules.sweep();
    await dispatch();
    assert.deepEqual(sent, []);
    assert.deepEqual(await rowsOf(next.app, "mail_delivery"), first);
  });

  describe("once it has mail again", () => {
    before(() => setUpMail(target.app));

    it("offers no retry of any of them, and refuses each", async () => {
      const { sent, schedules, dispatch } = taking(target.app);
      // Running, so no refusal below is about a pause.
      const { schedules: all } = ok(
        await schedules.list(h.admin, site, report),
      );
      assert.deepEqual(
        all.map(({ paused }) => paused),
        PEOPLE.map(() => null),
      );
      const stored = async () => [
        await rowsOf(target.app, "mail_delivery"),
        await rowsOf(target.app, "report_delivery"),
        await rowsOf(target.app, "report_schedule"),
      ];
      const before = await stored();
      const list = await listed(schedules);
      const answers = {} as Record<Who, unknown>;
      for (const who of PEOPLE)
        answers[who] = await schedules.retry(
          h.admin,
          site,
          report,
          schedule[who],
          list[who].id,
        );
      assert.equal(await queued(target.app), 0);
      await dispatch();
      assert.deepEqual(sent, []);
      assert.deepEqual(await stored(), before);
      assert.deepEqual(
        each((who) => [list[who].state, list[who].retryable, answers[who]]),
        each((who) => [
          who === "delivered" ? "delivered" : "failed",
          false,
          { error: "not_retryable" },
        ]),
      );
    });

    it("sends none of them again, and does send the next reports", async () => {
      let clock = Date.now();
      const { sent, schedules, dispatch } = taking(target.app, () => clock);
      const restored = await rowsOf(target.app, "mail_delivery");
      for (let pass = 0; pass < 3; pass += 1) {
        await schedules.sweep();
        await dispatch();
        clock += 11 * MINUTE;
      }
      assert.deepEqual(sent, []);
      assert.equal(await queued(target.app), 0);
      assert.deepEqual(await rowsOf(target.app, "mail_delivery"), restored);
      clock = Date.now() + DAY;
      await schedules.sweep();
      await dispatch();
      assert.deepEqual(
        sent.toSorted(),
        PEOPLE.map((who) => `sample.${who}@example.test`).toSorted(),
      );
    });
  });

  it("still retries a refused email on the server the package came from", async () => {
    const { sent, schedules, dispatch } = taking(h.appPool);
    const list = await listed(schedules);
    assert.deepEqual(
      PEOPLE.filter((who) => list[who].retryable),
      ["refused"],
    );
    ok(
      await schedules.retry(
        h.admin,
        site,
        report,
        schedule.refused,
        list.refused.id,
      ),
    );
    const { rows } = await h.pool.query(
      `SELECT next_attempt_at <= now() AS due, payload_ciphertext IS NOT NULL AS message
       FROM mail_queue WHERE delivery_id = $1`,
      [list.refused.id],
    );
    assert.deepEqual(rows, [{ due: true, message: true }]);
    await dispatch();
    assert.ok(sent.includes("sample.refused@example.test"));
    assert.ok(!sent.includes("sample.midsend@example.test"));
    assert.equal((await listed(schedules)).refused.state, "delivered");
  });
});
