import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { restoreDatabase } from "../restore-db.ts";
import { comparePlant, type Readers } from "./compare.ts";

/** Drops a pool's idle connection: PostgreSQL copies only a database nobody is in. */
export async function disconnect(pool: pg.Pool) {
  (await pool.connect()).release(true);
}

/** The lines the comparison says, or none when the two plants match. */
export async function problemsOf(
  source: pg.Pool,
  restored: pg.Pool,
  readers: Readers,
) {
  try {
    await comparePlant(source, restored, readers);
  } catch (error) {
    assert.ok(error instanceof assert.AssertionError, String(error));
    return error.message.split("\n").slice(1);
  }
  return [];
}

export const fill = (lines: string[], ids: Record<string, string>) =>
  lines.map((line) => line.replace(/\$(\w+)/g, (_, name) => String(ids[name])));

/** Runs `use` on a copy of the restored install, given its owner's and Hum's own address there. */
export async function inCopy<T>(
  target: Awaited<ReturnType<typeof restoreDatabase>>,
  use: (owner: string, app: string) => Promise<T>,
): Promise<T> {
  const name = `copy_${randomUUID().replaceAll("-", "")}`;
  const at = (pool: pg.Pool, database: string) => {
    const url = new URL(pool.options.connectionString ?? "");
    url.pathname = `/${database}`;
    return url.href;
  };
  const maker = new pg.Client({
    connectionString: at(target.admin, "postgres"),
  });
  await maker.connect();
  await maker.query(`CREATE DATABASE ${name} TEMPLATE target`);
  await maker.end();
  return use(at(target.admin, name), at(target.app, name));
}

/** What the comparison says once `sql` changes a copy of the restored install, which stays as it was. */
export const problemsAfter = (
  target: Awaited<ReturnType<typeof restoreDatabase>>,
  source: pg.Pool,
  readers: Readers,
  sql: string,
) =>
  inCopy(target, async (connectionString) => {
    const editor = new pg.Client({ connectionString });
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
    const copy = new pg.Pool({ connectionString });
    try {
      return { ids, problems: await problemsOf(source, copy, readers) };
    } finally {
      await copy.end();
    }
  });
