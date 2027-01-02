import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const ACTOR = "system:test-setup";

// Invented records only.
test("0262 guesses nothing about an old stop, and then keeps who gave each answer (#1736)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-answers-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0262_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const write = <T>(work: Parameters<typeof withActor<T>>[2], who = ACTOR) =>
    withActor(pool, who, work);
  const at = await write(async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const ada = await createRecord(tx, "person", {
      organisation_id: org.id,
      name: "Ada Admin",
    });
    const plant = async (code: string) => {
      const site = await createRecord(tx, "site", {
        organisation_id: org.id,
        name: `Yard ${code}`,
        code,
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
        name: "Feed motor",
      });
      return { site_id: site.id, asset_id: asset.id };
    };
    return { ada: ada.id, here: await plant("Q1"), there: await plant("Q2") };
  });
  const stop = await write((tx) =>
    createRecord(tx, "asset_downtime", {
      ...at.here,
      stopped_at: "2026-12-04T08:05:00Z",
      planned: "planned",
    }),
  );
  const told = await write((tx) =>
    createRecord(tx, "stop_observation", {
      id: randomUUID(),
      ...at.here,
      downtime_id: stop.id,
      stopped_at: "2026-12-04T08:07:00Z",
    }),
  );
  const held = async () => ({
    stops: (await pool.query("SELECT * FROM asset_downtime")).rows,
    told: (await pool.query("SELECT * FROM stop_observation")).rows,
    history: (await pool.query("SELECT * FROM audit_entry ORDER BY id")).rows,
  });
  const before = await held();
  assert.deepEqual(await migrate(pool), [
    "0262_stop_classification.sql",
    "0263_machine_feed_gaps.sql",
    "0265_temporary_fixes.sql",
    "0267_work_under_way_lock.sql",
    "0268_hidden_draft_lets_go.sql",
    "0269_fixed_reading_approval.sql",
    "0270_machine_heartbeat_memory.sql",
    "0274_review_outside_comment_withdrawals.sql",
    "0275_withdrawal_confirmation_clock.sql",
    "0277_stop_answer_reports.sql",
    "0278_stop_rulings.sql",
    "0279_stop_correction_version.sql",
  ]);
  const unanswered = {
    stop_reason: null,
    failed: "unknown",
    component: null,
    answered: {},
  };
  assert.deepEqual(await held(), {
    // Planned stays planned, and says nothing of a failure or who said so.
    stops: before.stops.map((row) => ({
      ...row,
      ...unanswered,
      failed_evidence: null,
      failed_correction_version: null,
    })),
    told: before.told.map((row) => ({ ...row, ...unanswered })),
    history: before.history,
  });

  const change = (values: Record<string, unknown>, who = at.ada) =>
    write(
      (tx) =>
        updateRecord<RecordFields & { answered: unknown }>(
          tx,
          "asset_downtime",
          stop.id,
          values,
        ),
      who,
    );
  const yes = await change({ failed: "yes" });
  const { failed } = yes.answered as Record<string, Record<string, unknown>>;
  assert.deepEqual(
    { ...failed, at: null },
    {
      by: at.ada,
      by_name: "Ada Admin",
      at: null,
      source: "person",
      corrected: false,
    },
  );
  // Another field's change keeps the stamp; a made-up author or later time doesn't count.
  const ended = await change({ restarted_at: "2026-12-04T08:25:00Z" }, ACTOR);
  assert.deepEqual(ended.answered, { failed });
  const forged = await change({
    stop_reason: { key: "unknown", text: "Unknown reason" },
    answered: {
      stop_reason: {
        by: "someone",
        by_name: "Else",
        at: "2999-01-01T00:00:00Z",
      },
    },
  });
  const { stop_reason } = forged.answered as Record<
    string,
    Record<string, string>
  >;
  assert.equal(stop_reason?.by, at.ada);
  assert.equal(stop_reason?.by_name, "Ada Admin");
  assert.ok(Date.parse(stop_reason?.at ?? "") <= Date.now() + 1_000);

  for (const [values, error] of [
    [{ failed: "maybe" }, /failed_check/],
    [{ failed: null }, /not-null/],
    [{ stop_reason: { key: "jam" } }, /stop_reason_check/],
    [{ component: { kind: "entry", text: "Seal" } }, /component_check/],
    [
      {
        component: {
          kind: "asset",
          asset_id: at.there.asset_id,
          text: "Other site's motor",
        },
      },
      /downtime_component_invalid/,
    ],
    // No machine mapping exists yet, so nothing can claim to be one (#1743).
    [
      { failed: "no", answered: { failed: { source: "machine_mapping" } } },
      /answered_check/,
    ],
  ] as const)
    await assert.rejects(change(values), error);
  await assert.rejects(
    write((tx) =>
      updateRecord(tx, "stop_observation", told.id, { failed: "yes" }),
    ),
    /stop_observation_fixed/,
  );

  // The site's own list: one live row, and nothing on it is taken away.
  const jam = { key: "s-1", name: "Jam", retired_at: null, retired_by: null };
  const save = (site_id: string, reasons: unknown[]) =>
    write((tx) =>
      createRecord(tx, "site_stop_reasons", {
        site_id,
        reasons: JSON.stringify(reasons),
      }),
    );
  const list = await save(at.here.site_id, [jam]);
  await assert.rejects(save(at.here.site_id, [jam]), /site_stop_reasons_once/);
  await assert.rejects(
    save(at.there.site_id, [{ ...jam, key: "unknown" }]),
    /reasons_check/,
  );
  await assert.rejects(
    write((tx) =>
      updateRecord(tx, "site_stop_reasons", list.id, { reasons: "[]" }),
    ),
    /stop_reason_kept/,
  );
  const renamed = await write((tx) =>
    updateRecord(tx, "site_stop_reasons", list.id, {
      reasons: JSON.stringify([{ ...jam, name: "Infeed blocked" }]),
    }),
  );
  assert.equal(renamed.version, 2);
});
