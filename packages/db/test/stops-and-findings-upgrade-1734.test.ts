import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Stops without a work order (0258, #1734) and answers to an inspection's
// findings (0257 and 0260, #1701) landed side by side, and so did the reasons a
// machine has no PM (0261, #1709). An install can have any of them first. Every
// order keeps what was recorded and ends the same.

const ACTOR = "system:test-setup";
const STOPS = "0258_stop_without_work_order.sql";
const FINDINGS = [
  "0257_checklist_findings.sql",
  "0260_checklist_first_answer.sql",
];
const EXCEPTIONS = "0261_pm_coverage_exceptions.sql";
/** It adds to what 0258 makes, so an install without that lacks it too (#1736). */
const STOP_ANSWERS = [
  "0262_stop_classification.sql",
  "0277_stop_answer_reports.sql",
  "0278_stop_rulings.sql",
  "0279_stop_correction_version.sql",
];
/** What a stop from before both says. */
const BEFORE_STOPS = {
  planned: "unknown",
  start_uncertain: false,
  stop_reason: null,
  failed: "unknown",
  component: null,
  answered: {},
  failed_evidence: null,
  failed_correction_version: null,
};
const TABLES = [
  "pm_coverage_exception",
  "asset_downtime",
  "stop_observation",
  "checklist_result",
  "checklist_finding_response",
  "work_order",
];

async function plant(pool: pg.Pool) {
  const setup = <T>(work: Parameters<typeof withActor<T>>[2]) =>
    withActor(pool, ACTOR, work);
  const at = await setup(async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Hall",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: hall.id,
      name: "Case packer",
    });
    return { site_id: site.id, location_id: hall.id, asset_id: asset.id };
  });
  const order = () =>
    setup(async (tx) => {
      const made = await createRecord(tx, "work_order", {
        ...at,
        title: "Inspect the guard",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      return made.id;
    });
  let position = 0;
  const stop = (more: Record<string, unknown>) =>
    setup(async (tx) => {
      position += 1;
      const day = `2026-12-${String(position).padStart(2, "0")}`;
      const made = await createRecord(tx, "asset_downtime", {
        site_id: at.site_id,
        asset_id: at.asset_id,
        stopped_at: `${day}T08:05:00Z`,
        restarted_at: `${day}T08:25:00Z`,
        ...more,
      });
      return made.id;
    });
  return {
    linkedStop: async () => stop({ work_order_id: await order() }),
    /** One with no work order, and a second person's account of it. */
    stopAlone: async () => {
      const downtime_id = await stop({
        planned: "planned",
        start_uncertain: true,
      });
      await setup((tx) =>
        createRecord(tx, "stop_observation", {
          id: randomUUID(),
          site_id: at.site_id,
          asset_id: at.asset_id,
          downtime_id,
          stopped_at: "2026-12-01T08:07:00Z",
        }),
      );
    },
    /** Why this machine has no PM: a withdrawn reason, then one that stands. */
    exceptions: async () => {
      for (const reason of ["Leaves in the spring", "The hirer maintains it"])
        await setup(async (tx) => {
          await tx.client.query(
            "UPDATE pm_coverage_exception SET deleted_at = now() WHERE asset_id = $1 AND deleted_at IS NULL",
            [at.asset_id],
          );
          await createRecord(tx, "pm_coverage_exception", {
            site_id: at.site_id,
            asset_id: at.asset_id,
            reason,
            reason_by_name: "Sam",
            reason_at: new Date(),
          });
        });
    },
    /** Two failed inspections, one answered with a reason and one with work. */
    findings: async () => {
      for (const linked of [null, await order()]) {
        const inspection = await order();
        const step = await setup((tx) =>
          createRecord(tx, "checklist_step", {
            site_id: at.site_id,
            work_order_id: inspection,
            position: 1,
            kind: "pass_fail",
            title: "Guard",
            required: true,
          }),
        );
        const result = randomUUID();
        await setup(async (tx) => {
          await tx.client.query(
            `INSERT INTO checklist_result (id, site_id, work_order_id, step_id, outcome, recorded_at)
             VALUES ($1, $2, $3, $4, 'fail', now())`,
            [result, at.site_id, inspection, step.id],
          );
          await tx.client.query(
            `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id,
               step_id, kind, linked_work_order_id, reason, decided_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
            [
              at.site_id,
              inspection,
              result,
              step.id,
              linked ? "link" : "no_action",
              linked,
              linked ? null : "Guard was off for cleaning",
            ],
          );
        });
      }
    },
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const kept = async (pool: pg.Pool, tables: readonly string[]) =>
  Object.fromEntries(
    await Promise.all(
      [...tables, "audit_entry"].map(async (table) => [
        table,
        (
          await pool.query<{ row: Record<string, unknown> }>(
            `SELECT to_jsonb(r) AS row FROM ${table} r ORDER BY id::text`,
          )
        ).rows.map(({ row }) => row),
      ]),
    ),
  ) as Record<string, Record<string, unknown>[]>;

/** What these files make, by its text. */
const made = async (pool: pg.Pool) =>
  (
    await pool.query<{ what: string }>(
      `SELECT pg_get_functiondef(oid) AS what FROM pg_proc
         WHERE pronamespace = 'public'::regnamespace
           AND proname ~ '^hum_(checklist_finding|stop_observation|asset_downtime|pm_coverage_exception)'
       UNION ALL SELECT pg_get_triggerdef(t.oid) || t.tgenabled::text FROM pg_trigger t
         WHERE NOT tgisinternal AND tgrelid::regclass::text = ANY ($1)
       UNION ALL SELECT conrelid::regclass || pg_get_constraintdef(oid) FROM pg_constraint
         WHERE conrelid::regclass::text = ANY ($1)
       ORDER BY 1`,
      [TABLES],
    )
  ).rows.map(({ what }) => what);

const everything = async (p: Plant) => {
  await p.linkedStop();
  await p.stopAlone();
  await p.findings();
  await p.exceptions();
};

test("a new install takes them all", async (t) => {
  const { pool, close } = await freshDatabase();
  t.after(close);
  await everything(await plant(pool));
  const rows = await kept(pool, TABLES);
  assert.equal(rows.asset_downtime?.length, 2);
  assert.equal(rows.stop_observation?.length, 1);
  assert.equal(rows.checklist_finding_response?.length, 2);
  assert.equal(rows.pm_coverage_exception?.length, 2);
});

for (const [name, missing, first, added] of [
  [
    "an install with the findings and the exceptions takes the stops",
    [STOPS, ...STOP_ANSWERS],
    async (p: Plant) => {
      await p.linkedStop();
      await p.findings();
      await p.exceptions();
    },
    BEFORE_STOPS,
  ],
  [
    "an install with the stops and the findings takes the exceptions",
    [EXCEPTIONS],
    async (p: Plant) => {
      await p.linkedStop();
      await p.stopAlone();
      await p.findings();
    },
    {},
  ],
  [
    "an install with the stops takes the findings and the exceptions",
    [...FINDINGS, EXCEPTIONS],
    async (p: Plant) => {
      await p.linkedStop();
      await p.stopAlone();
    },
    {},
  ],
] as const)
  test(`${name}, and keeps every record and its history`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-both-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const file of fs.readdirSync(migrationsDir))
      if (!(missing as readonly string[]).includes(file))
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    const [older, fresh] = await Promise.all([
      freshDatabase(dir),
      freshDatabase(),
    ]);
    t.after(() => Promise.all([older.close(), fresh.close()]));
    const p = await plant(older.pool);
    await first(p);
    const { rows } = await older.pool.query<{ name: string }>(
      "SELECT name FROM unnest($1::text[]) name WHERE to_regclass(name) IS NOT NULL",
      [TABLES],
    );
    const held = rows.map((row) => row.name);
    const before = await kept(older.pool, held);
    assert.ok(held.length < TABLES.length);

    assert.deepEqual(await migrate(older.pool), [...missing]);

    const after = await kept(older.pool, held);
    assert.deepEqual(after, {
      ...before,
      asset_downtime: before.asset_downtime?.map((row) => ({
        ...row,
        ...added,
      })),
    });
    assert.deepEqual(await made(older.pool), await made(fresh.pool));
    await everything(p);
  });
