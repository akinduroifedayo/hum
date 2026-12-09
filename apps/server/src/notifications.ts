import {
  isNotificationKind,
  makesNotification,
  NOTIFICATION_EVENTS,
  NOTIFICATION_GROUP_MS,
  type NotificationEvent,
  type NotificationKind,
  type NotificationRecord,
  type RecipientRule,
  type Role,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  heldAt,
  mayDo,
  type PersonRoles,
  rolesOf,
  rolesOnWorkOrder,
  workOrderVisibleTo,
} from "./access.ts";
import { canSeeDocumentUpdate } from "./documents.ts";
import { crewMembers, peopleOn, readWorkPlan } from "./events.ts";
import { emailRecipients, pushDecisions } from "./push-rules.ts";

/**
 * Notifications (#413): the dispatcher and keep time. `dispatchEvents`
 * claims undispatched `hum_event` rows, works out who is told from the
 * registry in `@hum/session`, drops the actor, tells each person once,
 * checks they can read the record now, and groups further events on one
 * record within 2 minutes (rules 6–7). Queue events make no rows: they are
 * the Waiting for you counts (rule 4). The inbox reads are in
 * `./notification-inbox.ts`.
 */

type Db = Pool | PoolClient;

interface EventRow {
  id: string;
  organisation_id: string;
  site_id: string | null;
  kind: string;
  record_table: string;
  record_id: string;
  actor_person_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

/** A new notification to email, in the dispatcher's transaction (#413, rule 8). */
export interface NotificationMail {
  notificationId: string;
  /** The send's own id: the notification's, or the event's when a due row was replaced. */
  deliveryId: string;
  personId: string;
  address: string;
  siteId: string;
  kind: NotificationKind;
  record: { table: string; id: string };
}

/**
 * Writes and queues the email for a new notification on the dispatcher's
 * client, so the email is queued exactly when the notification commits.
 * Only a server that can send mail passes one (`./notification-mail.ts`).
 */
export interface NotificationMailer {
  enqueue(db: PoolClient, mail: NotificationMail): Promise<void>;
}

/**
 * A new (not grouped) notification to push now, for the delivery slice: the
 * person chose push (or the site default or rule 3 says push) and is not off
 * shift or in quiet hours (rules 4 and 5).
 */
export interface PushCandidate {
  notification_id: string;
  person_id: string;
  site_id: string | null;
  kind: NotificationKind;
  record_table: string;
  record_id: string;
}

export function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

/** Company roles and, for a site-scoped event, its members. */
async function scopeCandidates(
  db: Db,
  organisationId: string,
  siteId: string | null,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT p.id FROM person p
     WHERE p.organisation_id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND (p.company_role IS NOT NULL
            OR EXISTS (SELECT 1 FROM site_member m
                       WHERE m.site_id = $2 AND m.person_id = p.id::text
                         AND m.deleted_at IS NULL AND cardinality(m.roles) > 0))`,
    [organisationId, siteId],
  );
  return res.rows.map((r) => r.id);
}

async function recipientsOf(
  db: Db,
  rule: RecipientRule,
  event: EventRow,
): Promise<string[]> {
  const siteId = event.site_id;
  switch (rule.kind) {
    case "assigned": {
      if (!siteId) return [];
      const crew =
        typeof event.payload.crew_id === "string"
          ? [event.payload.crew_id]
          : [];
      return [
        ...textList(event.payload.person_ids),
        ...(await crewMembers(db, siteId, crew)),
      ];
    }
    case "workPeople": {
      const plan = await readWorkPlan(db, event.record_id);
      if (!plan) return [];
      const skip = new Set(textList(event.payload.skip_person_ids));
      const all = [
        ...peopleOn(plan),
        ...(plan.crew_id
          ? await crewMembers(db, plan.site_id, [plan.crew_id])
          : []),
      ];
      return all.filter((p) => !skip.has(p));
    }
    case "mentioned":
      if (!siteId) return [];
      return [
        ...textList(event.payload.person_ids),
        ...(await crewMembers(db, siteId, textList(event.payload.crew_ids))),
      ];
    case "siteRoles":
    case "mayDo": {
      if (!siteId && rule.kind === "siteRoles") return [];
      const candidates = await scopeCandidates(
        db,
        event.organisation_id,
        siteId,
      );
      const roles = await rolesOf(db, candidates);
      return candidates.filter((id) => {
        const person = roles.get(id);
        if (!person) return false;
        const held = heldAt(person, siteId);
        if (rule.kind === "mayDo") return mayDo(held, rule.action);
        const holds: readonly Role[] = held.company
          ? [...held.site, held.company]
          : held.site;
        return holds.some((r) => rule.roles.includes(r));
      });
    }
    case "raiser": {
      const res = await db.query<{ created_by: string }>(
        `SELECT created_by FROM ${tableOf(event.record_table)} WHERE id = $1`,
        [event.record_id],
      );
      return res.rows.map((r) => r.created_by);
    }
    case "lead": {
      // The lead the sweep named, while they still lead it and it isn't done.
      const plan = await readWorkPlan(db, event.record_id);
      const lead = event.payload.lead_id;
      if (!plan || typeof lead !== "string" || plan.lead_id !== lead) return [];
      if (plan.site_id !== siteId || DONE.has(plan.status)) return [];
      return [lead];
    }
    // Requesters and conflict authors are told elsewhere (status page,
    // Waiting for you), never by an inbox row.
    case "none":
    case "requester":
    case "author":
      return [];
  }
}

/** Work that is done: never due or overdue. */
const DONE: ReadonlySet<string> = new Set(["complete", "closed", "cancelled"]);

const RECORD_TABLES: Record<NotificationRecord, string> = {
  pm: "pm",
  meter_reading: "meter_reading",
  work_order: "work_order",
  request: "request",
  equipment_flag: "equipment_flag",
  sync_conflict: "sync_conflict",
  document: "document",
  asset: "asset",
};

function tableOf(table: string): string {
  const known = (RECORD_TABLES as Record<string, string>)[table];
  if (!known) throw new Error(`no notifications for ${table}`);
  return known;
}

/**
 * Whether the record opens for the person on web, where an email's link
 * lands (rule 8). Reading a record is not always enough: web shows requests
 * only to people who triage them (#147), so other readers get no email
 * about one until web can show it to them.
 */
export async function opensOnWeb(
  db: Db,
  personId: string,
  recordTable: string,
  siteId: string,
  roles?: PersonRoles,
): Promise<boolean> {
  if (recordTable !== "request") return true;
  const person = roles ?? (await rolesOf(db, [personId])).get(personId);
  return !!person && mayDo(heldAt(person, siteId), "triageRequests");
}

/**
 * Whether the person can read the record now (rule 7): access not ended,
 * and the same check the record's own reads make.
 */
export async function canRead(
  db: Db,
  personId: string,
  recordTable: string,
  recordId: string,
  roles?: PersonRoles,
): Promise<boolean> {
  const person = roles ?? (await rolesOf(db, [personId])).get(personId);
  if (!person || person.ended) return false;
  switch (recordTable) {
    case "document":
      return canSeeDocumentUpdate(db, personId, recordId);
    case "work_order": {
      const res = await db.query<{ site_id: string }>(
        `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
         WHERE w.id = $2 AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}`,
        [personId, recordId],
      );
      const order = res.rows[0];
      if (!order) return false;
      const held = await rolesOnWorkOrder(db, personId, {
        id: recordId,
        site_id: order.site_id,
      });
      return mayDo(held, "readSiteRecords");
    }
    case "equipment_flag": {
      const res = await db.query<{ site_id: string; created_by: string }>(
        `SELECT f.site_id, f.created_by FROM equipment_flag f JOIN site s ON s.id = f.site_id
         WHERE f.id = $1 AND f.deleted_at IS NULL AND s.deleted_at IS NULL`,
        [recordId],
      );
      const flag = res.rows[0];
      if (!flag) return false;
      const held = heldAt(person, flag.site_id);
      if (!mayDo(held, "readSiteRecords")) return false;
      return flag.created_by === personId || mayDo(held, "handleEquipmentFlag");
    }
    case "request": {
      const res = await db.query<{ site_id: string }>(
        `SELECT r.site_id FROM request r JOIN site s ON s.id = r.site_id
         WHERE r.id = $1 AND r.deleted_at IS NULL AND s.deleted_at IS NULL`,
        [recordId],
      );
      const request = res.rows[0];
      return (
        !!request && mayDo(heldAt(person, request.site_id), "readSiteRecords")
      );
    }
    case "asset": {
      const res = await db.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $1 AND a.deleted_at IS NULL AND s.deleted_at IS NULL`,
        [recordId],
      );
      const asset = res.rows[0];
      return !!asset && mayDo(heldAt(person, asset.site_id), "readSiteRecords");
    }
    case "sync_conflict": {
      const res = await db.query<{ site_id: string; author: string }>(
        `SELECT site_id, client_person_id AS author FROM sync_conflict WHERE id = $1`,
        [recordId],
      );
      const conflict = res.rows[0];
      if (!conflict) return false;
      const held = heldAt(person, conflict.site_id);
      return (
        (conflict.author === personId && mayDo(held, "readSiteRecords")) ||
        mayDo(held, "settleAnyConflict")
      );
    }
    default:
      return false;
  }
}

/**
 * Puts one person's notice of one event in their inbox: a new row, into
 * their group on the record, or, for due work, in place of the order's
 * earlier due row. `replaced` says the row was there before, so its email
 * needs its own delivery id.
 */
async function deliver(
  client: PoolClient,
  event: EventRow,
  kind: NotificationKind,
  personId: string,
): Promise<{ id: string; created: boolean; replaced?: true } | null> {
  // One person and record at a time, across server processes, so two
  // events never both start a group.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('notification:' || $1 || ':' || $2, 0))",
    [personId, event.record_id],
  );
  const told = await client.query(
    "SELECT 1 FROM notification_item WHERE event_id = $1 AND person_id = $2",
    [event.id, personId],
  );
  if ((told.rowCount ?? 0) > 0) return null;
  const group = await client.query<{ id: string }>(
    `SELECT id FROM notification
     WHERE person_id = $1 AND record_table = $2 AND record_id = $3
       AND last_event_at BETWEEN $4::timestamptz - ($5 * interval '1 millisecond')
                             AND $4::timestamptz + ($5 * interval '1 millisecond')
     ORDER BY last_event_at DESC, id DESC LIMIT 1`,
    [
      personId,
      event.record_table,
      event.record_id,
      event.created_at,
      NOTIFICATION_GROUP_MS,
    ],
  );
  const joined = group.rows[0];
  if (joined) {
    await client.query(
      `UPDATE notification
       SET update_count = update_count + 1,
           kind = CASE WHEN $2::timestamptz >= last_event_at THEN $3 ELSE kind END,
           first_event_at = least(first_event_at, $2::timestamptz),
           last_event_at = greatest(last_event_at, $2::timestamptz),
           read_at = NULL
       WHERE id = $1`,
      [joined.id, event.created_at, kind],
    );
    await client.query(
      `INSERT INTO notification_item (notification_id, event_id, person_id)
       VALUES ($1, $2, $3) ON CONFLICT (event_id, person_id) DO NOTHING`,
      [joined.id, event.id, personId],
    );
    return { id: joined.id, created: false };
  }
  // One due row per work order (#748 ruling): a new shift start's reminder
  // takes the place of the order's earlier one, on top and unread again,
  // as a fresh row rather than an update (rule 6 grouping is untouched: a
  // row another event has since joined is no longer a due row). The older
  // items stay but the list shows only this one (`first_event_at`).
  if (kind === "work_due") {
    const earlier = await client.query<{ id: string }>(
      `UPDATE notification
       SET first_event_at = $2::timestamptz, last_event_at = $2::timestamptz,
           update_count = 1, read_at = NULL, push_held_at = NULL
       WHERE id = (SELECT id FROM notification
                   WHERE person_id = $1 AND record_table = $3 AND record_id = $4
                     AND kind = 'work_due' AND last_event_at < $2::timestamptz
                   ORDER BY last_event_at DESC, id DESC LIMIT 1)
       RETURNING id`,
      [personId, event.created_at, event.record_table, event.record_id],
    );
    const id = earlier.rows[0]?.id;
    if (id) {
      await client.query(
        `INSERT INTO notification_item (notification_id, event_id, person_id)
         VALUES ($1, $2, $3) ON CONFLICT (event_id, person_id) DO NOTHING`,
        [id, event.id, personId],
      );
      return { id, created: true, replaced: true };
    }
  }
  const made = await client.query<{ id: string }>(
    `INSERT INTO notification (organisation_id, person_id, site_id, kind, record_table,
                               record_id, first_event_at, last_event_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
    [
      event.organisation_id,
      personId,
      event.site_id,
      kind,
      event.record_table,
      event.record_id,
      event.created_at,
    ],
  );
  const id = made.rows[0]?.id as string;
  await client.query(
    `INSERT INTO notification_item (notification_id, event_id, person_id)
     VALUES ($1, $2, $3) ON CONFLICT (event_id, person_id) DO NOTHING`,
    [id, event.id, personId],
  );
  return { id, created: true };
}

async function dispatchOne(
  client: PoolClient,
  event: EventRow,
  now: Date,
  mailer: NotificationMailer | null,
): Promise<PushCandidate[]> {
  if (!isNotificationKind(event.kind) || !makesNotification(event.kind))
    return [];
  const kind = event.kind;
  const entry: NotificationEvent = NOTIFICATION_EVENTS[kind];
  // Never your own (rule 6), and once however many roles or crews (rule 6).
  const people = [
    ...new Set(await recipientsOf(client, entry.tell, event)),
  ].filter((p) => p !== event.actor_person_id && UUID_TEXT.test(p));
  if (people.length === 0) return [];
  const roles = await rolesOf(client, people);
  const created: string[] = [];
  const notificationOf = new Map<string, string>();
  // A replaced row already sent its own email once; this one gets the event's id.
  const deliveryOf = new Map<string, string>();
  for (const person of people) {
    const held = roles.get(person);
    if (
      !held ||
      !(await canRead(
        client,
        person,
        event.record_table,
        event.record_id,
        held,
      ))
    )
      continue;
    const told = await deliver(client, event, kind, person);
    // Only a new notification pushes or emails; one joining a group doesn't (rule 6).
    if (told?.created) {
      created.push(person);
      notificationOf.set(person, told.id);
      deliveryOf.set(person, told.replaced ? event.id : told.id);
    }
  }
  // Rules 4 and 5: the person's choice, else the site default, else rule 3;
  // then off shift or quiet hours hold it in the inbox. An event that says
  // `push: false` is inbox only, with no push or email: another event of the
  // same batch carries its one push and email (work_due, rule 6).
  const inboxOnly = event.payload.push === false;
  const decisions = await pushDecisions(
    client,
    kind,
    event.site_id,
    inboxOnly ? [] : created,
    now,
  );
  const candidates: PushCandidate[] = [];
  const held: string[] = [];
  for (const person of created) {
    const id = notificationOf.get(person) as string;
    const decision = decisions.get(person);
    if (decision === "held") held.push(id);
    if (decision === "push")
      candidates.push({
        notification_id: id,
        person_id: person,
        site_id: event.site_id,
        kind,
        record_table: event.record_table,
        record_id: event.record_id,
      });
  }
  if (held.length > 0)
    await client.query(
      "UPDATE notification SET push_held_at = $2 WHERE id = ANY($1::uuid[])",
      [held, now],
    );
  // Rule 8: email whoever chose it at a site with a mail service, when the
  // link can open the record for them. A row with no site has no mail
  // service to send it.
  if (mailer && event.site_id && !inboxOnly) {
    const emails = await emailRecipients(client, kind, event.site_id, created);
    for (const [person, address] of emails) {
      if (
        !(await opensOnWeb(
          client,
          person,
          event.record_table,
          event.site_id,
          roles.get(person),
        ))
      )
        continue;
      const notificationId = notificationOf.get(person) as string;
      // An email that fails to write never costs the inbox row: only the
      // email's own work rolls back.
      await client.query("SAVEPOINT notification_mail");
      try {
        await mailer.enqueue(client, {
          notificationId,
          deliveryId: deliveryOf.get(person) ?? notificationId,
          personId: person,
          address,
          siteId: event.site_id,
          kind,
          record: { table: event.record_table, id: event.record_id },
        });
        await client.query("RELEASE SAVEPOINT notification_mail");
      } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT notification_mail");
        console.error(
          `notification ${notificationId}: email not queued:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }
  return candidates;
}

export const UUID_TEXT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turns ready events into notifications and marks them dispatched in the
 * same transaction, so a retry after a crash tells nobody twice. Several
 * servers share the work (`SKIP LOCKED`). Returns new notifications that may
 * push; with a `mailer`, new notifications that may email are queued in the
 * same transaction.
 */
export async function dispatchEvents(
  pool: Pool,
  {
    batch = 100,
    now = () => new Date(),
    mailer = null,
  }: {
    batch?: number;
    now?: () => Date;
    mailer?: NotificationMailer | null;
  } = {},
): Promise<PushCandidate[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const claimed = await client.query<EventRow>(
      `SELECT id, organisation_id, site_id, kind, record_table, record_id,
              actor_person_id, payload, created_at::text AS created_at
       FROM hum_event WHERE dispatched_at IS NULL AND dispatch_after <= now()
       ORDER BY dispatch_after, hum_event.created_at, id LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batch],
    );
    const candidates: PushCandidate[] = [];
    const dispatched: string[] = [];
    const failed: string[] = [];
    for (const event of claimed.rows) {
      await client.query("SAVEPOINT hum_event_dispatch");
      try {
        candidates.push(...(await dispatchOne(client, event, now(), mailer)));
        dispatched.push(event.id);
      } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT hum_event_dispatch");
        failed.push(event.id);
        console.error(`could not dispatch event ${event.id}:`, err);
      }
      await client.query("RELEASE SAVEPOINT hum_event_dispatch");
    }
    if (dispatched.length > 0)
      await client.query(
        "UPDATE hum_event SET dispatched_at = now() WHERE id = ANY($1::uuid[])",
        [dispatched],
      );
    if (failed.length > 0)
      await client.query(
        `UPDATE hum_event SET dispatch_after = clock_timestamp() + interval '5 seconds'
         WHERE id = ANY($1::uuid[])`,
        [failed],
      );
    await client.query("COMMIT");
    return candidates;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Removes notifications, their items and events past the 90-day keep time (rule 11). */
export async function pruneNotifications(
  pool: Pool,
): Promise<{ notifications: number; events: number }> {
  const res = await pool.query<{ notifications: number; events: number }>(
    "SELECT notifications, events FROM hum_prune_notifications()",
  );
  return res.rows[0] ?? { notifications: 0, events: 0 };
}
