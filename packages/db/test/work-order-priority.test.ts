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

const PLANNER = "person:pat-planner";
const PRIORITY_MIGRATION = "0023_work_order_priority.sql";

interface WorkOrder extends RecordFields {
  status: string;
  urgency: string;
  priority: number;
  priority_overridden: boolean;
  target_from: Date;
  finish_by: Date;
}

const answers = (s: number, p: number, q: number, r: number) =>
  JSON.stringify({ safety: s, production: p, quality: q, repairCost: r });

const table = {
  emergency: { A: 1, B: 1, C: 1, D: 1 },
  high: { A: 1, B: 2, C: 2, D: 3 },
  normal: { A: 2, B: 3, C: 3, D: 4 },
  low: { A: 3, B: 4, C: 4, D: 4 },
};
const targets = { 1: 240, 2: 1440, 3: 10080, 4: 43200 };
const HOUR = 3_600_000;

async function place(tx: ActorTx, name: string) {
  const org = await createRecord<Organisation>(tx, "organisation", {
    name: `${name} Works`,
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
    name: "Hall 1",
  });
  return { site, hall };
}

async function setReason(tx: ActorTx, reason: string) {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

describe("work order priority in the database (#156)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("0022 gives work made before it Normal urgency and the default table's priority from its asset now", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_priority`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      // The migrations before it: later ones build on what it adds (#158
      // replaces the event constraints it names).
      const later = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql") && f > PRIORITY_MIGRATION)
        .sort();
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file < PRIORITY_MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const made = await withActor(old, PLANNER, async (tx) => {
        const { site, hall } = await place(tx, "Older");
        const org = (
          await tx.client.query(
            "SELECT organisation_id FROM site WHERE id = $1",
            [site.id],
          )
        ).rows[0].organisation_id;
        const type = await createRecord<RecordFields>(tx, "asset_type", {
          organisation_id: org,
          name: "Old press",
          defaults: answers(5, 2, 1, 1),
        });
        const press = await createRecord<RecordFields>(tx, "asset", {
          site_id: site.id,
          location_id: hall.id,
          asset_type_id: type.id,
          name: "Press P-1",
        });
        const loose = await createRecord<RecordFields>(tx, "asset", {
          site_id: site.id,
          location_id: hall.id,
          name: "Loose pump",
        });
        const order = (assetId: string | null) =>
          createRecord<WorkOrder>(tx, "work_order", {
            site_id: site.id,
            asset_id: assetId,
            location_id: hall.id,
            title: "Check guard",
            work_type: "corrective",
            status: "approved",
          });
        const onPress = await order(press.id);
        const unscored = await order(loose.id);
        const onHall = await order(null);
        await setReason(tx, "Not needed");
        await updateRecord(tx, "work_order", onHall.id, {
          status: "cancelled",
        });
        return { onPress, unscored, onHall };
      });

      assert.deepEqual(await migrate(old), [PRIORITY_MIGRATION, ...later]);
      const read = async (id: string) =>
        (
          await old.query<WorkOrder>("SELECT * FROM work_order WHERE id = $1", [
            id,
          ])
        ).rows[0] as WorkOrder;
      const expect = [
        [made.onPress, 2, 24],
        [made.unscored, 3, 7 * 24],
        [made.onHall, 3, 7 * 24],
      ] as const;
      for (const [before, priority, hours] of expect) {
        const row = await read(before.id);
        assert.equal(row.urgency, "normal");
        assert.equal(row.priority, priority);
        assert.equal(row.priority_overridden, false);
        assert.equal(row.target_from.getTime(), before.created_at.getTime());
        assert.equal(
          row.finish_by.getTime() - row.target_from.getTime(),
          hours * HOUR,
        );
      }
      assert.equal((await read(made.onHall.id)).status, "cancelled");
      const by = await old.query<{ created_by: string }>(
        `SELECT created_by FROM audit_entry WHERE record_id = $1
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [made.onPress.id],
      );
      assert.equal(by.rows[0]?.created_by, "system:migration");
      const events = await old.query(
        "SELECT kind FROM work_order_event WHERE kind = 'priority_changed'",
      );
      assert.equal(events.rowCount, 0);
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await dropDatabase(pool, name);
    }
  });

  it("keeps one whole table and four whole-hour targets per site", async () => {
    await withActor(pool, PLANNER, async (tx) => {
      const { site } = await place(tx, "Settings");
      await createRecord(tx, "site_priority_setting", {
        site_id: site.id,
        priority_table: JSON.stringify(table),
        targets: JSON.stringify({ ...targets, 1: 360 }),
      });
    });
    const bad: Array<[object, object]> = [
      [{ ...table, low: { A: 3, B: 4, C: 4 } }, targets],
      [{ ...table, low: { A: 3, B: 4, C: 4, D: 5 } }, targets],
      [
        { emergency: table.emergency, high: table.high, normal: table.normal },
        targets,
      ],
      [table, { ...targets, 4: 90 }],
      [table, { ...targets, 4: 0 }],
      [table, { 1: 240, 2: 1440, 3: 10080 }],
      [table, { ...targets, 4: 366 * 1440 }],
    ];
    for (const [t, g] of bad)
      await assert.rejects(
        withActor(pool, PLANNER, async (tx) => {
          const { site } = await place(tx, "Broken");
          await createRecord(tx, "site_priority_setting", {
            site_id: site.id,
            priority_table: JSON.stringify(t),
            targets: JSON.stringify(g),
          });
        }),
        /check constraint/,
        JSON.stringify([t, g]),
      );
  });

  it("records a priority change with its reason, marks it overridden and locks it with the work order", async () => {
    const { id } = await withActor(pool, PLANNER, async (tx) => {
      const { site, hall } = await place(tx, "Override");
      return createRecord<WorkOrder>(tx, "work_order", {
        site_id: site.id,
        location_id: hall.id,
        title: "Replace belt",
        work_type: "corrective",
        status: "approved",
        urgency: "high",
        priority: 2,
        target_from: new Date("2026-12-03T06:00:00Z"),
        finish_by: new Date("2026-12-04T06:00:00Z"),
      });
    });
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        updateRecord(tx, "work_order", id, { priority: 1 }),
      ),
      /work_order_reason_required/,
    );
    await assert.rejects(
      withActor(pool, PLANNER, (tx) =>
        updateRecord(tx, "work_order", id, { urgency: "low" }),
      ),
      /work_order_kept/,
    );
    const changed = await withActor(pool, PLANNER, async (tx) => {
      await setReason(tx, "Line 3 is down");
      return updateRecord<WorkOrder>(tx, "work_order", id, {
        priority: 1,
        finish_by: new Date("2026-12-03T10:00:00Z"),
      });
    });
    assert.equal(changed.priority_overridden, true);
    const events = await pool.query(
      `SELECT kind, from_status, to_status, from_priority, to_priority, reason
       FROM work_order_event WHERE work_order_id = $1 ORDER BY created_at`,
      [id],
    );
    assert.deepEqual(events.rows, [
      {
        kind: "created",
        from_status: null,
        to_status: "approved",
        from_priority: null,
        to_priority: 2,
        reason: null,
      },
      {
        kind: "priority_changed",
        from_status: null,
        to_status: null,
        from_priority: 2,
        to_priority: 1,
        reason: "Line 3 is down",
      },
    ]);
    await withActor(pool, PLANNER, async (tx) => {
      await setReason(tx, "Duplicate");
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
    });
    await assert.rejects(
      withActor(pool, PLANNER, async (tx) => {
        await setReason(tx, "Too late");
        await updateRecord(tx, "work_order", id, { priority: 3 });
      }),
      /work_order_locked/,
    );
  });
});
