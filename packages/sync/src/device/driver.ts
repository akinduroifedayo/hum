export type SqlValue = string | number | null;

/**
 * The SQLite calls the device store needs. Synchronous, because both
 * node:sqlite (tests) and expo-sqlite (the phone) offer a synchronous API,
 * and a synchronous write has finished before the caller sees it.
 */
export interface SqlDriver {
  exec(sql: string): void;
  run(sql: string, params?: SqlValue[]): void;
  get<T>(sql: string, params?: SqlValue[]): T | undefined;
  all<T>(sql: string, params?: SqlValue[]): T[];
  transaction<T>(fn: () => T): T;
  close(): void;
}
