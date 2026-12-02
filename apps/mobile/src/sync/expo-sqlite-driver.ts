import type { SqlDriver, SqlValue } from "@hum/sync/device";

/** The synchronous part of expo-sqlite's SQLiteDatabase that the device store uses. */
export interface ExpoSqliteDatabase {
  execSync(source: string): void;
  runSync(source: string, params: SqlValue[]): unknown;
  getFirstSync<T>(source: string, params: SqlValue[]): T | null;
  getAllSync<T>(source: string, params: SqlValue[]): T[];
  withTransactionSync(task: () => void): void;
  closeSync(): void;
}

export function expoSqliteDriver(db: ExpoSqliteDatabase): SqlDriver {
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, params = []) => {
      db.runSync(sql, params);
    },
    get: <T>(sql: string, params: SqlValue[] = []) =>
      db.getFirstSync<T>(sql, params) ?? undefined,
    all: <T>(sql: string, params: SqlValue[] = []) =>
      db.getAllSync<T>(sql, params),
    transaction<T>(fn: () => T): T {
      let result: T | undefined;
      db.withTransactionSync(() => {
        result = fn();
      });
      return result as T;
    },
    close: () => db.closeSync(),
  };
}
