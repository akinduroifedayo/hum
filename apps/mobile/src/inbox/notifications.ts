import { t } from "@hum/i18n/mobile";
import {
  can,
  creditedWords,
  type InboxKind,
  isRole,
  type NotificationEntry,
  type NotificationView,
  notificationWhat,
  type WordsBy as Program,
  type Role,
  roleName,
  type SavedNotifications,
  siteDay,
  type WaitingRow,
  type WorkOrderStatus,
  whenParts,
} from "@hum/session";
import { queueCopy } from "../agent-proposals/copy.ts";
import type { RequestsInbox } from "../requests/model.ts";
import { notificationCopy as copy } from "./copy.ts";
import { type Inbox, type InboxItem, lateShownAt, shownAt } from "./model.ts";

/**
 * The Inbox tab's two parts (DESIGN.md "Notifications (#409)"): the
 * *Waiting for you* count rows, read from what this phone holds, and the
 * notification feed, read from Hum and kept on the phone for offline.
 */

/** Icons a notification part draws; each is in the kit (`shell/icons.tsx`). */
export type NotificationIcon =
  | "person"
  | "at"
  | "comment"
  | "downtime"
  | "alert"
  | "today"
  | "hold"
  | "ban"
  | "history"
  | "approval"
  | "document-file"
  | "status-requested"
  | "status-to-plan"
  | "status-planned"
  | "status-scheduled"
  | "status-started"
  | "status-complete"
  | "status-closed"
  | "clock"
  | "inbox"
  | "source-agent"
  | "source-automation";

// ---------------------------------------------------------------------------
// Waiting for you

export interface WaitingRowView {
  id: "approvals" | "requests" | "conflicts" | "agent_proposals";
  icon: NotificationIcon;
  label: string;
  sub: string;
  count: number;
  /** Crimson while something needs review (#57); neutral otherwise. */
  tone: "crimson" | "neutral";
}

/** `8 min`, `2 h`, `3 d`: how long the oldest item has waited. */
export function ageText(fromIso: string, now: number): string {
  const minutes = Math.max(1, Math.floor((now - Date.parse(fromIso)) / 60_000));
  if (minutes < 60) return copy.ageMinutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return copy.ageHours(hours);
  return copy.ageDays(Math.floor(hours / 24));
}

function oldest(times: readonly string[]): string | null {
  let first: string | null = null;
  for (const at of times)
    if (!Number.isNaN(Date.parse(at)) && (!first || at < first)) first = at;
  return first;
}

function itemAt(item: InboxItem): string {
  switch (item.kind) {
    case "clash":
      return item.conflict.created_at;
    case "not_applied":
      return item.refusal.change.made_at;
    case "settled_first":
      return item.attempt.change.made_at;
  }
}

/** Every role that holds a Conflict Inbox of its own (#57, #76). */
export const holdsConflictInbox = (held: readonly Role[]): boolean =>
  held.some((r) => can(r, "settleOwnConflict"));

function line(count: number, times: readonly string[], now: number): string {
  const first = oldest(times);
  return count === 0
    ? copy.nothingToReview
    : first
      ? copy.waitingLine(count, ageText(first, now))
      : copy.waitingLine(count, ageText(new Date(now).toISOString(), now));
}

/**
 * The *Waiting for you* rows, in order. `Requests` only for a role that
 * triages (hidden, not greyed). `Conflicts and review` for every role with a
 * Conflict Inbox, and for a Viewer only while they hold their own refused
 * change (#259). A Requester gets none (#310).
 */
export function waitingRows(input: {
  held: readonly Role[];
  inbox: Inbox;
  requests: RequestsInbox | null | undefined;
  /** What waits for their approval, as Hum counts it (#1488); null hides the row. */
  approvals?: WaitingRow | null;
  /** Outside agents' proposals this person could confirm (#572); null or absent hides the row. */
  agentProposals?: { count: number; oldestAt: string | null } | null;
  now: number;
}): WaitingRowView[] {
  const { held, inbox, requests, approvals, agentProposals, now } = input;
  const rows: WaitingRowView[] = [];
  if (approvals)
    rows.push({
      id: "approvals",
      icon: "approval",
      label: t("mobile.approvals.title"),
      sub: approvals.count
        ? line(
            approvals.count,
            approvals.oldest_at ? [approvals.oldest_at] : [],
            now,
          )
        : t("mobile.approvals.empty"),
      count: approvals.count,
      tone: "neutral",
    });
  if (requests) {
    const open = requests.rows.filter((r) => !r.queued);
    rows.push({
      id: "requests",
      // The kit's `requested` flag (board 409-01), as on web.
      icon: "status-requested",
      label: copy.requests,
      sub: line(
        open.length,
        open.map((r) => r.request.created_at),
        now,
      ),
      count: open.length,
      tone: "neutral",
    });
  }
  const items = inbox.items.filter((i) => shownAt(i, now));
  const review = inbox.review.filter((i) => lateShownAt(i, now) && !i.decision);
  const listed = items.length + review.length + inbox.sent.length;
  const ownInbox = holdsConflictInbox(held);
  if (
    ownInbox ||
    inbox.documentNotes?.length ||
    (inbox.discardOnly && items.length > 0)
  ) {
    const times = [
      ...items.map(itemAt),
      ...review.map((i) => i.entry.client_received_at),
      ...inbox.sent.map((i) => i.entry.client_received_at),
    ];
    const needs = inbox.needsReview;
    rows.push({
      id: "conflicts",
      // `alert`, as the sidebar's Conflict Inbox on web.
      icon: "alert",
      label: copy.conflicts,
      sub: needs > 0 ? copy.needReview(needs) : line(listed, times, now),
      count: needs > 0 ? needs : listed,
      tone: needs > 0 ? "crimson" : "neutral",
    });
  }
  if (agentProposals) {
    const { count, oldestAt } = agentProposals;
    rows.push({
      id: "agent_proposals",
      icon: "source-agent",
      label: queueCopy.title,
      sub: line(count, oldestAt ? [oldestAt] : [], now),
      count,
      tone: "neutral",
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// The tab badge

export interface InboxBadge {
  count: number;
  tone: "crimson" | "neutral";
}

/**
 * The Inbox tab's one badge: crimson with the Needs review count while
 * anything needs review; otherwise neutral, counting unread notifications
 * plus waiting requests for a role that triages. None at 0.
 */
export function inboxBadge(input: {
  needsReview: number;
  unread: number;
  /** Requests waiting for triage; 0 for a role that doesn't triage. */
  requestsWaiting: number;
  approvals?: number;
  /** Agent proposals waiting for this person (#572): neutral, like requests. */
  agentProposals?: number;
}): InboxBadge | null {
  if (input.needsReview > 0)
    return { count: input.needsReview, tone: "crimson" };
  const count =
    input.unread +
    (input.approvals ?? 0) +
    input.requestsWaiting +
    (input.agentProposals ?? 0);
  return count > 0 ? { count, tone: "neutral" } : null;
}

// ---------------------------------------------------------------------------
// The feed

export interface FeedSection {
  key: "today" | "earlier";
  title: string;
  rows: NotificationView[];
}

/** `Today` and `Earlier` by the site's calendar day, newest first within each. */
export function feedSections(
  rows: readonly NotificationView[],
  now: Date,
  timeZone: string,
): FeedSection[] {
  const sorted = [...rows].sort((a, b) =>
    a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1,
  );
  const today = sorted.filter(
    (r) => siteDay(r.at, timeZone, now).kind === "today",
  );
  const earlier = sorted.filter(
    (r) => siteDay(r.at, timeZone, now).kind !== "today",
  );
  return [
    { key: "today" as const, title: copy.today, rows: today },
    { key: "earlier" as const, title: copy.earlier, rows: earlier },
  ].filter((s) => s.rows.length > 0);
}

const statusIcons: Partial<Record<WorkOrderStatus, NotificationIcon>> = {
  requested: "status-requested",
  approved: "status-to-plan",
  planned: "status-planned",
  scheduled: "status-scheduled",
  in_progress: "status-started",
  on_hold: "hold",
  complete: "status-complete",
  closed: "status-closed",
};

/** The kind icon in the row's 20pt lane (DESIGN.md "Notification row"). */
export function kindIcon(
  kind: InboxKind,
  status?: WorkOrderStatus | null,
): NotificationIcon {
  switch (kind) {
    case "work_assigned":
      return "person";
    case "work_on_hold":
      return "hold";
    case "work_moved_back":
      return (status && statusIcons[status]) || "history";
    case "work_cancelled":
      return "ban";
    case "recheck_reopened":
    case "work_reopened":
      return "history";
    case "work_rescheduled":
      return "today";
    case "breakdown_on_the_spot":
    case "safety_on_the_spot":
      return "downtime";
    case "priority_one_created":
    case "webhook_switched_off":
      return "alert";
    case "approval_upgrade_summary":
    case "safety_procedure_waiting":
      return "approval";
    case "document_needs_update":
      return "document-file";
    case "equipment_flagged":
    case "flag_handled":
      return "status-requested";
    case "mentioned":
      return "at";
    case "work_commented":
      return "comment";
    case "work_due":
      return "today";
    case "pm_work_orders_summary":
      return "clock";
    case "automation_rule_notice":
    case "automation_rule_paused":
    case "purchase_suggested":
      return "source-automation";
    default:
      return "inbox";
  }
}

/** `08:05` today, `2 Dec · 08:05` before, in the site's time zone. */
export function whenText(iso: string, now: Date, timeZone: string): string {
  const when = whenParts(iso, now, timeZone);
  return when.today ? when.time : `${when.day} · ${when.time}`;
}

function whoOf(actor: NotificationView["actor"]): string {
  if (!actor) return copy.hum;
  return actor.role && isRole(actor.role)
    ? copy.whoRole(actor.name, roleName(actor.role))
    : actor.name;
}

export interface RowText {
  icon: NotificationIcon;
  /** The tag chip; null for a record with none (an equipment flag). */
  code: string | null;
  title: string;
  /** The program whose words the title is. */
  by?: Program | undefined;
  /** What happened, up to 2 lines. */
  what: string;
  /**
   * `Priya Nair, Planner`, or every name on a grouped row. Null when the words
   * already name them, as an approval's do (#1488).
   */
  who: string | null;
  /** Mono: `09:41`, or `2 Dec · 09:41`. */
  when: string;
}

export function whatText(what: NotificationEntry["what"]): string {
  return notificationWhat(what.kind, what.params);
}

/** Who an approval's own words name: `Rejected by Grace Hall.` */
const namedIn = ({ what }: Pick<NotificationEntry, "what">): string | null =>
  what.kind === "approval_approved" ||
  what.kind === "approval_rejected" ||
  what.kind === "approval_reassigned"
    ? (what.params.by ?? null)
    : null;

/** A row's words. A grouped row says `3 updates · latest: …`. */
export function rowText(
  row: NotificationView,
  now: Date,
  timeZone: string,
): RowText {
  const latest = whatText(row.what);
  const grouped = row.update_count > 1;
  const entries = grouped && row.items.length > 0 ? row.items : [row];
  // The words name them already, here or in the opened updates.
  const named = [row, ...entries].map(namedIn);
  const others = entries.filter(
    (e) => namedIn(e) === null && !(e.actor && named.includes(e.actor.name)),
  );
  return {
    icon: kindIcon(row.kind, row.what.params.status),
    code: row.code,
    title:
      row.title ||
      (copy.nouns[row.record_table] ?? copy.nouns.work_order ?? ""),
    ...(row.title_by && { by: row.title_by }),
    what: grouped ? copy.updatesLatest(row.update_count, latest) : latest,
    who: grouped
      ? [...new Set(others.map((e) => e.actor?.name ?? copy.hum))].join(", ") ||
        null
      : others.length > 0
        ? whoOf(row.actor)
        : null,
    when: whenText(row.at, now, timeZone),
  };
}

/** `3 updates within 2 minutes`: the heading of a grouped row, opened. */
export function updatesHeading(row: NotificationView): string {
  const span = Date.parse(row.at) - Date.parse(row.first_at);
  const minutes = Math.max(1, Math.ceil(span / 60_000));
  return copy.updatesWithin(row.update_count, minutes);
}

export interface EntryText {
  icon: NotificationIcon;
  what: string;
  when: string;
}

/** One update inside an opened grouped row. */
export function entryText(
  entry: NotificationEntry,
  now: Date,
  timeZone: string,
): EntryText {
  return {
    icon: kindIcon(entry.what.kind, entry.what.params.status),
    what: whatText(entry.what),
    when: whenText(entry.at, now, timeZone),
  };
}

// ---------------------------------------------------------------------------
// States

export type FeedNotice =
  | { kind: "offline"; line: string }
  | { kind: "error" }
  | null;

/**
 * The line above the rows: offline names when this phone saved the list;
 * a failed load says the saved ones show (iOS card; Android uses a Snackbar
 * instead, see `snackbarOnFailure`).
 */
export function feedNotice(input: {
  online: boolean;
  failed: boolean;
  savedAt: number | null;
  timeZone: string;
}): FeedNotice {
  if (!input.online)
    return {
      kind: "offline",
      line:
        input.savedAt === null
          ? copy.offlineNothingSaved
          : copy.offline(clock(input.savedAt, input.timeZone)),
    };
  return input.failed ? { kind: "error" } : null;
}

function clock(at: number, timeZone: string): string {
  return whenParts(new Date(at).toISOString(), new Date(at), timeZone).time;
}

/** Skeletons wait 300ms, and show only online with nothing saved to show. */
export const SKELETON_DELAY_MS = 300;

export function showSkeleton(input: {
  online: boolean;
  loading: boolean;
  hasSaved: boolean;
  waitedMs: number;
}): boolean {
  return (
    input.online &&
    input.loading &&
    !input.hasSaved &&
    input.waitedMs >= SKELETON_DELAY_MS
  );
}

/** `You're up to date` shows once there is nothing to list and nothing on its way. */
export function showEmpty(input: {
  rows: number;
  online: boolean;
  loading: boolean;
  failed: boolean;
  hasSaved: boolean;
}): boolean {
  if (input.rows > 0) return false;
  if (!input.online) return input.hasSaved;
  return !input.loading && (!input.failed || input.hasSaved);
}

// ---------------------------------------------------------------------------
// The copy kept on the phone

/**
 * Cached purchase, webhook and paused-rule notices follow what the person may
 * do now at the site they were saved for, as Hum's own list does: a rule's
 * suggestion is for whoever prepares purchases.
 */
export function visibleNotifications(
  saved: SavedNotifications | null,
  mayReadPurchases: boolean,
  mayPreparePurchases: boolean,
  maySetUpWebhooks: boolean,
  mayBuildRules: boolean,
): SavedNotifications | null {
  if (!saved) return saved;
  const rows = saved.rows.filter(({ kind, record_table: table }) => {
    if (kind === "webhook_switched_off") return maySetUpWebhooks;
    if (table === "automation_rule") return mayBuildRules;
    if (table === "automation_rule_run") return mayPreparePurchases;
    return (
      mayReadPurchases ||
      (table !== "purchase_order" && table !== "purchase_request")
    );
  });
  return rows.length === saved.rows.length ? saved : { ...saved, rows };
}

// ---------------------------------------------------------------------------
// Opening a row

/** Apply the same eligibility and visibility to the badge and the feed. */
export function summaryFeed<
  T extends {
    state: { saved: SavedNotifications | null };
    upgrades?: Parameters<typeof summaryRows>[1];
  },
>(feed: T | undefined): T | undefined {
  const saved = feed?.state.saved;
  if (!feed || !saved) return feed;
  const rows = summaryRows(saved.rows, feed.upgrades);
  return rows.length === saved.rows.length
    ? feed
    : { ...feed, state: { ...feed.state, saved: { ...saved, rows } } };
}

/** Refreshing a summary changes only the two counts in this rendering.
 * The shelf, read marks and Inbox badge still belong to the original row. */
export function summaryRows(
  rows: readonly NotificationView[],
  upgrades?: {
    list: { id: string; state: string; count: number } | null;
  },
): NotificationView[] {
  return rows.flatMap((row) => {
    if (row.kind !== "approval_upgrade_summary") return [row];
    if (!upgrades || !row.site_id || !row.what.params.count) return [];
    const list = upgrades.list?.id === row.id ? upgrades.list : null;
    if (list?.state === "gone") return [];
    const count = list?.count ?? row.what.params.count;
    return [
      { ...row, update_count: 1, what: { ...row.what, params: { count } } },
    ];
  });
}

export type RowTarget =
  /** The record is on this phone, or its page reads it from Hum: open it. */
  | {
      kind: "open";
      table: string;
      id: string;
      code: string | null;
      name: string;
      commentId?: string;
      step?: string;
      siteId?: string;
    }
  /** Not on this phone yet: the rule 9 fetching state. */
  | {
      kind: "fetch";
      table: string;
      id: string;
      code: string;
      name: string;
      siteId?: string;
    }
  /** The phone has no page for it by itself (a document). */
  | { kind: "none" };

/** The records a phone opens by id. */
export const OPENS_BY_ID: readonly string[] = [
  "work_order",
  "equipment_flag",
  "asset",
  "location",
  "pm",
  "automation_rule",
];

export function rowTarget(
  row: Pick<
    NotificationView,
    | "record_table"
    | "record_id"
    | "code"
    | "title"
    | "title_by"
    | "comment_id"
    | "allocated_order_id"
  > &
    Partial<Pick<NotificationView, "what">>,
  onPhone: (table: string, id: string) => boolean,
): RowTarget {
  if (
    row.record_table === "part_transfer_site" ||
    row.record_table === "part_stock_alert" ||
    row.record_table === "automation_rule" ||
    row.record_table === "automation_rule_run" ||
    row.record_table === "purchase_order" ||
    row.record_table === "purchase_request"
  )
    return {
      kind: "open",
      table: row.allocated_order_id
        ? "purchase_allocated_order"
        : row.record_table,
      id: row.allocated_order_id ?? row.record_id,
      code: row.code,
      name: creditedWords(row.title ?? "", row.title_by),
      ...(row.record_table === "purchase_order" &&
        row.comment_id && { commentId: row.comment_id }),
    };
  if (!OPENS_BY_ID.includes(row.record_table)) return { kind: "none" };
  const name =
    creditedWords(row.title ?? "", row.title_by) ||
    (copy.nouns[row.record_table] ?? "");
  const ref = {
    table: row.record_table,
    id: row.record_id,
    name,
    ...(row.what?.params.step_id ? { step: row.what.params.step_id } : {}),
  };
  return onPhone(row.record_table, row.record_id)
    ? { kind: "open", ...ref, code: row.code }
    : { kind: "fetch", ...ref, code: row.code ?? name };
}

/**
 * A tapped push's record (#414), opened as its feed row would be: the
 * saved row's code and title when the feed has one, else the code the push
 * carried, else the record's noun.
 */
export function recordTarget(
  record: { table: string; id: string; code?: string | null },
  rows: readonly NotificationView[],
  onPhone: (table: string, id: string) => boolean,
): RowTarget {
  const row = rows.find(
    (r) => r.record_table === record.table && r.record_id === record.id,
  );
  return rowTarget(
    {
      record_table: record.table,
      record_id: record.id,
      ...(row?.what ? { what: row.what } : {}),
      title: row?.title ?? null,
      ...(row?.title_by && { title_by: row.title_by }),
      comment_id: row?.comment_id ?? null,
      ...(row?.allocated_order_id && {
        allocated_order_id: row.allocated_order_id,
      }),
      code: row?.code ?? record.code ?? null,
    },
    onPhone,
  );
}
