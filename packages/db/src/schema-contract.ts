import type { Pool, PoolClient } from "pg";
import { MIGRATIONS_TABLE } from "./migrate.ts";

/**
 * The fields every record table must carry (#59). A table is either:
 * - a record table: scope + sync + audit fields and the record triggers, or
 * - an add-only table (like audit_entry): scope, sync_seq, sync_txid, created_at and
 *   created_by, with triggers that stamp created_by from the actor and refuse
 *   every update and delete.
 */
export const EXEMPT_TABLES: ReadonlyArray<string> = [
  MIGRATIONS_TABLE,
  "sync_epoch",
  "sync_era",
];

/**
 * The notifications class (#413, Notifications rule 11): outside the audit
 * trail and the keep-forever rule. No record stamps, no audit triggers, and
 * rows are deleted after their keep time (`hum_prune_notifications()`, 0058).
 * Push devices and wakes (#414, 0060), mail delivery and queue (0066) and the
 * event list's other readers and their progress (#1454, 0160) join it.
 */
export const NOTIFICATION_TABLES: ReadonlyArray<string> = [
  "hum_event",
  "hum_event_read",
  "hum_event_reader",
  "mail_delivery",
  "mail_queue",
  "notification",
  "notification_item",
  "push_device",
  "push_wake",
];

/**
 * Bookkeeping Hum keeps for itself: not a record, not audited and never
 * synced. `pm_interval_look` (#526) remembers the last PM cycle Hum looked at,
 * and its rows are overwritten in place. `api_request` and `api_page` (#1456)
 * hold a key's request IDs with their answers, and the order of a list it is
 * paging; `hum_prune_api_calls()` (0161) deletes both after their keep time.
 * `full_export` and `full_export_part` (#1466) are a full export's job and its
 * file, deleted after 7 days; making one writes its own audit entry.
 * `restore_off` (#1487) is what a restore switched off; settling one is audited
 * where it lives.
 * `work_order_approval_told` (#1488, 0197) remembers whom Hum told of a
 * rejection, once each, and nobody reads it back.
 * `import_proposal_claim` (#1486) marks a request for import proposals that is
 * being asked now, and is deleted with its answer.
 * `machine_event_repeat` (#1735) counts how often a machine's event came again,
 * and `machine_test` holds an Admin's test events for 7 days, apart from
 * every record. `machine_heartbeat` (#1737) is when a feed's sender was there,
 * and `machine_heartbeat_sent` tells one sent again until 2 days after both
 * the time its sender gave it and the time it came.
 */
export const BOOKKEEPING_TABLES: ReadonlyArray<string> = [
  "api_page",
  "api_request",
  "fixed_reading_event",
  "full_export",
  "full_export_part",
  "import_proposal_claim",
  "machine_event_repeat",
  "machine_heartbeat",
  "machine_heartbeat_sent",
  "machine_test",
  "pm_interval_look",
  "restore_completion",
  "restore_off",
  "work_order_approval_told",
  "webhook_command",
  "webhook_delivery",
  "webhook_event",
  "webhook_try",
];

type Column = { type: string; nullable: boolean };

const RECORD_COLUMNS: Record<string, Column> = {
  id: { type: "uuid", nullable: false },
  version: { type: "integer", nullable: false },
  field_versions: { type: "jsonb", nullable: false },
  sync_seq: { type: "bigint", nullable: false },
  sync_txid: { type: "xid8", nullable: false },
  deleted_at: { type: "timestamp with time zone", nullable: true },
  created_at: { type: "timestamp with time zone", nullable: false },
  created_by: { type: "text", nullable: false },
  updated_at: { type: "timestamp with time zone", nullable: false },
  updated_by: { type: "text", nullable: false },
};

const ADD_ONLY_COLUMNS: Record<string, Column> = {
  sync_seq: { type: "bigint", nullable: false },
  sync_txid: { type: "xid8", nullable: false },
  created_at: { type: "timestamp with time zone", nullable: false },
  created_by: { type: "text", nullable: false },
};

/** Trigger name -> function it must call. */
const RECORD_TRIGGERS: Record<string, string> = {
  hum_record_stamp: "hum_record_stamp",
  hum_record_audit: "hum_record_audit",
  hum_record_no_delete: "hum_record_no_delete",
  hum_record_no_truncate: "hum_record_no_delete",
};

const ADD_ONLY_TRIGGERS: Record<string, string> = {
  hum_add_only_no_change: "hum_add_only_no_change",
  hum_add_only_no_truncate: "hum_add_only_no_change",
  hum_add_only_stamp: "hum_add_only_stamp",
};

export interface Violation {
  table: string;
  problem: string;
  /** Which shape the table was checked against, so the message names its fix. */
  kind: "record" | "add-only";
}

/** How to build each kind of table right, ending the contract's message. */
export const CONTRACT_FIX: Record<Violation["kind"], string> = {
  record:
    "For a record table, copy `site_member` in `0002_sync.sql` and end the migration with `SELECT hum_attach_record_table('<table>')`.",
  "add-only":
    "For an add-only table, add its `hum_add_only_stamp` trigger as `0004_add_only_actor.sql` does, and copy `sync_change` in `0002_sync.sql`.",
};

/**
 * Lists every table in the schema that breaks the contract. An empty list
 * means every table carries its site (or organisation), sync and audit fields.
 */
export async function checkSchemaContract(
  pool: Pool | PoolClient,
  schema = "public",
): Promise<Violation[]> {
  const tables = (
    await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
      [schema],
    )
  ).rows.map((r) => r.table_name);

  const columns = await pool.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: "YES" | "NO";
  }>(
    `SELECT table_name, column_name, data_type, is_nullable
     FROM information_schema.columns WHERE table_schema = $1`,
    [schema],
  );
  const triggers = await pool.query<{
    table_name: string;
    trigger_name: string;
    function_name: string;
  }>(
    `SELECT c.relname AS table_name, t.tgname AS trigger_name, p.proname AS function_name
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE n.nspname = $1 AND NOT t.tgisinternal AND t.tgenabled <> 'D'`,
    [schema],
  );
  const foreignKeys = await pool.query<{
    table_name: string;
    column_name: string;
    target_table: string;
  }>(
    `SELECT c.relname AS table_name, a.attname AS column_name, tc.relname AS target_table
     FROM pg_constraint k
     JOIN pg_class c ON c.oid = k.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_class tc ON tc.oid = k.confrelid
     JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE n.nspname = $1 AND k.contype = 'f' AND array_length(k.conkey, 1) = 1`,
    [schema],
  );

  const violations: Violation[] = [];
  for (const table of tables) {
    if (
      EXEMPT_TABLES.includes(table) ||
      NOTIFICATION_TABLES.includes(table) ||
      BOOKKEEPING_TABLES.includes(table)
    )
      continue;
    const cols = new Map(
      columns.rows
        .filter((c) => c.table_name === table)
        .map((c) => [
          c.column_name,
          { type: c.data_type, nullable: c.is_nullable === "YES" },
        ]),
    );
    const trigs = new Map(
      triggers.rows
        .filter((t) => t.table_name === table)
        .map((t) => [t.trigger_name, t.function_name]),
    );
    const fks = foreignKeys.rows.filter((f) => f.table_name === table);
    const addOnly = trigs.has("hum_add_only_no_change");
    const kind = addOnly ? "add-only" : "record";
    const problem = (p: string) => violations.push({ table, problem: p, kind });

    for (const [name, want] of Object.entries(
      addOnly ? ADD_ONLY_COLUMNS : RECORD_COLUMNS,
    )) {
      const got = cols.get(name);
      if (!got) problem(`missing column ${name}`);
      else if (got.type !== want.type)
        problem(`${name} is ${got.type}, expected ${want.type}`);
      else if (got.nullable !== want.nullable)
        problem(`${name} must be ${want.nullable ? "nullable" : "NOT NULL"}`);
    }

    for (const [name, fn] of Object.entries(
      addOnly ? ADD_ONLY_TRIGGERS : RECORD_TRIGGERS,
    )) {
      const got = trigs.get(name);
      if (!got) problem(`missing trigger ${name}`);
      else if (got !== fn) problem(`trigger ${name} calls ${got}, not ${fn}`);
    }

    const scoped = (column: string, target: string) => {
      const col = cols.get(column);
      if (!col || col.nullable) return false;
      if (addOnly) return true;
      return fks.some(
        (f) => f.column_name === column && f.target_table === target,
      );
    };
    if (
      !scoped("site_id", "site") &&
      !scoped("organisation_id", "organisation")
    )
      problem(
        addOnly
          ? "needs a NOT NULL site_id or organisation_id"
          : "needs a NOT NULL site_id referencing site, or organisation_id referencing organisation (organisation-wide tables)",
      );
  }
  return violations;
}

export function formatViolations(violations: Violation[]): string {
  const kinds = new Set(violations.map((v) => v.kind));
  return [
    ...violations.map((v) => `  ${v.table}: ${v.problem}`),
    ...(["record", "add-only"] as const)
      .filter((k) => kinds.has(k))
      .map((k) => CONTRACT_FIX[k]),
  ].join("\n");
}
