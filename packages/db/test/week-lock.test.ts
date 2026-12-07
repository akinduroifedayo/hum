import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

// Locked weeks (#175; WO rules 17 and 18). Sample: Northfield Foods.

const PLANNER = "person:priya-planner";
const SUPERVISOR = "person:sam-supervisor";
const EVENTS_MIGRATION = "0039_week_events.sql";

interface Week extends RecordFields {
  locked: boolean;
  baseline_id: string;
  locked_at: Date;
  unlocked_at: Date | null;
  unlock_reason: string | null;
}

interface WeekEvent {
  kind: string;
  baseline_id: string;
  reason: string | null;
  actor_name: string;
  created_at: Date;
  created_by: string;
}

interface Change {
  week_start: string;
  from_day: string | null;
  to_day: string | null;
  reason: string | null;
}

async function place(tx: ActorTx, name: string) {
  const org = await createRecord<Organisation>(tx, "organisation", {
    name: "Northfield Foods",
  });
  const site = await createRecord<Site>(tx, "site", {
    organisation_id: org.id,
    name,
    code: name.slice(0, 3).toUpperCase(),
    time_zone: "UTC",
    currency: "USD",
  });
  const hall = await createRecord<RecordFields>(tx, "location", {
    site_id: site.id,
    name: "Packaging Hall",
  });
  const shift = await createRecord<RecordFields>(tx, "site_shift", {
    site_id: site.id,
    name: "Every day",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2026-01-01",
  });
  return { site: site.id, hall: hall.id, shift: shift.id };
}

type Place = Awaited<ReturnType<typeof place>>;

function order(tx: ActorTx, at: Place, title: string, day: string | null) {
  return createRecord<RecordFields>(tx, "work_order", {
    site_id: at.site,
    location_id: at.hall,
    title,
    work_type: "corrective",
    status: "approved",
    urgency: "normal",
    priority: 3,
    target_from: new Date(),
    finish_by: new Date(Date.now() + 7 * 86_400_000),
    estimated_hours: 2.5,
    scheduled_day: day,
    scheduled_shift_id: day ? at.shift : null,
  });
}

/** Locks a week the way the server does: a new baseline, then the week row. */
async function lock(tx: ActorTx, siteId: string, weekStart: string) {
  const baseline = await tx.client.query<{ id: string }>(
    "INSERT INTO planner_week_baseline (site_id, week_start) VALUES ($1, $2) RETURNING id",
    [siteId, weekStart],
  );
  const id = baseline.rows[0]?.id;
  const found = await tx.client.query<{ id: string }>(
    "SELECT id FROM planner_week WHERE site_id = $1 AND week_start = $2",
    [siteId, weekStart],
  );
  const row = found.rows[0];
  return row
    ? updateRecord<Week>(tx, "planner_week", row.id, {
        locked: true,
        baseline_id: id,
      })
    : createRecord<Week>(tx, "planner_week", {
        site_id: siteId,
        week_start: weekStart,
        locked: true,
        baseline_id: id,
      });
}

function unlock(tx: ActorTx, week: Week, reason: string) {
  return updateRecord<Week>(tx, "planner_week", week.id, {
    locked: false,
    unlock_reason: reason,
  });
}

async function eventsOf(db: pg.Pool, siteId: string): Promise<WeekEvent[]> {
  return (
    await db.query<WeekEvent>(
      `SELECT kind, baseline_id, reason, actor_name, created_at, created_by
       FROM planner_week_event WHERE site_id = $1 ORDER BY created_at`,
      [siteId],
    )
  ).rows;
}

async function moveTo(
  pool: pg.Pool,
  id: string,
  day: string,
  reason?: string,
): Promise<void> {
  await withActor(pool, PLANNER, async (tx) => {
    if (reason)
      await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
        reason,
      ]);
    await updateRecord(tx, "work_order", id, { scheduled_day: day });
  });
}

describe("locked weeks in the database (#175)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  const changes = async (orderId: string) =>
    (
      await pool.query<Change>(
        `SELECT week_start::text, from_day::text, to_day::text, reason
         FROM planner_week_change WHERE work_order_id = $1
         ORDER BY created_at, week_start`,
        [orderId],
      )
    ).rows;

  it("keeps a baseline of the week's work as it was, never changed, and a relock makes a second one", async () => {
    const at = await withActor(pool, PLANNER, (tx) =>
      place(tx, "Dallas Plant 02"),
    );
    const { belt, cancelled } = await withActor(pool, PLANNER, async (tx) => {
      const belt = await order(tx, at, "Replace drive belt", "2026-12-08");
      await order(tx, at, "Grease conveyor rollers", "2026-12-15");
      await order(tx, at, "Inspect guard", null);
      const cancelled = await order(tx, at, "Retired line check", "2026-12-09");
      return { belt, cancelled };
    });
    await withActor(pool, PLANNER, async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Line sold', true)",
      );
      await updateRecord(tx, "work_order", cancelled.id, {
        status: "cancelled",
      });
    });
    const first = await withActor(pool, PLANNER, (tx) =>
      lock(tx, at.site, "2026-12-07"),
    );
    const baseline = async (id: string) =>
      (
        await pool.query<{
          entries: Array<Record<string, unknown>>;
          locked_by_name: string;
        }>(
          "SELECT entries, locked_by_name FROM planner_week_baseline WHERE id = $1",
          [id],
        )
      ).rows[0];
    const was = await baseline(first.baseline_id);
    assert.deepEqual(
      was?.entries.map((e) => [e.work_order_id, e.title, e.day, e.hours]),
      [[belt.id, "Replace drive belt", "2026-12-08", 2.5]],
    );
    assert.equal(was?.locked_by_name, PLANNER);

    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        tx.client.query(
          "UPDATE planner_week_baseline SET entries = '[]' WHERE id = $1",
          [first.baseline_id],
        ),
      ),
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        tx.client.query("DELETE FROM planner_week_baseline WHERE id = $1", [
          first.baseline_id,
        ]),
      ),
    );

    await moveTo(pool, belt.id, "2026-12-16", "Parts late");
    const unlocked = await withActor(pool, PLANNER, async (tx) => {
      const row = await tx.client.query<{ id: string }>(
        "SELECT id FROM planner_week WHERE site_id = $1",
        [at.site],
      );
      return updateRecord<Week>(tx, "planner_week", row.rows[0]?.id ?? "", {
        locked: false,
        unlock_reason: "Shutdown moved",
      });
    });
    assert.equal(unlocked.baseline_id, first.baseline_id);
    const second = await withActor(pool, PLANNER, (tx) =>
      lock(tx, at.site, "2026-12-07"),
    );
    assert.notEqual(second.baseline_id, first.baseline_id);
    assert.equal(second.unlock_reason, null);
    assert.deepEqual((await baseline(second.baseline_id))?.entries, []);
    assert.equal((await baseline(first.baseline_id))?.entries.length, 1);
  });

  it("needs a reason to unlock, starts a week locked and never takes another week's baseline", async () => {
    const { site } = await withActor(pool, PLANNER, (tx) =>
      place(tx, "Memphis Plant 01"),
    );
    const week = await withActor(pool, PLANNER, (tx) =>
      lock(tx, site, "2026-12-07"),
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        updateRecord(tx, "planner_week", week.id, { locked: false }),
      ),
      /planner_week_unlock/,
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        createRecord(tx, "planner_week", {
          site_id: site,
          week_start: "2026-12-14",
          locked: false,
          baseline_id: week.baseline_id,
        }),
      ),
      /planner_week_starts_locked/,
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        createRecord(tx, "planner_week", {
          site_id: site,
          week_start: "2026-12-14",
          locked: true,
          baseline_id: week.baseline_id,
        }),
      ),
      /planner_week_baseline_invalid/,
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        tx.client.query(
          "INSERT INTO planner_week_baseline (site_id, week_start) VALUES ($1, '2026-12-08')",
          [site],
        ),
      ),
      /check constraint/,
    );
  });

  it("records a plan change in a locked week with its reason, none in an unlocked week, and one per locked week a move crosses", async () => {
    const at = await withActor(pool, PLANNER, (tx) =>
      place(tx, "Omaha Plant 03"),
    );
    const { site } = at;
    const { pump, fan } = await withActor(pool, PLANNER, async (tx) => ({
      pump: await order(tx, at, "Reseal pump P-12", "2026-12-08"),
      fan: await order(tx, at, "Balance fan F-3", "2026-12-22"),
    }));

    await moveTo(pool, pump.id, "2026-12-09");
    assert.deepEqual(await changes(pump.id), []);

    await withActor(pool, PLANNER, async (tx) => {
      await lock(tx, site, "2026-12-07");
      await lock(tx, site, "2026-12-14");
    });
    await moveTo(pool, pump.id, "2026-12-10", "Crew short on Wednesday");
    assert.deepEqual(await changes(pump.id), [
      {
        week_start: "2026-12-07",
        from_day: "2026-12-09",
        to_day: "2026-12-10",
        reason: "Crew short on Wednesday",
      },
    ]);

    await moveTo(pool, pump.id, "2026-12-15");
    const crossed = (await changes(pump.id)).slice(1);
    assert.deepEqual(
      crossed.map((c) => [c.week_start, c.from_day, c.to_day, c.reason]),
      [
        ["2026-12-07", "2026-12-10", "2026-12-15", null],
        ["2026-12-14", "2026-12-10", "2026-12-15", null],
      ],
    );

    await moveTo(pool, fan.id, "2026-12-23", "Fits better");
    assert.deepEqual(await changes(fan.id), []);

    await withActor(pool, PLANNER, (tx) =>
      updateRecord(tx, "work_order", pump.id, { title: "Reseal pump P-12A" }),
    );
    assert.equal((await changes(pump.id)).length, 3);
  });
});

describe("lock and unlock events in the database (#175)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("keeps each lock and unlock with its reason, who and when, through a relock, and never changes one", async () => {
    const { site } = await withActor(pool, PLANNER, (tx) =>
      place(tx, "Tulsa Plant 04"),
    );
    const first = await withActor(pool, PLANNER, (tx) =>
      lock(tx, site, "2026-12-07"),
    );
    await assert.rejects(
      withActor(pool, SUPERVISOR, (tx) =>
        updateRecord(tx, "planner_week", first.id, { locked: false }),
      ),
      /planner_week_unlock/,
    );
    const unlocked = await withActor(pool, SUPERVISOR, (tx) =>
      unlock(tx, first, "Shutdown moved"),
    );
    const second = await withActor(pool, PLANNER, (tx) =>
      lock(tx, site, "2026-12-07"),
    );
    assert.equal(second.unlock_reason, null);

    const events = await eventsOf(pool, site);
    assert.deepEqual(
      events.map((e) => [e.kind, e.baseline_id, e.reason, e.actor_name]),
      [
        ["locked", first.baseline_id, null, PLANNER],
        ["unlocked", first.baseline_id, "Shutdown moved", SUPERVISOR],
        ["locked", second.baseline_id, null, PLANNER],
      ],
    );
    assert.deepEqual(
      events.map((e) => e.created_at.getTime()),
      [first.locked_at, unlocked.unlocked_at, second.locked_at].map((d) =>
        d?.getTime(),
      ),
    );
    assert.deepEqual(
      events.map((e) => e.created_by),
      [PLANNER, SUPERVISOR, PLANNER],
    );

    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        tx.client.query(
          "UPDATE planner_week_event SET reason = 'Edited' WHERE site_id = $1",
          [site],
        ),
      ),
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        tx.client.query("DELETE FROM planner_week_event WHERE site_id = $1", [
          site,
        ]),
      ),
    );
    assert.deepEqual(await eventsOf(pool, site), events);
  });

  it("0039 gives weeks locked before it one lock per baseline and the unlock of a week unlocked now", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_events`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file < EVENTS_MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const { site } = await withActor(old, PLANNER, (tx) =>
        place(tx, "Older Plant"),
      );
      const first = await withActor(old, PLANNER, (tx) =>
        lock(tx, site, "2026-12-07"),
      );
      await withActor(old, SUPERVISOR, (tx) =>
        unlock(tx, first, "Overwritten by the relock"),
      );
      const second = await withActor(old, PLANNER, (tx) =>
        lock(tx, site, "2026-12-07"),
      );
      const now = await withActor(old, SUPERVISOR, (tx) =>
        unlock(tx, second, "Shutdown moved"),
      );
      const kept = await withActor(old, PLANNER, (tx) =>
        lock(tx, site, "2026-12-14"),
      );
      const made = (
        await old.query<{ id: string; created_at: Date }>(
          "SELECT id, created_at FROM planner_week_baseline WHERE site_id = $1",
          [site],
        )
      ).rows;
      const madeAt = (id: string) =>
        made.find((b) => b.id === id)?.created_at.getTime();

      const applied = await migrate(old);
      assert.equal(applied[0], EVENTS_MIGRATION);
      const events = await eventsOf(old, site);
      assert.deepEqual(
        events.map((e) => [
          e.kind,
          e.baseline_id,
          e.reason,
          e.actor_name,
          e.created_at.getTime(),
          e.created_by,
        ]),
        [
          [
            "locked",
            first.baseline_id,
            null,
            PLANNER,
            madeAt(first.baseline_id),
            "system:migration",
          ],
          [
            "locked",
            second.baseline_id,
            null,
            PLANNER,
            madeAt(second.baseline_id),
            "system:migration",
          ],
          [
            "unlocked",
            second.baseline_id,
            "Shutdown moved",
            SUPERVISOR,
            now.unlocked_at?.getTime(),
            "system:migration",
          ],
          [
            "locked",
            kept.baseline_id,
            null,
            PLANNER,
            madeAt(kept.baseline_id),
            "system:migration",
          ],
        ],
      );
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await dropDatabase(pool, name);
    }
  });
});
