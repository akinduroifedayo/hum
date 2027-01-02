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
type Stop = RecordFields & {
  failed: string;
  stop_reason: unknown;
  answered: Record<string, { by: string; at: string; corrected: boolean }>;
};
const UNKNOWN = { key: "unknown", text: "Unknown reason" };
const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 4, 8, minute)).toISOString();
const stamp = (minute: number) => ({ at: at(minute) });

// Invented records only. 0262 copied a report's answers onto the stop it was
// filed with and kept no note of where they came from.
test("0277 gives an answer back to the report its stamp proves, and guesses at no other (#1736)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-reports-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0277_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const write = <T>(work: Parameters<typeof withActor<T>>[2], who = ACTOR) =>
    withActor(pool, who, work);
  const { site_id, ama, ben } = await write(async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const person = (name: string) =>
      createRecord(tx, "person", { organisation_id: org.id, name });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    return {
      site_id: site.id,
      ama: (await person("Ama Operator")).id,
      ben: (await person("Ben Operator")).id,
    };
  });
  const machine = (name: string) =>
    write(async (tx) => {
      const place = await createRecord(tx, "location", { site_id, name });
      return (
        await createRecord(tx, "asset", {
          site_id,
          location_id: place.id,
          name,
        })
      ).id;
    });
  /** Ama's stop and Ben's report of it, with what each said from the start. */
  const pair = async (
    name: string,
    first: Record<string, unknown>,
    second: Record<string, unknown>,
  ) => {
    const asset_id = await machine(name);
    const stop = await write(
      (tx) =>
        createRecord<Stop>(tx, "asset_downtime", {
          site_id,
          asset_id,
          stopped_at: at(0),
          ...first,
        }),
      ama,
    );
    const told = await write(
      (tx) =>
        createRecord<Stop>(tx, "stop_observation", {
          id: randomUUID(),
          site_id,
          asset_id,
          downtime_id: stop.id,
          stopped_at: at(1),
          ...second,
        }),
      ben,
    );
    return { asset_id, stop: stop.id, told: told.id };
  };
  const set = (id: string, values: Record<string, unknown>, who = ben) =>
    write((tx) => updateRecord<Stop>(tx, "asset_downtime", id, values), who);
  const split = (p: { asset_id: string; told: string }, failed: string) =>
    write(
      (tx) =>
        createRecord<Stop>(tx, "asset_downtime", {
          id: p.told,
          site_id,
          asset_id: p.asset_id,
          stopped_at: at(1),
          restarted_at: at(9),
          ...(failed === "yes" && {
            failed,
            answered: { failed: stamp(1) },
          }),
        }),
      ben,
    );
  const row = async (id: string) =>
    (await pool.query<Stop>("SELECT * FROM asset_downtime WHERE id = $1", [id]))
      .rows[0] as Stop;

  const yes = { failed: "yes", answered: { failed: stamp(1) } };
  // Ama didn't know; Ben's report said yes, and then became its own stop.
  const gone = await pair(
    "Gone",
    { failed: "unknown", answered: { failed: stamp(0) } },
    yes,
  );
  await set(gone.stop, yes);
  await split(gone, "yes");
  // The same, still filed together.
  const held = await pair(
    "Held",
    {
      failed: "unknown",
      stop_reason: UNKNOWN,
      answered: { failed: stamp(0), stop_reason: stamp(0) },
    },
    yes,
  );
  await set(held.stop, yes);
  // Ben's later answer, which his phone sent under his own report.
  const sent = await pair("Sent", {}, {});
  await set(sent.stop, { failed: "no", answered: { failed: stamp(2) } });
  const change = {
    op: "command",
    made_at: at(2),
    fields: { kind: "downtime_classify", failed: "no" },
  };
  await write(
    ({ client }) =>
      client.query(
        `INSERT INTO sync_change (change_id, site_id, device_id, person_id, table_name, record_id, outcome, response, payload)
         VALUES ('c1', $1, 'phone', $2, 'asset_downtime', $3, 'applied', '{}', $4)`,
        [site_id, ben, sent.told, change],
      ),
    ben,
  );
  // One he gave somewhere Hum kept no note of: his stop has left since.
  const lost = await pair("Lost", {}, {});
  await set(lost.stop, { failed: "yes", answered: { failed: stamp(3) } });
  await split(lost, "unknown");
  // And a correction over his answer, which settled it.
  const fixed = await pair("Fixed", {}, yes);
  await set(fixed.stop, yes);
  await set(
    fixed.stop,
    {
      failed: "no",
      correction_reason: "Upstream",
      answered: { failed: { ...stamp(4), corrected: true } },
    },
    ACTOR,
  );
  await split(fixed, "yes");

  const all = async () =>
    (
      await pool.query<Stop>(
        "SELECT * FROM asset_downtime WHERE id <> $1 ORDER BY id",
        [gone.stop],
      )
    ).rows;
  const reports = async () =>
    (await pool.query("SELECT * FROM stop_observation ORDER BY id")).rows;
  const history = async () =>
    (await pool.query("SELECT * FROM audit_entry ORDER BY id")).rows;
  const before = [await all(), await reports()];
  const trail = await history();
  assert.equal((await row(gone.stop)).failed, "yes", "0262 left it there");
  const own = "0277_stop_answer_reports.sql";
  fs.copyFileSync(path.join(migrationsDir, own), path.join(dir, own));
  assert.deepEqual(await migrate(pool, dir), [own]);

  // Only the stop whose answer left is changed, and its history says so.
  assert.deepEqual([await all(), await reports()], before);
  const now = await history();
  assert.deepEqual(now.slice(0, trail.length), trail);
  assert.deepEqual(
    now.slice(trail.length).map((e) => [e.record_id, e.created_by]),
    [[gone.stop, "system:migration"]],
  );
  const back = await row(gone.stop);
  assert.deepEqual(
    [back.failed, back.answered.failed?.by, back.answered.failed?.at],
    ["unknown", ama, at(0)],
  );
  assert.equal((await row(gone.told)).failed, "yes");

  // The rest leave later, by the same rule.
  for (const p of [held, sent]) {
    await write(async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT hum_stop_shown($1) AS said",
        [p.told],
      );
      await createRecord(tx, "asset_downtime", {
        id: p.told,
        site_id,
        asset_id: p.asset_id,
        stopped_at: at(1),
        restarted_at: at(9),
        ...rows[0].said,
      });
      await tx.client.query("SELECT hum_stop_report_left($1)", [p.stop]);
    }, ben);
  }
  const says = async (id: string) => {
    const { failed, stop_reason, answered } = await row(id);
    return [failed, stop_reason, answered.failed?.by, answered.failed?.at];
  };
  assert.deepEqual(await says(held.stop), ["unknown", UNKNOWN, ama, at(0)]);
  assert.deepEqual(await says(held.told), ["yes", null, ben, at(1)]);
  assert.deepEqual(await says(sent.stop), [
    "unknown",
    null,
    undefined,
    undefined,
  ]);
  assert.deepEqual(await says(sent.told), ["no", null, ben, at(2)]);

  // Nobody can take off an answer that is still someone's, or sign another's.
  const kept = await set(held.told, {
    failed: "unknown",
    answered: { failed: null },
  });
  assert.equal(kept.answered.failed?.by, ben);
  const forged = await set(lost.stop, {
    failed: "no",
    answered: {
      failed: {
        by: ama,
        by_name: "Ama Operator",
        at: at(0),
        source: "person",
        corrected: false,
      },
    },
  });
  assert.equal(forged.answered.failed?.by, ben);
  const answer = (report_id: string, who: string) =>
    write(
      ({ client }) =>
        client.query(
          `INSERT INTO stop_answer (site_id, asset_id, report_id, failed, answered)
           VALUES ($1, $2, $3, 'yes', '{"failed": {}}')`,
          [site_id, held.asset_id, report_id],
        ),
      who,
    );
  await assert.rejects(answer(randomUUID(), ben), /stop_answer_report_missing/);
  const open = await pair("Open", {}, {});
  await assert.rejects(
    write(
      ({ client }) =>
        client.query(
          `INSERT INTO stop_answer (site_id, asset_id, report_id, failed, answered)
           VALUES ($1, $2, $3, 'yes', '{"failed": {}}')`,
          [site_id, open.asset_id, open.told],
        ),
      ama,
    ),
    /stop_answer_report_missing/,
  );
  for (const sql of [
    "UPDATE stop_answer SET failed = 'no'",
    "DELETE FROM stop_answer",
  ])
    await assert.rejects(
      write(({ client }) => client.query(sql)),
      /add-only/,
    );
});
