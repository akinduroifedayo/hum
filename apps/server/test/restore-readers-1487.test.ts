import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, mock, type TestContext } from "node:test";
import { createRecord, migrationsDir, withActor } from "@hum/db";
import type { Pool } from "pg";
import { createAuthService } from "../src/auth.ts";
import { readEvents } from "../src/event-readers.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore, type RestoreInput } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, fixture, limits, server } from "./restore-fixture.ts";
import { seedQuiet } from "./restore-quiet.ts";
import { PASSWORD } from "./sync-harness.ts";

/** A later migration that registers a reader, as #1504's will. */
const READER_MIGRATION = "9999_reader.sql";
const NAMES = ["at_start", "automation_rules", "by_function", "by_migration"];

function addReaderMigration() {
  const { readdirSync, readFileSync } = fs;
  mock.method(fs, "readdirSync", (dir: string) =>
    dir === migrationsDir
      ? [...readdirSync(dir), READER_MIGRATION]
      : readdirSync(dir),
  );
  mock.method(fs, "readFileSync", (file: string, encoding: BufferEncoding) =>
    file === join(migrationsDir, READER_MIGRATION)
      ? "SELECT hum_add_event_reader('by_migration')"
      : readFileSync(file, encoding),
  );
}

async function readers(pool: Pool) {
  return (
    await pool.query<{ name: string; since: string }>(
      "SELECT name,created_at::text AS since FROM hum_event_reader ORDER BY name",
    )
  ).rows;
}
async function count(pool: Pool, table: "hum_event" | "hum_event_read") {
  return (await pool.query(`SELECT FROM ${table}`)).rowCount;
}

/** An empty install with Hum's own reader and three registered in the three ways. */
async function target(t: TestContext) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  await h.app.query("SELECT hum_add_event_reader('at_start')");
  await h.app.query(`DO $$ BEGIN INSERT INTO hum_event_reader(name) VALUES('by_function')
    ON CONFLICT DO NOTHING; END $$`);
  const registered = await readers(h.app);
  assert.deepEqual(
    registered.map((r) => r.name),
    NAMES,
  );
  return { ...h, client, registered };
}

/** History waits for no reader. The next event waits once for each. */
async function assertReadersGoOn(
  app: Pool,
  admin: string,
  registered: Awaited<ReturnType<typeof readers>>,
  events: number,
) {
  assert.deepEqual(await readers(app), registered);
  assert.equal(await count(app, "hum_event"), events);
  assert.equal(await count(app, "hum_event_read"), 0);
  const site = (await app.query("SELECT id FROM site LIMIT 1")).rows[0].id;
  const add = (name: string, quiet: boolean) =>
    withActor(app, admin, async (tx) => {
      if (quiet)
        await tx.client.query("SELECT set_config('hum.quiet','true',true)");
      return createRecord(tx, "location", { site_id: site, name });
    });
  await add("Quiet bay", true);
  assert.equal(await count(app, "hum_event"), events);
  assert.equal(await count(app, "hum_event_read"), 0);
  const { id } = await add("New bay", false);
  assert.deepEqual(
    (
      await app.query(
        "SELECT r.reader,e.record_id FROM hum_event_read r JOIN hum_event e ON e.id=r.event_id ORDER BY 1",
      )
    ).rows,
    NAMES.map((reader) => ({ reader, record_id: id })),
  );
  for (const name of NAMES) {
    const seen: string[] = [];
    await readEvents(app, name, async (_, e) => {
      seen.push(e.record_id);
    });
    assert.deepEqual(seen, [id], name);
  }
}

describe("event readers through a restore (#1487)", () => {
  let dir: string, args: Omit<RestoreInput, "client">, events: number;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-readers-"));
    const path = join(dir, "source.zip");
    const personId = await fixture(path, async (pool, admin, site, local) => {
      await seedQuiet(pool, admin, site, local);
      await pool.query("SELECT hum_add_event_reader('source_only')");
      await withActor(pool, admin, (tx) =>
        createRecord(tx, "location", { site_id: site, name: "Unread bay" }),
      );
      await pool.query(`INSERT INTO hum_event_read(event_id,reader,read_at)
        SELECT id,'source_only',now() FROM hum_event ON CONFLICT DO NOTHING`);
      events = (await count(pool, "hum_event")) ?? 0;
      assert.ok(events > 1);
    });
    addReaderMigration();
    server.migrations.push(READER_MIGRATION);
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok);
    args = {
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash: await hashPassword(PASSWORD) },
    };
  });
  after(async () => {
    mock.restoreAll();
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps this install's readers and replays nothing to them, for an older export and then its own", async (t) => {
    let { check } = args;
    let before = events;
    for (const round of [1, 2]) {
      const h = await target(t);
      assert.equal(
        check.manifest.hum.migrations.includes(READER_MIGRATION),
        round === 2,
      );
      const result = await loadRestore({ ...args, check, client: h.client });
      assert.ok(result.ok, JSON.stringify(result));
      await assertReadersGoOn(h.app, args.admin.personId, h.registered, before);
      check = await exported(
        h.app,
        args.admin.personId,
        join(dir, `${round}.zip`),
      );
      before += 1;
    }
  });

  it("leaves the readers as they were when a restore is refused or rolled back", async (t) => {
    const h = await target(t);
    const other = await h.app.connect();
    const waiting = await h.app.connect();
    try {
      for (const open of [
        "SELECT hum_add_event_reader('late')",
        "INSERT INTO hum_event_reader(name) VALUES('late') ON CONFLICT DO NOTHING",
      ]) {
        await other.query("BEGIN");
        await other.query(open);
        assert.deepEqual(await loadRestore({ ...args, client: h.client }), {
          ok: false,
          failure: { kind: "busy" },
        });
        await other.query("ROLLBACK");
      }
      await other.query("BEGIN; LOCK TABLE hum_event IN ROW EXCLUSIVE MODE");
      const registering = waiting.query(
        "BEGIN; SELECT hum_add_event_reader('late'); ROLLBACK",
      );
      assert.deepEqual(await loadRestore({ ...args, client: h.client }), {
        ok: false,
        failure: { kind: "busy" },
      });
      await other.query("ROLLBACK");
      await registering;
    } finally {
      other.release(true);
      waiting.release(true);
    }
    const stop = new Error("stopped before COMMIT");
    await assert.rejects(
      loadRestore({
        ...args,
        client: h.client,
        beforeCommit: async (c) => {
          assert.equal(
            (await c.query("SELECT FROM hum_event_reader")).rowCount,
            NAMES.length,
          );
          throw stop;
        },
      }),
      (error) => error === stop,
    );
    assert.deepEqual(await readers(h.app), h.registered);
    assert.ok((await setup(h.app)).ok);
    assert.deepEqual(await loadRestore({ ...args, client: h.client }), {
      ok: false,
      failure: { kind: "not_clean" },
    });
    assert.deepEqual(await readers(h.app), h.registered);
  });

  it("a reader registering while the restore commits is added, or told it wasn't", async (t) => {
    const h = await target(t);
    const names = ["at_start", "during"];
    const clients = await Promise.all(names.map(() => h.app.connect()));
    try {
      const ids = await Promise.all(
        clients.map(
          async (c) =>
            (await c.query("SELECT pg_backend_pid() AS id")).rows[0].id,
        ),
      );
      let settled: Promise<PromiseSettledResult<unknown>[]> | undefined;
      const result = await loadRestore({
        ...args,
        client: h.client,
        beforeCommit: async (c) => {
          settled = Promise.allSettled(
            clients.map((other, i) =>
              other.query("SELECT hum_add_event_reader($1)", [names[i]]),
            ),
          );
          for (let i = 0; i < 300; i++) {
            const { rowCount } = await c.query(
              "SELECT DISTINCT pid FROM pg_locks WHERE NOT granted AND pid=ANY($1)",
              [ids],
            );
            if (rowCount === names.length) return;
            await new Promise((r) => setTimeout(r, 10));
          }
          assert.fail("no registration waited");
        },
      });
      assert.ok(result.ok, JSON.stringify(result));
      const [, during] = (await settled) ?? [];
      const now = await readers(h.app);
      assert.deepEqual(
        now.filter((r) => r.name !== "during"),
        h.registered,
      );
      assert.equal(
        now.some((r) => r.name === "during"),
        during?.status === "fulfilled",
      );
    } finally {
      for (const c of clients) c.release(true);
    }
  });
});

function setup(pool: Pool) {
  return createAuthService({ pool }).setup({
    organisation: { name: "Mill", units: "metric" },
    admin: {
      name: "Ember West",
      email: "ember@example.test",
      password: PASSWORD,
    },
    site: {
      name: "Mill",
      code: "MILL",
      time_zone: "Europe/Berlin",
      currency: "EUR",
    },
    client: "phone",
    device_id: randomUUID(),
  });
}
