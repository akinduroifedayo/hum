import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { freshDatabase } from "../src/testing.ts";

// #1487: pg_restore loads rows with an empty search_path and no triggers, and
// checks each CHECK as it does. A function a CHECK calls must still find the
// functions it calls itself, or the whole restore stops.

const wear = { key: "wear", text: "Wear" };
const part = { name: "O-ring 12 mm", quantity: 2 };
const proposal = {
  problem: wear,
  cause: wear,
  remedy: null,
  parts_used: [part],
  follow_up: { title: "Check manifold seals" },
};
const lists = (name: string) => {
  const entry = { key: "wear", name, retired_at: null, retired_by: null };
  const three = { problem: [entry], cause: [entry], remedy: [entry] };
  return {
    breakdown: three,
    corrective: three,
    improvement: three,
    inspection: three,
    preventive: three,
    safety: three,
  };
};
const categories = (multiplier: string) => [
  {
    key: "normal",
    name: "Normal",
    multiplier,
    retired_at: null,
    retired_by: null,
  },
];
const checkpoints = (title: string) => [
  {
    asset_id: randomUUID(),
    checklist: [
      {
        section: "",
        kind: "pass_fail",
        title,
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ],
    readings: [],
  },
];

const rules = Object.fromEntries(
  Object.keys(lists("Wear")).map((type) => [
    type,
    { required: ["time"], close_automatically: false },
  ]),
);
const draft = {
  state: "ready",
  source_media_id: randomUUID(),
  source_digest: "sample",
  language: "en",
  transcript: "Sample note",
  spoken_language: "en",
};
const route = {
  kind: "route",
  location_id: randomUUID(),
  title: "Pump house round",
  interval_days: 30,
  start_on: "2026-12-08",
  lead_days: 3,
};

/**
 * Per column: a value to store, and values only the nested function refuses.
 * `row` is the rest of the record.
 */
const CASES: {
  table: string;
  column: string;
  row?: object;
  valid: unknown;
  invalid: unknown[];
  constraint?: string;
}[] = [
  {
    table: "site_closeout_setting",
    column: "lists",
    row: { rules },
    valid: lists("Wear"),
    invalid: [lists(" Wear"), lists("")],
  },
  ...["problem", "cause", "remedy"].map((column) => ({
    table: "work_order_closeout",
    column,
    valid: wear,
    invalid: [{ ...wear, text: " Wear" }],
  })),
  {
    table: "work_order_closeout",
    column: "parts_used",
    valid: [part, { ...part, asset_id: randomUUID() }],
    invalid: [[{ ...part, name: "" }]],
  },
  {
    table: "closeout_draft",
    column: "proposal",
    row: draft,
    valid: proposal,
    invalid: [
      { ...proposal, cause: { ...wear, text: " Wear" } },
      { ...proposal, parts_used: [{ ...part, name: "" }] },
      { ...proposal, follow_up: { title: "" } },
    ],
  },
  {
    table: "site_labour_setting",
    column: "categories",
    valid: categories("1.50"),
    invalid: [categories("0"), categories("10.01")],
  },
  {
    table: "pm",
    column: "checkpoints",
    row: route,
    valid: checkpoints("Guard in place"),
    invalid: [checkpoints("")],
    constraint: "pm_kind_shape",
  },
];

/**
 * Functions a CHECK, an index or a generated column reaches that name another
 * function or table in public without `public.` and have no search_path of
 * their own that includes public. One line each, with the fix. It reads names
 * from the body, so a comment can match too: the fix is harmless there.
 */
async function unsafeFunctions(db: pg.Pool | pg.PoolClient): Promise<string[]> {
  const { rows } = await db.query<{ fn: string; names: string }>(`
    WITH RECURSIVE fn AS (
      SELECT oid, proname, prosrc,
             EXISTS (SELECT 1 FROM unnest(proconfig) c
                     WHERE c ~ '^search_path=.*\\mpublic\\M') AS fixed
      FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    ), named AS (
      SELECT proname AS name, '\\s*\\(' AS then FROM fn
      UNION
      SELECT relname, '\\M' FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ), reached AS (
      SELECT fn.* FROM fn JOIN pg_depend d
        ON d.refclassid = 'pg_proc'::regclass AND d.refobjid = fn.oid
      WHERE d.classid IN ('pg_constraint'::regclass, 'pg_class'::regclass)
         OR (d.classid = 'pg_attrdef'::regclass AND EXISTS (
           SELECT 1 FROM pg_attrdef x JOIN pg_attribute a
             ON a.attrelid = x.adrelid AND a.attnum = x.adnum
           WHERE x.oid = d.objid AND a.attgenerated <> ''))
      UNION
      SELECT fn.* FROM reached r JOIN fn
        ON r.prosrc ~* ('\\m' || fn.proname || '\\s*\\(')
      WHERE NOT r.fixed
    )
    SELECT r.oid::regprocedure::text AS fn,
           string_agg(DISTINCT n.name, ', ' ORDER BY n.name) AS names
    FROM reached r JOIN named n
      ON r.prosrc ~* ('(?<!\\mpublic\\.)\\m' || n.name || n.then)
    WHERE NOT r.fixed
    GROUP BY r.oid ORDER BY 1`);
  return rows.map(
    ({ fn, names }) =>
      `${fn} uses ${names} by bare name, so a restored backup can't find it. Add to a new migration: ALTER FUNCTION ${fn} SET search_path = public, pg_temp; (CREATE OR REPLACE FUNCTION drops this setting unless it repeats it.)`,
  );
}

describe("a backup's rows restore through their CHECKs (#1487)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  async function undone(work: (db: pg.PoolClient) => Promise<void>) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await work(db);
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }

  for (const searchPath of ["", "public"])
    for (const c of CASES)
      it(`${c.table}.${c.column} with search_path '${searchPath}'`, () =>
        undone(async (db) => {
          // Triggers off, as while pg_restore loads rows.
          await db.query("SET LOCAL session_replication_role = replica");
          await db.query("SELECT set_config('search_path', $1, true)", [
            searchPath,
          ]);
          const save = async (value: unknown) => {
            const row = {
              id: randomUUID(),
              site_id: randomUUID(),
              ...c.row,
              [c.column]: value,
            };
            const columns = Object.keys(row);
            const { rows } = await db.query(
              `INSERT INTO public.${c.table} (${columns.join(", ")})
               VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})
               RETURNING ${c.column} AS saved`,
              Object.values(row).map((v) =>
                typeof v === "object" ? JSON.stringify(v) : v,
              ),
            );
            return rows[0].saved;
          };
          assert.deepEqual(await save(c.valid), c.valid);
          for (const value of c.invalid) {
            await db.query("SAVEPOINT before");
            await assert.rejects(save(value), {
              code: "23514",
              constraint: c.constraint ?? `${c.table}_${c.column}_check`,
            });
            await db.query("ROLLBACK TO before");
          }
        }));

  it("every function a CHECK, index or generated column reaches finds what it uses", async () => {
    const unsafe = await unsafeFunctions(pool);
    assert.equal(unsafe.length, 0, unsafe.join("\n"));
  });

  it("notices a function replaced without its search_path", () =>
    undone(async (db) => {
      const { rows } = await db.query<{ def: string }>(
        "SELECT pg_get_functiondef('hum_time_categories_ok(jsonb)'::regprocedure) AS def",
      );
      const def = rows[0]?.def ?? "";
      const replaced = def.replace(/^ SET search_path.*\n/m, "");
      assert.notEqual(replaced, def);
      await db.query(replaced);
      const [line, ...others] = await unsafeFunctions(db);
      assert.deepEqual(others, []);
      assert.match(
        line ?? "",
        /^hum_time_categories_ok\(jsonb\) uses hum_time_multiplier_ok .*ALTER FUNCTION hum_time_categories_ok\(jsonb\) SET search_path = public, pg_temp;/,
      );
    }));

  it("notices a new one behind a CHECK, an index or a generated column, however deep", () =>
    undone(async (db) => {
      const sql = (name: string, body: string) =>
        `CREATE FUNCTION ${name}(v integer) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT ${body} $$;`;
      await db.query(`
        ${sql("test_leaf", "v")}
        ${sql("test_check", "test_leaf(v)")}
        ${sql("test_index", "v")}
        ${sql("test_generated", "test_leaf(v)")}
        ${sql("test_table", "count(*)::integer FROM site")}
        ${sql("test_deep", "public.test_table(v)")}
        ${sql("test_qualified", "public.test_leaf(v) + (SELECT count(*)::integer FROM public.site)")}
        ${sql("test_unused", "test_leaf(v)")}
        CREATE TABLE test_reach (
          v integer CHECK (test_check(v) > 0) CHECK (test_deep(v) > 0)
            CHECK (test_qualified(v) > 0),
          g integer GENERATED ALWAYS AS (test_generated(v)) STORED
        );
        CREATE INDEX ON test_reach (test_index(v));`);
      // PostgreSQL 17 builds an index with a search_path that leaves out public,
      // so the function gets its bare name only once the index depends on it.
      const { rows: indexed } = await db.query<{ oid: number }>(
        `SELECT d.refobjid AS oid FROM pg_depend d JOIN pg_index i ON i.indexrelid = d.objid
         WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_proc'::regclass
           AND i.indrelid = 'test_reach'::regclass`,
      );
      await db.query(
        sql("test_index", "test_leaf (v)").replace(
          "CREATE",
          "CREATE OR REPLACE",
        ),
      );
      const { rows: unsafe } = await db.query<{ oid: number }>(
        "SELECT oid FROM pg_proc WHERE proname = 'test_index' AND prosrc ~ ' test_leaf '",
      );
      assert.equal(indexed.length, 1);
      assert.deepEqual(unsafe, indexed);
      const found = await unsafeFunctions(db);
      assert.deepEqual(
        found.map((line) => line.split("(")[0]),
        ["test_check", "test_generated", "test_index", "test_table"],
      );
    }));
});
