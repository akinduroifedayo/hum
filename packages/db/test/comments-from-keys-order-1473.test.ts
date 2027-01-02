import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

// 0173 runs before 0176, 0178 and 0185 on a new install, and after them on one
// that took those first (#1473). 0169 (#1478) and 0171 (#1479) run before 0173, or
// after it. 0171 replaces a function 0169 makes, 0212, 0213, 0214 and 0228 widen the kind check
// 0171 adds to import_batch_row, 0215 and 0217 add columns after its own, 0217
// widens the result check it sets, 0224 replaces the import link guard from 0171,
// and 0231 widens the kind check of a table 0217 makes. 0245 and 0258 guard a link with
// the function 0169 makes, so an install without 0169 lacks it too.
// Each order must end the same, and keep every row the install had. Invented
// sample data only.

const LATE_IMPORT_SOURCES = [
  "0171_import_sources.sql",
  "0212_import_parts.sql",
  "0213_import_people.sql",
  "0214_import_meters_and_pms.sql",
  "0215_import_attachments.sql",
  "0217_import_refresh.sql",
  "0224_import_refresh_undo.sql",
  "0228_import_work_orders.sql",
  "0231_reimport_cancelled_work_orders.sql",
  "0236_import_part_refresh.sql",
  "0238_import_equipment_refresh.sql",
  "0239_import_work_order_refresh.sql",
];
// 0195 was on main when 0173 landed. Newer grants (0209) depend on 0173.
const AFTER_COMMENTS = fs
  .readdirSync(migrationsDir)
  .filter(
    (file) => file.endsWith(".sql") && file > "0195_checks_survive_restore.sql",
  )
  .sort();
const ORDERS = [
  {
    late: ["0173_work_order_comments_from_keys.sql", ...AFTER_COMMENTS],
    /** The columns of a proposal it adds. */
    adds: ["comment_id", "confirm_reached_at"],
    /** Whether the checks take more values after it. */
    widens: true,
  },
  {
    // 0258, 0261, 0262 and 0277 use 0169's link check, and 0259 its guard.
    late: [
      "0169_import_undo.sql",
      ...LATE_IMPORT_SOURCES,
      "0245_failed_component.sql",
      "0258_stop_without_work_order.sql",
      "0259_machine_feeds.sql",
      "0261_pm_coverage_exceptions.sql",
      "0262_stop_classification.sql",
      "0263_machine_feed_gaps.sql",
      "0270_machine_heartbeat_memory.sql",
      "0277_stop_answer_reports.sql",
      "0278_stop_rulings.sql",
      "0279_stop_correction_version.sql",
    ],
    adds: [],
    widens: false,
  },
  { late: LATE_IMPORT_SOURCES, adds: [], widens: false },
];
const ID = "00000000-0000-4000-8000-0000000000a1";

/** Everything a migration can define, by name: a difference names what differs. */
const SCHEMA = {
  columns: `SELECT table_name || '.' || column_name AS name,
      concat_ws(' ', ordinal_position, data_type, is_nullable, column_default) AS made
    FROM information_schema.columns WHERE table_schema = 'public'`,
  functions: `SELECT p.oid::regprocedure::text AS name, pg_get_functiondef(p.oid) AS made
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.pronamespace = 'public'::regnamespace AND l.lanname IN ('sql', 'plpgsql')`,
  triggers: `SELECT tgrelid::regclass || '.' || tgname AS name, pg_get_triggerdef(oid) || tgenabled::text AS made
    FROM pg_trigger WHERE NOT tgisinternal`,
  constraints: `SELECT conrelid::regclass || '.' || conname AS name, pg_get_constraintdef(oid) || convalidated::text AS made
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace`,
  indexes: `SELECT indexname AS name, indexdef AS made FROM pg_indexes WHERE schemaname = 'public'`,
  views: `SELECT viewname AS name, definition AS made FROM pg_views WHERE schemaname = 'public'`,
};

async function schemaOf(pool: pg.Pool, part: string) {
  const { rows } = await pool.query<{ name: string; made: string }>(part);
  return Object.fromEntries(
    rows
      .map((r): [string, string] => [r.name, r.made])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

async function listed(pool: pg.Pool, check: string): Promise<string[]> {
  const { rows } = await pool.query<{ made: string }>(
    "SELECT pg_get_constraintdef(oid) AS made FROM pg_constraint WHERE conname = $1",
    [check],
  );
  return [...(rows[0]?.made ?? "").matchAll(/'([^']+)'/g)].map(
    ([, value]) => value as string,
  );
}

for (const { late, adds, widens } of ORDERS)
  describe(`${late.map((file) => file.slice(0, 4)).join(" and ")} after the later files, or before them (#1473)`, () => {
    let fresh: Awaited<ReturnType<typeof freshDatabase>>;
    let existing: Awaited<ReturnType<typeof freshDatabase>>;
    const CHECKS = [
      "agent_grant_action_check",
      "agent_proposal_kind_check",
      "agent_proposal_closed_as_check",
    ] as const;
    const allowed = new Map<string, string[]>();
    let rowsBefore: unknown[] = [];

    const rows = async (pool: pg.Pool) =>
      (
        await pool.query(
          `SELECT to_jsonb(p) - $1::text[] AS row FROM agent_proposal p
         UNION ALL SELECT to_jsonb(g) FROM agent_grant g ORDER BY 1`,
          [adds],
        )
      ).rows;

    before(async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-order-"));
      try {
        for (const file of fs.readdirSync(migrationsDir))
          if (file.endsWith(".sql") && !late.includes(file))
            fs.copyFileSync(
              path.join(migrationsDir, file),
              path.join(dir, file),
            );
        [fresh, existing] = await Promise.all([
          freshDatabase(migrationsDir),
          freshDatabase(dir),
        ]);
      } finally {
        for (const file of fs.readdirSync(dir))
          fs.unlinkSync(path.join(dir, file));
        fs.rmdirSync(dir);
      }
      const { pool } = existing;
      for (const check of CHECKS) allowed.set(check, await listed(pool, check));

      // One row for each value those checks take: rows an install may hold.
      const loader = await pool.connect();
      try {
        await loader.query("BEGIN");
        await loader.query("SET LOCAL session_replication_role = replica");
        for (const action of allowed.get("agent_grant_action_check") ?? [])
          await loader.query(
            "INSERT INTO agent_grant (site_id, agent_id, action) VALUES ($1, $1, $2)",
            [ID, action],
          );
        const add = (kind: string, more: Record<string, unknown>) => {
          const links: Record<string, string[]> = {
            change: ["work_order_id"],
            priority: ["work_order_id"],
            asset_change: ["asset_id"],
            location_change: ["location_id"],
            triage: ["request_id"],
            meter_reading: ["meter_id", "asset_id"],
            comment: ["work_order_id"],
            comment_edit: ["work_order_id", "comment_id"],
            comment_withdraw: ["work_order_id", "comment_id"],
            status_move: ["work_order_id"],
          };
          const row: Record<string, unknown> = {
            site_id: ID,
            agent_id: ID,
            agent_key_id: ID,
            acting_role: "Planner",
            acting_company: false,
            kind,
            proposed: "{}",
            reason: "The belt squeals",
            ...Object.fromEntries((links[kind] ?? []).map((l) => [l, ID])),
            ...more,
          };
          return loader.query(
            `INSERT INTO agent_proposal (${Object.keys(row).join()})
           VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)})`,
            Object.values(row),
          );
        };
        const decided = { decided_by: ID, decided_at: new Date() };
        for (const kind of allowed.get("agent_proposal_kind_check") ?? []) {
          await add(kind, {});
          await add(kind, {
            ...decided,
            pending: "confirm",
            decision: "{}",
            undo_until: new Date(),
            ...(kind === "comment_edit" && { confirm_reached_at: new Date() }),
          });
        }
        for (const closed_as of allowed.get("agent_proposal_closed_as_check") ??
          [])
          await add("change", { ...decided, status: "closed", closed_as });
        await loader.query("COMMIT");
      } finally {
        loader.release();
      }
      rowsBefore = await rows(pool);
      assert.deepEqual(await migrate(pool), late);
      assert.deepEqual(await migrate(pool), []);
    });
    after(async () => {
      await fresh?.close();
      await existing?.close();
    });

    for (const [part, sql] of Object.entries(SCHEMA))
      it(`ends with the same ${part}`, async () => {
        const wanted = await schemaOf(fresh.pool, sql);
        assert.ok(part === "views" || Object.keys(wanted).length > 50);
        assert.deepEqual(await schemaOf(existing.pool, sql), wanted);
      });

    it("keeps every row, and every value the checks allowed", async () => {
      assert.ok(rowsBefore.length > 20);
      assert.deepEqual(await rows(existing.pool), rowsBefore);
      for (const check of CHECKS) {
        const now = await listed(fresh.pool, check);
        const was = allowed.get(check) ?? [];
        assert.ok(was.length > 3, check);
        assert.deepEqual(
          was.filter((value) => !now.includes(value)),
          [],
          check,
        );
        assert.equal(now.length > was.length, widens, check);
      }
    });
  });
