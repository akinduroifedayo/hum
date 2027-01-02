import { recordText, t } from "@hum/i18n/session";
import {
  type AgentKind,
  type InboxKind,
  isNotificationKind,
  type LaterWrite,
  MENTION_KINDS,
  NOTIFICATION_EVENTS,
  type NotificationActor,
  type NotificationFilter,
  type NotificationKind,
  type NotificationWhatParams,
  programInText,
  readsProposalKind,
  statusActions,
  type TitleBy,
  type WorkOrderStatus,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldAt, mayDo, type PersonRoles, rolesOf } from "./access.ts";
import { wordsOfOrders } from "./agent-fields.ts";
import { waitingProposals } from "./agent-proposals.ts";
import {
  APPROVAL_UPGRADE_SUMMARY,
  approvalWords,
  isApprovalKind,
  summaryCount,
  upgradeOrders,
} from "./approval-notices.ts";
import { approvalsFor } from "./approvals-waiting.ts";
import { SUGGESTED_PART } from "./automation-purchase.ts";
import { readSnapshot } from "./backlog.ts";
import {
  canRead,
  summaryReadable,
  textList,
  UUID_TEXT,
} from "./notifications.ts";
import type {
  PurchaseOrderRead,
  PurchasingNoticeAccess,
} from "./purchasing.ts";
import { toldOf } from "./work-order-approval-reads.ts";

/**
 * The notification inbox (#413, Notifications rules 1, 4, 6, 7 and 11): a
 * person's list, the Waiting for you counts and read marks. Every signed-in
 * person but a Requester has one. A read mark is not a change and writes no
 * audit entry.
 */

export interface NotificationWhat {
  kind: InboxKind;
  /** The catalog key for the plain case; `notificationWhat` picks the variant. */
  key: string;
  params: NotificationWhatParams;
}

export interface NotificationEntry {
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  /** The comment a mention names, so a link lands on it (#706); null for any other event. */
  comment_id: string | null;
}

export interface NotificationView extends TitleBy {
  allocated_order_id?: string;
  /** The newest approval event's approval (#1488): what a waiting one's push or email opens. */
  approval_id?: string;
  id: string;
  site_id: string | null;
  kind: InboxKind;
  record_table: string;
  record_id: string;
  /** The tag chip: a work order's or asset's code; null for records with none. */
  code: string | null;
  /** A work order or document title, a flag's or asset's name, or a request's asset or location. */
  title: string | null;
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  first_at: string;
  unread: boolean;
  update_count: number;
  /** The newest update's mentioned comment, as on `NotificationEntry`. */
  comment_id: string | null;
  /** Each update, newest first, when the row groups more than one. */
  items: NotificationEntry[];
}

export interface NotificationPage {
  notifications: NotificationView[];
  /** Pass as `before` for the next page; null at the end. */
  next: string | null;
}

export interface WaitingRow {
  count: number;
  oldest_at: string | null;
  oldest_age_seconds: number | null;
}

export interface WaitingCounts {
  /** Requests waiting for triage, for roles that triage; null hides the row. */
  requests: WaitingRow | null;
  /** The person's own open conflicts, late changes and changes not applied. */
  conflicts: WaitingRow | null;
  /** Open review queue entries, for Supervisors, Managers and Admins. */
  review: WaitingRow | null;
  /** Agents' proposals with no decision that the person could confirm (#572); null hides the row. */
  agent_proposals: WaitingRow | null;
  /**
   * Work orders waiting for the person's approval (#1488): `count` and
   * `oldest_asked_at` as their `ApprovalQueue` gives them. Null for whoever
   * has no `Approvals` at any of the sites.
   */
  approvals: WaitingRow | null;
}

export type NotificationsError = { error: "no_inbox" | "bad_request" };

/**
 * The open site (DESIGN.md Notifications): with one, the list, the counts
 * and mark-all keep to that site's rows plus rows with no site, which
 * belong to no site and so show at every one. Null spans every site.
 */
export type InboxSite = string | null;

/** `opened`: the person opened what this answers, so it tells them of any rejection it shows (Approval rule 7). */
export interface Opened {
  opened?: boolean;
}

/** `only`: as it reads from its newest update of this kind, for a push that is about it. */
export interface About {
  only?: NotificationKind | null;
}

export interface NotificationsService {
  upgradeOrders(
    person: string,
    notification: string,
    site: string,
    after: string | null,
  ): Promise<Awaited<ReturnType<typeof upgradeOrders>> | NotificationsError>;
  list(
    personId: string,
    filter: NotificationFilter,
    before: string | null,
    site?: InboxSite,
    how?: Opened,
  ): Promise<NotificationPage | NotificationsError>;
  /**
   * One of the person's notifications; null when gone or no longer readable.
   * Opened, it is as the list shows it. For a push it leaves out the reason
   * of a rejection (rule 8).
   */
  get(
    personId: string,
    id: string,
    how?: Opened & About,
  ): Promise<NotificationView | null | NotificationsError>;
  waiting(
    personId: string,
    site?: InboxSite,
    /** The later kinds of proposal the client can read; others aren't counted (#1472). */
    writes?: readonly LaterWrite[],
  ): Promise<WaitingCounts | NotificationsError>;
  markRead(
    personId: string,
    which: { ids: readonly string[] } | { all: true; site?: InboxSite },
  ): Promise<{ read: number } | NotificationsError>;
}

export const NOTIFICATION_PAGE_SIZE = 50;

/** Every signed-in person but a Requester has an inbox (rule 1). */
export function hasInbox(person: PersonRoles | undefined): boolean {
  if (!person || person.ended) return false;
  if (person.guestSite !== null) return true;
  const all = [
    ...(person.company ? [person.company] : []),
    ...[...person.sites.values()].flat(),
  ];
  return all.length === 0 || all.some((r) => r !== "Requester");
}

export function encodeCursor(at: string, id: string): string {
  return `${at}_${id}`;
}

export function decodeCursor(
  cursor: string,
): { at: string; id: string } | null {
  const [at, id, ...rest] = cursor.split("_");
  if (rest.length > 0 || !at || !id || !UUID_TEXT.test(id)) return null;
  const millis = at.match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})(?:\d{3})?Z$/,
  )?.[1];
  if (!millis || millis.startsWith("0000-")) return null;
  // A round trip rejects calendar rollovers. Keep the original timestamp for SQL.
  const check = `${millis}Z`;
  const parsed = new Date(check);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== check)
    return null;
  return { at, id };
}

type Db = Pool | PoolClient;

interface ListRow {
  allocated_order_id: string | null;
  allocated_order_version: number | null;
  held_amendment_id: string | null;
  id: string;
  site_id: string | null;
  kind: string;
  record_table: string;
  record_id: string;
  first_event_at: Date;
  last_event_at: Date;
  cursor_at: string;
  update_count: number;
  read_at: Date | null;
  code: string | null;
  title: string | null;
  document_title_message_key: string | null;
}

interface ItemRow {
  notification_id: string;
  kind: string;
  record_id: string;
  payload: Record<string, unknown>;
  actor_name: string | null;
  actor_role: string | null;
  actor_program: AgentKind | null;
  created_at: Date;
}

async function inboxOwner(
  db: Db,
  personId: string,
): Promise<PersonRoles | null> {
  const person = (await rolesOf(db, [personId])).get(personId);
  return person && hasInbox(person) ? person : null;
}

async function whatOf(
  personId: string,
  item: ItemRow,
  names: Record<
    "crews" | "shifts" | "rules" | "authors",
    Map<string, string>
  > & { approval: Awaited<ReturnType<typeof approvalWords>> },
): Promise<NotificationWhat | null> {
  if (!isNotificationKind(item.kind)) return null;
  const kind = item.kind;
  const params: NotificationWhatParams = names.approval(kind, item);
  const p = item.payload;
  // A rule's name when the event was raised; one from before that was kept has today's.
  const ruleNamed = (id: unknown) =>
    typeof p.rule_name === "string"
      ? p.rule_name
      : (names.rules.get(String(id)) ?? null);
  if (kind === "recheck_reopened" && typeof p.step_id === "string")
    params.step_id = p.step_id;
  else if (kind === "work_assigned") {
    const named = textList(p.person_ids).includes(personId);
    if (!named && typeof p.crew_id === "string")
      params.crew = names.crews.get(p.crew_id) ?? null;
  } else if (kind === "work_moved_back" && typeof p.to === "string") {
    params.status = p.to as WorkOrderStatus;
  } else if (kind === "work_rescheduled") {
    params.day = typeof p.day === "string" ? p.day : null;
    params.shift =
      typeof p.shift_id === "string"
        ? (names.shifts.get(p.shift_id) ?? null)
        : null;
  } else if (kind === "work_due") {
    params.due = p.due === "overdue" ? "overdue" : "today";
    if (typeof p.more === "number" && p.more > 0) params.more = p.more;
  } else if (kind === "automation_rule_notice") {
    params.rule = ruleNamed(p.rule_id);
    params.started_by = isNotificationKind(p.started_by) ? p.started_by : null;
  } else if (kind === "purchase_suggested") {
    params.rule = ruleNamed(p.rule_id);
  } else if (kind === "automation_rule_paused") {
    params.rule = ruleNamed(item.record_id);
    params.author = names.authors.get(String(p.author_id)) ?? null;
    params.reason = p.reason === "author_gone" ? p.reason : "too_many_runs";
  }
  return { kind, key: NOTIFICATION_EVENTS[kind].what, params };
}

/** Who did it. A comment an agent or integration wrote never reads as a person's (Comments rule 10). */
function actorOf(item: ItemRow): NotificationEntry["actor"] {
  if (!item.actor_name) return null;
  const actor = { name: item.actor_name, role: item.actor_role };
  if (
    !item.actor_program ||
    (item.kind !== "mentioned" && item.kind !== "work_commented")
  )
    return actor;
  const program = { name: item.actor_name, kind: item.actor_program };
  return { ...actor, name: programInText(program), program };
}

/** The comment a mention event names (`comments.ts` writes its id), else null. */
function mentionedComment(item: ItemRow): string | null {
  if (!isNotificationKind(item.kind) || !MENTION_KINDS.includes(item.kind))
    return null;
  const id = item.payload.comment_id;
  return typeof id === "string" && UUID_TEXT.test(id) ? id.toLowerCase() : null;
}

/**
 * When a due-work row `n` is out of the inbox (#748 ruling): its order is
 * complete, closed or cancelled, or a later shift start gave the order a
 * newer reminder. Rows are never deleted (the app login can't), so they
 * leave at read time; a reopened order's latest reminder comes back.
 */
export const DUE_ROW_GONE = `(
  EXISTS (SELECT 1 FROM work_order done WHERE done.id = n.record_id
            AND done.status IN ('complete', 'closed', 'cancelled'))
  OR EXISTS (SELECT 1 FROM notification later
             WHERE later.person_id = n.person_id AND later.kind = 'work_due'
               AND later.record_table = n.record_table AND later.record_id = n.record_id
               AND (later.first_event_at, later.id) > (n.first_event_at, n.id)))`;

type LoadedPage = NotificationPage & {
  /** The approvals whose rejection the page shows. */
  rejections: string[];
};

/** `forInbox`: for the inbox itself, and not a push or an email about one row. */
async function load(
  db: Db,
  personId: string,
  filter: NotificationFilter,
  before: string | null,
  only: string | null,
  site: InboxSite,
  forInbox: boolean,
  purchaseNoticeAccess?: PurchasingNoticeAccess,
  purchaseOrderRead?: PurchaseOrderRead,
  about: NotificationKind | null = null,
): Promise<LoadedPage | NotificationsError> {
  const person = await inboxOwner(db, personId);
  if (!person) return { error: "no_inbox" };
  if (site !== null && !UUID_TEXT.test(site)) return { error: "bad_request" };
  const cursor = before === null ? null : decodeCursor(before);
  if (before !== null && cursor === null) return { error: "bad_request" };
  // An older cursor truncated its anchor to milliseconds. Recover the time
  // only if the anchor still belongs to that same millisecond.
  const legacyCursor = cursor !== null && /\.\d{3}Z$/.test(cursor.at);
  const res = await db.query<ListRow>(
    `SELECT n.id, n.site_id, n.kind, n.record_table, n.record_id, n.first_event_at,
            n.last_event_at, n.update_count, n.read_at,
            approval.payload->>'allocated_order_id' AS allocated_order_id,
            approval.payload->>'held_amendment_id' AS held_amendment_id,
            (approval.payload->'order_version')::integer AS allocated_order_version,
            to_char(n.last_event_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
            CASE n.record_table
              WHEN 'work_order' THEN w.code
              WHEN 'asset' THEN ast.code
              WHEN 'location' THEN loc.code
              WHEN 'pm' THEN pm.code
              WHEN 'part_transfer_site' THEN transfer.snapshot ->> 'part_code'
              WHEN 'part_stock_alert' THEN stock_part.code
              WHEN 'automation_rule_run' THEN suggested_part.code
              WHEN 'purchase_order' THEN po.code
              WHEN 'purchase_request' THEN CASE
                WHEN approval.payload ? 'held_amendment_id' THEN NULL
                ELSE coalesce(pao.code, po.code, pr.code)
              END
            END AS code,
            CASE n.record_table
              WHEN 'webhook' THEN hook.name
              WHEN 'work_order' THEN w.title
              WHEN 'equipment_flag' THEN f.name
              WHEN 'request' THEN coalesce(ra.name, rl.name)
              WHEN 'document' THEN d.title
              WHEN 'asset' THEN ast.name
              WHEN 'location' THEN hum_location_name(loc, $10)
              WHEN 'pm' THEN pm.title
              WHEN 'part_transfer_site' THEN transfer.snapshot ->> 'part_name'
              WHEN 'home_default' THEN hd.name
              WHEN 'automation_rule' THEN automation_rule.name
              WHEN 'part_stock_alert' THEN stock_part.name
              WHEN 'automation_rule_run' THEN suggested_part.name
              WHEN 'report_run' THEN report_run.name
              WHEN 'purchase_order' THEN po_vendor.name
              WHEN 'purchase_request' THEN CASE
                WHEN approval.payload ? 'held_amendment_id' THEN coalesce(pha_po.code, pha_pao.code)
                ELSE coalesce(pao_vendor.name, po_vendor.name, pr_part.name)
              END
            END AS title,
            d.title_message_key AS document_title_message_key
     FROM notification n
     LEFT JOIN webhook hook ON n.record_table='webhook' AND hook.id=n.record_id AND hook.site_id=n.site_id
     LEFT JOIN LATERAL (
       SELECT e.payload FROM notification_item i JOIN hum_event e ON e.id = i.event_id
       WHERE i.notification_id = n.id
         AND (e.payload ? 'allocated_order_id' OR e.payload ? 'held_amendment_id' OR e.payload ? 'order_id')
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT 1
     ) approval ON n.kind = 'purchase_request_needs_approval'
     LEFT JOIN purchase_request pr ON n.record_table = 'purchase_request' AND pr.id = n.record_id
     LEFT JOIN part pr_part ON pr_part.id = pr.part_id
     LEFT JOIN purchase_order po ON (n.record_table = 'purchase_order' AND po.id = n.record_id)
       OR (n.record_table = 'purchase_request' AND po.id = (approval.payload->>'order_id')::uuid)
     LEFT JOIN purchase_terms po_terms ON po_terms.id = po.terms_id
     LEFT JOIN vendor po_vendor ON po_vendor.id = po_terms.vendor_id
     LEFT JOIN purchase_allocated_order pao ON n.record_table = 'purchase_request'
       AND pao.id = (approval.payload->>'allocated_order_id')::uuid
     LEFT JOIN vendor pao_vendor ON pao_vendor.id = pao.vendor_id
     LEFT JOIN purchase_held_amendment pha ON n.record_table = 'purchase_request'
       AND pha.id = (approval.payload->>'held_amendment_id')::uuid
     LEFT JOIN purchase_receipt pha_r ON pha_r.id = pha.receipt_id
     LEFT JOIN purchase_order pha_po ON pha_po.id = pha_r.order_id
     LEFT JOIN purchase_order_allocation pha_a ON pha_a.id = pha_r.allocation_id
     LEFT JOIN purchase_allocated_order pha_pao ON pha_pao.id = pha_a.order_id
     LEFT JOIN home_default hd ON n.record_table = 'home_default' AND hd.id = n.record_id
     LEFT JOIN part_transfer_site transfer ON n.record_table = 'part_transfer_site' AND transfer.id = n.record_id
     LEFT JOIN part_stock_alert stock_alert ON n.record_table = 'part_stock_alert' AND stock_alert.id = n.record_id
     LEFT JOIN part_stock_target stock_target ON stock_target.id = stock_alert.target_id AND stock_target.site_id = n.site_id
     LEFT JOIN part stock_part ON stock_part.id = stock_target.part_id
     LEFT JOIN LATERAL (${SUGGESTED_PART}) suggested_part ON n.record_table = 'automation_rule_run'
     LEFT JOIN work_order w ON n.record_table = 'work_order' AND w.id = n.record_id
     LEFT JOIN equipment_flag f ON n.record_table = 'equipment_flag' AND f.id = n.record_id
     LEFT JOIN document d ON n.record_table = 'document' AND d.id = n.record_id
     LEFT JOIN request r ON n.record_table = 'request' AND r.id = n.record_id
     LEFT JOIN asset ra ON ra.id = r.asset_id
     LEFT JOIN location rl ON rl.id = r.location_id
     LEFT JOIN asset ast ON n.record_table = 'asset' AND ast.id = n.record_id
     LEFT JOIN location loc ON n.record_table = 'location' AND loc.id = n.record_id
     LEFT JOIN pm ON n.record_table = 'pm' AND pm.id = n.record_id
     LEFT JOIN automation_rule ON n.record_table = 'automation_rule' AND automation_rule.id = n.record_id
     LEFT JOIN report_run ON n.record_table = 'report_run' AND report_run.id = n.record_id
     WHERE n.person_id = $1
       AND ($2::boolean IS FALSE OR n.read_at IS NULL)
       AND ($3::text[] IS NULL OR n.kind = ANY($3::text[]))
       AND ($4::timestamptz IS NULL OR (n.last_event_at, n.id) < (
         coalesce((SELECT last_event_at FROM notification
                   WHERE id = $5::uuid AND person_id = $1 AND $7::boolean
                     AND last_event_at >= $4::timestamptz
                     AND last_event_at < $4::timestamptz + interval '1 millisecond'),
                  $4::timestamptz),
         $5::uuid
       ))
       AND ($8::uuid IS NULL OR n.id = $8::uuid)
       AND ($9::uuid IS NULL OR n.site_id = $9::uuid OR n.site_id IS NULL)
       -- Due work (issue 748 ruling): one row per order, the latest shift
       -- start's, and none once the order is done.
       AND NOT (n.kind = 'work_due' AND ${DUE_ROW_GONE})
       -- An approval that waits is a count (rule 4). Its row is for its push and email.
       AND (n.kind <> 'approval_waiting' OR $8::uuid IS NOT NULL)
     ORDER BY n.last_event_at DESC, n.id DESC
     LIMIT $6`,
    [
      personId,
      filter === "unread",
      filter === "mentions" ? MENTION_KINDS : null,
      cursor?.at ?? null,
      cursor?.id ?? null,
      NOTIFICATION_PAGE_SIZE + 1,
      legacyCursor,
      only,
      site,
      t("session.records.unplacedAssets"),
    ],
  );
  const page = res.rows.slice(0, NOTIFICATION_PAGE_SIZE);
  const last = page.at(-1);
  const next =
    res.rows.length > NOTIFICATION_PAGE_SIZE && last
      ? encodeCursor(last.cursor_at, last.id)
      : null;
  // Rule 7 again at read time: a row whose record the person can no
  // longer read stays out of the list.
  const readable = new Map<string, boolean>();
  const shown: ListRow[] = [];
  // A PM summary counts the orders the reader can read now (#524), and the
  // upgrade's summary the approvals that still wait for them (#1481).
  const summaryCounts = new Map<string, number>();
  for (const row of page) {
    if (row.kind === "webhook_switched_off") {
      if (
        row.site_id &&
        row.title &&
        mayDo(heldAt(person, row.site_id), "setUpWebhooks")
      )
        shown.push(row);
      continue;
    }
    if (
      row.kind === "pm_work_orders_summary" ||
      row.kind === APPROVAL_UPGRADE_SUMMARY
    ) {
      const count =
        row.kind === APPROVAL_UPGRADE_SUMMARY
          ? await summaryCount(db, personId, row.id)
          : (await summaryReadable(db, personId, row.id, person)).length;
      if (count === 0) continue;
      summaryCounts.set(row.id, count);
      shown.push(row);
      continue;
    }
    const key =
      row.held_amendment_id ??
      (row.allocated_order_id
        ? `allocated:${row.allocated_order_id}:${row.allocated_order_version}`
        : `${row.record_table}:${row.record_id}`);
    let ok = readable.get(key);
    if (ok === undefined) {
      ok =
        row.record_table === "purchase_request"
          ? (await purchaseNoticeAccess?.(
              db,
              personId,
              row.record_id,
              false,
              null,
              row.allocated_order_version,
              row.allocated_order_id,
              row.held_amendment_id,
            )) === true
          : row.record_table === "purchase_order"
            ? (await purchaseOrderRead?.(db, personId, row.record_id)) === true
            : await canRead(
                db,
                personId,
                row.record_table,
                row.record_id,
                person,
              );
      readable.set(key, ok);
    }
    // Only staff read an approval, whatever work a guest was given since.
    if (isApprovalKind(row.kind))
      ok &&= mayDo(heldAt(person, row.site_id), "readSiteRecords");
    if (ok && isNotificationKind(row.kind)) shown.push(row);
  }
  const items =
    shown.length === 0
      ? []
      : (
          await db.query<ItemRow>(
            `SELECT i.notification_id, CASE WHEN e.kind = 'approval_upgrade_summary' THEN '{}'::jsonb ELSE e.payload END AS payload, p.name AS actor_name,
                    ag.kind AS actor_program,
                    CASE WHEN n.kind = 'approval_waiting' THEN n.kind ELSE e.kind END AS kind, e.record_id,
                    e.actor_role, e.created_at
             FROM notification_item i
             JOIN notification n ON n.id = i.notification_id
             JOIN hum_event e ON e.id = i.event_id
             LEFT JOIN person p ON p.id = e.actor_person_id
             LEFT JOIN agent ag ON ag.id = e.actor_person_id
             WHERE i.notification_id = ANY($1::uuid[])
               AND ($2::text IS NULL OR e.kind = $2)
             ORDER BY e.created_at DESC, e.id DESC`,
            [shown.map((r) => r.id), about],
          )
        ).rows;
  const crewIds = new Set<string>();
  const shiftIds = new Set<string>();
  const ruleIds = new Set<string>();
  const authorIds = new Set<string>();
  for (const item of items) {
    if (typeof item.payload.crew_id === "string")
      crewIds.add(item.payload.crew_id);
    if (typeof item.payload.shift_id === "string")
      shiftIds.add(item.payload.shift_id);
    if (
      typeof item.payload.rule_id === "string" &&
      typeof item.payload.rule_name !== "string"
    )
      ruleIds.add(item.payload.rule_id);
    if (item.kind === "automation_rule_paused") {
      ruleIds.add(item.record_id);
      if (typeof item.payload.author_id === "string")
        authorIds.add(item.payload.author_id);
    }
  }
  const names = {
    crews: new Map(
      (
        await db.query<{ id: string; name: string }>(
          "SELECT id, name FROM site_crew WHERE id = ANY($1::uuid[])",
          [[...crewIds]],
        )
      ).rows.map((r) => [r.id, r.name]),
    ),
    shifts: new Map(
      (
        await db.query<{ id: string; name: string }>(
          "SELECT id, name FROM site_shift WHERE id = ANY($1::uuid[])",
          [[...shiftIds]],
        )
      ).rows.map((r) => [r.id, r.name]),
    ),
    rules: new Map(
      (
        await db.query<{ id: string; name: string }>(
          "SELECT id, name FROM automation_rule WHERE id = ANY($1::uuid[])",
          [[...ruleIds]],
        )
      ).rows.map((r) => [r.id, r.name]),
    ),
    authors: new Map(
      (
        await db.query<{ id: string; name: string }>(
          "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
          [[...authorIds]],
        )
      ).rows.map((r) => [r.id, r.name]),
    ),
    approval: await approvalWords(
      db,
      items.filter((item) => isApprovalKind(item.kind)),
      forInbox,
    ),
  };
  const approvals = new Map<string, string>();
  const rejections: string[] = [];
  const byNotification = new Map<string, NotificationEntry[]>();
  for (const item of items) {
    const what = await whatOf(personId, item, names);
    if (!what) continue;
    const approval = isApprovalKind(item.kind) && item.payload.approval_id;
    if (typeof approval === "string") {
      if (!approvals.has(item.notification_id))
        approvals.set(item.notification_id, approval);
      if (what.kind === "approval_rejected") rejections.push(approval);
    }
    const list = byNotification.get(item.notification_id) ?? [];
    list.push({
      what,
      actor: actorOf(item),
      at: item.created_at.toISOString(),
      comment_id: mentionedComment(item),
    });
    byNotification.set(item.notification_id, list);
  }
  const notifications: NotificationView[] = [];
  const words = await wordsOfOrders(
    db,
    shown.flatMap((row) =>
      row.record_table === "work_order" ? [row.record_id] : [],
    ),
  );
  for (const row of shown) {
    const title_by =
      row.record_table === "work_order" && row.title !== null
        ? words.title(row.record_id, row.title)
        : undefined;
    const entries = byNotification.get(row.id) ?? [];
    const count = summaryCounts.get(row.id);
    if (count !== undefined)
      for (const entry of entries) entry.what.params.count = count;
    const latest = entries[0];
    const kind = about ?? (row.kind as InboxKind);
    const approval = approvals.get(row.id);
    notifications.push({
      id: row.id,
      site_id: row.site_id,
      kind,
      record_table: row.record_table,
      record_id: row.record_id,
      ...(row.allocated_order_id && {
        allocated_order_id: row.allocated_order_id,
      }),
      ...(approval && { approval_id: approval }),
      code: row.code || null,
      // A site has no title of its own: the summary names what it sums up.
      title:
        count !== undefined
          ? kind === APPROVAL_UPGRADE_SUMMARY
            ? t("session.notifications.title.approvals")
            : t("session.notifications.title.pmWorkOrders")
          : row.held_amendment_id && row.title
            ? t("session.purchase-exceptions.amendmentTo", { code: row.title })
            : recordText(row.document_title_message_key, row.title),
      ...(title_by && { title_by }),
      what: latest?.what ?? {
        kind,
        key:
          kind === "webhook_switched_off"
            ? "session.notifications.what.webhookSwitchedOff"
            : NOTIFICATION_EVENTS[kind].what,
        params: count !== undefined ? { count } : {},
      },
      actor: latest?.actor ?? null,
      at: row.last_event_at.toISOString(),
      first_at: row.first_event_at.toISOString(),
      unread: row.read_at === null,
      update_count: row.update_count,
      comment_id: latest?.comment_id ?? null,
      items: row.update_count > 1 ? entries : [],
    });
  }
  return { notifications, next, rejections };
}

/**
 * One of a person's notifications as the list shows it, read on `db`: the
 * dispatcher reads a row it has just made inside its own transaction to
 * write its email (#413, rule 8), so without a rejection's reason. Null when
 * gone or no longer readable.
 */
export async function notificationView(
  db: Db,
  personId: string,
  id: string,
  purchaseNoticeAccess?: PurchasingNoticeAccess,
  purchaseOrderRead?: PurchaseOrderRead,
  about: NotificationKind | null = null,
): Promise<NotificationView | null | NotificationsError> {
  if (!UUID_TEXT.test(id)) return null;
  const page = await load(
    db,
    personId,
    "all",
    null,
    id.toLowerCase(),
    null,
    false,
    purchaseNoticeAccess,
    purchaseOrderRead,
    about,
  );
  return "error" in page ? page : (page.notifications[0] ?? null);
}

export function createNotificationsService({
  pool,
  now = Date.now,
  purchaseNoticeAccess,
  purchaseOrderRead,
}: {
  pool: Pool;
  now?: () => number;
  purchaseNoticeAccess?: PurchasingNoticeAccess;
  purchaseOrderRead?: PurchaseOrderRead;
}): NotificationsService {
  /** The inbox's own read, which tells an `opened` one's person of the rejections in it. */
  async function read(
    personId: string,
    filter: NotificationFilter,
    before: string | null,
    only: string | null,
    site: InboxSite,
    opened: boolean,
  ): Promise<NotificationPage | NotificationsError> {
    const page = await load(
      pool,
      personId,
      filter,
      before,
      only,
      site,
      true,
      purchaseNoticeAccess,
      purchaseOrderRead,
    );
    if ("error" in page) return page;
    const { rejections, ...shown } = page;
    if (opened && rejections.length > 0)
      await toldOf(pool, personId, rejections, "id");
    return shown;
  }

  return {
    list(personId, filter, before, site = null, { opened = false } = {}) {
      return read(personId, filter, before, null, site, opened);
    },

    async get(personId, id, { opened = false, only = null } = {}) {
      if (!opened)
        return notificationView(
          pool,
          personId,
          id,
          purchaseNoticeAccess,
          purchaseOrderRead,
          only,
        );
      if (!UUID_TEXT.test(id)) return null;
      const page = await read(
        personId,
        "all",
        null,
        id.toLowerCase(),
        null,
        true,
      );
      return "error" in page ? page : (page.notifications[0] ?? null);
    },

    async upgradeOrders(person, notification, site, after) {
      if (!(await inboxOwner(pool, person))) return { error: "no_inbox" };
      return upgradeOrders(pool, person, notification, site, after);
    },

    async waiting(personId, site = null, writes = []) {
      const person = await inboxOwner(pool, personId);
      if (!person) return { error: "no_inbox" };
      if (site !== null && !UUID_TEXT.test(site))
        return { error: "bad_request" };
      const sites = (
        await pool.query<{ id: string }>(
          `SELECT s.id FROM site s JOIN person p ON p.organisation_id = s.organisation_id
           WHERE p.id = $1 AND s.deleted_at IS NULL`,
          [personId],
        )
      ).rows
        .map((r) => r.id)
        .filter((id) => site === null || id === site.toLowerCase());
      const where = (action: Parameters<typeof mayDo>[1]) =>
        sites.filter((site) => mayDo(heldAt(person, site), action));
      const triage = where("triageRequests");
      const reviews = where("settleAnyConflict");
      const reads = where("readSiteRecords");
      const row = (r: { count: number; oldest: Date | null }): WaitingRow => ({
        count: Number(r.count),
        oldest_at: r.oldest?.toISOString() ?? null,
        oldest_age_seconds: r.oldest
          ? Math.max(0, Math.floor((now() - r.oldest.getTime()) / 1000))
          : null,
      });
      const requests =
        triage.length === 0
          ? null
          : row(
              (
                await pool.query<{ count: number; oldest: Date | null }>(
                  `SELECT count(*)::int AS count, min(created_at) AS oldest FROM request
                   WHERE site_id = ANY($1::uuid[]) AND state = 'sent' AND deleted_at IS NULL`,
                  [triage],
                )
              ).rows[0] ?? { count: 0, oldest: null },
            );
      const review =
        reviews.length === 0
          ? null
          : row(
              (
                await pool.query<{ count: number; oldest: Date | null }>(
                  `SELECT count(*)::int AS count, min(created_at) AS oldest FROM sync_conflict
                   WHERE site_id = ANY($1::uuid[]) AND route = 'review_queue'
                     AND status = 'open' AND deleted_at IS NULL`,
                  [reviews],
                )
              ).rows[0] ?? { count: 0, oldest: null },
            );
      // A change of mine that needs review or my conflict waiting (rule 3):
      // my open late changes and conflicts, and my refused asset and location
      // changes not yet sent again or discarded (Not applied · yours).
      const mine = (
        await pool.query<{ count: number; oldest: Date | null }>(
          `SELECT count(*)::int AS count, min(at) AS oldest FROM (
             SELECT c.created_at AS at FROM sync_conflict c
             WHERE c.site_id = ANY($2::uuid[]) AND c.client_person_id = $1::text
               AND c.route IN ('conflict_inbox', 'review_queue')
               AND c.status = 'open' AND c.deleted_at IS NULL
             UNION ALL
             SELECT ch.created_at FROM sync_change ch
             WHERE ch.site_id = ANY($2::uuid[]) AND ch.person_id = $1::text
               AND ch.outcome = 'refused'
               AND ch.table_name IN ('asset', 'location')
               AND ch.payload ->> 'op' IN ('create', 'update', 'command')
               AND ch.response ->> 'reason' <> 'not_a_member'
               AND ch.response ->> 'detail' IS DISTINCT FROM 'not_resendable'
               AND NOT EXISTS (
                 SELECT 1 FROM sync_change action
                 WHERE action.site_id = ch.site_id AND action.person_id = ch.person_id
                   AND action.table_name = ch.table_name AND action.record_id = ch.record_id
                   AND hum_refusal_target(action) = ch.change_id)
           ) waiting`,
          [personId, reads],
        )
      ).rows[0] ?? { count: 0, oldest: null };
      const ownsConflicts = reads.some((site) =>
        mayDo(heldAt(person, site), "settleOwnConflict"),
      );
      const conflicts =
        ownsConflicts || Number(mine.count) > 0 ? row(mine) : null;
      const confirms = (action: Parameters<typeof mayDo>[1]) =>
        reads.filter((site) => mayDo(heldAt(person, site), action));
      const proposals = await waitingProposals(pool, {
        plan: confirms("planWorkOrders"),
        edit: confirms("editWorkOrders"),
        override: confirms("overridePriority"),
        assets: confirms("editAssetsAndLocations"),
        triage: confirms("triageRequests"),
        moves: readsProposalKind(writes, "status_move")
          ? Object.fromEntries(statusActions.map((a) => [a, confirms(a)]))
          : {},
        readings: readsProposalKind(writes, "meter_reading")
          ? confirms("recordMeterReading")
          : [],
        comments: readsProposalKind(writes, "comment")
          ? confirms("commentOnRecords")
          : [],
        commentEdits: readsProposalKind(writes, "comment_edit")
          ? confirms("commentOnRecords")
          : [],
        commentWithdrawals: readsProposalKind(writes, "comment_withdraw")
          ? confirms("commentOnRecords")
          : [],
        requests: readsProposalKind(writes, "request_create")
          ? confirms("sendAppRequest")
          : [],
      });
      const approvals = await readSnapshot(pool, async (db) => {
        let shown = false;
        const asked: string[] = [];
        for (const at of reads) {
          const admin = mayDo(heldAt(person, at), "setUpApprovalRules");
          const queue = await approvalsFor(db, at, personId, admin);
          shown ||= queue.available;
          asked.push(...queue.mine.map(({ approval }) => approval.asked_at));
        }
        const [oldest] = asked.sort();
        return shown
          ? { count: asked.length, oldest: oldest ? new Date(oldest) : null }
          : null;
      });
      return {
        requests,
        conflicts,
        review,
        agent_proposals: proposals && row(proposals),
        approvals: approvals && row(approvals),
      };
    },

    async markRead(personId, which) {
      const person = await inboxOwner(pool, personId);
      if (!person) return { error: "no_inbox" };
      if ("ids" in which && !which.ids.every((id) => UUID_TEXT.test(id)))
        return { error: "bad_request" };
      const site = "all" in which ? (which.site ?? null) : null;
      if (site !== null && !UUID_TEXT.test(site))
        return { error: "bad_request" };
      // A read mark is not a change: no actor, no audit entry (rule 11).
      const res =
        "all" in which
          ? await pool.query(
              `UPDATE notification SET read_at = now()
               WHERE person_id = $1 AND read_at IS NULL AND kind <> 'approval_waiting'
                 AND ($2::uuid IS NULL OR site_id = $2::uuid OR site_id IS NULL)`,
              [personId, site],
            )
          : await pool.query(
              `UPDATE notification SET read_at = now()
               WHERE person_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL
                 AND kind <> 'approval_waiting'`,
              [personId, which.ids],
            );
      return { read: res.rowCount ?? 0 };
    },
  };
}
