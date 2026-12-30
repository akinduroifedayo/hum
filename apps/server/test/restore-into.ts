import assert from "node:assert/strict";
import type pg from "pg";

export async function restoreInto(from: pg.Pool, to: pg.Pool): Promise<void> {
  const tables = await from.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name NOT IN ('schema_migration', 'sync_epoch')`,
  );
  const client = await to.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    // A migration registers the automation rules as a reader; the copy brings its own.
    await client.query("DELETE FROM hum_event_reader");
    for (const { table_name: table } of tables.rows) {
      const rows = await from.query<{ rows: unknown }>(
        `SELECT coalesce(json_agg(t), '[]'::json) AS rows FROM "${table}" t`,
      );
      const columns = await client.query<{ names: string }>(
        `SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) AS names
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER'`,
        [table],
      );
      const names = columns.rows[0]?.names;
      assert.ok(names, table);
      await client.query(
        `INSERT INTO "${table}" (${names}) OVERRIDING SYSTEM VALUE
         SELECT ${names} FROM json_populate_recordset(NULL::"${table}", $1)`,
        [JSON.stringify(rows.rows[0]?.rows ?? [])],
      );
      const stamped = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'sync_txid'`,
        [table],
      );
      if (stamped.rowCount)
        await client.query(`UPDATE "${table}" SET sync_txid = '3'`);
    }
    const sequences = await client.query<{
      seq: string;
      tbl: string;
      col: string;
    }>(
      `SELECT pg_get_serial_sequence(format('%I', table_name), column_name) AS seq,
              table_name AS tbl, column_name AS col
       FROM information_schema.columns WHERE table_schema = 'public'
         AND pg_get_serial_sequence(format('%I', table_name), column_name) IS NOT NULL`,
    );
    for (const { seq, tbl, col } of sequences.rows)
      await client.query(
        `SELECT setval($1, coalesce((SELECT max("${col}") FROM "${tbl}"), 0) + 1, false)`,
        [seq],
      );
    await client.query(
      `SELECT setval('hum_sync_seq', (SELECT last_value FROM hum_sync_seq) + 1000000)`,
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
