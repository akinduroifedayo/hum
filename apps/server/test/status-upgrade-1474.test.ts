import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { createRecord, migrate, migrationsDir, withActor } from "@hum/db";
import { programComments } from "./program-comments.ts";
import { startSyncHarness } from "./sync-harness.ts";

const comments = "0173_work_order_comments_from_keys.sql";
const moves = "0209_work_order_status_from_keys.sql";

it("upgrades a reading installation through comments and status without losing grants or edits (#1474)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-status-"));
  const include = (file: string) =>
    fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  // Up to 0197, whose columns today's server reads of any work order.
  for (const file of fs.readdirSync(migrationsDir))
    if (
      file.endsWith(".sql") &&
      file <= "0197_work_order_approval_answers.sql" &&
      file !== comments
    )
      include(file);
  // Every read of a work order now looks for one an import's undo kept (#1489).
  include("0226_work_order_import.sql");
  include("0227_work_order_import_undo.sql");
  // Every request reads who may record a stop (#1734).
  include("0258_stop_without_work_order.sql");
  // Today's server reads and writes the fixed-reading scope on agent keys (#1802).
  include("0269_fixed_reading_approval.sql");

  const time = { now: Date.now() };
  const h = await startSyncHarness({
    migrationDirectory: dir,
    now: () => time.now,
  });
  t.after(() => h.close());
  const { pool } = h;
  const { id: site_id, organisation_id } = await h.createSite("North Hall", []);
  const { agent_id, agent_key_id, asset_id, meter_id } = await withActor(
    pool,
    h.admin,
    async (tx) => {
      const { id: agent_id } = await createRecord(tx, "person", {
        organisation_id,
        name: "Meter Watch",
      });
      await createRecord(tx, "agent", { id: agent_id, organisation_id });
      const { id: agent_key_id } = await createRecord(tx, "agent_key", {
        organisation_id,
        agent_id,
        key_hash: "a".repeat(64),
        last_four: "X9q2",
      });
      const { id: location_id } = await createRecord(tx, "location", {
        site_id,
        name: "Bay",
      });
      const { id: asset_id } = await createRecord(tx, "asset", {
        site_id,
        location_id,
        name: "Compressor",
      });
      const { id: meter_id } = await createRecord(tx, "meter", {
        site_id,
        asset_id,
        name: "Run hours",
        kind: "hours",
        unit: "hr",
      });
      return { agent_id, agent_key_id, asset_id, meter_id };
    },
  );
  const reading = await withActor(pool, agent_id, (tx) =>
    createRecord(tx, "agent_proposal", {
      agent_id,
      agent_key_id,
      site_id,
      acting_role: "Technician",
      acting_company: false,
      kind: "meter_reading",
      asset_id,
      meter_id,
      proposed: JSON.stringify({ value: 12, recorded_at: new Date(time.now) }),
      reason: "Shift log",
    }),
  );
  await withActor(pool, h.admin, (tx) =>
    createRecord(tx, "agent_grant", {
      site_id,
      agent_id,
      action: "recordMeterReading",
    }),
  );

  include(comments);
  assert.deepEqual(await migrate(pool, dir), [comments]);
  const ids = await programComments(h, time);
  const data = async () =>
    (
      await pool.query(`
    SELECT to_jsonb(p) AS row FROM agent_proposal p
    UNION ALL SELECT to_jsonb(g) FROM agent_grant g ORDER BY 1
  `)
    ).rows;
  const before = await data();
  assert.ok(
    before.some(
      ({ row }) => row.id === reading.id && row.meter_id === meter_id,
    ),
  );
  assert.ok(
    before.some(
      ({ row }) =>
        row.id === ids.inUndoEdit && row.comment_id && row.confirm_reached_at,
    ),
  );
  for (const action of ["recordMeterReading", "commentOnWorkOrders"])
    assert.ok(
      before.some(({ row }) => row.action === action),
      action,
    );
  include(moves);
  assert.deepEqual(await migrate(pool, dir), [moves]);
  assert.deepEqual(await migrate(pool, dir), []);
  assert.deepEqual(await data(), before);
  const checks = await pool.query(
    `SELECT conname, convalidated FROM pg_constraint WHERE conname=ANY($1)`,
    [
      [
        "agent_grant_action_check",
        "agent_proposal_kind_check",
        "agent_proposal_status_move",
        "agent_proposal_comment",
        "agent_proposal_confirm_reached",
      ],
    ],
  );
  assert.equal(checks.rowCount, 5);
  assert.ok(checks.rows.every((r) => r.convalidated));
});
