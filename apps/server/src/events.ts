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
 * that rolls back raises nothing. Imports raise none (rule 12). Source
 * 'agent' is an outside agent acting with its key (#571), never Hum's own
 * AI, whose writes are a person's confirm or Hum's ('hum'); an outside
 * agent's granted write raises what a person's same change would, and its
 * own events tell nobody (rule 13). The dispatcher in `./notifications.ts`
 * turns events into notifications.
 */

type Db = Pool | PoolClient;
type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

/** A kind whose event may be about more than one table names its table; any other may not. */
type EventRecord = {
  [K in NotificationKind]: (typeof NOTIFICATION_EVENTS)[K]["record"] extends readonly (infer T)[]
    ? { kind: K; recordTable: T }
    : { kind: K; recordTable?: never };
}[NotificationKind];

export type NewEvent = EventRecord & {
  recordId: string;
  /** Ids and short codes only: never notes, costs, photos or a requester's details (rule 8). */
  payload?: Record<string, Json>;
  /** When it happened, for a sweep that runs on its own clock; else now. */
  at?: Date;
} & (
    | { siteId: string; organisationId?: never }
    | { siteId: null; organisationId: string }
  );

/**
 * Records an event in the transaction that made the change. Reads the
 * writer, role, source and offline mark from the audit context; a no-op
 * when the source is an import (rule 12).
 */
export async function emitEvent(
  tx: Pick<ActorTx, "client">,
  event: NewEvent,
): Promise<void> {
  const entry: NotificationEvent = NOTIFICATION_EVENTS[event.kind];
  await tx.client.query(
    `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                            actor, actor_person_id, actor_role, source, made_offline, payload,
                            created_at)
     SELECT scope.organisation_id, scope.site_id, $2, $3, $4::uuid, a.actor,
            (SELECT p.id FROM person p WHERE p.id::text = a.actor),
            NULLIF(current_setting('hum.actor_role', true), ''),
            a.source, coalesce(current_setting('hum.made_offline', true) = 'true', false), $5::jsonb,
            coalesce($7::timestamptz, now())
     FROM (SELECT organisation_id, id AS site_id FROM site WHERE id = $1::uuid
           UNION ALL
           SELECT $6::uuid, NULL::uuid WHERE $1::uuid IS NULL) scope,
          (SELECT coalesce(current_setting('hum.actor', true), '') AS actor,
                  coalesce(NULLIF(current_setting('hum.source', true), ''),
                           CASE WHEN hum_is_agent(current_setting('hum.actor', true)) THEN 'agent' ELSE 'person' END) AS source) a
     WHERE a.source <> 'import'`,
    [
      event.siteId,
      event.kind,
      typeof entry.record === "string" ? entry.record : event.recordTable,
      event.recordId,
      JSON.stringify(event.payload ?? {}),
      event.organisationId ?? null,
      event.at ?? null,
    ],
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
): Promise<string[]> {
  if (crewIds.length === 0) return [];
  const res = await db.query<{ member: string }>(
    `SELECT DISTINCT jsonb_array_elements_text(member_ids) AS member
     FROM site_crew WHERE site_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL`,
    [siteId, crewIds],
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
