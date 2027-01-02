import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, updateRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const ACTOR = "system:test-setup";

test("0258 keeps every linked stop and its history, and then takes one with no work order", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-stops-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0258_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);

  const made = await withActor(pool, ACTOR, async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    const place = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Hall",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: place.id,
      name: "Case packer",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: place.id,
      asset_id: asset.id,
      title: "Clear the jam",
      work_type: "breakdown",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
    const stop = await createRecord(tx, "asset_downtime", {
      site_id: site.id,
      asset_id: asset.id,
      work_order_id: order.id,
      stopped_at: "2026-12-03T08:05:00Z",
    });
    return { site: site.id, asset: asset.id, order: order.id, stop: stop.id };
  });
  await withActor(pool, ACTOR, (tx) =>
    updateRecord(tx, "asset_downtime", made.stop, {
      restarted_at: "2026-12-03T08:25:00Z",
    }),
  );
  const stops = async () =>
    (await pool.query("SELECT * FROM asset_downtime ORDER BY stopped_at")).rows;
  const history = async () =>
    (
      await pool.query(
        "SELECT * FROM audit_entry WHERE table_name = 'asset_downtime' ORDER BY id",
      )
    ).rows;
  const [before, trail] = [await stops(), await history()];
  assert.equal(before.length, 1);
  assert.equal(trail.length, 2);

  await migrate(pool);
  assert.deepEqual(
    await stops(),
    before.map((row) => ({
      ...row,
      planned: "unknown",
      start_uncertain: false,
      // From 0262, 0278 and 0279 (#1736).
      stop_reason: null,
      failed: "unknown",
      component: null,
      answered: {},
      failed_evidence: null,
      failed_correction_version: null,
    })),
  );
  assert.deepEqual(await history(), trail);
  const { rows: grants } = await pool.query(
    "SELECT column_default FROM information_schema.columns WHERE table_name = 'site_member' AND column_name = 'may_record_stops'",
  );
  assert.equal(grants[0]?.column_default, "false");

  const jobless = await withActor(pool, ACTOR, (tx) =>
    createRecord(tx, "asset_downtime", {
      site_id: made.site,
      asset_id: made.asset,
      stopped_at: "2026-12-04T08:05:00Z",
      restarted_at: "2026-12-04T08:25:00Z",
      planned: "planned",
    }),
  );
  // It can be linked and unlinked, never to a work order that isn't there.
  for (const work_order_id of [made.order, null])
    await withActor(pool, ACTOR, (tx) =>
      updateRecord(tx, "asset_downtime", jobless.id, { work_order_id }),
    );
  await assert.rejects(
    withActor(pool, ACTOR, (tx) =>
      updateRecord(tx, "asset_downtime", jobless.id, {
        work_order_id: randomUUID(),
      }),
    ),
    /asset_downtime_link_missing/,
  );

  const told = await withActor(pool, ACTOR, (tx) =>
    createRecord(tx, "stop_observation", {
      id: randomUUID(),
      site_id: made.site,
      asset_id: made.asset,
      downtime_id: jobless.id,
      stopped_at: "2026-12-04T08:07:00Z",
    }),
  );
  await assert.rejects(
    withActor(pool, ACTOR, (tx) =>
      updateRecord(tx, "stop_observation", told.id, { planned: "planned" }),
    ),
    /stop_observation_fixed/,
  );
});
