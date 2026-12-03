import type { Op } from "./protocol.ts";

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
  // Sites change online only, through the sites API (Foundation rule 6).
  { table: "site", scope: "self", ops: [], writable: [] },
  { table: "sync_conflict", scope: "site_id", ops: [], writable: [] },
];
