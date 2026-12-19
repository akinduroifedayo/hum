import {
  isRole,
  type NotificationEventRecord,
  type NotificationFilter,
  type NotificationKind,
  type NotificationWhatParams,
  notificationWhat,
  roleName,
  type Session,
  siteToday,
} from "@hum/session";
import { workOrderStatusIcon } from "@hum/tokens";
import { clockText, dayLabel } from "./audit-model.ts";
import type {
  NotificationActor,
  NotificationEntry,
  NotificationPage,
  NotificationsError,
  NotificationView,
  WaitingCounts,
} from "./notifications-api.ts";
import { notificationsCopy as words } from "./notifications-copy.ts";
import type { IconId } from "./shell-model.ts";
import { age } from "./triage-model.ts";

/**
 * The web notification inbox (#413, DESIGN.md "Notifications (#409)"): who
 * has one, the sidebar badge, Waiting for you, the feed grouped Today /
 * Earlier, and the words on each row.
 */

/**
 * Every signed-in person but a Requester has an inbox (Notifications rule
 * 1), as the server's `hasInbox`: someone holding only Requester roles
 * anywhere has none. Hum's 403 `no_inbox` settles it either way.
 */
export function hasInbox(session: Session): boolean {
  if (session.guest) return false;
  const held = [
    ...(session.companyRole ? [session.companyRole] : []),
    ...Object.values(session.rolesAt).flat(),
  ];
  return held.length === 0 || held.some((r) => r !== "Requester");
}

/** The loading skeleton shows only after this long (DESIGN.md, Notifications › States). */
export const SKELETON_DELAY_MS = 300;
/** The panel's enter and exit (DESIGN.md, Notifications › Motion). */
export const PANEL_ENTER_MS = 180;
export const PANEL_EXIT_MS = 120;
/** The badge and Waiting for you are asked again this often while the page is visible. */
export const POLL_MS = 15_000;

/** The badge: unread notifications, from the first page of the Unread filter. */
export function unreadCount(page: NotificationPage | null): {
  count: number;
  more: boolean;
} {
  if (!page) return { count: 0, more: false };
  return {
    count: page.notifications.filter((n) => n.unread).length,
    more: page.next !== null,
  };
}

/** `4`, or `50+` when Hum has more unread than one page; null hides the badge. */
export function badgeText(unread: {
  count: number;
  more: boolean;
}): string | null {
  if (unread.count === 0) return null;
  return unread.more ? `${unread.count}+` : String(unread.count);
}

/** What happened, in the reader's words, from the server's `what`. */
export function whatText(what: {
  kind: NotificationKind;
  params: NotificationWhatParams;
}): string {
  return notificationWhat(what.kind, what.params);
}

/** `Priya Nair, Planner`, the name alone without a known role, or null for Hum itself. */
export function whoText(actor: NotificationActor | null): string | null {
  if (!actor) return null;
  return actor.role && isRole(actor.role)
    ? words.who(actor.name, roleName(actor.role))
    : actor.name;
}

/** The day `iso` falls on at the site, `YYYY-MM-DD`. */
function siteDay(iso: string, timeZone: string): string {
  return siteToday(new Date(iso), timeZone);
}

function dayBefore(day: string): string {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
}

/** When: the site clock today (in mono), `Yesterday`, or the day. */
export function whenText(
  iso: string,
  now: Date,
  timeZone: string,
): { text: string; clock: boolean } {
  const today = siteToday(now, timeZone);
  const day = siteDay(iso, timeZone);
  if (day === today) return { text: clockText(iso, timeZone), clock: true };
  if (day === dayBefore(today)) return { text: words.yesterday, clock: false };
  return { text: dayLabel(iso, timeZone), clock: false };
}

export interface NotificationGroup {
  key: "today" | "earlier";
  label: string;
  rows: NotificationView[];
}

/** The feed under `Today` and `Earlier`, by the site's day; empty groups are left out. */
export function groupByDay(
  rows: readonly NotificationView[],
  now: Date,
  timeZone: string,
): NotificationGroup[] {
  const today = siteToday(now, timeZone);
  const groups: NotificationGroup[] = [
    { key: "today", label: words.today, rows: [] },
    { key: "earlier", label: words.earlier, rows: [] },
  ];
  for (const row of rows)
    (siteDay(row.at, timeZone) === today ? groups[0] : groups[1])?.rows.push(
      row,
    );
  return groups.filter((g) => g.rows.length > 0);
}

/**
 * The kind icon (DESIGN.md row: `person` assigned, `downtime` on-the-spot
 * Breakdown or Safety, `alert` Priority 1, `hold` and the other status and
 * reason icons, `approval`, `requested` flags).
 */
export function kindIcon(
  kind: NotificationKind,
  params: NotificationWhatParams = {},
): IconId {
  switch (kind) {
    case "work_assigned":
      return "person";
    case "work_on_hold":
      return workOrderStatusIcon.on_hold;
    case "work_moved_back":
      return params.status ? workOrderStatusIcon[params.status] : "history";
    case "work_cancelled":
      return workOrderStatusIcon.cancelled;
    case "work_reopened":
      return "refresh";
    case "work_rescheduled":
      return workOrderStatusIcon.scheduled;
    case "breakdown_on_the_spot":
    case "safety_on_the_spot":
      return "downtime";
    case "priority_one_created":
      return "alert";
    case "safety_procedure_waiting":
      return "approval";
    case "document_needs_update":
      return "doc";
    case "equipment_flagged":
    case "flag_handled":
      return "flag";
    case "mentioned":
      return "at";
    case "work_commented":
      return "comment";
    case "work_due":
      return "today";
    case "pm_work_orders_summary":
      return "pm-schedule";
    default:
      // Queue kinds never reach the feed (rule 4).
      return "info";
  }
}

export interface RowText {
  icon: IconId;
  code: string | null;
  title: string;
  /** What happened, or `N updates` for a grouped row. */
  what: string;
  grouped: boolean;
  who: string | null;
  when: { text: string; clock: boolean };
}

export function rowText(
  row: NotificationView,
  now: Date,
  timeZone: string,
): RowText {
  const grouped = row.update_count > 1;
  return {
    icon: kindIcon(row.what.kind, row.what.params),
    code: row.code,
    title: row.title ?? row.code ?? "",
    what: grouped ? words.updates(row.update_count) : whatText(row.what),
    grouped,
    // Due work and the PM summary come from Hum: `Hum · 06:00`.
    who:
      whoText(row.actor) ??
      (row.what.kind === "work_due" ||
      row.what.kind === "pm_work_orders_summary"
        ? words.hum
        : null),
    when: whenText(row.at, now, timeZone),
  };
}

export interface WaitingView {
  key: "requests" | "conflicts";
  label: string;
  sub: string;
  count: number;
  /** The conflicts count keeps the Conflict Inbox's crimson. */
  tone: "neutral" | "redline";
}

function oldestAge(seconds: number | null, now: Date): string {
  return age(
    new Date(now.getTime() - (seconds ?? 0) * 1000).toISOString(),
    now,
  );
}

/**
 * Waiting for you (DESIGN.md: the web panel and the phone's Inbox tab are
 * one inbox in two parts). `Requests` only for roles that triage, hidden
 * otherwise; the conflicts row, named `Conflict Inbox` on web, holds the
 * person's own conflicts and changes not applied and, for Supervisors,
 * Managers and Admins, the review queue.
 */
export function waitingRows(
  counts: WaitingCounts | null,
  conflictLabel: string,
  now: Date,
): WaitingView[] {
  if (!counts) return [];
  const rows: WaitingView[] = [];
  const { requests, conflicts, review } = counts;
  if (requests)
    rows.push({
      key: "requests",
      label: words.requests,
      sub:
        requests.count > 0
          ? words.waitingSub(
              requests.count,
              oldestAge(requests.oldest_age_seconds, now),
            )
          : words.nothingToReview,
      count: requests.count,
      tone: "neutral",
    });
  if (conflicts || review) {
    const count = (conflicts?.count ?? 0) + (review?.count ?? 0);
    rows.push({
      key: "conflicts",
      label: conflictLabel,
      sub: count > 0 ? words.needReview(count) : words.nothingToReview,
      count,
      tone: "redline",
    });
  }
  return rows;
}

/**
 * Where a notification's record opens on web (Notifications rule 8). The
 * inbox row and the email link both open through this one map.
 */
export type RecordTarget =
  | { kind: "work_order"; id: string }
  | { kind: "document"; id: string }
  | { kind: "asset"; id: string }
  /** The flag itself; its list when the flag can't be found. */
  | { kind: "equipment_flag"; id: string; list: "handle" | "yours" }
  /** A mention's row lands on its comment (#706); `commentId` is absent otherwise. */
  | { kind: "request"; id: string; commentId?: string }
  | { kind: "part_transfer_site"; id: string; siteId: string }
  | { kind: "part_stock_alert"; id: string; siteId: string | null }
  | {
      kind: "purchase_request";
      id: string;
      notificationId: string;
      allocatedId?: string;
      siteId?: string;
    }
  | {
      kind: "purchase_order";
      id: string;
      siteId: string | null;
      commentId: string | null;
    }
  | { kind: "conflicts" }
  /** No web screen opens this record yet: the full notifications list. */
  | { kind: "notifications" };

/** One entry per record table, so a new table can't ship without a target. */
const RECORD_TARGETS: {
  [Table in NotificationEventRecord]: (row: NotificationView) => RecordTarget;
} = {
  part_stock_alert: (row) => ({
    kind: "part_stock_alert",
    id: row.record_id,
    siteId: row.site_id,
  }),
  work_order: (row) => ({ kind: "work_order", id: row.record_id }),
  document: (row) => ({ kind: "document", id: row.record_id }),
  asset: (row) => ({ kind: "asset", id: row.record_id }),
  // A flag raised waits in Flags to handle; my handled flag is in Your flags.
  equipment_flag: (row) => ({
    kind: "equipment_flag",
    id: row.record_id,
    list: row.kind === "flag_handled" ? "yours" : "handle",
  }),
  request: (row) => ({
    kind: "request",
    id: row.record_id,
    ...(row.comment_id ? { commentId: row.comment_id } : {}),
  }),
  purchase_request: (row) => ({
    kind: "purchase_request",
    id: row.record_id,
    notificationId: row.id,
    ...(row.allocated_order_id &&
      row.site_id && {
        allocatedId: row.allocated_order_id,
        siteId: row.site_id,
      }),
  }),
  purchase_order: (row) => ({
    kind: "purchase_order",
    id: row.record_id,
    siteId: row.site_id,
    commentId: row.comment_id ?? null,
  }),
  sync_conflict: () => ({ kind: "conflicts" }),
  pm: () => ({ kind: "notifications" }),
  meter_reading: () => ({ kind: "notifications" }),
  agent: () => ({ kind: "notifications" }),
  site: () => ({ kind: "notifications" }),
  // Proposal events tell nobody (#572), so no row reaches a person.
  agent_proposal: () => ({ kind: "notifications" }),
  agent_grant: () => ({ kind: "notifications" }),
  part: () => ({ kind: "notifications" }),
  part_transfer_site: (row) =>
    row.site_id
      ? { kind: "part_transfer_site", id: row.record_id, siteId: row.site_id }
      : { kind: "notifications" },
  vendor: () => ({ kind: "notifications" }),
};

/**
 * What one update in a grouped row opens: a mention opens the row on its own
 * comment (DESIGN.md "Read-only request view (#706)" › Landing on a mention,
 * Notifications rule 6); any other update has nothing of its own to open.
 */
export function itemOpen(
  row: NotificationView,
  item: NotificationEntry,
): NotificationView | null {
  return item.comment_id ? { ...row, comment_id: item.comment_id } : null;
}

function isNotificationEventRecord(
  table: string,
): table is NotificationEventRecord {
  return Object.hasOwn(RECORD_TARGETS, table);
}

export function recordTarget(row: NotificationView): RecordTarget {
  return isNotificationEventRecord(row.record_table)
    ? RECORD_TARGETS[row.record_table](row)
    : { kind: "notifications" };
}

/** An asset Hum is opening once its site's asset list is in. */
export interface PendingAsset {
  siteId: string;
  id: string;
}

/**
 * What to do with a pending asset now. A site switch clears the asset list
 * and loads the new one later, so the open waits for that list and the
 * site's locations, then opens the row or gives up and stays on Assets.
 */
export function pendingAssetStep<Row extends { site_id: string }>(
  pending: PendingAsset,
  now: {
    siteId: string;
    onAssets: boolean;
    list: "loading" | "loaded" | "failed";
    locationsReady: boolean;
    row: Row | undefined;
  },
): { kind: "wait" } | { kind: "drop" } | { kind: "open"; row: Row } {
  if (now.siteId !== pending.siteId || !now.onAssets) return { kind: "drop" };
  if (now.list === "loading" || !now.locationsReady) return { kind: "wait" };
  if (now.row?.site_id === pending.siteId)
    return { kind: "open", row: now.row };
  return { kind: "drop" };
}

/** The feed for one filter: its rows, Hum's cursor, and how the latest ask went. */
export interface FeedState {
  filter: NotificationFilter;
  load: "loading" | "failed" | "loaded";
  rows: NotificationView[];
  next: string | null;
  more: "idle" | "loading" | "failed";
}

export type FeedAction =
  | { type: "filter"; filter: NotificationFilter }
  /** The site switcher moved: start the feed again for the new site. */
  | { type: "site" }
  | { type: "loaded"; page: NotificationPage }
  | { type: "failed" }
  | { type: "retry" }
  | { type: "more" }
  | { type: "moreLoaded"; page: NotificationPage }
  | { type: "moreFailed" }
  | { type: "read"; ids: readonly string[] }
  | { type: "readAll" };

export function initialFeed(filter: NotificationFilter = "all"): FeedState {
  return { filter, load: "loading", rows: [], next: null, more: "idle" };
}

/** Rows read here stay read while an older answer lands. */
function keepRead(
  rows: readonly NotificationView[],
  was: readonly NotificationView[],
): NotificationView[] {
  const read = new Set(was.filter((r) => !r.unread).map((r) => r.id));
  return rows.map((r) =>
    r.unread && read.has(r.id) ? { ...r, unread: false } : r,
  );
}

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case "filter":
      return state.filter === action.filter
        ? state
        : initialFeed(action.filter);
    case "site":
      return initialFeed(state.filter);
    case "retry":
      return {
        ...state,
        load: state.load === "failed" ? "loading" : state.load,
      };
    case "loaded": {
      // A refresh keeps the older pages already shown below the first.
      const fresh = action.page.notifications;
      const ids = new Set(fresh.map((r) => r.id));
      // An order has one due row (#748): a newer one up top drops the old.
      const dueOrders = new Set(
        fresh.filter((r) => r.kind === "work_due").map((r) => r.record_id),
      );
      const oldest = fresh.at(-1)?.at;
      const keptOlder =
        state.load === "loaded" && action.page.next !== null && oldest
          ? state.rows.filter(
              (r) =>
                !ids.has(r.id) &&
                r.at < oldest &&
                !(r.kind === "work_due" && dueOrders.has(r.record_id)),
            )
          : [];
      return {
        ...state,
        load: "loaded",
        rows: [...fresh, ...keptOlder],
        next: keptOlder.length > 0 ? state.next : action.page.next,
      };
    }
    case "failed":
      // A failed refresh keeps what was shown; only the first load fails the list.
      return state.load === "loaded" ? state : { ...state, load: "failed" };
    case "more":
      return state.next === null || state.more === "loading"
        ? state
        : { ...state, more: "loading" };
    case "moreLoaded": {
      const ids = new Set(state.rows.map((r) => r.id));
      return {
        ...state,
        rows: [
          ...state.rows,
          ...action.page.notifications.filter((r) => !ids.has(r.id)),
        ],
        next: action.page.next,
        more: "idle",
      };
    }
    case "moreFailed":
      return { ...state, more: "failed" };
    case "read": {
      const ids = new Set(action.ids);
      return {
        ...state,
        rows: state.rows.map((r) =>
          r.unread && ids.has(r.id) ? { ...r, unread: false } : r,
        ),
      };
    }
    case "readAll":
      return {
        ...state,
        rows: state.rows.map((r) => (r.unread ? { ...r, unread: false } : r)),
      };
  }
}

/** Applies a page Hum answered, keeping read marks made since it was asked. */
export function withReadMarks(
  page: NotificationPage,
  shown: readonly NotificationView[],
): NotificationPage {
  return { ...page, notifications: keepRead(page.notifications, shown) };
}

/** How an answer that isn't a page is handled. */
export function failureOutcome(
  error:
    | NotificationsError
    | { error: "no_connection" }
    | { error: "server_error"; status: number },
): "signed_out" | "no_inbox" | "failed" {
  switch (error.error) {
    case "signed_out":
    case "session_ended":
      return "signed_out";
    case "no_inbox":
      return "no_inbox";
    default:
      // The web never queues: no connection is a load error with Try again.
      return "failed";
  }
}

/** The badge after marking `ids` read here. */
export function unreadAfterRead(
  unread: { count: number; more: boolean },
  rows: readonly NotificationView[],
  ids: readonly string[],
): { count: number; more: boolean } {
  const ask = new Set(ids);
  const marked = rows.filter((r) => r.unread && ask.has(r.id)).length;
  return { ...unread, count: Math.max(0, unread.count - marked) };
}
