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
const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 4, 8, minute)).toISOString();

// Invented records only.
test("0278 reads every earlier correction as made without others in view, and changes none (#1736)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-rulings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0278_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const write = <T>(work: Parameters<typeof withActor<T>>[2]) =>
    withActor(pool, ACTOR, work);
  const { corrected, plain } = await write(async (tx) => {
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
      name: "Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: place.id,
      name: "Mixer",
    });
    const stop = (from: number, over = {}) =>
      createRecord(tx, "asset_downtime", {
        site_id: site.id,
        asset_id: asset.id,
        stopped_at: at(from),
        restarted_at: at(from + 9),
        ...over,
      });
    const one = await stop(0);
    await updateRecord(tx, "asset_downtime", one.id, {
      failed: "yes",
      answered: { failed: { at: at(5), corrected: true } },
      correction_reason: "Seized",
    });
    const two = await stop(20, {
      failed: "no",
      answered: { failed: { at: at(25) } },
    });
    return { corrected: one.id, plain: two.id };
  });
  const rows = async () =>
    (await pool.query("SELECT * FROM asset_downtime ORDER BY stopped_at")).rows;
  const trail = async () =>
    (await pool.query("SELECT * FROM audit_entry ORDER BY id")).rows;
  const before = [await rows(), await trail()] as const;
  assert.deepEqual(await migrate(pool), [
    "0278_stop_rulings.sql",
    "0279_stop_correction_version.sql",
  ]);
  assert.deepEqual(
    await rows(),
    before[0].map((row) => ({
      ...row,
      failed_evidence: null,
      failed_correction_version: null,
    })),
  );
  assert.deepEqual(await trail(), before[1]);

  const set = (id: string, evidence: unknown) =>
    write((tx) =>
      updateRecord(tx, "asset_downtime", id, {
        failed_evidence: JSON.stringify(evidence),
      }),
    );
  const seen = { id: randomUUID(), revision: "41" };
  for (const bad of [
    {},
    "41",
    [41],
    [{ id: seen.id }],
    [{ ...seen, revision: 41 }],
    [{ ...seen, revision: "new" }],
    [{ ...seen, id: "a stop" }],
    [{ ...seen, by: "me" }],
  ])
    await assert.rejects(set(corrected, bad), /failed_evidence/);
  // Only a correction is made with anything in view.
  await assert.rejects(set(plain, [seen]), /failed_evidence/);
  await set(corrected, [seen]);
  await set(corrected, []);
});
