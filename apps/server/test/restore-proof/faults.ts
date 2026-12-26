import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { restoreDatabase } from "../restore-db.ts";
import { comparePlant } from "./compare.ts";

/** Drops a pool's idle connection: PostgreSQL copies only a database nobody is in. */
export async function disconnect(pool: pg.Pool) {
  (await pool.connect()).release(true);
}

/** The lines the comparison says, or none when the two plants match. */
export async function problemsOf(source: pg.Pool, restored: pg.Pool) {
  try {
    await comparePlant(source, restored);
  } catch (error) {
    assert.ok(error instanceof assert.AssertionError, String(error));
    return error.message.split("\n").slice(1);
  }
  return [];
}

/** Puts the ids a fault returned in place of `$name` in the lines expected of it. */
export const fill = (lines: string[], ids: Record<string, string>) =>
  lines.map((line) => line.replace(/\$(\w+)/g, (_, name) => String(ids[name])));

/** What the comparison says once `sql` changes a copy of the restored install, which stays as it was. */
export async function problemsAfter(
  target: Awaited<ReturnType<typeof restoreDatabase>>,
  source: pg.Pool,
  sql: string,
) {
  const url = new URL(target.admin.options.connectionString ?? "");
  const name = `copy_${randomUUID().replaceAll("-", "")}`;
  url.pathname = "/postgres";
  const maker = new pg.Client({ connectionString: url.href });
  await maker.connect();
  await maker.query(`CREATE DATABASE ${name} TEMPLATE target`);
  await maker.end();
  url.pathname = `/${name}`;
  const editor = new pg.Client({ connectionString: url.href });
  await editor.connect();
  let ids: Record<string, string> = {};
  try {
    await editor.query("SET session_replication_role = replica");
    const { rows = [] } = [await editor.query(sql)].flat().at(-1) ?? {};
    assert.equal(rows.length, 1, "the fault changes one record");
    ids = rows[0] ?? {};
  } finally {
    await editor.end();
  }
  const copy = new pg.Pool({ connectionString: url.href });
  try {
    return { ids, problems: await problemsOf(source, copy) };
  } finally {
    await copy.end();
  }
}
