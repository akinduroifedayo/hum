import { updateRecord, withActor } from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  checkpointReviewName,
  inRoleOrder,
  parseReviewRow,
  type Role,
  UNDO_GRACE_MS,
  UNDO_HOLD_MS,
  UNDO_MS,
  WORK_ORDER_ENTRY_TABLES,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  rolesWhenMade,
  siteVisibleTo,
} from "./access.ts";
import type { Identity } from "./auth.ts";
import type { ReadablePurchaseCommentOrders } from "./purchasing.ts";

/**
 * Hum's Undo time for one choice, in milliseconds since the epoch on the
 * server's clock. Hum takes the undo before `until`; a browser shows Undo
 * while `undoLeft` is above 0, the trip grace short of it. A hold has
 * already added its time to `until`, so a lapsed hold needs no clean-up.
 */
export interface UndoWindow {
  until: number;
  heldUntil: number | null;
}

const TRIP_MS = UNDO_GRACE_MS - UNDO_MS;

export function undoWindow(c: {
  resolved_at: Date | null;
  undo_until: Date | null;
  undo_held_until: Date | null;
}): UndoWindow {
  return {
    until:
      c.undo_until?.getTime() ??
      (c.resolved_at?.getTime() ?? 0) + UNDO_GRACE_MS,
    heldUntil: c.undo_held_until?.getTime() ?? null,
  };
}

/** The Undo time the browser shows, paused or counting down from `now`. */
export function undoLeft(w: UndoWindow, now: number, trip = TRIP_MS): number {
  return Math.max(0, w.until - trip - Math.max(now, w.heldUntil ?? now));
}

/** Holds or renews: the next `UNDO_HOLD_MS` don't count. Null once the time shown is up. */
export function holdUndo(
  w: UndoWindow,
  now: number,
  trip = TRIP_MS,
): UndoWindow | null {
  if (undoLeft(w, now, trip) === 0) return null;
  const from = Math.max(now, w.heldUntil ?? now);
  const end = now + UNDO_HOLD_MS;
  return end > from ? { until: w.until + end - from, heldUntil: end } : w;
}

/** Each late entry's author as they were then (DESIGN.md, Late entries). */
async function authorsWhenMade(
  pool: Pool,
  siteId: string,
  rows: readonly Record<string, unknown>[],
): Promise<ReviewEntry["author"][]> {
  const asked = rows.flatMap((row, index) => {
    const entry = row.detail === true ? parseReviewRow(row) : null;
    if (!entry?.detail || !entry.client_person_id) return [];
    // A fast device clock never moves an entry past Hum's receipt.
    const at = Math.min(
      ...[entry.client_made_at, entry.client_received_at]
        .map((time) => Date.parse(time ?? ""))
        .filter(Number.isFinite),
    );
    return Number.isFinite(at)
      ? [{ index, personId: entry.client_person_id, at: new Date(at) }]
      : [];
  });
  const held = await rolesWhenMade(pool, siteId, asked);
  const authors: ReviewEntry["author"][] = rows.map(() => null);
  asked.forEach(({ index }, at) => {
    const then = held[at];
    if (!then) return;
    // Either scope may have allowed the entry, so name every role they held.
    const roles = heldList(then);
    if (roles.length || then.guest)
      authors[index] = {
        roles: inRoleOrder(roles),
        guest: then.guest === true,
      };
  });
  return authors;
}

/** Releases: the unused rest of the hold counts again. */
export function releaseUndo(w: UndoWindow, now: number): UndoWindow {
  return {
    until: w.until - Math.max(0, (w.heldUntil ?? now) - now),
    heldUntil: null,
  };
}

type UndoHoldError = { error: "not_found" | "undo_unavailable" };

export function conflictVisibility(
  held: HeldRoles,
): "everyone" | "own" | "marker" {
  if (mayDo(held, "settleAnyConflict")) return "everyone";
  return mayDo(held, "settleOwnConflict") ? "own" : "marker";
}

/** Late entries store their submitted fields in the receipt. Expose the
 * note as a field to authorized readers using the database view's visibility.
 * A held count also carries its cost variance at the average it was judged on,
 * in that cost book's own currency (DESIGN.md, Discrepancy approval). Only for
 * people who read the site, who may see part costs (Labour and other cost rule
 * 7): a guest's pull uses `hum_conflict_view` itself, which has no amount. */
export function conflictViewSql(
  row: string,
  viewer: string,
  seesAll: string,
): string {
  return `(SELECT CASE WHEN ${row}.table_name = 'document_note'
                       AND ${row}.route = 'review_queue'
                       AND (visible.item ->> 'detail')::boolean
                   THEN visible.item || jsonb_build_object(
                     'field', 'note', 'client_value', visible.item -> 'entry_fields',
                     'client_made_at', nullif(visible.item ->> 'client_made_at', ''))
                   WHEN ${row}.table_name = 'part_bin_count'
                       AND ${row}.late_reason = 'count_discrepancy'
                       AND (visible.item ->> 'detail')::boolean
                   THEN visible.item || coalesce((
                     SELECT jsonb_build_object('cost_variance', jsonb_build_object(
                       'amount', round(-(judged.payload -> 'fields' ->> 'proposed_adjustment')::numeric
                                       * (judged.response ->> 'average')::numeric, 4)::text,
                       'currency', book.currency))
                     FROM sync_change judged
                     JOIN part_bin bin ON bin.id = (judged.payload -> 'fields' ->> 'bin')::uuid
                     JOIN part_site_cost book ON book.site_id = judged.site_id
                       AND book.part_id = bin.part_id AND book.deleted_at IS NULL
                     WHERE judged.change_id = ${row}.change_id
                       AND judged.response ->> 'average' IS NOT NULL), '{}'::jsonb)
                   ELSE visible.item END
           FROM hum_conflict_view(${row}, ${viewer}, ${seesAll}) AS visible(item))`;
}

function entryFields(row: Record<string, unknown>): string[] {
  const entry = parseReviewRow(row);
  return entry?.detail ? Object.keys(entry.fields) : [];
}

/** A conflict row as `hum_conflict_view` projects it, with the record as it is now. */
export interface InboxConflict {
  row: Record<string, unknown>;
  record: {
    code: string | null;
    name: string | null;
    value: unknown;
    /** The field's version now: what a choice sends as `seen`. */
    field_version: number;
  } | null;
}

/** This browser's choice that reached Hum after someone settled first. */
export interface SettledFirst {
  row: Record<string, unknown>;
  record: { code: string | null; name: string | null } | null;
  change_id: string;
  fields: Record<string, unknown>;
  made_at: string;
  made_offline: boolean;
  received_at: string;
}

interface InboxRefusal {
  change_id: string;
  site_id: string;
  table_name: "asset" | "location";
  record_id: string;
  op: "create" | "update" | "command";
  fields: Record<string, unknown>;
  base: Record<string, number>;
  reason: string;
  received_at: string;
  record: {
    code: string;
    name: string;
    field_versions: Record<string, number>;
  } | null;
}

export interface ReviewEntry {
  row: Record<string, unknown>;
  retirement: { actor: string; reason: string | null } | null;
  /** The author's roles at the site when they made the entry, or their guest login. Null when Hum doesn't know or the viewer may not see details. */
  author: { roles: Role[]; guest: boolean } | null;
  record: {
    code: string | null;
    name: string | null;
    state: string | null;
    location_id: string | null;
    current_fields: Record<string, unknown>;
    /** The record's version now: what an accept sends as `seen`. */
    version: number;
    /** The work order an entry belongs to (#177): it shows on that work order. */
    work_order_id: string | null;
    asset_retired: boolean;
  } | null;
}

export interface ConflictsView {
  /** Every open conflict at the site: details only where Foundation rule 14 allows. */
  open: InboxConflict[];
  /**
   * Every open late entry at the site, and the person's own decided ones:
   * details only for their author and whoever works the review queue.
   */
  review: ReviewEntry[];
  refused: InboxRefusal[];
  settled_first: SettledFirst[];
  may_settle_own: boolean;
  sees_all: boolean;
}

export interface ConflictsService {
  list(
    who: Identity,
    siteId: string,
  ): Promise<ConflictsView | { error: "not_found" }>;
  /**
   * Pauses (`hold`) or resumes the Undo time of the person's current choice
   * from the browser that made it, and answers the time it shows now.
   */
  holdUndo(
    who: Identity,
    conflictId: string,
    changeId: string,
    hold: boolean,
  ): Promise<{ left_ms: number; held: boolean } | UndoHoldError>;
}

/** The purchase order a late comment or version belongs to, including a post still in review. */
export function reviewPurchaseOrderSql(row: string) {
  return `(SELECT CASE sent.table_name
    WHEN 'comment' THEN lower(sent.payload -> 'fields' ->> 'purchase_order_id')
    WHEN 'comment_version' THEN coalesce(
      (SELECT c.purchase_order_id::text FROM comment c
       WHERE c.id::text = lower(sent.payload -> 'fields' ->> 'comment_id')
         AND c.site_id = sent.site_id),
      (SELECT lower(post.payload -> 'fields' ->> 'purchase_order_id')
       FROM sync_change post
       WHERE post.table_name = 'comment' AND post.outcome = 'late'
         AND post.record_id::text = lower(sent.payload -> 'fields' ->> 'comment_id')
         AND post.site_id = sent.site_id AND post.person_id = sent.person_id
       ORDER BY post.sync_seq DESC LIMIT 1))
    END FROM sync_change sent WHERE sent.change_id = ${row}.change_id)`;
}

export function reviewPurchaseVisibleSql(row: string, allowed: string) {
  return `(${row}.table_name NOT IN ('comment', 'comment_version') OR NOT EXISTS (
    SELECT 1 FROM (SELECT ${reviewPurchaseOrderSql(row)} AS id) purchase
    WHERE purchase.id IS NOT NULL AND purchase.id <> ALL(${allowed}::text[])
  ))`;
}

/** The work order a time entry or file was made for, by its sent change (#158, #177). */
const entryWorkOrderSql = (
  field: "work_order_id" | "repair_work_order_id",
) => `(
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title,
                              'state', CASE WHEN ch.payload -> 'fields' ->> 'comment_id' IS NULL THEN w.status END,
                              'asset_retired', ch.payload -> 'fields' ->> 'comment_id' IS NULL AND a.state = 'retired', 'version', 0,
                              'field_versions', '{}'::jsonb)
    FROM sync_change ch
    JOIN work_order w ON w.id::text = lower(ch.payload -> 'fields' ->> '${field}')
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    WHERE ch.change_id = c.change_id AND w.site_id = c.site_id)`;

const ENTRY_WORK_ORDER_SQL = entryWorkOrderSql("work_order_id");

/**
 * A route's checkpoint result or step (#522): its work order, named by the
 * checkpoint, with the checkpoint's asset's Retired.
 */
const CHECKPOINT_ENTRY_SQL = `(
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title, 'state', w.status,
                              'asset_retired', a.state = 'retired', 'version', 0,
                              'field_versions', '{}'::jsonb,
                              'checkpoint', CASE WHEN k.id IS NOT NULL THEN
                                jsonb_build_object('position', k.position, 'name', a.name, 'code', a.code) END)
    FROM sync_change ch
    JOIN work_order w ON w.id::text = ch.payload -> 'fields' ->> 'work_order_id'
    LEFT JOIN checklist_step s ON s.work_order_id = w.id
      AND s.id::text = ch.payload -> 'fields' ->> 'step_id'
    LEFT JOIN work_order_checkpoint k ON k.work_order_id = w.id
      AND (k.id::text = ch.payload -> 'fields' ->> 'checkpoint_id' OR k.id = s.checkpoint_id)
    LEFT JOIN asset a ON a.id = coalesce(k.asset_id, w.asset_id) AND a.site_id = w.site_id
    WHERE ch.change_id = c.change_id AND w.site_id = c.site_id)`;

const RECORD_SQL = `CASE c.table_name
  WHEN 'asset' THEN (SELECT to_jsonb(a) FROM asset a WHERE a.id = c.record_id AND a.site_id = c.site_id)
  WHEN 'location' THEN (SELECT to_jsonb(l) FROM location l WHERE l.id = c.record_id AND l.site_id = c.site_id)
  WHEN 'work_order' THEN (
    SELECT to_jsonb(w) || jsonb_build_object('name', w.title, 'state', w.status, 'asset_retired', a.state = 'retired')
    FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id WHERE w.id = c.record_id AND w.site_id = c.site_id)
  WHEN 'work_order_closeout' THEN (
    SELECT coalesce(to_jsonb(co), jsonb_build_object('version', 0, 'field_versions', '{}'::jsonb))
      || jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title, 'state', w.status, 'asset_retired', a.state = 'retired')
    FROM work_order w
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    LEFT JOIN work_order_closeout co ON co.id = w.id AND co.site_id = w.site_id
    WHERE w.id = c.record_id AND w.site_id = c.site_id)
  WHEN 'serial_spare_action' THEN (
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title,
      'state', w.status, 'asset_retired', a.state = 'retired',
      'version', coalesce(ins.version, 0), 'field_versions', coalesce(ins.field_versions, '{}'::jsonb),
      'outcome', ins.outcome)
    FROM sync_change ch
    JOIN serial_spare_repair_cycle rc ON rc.site_id = c.site_id
      AND rc.id::text = lower(ch.payload -> 'fields' ->> 'cycle_id')
    JOIN work_order w ON w.id = rc.repair_work_order_id AND w.site_id = rc.site_id
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    LEFT JOIN serial_spare_action ins ON ins.id = c.record_id AND ins.site_id = c.site_id
    WHERE ch.change_id = c.change_id AND ch.site_id = c.site_id)
  WHEN 'serial_spare_repair_cycle' THEN ${entryWorkOrderSql("repair_work_order_id")}
  WHEN 'part_bin_count' THEN (
    SELECT jsonb_build_object('id', b.id, 'code', p.code, 'name', p.name || ' · ' || sb.name,
      'version', 0, 'field_versions', '{}'::jsonb)
    FROM sync_change ch
    JOIN part_bin b ON b.id::text = coalesce(
      ch.payload -> 'fields' ->> 'bin', ch.payload -> 'fields' ->> 'part_bin_id'
    ) AND b.site_id = c.site_id
    JOIN part p ON p.id = b.part_id
    JOIN storeroom_bin sb ON sb.id = b.bin_id
    WHERE ch.change_id = c.change_id AND b.deleted_at IS NULL
  )
  WHEN 'part_movement' THEN (
    SELECT to_jsonb(m) || jsonb_build_object('code', p.code, 'name', p.name,
      'state', w.status, 'asset_retired', a.state = 'retired', 'work_order_code', w.code,
      'amount', m.amount::text)
    FROM part_movement m JOIN part p ON p.id = m.part_id
    LEFT JOIN work_order w ON w.id = m.work_order_id
    LEFT JOIN asset a ON a.id = m.asset_id
    WHERE m.id = c.record_id AND m.site_id = c.site_id)
  WHEN 'work_order_time' THEN ${ENTRY_WORK_ORDER_SQL}
  WHEN 'media' THEN ${ENTRY_WORK_ORDER_SQL}
  WHEN 'meter_reading' THEN (SELECT jsonb_build_object('name', m.name, 'version',0,'field_versions','{}'::jsonb,'id',r.work_order_id,
      'checkpoint', CASE WHEN k.id IS NOT NULL THEN jsonb_build_object('position', k.position, 'name', a.name, 'code', a.code) END)
    FROM meter_reading r JOIN meter m ON m.id=r.meter_id AND m.site_id=r.site_id
    LEFT JOIN work_order_checkpoint k ON k.work_order_id=r.work_order_id AND k.asset_id=m.asset_id AND k.deleted_at IS NULL
    LEFT JOIN asset a ON a.id=k.asset_id
    WHERE r.id=c.record_id AND r.site_id=c.site_id)
  WHEN 'checklist_result' THEN ${CHECKPOINT_ENTRY_SQL}
  WHEN 'checkpoint_result' THEN ${CHECKPOINT_ENTRY_SQL}
  WHEN 'checklist_signoff' THEN ${ENTRY_WORK_ORDER_SQL}
  WHEN 'document_note' THEN (
    SELECT jsonb_build_object('name', ch.payload -> 'fields' ->> 'title', 'version', 0)
    FROM sync_change ch WHERE ch.change_id = c.change_id)
  WHEN 'request' THEN (
    SELECT jsonb_build_object('name', r.description, 'state', r.state,
                              'location_id', r.location_id, 'version', r.version)
    FROM request r WHERE r.id = c.record_id AND r.site_id = c.site_id)
END`;

const REFUSAL_RECORD_SQL = `CASE ch.table_name
  WHEN 'asset' THEN (
    SELECT jsonb_build_object('code', a.code, 'name', a.name, 'field_versions', a.field_versions)
    FROM asset a WHERE a.id = ch.record_id AND a.site_id = ch.site_id)
  WHEN 'location' THEN (
    SELECT jsonb_build_object('code', l.code, 'name', l.name, 'name_message_key', l.name_message_key, 'field_versions', l.field_versions)
    FROM location l WHERE l.id = ch.record_id AND l.site_id = ch.site_id)
  WHEN 'work_order_closeout' THEN (
    SELECT jsonb_build_object('code', w.code, 'name', w.title,
                              'field_versions', coalesce(co.field_versions, '{}'::jsonb))
    FROM work_order w
    LEFT JOIN work_order_closeout co ON co.id = w.id AND co.site_id = w.site_id
    WHERE w.id = ch.record_id AND w.site_id = ch.site_id)
END`;

/** A review entry's record name: a route's checkpoint by its number and asset (#522). */
function reviewName(record: Record<string, unknown>): string | null {
  const checkpoint = record.checkpoint as
    | { position: number; name: string; code: string }
    | null
    | undefined;
  if (checkpoint) return checkpointReviewName(checkpoint.position, checkpoint);
  return recordText(
    record.name_message_key,
    typeof record.name === "string" ? record.name : null,
  );
}

/**
 * The web's Conflict Inbox reads (#76). Choices go through
 * `POST /api/sync/push`, the phone's path, so both apply them the same way.
 */
export function createConflictsService({
  pool,
  now = Date.now,
  readablePurchaseCommentOrders,
}: {
  pool: Pool;
  readablePurchaseCommentOrders?: ReadablePurchaseCommentOrders;
  now?: () => number;
}): ConflictsService {
  return {
    holdUndo: (who, conflictId, changeId, hold) =>
      withActor(pool, who.person_id, async (tx) => {
        // The conflict row lock settle and undo take, so they see each other.
        const found = await tx.client.query<{
          site_id: string;
          status: string;
          resolved_by: string | null;
          resolved_change_id: string | null;
          resolved_at: Date | null;
          undo_until: Date | null;
          undo_held_until: Date | null;
          device_id: string | null;
        }>(
          `SELECT c.site_id, c.status, c.resolved_by, c.resolved_change_id, c.resolved_at,
                  c.undo_until, c.undo_held_until, ch.device_id
           FROM sync_conflict c
           LEFT JOIN sync_change ch ON ch.change_id = c.resolved_change_id
           WHERE c.id = $1 AND c.route = 'conflict_inbox' FOR UPDATE OF c`,
          [conflictId],
        );
        const c = found.rows[0];
        if (!c) return { error: "not_found" };
        const held = await rolesAt(tx.client, who.person_id, c.site_id);
        if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
        const t = now();
        const was = undoWindow(c);
        if (
          !mayDo(held, "settleOwnConflict") ||
          c.status !== "resolved" ||
          c.resolved_change_id !== changeId ||
          c.resolved_by !== who.person_id ||
          c.device_id !== who.device_id ||
          t >= was.until
        )
          return { error: "undo_unavailable" };
        const next = hold ? holdUndo(was, t) : releaseUndo(was, t);
        if (!next) return { error: "undo_unavailable" };
        if (next.until !== was.until || next.heldUntil !== was.heldUntil)
          await updateRecord(tx, "sync_conflict", conflictId, {
            undo_until: new Date(next.until),
            undo_held_until:
              next.heldUntil === null ? null : new Date(next.heldUntil),
          });
        return { left_ms: undoLeft(next, t), held: next.heldUntil !== null };
      }),

    async list(who, siteId) {
      const site = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [who.person_id, siteId],
      );
      if (!site.rowCount) return { error: "not_found" };
      const held = await rolesAt(pool, who.person_id, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      const visibility = conflictVisibility(held);
      const seesAll = visibility === "everyone";
      const viewer = visibility === "marker" ? "" : who.person_id;
      const open = await pool.query<{
        row: Record<string, unknown>;
        record: Record<string, unknown> | null;
        field: string;
      }>(
        `SELECT hum_conflict_view(c, $2, $3) AS row, ${RECORD_SQL} AS record, c.field
         FROM sync_conflict c
         WHERE c.site_id = $1 AND c.status = 'open' AND c.route = 'conflict_inbox'
         ORDER BY c.created_at, c.id`,
        [siteId, viewer, seesAll],
      );
      const orderIds =
        (await readablePurchaseCommentOrders?.(pool, who.person_id, siteId)) ??
        [];
      const review = await pool.query<{
        row: Record<string, unknown>;
        record: Record<string, unknown> | null;
        retirement: ReviewEntry["retirement"];
      }>(
        `SELECT ${conflictViewSql("c", "$2", "$3")} AS row, ${RECORD_SQL} AS record,
                (SELECT jsonb_build_object('actor', e.actor_name, 'reason', e.reason)
                 FROM asset_event e
                 WHERE c.late_reason = 'retired' AND e.asset_id = c.record_id
                   AND e.site_id = c.site_id AND e.to_state = 'retired'
                   AND e.created_at >= c.late_at
                   AND e.created_at < c.late_at + interval '1 millisecond'
                 ORDER BY e.id LIMIT 1) AS retirement
         FROM sync_conflict c
         WHERE c.site_id = $1 AND c.route = 'review_queue'
           AND ${reviewPurchaseVisibleSql("c", "$4")}
           AND (c.status = 'open' OR c.client_person_id = $2
             OR ($3 AND c.resolved_by = $2 AND c.undo_until IS NOT NULL))
         ORDER BY c.created_at, c.id`,
        [siteId, who.person_id, seesAll, orderIds],
      );
      const authors = await authorsWhenMade(
        pool,
        siteId,
        review.rows.map(({ row }) => row),
      );
      const late = await pool.query<{
        row: Record<string, unknown>;
        record: Record<string, unknown> | null;
        change_id: string;
        fields: Record<string, unknown>;
        made_at: string;
        made_offline: boolean | null;
        received_at: Date;
      }>(
        `SELECT hum_conflict_view(c, $2, $3) AS row, ${RECORD_SQL} AS record, ch.change_id,
                ch.payload -> 'fields' AS fields, ch.payload ->> 'made_at' AS made_at,
                (ch.payload ->> 'made_offline')::boolean AS made_offline,
                ch.created_at AS received_at
         FROM sync_change ch
         JOIN sync_conflict c ON c.id = ch.record_id
         WHERE c.site_id = $1 AND ch.person_id = $2 AND ch.device_id = $4
           AND ch.table_name = 'sync_conflict' AND ch.outcome = 'refused'
           AND ch.response ->> 'reason' = 'settled_first'
           AND NOT EXISTS (
             SELECT 1 FROM sync_change d
             WHERE d.person_id = $2 AND d.outcome = 'applied'
               AND hum_refusal_target(d) = ch.change_id)
         ORDER BY ch.created_at`,
        [siteId, viewer, seesAll, who.device_id],
      );
      const refused = await pool.query<
        Omit<InboxRefusal, "received_at"> & { received_at: Date }
      >(
        `SELECT ch.change_id, ch.site_id, ch.table_name, ch.record_id, ch.payload ->> 'op' AS op,
                ch.payload -> 'fields' AS fields, ch.payload -> 'base' AS base,
                ch.response ->> 'reason' AS reason,
                ch.created_at AS received_at, ${REFUSAL_RECORD_SQL} AS record
         FROM sync_change ch
         WHERE ch.site_id = $1 AND ch.person_id = $2 AND ch.outcome = 'refused'
           AND ch.table_name IN ('asset', 'location')
           AND ch.payload ->> 'op' IN ('create', 'update', 'command')
           AND ch.response ->> 'reason' <> 'not_a_member'
           AND ch.response ->> 'detail' IS DISTINCT FROM 'not_resendable'
           AND NOT EXISTS (
             SELECT 1 FROM sync_change action
             WHERE action.site_id = ch.site_id AND action.person_id = ch.person_id
               AND action.table_name = ch.table_name AND action.record_id = ch.record_id
               AND hum_refusal_target(action) = ch.change_id)
         ORDER BY ch.created_at, ch.change_id`,
        // A Viewer still discards their own (WO rule 21).
        [siteId, who.person_id],
      );
      return {
        open: open.rows.map(({ row, record, field }) => ({
          row,
          record: record && {
            code: typeof record.code === "string" ? record.code : null,
            name: recordText(
              record.name_message_key,
              typeof record.name === "string" ? record.name : null,
            ),
            value: record[field] ?? null,
            field_version: Number(
              (record.field_versions as Record<string, number> | undefined)?.[
                field
              ] ?? 0,
            ),
          },
        })),
        review: review.rows.map(({ row, record, retirement }, at) => ({
          row,
          retirement,
          author: authors[at] ?? null,
          record:
            record &&
            (row.detail === true ||
              (row.table_name !== "request" &&
                row.table_name !== "document_note"))
              ? {
                  code: typeof record.code === "string" ? record.code : null,
                  name: reviewName(record),
                  state: typeof record.state === "string" ? record.state : null,
                  location_id:
                    typeof record.location_id === "string"
                      ? record.location_id
                      : null,
                  current_fields: Object.fromEntries(
                    [
                      ...entryFields(row),
                      ...(row.table_name === "part_movement" &&
                      row.detail === true
                        ? [
                            "amount",
                            "currency",
                            "issue_id",
                            "pending",
                            "quantity",
                            "work_order_code",
                          ]
                        : []),
                    ]
                      .filter((field) => Object.hasOwn(record, field))
                      .map((field) => [field, record[field]]),
                  ),
                  version: Number(record.version ?? 0),
                  asset_retired: record.asset_retired === true,
                  work_order_id:
                    row.table_name === "part_movement" &&
                    typeof record.work_order_id === "string"
                      ? record.work_order_id
                      : WORK_ORDER_ENTRY_TABLES.includes(
                            String(row.table_name),
                          ) && typeof record.id === "string"
                        ? record.id
                        : null,
                }
              : null,
        })),
        refused: refused.rows.map((row) => ({
          ...row,
          received_at: row.received_at.toISOString(),
        })),
        settled_first: late.rows.map((r) => ({
          row: r.row,
          record: r.record && {
            code: typeof r.record.code === "string" ? r.record.code : null,
            name: recordText(
              r.record.name_message_key,
              typeof r.record.name === "string" ? r.record.name : null,
            ),
          },
          change_id: r.change_id,
          fields: r.fields,
          made_at: r.made_at,
          made_offline: r.made_offline === true,
          received_at: r.received_at.toISOString(),
        })),
        may_settle_own: visibility !== "marker",
        sees_all: seesAll,
      };
    },
  };
}
