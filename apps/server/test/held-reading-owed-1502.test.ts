import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  setAuditContext,
  withActor,
} from "@hum/db";
import type { Pool } from "pg";
import { createAuthService } from "../src/auth.ts";
import { emitEvent } from "../src/events.ts";
import {
  parseMeterReading,
  recordMeterReading,
  settleLateReading,
} from "../src/meters.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPeopleService } from "../src/people.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { startSyncHarness } from "./sync-harness.ts";

/**
 * Whether an accepted reading still has to be told of as recorded (#1502, Event
 * rule 2) once events are pruned after 90 days, and through an export. A
 * reading held by an older Hum can't say, so it is never told of again.
 */

const RECORDED = "meter_reading_recorded";
const FLAGGED = "meter_reading_flagged";
const CONFIRMED = "meter_reading_confirmed";
const VOIDED = "meter_reading_voided";
const OWED = "0232_meter_reading_recorded_owed.sql";
const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-held-owed-"));
  server.migrations = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"));
});
after(() => rm(dir, { recursive: true, force: true }));

const kinds = async (pool: Pool, reading: string) =>
  (
    await pool.query<{ kind: string }>(
      `SELECT kind FROM hum_event WHERE record_id = $1
       ORDER BY created_at, kind = $2 DESC, kind`,
      [reading, RECORDED],
    )
  ).rows.map((event) => event.kind);
const prune = async (pool: Pool) =>
  (await pool.query("SELECT events FROM hum_prune_notifications()")).rows[0]
    .events as number;

/** A plant with a meter that read 100, and a contractor guest on a preventive work order for it. */
async function plant(t: TestContext, migrationDirectory?: string) {
  const h = await startSyncHarness({ migrationDirectory });
  t.after(() => h.close());
  const site = (await h.createSite("Sample Dial Works", [])).id;
  const invited = await createPeopleService({
    pool: h.appPool,
    auth: createAuthService({ pool: h.appPool }),
  }).inviteGuest(h.admin, site, {
    name: "Sample Guest",
    email: "sample.guest@example.test",
    ends_on: "2099-01-01",
  });
  assert.ok(!("error" in invited), JSON.stringify(invited));
  const guest = invited.guest.id;
  const ids = await withActor(h.pool, h.admin, async (tx) => {
    const make = async (table: string, values: Record<string, unknown>) =>
      (await createRecord(tx, table, { site_id: site, ...values }))
        .id as string;
    const location_id = await make("location", { name: "Hall" });
    const asset_id = await make("asset", { name: "Sample Press", location_id });
    const meter = await make("meter", {
      asset_id,
      name: "Cycles",
      kind: "counter",
      unit: "cycles",
    });
    await make("meter_reading", {
      id: randomUUID(),
      meter_id: meter,
      value: 100,
      source: "typed",
      recorded_at: ago(200 * DAY),
    });
    const order = await make("work_order", {
      asset_id,
      title: "Read the dial",
      work_type: "preventive",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
      assignee_ids: JSON.stringify([guest]),
    });
    return { meter, order };
  });
  return { h, site, guest, ...ids };
}
type Plant = Awaited<ReturnType<typeof plant>>;

/** Holds a reading as Hum does now, in the transaction that `quiet` says. */
async function hold(p: Plant, value: number, quiet = false) {
  const id = randomUUID();
  const input = parseMeterReading(
    id,
    { meter_id: p.meter, work_order_id: p.order, value, source: "typed" },
    ago(DAY),
  );
  assert.ok(input);
  const saved = await withActor(p.h.appPool, p.guest, async (tx) => {
    await setAuditContext(tx, quiet ? { quiet } : {});
    return recordMeterReading(tx, p.site, input, true);
  });
  assert.deepEqual(saved, { id, created: true, flag: null });
  return id;
}

/** Holds a reading as a Hum from before 0229 did: it told of it then, unless the change was quiet. */
async function holdAsBefore(p: Plant, value: number, at: Date, quiet = false) {
  const id = randomUUID();
  await withActor(p.h.appPool, p.guest, async (tx) => {
    await setAuditContext(tx, quiet ? { quiet } : {});
    await tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, work_order_id, value, source, recorded_at, held, created_at)
       VALUES ($1, $2, $3, $4, $5, 'typed', $6, true, $6)`,
      [id, p.site, p.meter, p.order, value, at],
    );
    await emitEvent(tx, { kind: RECORDED, siteId: p.site, recordId: id, at });
  });
  return id;
}

/** Accepts or rejects as the review's end does; again, and from two servers at once, changes nothing more. */
async function settle(
  pool: Pool,
  by: string,
  site: string,
  id: string,
  reason: string | null = null,
) {
  const once = () =>
    withActor(pool, by, async (tx) => {
      await setAuditContext(tx, {});
      return settleLateReading(tx, site, id, reason);
    });
  assert.deepEqual(await Promise.all([once(), once()]), [true, true]);
  assert.equal(await once(), true);
}

/** The ordinary export of a Hum, restored into an empty one. */
async function restored(t: TestContext, pool: Pool, admin: string) {
  const check = await exported(pool, admin, join(dir, `${randomUUID()}.zip`));
  const to = await restoreDatabase();
  const client = await to.owner.connect();
  t.after(async () => {
    client.release();
    await to.close();
  });
  const result = await loadRestore({
    client,
    check,
    admin: {
      personId: admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
    restoreId: randomUUID(),
  });
  assert.ok(result.ok, JSON.stringify(result));
  return to;
}

test("a reading an older Hum held is confirmed when accepted, and never told of as recorded again", async (t) => {
  const older = join(dir, "older");
  fs.mkdirSync(older);
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== OWED)
      fs.copyFileSync(join(migrationsDir, file), join(older, file));
  const p = await plant(t, older);
  const was = {
    told: await holdAsBefore(p, 110, ago(2 * DAY)),
    pruned: await holdAsBefore(p, 111, ago(100 * DAY)),
    flagged: await holdAsBefore(p, 40, ago(99 * DAY)),
    refused: await holdAsBefore(p, 112, ago(98 * DAY)),
    quiet: await holdAsBefore(p, 113, ago(1 * DAY), true),
  };
  assert.deepEqual(await kinds(p.h.pool, was.pruned), [RECORDED]);
  assert.equal(await prune(p.h.pool), 3);
  assert.deepEqual(await kinds(p.h.pool, was.told), [RECORDED]);
  for (const id of [was.pruned, was.flagged, was.refused, was.quiet])
    assert.deepEqual(await kinds(p.h.pool, id), []);

  const facts = async (pool: Pool) =>
    (
      await pool.query(
        `SELECT to_jsonb(r) - 'recorded_owed' - 'sync_txid' AS row FROM meter_reading r ORDER BY id`,
      )
    ).rows;
  const before = await facts(p.h.pool);
  const elsewhere = await restored(t, p.h.pool, p.h.admin);
  await migrate(p.h.pool);

  for (const [where, owner, app] of [
    ["upgraded", p.h.pool, p.h.appPool],
    ["restored", elsewhere.owner, elsewhere.app],
  ] as const) {
    assert.deepEqual(await facts(owner), before, where);
    const { refused, ...accepted } = was;
    for (const id of Object.values(accepted))
      await settle(app, p.h.admin, p.site, id);
    await settle(app, p.h.admin, p.site, refused, "Wrong dial");
    const told = Object.fromEntries(
      await Promise.all(
        Object.entries(was).map(async ([name, id]) => [
          name,
          await kinds(owner, id),
        ]),
      ),
    );
    assert.deepEqual(
      told,
      {
        told: [RECORDED, CONFIRMED],
        // Hum can't tell these two apart, so neither is told of as recorded.
        pruned: [CONFIRMED],
        quiet: [CONFIRMED],
        flagged: [FLAGGED],
        refused: [VOIDED],
      },
      where,
    );
  }
});

test("a reading Hum holds now is told of as recorded once when accepted, also after the prune and two restores", async (t) => {
  const p = await plant(t);
  const was = {
    taken: await hold(p, 110),
    flagged: await hold(p, 40),
    refused: await hold(p, 111),
    quiet: await hold(p, 112, true),
    done: await hold(p, 113),
  };
  await settle(p.h.appPool, p.h.admin, p.site, was.done);
  assert.deepEqual(await kinds(p.h.pool, was.done), [RECORDED, CONFIRMED]);
  await prune(p.h.pool);

  const first = await restored(t, p.h.pool, p.h.admin);
  const second = await restored(t, first.owner, p.h.admin);
  await prune(second.owner);
  for (const id of [was.taken, was.flagged, was.refused, was.quiet])
    assert.deepEqual(await kinds(second.owner, id), []);
  const { refused, ...accepted } = was;
  for (const id of Object.values(accepted))
    await settle(second.app, p.h.admin, p.site, id);
  await settle(second.app, p.h.admin, p.site, refused, "Wrong dial");
  assert.deepEqual(await kinds(second.owner, was.taken), [RECORDED, CONFIRMED]);
  assert.deepEqual(await kinds(second.owner, was.flagged), [RECORDED, FLAGGED]);
  assert.deepEqual(await kinds(second.owner, was.refused), [VOIDED]);
  assert.deepEqual(await kinds(second.owner, was.quiet), [CONFIRMED]);
  assert.deepEqual(await kinds(second.owner, was.done), [RECORDED, CONFIRMED]);
  const { rows } = await second.owner.query(
    `SELECT changes -> 0 -> 'fields' AS fields FROM hum_event
     WHERE record_id = $1 AND kind = $2`,
    [was.taken, RECORDED],
  );
  assert.deepEqual(rows[0].fields.value, { before: null, after: 110 });
  for (const kept of ["held", "recorded_owed"])
    assert.ok(!(kept in rows[0].fields), kept);
});
