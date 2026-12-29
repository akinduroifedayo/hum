import type { ActorTx } from "@hum/db";
import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationKind,
  type WorkOrderStatus,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

/**
 * The one event list's writer (#413, Notifications rules 2, 12 and 13).
 * `emitEvent` writes a `hum_event` inside the authority function's own
 * transaction, so an event exists exactly when its change does, and a change
 * that rolls back raises nothing. A quiet change, such as an import, raises
 * none (rule 12, Event rules 5). Source
 * 'agent' is an outside agent acting with its key (#571), never Hum's own
 * AI, whose writes are a person's confirm or Hum's ('hum'); an outside
 * agent's granted write raises what a person's same change would, and its
 * own events tell nobody (rule 13). The dispatcher in `./notifications.ts`
 * turns events into notifications.
 */

type Db = Pool | PoolClient;
export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

type RecordEventKind =
  | "work_order_created"
  | "work_order_status_moved"
  | `${"asset" | "location" | "pm"}_${"created" | "changed"}`;
type EmittedKind = Exclude<NotificationKind, RecordEventKind>;

/** A kind whose event may be about more than one table names its table; any other may not. */
type EventRecord = {
  [K in EmittedKind]: (typeof NOTIFICATION_EVENTS)[K]["record"] extends readonly (infer T)[]
    ? { kind: K; recordTable: T }
    : { kind: K; recordTable?: never };
}[EmittedKind];

/** Another record the event's change wrote in this transaction. */
export interface ChangedRecord {
  table: string;
  id: string;
  /**
   * The row this new one takes over from, for details kept as a new row each
   * time (a comment's versions, an order's terms): the values before are its.
   */
  replaces?: string;
  /** Fields no reader gets: Hum's own copies of values, or what would name a request's sender. */
  omit?: readonly string[];
  /** Told as if made now, with everything it holds: it was kept back when it was written. */
  whole?: true;
}

/**
 * One record an event's change touched. Values keep their type. A record the
 * change made has null before each. Secrets are never here. A reader leaves
 * out what its role may not see by `table`, `site_id` and field name (Event
 * rules 3).
 */
export interface EventChange {
  table: string;
  record_id: string;
  /** The audit entry that holds the values after. */
  audit_entry_id: number;
  site_id: string | null;
  fields: Record<string, { before: Json; after: Json }>;
}

export type NewEvent = EventRecord & {
  recordId: string;
  /**
   * What the notifications sender needs, and only it. Ids and short codes
   * only: never notes, costs, photos or a requester's details (rule 8).
   */
  payload?: Record<string, Json>;
  /** The other records the change wrote. The event's own record is always read, unless `only`. */
  changed?: readonly ChangedRecord[];
  /** The change is in `changed` alone, so another event of the transaction tells the record's own. */
  only?: true;
  /** When it happened, for a sweep that runs on its own clock; else now. */
  at?: Date;
} & (
    | { siteId: string; organisationId?: never }
    | { siteId: null; organisationId: string }
  );

/**
 * The `EventChange` list for `$8` (`ChangedRecord`s), from this transaction's
 * audit entries: the values before its first write to a record against those
 * after its latest. When an earlier event of this transaction reported the
 * record and it was written again since, the values before are the ones that
 * event left, so this one doesn't repeat them. `created_at = now()` finds
 * those events: it is the transaction's own time. A record's own lock keeps other transactions from adding entries between
 * ours, so ours are the ones after the last of theirs.
 */
const CHANGES = `
  SELECT coalesce(jsonb_agg(jsonb_build_object('table', c.tbl, 'record_id', c.id,
                                               'audit_entry_id', c.entry,
                                               'site_id', c.site_id, 'fields', c.fields)
                            ORDER BY c.at), '[]')
  FROM (
    SELECT r.at, r.tbl, r.id, latest.id AS entry, latest.site_id, (
      SELECT jsonb_object_agg(k, jsonb_build_object('before', was.value -> k,
                                                    'after', latest.after_value -> k))
      FROM jsonb_object_keys(latest.after_value) k
      WHERE k <> 'id'
        AND k <> ALL (hum_system_columns() || hum_redacted_columns(r.tbl))
        AND NOT coalesce(r.omit ? k, false)
        AND coalesce(was.value -> k, 'null') <> latest.after_value -> k) AS fields
    FROM (SELECT at, e ->> 'table' AS tbl, (e ->> 'id')::uuid AS id,
                 (e ->> 'replaces')::uuid AS replaces, e -> 'omit' AS omit,
                 coalesce((e ->> 'whole')::boolean, false) AS whole
          FROM jsonb_array_elements($8::jsonb) WITH ORDINALITY AS x(e, at)) r
    CROSS JOIN LATERAL (
      SELECT coalesce(max(id), 0) AS id FROM (
        SELECT a.id FROM audit_entry a
        WHERE a.table_name = r.tbl AND a.record_id = r.id AND NOT r.whole
          AND (a.sync_txid <> pg_current_xact_id()
               OR a.sync_seq <= (SELECT base_seq FROM sync_epoch))
        ORDER BY a.id DESC LIMIT 1) other) others
    CROSS JOIN LATERAL (
      SELECT a.before_value FROM audit_entry a
      WHERE a.table_name = r.tbl AND a.record_id = r.id AND a.id > others.id
      ORDER BY a.id LIMIT 1) first
    CROSS JOIN LATERAL (
      SELECT a.id, a.site_id, a.after_value FROM audit_entry a
      WHERE a.table_name = r.tbl AND a.record_id = r.id AND a.id > others.id
      ORDER BY a.id DESC LIMIT 1) latest
    CROSS JOIN LATERAL (
      SELECT max((told ->> 'audit_entry_id')::bigint) AS id
      FROM hum_event e CROSS JOIN LATERAL jsonb_array_elements(e.changes) told
      WHERE e.created_at = now()
        AND told ->> 'table' = r.tbl AND told ->> 'record_id' = r.id::text
        AND (told ->> 'audit_entry_id')::bigint > others.id
        AND (told ->> 'audit_entry_id')::bigint < latest.id) reported
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN reported.id IS NOT NULL THEN (
          SELECT a.after_value FROM audit_entry a WHERE a.id = reported.id)
        WHEN r.replaces IS NULL THEN first.before_value
        ELSE (
          SELECT a.after_value FROM audit_entry a
          WHERE a.table_name = r.tbl AND a.record_id = r.replaces
          ORDER BY a.id DESC LIMIT 1) END AS value) was
  ) c WHERE c.fields IS NOT NULL`;

/** Writes one event with what `changed` lists; a no-op when the change is quiet (rule 12, Event rules 5). */
async function writeEvent(
  tx: Pick<ActorTx, "client">,
  event: Pick<
    NewEvent,
    "siteId" | "organisationId" | "recordId" | "payload" | "at"
  > & { kind: string; table: string | undefined },
  changed: readonly ChangedRecord[],
): Promise<string | undefined> {
  const { rows } = await tx.client.query<{ id: string }>(
    `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                            actor, actor_person_id, actor_role, source, made_offline, payload,
                            created_at, made_at, changes)
     SELECT scope.organisation_id, scope.site_id, $2, $3, $4::uuid, a.actor,
            (SELECT p.id FROM person p WHERE p.id::text = a.actor),
            NULLIF(current_setting('hum.actor_role', true), ''),
            a.source, coalesce(current_setting('hum.made_offline', true) = 'true', false), $5::jsonb,
            coalesce($7::timestamptz, now()),
            NULLIF(current_setting('hum.made_at', true), '')::timestamptz, (${CHANGES})
     FROM (SELECT organisation_id, id AS site_id FROM site WHERE id = $1::uuid
           UNION ALL
           SELECT $6::uuid, NULL::uuid WHERE $1::uuid IS NULL) scope,
          (SELECT coalesce(current_setting('hum.actor', true), '') AS actor,
                  coalesce(NULLIF(current_setting('hum.source', true), ''),
                           hum_actor_source(current_setting('hum.actor', true))) AS source) a
     WHERE NOT hum_is_quiet()
     RETURNING id`,
    [
      event.siteId,
      event.kind,
      event.table,
      event.recordId,
      JSON.stringify(event.payload ?? {}),
      event.organisationId ?? null,
      event.at ?? null,
      JSON.stringify(changed),
    ],
  );
  return rows[0]?.id;
}

/**
 * Records an event in the transaction that made the change, after the change
 * is written. Reads the writer, role, source, offline mark and time on the
 * device from the audit context; a no-op when the change is quiet (rule 12,
 * Event rules 5).
 */
export async function emitEvent(
  tx: Pick<ActorTx, "client">,
  event: NewEvent,
): Promise<void> {
  const entry: NotificationEvent = NOTIFICATION_EVENTS[event.kind];
  const table =
    typeof entry.record === "string" ? entry.record : event.recordTable;
  await writeEvent(tx, { ...event, table }, [
    ...(event.only || !table ? [] : [{ table, id: event.recordId }]),
    ...(event.changed ?? []),
  ]);
}

/**
 * Records something only the notifications sender hears of, because it isn't
 * on the event list. It names no change, so it takes none from an event that
 * is, and every other reader's copy is read before it can commit.
 */
export async function emitForSender(
  tx: Pick<ActorTx, "client">,
  event: {
    kind: string;
    table: string;
    siteId: string;
    recordId: string;
    payload: Record<string, Json>;
  },
): Promise<void> {
  const id = await writeEvent(tx, event, []);
  await tx.client.query(
    "UPDATE hum_event_read SET read_at = clock_timestamp() WHERE event_id = $1",
    [id ?? null],
  );
}

// Work order changes

/** The parts of a work order its notifications follow. */
export interface WorkPlanSnapshot {
  site_id: string;
  status: WorkOrderStatus;
  priority: number;
  work_type: string;
  unplanned: boolean;
  lead_id: string | null;
  assignee_ids: readonly string[];
  crew_id: string | null;
  scheduled_day: string | null;
  scheduled_shift_id: string | null;
}

export async function readWorkPlan(
  db: Db,
  id: string,
): Promise<WorkPlanSnapshot | null> {
  const res = await db.query<WorkPlanSnapshot>(
    `SELECT site_id, status, priority, work_type, unplanned, lead_id,
            coalesce(ARRAY(SELECT jsonb_array_elements_text(assignee_ids)), '{}') AS assignee_ids,
            crew_id, scheduled_day::text AS scheduled_day, scheduled_shift_id
     FROM work_order WHERE id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function crewMembers(
  db: Db,
  siteId: string,
  crewIds: readonly string[],
  { archived = true }: { archived?: boolean } = {},
): Promise<string[]> {
  if (crewIds.length === 0) return [];
  const res = await db.query<{ member: string }>(
    `SELECT DISTINCT jsonb_array_elements_text(member_ids) AS member
     FROM site_crew WHERE site_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL
       AND ($3 OR archived_at IS NULL)`,
    [siteId, crewIds, archived],
  );
  return res.rows.map((r) => r.member);
}

export function peopleOn(plan: WorkPlanSnapshot): string[] {
  return [...(plan.lead_id ? [plan.lead_id] : []), ...plan.assignee_ids];
}

/**
 * Raises the events a plan change makes: work newly assigned to people or a
 * crew, and a changed day or shift for everyone already on it. `before` is
 * null for a new work order.
 */
export async function emitPlanChanges(
  tx: Pick<ActorTx, "client">,
  id: string,
  before: WorkPlanSnapshot | null,
): Promise<void> {
  const after = await readWorkPlan(tx.client, id);
  if (!after) return;
  const had = new Set(before ? peopleOn(before) : []);
  const people = [...new Set(peopleOn(after))].filter((p) => !had.has(p));
  const crew =
    after.crew_id !== null && after.crew_id !== (before?.crew_id ?? null)
      ? after.crew_id
      : null;
  if (people.length > 0 || crew !== null)
    await emitEvent(tx, {
      kind: "work_assigned",
      siteId: after.site_id,
      recordId: id,
      payload: { person_ids: people, crew_id: crew },
    });
  if (
    before !== null &&
    (before.scheduled_day !== after.scheduled_day ||
      before.scheduled_shift_id !== after.scheduled_shift_id)
  ) {
    // Whoever this change just put on the work hears "assigned", not "moved".
    const told = [
      ...people,
      ...(crew ? await crewMembers(tx.client, after.site_id, [crew]) : []),
    ];
    await emitEvent(tx, {
      kind: "work_rescheduled",
      siteId: after.site_id,
      recordId: id,
      payload: {
        day: after.scheduled_day,
        shift_id: after.scheduled_shift_id,
        skip_person_ids: [...new Set(told)],
      },
    });
  }
}

/**
 * Raises the events of a new work order: Priority 1 created, an on-the-spot
 * Breakdown or Safety order, and anyone it was made assigned to.
 */
export async function emitWorkOrderCreated(
  tx: Pick<ActorTx, "client">,
  id: string,
  { onTheSpot = false }: { onTheSpot?: boolean } = {},
): Promise<void> {
  const made = await readWorkPlan(tx.client, id);
  if (!made) return;
  if (made.priority === 1)
    await emitEvent(tx, {
      kind: "priority_one_created",
      siteId: made.site_id,
      recordId: id,
    });
  if (onTheSpot && made.work_type === "breakdown")
    await emitEvent(tx, {
      kind: "breakdown_on_the_spot",
      siteId: made.site_id,
      recordId: id,
    });
  if (onTheSpot && made.work_type === "safety")
    await emitEvent(tx, {
      kind: "safety_on_the_spot",
      siteId: made.site_id,
      recordId: id,
    });
  // The creator of on-the-spot work leads it; they are the actor, so this
  // tells nobody unless the create named others.
  await emitPlanChanges(tx, id, null);
}
