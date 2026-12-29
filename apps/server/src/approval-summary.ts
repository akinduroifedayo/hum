import { withActor } from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { APPROVAL_UPGRADE_SUMMARY } from "./approval-notices.ts";
import { APPROVAL_UPGRADE_ACTOR } from "./approval-upgrade.ts";
import { waitingNow } from "./approvals-waiting.ts";
import { emitForSender } from "./events.ts";
import { restoredFrom } from "./since-restore.ts";

/**
 * The upgrade summary (Ife, 2026-12-26, #1481): work the upgrade made wait
 * (`approval-upgrade.ts`) tells nobody one by one. Each person who can decide
 * any of it gets one notice for all of it at a site.
 *
 * It covers the approvals the upgrade asked that no summary names yet, found
 * by who asked them and not by time, in the way of `pm-summary.ts`. One sweep
 * at a time per site, so a restart or a second server writes no other. The
 * server runs it once its holds are all in, and again until it goes through:
 * a summary that fails never touches a hold.
 *
 * What already waited when a restore ran, or began to wait in it, is in none:
 * a restore tells nobody (#1487, Event rules 5).
 */

type Db = Pool | PoolClient;

/**
 * What waits at the site because of the upgrade and is in no summary. Hum
 * removes events after 90 days (`hum_prune_notifications`), so an approval
 * older than that may have had its summary, and is left alone.
 */
async function uncovered(db: Db, site: string): Promise<string[]> {
  const restored = await restoredFrom(db);
  const { rows } = await db.query<{ id: string }>(
    `SELECT a.id FROM work_order_approval a
     WHERE a.site_id = $1 AND a.created_by = $2 AND a.state = 'waiting'
       AND a.created_at >= now() - interval '90 days'
       AND ($4::bigint IS NULL OR EXISTS (
         SELECT 1 FROM audit_entry made
         WHERE made.table_name = 'work_order_approval' AND made.record_id = a.id
           AND made.action = 'create' AND made.id > $4))
       AND a.id NOT IN (
         SELECT named::uuid FROM hum_event s
         CROSS JOIN LATERAL jsonb_object_keys(s.payload -> 'approvals') named
         WHERE s.kind = $3 AND s.site_id = $1 AND s.record_id = $1)
     ORDER BY a.created_at, a.id`,
    [
      site,
      APPROVAL_UPGRADE_ACTOR,
      APPROVAL_UPGRADE_SUMMARY,
      restored?.entry ?? null,
    ],
  );
  return rows.map(({ id }) => id);
}

/** Who has heard of each of these approvals in a notice of its own, as after a reassignment. */
async function toldAlready(
  db: Db,
  approvals: readonly string[],
): Promise<(approval: string, person: string) => boolean> {
  const { rows } = await db.query<{ told: string }>(
    `SELECT (e.payload ->> 'approval_id') || person AS told
     FROM hum_event e
     CROSS JOIN LATERAL jsonb_array_elements_text(e.payload -> 'waits') person
     WHERE e.payload ->> 'approval_id' = ANY ($1::text[])`,
    [approvals],
  );
  const told = new Set(rows.map((row) => row.told));
  return (approval, person) => told.has(approval + person);
}

async function summarise(pool: Pool, site: string): Promise<boolean> {
  return withActor(pool, APPROVAL_UPGRADE_ACTOR, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('approval_upgrade_summary:' || $1, 0))",
      [site],
    );
    const ids = await uncovered(tx.client, site);
    if (ids.length === 0) return false;
    const told = await toldAlready(tx.client, ids);
    const waiting = new Map(
      (await waitingNow(tx.client, { site })).map((now) => [
        now.approval.id,
        now.deciders,
      ]),
    );
    await emitForSender(tx, {
      kind: APPROVAL_UPGRADE_SUMMARY,
      table: "site",
      siteId: site,
      recordId: site,
      payload: {
        // Who could decide each one, so waiting to be sent adds nobody.
        approvals: Object.fromEntries(
          ids.map((id) => [
            id,
            (waiting.get(id) ?? [])
              .map((person) => person.id)
              .filter((person) => !told(id, person)),
          ]),
        ),
      },
    });
    return true;
  });
}

/** Writes each site's summary of what the upgrade asked and none names yet. Returns how many it wrote. */
export async function sumUpUpgrade(pool: Pool): Promise<number> {
  const { rows } = await pool.query<{ site_id: string }>(
    `SELECT DISTINCT a.site_id FROM work_order_approval a JOIN site s ON s.id = a.site_id
     WHERE a.created_by = $1 AND a.state = 'waiting' AND s.deleted_at IS NULL
     ORDER BY a.site_id`,
    [APPROVAL_UPGRADE_ACTOR],
  );
  let written = 0;
  for (const { site_id } of rows)
    if (await summarise(pool, site_id)) written += 1;
  return written;
}
