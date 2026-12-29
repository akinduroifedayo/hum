import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  MIGRATE_LOCK,
  migrationFiles,
  migrationsDir,
  withActor,
} from "@hum/db";
import { FULL_EXPORT_GROUPS } from "@hum/session";
import { createAuthService, hashToken } from "../src/auth.ts";
import { readEvents } from "../src/event-readers.ts";
import { writePackage } from "../src/full-export-build.ts";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import type { RestoreJobProgress } from "../src/restore-jobs.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, readArchive } from "./restore-fixture.ts";
import {
  type Around,
  build,
  freshSetup,
  type Install,
  install,
  limits,
  PASSWORD,
  until,
} from "./restore-job-harness.ts";

const JOBS = ["0199_restore_jobs.sql", "0211_restore_job_runner.sql"];
const idle = { state: "idle" };
const interrupted = {
  state: "stopped",
  reason: "interrupted",
  canRetry: true,
};
const failed = { ...interrupted, reason: "failed" };
const isLoad = (sql: string) => /^INSERT INTO "/.test(sql);

describe("carrying out a restore as the owner", {
  timeout: 170_000,
  concurrency: 3,
}, () => {
  let dir: string;
  let zip: Buffer;
  let personId: string;
  let archive: Map<string, Uint8Array>;
  /** The record whose event the export's own Hum had not read yet. */
  let unread: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-restore-runner-"));
    const path = join(dir, "export.zip");
    personId = await fixture(path, async (pool, admin, site_id) => {
      await pool.query("SELECT hum_add_event_reader('watcher')");
      const place = { site_id, name: "Unread bay" };
      unread = (
        await withActor(pool, admin, (tx) =>
          createRecord(tx, "location", place),
        )
      ).id;
      const waiting = await pool.query(
        `SELECT e.record_id FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
         WHERE r.reader = 'watcher' AND r.read_at IS NULL`,
      );
      assert.deepEqual(waiting.rows, [{ record_id: unread }]);
      // An era that ended before the export.
      await pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    });
    zip = await readFile(path);
    archive = await readArchive(path);
  });
  after(() => rm(dir, { recursive: true, force: true }));

  async function order(i: Install, token: string, person = personId) {
    return i.jobs.enqueue({
      browserHash: hashToken(token),
      uploadId: await i.uploadId(token),
      admin: { personId: person, passwordHash: await hashPassword(PASSWORD) },
    });
  }
  async function ordered(i: Install, token: string, person?: string) {
    await until(i.runnerAlive, "the runner is there");
    assert.deepEqual(await order(i, token, person), { ok: true });
  }
  /** Nothing of a restore that didn't happen, and no login for it. */
  async function takenOut(i: Install, token: string) {
    await until(
      async () => (await i.staged())[0] === "finalized",
      "the file is given back",
    );
    assert.deepEqual(await i.organisations(), []);
    assert.deepEqual(await i.staged(), ["finalized"]);
    const [job] = await i.job();
    assert.equal(job.password_hash, null);
    assert.equal(job.progress, null);
    assert.equal(await i.jobs.takeLogin(hashToken(token)), null);
    assert.deepEqual(await i.progress(null), idle);
  }

  it("brings an export back from the page's own requests, for its own browser alone", async (t) => {
    const i = await install(t);
    await i.app.query("SELECT hum_add_event_reader('watcher')");
    /** In one statement, what a reader of events could act on. */
    const world = async () =>
      (
        await i.app.query(
          `SELECT id, base_seq::int AS base,
             (SELECT count(*)::int FROM organisation) AS organisations,
             (SELECT count(*)::int FROM hum_event) AS events,
             (SELECT count(*)::int FROM hum_event WHERE dispatched_at IS NULL) AS unsent,
             (SELECT count(*)::int FROM hum_event_read) AS waiting
           FROM sync_epoch`,
        )
      ).rows[0];
    const read = async () => {
      const got: string[] = [];
      await readEvents(i.app, "watcher", async (_, e) => {
        got.push(e.record_id);
      });
      return got;
    };
    const empty = await world();
    const { id: firstEpoch, base: _, ...nothing } = empty;
    assert.deepEqual(nothing, {
      organisations: 0,
      events: 0,
      unsent: 0,
      waiting: 0,
    });
    let arrived: typeof empty;
    // The runner takes an error here for its own, so the test hears it too.
    let tell = (_: unknown) => {};
    const early = new Promise<never>((_, reject) => {
      tell = reject;
    });
    const heard = async (check: () => Promise<void>) => {
      try {
        await check();
      } catch (err) {
        tell(err);
        throw err;
      }
    };
    const nothingYet = async (at: string) => {
      assert.deepEqual(await world(), empty, `visible before ${at}`);
      assert.deepEqual(await read(), [], at);
    };
    const [mine, other] = [i.browser(), i.browser()];
    await mine.upload(zip);
    await other.upload(zip);
    const token = mine.jar.get("hum_restore") ?? "";
    const seen: Extract<RestoreJobProgress, { state: "restoring" }>[] = [];
    const steps: string[] = [];
    let held = false;
    const runner = i.runner({
      async around(sql, run, loader) {
        const step =
          /ALTER SCHEMA public RENAME|SET NOT NULL|WITH RECURSIVE tree|INSERT INTO restore_completion|SELECT restore_staging\.finish|UPDATE sync_epoch|^COMMIT/.exec(
            sql,
          )?.[0];
        if (!step && !isLoad(sql)) return run();
        // The runner's own COMMIT, before it takes an order.
        if (!steps.length && !step?.startsWith("ALTER")) return run();
        await heard(async () => {
          // As the app, which gives up after 2 seconds instead of waiting.
          await nothingYet(step ?? sql.slice(0, 40));
          // While the loader is paused, only the meter's one outstanding
          // write can land. The public count must match one of the two reads.
          const before = await i.progress(token);
          const [all, stranger, , available] = await Promise.all([
            i.progress(null),
            other.get("progress"),
            other.send("GET", "setup"),
            i.jobs.available(),
          ]);
          const own = await i.progress(token);
          assert.ok(available);
          assert.ok(before.state === "restoring" && before.mine, step);
          assert.ok(own.state === "restoring" && own.mine, step);
          seen.push(before, own);
          assert.ok(all.state === "restoring");
          const { completed, ...publicView } = all;
          assert.ok(
            completed === before.completed || completed === own.completed,
          );
          assert.deepEqual(publicView, {
            state: "restoring",
            mine: false,
            organisation: "",
            total: own.total,
            groups: [],
          });
          assert.equal(stranger.body.state, "restoring");
          assert.equal(stranger.body.details, undefined);
          if (!steps.includes("SELECT restore_staging.finish")) {
            const locks = (await loader.query(
              `SELECT c.relname FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
             WHERE l.pid = pg_backend_pid()
               AND c.relnamespace = 'restore_staging'::regnamespace`,
            )) as { rows: unknown[] };
            assert.deepEqual(locks.rows, [], step);
          }
        });
        if (step) steps.push(step);
        const result = await run();
        if (step === "COMMIT")
          await heard(async () => {
            arrived = await world();
          });
        // Long enough, once, for a count to be due while records come in.
        if (/"part"|"pm"|"person"/.test(sql) && !held) {
          held = true;
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
        return result;
      },
    });
    await until(i.runnerAlive, "the runner is there");
    const confirm = { person_id: personId, password: PASSWORD };
    for (let tries = 0; tries < 2; tries++)
      assert.deepEqual((await mine.post("confirm", confirm)).body, {
        state: "restoring",
      });
    assert.equal((await other.post("confirm", confirm)).status, 409);
    await Promise.race([runner.done, early]);
    assert.deepEqual(
      [...new Set(steps)],
      [
        "ALTER SCHEMA public RENAME",
        "SET NOT NULL",
        "WITH RECURSIVE tree",
        "INSERT INTO restore_completion",
        "SELECT restore_staging.finish",
        "UPDATE sync_epoch",
        "COMMIT",
      ],
    );

    // The rows and the new identity came at once, above all the export used.
    const events = [];
    let used = 0;
    for (const [path, bytes] of archive) {
      if (!path.endsWith(".jsonl")) continue;
      for (const line of new TextDecoder().decode(bytes).split("\n")) {
        if (!line) continue;
        const row = JSON.parse(line);
        used = Math.max(used, row.sync_seq ?? 0, row.last_seq ?? 0);
        if (path === "records/hum_event.jsonl") events.push(row.record_id);
      }
    }
    assert.ok(events.includes(unread));
    assert.ok(archive.has("records/sync_era.jsonl") && used > 0);
    assert.notEqual(arrived.id, firstEpoch);
    assert.ok(arrived.base >= used, `${arrived.base} is below ${used}`);
    assert.deepEqual(arrived, {
      id: arrived.id,
      base: arrived.base,
      organisations: 1,
      events: events.length,
      unsent: 0,
      waiting: 0,
    });
    assert.deepEqual(await read(), []);

    // The counts are the package's own.
    const about = JSON.parse(
      new TextDecoder().decode(archive.get("about.json")),
    );
    const files = about.files.filter((f: { record?: object }) => f.record);
    const inGroup = (name: string) =>
      name === "files"
        ? files.length
        : Object.entries<{ count: number }>(about.records)
            .filter(([table]) => EXPORT_RECORDS[table]?.group === name)
            .reduce((n, [, { count }]) => n + count, 0);
    const total =
      files.length +
      Object.values<{ count: number }>(about.records).reduce(
        (n, { count }) => n + count,
        0,
      );
    for (const [at, now] of seen.entries()) {
      assert.equal(now.organisation, about.organisation.name);
      assert.equal(now.total, total);
      assert.ok(!("remainingSeconds" in now));
      assert.ok(now.completed >= (seen[at - 1]?.completed ?? 0));
      assert.ok(now.completed <= total);
      assert.deepEqual(
        now.groups.map((g) => [g.name, g.total]),
        FULL_EXPORT_GROUPS.map((name) => [name, inGroup(name)]),
      );
      for (const g of now.groups)
        assert.ok(Number.isInteger(g.completed) && g.completed <= g.total);
    }
    assert.ok(seen.some((p) => p.completed > 0 && p.completed < total));
    const last = seen.at(-1);
    assert.ok(last && last.completed === total);
    for (const g of last.groups) assert.equal(g.completed, g.total, g.name);

    // One login, for the browser that ordered it.
    assert.deepEqual((await mine.get("progress")).body, { state: "complete" });
    assert.equal((await other.post("finish")).status, 409);
    assert.equal((await other.send("GET", "session")).status, 401);
    const ends = await Promise.all([mine.post("finish"), mine.post("finish")]);
    assert.deepEqual(ends.map((r) => r.status).sort(), [200, 409]);
    const session = await mine.send("GET", "session");
    assert.equal(session.body.person.id, personId);
    // Had that answer been lost, the new password signs in as ever.
    const { rows } = await i.app.query(
      "SELECT email FROM login WHERE person_id = $1",
      [personId],
    );
    const signedIn = await other.send("POST", "auth/sign-in", {
      email: rows[0].email,
      password: PASSWORD,
      client: "web",
      device_id: randomUUID(),
    });
    assert.equal(signedIn.status, 200);

    const [job, ...more] = await i.job();
    assert.deepEqual(more, []);
    for (const gone of ["password_hash", "browser_hash", "progress"])
      assert.equal(job[gone], null, gone);
    const history = await i.h.owner.query(
      "SELECT record_id FROM audit_entry WHERE action = 'restore'",
    );
    assert.deepEqual(history.rows, [{ record_id: job.restore_id }]);
    // Quiet: nothing waits to be sent, before the sign-ins above or after.
    const waiting = await i.h.owner.query(
      "SELECT FROM hum_event WHERE dispatched_at IS NULL UNION ALL SELECT FROM mail_delivery WHERE outcome IS NULL",
    );
    assert.equal(waiting.rowCount, 0);

    // The triggers work again: stamps, sync and the audit trail.
    const site = await i.app.query("SELECT id FROM site LIMIT 1");
    const made = await withActor(i.app, personId, (tx) =>
      createRecord(tx, "location", {
        site_id: site.rows[0].id,
        name: "Boiler room",
        code: "BR",
      }),
    );
    assert.deepEqual(await read(), [made.id]);
    assert.deepEqual(await read(), []);
    const { rows: kept } = await i.app.query(
      `SELECT l.version, l.created_by,
         l.sync_seq > (SELECT restored_sync_seq FROM restore_completion) AS newer,
         (SELECT count(*)::int FROM audit_entry a WHERE a.record_id = l.id) AS entries
       FROM location l WHERE id = $1`,
      [made.id],
    );
    assert.deepEqual(kept, [
      { version: 1, created_by: personId, newer: true, entries: 1 },
    ]);
    await assert.rejects(
      i.app.query("INSERT INTO location (site_id, name) VALUES ($1, 'x')", [
        site.rows[0].id,
      ]),
    );

    // Neither the order nor its secrets are in the next export.
    let text = "";
    const db = await i.app.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await writePackage(
        {
          db,
          snapshotAt: new Date(),
          madeBy: personId,
          humVersion: "1.9",
          async progress() {},
        },
        new WritableStream({
          write(b) {
            text += Buffer.from(b).toString("latin1");
          },
        }),
      );
    } finally {
      db.release(true);
    }
    assert.ok(text.includes("records/audit_entry.jsonl"));
    assert.doesNotMatch(text, /restore_staging|scrypt\$/);
    assert.ok(!text.includes(hashToken(token)));
  });

  it("gives the file back after every way a restore can stop, and brings it back in the end", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    let around: Around = (_, run) => run();
    let free = Number.MAX_SAFE_INTEGER;
    const logged = t.mock.method(console, "error", () => {});
    const runner = i.runner({
      around: (...args) => around(...args),
      room: async ({ files }) => ({ needed: files.length, free }),
    });
    async function stops(as: object, by: Around) {
      around = by;
      await ordered(i, token);
      assert.deepEqual(await i.settled(token), as);
      await takenOut(i, token);
      around = (_, run) => run();
    }

    // There is too little room, before it starts and while it runs.
    const noRoom = {
      ...interrupted,
      reason: "no_room",
      neededBytes: JSON.parse(
        new TextDecoder().decode(archive.get("about.json")),
      ).files.length,
    };
    free = 1;
    await stops(noRoom, (_, run) => run());
    free = Number.MAX_SAFE_INTEGER;
    await stops(noRoom, async (sql, run, loader) => {
      if (isLoad(sql))
        await loader.query(
          "DO $$ BEGIN RAISE EXCEPTION 'Tinmill' USING ERRCODE = '53100'; END $$",
        );
      return run();
    });

    // The loader refuses it: this person isn't one of the export's Admins.
    await ordered(i, token, randomUUID());
    assert.deepEqual(await i.settled(token), failed);
    await takenOut(i, token);

    // COMMIT never reaches the server, and the runner can't know that.
    let loaded = false;
    await stops(interrupted, async (sql, run, { pid }) => {
      if (isLoad(sql)) loaded = true;
      if (sql === "COMMIT" && loaded) {
        loaded = false;
        await i.h.admin.query("SELECT pg_terminate_backend($1)", [pid]);
      }
      return run();
    });

    // COMMIT works, and its answer is lost.
    let lost = false;
    around = async (sql, run, { pid }) => {
      const result = await run();
      if (sql !== "COMMIT" || lost) return result;
      lost = true;
      await i.h.admin.query("SELECT pg_terminate_backend($1)", [pid]);
      throw new Error("Connection terminated unexpectedly");
    };
    await ordered(i, token);
    assert.deepEqual(await i.settled(token), { state: "complete" });
    await runner.done;
    assert.ok(lost);
    assert.deepEqual(await i.staged(), []);
    assert.equal((await i.organisations()).length, 1);
    assert.deepEqual(await i.jobs.takeLogin(hashToken(token)), { personId });
    assert.equal(await i.jobs.takeLogin(hashToken(token)), null);
    const words = JSON.stringify(logged.mock.calls.map((c) => c.arguments));
    assert.doesNotMatch(words, /Tinmill|scrypt/);
  });

  it("goes on after its process is killed", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import pg from "pg";
         import { createRestoreRunner } from ${JSON.stringify(new URL("../src/restore-runner.ts", import.meta.url).href)};
         const { url, build, limits } = JSON.parse(process.env.RUNNER);
         await createRestoreRunner({ owner: new pg.Pool({ connectionString: url }), build, limits, pollMs: 20 }).run();`,
      ],
      {
        cwd: new URL("..", import.meta.url),
        env: {
          ...process.env,
          RUNNER: JSON.stringify({ url: i.ownerUrl, build: build(), limits }),
        },
        stdio: "ignore",
      },
    );
    t.after(() => child.kill("SIGKILL"));
    await ordered(i, token);
    await until(
      async () =>
        (
          await i.h.admin.query(
            "SELECT FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted",
            [MIGRATE_LOCK],
          )
        ).rowCount,
      "the restore is under way",
    );
    child.kill("SIGKILL");
    // Nobody is there to say so, and it still doesn't look as if it goes on.
    assert.deepEqual(await i.settled(token), interrupted);
    assert.equal((await order(i, token)).ok, false);

    const runner = i.runner();
    await takenOut(i, token);
    assert.deepEqual(await i.progress(token), interrupted);
    await ordered(i, token);
    await runner.done;
    assert.deepEqual(await i.progress(token), { state: "complete" });
  });

  it("waits for another connection's write within the same order, and not for ever", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    t.mock.method(console, "error", () => {});
    let loads = 0;
    const writer = await i.app.connect();
    // One that matches no row takes the lock all the same.
    const write = () =>
      writer.query("BEGIN; UPDATE site SET name = name WHERE false");
    const told = new Set<string>();
    let held = false;
    let deadlocks = 0;
    let most = 0;
    const runner = i.runner({
      async around(sql, run, loader) {
        if (sql.startsWith("BEGIN ISOLATION")) loads++;
        const result = await run();
        // The second load gets as far as its records, and is a deadlock's victim.
        if (loads === 2 && isLoad(sql) && !held) {
          held = true;
          // Long enough for a count to be due.
          await new Promise((resolve) => setTimeout(resolve, 600));
        } else if (loads === 2 && /INSERT INTO "work_order"/.test(sql)) {
          const now = await i.progress(token);
          assert.ok(now.state === "restoring" && now.completed > 0);
          deadlocks++;
          await loader.query(
            "DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40P01'; END $$",
          );
        }
        return result;
      },
    });
    const watch = async () => {
      const now = await i.progress(token);
      told.add(now.state);
      if (now.state !== "restoring") return true;
      assert.ok(now.completed >= most);
      most = now.completed;
      return false;
    };
    await until(i.runnerAlive, "the runner is there");
    await write();
    await ordered(i, token);
    await until(async () => (await watch()) || loads === 2, "it loads again");
    await writer.query("ROLLBACK");
    await until(watch, "the restore ends");
    await runner.done;
    assert.equal(deadlocks, 1);
    assert.equal(loads, 3);
    assert.deepEqual([...told], ["restoring", "complete"]);
    writer.release();

    // One that never ends stops the restore, and the file stays.
    const j = await install(t);
    const theirs = await j.sent(zip);
    const again = j.runner();
    await until(j.runnerAlive, "the runner is there");
    const stuck = await j.app.connect();
    await stuck.query("BEGIN; UPDATE site SET name = name WHERE false");
    await ordered(j, theirs);
    await until(
      async () => (await j.progress(theirs)).state === "stopped",
      "it gives up",
    );
    stuck.release(true);
    // Nothing restarted: Hum took it all out again, and the file is still there.
    assert.deepEqual(await j.progress(theirs), failed);
    await takenOut(j, theirs);
    await ordered(j, theirs);
    await again.done;
    assert.deepEqual(await j.progress(theirs), { state: "complete" });
  });

  it("starts clean again after every way the database can fail it", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    const other = i.browser();
    await mine.upload(zip);
    const token = mine.jar.get("hum_restore") ?? "";
    let around: Around = (_, run) => run();
    t.mock.method(console, "error", () => {});
    const runner = i.runner({ around: (...args) => around(...args) });
    const seen: Record<string, unknown> = {};
    const fail = (code: string) =>
      `DO $$ BEGIN RAISE EXCEPTION 'Tinmill' USING ERRCODE = '${code}'; END $$`;
    /** Does `hurt` once, at the first statement like `where`. */
    const once = (
      where: RegExp,
      hurt: (loader: Parameters<Around>[2]) => Promise<unknown>,
    ): Around => {
      let done = false;
      let loading = false;
      return async (sql, run, loader) => {
        loading ||= isLoad(sql);
        if (loading && !done && where.test(sql)) {
          done = true;
          await hurt(loader);
        }
        return run();
      };
    };
    const kill = ({ pid }: { pid: number }) =>
      i.h.admin.query("SELECT pg_terminate_backend($1)", [pid]);
    const ways: Record<string, [Around, object]> = {
      "the connection ends while records come in": [
        once(/^INSERT INTO "work_order"/, kill),
        interrupted,
      ],
      "a statement fails": [
        once(/^INSERT INTO "work_order"/, ({ query }) => query(fail("XX000"))),
        failed,
      ],
      "a statement fails as the order is completed": [
        once(/SELECT restore_staging\.finish/, ({ query }) =>
          query(fail("XX000")),
        ),
        failed,
      ],
      "the disk is full as the order is completed": [
        once(/SELECT restore_staging\.finish/, ({ query }) =>
          query(fail("53100")),
        ),
        { ...interrupted, reason: "no_room" },
      ],
      "the order can't be ended either": [
        (() => {
          const load = once(/^INSERT INTO "work_order"/, ({ query }) =>
            query(fail("XX000")),
          );
          const end = once(/SET state = 'stopped'/, ({ query }) =>
            query(fail("53100")),
          );
          return (sql, run, loader) =>
            load(sql, () => end(sql, run, loader), loader);
        })(),
        interrupted,
      ],
    };
    for (const [name, [way, expected]] of Object.entries(ways)) {
      around = way;
      await ordered(i, token);
      const last = await i.settled(token);
      seen[name] = [last, (await other.get("progress")).body];
      assert.deepEqual(seen[name], [expected, idle], name);
      await takenOut(i, token);
    }
    around = (_, run) => run();
    await ordered(i, token);
    await runner.done;
    assert.deepEqual(await i.progress(token), { state: "complete" });
  });

  it("never starts an order whose runner went away, and takes none until the old ones are over", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    const other = i.browser();
    await mine.upload(zip);
    const token = mine.jar.get("hum_restore") ?? "";
    const confirm = () =>
      mine.post("confirm", { person_id: personId, password: PASSWORD });
    const both = async () => [
      (await mine.get("progress")).body,
      (await other.get("progress")).body,
    ];
    const stopped = [
      { state: "stopped", reason: "interrupted", can_retry: true },
      idle,
    ];
    const gone = await i.idleRunner();
    assert.equal((await confirm()).status, 200);
    assert.deepEqual(await both(), [
      {
        state: "restoring",
        completed: 0,
        total: 0,
        details: { organisation: "", groups: [] },
      },
      { state: "restoring", completed: 0, total: 0 },
    ]);
    await gone.leave();
    assert.deepEqual(await both(), stopped);
    assert.equal((await confirm()).status, 503);

    // The next runner has the place, and the old order isn't over yet.
    const seen: unknown[] = [];
    let settling = false;
    const runner = i.runner({
      async around(sql, run) {
        if (/state = 'stopped'/.test(sql) && !settling) {
          settling = true;
          seen.push(await both(), (await confirm()).status);
          const result = await run();
          seen.push(await both(), (await confirm()).status);
          return result;
        }
        return run();
      },
    });
    await until(i.runnerAlive, "the next runner is there");
    for (let looks = 0; looks < 10; looks++) {
      assert.deepEqual(await both(), stopped);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepEqual(seen, [stopped, 503, stopped, 503]);
    assert.ok(!runner.over());
    await takenOut(i, token);

    assert.equal((await confirm()).status, 200);
    await runner.done;
    assert.deepEqual(await both(), [
      { state: "complete" },
      { state: "complete" },
    ]);
  });

  it("never writes progress once the restore holds the job, however slow or broken that is", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    let writing = 0;
    let writes = 0;
    let finishing = false;
    let late = false;
    const logged = t.mock.method(console, "error", () => {});
    const runner = i.runner({
      async around(sql, run) {
        if (sql.startsWith("SELECT restore_staging.finish")) {
          assert.equal(writing, 0);
          finishing = true;
        }
        if (isLoad(sql))
          await new Promise((resolve) => setTimeout(resolve, 15));
        return run();
      },
      async progress(_, run) {
        // The runner forgives a failed write, so nothing is asserted here.
        late ||= finishing;
        writing++;
        try {
          if (writes++ % 2) throw new Error("the connection is gone");
          await new Promise((resolve) => setTimeout(resolve, 400));
          return await run();
        } finally {
          writing--;
        }
      },
    });
    await ordered(i, token);
    const limit = AbortSignal.timeout(40_000);
    await Promise.race([
      runner.done,
      new Promise((_, reject) =>
        limit.addEventListener("abort", () => reject(limit.reason)),
      ),
    ]);
    assert.ok(finishing && !late);
    assert.ok(writes >= 3, `${writes} writes`);
    assert.ok(logged.mock.callCount() > 0);
    assert.deepEqual(await i.progress(token), { state: "complete" });
  });

  it("stops for good when another first run wins", async (t) => {
    const i = await install(t);
    const mine = i.browser();
    await mine.upload(zip);
    const token = mine.jar.get("hum_restore") ?? "";
    t.mock.method(console, "error", () => {});
    const runner = i.runner({
      async room() {
        // The file is claimed, and the restore hasn't locked first run yet.
        assert.ok((await freshSetup(i.auth)).ok);
        return { needed: 1, free: 1 };
      },
    });
    await until(i.runnerAlive, "the runner is there");
    const confirm = { person_id: personId, password: PASSWORD };
    assert.equal((await mine.post("confirm", confirm)).status, 200);
    await runner.done;
    assert.deepEqual(await i.progress(token), { ...failed, canRetry: false });
    const [job] = await i.job();
    assert.equal(job.password_hash, null);
    assert.equal(await i.jobs.takeLogin(hashToken(token)), null);
    assert.equal((await mine.post("finish")).status, 404);
    assert.equal((await mine.post("confirm", confirm)).status, 409);
    assert.deepEqual(await i.organisations(), ["Fresh Mill"]);
  });

  it("hands over from a runner told to stop to the one that waits, with an export older than its jobs", async (t) => {
    const old = join(dir, "old");
    await mkdir(old);
    for (const name of migrationFiles())
      if (!JOBS.includes(name))
        await copyFile(join(migrationsDir, name), join(old, name));
    const earlier = await restoreDatabase(old);
    t.after(() => earlier.close());
    const made = await freshSetup(createAuthService({ pool: earlier.app }));
    assert.ok(made.ok);
    const admin = made.view.person.id;
    const db = await earlier.app.connect();
    const chunks: Uint8Array[] = [];
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        madeBy: admin,
        humVersion: "1.8",
        async progress() {},
      },
      new WritableStream({
        write(b) {
          chunks.push(b);
        },
      }),
    );
    db.release(true);

    const i = await install(t);
    const token = await i.sent(Buffer.concat(chunks));
    t.mock.method(console, "error", () => {});
    const first: ReturnType<Install["runner"]> = i.runner({
      async around(sql, run) {
        if (isLoad(sql)) void first.stop();
        return run();
      },
    });
    await until(i.runnerAlive, "the first runner is there");
    let replays = 0;
    const second = i.runner({
      async around(sql, run, loader) {
        const result = await run();
        if (/CREATE FUNCTION hum_enqueue_restore_job/.test(sql)) {
          replays++;
          const held = (await loader.query(
            `SELECT c.relname FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
             WHERE l.pid = pg_backend_pid()
               AND c.relnamespace = 'restore_staging'::regnamespace`,
          )) as { rows: unknown[] };
          assert.deepEqual(held.rows, []);
          assert.equal((await i.progress(null)).state, "restoring");
        }
        return result;
      },
    });
    assert.deepEqual(await order(i, token, admin), { ok: true });
    await first.done;
    assert.ok(!second.over());
    assert.deepEqual(await i.progress(token), interrupted);
    await takenOut(i, token);
    await ordered(i, token, admin);
    await second.done;
    // Once to compare the whole layout, and once after the older records.
    assert.equal(replays, 2);
    assert.deepEqual(await i.progress(token), { state: "complete" });
    assert.deepEqual(await i.organisations(), ["Fresh Mill"]);
  });
});
