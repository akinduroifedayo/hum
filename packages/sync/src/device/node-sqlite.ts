import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlValue } from "./driver.ts";

/** The device store's SQLite on Node, for tests and tools. The phone uses expo-sqlite. */
export function nodeSqliteDriver(path: string): SqlDriver {
  const db = new DatabaseSync(path);
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params: SqlValue[] = []) => {
      db.prepare(sql).run(...params);
    },
    get: <T>(sql: string, params: SqlValue[] = []) =>
      db.prepare(sql).get(...params) as T | undefined,
    all: <T>(sql: string, params: SqlValue[] = []) =>
      db.prepare(sql).all(...params) as T[],
    transaction<T>(fn: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    close: () => db.close(),
  };
}
