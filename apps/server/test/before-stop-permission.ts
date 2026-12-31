import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";

const ADD =
  "ALTER TABLE site_member ADD COLUMN may_record_stops boolean NOT NULL DEFAULT false;";

/**
 * Today's server reads who may record a stop (#1734) on every request. A test
 * that runs it on a database from before 0258 gives that database the column
 * first, beside the migrations it copied, and drops it before running 0258.
 */
export const addStopPermission = (dir: string) =>
  writeFile(join(dir, "0045z_stop_permission_for_this_test.sql"), ADD);

/** The same, once the database is up. */
export const standInStopPermission = (owner: Pool) => owner.query(ADD);

export const dropStopPermission = (pool: Pool) =>
  pool.query("ALTER TABLE site_member DROP COLUMN may_record_stops");
