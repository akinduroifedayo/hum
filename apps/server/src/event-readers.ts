import type { Pool, PoolClient } from "pg";
import type { EventChange } from "./events.ts";

/** An event as a reader gets it. What it may pass on is the reader's to decide (Event rules 3). */
export interface ReadEvent {
  id: string;
  organisation_id: string;
  site_id: string | null;
  kind: string;
  record_table: string;
  record_id: string;
  /** A person's id, `request:<id>` or `system:<name>`. */
  actor: string;
  actor_person_id: string | null;
  actor_role: string | null;
  source: string;
  made_offline: boolean;
  /** The time on the device, for a change a device sent. */
  made_at: Date | null;
  /** When it reached Hum; for a sweep's event, the time the sweep gave it. */
  created_at: Date;
  /** When the transaction that made the change began; null before migration 0184. */
  began_at: Date | null;
  /** The automation rule that caused it, which starts no other rule (Automation rule 6). */
  caused_by_rule: string | null;
  /** Null when the event's writer recorded none, as before migration 0160; `[]` when nothing changed. */
  changes: EventChange[] | null;
}

/**
 * Hands `reader` its waiting events, each in a transaction of its own that
 * also marks it read: what `handle` writes on `client` lands exactly once,
 * with the mark or not at all. `handle` must not begin, commit or roll back:
 * the transaction is `readEvents`' own. An event whose `handle` throws waits
 * and is tried again. Anything sent outside the database is not covered, so a
 * reader writes what to send and sends it later. Several servers share the
 * work (`SKIP LOCKED`). Returns how many events it read.
 */
export async function readEvents(
  pool: Pool,
  reader: string,
  handle: (client: PoolClient, event: ReadEvent) => Promise<void>,
  { limit = 100 }: { limit?: number } = {},
): Promise<number> {
  const client = await pool.connect();
  let read = 0;
  try {
    for (let i = 0; i < limit; i++) {
      await client.query("BEGIN");
      const claimed = await client.query<ReadEvent>(
        `SELECT e.id, e.organisation_id, e.site_id, e.kind, e.record_table, e.record_id,
                e.actor, e.actor_person_id, e.actor_role, e.source, e.made_offline,
                e.made_at, e.created_at, e.began_at, e.caused_by_rule, e.changes
         FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
         WHERE r.reader = $1 AND r.read_at IS NULL AND r.ready_at <= now()
         ORDER BY r.ready_at, r.event_id LIMIT 1
         FOR UPDATE OF r SKIP LOCKED`,
        [reader],
      );
      const event = claimed.rows[0];
      if (!event) {
        await client.query("COMMIT");
        break;
      }
      await client.query("SAVEPOINT read_event");
      try {
        await handle(client, event);
        await client.query(
          `UPDATE hum_event_read SET read_at = clock_timestamp()
           WHERE event_id = $1 AND reader = $2`,
          [event.id, reader],
        );
        read += 1;
      } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT read_event");
        await client.query(
          `UPDATE hum_event_read SET ready_at = clock_timestamp() + interval '5 seconds'
           WHERE event_id = $1 AND reader = $2`,
          [event.id, reader],
        );
        console.error(`${reader} could not read event ${event.id}:`, err);
      }
      await client.query("COMMIT");
    }
    return read;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
