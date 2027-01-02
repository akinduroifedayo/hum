import type { ActorTx } from "@hum/db";
import { parseLateChoice } from "@hum/session";
import type { Change, Json } from "@hum/sync";

export const UUID_TEXT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A field of the change that holds an id, or null. */
export function idField(change: Change, name: string): string | null {
  const value = change.fields[name];
  return typeof value === "string" && UUID_TEXT.test(value) ? value : null;
}

/** The work order a created entry names (#177), or null. */
export function createdForWorkOrder(change: Change): string | null {
  return change.op === "create" ? idField(change, "work_order_id") : null;
}

/** A guest's own create on the work order it names (#176). */
export function guestCreatesOn(_tx: ActorTx, change: Change): string | null {
  return createdForWorkOrder(change);
}

/** The work order an inbox record is, or belongs to, by its id. */
export function recordWorkOrder(record: Record<string, unknown>) {
  return typeof record.id === "string" ? record.id : null;
}

/** The site's asset lock, which every asset command and create takes before any row lock. */
export async function lockAssets(tx: ActorTx, siteId: string): Promise<void> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
    [siteId],
  );
}

/** Locks the clash a late clash choice settles. Whether it was one. */
export async function lockLateChoice(
  tx: ActorTx,
  conflict: { late_choice: Json },
  sent: Change,
): Promise<boolean> {
  if (!parseLateChoice(conflict.late_choice)) return false;
  await tx.client.query(
    "SELECT 1 FROM sync_conflict WHERE id = $1 FOR UPDATE",
    [sent.record_id],
  );
  return true;
}

/** A member's or guest's name to show, and whether their access stands; never an email. */
export const PERSON_NAME = `(SELECT jsonb_build_object('person_name', p.name,
    'active', p.access_ended_at IS NULL AND p.deleted_at IS NULL)
  FROM person p WHERE p.id::text = x.person_id::text)`;

/** The work orders assigned to the guest: `$1` is the site and `$5` the guest. */
export const GUEST_ASSIGNED = `(SELECT w.id FROM work_order w
  WHERE w.site_id = $1 AND w.undone_at IS NULL AND w.assignee_ids ? $5::text)`;

/** The stops' assets on the route work orders assigned to the guest (#522). */
export const GUEST_STOP_ASSETS = `(SELECT c.asset_id FROM work_order_checkpoint c
  WHERE c.site_id = $1 AND c.deleted_at IS NULL AND c.work_order_id IN ${GUEST_ASSIGNED})`;

/**
 * The work order an entry was made for, by its sent change (#158, #177): the
 * first of these fields it has.
 */
export const entryWorkOrderSql = (
  ...fields: ("work_order_id" | "repair_work_order_id" | "repair_id")[]
) => `(
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title,
                              'state', CASE WHEN ch.payload -> 'fields' ->> 'comment_id' IS NULL THEN w.status END,
                              'asset_retired', ch.payload -> 'fields' ->> 'comment_id' IS NULL AND a.state = 'retired', 'version', 0,
                              'field_versions', '{}'::jsonb)
    FROM sync_change ch
    JOIN work_order w ON w.id::text = lower(coalesce(${fields.map((field) => `ch.payload -> 'fields' ->> '${field}'`).join(", ")}))
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    WHERE ch.change_id = c.change_id AND w.site_id = c.site_id)`;
