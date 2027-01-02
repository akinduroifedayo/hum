import type { Pool, PoolClient } from "pg";
import { wholeTimeOf } from "./device-time.ts";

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
  push_from_server: "fetch" | "sealed" | "off";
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
  /** The actor's name when the entry was written; null before #74 or for a system actor. */
  actor_name: string | null;
  /** The role the actor acted in; null when not recorded. */
  actor_role: string | null;
  actor_company_role: boolean | null;
  /** null is a person (the only source in the foundation). */
  source:
    | "person"
    | "hum"
    | "import"
    | "sensor_feed"
    | "agent"
    | "integration"
    | "automation_rule"
    | null;
  /** The automation rule or import batch that made the change, as it was named then. */
  source_id: string | null;
  source_name: string | null;
  /** Who wrote the rule or ran the import, and their role then. */
  source_by_id: string | null;
  source_by_name: string | null;
  source_by_role: string | null;
  source_by_company_role: boolean | null;
  /** The automation rule behind the change, also when Hum made it as a step inside the rule's. */
  caused_by_rule: string | null;
  /** A change a device queued: its device and change id, and when it was made there. */
  device_id: string | null;
  change_id: string | null;
  made_at: Date | null;
  made_offline: boolean | null;
}

/** The rule or import a change came from, and the person who stands behind it. */
export interface NamedSource {
  kind: "automation_rule" | "import";
  /** The automation rule's or the import batch's id. */
  id: string;
  /** The rule's name, or the import's file name. */
  name: string;
  /** The rule's author, or who ran the import, with the role they held. The database reads their name. */
  by: { personId: string; role: { role: string; company: boolean } | null };
}

/**
 * What the audit entries a transaction writes say about how it was made.
 * The database stamps it on every entry (`hum_audit_context`), whatever an
 * insert supplies. Set it from the session and the server's own role
 * decision only, never from what a client claims.
 */
export interface AuditContext {
  /** The role the actor acted in, and whether it was their company role. */
  role?: { role: string; company: boolean };
  /**
   * An outside program needs none: the database tells an agent from an
   * integration by its actor. An automation rule always comes named; an
   * import is a bare "import" only when it has no batch. A rule stays the
   * cause of the rest of the transaction, or until another rule or an import
   * is named.
   */
  source?: "person" | "import" | "sensor_feed" | "agent" | NamedSource;
  /**
   * The rest of the transaction raises no event and is still audited (Event
   * rules 5): for the undo of an import or a refresh, and a restore. An
   * import is always quiet.
   */
  quiet?: true;
  /** A change a device queued: the session's device, and its time on the device. */
  device?: {
    id: string;
    changeId: string;
    madeAt: Date | null;
    madeOffline?: boolean;
  };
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

/**
 * Sets parts of the audit context for the rest of the transaction; parts
 * left out keep what an earlier call set.
 */
export async function setAuditContext(
  tx: ActorTx,
  context: AuditContext,
): Promise<void> {
  const settings: Array<[string, string]> = [];
  let quiet = context.quiet === true;
  if (context.role)
    settings.push(
      ["hum.actor_role", context.role.role],
      ["hum.actor_company_role", String(context.role.company)],
    );
  if (context.source) {
    const { source } = context;
    const named = typeof source === "string" ? null : source;
    const kind = typeof source === "string" ? source : source.kind;
    settings.push(
      ["hum.source", kind],
      [
        "hum.source_named",
        named
          ? JSON.stringify({
              kind: named.kind,
              id: named.id,
              name: named.name,
              by_id: named.by.personId,
              by_role: named.by.role?.role ?? null,
              by_company_role: named.by.role?.company ?? null,
            })
          : "",
      ],
    );
    quiet ||= kind === "import";
    if (named?.kind === "automation_rule" || kind === "import")
      settings.push([
        "hum.caused_by_rule",
        named?.kind === "automation_rule" ? named.id : "",
      ]);
  }
  if (quiet) {
    // The writes so far raise their events now, before a quiet write to the
    // same record can reach them.
    await tx.client.query("SET CONSTRAINTS hum_record_event IMMEDIATE");
    settings.push(["hum.quiet", "true"]);
  }
  if (context.device) {
    const made = context.device.madeAt;
    settings.push(
      ["hum.device_id", context.device.id],
      ["hum.change_id", context.device.changeId],
      [
        "hum.made_offline",
        context.device.madeOffline === undefined
          ? ""
          : String(context.device.madeOffline),
      ],
      [
        "hum.made_at",
        made && !Number.isNaN(made.getTime()) ? wholeTimeOf(made) : "",
      ],
    );
  }
  if (settings.length === 0) return;
  await tx.client.query(
    `SELECT ${settings.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`).join(", ")}`,
    settings.flat(),
  );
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
