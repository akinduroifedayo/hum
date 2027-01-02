import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, setAuditContext, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// 0264 on a Hum that already has findings, and 0266 and 0276 on one that
// already has rechecks (#1703). Sample: Dallas Plant 02, an inspection with an abnormal pressure and a failed guard, both answered.

const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";

const RECHECKS = [
  "0264_checklist_recheck.sql",
  "0266_checklist_recheck_chronology.sql",
  "0276_checklist_recheck_later_repair.sql",
  "0280_checklist_repeat_repair.sql",
];
const TEMPORARY_FIXES = "0265_temporary_fixes.sql";

/** A Hum with only the migrations `has` picks. */
async function humWith(t: TestContext, has: (file: string) => boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-recheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (has(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  const older = await freshDatabase(dir);
  t.after(older.close);
  return older.pool;
}

const plant = (pool: pg.Pool) =>
  withActor(pool, SETUP, async (tx) => {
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
    const pressures: { step: string; repair: string }[] = [];
    for (let n = 0; n < 7; n++)
      pressures.push({
        step: await step(n + 2, {
          kind: "reading",
          title: `Discharge pressure ${n + 1}`,
          reading_max: 6,
        }),
        repair: await order(`Reseat relief valve ${n + 1}`),
      });
    return {
      site: site.id as string,
      inspection,
      guard: await step(1, { kind: "pass_fail", title: "Guard" }),
      pressures,
    };
  });

for (const main of [false, true])
  it(`adds rechecks beside findings recorded before it${main ? ", on main with its temporary fixes" : ""}, and changes none of them`, async (t) => {
    const pool = await humWith(t, (file) =>
      main ? !RECHECKS.includes(file) : file < "0264_",
    );
    const { pressures, ...at } = await plant(pool);
    const made = {
      ...at,
      pressure: pressures[0]?.step as string,
      repair: pressures[0]?.repair as string,
    };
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
    if (main)
      await withActor(pool, DANA, ({ client }) =>
        client.query(
          `INSERT INTO temporary_fix_record (id, site_id, work_order_id, round, kind, repair_id, decided_at)
         VALUES ($1, $3, $4, 0, 'mark', NULL, now()), ($2, $3, $4, 0, 'link', $5, now())`,
          [randomUUID(), randomUUID(), made.site, made.inspection, made.repair],
        ),
      );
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
        [
          "checklist_result",
          "checklist_finding_response",
          "work_order",
          ...(main ? ["temporary_fix_record"] : []),
        ].map(
          async (table) =>
            (await pool.query(`SELECT * FROM ${table} ORDER BY id`)).rows,
        ),
      );
    const before = await stored();
    if (main) assert.equal(before[3]?.length, 2);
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

    assert.deepEqual(
      await migrate(pool),
      main
        ? RECHECKS
        : [
            ...RECHECKS,
            TEMPORARY_FIXES,
            "0267_work_under_way_lock.sql",
            "0268_hidden_draft_lets_go.sql",
            "0269_fixed_reading_approval.sql",
            "0270_machine_heartbeat_memory.sql",
            "0274_review_outside_comment_withdrawals.sql",
            "0275_withdrawal_confirmation_clock.sql",
          ].sort(),
    );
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
      await setAuditContext(tx, {
        role: { role: "Technician", company: false },
      });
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
    const fresh = await freshDatabase();
    t.after(fresh.close);
    assert.deepEqual(await schemaOf(pool), await schemaOf(fresh.pool));
  });

/** Every column, constraint, index, trigger and function there is. */
const schemaOf = async (pool: pg.Pool) =>
  (
    await pool.query<{ what: string }>(
      `SELECT pg_get_functiondef(oid) || coalesce(proacl::text, '') AS what FROM pg_proc
         WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = pg_proc.oid AND d.deptype = 'e')
       UNION ALL SELECT tgrelid::regclass || pg_get_triggerdef(oid) || tgenabled::text
         FROM pg_trigger WHERE NOT tgisinternal
       UNION ALL SELECT conrelid::regclass || conname || pg_get_constraintdef(oid)
         FROM pg_constraint WHERE connamespace = 'public'::regnamespace
       UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
       UNION ALL SELECT concat_ws(' ', table_name, column_name, data_type, is_nullable, column_default)
         FROM information_schema.columns WHERE table_schema = 'public'
       ORDER BY 1`,
    )
  ).rows.map((r) => r.what);

for (const [from, before] of [
  ["0266_", "as first made"],
  ["0276_", "judged by when they were made"],
  ["0265_", "with every later change but the temporary fixes"],
] as const)
  it(`gives rechecks already there, ${before}, the new answers, and changes none of them`, async (t) => {
    // The last had 0266, 0267 and 0276 before 0265, as this work's own branch did.
    const pool = await humWith(t, (file) =>
      from === "0265_" ? file !== TEMPORARY_FIXES : file < from,
    );
    const { site, inspection, pressures } = await plant(pool);
    const at = (hour: number) =>
      new Date(Date.UTC(2026, 11, 20, hour)).toISOString();
    const results = pressures.map(() => randomUUID());
    const as = (
      role: string,
      work: (client: pg.PoolClient) => Promise<unknown>,
    ) =>
      withActor(pool, DANA, async (tx) => {
        await setAuditContext(tx, { role: { role, company: false } });
        await work(tx.client);
      });
    const step = (n: number) => pressures[n]?.step as string;
    const ids: Record<string, string> = {};
    const check = (n: number, hour: number, what: number | string) => {
      const id = randomUUID();
      ids[`${n} at ${hour}`] = id;
      const waiver = typeof what === "string";
      return as(waiver ? "Supervisor" : "Technician", (client) =>
        client.query(
          `INSERT INTO checklist_finding_recheck (id, site_id, work_order_id, result_id, step_id,
           kind, reading, reason, recorded_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            site,
            inspection,
            results[n],
            step(n),
            waiver ? "waiver" : "reading",
            waiver ? null : what,
            waiver ? what : null,
            at(hour),
          ],
        ),
      );
    };
    const link = (n: number, hour: number) =>
      as("Technician", (client) =>
        client.query(
          `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id, step_id,
           kind, linked_work_order_id, decided_at, made_offline)
         VALUES ($1, $2, $3, $4, 'link', $5, $6, true)`,
          [
            site,
            inspection,
            results[n],
            step(n),
            pressures[n]?.repair,
            at(hour),
          ],
        ),
      );
    await as("Technician", async (client) => {
      for (const [n, id] of results.entries())
        await client.query(
          `INSERT INTO checklist_result (id, site_id, work_order_id, step_id, reading, recorded_at)
         VALUES ($1, $2, $3, $4, 7.4, $5)`,
          [id, site, inspection, step(n), at(8)],
        );
    });
    /** The repair reached this status at that hour. */
    const moved = async (n: number, hour: number, status: string) => {
      const client = await pool.connect();
      try {
        await client.query("SET session_replication_role = replica");
        await client.query("SELECT set_config('hum.actor', $1, false)", [DANA]);
        await client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
          pressures[n]?.repair,
          status,
        ]);
        await client.query(
          `INSERT INTO work_order_event (site_id, work_order_id, kind, from_status, to_status,
           reason, actor_name, made_at)
         VALUES ($1, $2, $3, 'in_progress', $4, $5, 'Dana Reyes', $6)`,
          [
            site,
            pressures[n]?.repair,
            status === "cancelled" ? "cancelled" : "moved",
            status,
            status === "cancelled" ? "Raised twice" : null,
            at(hour),
          ],
        );
      } finally {
        await client.query("RESET session_replication_role; RESET hum.actor");
        client.release();
      }
    };
    await check(0, 10, 4); // never a repair
    await link(1, 9);
    await moved(1, 10, "complete");
    await check(1, 11, 4); // after its repair
    await link(2, 9);
    await moved(2, 10, "cancelled");
    await check(2, 11, 4); // its repair was cancelled
    await check(3, 10, "Pump is being replaced");
    await check(4, 10, 4); // a repair linked only after it
    await link(4, 11);
    await check(5, 10, 4);
    await check(5, 11, 7); // high again
    await link(6, 9);
    await check(6, 10, 4); // before its repair was finished
    await moved(6, 11, "complete");

    const stored = async () =>
      Promise.all(
        [
          "checklist_result",
          "checklist_step",
          "checklist_finding_response",
          "checklist_finding_recheck",
          "work_order",
          "work_order_event",
          "audit_entry",
        ].map(
          async (table) =>
            (
              await pool.query(
                `SELECT to_jsonb(t)::text AS row FROM ${table} t ORDER BY id`,
              )
            ).rows,
        ),
      );
    const settled = async () => {
      const out: (string | null)[] = [];
      for (const { step } of pressures)
        out.push(
          (
            await pool.query(
              "SELECT hum_checklist_finding_settled_by($1) AS id",
              [step],
            )
          ).rows[0].id,
        );
      return out;
    };
    const rows = await stored();
    assert.equal(rows[3]?.length, 8);
    const [repaired, waived] = [ids["1 at 11"], ids["3 at 10"]];
    const chronology = from === "0276_";
    const today = from === "0265_";
    assert.deepEqual(await settled(), [
      chronology || today ? ids["0 at 10"] : null,
      repaired,
      null,
      waived,
      chronology ? ids["4 at 10"] : null,
      null,
      null,
    ]);
    assert.deepEqual(
      await migrate(pool),
      today
        ? [TEMPORARY_FIXES]
        : chronology
          ? [
              "0276_checklist_recheck_later_repair.sql",
              "0280_checklist_repeat_repair.sql",
            ]
          : [
              "0266_checklist_recheck_chronology.sql",
              "0267_work_under_way_lock.sql",
              "0268_hidden_draft_lets_go.sql",
              "0269_fixed_reading_approval.sql",
              "0270_machine_heartbeat_memory.sql",
              "0274_review_outside_comment_withdrawals.sql",
              "0275_withdrawal_confirmation_clock.sql",
              "0276_checklist_recheck_later_repair.sql",
              "0280_checklist_repeat_repair.sql",
            ],
    );
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual(await stored(), rows, "no row changed");
    assert.deepEqual(await settled(), [
      ids["0 at 10"],
      repaired,
      null,
      waived,
      null, // its repair, linked at 11, was never finished
      null,
      null,
    ]);

    const fresh = await freshDatabase();
    t.after(fresh.close);
    assert.deepEqual(await schemaOf(pool), await schemaOf(fresh.pool));
  });
