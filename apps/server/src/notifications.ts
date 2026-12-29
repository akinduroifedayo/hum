import {
  type Action,
  type AgentProposalKind,
  type InboxKind,
  isNotificationKind,
  NOTIFICATION_EVENTS,
  NOTIFICATION_GROUP_MS,
  type NotificationEvent,
  type NotificationEventRecord,
  type NotificationKind,
  proposalActions,
  type RecipientRule,
  type Role,
  tellsPeople,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  heldAt,
  heldList,
  mayActOn,
  mayDo,
  mayManagePeople,
  type PersonRoles,
  personRoles,
  rolesOf,
  rolesOnWorkOrder,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import {
  APPROVAL_STARTED_FIRST,
  APPROVAL_UPGRADE_SUMMARY,
  summaryCounts,
  toldNow,
} from "./approval-notices.ts";
import { readSuggestion } from "./automation-purchase.ts";
import { canSeeDocumentUpdate } from "./documents.ts";
import { crewMembers, peopleOn, readWorkPlan } from "./events.ts";
import { publishedTo } from "./home-audience.ts";
import { canReadTransferSnapshot } from "./part-transfer-data.ts";
import type {
  PurchaseOrderRead,
  PurchasingNoticeAccess,
} from "./purchasing.ts";
import { emailRecipients, pushDecisions } from "./push-rules.ts";

/**
 * Notifications (#413): the dispatcher and keep time. `dispatchEvents`
 * claims undispatched `hum_event` rows, works out who is told from the
 * registry in `@hum/session`, drops the actor, tells each person once,
 * checks they can read the record now, and groups further events on one
 * record within 2 minutes (rules 6–7). Queue events make no feed rows: they
 * are the Waiting for you counts (rule 4). An approval that waits also pushes,
 * so it gets a row of its own that the feed never shows. The inbox reads are
 * in `./notification-inbox.ts`.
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
  personId: string;
  address: string;
  siteId: string;
  kind: InboxKind;
  record: { table: string; id: string };
}

export interface RequesterMail {
  eventId: string;
  siteId: string;
  kind: "request_decided" | "requester_message";
  requestId: string;
  payload: Record<string, unknown>;
}

/**
 * Writes and queues the email for a new notification on the dispatcher's
 * client, so the email is queued exactly when the notification commits.
 * Only a server that can send mail passes one (`./notification-mail.ts`).
 */
export interface NotificationMailer {
  enqueue(db: PoolClient, mail: NotificationMail): Promise<void>;
  enqueueRequester(db: PoolClient, mail: RequesterMail): Promise<void>;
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
  due_shift_end?: string;
}

export function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

/**
 * Company roles and, for a site-scoped event, its members. Never an outside
 * agent (#571): an agent does and receives nothing a person does.
 */
async function scopeCandidates(
  db: Db,
  organisationId: string,
  siteId: string | null,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT p.id FROM person p
     WHERE p.organisation_id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
       AND (p.company_role IS NOT NULL
            OR EXISTS (SELECT 1 FROM site_member m
                       WHERE m.site_id = $2 AND m.person_id = p.id::text
                         AND m.deleted_at IS NULL AND cardinality(m.roles) > 0))`,
    [organisationId, siteId],
  );
  return res.rows.map((r) => r.id);
}

/**
 * The people who may take `action` at the site, or company-wide for a null
 * site: never an outside agent, nor anyone whose access ended.
 */
export async function peopleWhoMay(
  db: Db,
  organisationId: string,
  siteId: string | null,
  action: Action,
): Promise<string[]> {
  const candidates = await scopeCandidates(db, organisationId, siteId);
  const roles = await rolesOf(db, candidates);
  return candidates.filter((id) => {
    const person = roles.get(id);
    return !!person && mayDo(heldAt(person, siteId), action);
  });
}

/** Of `people`, the outside agents (#571). */
async function agentsAmong(
  db: Db,
  people: readonly string[],
): Promise<Set<string>> {
  if (people.length === 0) return new Set();
  const res = await db.query<{ id: string }>(
    "SELECT id::text FROM agent WHERE id = ANY($1::uuid[])",
    [people],
  );
  return new Set(res.rows.map((r) => r.id));
}

/** The people holding one of `wanted` at the site, or company-wide: never an outside agent. */
async function peopleInRoles(
  db: Db,
  organisationId: string,
  siteId: string,
  wanted: readonly string[],
): Promise<string[]> {
  const candidates = await scopeCandidates(db, organisationId, siteId);
  const roles = await rolesOf(db, candidates);
  return candidates.filter((id) => {
    const person = roles.get(id);
    return (
      !!person &&
      heldList(heldAt(person, siteId)).some((r) => wanted.includes(r))
    );
  });
}

async function recipientsOf(
  db: Db,
  rule: RecipientRule,
  event: EventRow,
): Promise<string[]> {
  const siteId = event.site_id;
  switch (rule.kind) {
    case "purchaseApprover":
      return siteId && typeof event.payload.person_id === "string"
        ? [event.payload.person_id]
        : [];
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
    case "mayDo":
      return peopleWhoMay(db, event.organisation_id, siteId, rule.action);
    case "siteRoles":
      return siteId
        ? peopleInRoles(db, event.organisation_id, siteId, rule.roles)
        : [];
    case "ruleNames": {
      if (!siteId) return [];
      const { person_ids, roles, crew_ids, skip_person_id } = event.payload;
      return [
        ...textList(person_ids),
        ...(await peopleInRoles(
          db,
          event.organisation_id,
          siteId,
          textList(roles),
        )),
        ...(await crewMembers(db, siteId, textList(crew_ids), {
          archived: false,
        })),
      ].filter((p) => p !== skip_person_id);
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
    case "approvalWaits":
      return toldNow(db, event.payload, "waits");
    case "approvalsWait":
      return siteId ? [...(await summaryCounts(db, event.id)).keys()] : [];
    case "approvalOutcome":
      return toldNow(db, event.payload, "outcome");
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

const RECORD_TABLES: Record<NotificationEventRecord, string> = {
  pm: "pm",
  meter_reading: "meter_reading",
  work_order: "work_order",
  request: "request",
  equipment_flag: "equipment_flag",
  sync_conflict: "sync_conflict",
  document: "document",
  asset: "asset",
  location: "location",
  agent: "agent",
  site: "site",
  agent_proposal: "agent_proposal",
  agent_grant: "agent_grant",
  part: "part",
  part_transfer_site: "part_transfer_site",
  part_stock_alert: "part_stock_alert",
  vendor: "vendor",
  purchase_request: "purchase_request",
  purchase_order: "purchase_order",
  home_default: "home_default",
  report_run: "report_run",
  automation_rule: "automation_rule",
  automation_rule_run: "automation_rule_run",
};

function tableOf(table: string): string {
  const known = (RECORD_TABLES as Record<string, string>)[table];
  if (!known) throw new Error(`no notifications for ${table}`);
  return known;
}

/**
 * Whether the record opens for the person on web, where an email's link
 * lands (rule 8). A request opens for anyone who may read its site: Triage
 * for those who triage it, the read-only request page for the rest (#706).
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
  return !!person && mayDo(heldAt(person, siteId), "readSiteRecords");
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
    case "asset":
    case "location":
    case "pm": {
      const res = await db.query<{ site_id: string }>(
        `SELECT r.site_id FROM ${recordTable} r JOIN site s ON s.id = r.site_id
         WHERE r.id = $1 AND r.deleted_at IS NULL AND s.deleted_at IS NULL
           ${recordTable === "pm" ? "" : "AND r.undone_at IS NULL"}`,
        [recordId],
      );
      const row = res.rows[0];
      return !!row && mayDo(heldAt(person, row.site_id), "readSiteRecords");
    }
    case "automation_rule": {
      // Whoever may build the site's rules (Automation rule 1).
      const res = await db.query<{ site_id: string }>(
        `SELECT r.site_id FROM automation_rule r JOIN site s ON s.id = r.site_id
         WHERE r.id = $1 AND r.deleted_at IS NULL AND s.deleted_at IS NULL`,
        [recordId],
      );
      const rule = res.rows[0];
      return (
        !!rule && mayDo(heldAt(person, rule.site_id), "buildAutomationRules")
      );
    }
    case "automation_rule_run": {
      // A run opens only as the purchase it suggested, for whoever prepares one.
      const suggestion = await readSuggestion(db, recordId, personId);
      if (!suggestion) return false;
      const held = heldAt(person, suggestion.site_id);
      return mayDo(held, "readSiteRecords") && mayDo(held, "preparePurchases");
    }
    case "home_default": {
      // A withdrawn one still reads to the people it was for: they are told.
      const res = await db.query<{ site_id: string }>(
        `SELECT d.site_id FROM home_default d JOIN site s ON s.id = d.site_id
         WHERE d.id = $2 AND ${siteVisibleTo("$1")}`,
        [personId, recordId],
      );
      const site = res.rows[0]?.site_id;
      if (!site) return false;
      const held = heldAt(person, site);
      if (!mayDo(held, "readSiteRecords")) return false;
      const told = await db.query(
        `SELECT 1 FROM home_default d
         WHERE d.id = $1 AND ${publishedTo("$2", "$3")}`,
        [recordId, personId, heldList(held)],
      );
      return !!told.rowCount;
    }
    case "report_run": {
      const res = await db.query<{ site_id: string }>(
        `SELECT r.site_id FROM report_run r JOIN site s ON s.id = r.site_id
         WHERE r.id = $1 AND s.deleted_at IS NULL
           AND hum_report_run_open(r.id, $2)`,
        [recordId, personId],
      );
      const run = res.rows[0];
      return !!run && mayDo(heldAt(person, run.site_id), "readSiteRecords");
    }
    case "part_transfer_site":
      return canReadTransferSnapshot(db, personId, recordId);
    case "part_stock_alert": {
      const result = await db.query<{ site_id: string }>(
        `SELECT a.site_id FROM part_stock_alert a
         JOIN part_stock_below_minimum low ON low.target_id = a.target_id
         WHERE a.id = $1 AND a.resolved_at IS NULL`,
        [recordId],
      );
      const site = result.rows[0]?.site_id;
      if (!site) return false;
      const held = heldAt(person, site);
      return mayDo(held, "readSiteRecords") && mayDo(held, "preparePurchases");
    }
    case "part": {
      const res = await db.query<{
        organisation_id: string;
        site_id: string | null;
      }>(
        `SELECT p.organisation_id::text, p.site_id::text
         FROM part p
         LEFT JOIN site s ON s.id = p.site_id
         WHERE p.id = $1 AND p.deleted_at IS NULL
           AND (p.site_id IS NULL OR s.deleted_at IS NULL)`,
        [recordId],
      );
      const part = res.rows[0];
      if (!part) return false;
      const org = await db.query<{ ok: boolean }>(
        `SELECT organisation_id = $2::uuid AS ok FROM person WHERE id = $1::uuid`,
        [personId, part.organisation_id],
      );
      if (!org.rows[0]?.ok) return false;
      if (part.site_id !== null) {
        return mayDo(heldAt(person, part.site_id), "readSiteRecords");
      }
      const anyHeld = {
        company: person.company,
        site: [...person.sites.values()].flat(),
      };
      return mayDo(anyHeld, "readSiteRecords");
    }
    case "agent": {
      // The Admins who may act on the agent's keys (#571); never an agent.
      const res = await db.query(
        `SELECT 1 FROM agent a JOIN person p ON p.id = a.id
         WHERE a.id = $2 AND p.deleted_at IS NULL
           AND a.organisation_id = (SELECT organisation_id FROM person WHERE id = $1)
           AND NOT EXISTS (SELECT 1 FROM agent r WHERE r.id = $1)`,
        [personId, recordId],
      );
      return (
        !!res.rowCount && mayActOn(person, await personRoles(db, recordId))
      );
    }
    case "agent_grant": {
      // That site's Admins only (#573); never an agent.
      const res = await db.query<{ site_id: string }>(
        `SELECT g.site_id FROM agent_grant g JOIN site s ON s.id = g.site_id
         WHERE g.id = $2 AND s.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = $1)`,
        [personId, recordId],
      );
      const grant = res.rows[0];
      return !!grant && mayManagePeople(heldAt(person, grant.site_id));
    }
    case "agent_proposal": {
      // A site's Admins, and the people who could confirm it (#572); never an agent.
      const res = await db.query<{
        site_id: string;
        kind: AgentProposalKind;
        move_action: Action;
        fields: string[];
      }>(
        `SELECT p.site_id, p.kind,p.proposed->>'action' AS move_action, ARRAY(SELECT jsonb_object_keys(p.proposed)) AS fields
         FROM agent_proposal p JOIN site s ON s.id = p.site_id
         WHERE p.id = $2 AND s.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = $1)`,
        [personId, recordId],
      );
      const proposal = res.rows[0];
      if (!proposal) return false;
      const held = heldAt(person, proposal.site_id);
      if (!mayDo(held, "readSiteRecords")) return false;
      return (
        held.company === "Admin" ||
        held.site.includes("Admin") ||
        proposalActions(
          proposal.kind,
          proposal.fields,
          proposal.move_action,
        ).every((a) => mayDo(held, a))
      );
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

/** Which of these work orders the person can read now (rule 7), in one query. */
async function readableWorkOrders(
  db: Db,
  personId: string,
  ids: readonly string[],
  roles?: PersonRoles,
): Promise<string[]> {
  const person = roles ?? (await rolesOf(db, [personId])).get(personId);
  const asked = ids.filter((id) => UUID_TEXT.test(id));
  if (!person || person.ended || asked.length === 0) return [];
  const res = await db.query<{ id: string; site_id: string }>(
    `SELECT w.id, w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = ANY($2::uuid[]) AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}`,
    [personId, asked],
  );
  return res.rows
    .filter((w) => mayDo(heldAt(person, w.site_id), "readSiteRecords"))
    .map((w) => w.id);
}

/** The work orders of one PM summary notification that the person can read now. */
export async function summaryReadable(
  db: Db,
  personId: string,
  notificationId: string,
  roles?: PersonRoles,
): Promise<string[]> {
  const res = await db.query<{ ids: unknown }>(
    `SELECT e.payload->'work_order_ids' AS ids
     FROM notification_item i JOIN hum_event e ON e.id = i.event_id
     WHERE i.notification_id = $1 AND i.person_id = $2
       AND e.kind = 'pm_work_orders_summary'
     ORDER BY e.created_at DESC LIMIT 1`,
    [notificationId, personId],
  );
  return readableWorkOrders(db, personId, textList(res.rows[0]?.ids), roles);
}

/** The notifications one event makes, in the order they are told. A person gets the first that names them. */
function noticesOf(kind: string): NotificationKind[] {
  if (kind === APPROVAL_STARTED_FIRST) return ["approval_waiting"];
  // The new approver hears that it waits, everyone else that it moved.
  if (kind === "approval_reassigned") return ["approval_waiting", kind];
  return isNotificationKind(kind) && tellsPeople(kind) ? [kind] : [];
}

/**
 * Push wake `w` got through, or still may. One that failed for good, or was
 * stopped after a failed try, did neither. Only a send through a relay that
 * takes no repeats (`beginLegacySend`) is `failed` with no `sent_at`: it is
 * out, and nobody knows yet.
 */
export const PUSH_STANDS = `(w.next_attempt_at IS NOT NULL OR w.outcome = 'sent'
  OR w.fetched_at IS NOT NULL OR (w.outcome = 'failed' AND w.sent_at IS NULL))`;

/** Notification `b` shares the one push of `a` (rule 6). */
export const sharesPush = (a: string, b: string) =>
  `(${b}.person_id = ${a}.person_id AND ${b}.id <> ${a}.id
    AND ${b}.record_table = ${a}.record_table AND ${b}.record_id = ${a}.record_id
    AND ${b}.pushed_at = ${a}.pushed_at
    AND ${b}.kind NOT IN ('work_due', 'purchase_request_needs_approval', 'approval_upgrade_summary'))`;

/**
 * One person and record at a time, across server processes: two events never
 * both start a group, and none goes quiet for a push while that is stopping.
 */
export const lockNotices = (
  client: PoolClient,
  personId: string,
  recordId: string,
) =>
  client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('notification:' || $1 || ':' || $2, 0))",
    [personId, recordId],
  );

/**
 * Whether a push has gone, or is on its way, to the person about the record
 * within 2 minutes of the event. A feed row and an approval that waits never
 * share a row, but they share that one push (rule 6). When it went, if so.
 */
async function pushedNearby(
  client: PoolClient,
  event: EventRow,
  personId: string,
): Promise<string | null> {
  const { rows } = await client.query<{ at: string }>(
    `SELECT coalesce(n.pushed_at, n.first_event_at)::text AS at FROM notification n
     WHERE n.person_id = $1 AND n.record_table = $2 AND n.record_id = $3
       AND n.kind NOT IN ('work_due', 'purchase_request_needs_approval', 'approval_upgrade_summary')
       AND coalesce(n.pushed_at, n.first_event_at)
           BETWEEN $4::timestamptz - ($5 * interval '1 millisecond')
               AND $4::timestamptz + ($5 * interval '1 millisecond')
       AND EXISTS (SELECT 1 FROM push_wake w
                   WHERE w.notification_id = n.id AND ${PUSH_STANDS})
     ORDER BY 1 LIMIT 1`,
    [
      personId,
      event.record_table,
      event.record_id,
      event.created_at,
      NOTIFICATION_GROUP_MS,
    ],
  );
  return rows[0]?.at ?? null;
}

/**
 * The push that takes over from `notification`'s, once that didn't get through
 * and won't: the oldest unread row that kept quiet for it, or a rejection in
 * any of these rows, its own too, that hasn't had its try. Its own kind then
 * decides whether it goes. The caller holds `lockNotices`.
 */
export async function keptQuietFor(
  db: Db,
  notification: string,
): Promise<PushCandidate[]> {
  const { rows } = await db.query<PushCandidate>(
    `SELECT q.id AS notification_id, q.person_id, q.site_id,
            CASE WHEN woke.once THEN 'approval_rejected' ELSE first.kind END AS kind,
            q.record_table, q.record_id
     FROM notification n
     JOIN notification q ON (q.id = n.id OR ${sharesPush("n", "q")})
       AND q.read_at IS NULL AND q.push_held_at IS NULL
     CROSS JOIN LATERAL (
       SELECT count(*) > 0 AS once,
              count(*) FILTER (WHERE w.event_kind = 'approval_rejected') > 0 AS rejection
       FROM push_wake w WHERE w.notification_id = q.id) woke
     CROSS JOIN LATERAL (
       SELECT CASE WHEN q.kind = 'approval_waiting' THEN q.kind ELSE e.kind END AS kind
       FROM notification_item i JOIN hum_event e ON e.id = i.event_id
       WHERE i.notification_id = q.id ORDER BY e.created_at, e.id LIMIT 1) first
     WHERE n.id = $1
       AND (NOT woke.once OR (NOT woke.rejection AND EXISTS (
         SELECT 1 FROM notification_item i JOIN hum_event e ON e.id = i.event_id
         WHERE i.notification_id = q.id AND e.kind = 'approval_rejected')))
       AND NOT EXISTS (SELECT 1 FROM push_wake w JOIN notification o ON o.id = w.notification_id
                       WHERE (o.id = n.id OR ${sharesPush("n", "o")}) AND ${PUSH_STANDS})
     ORDER BY q.first_event_at, q.id LIMIT 1`,
    [notification],
  );
  return rows;
}

/**
 * Puts one person's notice of one event in their inbox: a new row, or into
 * their group on the record. Due work never groups (#748 ruling): each
 * shift start's reminder is its own row, and the order's earlier one drops
 * out of the list when read (`notification-inbox.ts`). Nor does an approval
 * that waits: the feed never shows its row. Nor does the upgrade's summary of
 * approvals, which shares its record with the PM summary. `pushes`: whether this event may
 * send the group's one push, which a new row's does unless an earlier push
 * covers it. Of what joins a row, only a rejection does, when none has gone.
 */
async function deliver(
  client: PoolClient,
  event: EventRow,
  kind: NotificationKind,
  personId: string,
): Promise<{ id: string; created: boolean; pushes: boolean } | null> {
  await lockNotices(client, personId, event.record_id);
  const told = await client.query(
    "SELECT 1 FROM notification_item WHERE event_id = $1 AND person_id = $2",
    [event.id, personId],
  );
  if ((told.rowCount ?? 0) > 0) return null;
  // Due work turning overdue in the same stretch (#748 round 4): the
  // stretch's row takes the event, so its line reads Overdue. It keeps its
  // place, read mark and count, and pushes nothing.
  if (kind === "work_due") {
    const same = await client.query<{ id: string }>(
      `SELECT n.id FROM notification n
       JOIN notification_item i ON i.notification_id = n.id
       JOIN hum_event e ON e.id = i.event_id
       WHERE n.person_id = $1 AND n.kind = 'work_due'
         AND n.record_table = $2 AND n.record_id = $3
         AND e.payload->>'shift_start' = $4
       ORDER BY n.first_event_at DESC, n.id DESC LIMIT 1`,
      [
        personId,
        event.record_table,
        event.record_id,
        String(event.payload.shift_start ?? ""),
      ],
    );
    const row = same.rows[0];
    if (row) {
      await client.query(
        `INSERT INTO notification_item (notification_id, event_id, person_id)
         VALUES ($1, $2, $3) ON CONFLICT (event_id, person_id) DO NOTHING`,
        [row.id, event.id, personId],
      );
      // The stretch's start event, dispatched after the row was made (a
      // retried dispatch, #769), still carries its one push and email.
      const carries = event.payload.push === true;
      return { id: row.id, created: carries, pushes: carries };
    }
  }
  // Each purchase decision cycle needs a fresh actionable Inbox item.
  // A reminder neither joins another row nor takes others in: it keeps its
  // own push and email, and leaves alone when the order is done.
  // The join window is fixed from the event that pushed (rule 6), not the
  // latest one, so a steady stream of changes still pushes every 2 minutes.
  const group = await client.query<{ id: string }>(
    `SELECT id FROM notification
     WHERE person_id = $1 AND record_table = $2 AND record_id = $3
       AND $6::text NOT IN ('work_due', 'purchase_request_needs_approval', 'approval_waiting', 'approval_upgrade_summary')
       AND kind NOT IN ('work_due', 'purchase_request_needs_approval', 'approval_waiting', 'approval_upgrade_summary')
       AND coalesce(pushed_at, first_event_at)
           BETWEEN $4::timestamptz - ($5 * interval '1 millisecond')
               AND $4::timestamptz + ($5 * interval '1 millisecond')
     ORDER BY last_event_at DESC, id DESC LIMIT 1`,
    [
      personId,
      event.record_table,
      event.record_id,
      event.created_at,
      NOTIFICATION_GROUP_MS,
      kind,
    ],
  );
  const joined = group.rows[0];
  if (joined) {
    await client.query(
      `UPDATE notification
       SET update_count = update_count + 1,
           kind = CASE WHEN $2::timestamptz >= last_event_at THEN $3 ELSE kind END,
           -- A row made before pushed_at pins its push here, from the
           -- first_event_at it had before this event could move it.
           pushed_at = coalesce(pushed_at, first_event_at),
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
    return {
      id: joined.id,
      created: false,
      pushes:
        kind === "approval_rejected" &&
        (await pushedNearby(client, event, personId)) === null,
    };
  }
  const pushed =
    kind === "work_due" ||
    kind === "purchase_request_needs_approval" ||
    kind === APPROVAL_UPGRADE_SUMMARY
      ? null
      : await pushedNearby(client, event, personId);
  const made = await client.query<{ id: string }>(
    `INSERT INTO notification (organisation_id, person_id, site_id, kind, record_table,
                               record_id, first_event_at, last_event_at, pushed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8) RETURNING id`,
    [
      event.organisation_id,
      personId,
      event.site_id,
      kind,
      event.record_table,
      event.record_id,
      event.created_at,
      pushed ?? event.created_at,
    ],
  );
  const id = made.rows[0]?.id as string;
  await client.query(
    `INSERT INTO notification_item (notification_id, event_id, person_id)
     VALUES ($1, $2, $3) ON CONFLICT (event_id, person_id) DO NOTHING`,
    [id, event.id, personId],
  );
  return { id, created: true, pushes: pushed === null };
}

async function dispatchOne(
  client: PoolClient,
  event: EventRow,
  now: Date,
  mailer: NotificationMailer | null,
  purchaseNoticeAccess: PurchasingNoticeAccess | undefined,
  purchaseOrderRead: PurchaseOrderRead | undefined,
): Promise<PushCandidate[]> {
  if (
    mailer &&
    event.site_id &&
    event.record_table === "request" &&
    (event.kind === "request_decided" || event.kind === "requester_message")
  ) {
    await client.query("SAVEPOINT requester_mail");
    try {
      await mailer.enqueueRequester(client, {
        eventId: event.id,
        siteId: event.site_id,
        kind: event.kind,
        requestId: event.record_id,
        payload: event.payload,
      });
      await client.query("RELEASE SAVEPOINT requester_mail");
    } catch (err) {
      await client.query("ROLLBACK TO SAVEPOINT requester_mail");
      console.error(
        `event ${event.id}: requester email not queued:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  const candidates: PushCandidate[] = [];
  for (const kind of noticesOf(event.kind))
    candidates.push(
      ...(await notify(
        client,
        event,
        kind,
        now,
        mailer,
        purchaseNoticeAccess,
        purchaseOrderRead,
      )),
    );
  return candidates;
}

async function notify(
  client: PoolClient,
  event: EventRow,
  kind: NotificationKind,
  now: Date,
  mailer: NotificationMailer | null,
  purchaseNoticeAccess: PurchasingNoticeAccess | undefined,
  purchaseOrderRead: PurchaseOrderRead | undefined,
): Promise<PushCandidate[]> {
  const entry: NotificationEvent = NOTIFICATION_EVENTS[kind];
  // Never your own (rule 6), and once however many roles or crews (rule 6).
  const named = [
    ...new Set(await recipientsOf(client, entry.tell, event)),
  ].filter((p) => p !== event.actor_person_id && UUID_TEXT.test(p));
  // An outside agent is never told, whichever rule named it (#571).
  const agents = await agentsAmong(client, named);
  const people = named.filter((p) => !agents.has(p));
  if (people.length === 0) return [];
  const roles = await rolesOf(client, people);
  const created: string[] = [];
  const pushing: string[] = [];
  const notificationOf = new Map<string, string>();
  for (const person of people) {
    const held = roles.get(person);
    if (!held) continue;
    // A PM summary is about its work orders: none readable, no notice. The
    // upgrade's summary is told only to who can decide something in it.
    const reads =
      kind === APPROVAL_UPGRADE_SUMMARY ||
      (kind === "pm_work_orders_summary"
        ? (
            await readableWorkOrders(
              client,
              person,
              textList(event.payload.work_order_ids),
              held,
            )
          ).length > 0
        : kind === "purchase_request_needs_approval"
          ? (await purchaseNoticeAccess?.(
              client,
              person,
              event.record_id,
              true,
              typeof event.payload.order_id === "string"
                ? event.payload.order_id
                : null,
              typeof event.payload.order_version === "number"
                ? event.payload.order_version
                : null,
              typeof event.payload.allocated_order_id === "string"
                ? event.payload.allocated_order_id
                : null,
              typeof event.payload.held_amendment_id === "string"
                ? event.payload.held_amendment_id
                : null,
            )) === true
          : event.record_table === "purchase_order"
            ? (await purchaseOrderRead?.(client, person, event.record_id)) ===
              true
            : await canRead(
                client,
                person,
                event.record_table,
                event.record_id,
                held,
              ));
    if (!reads) continue;
    const told = await deliver(client, event, kind, person);
    if (!told) continue;
    notificationOf.set(person, told.id);
    // Only a new notification emails; one joining a group doesn't (rule 6).
    if (told.created) created.push(person);
    if (told.pushes) pushing.push(person);
  }
  // Rules 4 and 5: the person's choice, else the site default, else rule 3;
  // then off shift or quiet hours hold it in the inbox. An event that says
  // `push: false` is inbox only, with no push or email: another event of the
  // same batch carries its one push and email (work_due, rule 6).
  // Due work whose shift has ended by the time it is dispatched is inbox
  // only too (#748 round 4).
  const shiftEnd = event.payload.shift_end;
  const boundedShift =
    typeof shiftEnd === "string" && Number.isFinite(Date.parse(shiftEnd))
      ? shiftEnd
      : undefined;
  const inboxOnly =
    event.payload.push === false ||
    (boundedShift !== undefined && now.getTime() >= Date.parse(boundedShift));
  // The original due-work stretch bounds when its push may go out.
  const dueShiftEnd = kind === "work_due" ? boundedShift : undefined;
  const decisions = await pushDecisions(
    client,
    kind,
    event.site_id,
    inboxOnly ? [] : pushing,
    now,
  );
  const candidates: PushCandidate[] = [];
  const held: string[] = [];
  for (const person of pushing) {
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
        ...(dueShiftEnd && { due_shift_end: dueShiftEnd }),
      });
  }
  if (held.length > 0)
    await client.query(
      "UPDATE notification SET push_held_at = coalesce(push_held_at, $2) WHERE id = ANY($1::uuid[])",
      [held, now],
    );
  // A rejection that pushes leaves nothing held in the row it joined.
  if (candidates.length > 0)
    await client.query(
      "UPDATE notification SET push_held_at = NULL WHERE id = ANY($1::uuid[]) AND push_held_at IS NOT NULL",
      [candidates.map((candidate) => candidate.notification_id)],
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
 * servers share the work (`SKIP LOCKED`). The claim is `NO KEY`, so another
 * reader's row that refers to an event (`./event-readers.ts`) never makes the
 * dispatcher skip it. Returns the notifications that may
 * push; with a `mailer`, new notifications that may email are queued in the
 * same transaction.
 */
export async function dispatchEvents(
  pool: Pool,
  {
    batch = 100,
    now = () => new Date(),
    mailer = null,
    enqueuePush,
    purchaseNoticeAccess,
    purchaseOrderRead,
  }: {
    batch?: number;
    now?: () => Date;
    mailer?: NotificationMailer | null;
    purchaseNoticeAccess?: PurchasingNoticeAccess;
    purchaseOrderRead?: PurchaseOrderRead;
    enqueuePush?: (
      db: PoolClient,
      candidates: readonly PushCandidate[],
    ) => Promise<void>;
  } = {},
): Promise<PushCandidate[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const claimed = await client.query<EventRow>(
      `SELECT id, organisation_id, site_id, kind, record_table, record_id,
              actor_person_id, payload, created_at::text AS created_at
       FROM hum_event WHERE dispatched_at IS NULL AND dispatch_after <= now()
       -- One change's events share their time. An approval's comes last, so it
       -- never takes the one push (rule 6) from what else happened to the work.
       ORDER BY dispatch_after, hum_event.created_at, kind LIKE 'approval%', id LIMIT $1
       FOR NO KEY UPDATE SKIP LOCKED`,
      [batch],
    );
    const candidates: PushCandidate[] = [];
    const dispatched: string[] = [];
    const failed: string[] = [];
    for (const event of claimed.rows) {
      await client.query("SAVEPOINT hum_event_dispatch");
      try {
        const ready = await dispatchOne(
          client,
          event,
          now(),
          mailer,
          purchaseNoticeAccess,
          purchaseOrderRead,
        );
        await enqueuePush?.(client, ready);
        candidates.push(...ready);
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
