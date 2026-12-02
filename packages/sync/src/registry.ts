import type { Op } from "./protocol.ts";

/**
 * One entry per table that devices receive. To sync a new record table, add
 * an entry here; push and pull read nothing else.
 */
export interface SyncedTable {
  table: string;
  /** "self": the row is a site (its id is the site). "site_id": a site table. */
  scope: "self" | "site_id";
  /** The operations a device may send. Empty means devices only read it. */
  ops: readonly Op[];
  /** The fields a device may set on create or update. */
  writable: readonly string[];
}

export const SYNC_REGISTRY: readonly SyncedTable[] = [
  {
    table: "site",
    scope: "self",
    ops: ["update"],
    writable: ["name", "time_zone", "currency"],
  },
  { table: "sync_conflict", scope: "site_id", ops: [], writable: [] },
];
