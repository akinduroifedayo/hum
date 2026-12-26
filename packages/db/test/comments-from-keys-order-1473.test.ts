import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

// Each branch may have accepted rows before the other arrived. Compare
// both upgrades with a fresh install, including validated checks.

const COMMENTS = "0173_work_order_comments_from_keys.sql";
const MOVES = "0174_work_order_status_from_keys.sql";
const COMBINED = "0196_agent_write_kinds.sql";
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

/** The values a check lists. */
async function listed(pool: pg.Pool, check: string): Promise<string[]> {
  const { rows } = await pool.query<{ made: string }>(
    "SELECT pg_get_constraintdef(oid) AS made FROM pg_constraint WHERE conname = $1",
    [check],
  );
  return [...(rows[0]?.made ?? "").matchAll(/'([^']+)'/g)].map(
    ([, value]) => value as string,
  );
}

for (const missing of [COMMENTS, MOVES])
  describe(`adding ${missing} to an installation with the other grant (#1474)`, () =>
    checkOrder(missing));

function checkOrder(missing: string) {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>;
  let existing: Awaited<ReturnType<typeof freshDatabase>>;
  const CHECKS = [
    "agent_grant_action_check",
    "agent_proposal_kind_check",
    "agent_proposal_closed_as_check",
  ] as const;
  const allowed = new Map<string, string[]>();
  let rowsBefore: unknown[] = [];

  const projection =
    missing === COMMENTS
      ? "to_jsonb(p) - 'comment_id' - 'confirm_reached_at'"
      : "to_jsonb(p)";
  const rows = async (pool: pg.Pool) =>
    (
      await pool.query(
        `SELECT ${projection} AS row FROM agent_proposal p
         UNION ALL SELECT to_jsonb(g) FROM agent_grant g ORDER BY 1`,
      )
    ).rows;

  before(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-order-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file !== missing && file !== COMBINED)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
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
          ...(kind === "comment_edit"
            ? { confirm_reached_at: new Date() }
            : {}),
          undo_until: new Date(),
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
    assert.deepEqual(await migrate(pool), [missing, COMBINED]);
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

  it("keeps every row and all the previous grants and kinds", async () => {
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
      if (check !== "agent_proposal_closed_as_check" || missing === COMMENTS)
        assert.ok(now.length > was.length, check);
    }
  });
}
