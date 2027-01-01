import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, setAuditContext, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// 0264 on a Hum that already has findings (#1703). Sample: Dallas Plant 02, an
// inspection with an abnormal pressure and a failed guard, both answered.

const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";

it("adds rechecks beside findings recorded before it, and changes none of them", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-recheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (file < "0264_")
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  const older = await freshDatabase(dir);
  t.after(older.close);
  const { pool } = older;

  const made = await withActor(pool, SETUP, async (tx) => {
    await setAuditContext(tx, { role: { role: "Planner", company: false } });
    const org = await createRecord(tx, "organisation", {
      name: "Example Foods Ltd",
    });
    await createRecord(tx, "person", {
      id: DANA,
      organisation_id: org.id,
      name: "Dana Reyes",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Dallas Plant 02",
      code: "DAL",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const order = async (title: string) =>
      (
        await createRecord(tx, "work_order", {
          site_id: site.id,
          location_id: line.id,
          title,
          work_type: "inspection",
          status: "approved",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
        })
      ).id as string;
    const inspection = await order("Inspect Line 3 pump");
    const repair = await order("Reseat relief valve");
    const step = async (position: number, more: Record<string, unknown>) =>
      (
        await createRecord(tx, "checklist_step", {
          site_id: site.id,
          work_order_id: inspection,
          position,
          required: true,
          ...more,
        })
      ).id as string;
    return {
      site: site.id as string,
      inspection,
      repair,
      pressure: await step(1, {
        kind: "reading",
        title: "Discharge pressure",
        reading_max: 6,
      }),
      guard: await step(2, { kind: "pass_fail", title: "Guard" }),
    };
  });
  const [high, failed] = [randomUUID(), randomUUID()];
  await withActor(pool, DANA, async ({ client }) => {
    await client.query(
      `INSERT INTO checklist_result (id, site_id, work_order_id, step_id, reading, outcome, recorded_at)
       VALUES ($1, $3, $4, $5, 7.4, NULL, now()), ($2, $3, $4, $6, NULL, 'fail', now())`,
      [high, failed, made.site, made.inspection, made.pressure, made.guard],
    );
    await client.query(
      `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id, step_id, kind,
         linked_work_order_id, reason, decided_at)
       VALUES ($1, $2, $3, $4, 'link', $7, NULL, now()), ($1, $2, $5, $6, 'no_action', NULL, 'Cleaned', now())`,
      [
        made.site,
        made.inspection,
        high,
        made.pressure,
        failed,
        made.guard,
        made.repair,
      ],
    );
  });
  // The repair was finished before the upgrade too.
  const client = await pool.connect();
  try {
    await client.query("SET session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, false)", [DANA]);
    await client.query(
      "UPDATE work_order SET status = 'complete' WHERE id = $1",
      [made.repair],
    );
    await client.query(
      `INSERT INTO work_order_event (site_id, work_order_id, kind, from_status, to_status, actor_name)
       VALUES ($1, $2, 'moved', 'in_progress', 'complete', 'Dana Reyes')`,
      [made.site, made.repair],
    );
  } finally {
    await client.query("RESET session_replication_role; RESET hum.actor");
    client.release();
  }

  const stored = async () =>
    Promise.all(
      ["checklist_result", "checklist_finding_response", "work_order"].map(
        async (table) =>
          (await pool.query(`SELECT * FROM ${table} ORDER BY id`)).rows,
      ),
    );
  const before = await stored();
  const standing = async (step: string) =>
    (
      await pool.query(
        `SELECT hum_checklist_finding_work($1) AS work,
                hum_checklist_finding_decision($1) AS decision`,
        [step],
      )
    ).rows[0];
  const stood = [await standing(made.pressure), await standing(made.guard)];
  assert.ok(stood[0].work && stood[1].decision);

  assert.deepEqual(await migrate(pool), ["0264_checklist_recheck.sql"]);
  assert.deepEqual(await migrate(pool), []);
  assert.deepEqual(await stored(), before);
  assert.deepEqual(
    [await standing(made.pressure), await standing(made.guard)],
    stood,
  );
  const settled = async () =>
    (
      await pool.query("SELECT hum_checklist_finding_settled_by($1) AS id", [
        made.pressure,
      ])
    ).rows[0].id;
  assert.equal(await settled(), null, "finished work alone settles nothing");

  const id = randomUUID();
  await withActor(pool, DANA, async (tx) => {
    await setAuditContext(tx, { role: { role: "Technician", company: false } });
    await tx.client.query(
      `INSERT INTO checklist_finding_recheck (id, site_id, work_order_id, result_id, step_id, kind, reading, recorded_at)
       VALUES ($1, $2, $3, $4, $5, 'reading', 4, clock_timestamp())`,
      [id, made.site, made.inspection, high, made.guard],
    );
  });
  assert.equal(await settled(), id);
  assert.deepEqual(await stored(), before);
  const { rows } = await pool.query(
    "SELECT step_id, recorded_by_name FROM checklist_finding_recheck",
  );
  assert.deepEqual(rows, [
    { step_id: made.pressure, recorded_by_name: "Dana Reyes" },
  ]);
});
