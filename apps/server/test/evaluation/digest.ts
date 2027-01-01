import { createHash } from "node:crypto";
import type { Pool } from "pg";

/**
 * One line that stands for everything Hum knows about the plant. Two copies
 * with the same digest hold the same records, whatever ids and clocks they got.
 */

/** Who is signed in, what was sent out, and which install this is. */
const LEFT_OUT = new Set([
  "sync_epoch",
  "sync_era",
  "auth_session",
  "sign_in_failure",
  "api_request",
  "api_page",
  "hum_event_read",
  "hum_event_reader",
  "restore_completion",
]);

/** Kept as how many of each, since each row repeats another table's values. */
const COUNTED: Record<string, string> = {
  audit_entry: "table_name || ' ' || action",
  hum_event: "kind",
};

/** Set by the database's own clock or sequence, so new on every reset. */
const STAMPED = new Set([
  "sync_seq",
  "sync_txid",
  "created_at",
  "updated_at",
  "status_since",
  "applied_at",
  "verified_at",
  "decided_at",
  "password_hash",
  "link_hash",
]);

/** Who answered about a stop counts, and when Hum kept the answer doesn't. */
const answeredBy = (stamps: unknown) =>
  Object.entries(stamps as Record<string, Record<string, unknown>>).map(
    ([answer, { at: _, ...stamp }]) => [answer, stamp],
  );

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

export async function logicalRows(pool: Pool): Promise<Map<string, string[]>> {
  const { rows: tables } = await pool.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public' ORDER BY tablename`,
  );
  const held = new Map<string, { id: unknown; text: string }[]>();
  for (const { name } of tables) {
    if (LEFT_OUT.has(name)) continue;
    const counted = COUNTED[name];
    const { rows } = await pool.query<{ row: Record<string, unknown> }>(
      counted
        ? `SELECT jsonb_build_object('of', ${counted}, 'n', count(*)) AS row
           FROM ${name} GROUP BY ${counted}`
        : `SELECT to_jsonb(r) AS row FROM ${name} r`,
    );
    held.set(
      name,
      rows.map(({ row }) => ({
        id: row.id,
        text: JSON.stringify(
          Object.entries(row)
            .filter(([column]) => !STAMPED.has(column))
            // That a record was removed counts, and when doesn't.
            .map(([column, value]) =>
              column === "deleted_at"
                ? [column, value !== null]
                : column === "answered"
                  ? [column, answeredBy(value)]
                  : [column, value],
            )
            .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
        ),
      })),
    );
  }
  // Hum picks some ids itself. Each is replaced by what its record says, so
  // the same link still reads the same.
  const meaning = new Map<unknown, string>();
  for (const [table, rows] of held)
    for (const { id, text } of rows)
      if (typeof id === "string")
        meaning.set(
          id,
          sha(`${table} ${text.replace(UUID, "#")}`).slice(0, 16),
        );
  return new Map(
    [...held].map(([table, rows]) => [
      table,
      rows
        .map(({ text }) =>
          text.replace(UUID, (id) => meaning.get(id) ?? "unknown"),
        )
        .sort(),
    ]),
  );
}

export async function digestOf(pool: Pool): Promise<string> {
  const hash = createHash("sha256");
  for (const [table, rows] of await logicalRows(pool))
    hash.update(`${table}\n${rows.join("\n")}\n`);
  return hash.digest("hex");
}
