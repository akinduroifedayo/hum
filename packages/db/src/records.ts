import type { Pool, PoolClient } from "pg";

/**
 * The one path for changing records. Every write runs inside withActor(),
 * which sets the transaction's actor; database triggers then stamp the sync
 * and audit fields and write the audit entry. A write without an actor is
 * refused by the database, and hard deletes are refused outright.
 */

/** Fields the database owns. Callers can't set them. */
export const SYSTEM_FIELDS: ReadonlySet<string> = new Set([
  "version",
  "field_versions",
  "sync_seq",
  "sync_txid",
  "deleted_at",
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
]);

export interface RecordFields {
  id: string;
  version: number;
  field_versions: Record<string, number>;
  sync_seq: string;
  sync_txid: string;
  deleted_at: Date | null;
  created_at: Date;
  created_by: string;
  updated_at: Date;
  updated_by: string;
}

export interface Organisation extends RecordFields {
  organisation_id: string;
  name: string;
  units: "us" | "metric";
}

export interface Site extends RecordFields {
  organisation_id: string;
  name: string;
  code: string;
  time_zone: string;
  currency: string;
}

export interface AuditEntry {
  id: string;
  organisation_id: string;
  site_id: string | null;
  table_name: string;
  record_id: string;
  action: "create" | "update" | "remove" | "restore";
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown>;
  sync_seq: string;
  sync_txid: string;
  created_at: Date;
  created_by: string;
}

/** A transaction with a known actor. Only withActor() makes one. */
export interface ActorTx {
  readonly actor: string;
  readonly client: PoolClient;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

/**
 * Runs fn in one transaction as `actor` (a person, service account or agent
 * id). Commits on success, rolls back on any error.
 */
export async function withActor<T>(
  pool: Pool,
  actor: string,
  fn: (tx: ActorTx) => Promise<T>,
): Promise<T> {
  if (actor.trim() === "") throw new Error("actor is required");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('hum.actor', $1, true)", [actor]);
    const result = await fn({ actor, client });
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function assertNoSystemFields(values: Record<string, unknown>) {
  for (const key of Object.keys(values)) {
    if (SYSTEM_FIELDS.has(key))
      throw new Error(`${key} is set by the database, not by callers`);
  }
}

export async function createRecord<T extends RecordFields>(
  tx: ActorTx,
  table: string,
  values: Record<string, unknown>,
): Promise<T> {
  assertNoSystemFields(values);
  const keys = Object.keys(values);
  const sql =
    keys.length === 0
      ? `INSERT INTO ${ident(table)} DEFAULT VALUES RETURNING *`
      : `INSERT INTO ${ident(table)} (${keys.map(ident).join(", ")})
         VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`;
  const res = await tx.client.query<T>(
    sql,
    keys.map((k) => values[k]),
  );
  return res.rows[0] as T;
}

export async function updateRecord<T extends RecordFields>(
  tx: ActorTx,
  table: string,
  id: string,
  changes: Record<string, unknown>,
): Promise<T> {
  assertNoSystemFields(changes);
  if ("id" in changes) throw new Error("id cannot change");
  const keys = Object.keys(changes);
  if (keys.length === 0) throw new Error("no changes given");
  const res = await tx.client.query<T>(
    `UPDATE ${ident(table)} SET ${keys.map((k, i) => `${ident(k)} = $${i + 2}`).join(", ")}
     WHERE id = $1 RETURNING *`,
    [id, ...keys.map((k) => changes[k])],
  );
  if (res.rowCount === 0) throw new Error(`${table} ${id} not found`);
  return res.rows[0] as T;
}

async function setRemoved<T extends RecordFields>(
  tx: ActorTx,
  table: string,
  id: string,
  removed: boolean,
  changes: Record<string, unknown> = {},
): Promise<T> {
  assertNoSystemFields(changes);
  if ("id" in changes) throw new Error("id cannot change");
  const keys = Object.keys(changes);
  const res = await tx.client.query<T>(
    `UPDATE ${ident(table)} SET deleted_at = ${removed ? "clock_timestamp()" : "NULL"}${keys.map((k, i) => `, ${ident(k)} = $${i + 3}`).join("")}
     WHERE id = $1 AND (deleted_at IS NULL) = $2 RETURNING *`,
    [id, removed, ...keys.map((k) => changes[k])],
  );
  if (res.rowCount === 0)
    throw new Error(
      `${table} ${id} not found or already ${removed ? "removed" : "present"}`,
    );
  return res.rows[0] as T;
}

/**
 * Marks a record removed. The row stays, so sync and the audit trail see it.
 * `changes` are written in the same update, so one audit entry holds both.
 */
export function removeRecord<T extends RecordFields>(
  tx: ActorTx,
  table: string,
  id: string,
  changes?: Record<string, unknown>,
): Promise<T> {
  return setRemoved<T>(tx, table, id, true, changes);
}

/** Brings a removed record back. */
export function restoreRecord<T extends RecordFields>(
  tx: ActorTx,
  table: string,
  id: string,
): Promise<T> {
  return setRemoved<T>(tx, table, id, false);
}

/** A record's audit trail, oldest first. */
export async function readAuditTrail(
  db: Pool | PoolClient,
  table: string,
  recordId: string,
): Promise<AuditEntry[]> {
  const res = await db.query<AuditEntry>(
    `SELECT * FROM audit_entry WHERE table_name = $1 AND record_id = $2 ORDER BY id`,
    [table, recordId],
  );
  return res.rows;
}
