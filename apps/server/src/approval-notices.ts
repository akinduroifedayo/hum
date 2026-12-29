import type { ActorTx } from "@hum/db";
import {
  type ApprovalDecision,
  approvalRoles,
  can,
  type NotificationKind,
  type NotificationWhatParams,
  ruleEventConditions,
  UPGRADE_PAGE_SIZE,
  type UpgradeOrdersPage,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { withTitleBy } from "./agent-fields.ts";
import {
  ASKERS,
  askedByOf,
  EMERGENCY,
  RAISED_BY,
  RAISED_BY_FROM,
  type RaisedBy,
  STARTED,
} from "./approvals-waiting.ts";
import { type ChangedRecord, emitEvent, emitForSender } from "./events.ts";
import {
  type ApprovalRecipients,
  approvalRecipients,
  LATEST,
} from "./work-order-approval-reads.ts";

/**
 * What an approval tells people (#1488, Approval rule 13). Each event keeps
 * who was to be told when it happened, and the sender tells those of them who
 * still should be (`toldNow`), so waiting to be sent adds nobody. That is asked
 * again before each push, email and fetched text (`stillTold`).
 */

type Db = Pool | PoolClient;
type Tx = Pick<ActorTx, "client" | "actor">;

interface Approval {
  id: string;
  site: string;
  order: string;
}

/**
 * Emergency work started while its approval waits. DESIGN.md tells the same
 * people as a waiting approval, but it isn't one of the four approval events
 * (Event rule 2), so only the notifications sender ever hears of it.
 */
export const APPROVAL_STARTED_FIRST = "approval_started_first";

// `matched` is the rule's own copy of the work order, with its cost.
const approvalChange = ({ id }: Approval): ChangedRecord => ({
  table: "work_order_approval",
  id,
  omit: ["matched"],
});

const about = ({ site, order }: Approval) =>
  ({ siteId: site, recordId: order, only: true }) as const;

export async function emitApprovalWaiting(
  tx: Tx,
  approval: Approval,
): Promise<void> {
  const { waits } = await approvalRecipients(tx.client, approval.id);
  await emitEvent(tx, {
    kind: "approval_waiting",
    ...about(approval),
    payload: { approval_id: approval.id, waits },
    changed: [approvalChange(approval)],
  });
}

/** Only for emergency work whose approval waits; anything else is told nothing. */
export async function emitStartedFirst(
  tx: Tx,
  approval: Approval,
): Promise<void> {
  const { rows } = await tx.client.query(
    `SELECT 1 FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.id = $1 AND a.state = 'waiting' AND ${EMERGENCY}`,
    [approval.id],
  );
  if (rows.length === 0) return;
  const { waits } = await approvalRecipients(tx.client, approval.id);
  await emitForSender(tx, {
    kind: APPROVAL_STARTED_FIRST,
    table: "work_order",
    siteId: approval.site,
    recordId: approval.order,
    payload: { approval_id: approval.id, waits },
  });
}

export async function emitApprovalDecided(
  tx: Tx,
  approval: Approval,
  decision: { id: string; decision: ApprovalDecision["decision"] },
): Promise<void> {
  const { outcome } = await approvalRecipients(
    tx.client,
    approval.id,
    tx.actor,
  );
  await emitEvent(tx, {
    kind:
      decision.decision === "approved"
        ? "approval_approved"
        : "approval_rejected",
    ...about(approval),
    payload: { approval_id: approval.id, outcome },
    changed: [
      approvalChange(approval),
      {
        table: "work_order_approval_decision",
        id: decision.id,
        // With who decided, `own_request` could name who sent the request.
        omit: ["own_request", "decided_on"],
      },
    ],
  });
}

export async function emitApprovalReassigned(
  tx: Tx,
  approval: Approval,
  to: string,
): Promise<void> {
  const { waits, outcome } = await approvalRecipients(
    tx.client,
    approval.id,
    tx.actor,
  );
  await emitEvent(tx, {
    kind: "approval_reassigned",
    ...about(approval),
    payload: {
      approval_id: approval.id,
      to_person_id: to,
      // The backup has heard that it waits.
      waits: waits.filter((person) => person === to),
      outcome,
    },
    changed: [approvalChange(approval)],
  });
}

/** Of the people an event kept as `told`, those who still should be told. */
export async function toldNow(
  db: Db,
  payload: Record<string, unknown>,
  told: keyof ApprovalRecipients,
): Promise<string[]> {
  const kept = payload[told];
  if (typeof payload.approval_id !== "string" || !Array.isArray(kept))
    return [];
  const now = await approvalRecipients(db, payload.approval_id);
  return now[told].filter((person) => kept.includes(person));
}

const OUTCOMES = [
  "approval_approved",
  "approval_rejected",
  "approval_reassigned",
] as const satisfies readonly NotificationKind[];

/**
 * The upgrade's one notice of all it made wait at a site (`approval-summary.ts`).
 * Only the notifications sender hears of it, as of `APPROVAL_STARTED_FIRST`.
 */
export const APPROVAL_UPGRADE_SUMMARY = "approval_upgrade_summary";

/** People's to read: no answer to a key, nor the API reference, has them. */
export const APPROVAL_KINDS: readonly string[] = [
  "approval_waiting",
  APPROVAL_UPGRADE_SUMMARY,
  ...OUTCOMES,
];

export const isApprovalKind = (kind: string): boolean =>
  APPROVAL_KINDS.includes(kind);

/**
 * The events whose automation rule runs, and entries about a rule in the audit
 * trail, a key may read. A run or an entry keeps the event it had, so this holds
 * whatever its rule starts from now; one of an event this Hum doesn't know stays
 * people's to read.
 */
export const KEY_RULE_EVENTS: readonly string[] = Object.keys(
  ruleEventConditions,
).filter((kind) => !isApprovalKind(kind));

/**
 * SQL for whether `reader` is a key that isn't told which rule made a change,
 * since no event a key may read started the run it was made in. `rule` is the
 * rule's id, `change` the row its transaction wrote, and `events` the
 * parameter that holds `KEY_RULE_EVENTS`. A stopped webhook call corrects its
 * run later (#1503), so such a run is also known by the entries it wrote.
 */
export const ruleKeptFromKey = (
  reader: string,
  rule: string,
  change: string,
  events: string,
) => `(hum_is_agent(${reader}) AND NOT EXISTS (
    SELECT 1 FROM automation_rule_run run
    WHERE run.rule_id = ${rule} AND run.event = ANY (${events}::text[])
      AND ((run.sync_txid = ${change}.sync_txid
          AND hum_sync_era(run.sync_seq) = hum_sync_era(${change}.sync_seq))
        OR (run.did @> '[{"kind":"webhook"}]' AND EXISTS (
          SELECT 1 FROM audit_entry wrote
          WHERE wrote.table_name = 'automation_rule_run' AND wrote.record_id = run.id
            AND wrote.sync_txid = ${change}.sync_txid
            AND hum_sync_era(wrote.sync_seq) = hum_sync_era(${change}.sync_seq))))))`;

/**
 * Expand the original grants once inside Postgres. Intersect with live
 * deciders (including the own-request bar) and readable work at this site.
 * Guests cannot decide. Only the detail query fetches codes and titles.
 */
const readableRoles = approvalRoles.filter((role) =>
  can(role, "readSiteRecords"),
);
const eligible = `
  SELECT p.id AS person, w.id, a.created_at AS asked_at, a.id AS approval_id
  FROM summary e
  CROSS JOIN LATERAL jsonb_each(e.payload -> 'approvals') grant_row
  CROSS JOIN LATERAL jsonb_array_elements_text(grant_row.value) recipient(id)
  JOIN work_order_approval a ON a.id = grant_row.key::uuid AND a.site_id = e.site_id
  JOIN work_order w ON w.id = a.work_order_id AND w.site_id = a.site_id
  JOIN site s ON s.id = w.site_id
  JOIN person p ON p.id = recipient.id::uuid AND p.organisation_id = s.organisation_id
  LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = recipient.id AND m.deleted_at IS NULL
  CROSS JOIN LATERAL (SELECT array_append(m.roles, p.company_role) AS roles) held
  WHERE a.state = 'waiting' AND s.deleted_at IS NULL AND w.deleted_at IS NULL
    AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM agent ag WHERE ag.id = p.id)
    AND held.roles && $2::text[]
    AND (a.approver_person_id = p.id OR a.backup_person_id = p.id OR a.approver_role = ANY(held.roles))
    AND (NOT a.forbid_own_request OR NOT (recipient.id = ANY(${ASKERS})))`;

export async function summaryCounts(
  db: Db,
  event: string,
): Promise<Map<string, number>> {
  const { rows } = await db.query<{ person: string; count: number }>(
    `WITH summary AS (SELECT site_id, payload FROM hum_event WHERE id = $1 AND kind = $3)
     SELECT person, count(*)::int AS count FROM (${eligible}) orders GROUP BY person`,
    [event, readableRoles, APPROVAL_UPGRADE_SUMMARY],
  );
  return new Map(rows.map((row) => [row.person, row.count]));
}

const mine = `WITH summary AS (
  SELECT e.site_id, e.payload FROM notification_item i
  JOIN hum_event e ON e.id = i.event_id
  WHERE i.notification_id = $1 AND i.person_id = $3 AND e.kind = $4
), orders AS (${eligible} AND p.id = $3)`;

export async function summaryCount(
  db: Db,
  person: string,
  notification: string,
): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `${mine} SELECT count(*)::int AS count FROM orders`,
    [notification, readableRoles, person, APPROVAL_UPGRADE_SUMMARY],
  );
  return rows[0]?.count ?? 0;
}

export async function upgradeOrders(
  db: Db,
  person: string,
  notification: string,
  site: string,
  after: string | null,
): Promise<{ page: UpgradeOrdersPage; version: string } | null> {
  // Version the entire readable projection in the same snapshot as this page.
  // A reassignment can replace a link without changing the total.
  const { rows } = await db.query<{
    count: number;
    version: string;
    orders: UpgradeOrdersPage["orders"] | null;
  }>(
    `${mine}, anchor AS (
       -- The cursor belongs to the original grant even after the job left
       -- the queue. Keep the full timestamp in Postgres for the comparison.
       SELECT a.created_at, a.id FROM summary e
       JOIN work_order_approval a ON a.site_id = e.site_id AND a.work_order_id = $6
       WHERE e.site_id = $5 AND (e.payload -> 'approvals' -> a.id::text) ? ($3::uuid)::text
     ), links AS (
       SELECT w.id, w.code, w.title, asked_at, approval_id
       FROM orders JOIN work_order w USING(id)
     ), page AS (
       SELECT * FROM links WHERE $6::uuid IS NULL OR
         (asked_at, approval_id) > (SELECT created_at, id FROM anchor)
       ORDER BY asked_at, approval_id LIMIT $7
     )
     SELECT (SELECT count(*)::int FROM links) AS count,
       (SELECT md5(string_agg(links::text, ',' ORDER BY asked_at, approval_id)) FROM links) AS version,
       (SELECT json_agg(json_build_object('id', id, 'code', code, 'title', title)
                        ORDER BY asked_at, approval_id) FROM page) AS orders
     WHERE EXISTS (SELECT 1 FROM summary WHERE site_id = $5)
       AND ($6::uuid IS NULL OR EXISTS (SELECT 1 FROM anchor))`,
    [
      notification,
      readableRoles,
      person,
      APPROVAL_UPGRADE_SUMMARY,
      site,
      after,
      UPGRADE_PAGE_SIZE + 1,
    ],
  );
  const row = rows[0];
  if (!row?.count) return null;
  const orders = row.orders ?? [];
  const more = orders.length > UPGRADE_PAGE_SIZE;
  if (more) orders.pop();
  return {
    version: row.version,
    page: {
      count: row.count,
      orders: await withTitleBy(db, orders, ({ id }) => id),
      next: more ? (orders.at(-1)?.id ?? null) : null,
    },
  };
}

/**
 * Whether a notification that hasn't left yet still should: a waiting one
 * while the person can decide it, and what came of one while they raised or
 * plan the work. True for a notification that isn't about an approval. `only`:
 * asked of the newest event of that kind in it, for a push that is about it.
 */
export async function stillTold(
  db: Db,
  person: string,
  notification: string,
  only: "approval_rejected" | null = null,
): Promise<boolean> {
  const { rows } = await db.query<{ kind: string; approval: string | null }>(
    `SELECT coalesce($3, n.kind) AS kind, (SELECT e.payload ->> 'approval_id'
                     FROM notification_item i JOIN hum_event e ON e.id = i.event_id
                     WHERE i.notification_id = n.id AND e.payload ? 'approval_id'
                       AND ($3::text IS NULL OR e.kind = $3)
                     ORDER BY e.created_at DESC, e.id DESC LIMIT 1) AS approval
     FROM notification n WHERE n.id = $1 AND n.person_id = $2`,
    [notification, person, only],
  );
  const row = rows[0];
  if (!row || !isApprovalKind(row.kind)) return true;
  if (row.kind === APPROVAL_UPGRADE_SUMMARY)
    return (await summaryCount(db, person, notification)) > 0;
  if (!row.approval) return false;
  const now = await approvalRecipients(db, row.approval);
  return now[row.kind === "approval_waiting" ? "waits" : "outcome"].includes(
    person,
  );
}

/** How many approvals and summaries of them a person's held pushes are about that still wait for them. */
export async function heldApprovals(db: Db, person: string): Promise<number> {
  const { rows } = await db.query<{ approval: string }>(
    `SELECT DISTINCT a.id AS approval
     FROM notification n
     JOIN notification_item i ON i.notification_id = n.id
     JOIN hum_event e ON e.id = i.event_id
     JOIN work_order_approval a ON a.id::text = e.payload ->> 'approval_id'
     WHERE n.person_id = $1 AND n.kind = 'approval_waiting'
       AND n.push_held_at IS NOT NULL AND a.state = 'waiting'`,
    [person],
  );
  let held = 0;
  for (const { approval } of rows)
    if ((await approvalRecipients(db, approval)).waits.includes(person))
      held += 1;
  const summaries = await db.query<{ id: string }>(
    `SELECT id FROM notification
     WHERE person_id = $1 AND kind = $2 AND push_held_at IS NOT NULL AND read_at IS NULL`,
    [person, APPROVAL_UPGRADE_SUMMARY],
  );
  for (const { id } of summaries.rows)
    if ((await summaryCount(db, person, id)) > 0) held += 1;
  return held;
}

const REASON_START = 120;

/** The start of a reason on one line, for the inbox entry. */
function startOf(reason: string): string {
  const letters = [...reason.replace(/\s+/g, " ").trim()];
  return letters.length <= REASON_START
    ? letters.join("")
    : `${letters
        .slice(0, REASON_START - 1)
        .join("")
        .trimEnd()}…`;
}

/** An event of an approval, as a notification's words need it. */
export interface ApprovalUpdate {
  payload: Record<string, unknown>;
  actor_name: string | null;
}

/**
 * The words' values for approval updates, as the work is now: a late approval
 * must not say that started work can start. `reasons` is for the inbox entry
 * alone, never a push or an email (rule 8).
 */
export async function approvalWords(
  db: Db,
  updates: readonly ApprovalUpdate[],
  reasons: boolean,
): Promise<
  (kind: NotificationKind, update: ApprovalUpdate) => NotificationWhatParams
> {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const named = (key: string) =>
    updates.flatMap(({ payload }) => text(payload[key]) ?? []);
  const facts = await db.query<
    RaisedBy & {
      id: string;
      started_first: boolean;
      can_start: boolean;
      reason: string | null;
    }
  >(
    `SELECT a.id, ${EMERGENCY} AND ${STARTED} AS started_first,
            a.state = 'approved' AND ${LATEST} AND NOT ${STARTED}
              AND w.status <> 'cancelled' AS can_start,
            d.reason, ${RAISED_BY}
     FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id
     LEFT JOIN work_order_approval_decision d ON d.approval_id = a.id
     ${RAISED_BY_FROM}
     WHERE a.id = ANY ($1::uuid[])`,
    [named("approval_id")],
  );
  const people = await db.query<{ id: string; name: string }>(
    "SELECT id, name FROM person WHERE id = ANY ($1::uuid[])",
    [named("to_person_id")],
  );
  return (kind, { payload, actor_name: by }) => {
    const now = facts.rows.find(({ id }) => id === payload.approval_id);
    if (!now) return {};
    switch (kind) {
      case "approval_waiting": {
        if (now.started_first) return { started_first: true };
        const asked = askedByOf(now);
        if (asked.kind === "hum") return {};
        return asked.kind === "pm"
          ? { pm: asked.name }
          : { asked_by: asked.name };
      }
      case "approval_approved":
        return { by, can_start: now.can_start };
      case "approval_rejected":
        return {
          by,
          ...(reasons && now.reason && { reason: startOf(now.reason) }),
        };
      case "approval_reassigned":
        return {
          by,
          to:
            people.rows.find(({ id }) => id === payload.to_person_id)?.name ??
            null,
        };
      default:
        return {};
    }
  };
}
