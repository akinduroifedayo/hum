import { type CommentProgram, commentProgramOf } from "./comments.ts";
import {
  type InboxKind,
  isInboxKind,
  isNotificationKind,
  MENTION_KINDS,
  type NotificationFilter,
  type NotificationWhatParams,
} from "./notifications.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import { isWorkOrderStatus } from "./work-order-lifecycle.ts";

/**
 * The notification inbox on web and phone (#413, Notifications rules 1–6):
 * the feed under All, Unread and Mentions, the unread count, Waiting for you
 * and read marks, for the open site's rows plus rows with no site. Each app
 * hands over its HTTP calls (`InboxTransport`) and, on a phone, the copy it
 * keeps for offline (`InboxShelf`); every answer is read here.
 *
 * With a shelf the inbox lists `filter=all` and filters on the device, so
 * Unread and Mentions work offline from the saved copy, and a read mark Hum
 * can't be told yet waits on the shelf. Without one each filter is asked of
 * Hum, the unread count comes from Hum's first Unread page, and a read mark
 * Hum doesn't take is undone.
 */

// ---------------------------------------------------------------------------
// What Hum sends

export interface NotificationWhat {
  kind: InboxKind;
  key: string;
  params: NotificationWhatParams;
}

export interface NotificationActor {
  name: string;
  role: string | null;
  /** Set on a comment an agent or integration wrote (#1473); `name` then says which too. */
  program?: CommentProgram;
}

export interface NotificationEntry {
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  /** The comment a mention points at (#706); null for any other update. */
  comment_id: string | null;
}

export interface NotificationView extends TitleBy {
  id: string;
  site_id: string | null;
  kind: InboxKind;
  record_table: string;
  record_id: string;
  allocated_order_id?: string;
  /** An approval event's approval: what a waiting one's push or email opens. */
  approval_id?: string;
  /** The tag chip: a work order's code; null for records with none. */
  code: string | null;
  title: string | null;
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  first_at: string;
  unread: boolean;
  update_count: number;
  /** Each update, newest first, when the row groups more than one. */
  items: NotificationEntry[];
  /** The comment the newest update mentions the reader in (#706); null otherwise. */
  comment_id: string | null;
}

export interface NotificationPage {
  notifications: NotificationView[];
  /** Pass as `before` for the next page; null at the end. */
  next: string | null;
}

export interface UpgradeOrder extends TitleBy {
  id: string;
  code: string | null;
  title: string;
}

export interface UpgradeOrdersPage {
  count: number;
  orders: UpgradeOrder[];
  /** Last work order id, or null at the end. */
  next: string | null;
}

export const UPGRADE_PAGE_SIZE = 25;

export function upgradeOrdersPath(
  notification: string,
  site: string,
  after: string | null = null,
): string {
  const query = new URLSearchParams({ site });
  if (after !== null) query.set("after", after);
  return `/api/notifications/${encodeURIComponent(notification)}/work-orders?${query}`;
}

export function parseUpgradeOrdersPage(value: unknown): UpgradeOrdersPage {
  const { count, orders, next } = object(value);
  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Array.isArray(orders) ||
    orders.length > Math.min(count, UPGRADE_PAGE_SIZE) ||
    (next !== null && (!uuidOf(next) || next !== orders.at(-1)?.id))
  )
    throw new BadAnswer();
  return {
    count,
    orders: orders.map((value) => {
      const order = object(value);
      const id = uuidOf(order.id);
      if (!id) throw new BadAnswer();
      return {
        id,
        code: textOrNull(order.code),
        title: text(order.title),
        ...titleByOf(order),
      };
    }),
    next: textOrNull(next),
  };
}

export interface WaitingRow {
  count: number;
  oldest_at: string | null;
  oldest_age_seconds: number | null;
}

export interface WaitingCounts {
  /** Requests waiting for triage, for roles that triage; null hides the row. */
  requests: WaitingRow | null;
  /** The person's own conflicts, late changes and changes not applied. */
  conflicts: WaitingRow | null;
  /** The review queue, for Supervisors, Managers and Admins. */
  review: WaitingRow | null;
  /** Outside agents' proposals the person could confirm (#572); null hides the segment. */
  agent_proposals?: WaitingRow | null;
  /**
   * Work orders waiting for the person's approval (#1488), as `ApprovalQueue`
   * counts them; null for whoever has no `Approvals`, or from an older Hum.
   */
  approvals?: WaitingRow | null;
}

class BadAnswer extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function object(v: unknown): Record<string, unknown> {
  if (!isObject(v)) throw new BadAnswer();
  return v;
}

function text(v: unknown): string {
  if (typeof v !== "string") throw new BadAnswer();
  return v;
}

function textOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : text(v);
}

function instant(v: unknown): string {
  const at = text(v);
  if (Number.isNaN(Date.parse(at))) throw new BadAnswer();
  return at;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A record id, or null so a bad link lands nowhere. */
function uuidOf(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
}

function params(kind: InboxKind, v: unknown): NotificationWhatParams {
  if (!isObject(v)) return {};
  const out: NotificationWhatParams = {};
  if (kind === "recheck_reopened" && typeof v.step_id === "string")
    out.step_id = v.step_id;
  if (typeof v.crew === "string") out.crew = v.crew;
  if (isWorkOrderStatus(v.status)) out.status = v.status;
  if (typeof v.day === "string") out.day = v.day;
  if (typeof v.shift === "string") out.shift = v.shift;
  if (v.due === "today" || v.due === "overdue") out.due = v.due;
  if (typeof v.more === "number") out.more = v.more;
  if (typeof v.count === "number") out.count = v.count;
  if (typeof v.by === "string") out.by = v.by;
  if (typeof v.to === "string") out.to = v.to;
  if (typeof v.asked_by === "string") out.asked_by = v.asked_by;
  if (typeof v.pm === "string") out.pm = v.pm;
  if (typeof v.started_first === "boolean") out.started_first = v.started_first;
  if (typeof v.can_start === "boolean") out.can_start = v.can_start;
  // Why Hum paused a rule is one of two; a rejection's reason is somebody's words.
  if (
    kind === "automation_rule_paused"
      ? v.reason === "too_many_runs" || v.reason === "author_gone"
      : typeof v.reason === "string"
  )
    out.reason = v.reason as string;
  if (typeof v.rule === "string") out.rule = v.rule;
  if (isNotificationKind(v.started_by)) out.started_by = v.started_by;
  if (typeof v.author === "string") out.author = v.author;
  return out;
}

/** What happened, or null for a kind this build doesn't know yet (a newer Hum). */
function whatOf(v: unknown): NotificationWhat | null {
  const w = object(v);
  if (!isInboxKind(w.kind)) return null;
  return { kind: w.kind, key: text(w.key), params: params(w.kind, w.params) };
}

function actorOf(v: unknown): NotificationActor | null {
  if (v === null || v === undefined) return null;
  const a = object(v);
  const program = commentProgramOf(a.program);
  return {
    name: text(a.name),
    role: textOrNull(a.role),
    ...(program ? { program } : {}),
  };
}

function entryOf(v: unknown): NotificationEntry | null {
  const e = object(v);
  const what = whatOf(e.what);
  if (!what) return null;
  return {
    what,
    actor: actorOf(e.actor),
    at: instant(e.at),
    comment_id: uuidOf(e.comment_id),
  };
}

/** One row; null for a kind this build doesn't know; throws on anything that isn't a row. */
function rowOf(v: unknown): NotificationView | null {
  const r = object(v);
  if (!isInboxKind(r.kind)) return null;
  if (typeof r.unread !== "boolean") throw new BadAnswer();
  const count = r.update_count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
    throw new BadAnswer();
  if (r.items !== undefined && !Array.isArray(r.items)) throw new BadAnswer();
  const what = whatOf(r.what);
  if (!what) return null;
  return {
    id: text(r.id),
    site_id: textOrNull(r.site_id),
    kind: r.kind,
    record_table: text(r.record_table),
    record_id: text(r.record_id),
    ...(typeof r.allocated_order_id === "string" && {
      allocated_order_id: r.allocated_order_id,
    }),
    ...(typeof r.approval_id === "string" && { approval_id: r.approval_id }),
    code: textOrNull(r.code),
    title: textOrNull(r.title),
    ...titleByOf(r),
    what,
    actor: actorOf(r.actor),
    at: instant(r.at),
    first_at: instant(r.first_at),
    unread: r.unread,
    update_count: count,
    items: ((r.items as unknown[] | undefined) ?? []).flatMap((item) => {
      const entry = entryOf(item);
      return entry ? [entry] : [];
    }),
    comment_id: uuidOf(r.comment_id),
  };
}

/** One notification, as an email's Open in Hum link asks for it; throws on anything else. */
export function parseNotification(v: unknown): NotificationView {
  const row = rowOf(v);
  if (!row) throw new BadAnswer();
  return row;
}

/** A page of the list. A row of a kind this build doesn't know yet is left out. */
export function parseNotificationPage(v: unknown): NotificationPage {
  const page = object(v);
  if (!Array.isArray(page.notifications)) throw new BadAnswer();
  return {
    notifications: page.notifications.flatMap((item) => {
      const row = rowOf(item);
      return row ? [row] : [];
    }),
    next: textOrNull(page.next),
  };
}

function waitingRowOf(v: unknown): WaitingRow | null {
  if (v === null || v === undefined) return null;
  const w = object(v);
  if (typeof w.count !== "number") throw new BadAnswer();
  return {
    count: w.count,
    oldest_at: textOrNull(w.oldest_at),
    oldest_age_seconds:
      typeof w.oldest_age_seconds === "number" ? w.oldest_age_seconds : null,
  };
}

export function parseWaitingCounts(v: unknown): WaitingCounts {
  const c = object(v);
  return {
    requests: waitingRowOf(c.requests),
    conflicts: waitingRowOf(c.conflicts),
    review: waitingRowOf(c.review),
    agent_proposals: waitingRowOf(c.agent_proposals),
    approvals: waitingRowOf(c.approvals),
  };
}

// ---------------------------------------------------------------------------
// Rows

export function filterNotifications(
  rows: readonly NotificationView[],
  filter: NotificationFilter,
): NotificationView[] {
  if (filter === "unread") return rows.filter((r) => r.unread);
  if (filter === "mentions")
    return rows.filter((r) => MENTION_KINDS.includes(r.kind));
  return [...rows];
}

export const countUnread = (rows: readonly NotificationView[]): number =>
  rows.filter((r) => r.unread).length;

/** The rows with these marked read. */
export function withNotificationsRead(
  rows: readonly NotificationView[],
  ids: ReadonlySet<string>,
): NotificationView[] {
  return rows.map((r) =>
    r.unread && ids.has(r.id) ? { ...r, unread: false } : r,
  );
}

/** An order has one due row (#748): the newest of an order's due rows stays. */
function oneDueRowPerOrder(rows: NotificationView[]): NotificationView[] {
  const newest = new Map<string, NotificationView>();
  for (const r of rows)
    if (r.kind === "work_due") {
      const kept = newest.get(r.record_id);
      if (!kept || kept.at < r.at) newest.set(r.record_id, r);
    }
  return rows.filter(
    (r) => r.kind !== "work_due" || newest.get(r.record_id) === r,
  );
}

// ---------------------------------------------------------------------------
// The copy a phone keeps

/**
 * One site's list as Hum last gave it: that site's rows and rows with no
 * site. Each site keeps its own copy, so another site's rows never show.
 */
export interface SavedNotifications {
  /** The open site the list was asked for. */
  siteId: string;
  /** When Hum last answered, by the device's clock. */
  savedAt: number;
  rows: NotificationView[];
  /** Read on this device and not yet told to Hum. */
  pendingRead: string[];
}

// 2: one copy per site, with its `siteId` (version 1 held every site's rows).
const SAVED_VERSION = 2;

export function savedNotificationsText(saved: SavedNotifications): string {
  return JSON.stringify({ version: SAVED_VERSION, ...saved });
}

/** The site's saved copy, or null when there is none, it is another site's or it can't be read. */
export function parseSavedNotifications(
  saved: string | null,
  siteId: string,
): SavedNotifications | null {
  if (!saved) return null;
  try {
    const v = object(JSON.parse(saved));
    if (v.version !== SAVED_VERSION || typeof v.savedAt !== "number")
      return null;
    if (v.siteId !== siteId) return null;
    if (!Array.isArray(v.rows) || !Array.isArray(v.pendingRead)) return null;
    return {
      siteId,
      savedAt: v.savedAt,
      rows: v.rows.flatMap((item) => {
        try {
          const row = rowOf(item);
          return row ? [row] : [];
        } catch {
          return [];
        }
      }),
      pendingRead: v.pendingRead.filter(
        (id): id is string => typeof id === "string",
      ),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The ports

/**
 * An answer as each app's HTTP caller hands it over: a refusal carries Hum's
 * body; no usable answer at all is unreachable.
 */
export type InboxAnswer =
  | { kind: "ok"; body: unknown }
  | { kind: "refused"; body: unknown }
  | { kind: "unreachable" };

/** Every call names the open site; read marks by id need none. */
export interface InboxTransport {
  /**
   * `GET /api/notifications?site=&filter=&before=`. `opened` adds `&opened=1`:
   * the person opened the list, so Hum may take it that they saw what is in it.
   */
  list(
    siteId: string,
    filter: NotificationFilter,
    before: string | null,
    opened?: boolean,
  ): Promise<InboxAnswer>;
  /** `GET /api/notifications/waiting?site=`; a phone counts Waiting for you itself. */
  waiting?(siteId: string): Promise<InboxAnswer>;
  /** `POST /api/notifications/read`: these ids (at most `NOTIFICATION_READ_BATCH`), or all of the site's. */
  markRead(
    siteId: string,
    which: readonly string[] | "all",
  ): Promise<InboxAnswer>;
}

/** The asks a refresh makes. */
export type InboxReads = Pick<InboxTransport, "list" | "waiting">;

/** Where a device keeps each site's list for the next time Hum can't be reached. */
export interface InboxShelf {
  read(siteId: string): SavedNotifications | null;
  write(saved: SavedNotifications): void;
}

/** Hum takes up to 500 ids in one read mark. */
export const NOTIFICATION_READ_BATCH = 500;

// ---------------------------------------------------------------------------
// The state

/** `no_inbox`: a Requester (rule 1). `signed_out`: the session has ended. */
export type InboxAccess = "open" | "no_inbox" | "signed_out";

export interface InboxSnapshot {
  siteId: string;
  filter: NotificationFilter;
  access: InboxAccess;
  /** The list for this site and filter: loading until the first answer, failed only while none has come. */
  load: "loading" | "loaded" | "failed";
  /** An ask for the list is on its way, and since when by the device's clock. */
  loading: boolean;
  loadingSince: number | null;
  /** The last ask got no list (Hum unreachable or refused). */
  failed: boolean;
  /** Bumps on each failed ask, so a device can say each failure once. */
  failures: number;
  /** Every row held for the site; with a shelf, the `all` list. */
  rows: readonly NotificationView[];
  /** The rows under the filter. */
  shown: readonly NotificationView[];
  next: string | null;
  more: "idle" | "loading" | "failed";
  /** When Hum's list was last taken in, or the shelf's copy was; null before either. */
  savedAt: number | null;
  /** Read here and not yet taken by Hum. */
  pendingRead: readonly string[];
  /** The badge; `more` when Hum holds more unread than one page. */
  unread: { count: number; more: boolean };
  waiting: WaitingCounts | null;
}

interface InboxState {
  view: InboxSnapshot;
  /** Lists `all` and filters here: the inbox keeps a shelf. */
  local: boolean;
  /** The person loaded older pages: a refresh keeps them below the first. */
  paged: boolean;
  /** Read marks are numbered in turn; an answer asked before a mark can't undo it. */
  marks: number;
  markedAt: ReadonlyMap<string, number>;
  allMarkedAt: number;
  allPending: number;
}

type InboxAction =
  | { type: "site"; siteId: string; saved: SavedNotifications | null }
  | { type: "filter"; filter: NotificationFilter }
  | { type: "asking"; at: number }
  | { type: "listed"; page: NotificationPage; asked: number; at: number }
  | { type: "listFailed"; access: InboxAccess | null }
  | { type: "more" }
  | { type: "moreListed"; page: NotificationPage; asked: number }
  | { type: "moreFailed"; access: InboxAccess | null }
  | { type: "unread"; page: NotificationPage; asked: number }
  | { type: "waiting"; counts: WaitingCounts | null }
  | { type: "access"; access: InboxAccess }
  | { type: "read"; ids: readonly string[] }
  | { type: "readAll" }
  | { type: "readAllDone" }
  /** Hum took these marks. */
  | { type: "readTaken"; ids: readonly string[] }
  /** Hum didn't take these marks: the rows are unread again. */
  | {
      type: "readUndone";
      ids: readonly string[];
      unread?: { count: number; more: boolean };
    };

function initialState(
  siteId: string,
  filter: NotificationFilter,
  local: boolean,
  saved: SavedNotifications | null,
): InboxState {
  return derive({
    local,
    paged: false,
    marks: 0,
    markedAt: new Map(),
    allMarkedAt: 0,
    allPending: 0,
    view: {
      siteId,
      filter,
      access: "open",
      load: saved ? "loaded" : "loading",
      loading: false,
      loadingSince: null,
      failed: false,
      failures: 0,
      rows: saved?.rows ?? [],
      shown: [],
      next: null,
      more: "idle",
      savedAt: saved?.savedAt ?? null,
      pendingRead: saved?.pendingRead ?? [],
      unread: { count: 0, more: false },
      waiting: null,
    },
  });
}

/** With a shelf, the filter and the badge are read from the rows held. */
function derive(state: InboxState): InboxState {
  const { view } = state;
  if (!state.local) return { ...state, view: { ...view, shown: view.rows } };
  return {
    ...state,
    view: {
      ...view,
      shown: filterNotifications(view.rows, view.filter),
      unread: { count: countUnread(view.rows), more: false },
    },
  };
}

/** Rows read here since `asked`, or not yet taken by Hum, stay read when an answer lands. */
function keepRead(
  state: InboxState,
  rows: readonly NotificationView[],
  asked: number,
): NotificationView[] {
  if (state.allPending > 0 || state.allMarkedAt > asked)
    return rows.map((r) => (r.unread ? { ...r, unread: false } : r));
  const pending = new Set(state.view.pendingRead);
  return rows.map((r) =>
    r.unread && (pending.has(r.id) || (state.markedAt.get(r.id) ?? 0) > asked)
      ? { ...r, unread: false }
      : r,
  );
}

function badge(page: NotificationPage) {
  return { count: countUnread(page.notifications), more: page.next !== null };
}

function inboxReducer(state: InboxState, action: InboxAction): InboxState {
  const { view } = state;
  const change = (
    viewChange: Partial<InboxSnapshot>,
    more: Partial<InboxState> = {},
  ) => derive({ ...state, ...more, view: { ...view, ...viewChange } });
  switch (action.type) {
    case "site":
      return initialState(
        action.siteId,
        view.filter,
        state.local,
        action.saved,
      );
    case "filter":
      if (action.filter === view.filter) return state;
      if (state.local) return change({ filter: action.filter });
      return change(
        {
          filter: action.filter,
          load: "loading",
          loading: false,
          loadingSince: null,
          failed: false,
          rows: [],
          next: null,
          more: "idle",
        },
        { paged: false },
      );
    case "asking":
      return change({ loading: true, loadingSince: action.at });
    case "listed": {
      const fresh = keepRead(state, action.page.notifications, action.asked);
      const ids = new Set(fresh.map((r) => r.id));
      const oldest = fresh.at(-1)?.at;
      const older =
        state.paged && action.page.next !== null && oldest
          ? view.rows.filter((r) => !ids.has(r.id) && r.at < oldest)
          : [];
      return change(
        {
          load: "loaded",
          loading: false,
          loadingSince: null,
          failed: false,
          rows: oneDueRowPerOrder([...fresh, ...older]),
          next: older.length > 0 ? view.next : action.page.next,
          more: "idle",
          savedAt: action.at,
        },
        { paged: older.length > 0 },
      );
    }
    case "listFailed":
      return change({
        load: view.load === "loaded" ? "loaded" : "failed",
        loading: false,
        loadingSince: null,
        failed: true,
        failures: view.failures + 1,
        access: action.access ?? view.access,
      });
    case "more":
      return view.next === null || view.more === "loading"
        ? state
        : change({ more: "loading" });
    case "moreListed": {
      const ids = new Set(view.rows.map((r) => r.id));
      const older = keepRead(
        state,
        action.page.notifications.filter((r) => !ids.has(r.id)),
        action.asked,
      );
      return change(
        {
          rows: oneDueRowPerOrder([...view.rows, ...older]),
          next: action.page.next,
          more: "idle",
        },
        { paged: true },
      );
    }
    case "moreFailed":
      return change({ more: "failed", access: action.access ?? view.access });
    case "unread":
      if (state.local) return state;
      return change({
        unread: badge({
          ...action.page,
          notifications: keepRead(
            state,
            action.page.notifications,
            action.asked,
          ),
        }),
      });
    case "waiting":
      return change({ waiting: action.counts });
    case "access":
      return change({ access: action.access });
    case "read": {
      const read = new Set(view.rows.filter((r) => !r.unread).map((r) => r.id));
      const pending = new Set(view.pendingRead);
      const marking = [...new Set(action.ids)].filter(
        (id) => !read.has(id) && !pending.has(id),
      );
      if (marking.length === 0) return state;
      const turn = state.marks + 1;
      const markedAt = new Map(state.markedAt);
      for (const id of marking) markedAt.set(id, turn);
      const ids = new Set(marking);
      const flipped = view.rows.filter((r) => r.unread && ids.has(r.id)).length;
      return change(
        {
          rows: withNotificationsRead(view.rows, ids),
          pendingRead: [...view.pendingRead, ...marking],
          unread: {
            ...view.unread,
            count: Math.max(0, view.unread.count - flipped),
          },
        },
        { marks: turn, markedAt },
      );
    }
    case "readAll": {
      const turn = state.marks + 1;
      return change(
        {
          rows: view.rows.map((r) => (r.unread ? { ...r, unread: false } : r)),
          unread: { count: 0, more: false },
        },
        { marks: turn, allMarkedAt: turn, allPending: state.allPending + 1 },
      );
    }
    case "readAllDone":
      return {
        ...state,
        allPending: Math.max(0, state.allPending - 1),
      };
    case "readTaken": {
      const taken = new Set(action.ids);
      return change({
        pendingRead: view.pendingRead.filter((id) => !taken.has(id)),
      });
    }
    case "readUndone": {
      const undone = new Set(action.ids);
      const markedAt = new Map(state.markedAt);
      for (const id of undone) markedAt.delete(id);
      const back = view.rows.filter((r) => !r.unread && undone.has(r.id));
      return change(
        {
          rows: view.rows.map((r) =>
            !r.unread && undone.has(r.id) ? { ...r, unread: true } : r,
          ),
          pendingRead: view.pendingRead.filter((id) => !undone.has(id)),
          unread: action.unread ?? {
            ...view.unread,
            count: view.unread.count + back.length,
          },
        },
        { markedAt, allMarkedAt: action.unread ? 0 : state.allMarkedAt },
      );
    }
  }
}

function accessOf(body: unknown): InboxAccess | null {
  if (!isObject(body)) return null;
  if (body.error === "no_inbox") return "no_inbox";
  if (body.error === "signed_out" || body.error === "session_ended")
    return "signed_out";
  return null;
}

// ---------------------------------------------------------------------------
// The controller

export interface NotificationInbox {
  snapshot(): InboxSnapshot;
  subscribe(listener: () => void): () => void;
  /** The site switcher moved: another site's rows and counts go at once, and its saved copy shows. */
  setSite(siteId: string): void;
  setFilter(filter: NotificationFilter): void;
  /**
   * Tells Hum the read marks it hasn't heard, then asks again for the list
   * and the counts, or only one of them. A timer passes its own `reads`.
   * "feed" is for a person who opened the list: without `reads` it tells Hum so.
   */
  refresh(only?: "feed" | "counts", reads?: InboxReads): Promise<void>;
  /** The next older page. */
  loadMore(): Promise<void>;
  /** Marks rows read here at once, then tells Hum. */
  markRead(which: readonly string[] | "all"): Promise<void>;
  /** Waiting for you, as the device counts it now. */
  reconcileWaiting(counts: WaitingCounts | null): void;
  dispose(): void;
}

export function createNotificationInbox(options: {
  siteId: string;
  transport: InboxTransport;
  shelf?: InboxShelf;
  now?: () => number;
}): NotificationInbox {
  const { transport, shelf } = options;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const shelved = (siteId: string) => {
    const saved = shelf?.read(siteId) ?? null;
    return saved?.siteId === siteId ? saved : null;
  };
  let state = initialState(
    options.siteId,
    "all",
    shelf !== undefined,
    shelved(options.siteId),
  );
  // A site switch ends every ask for the old site; a filter, the list's asks.
  let siteTurn = 0;
  let feedTurn = 0;
  let listAsk = 0;
  let unreadAsk = 0;
  let waitingAsk = 0;
  let flushing: { turn: number; done: Promise<void> } | null = null;

  const dispatch = (action: InboxAction) => {
    const was = state.view;
    state = inboxReducer(state, action);
    const view = state.view;
    if (view === was) return;
    if (
      shelf &&
      action.type !== "site" &&
      view.savedAt !== null &&
      (view.rows !== was.rows ||
        view.pendingRead !== was.pendingRead ||
        view.savedAt !== was.savedAt)
    )
      shelf.write({
        siteId: view.siteId,
        savedAt: view.savedAt,
        rows: [...view.rows],
        pendingRead: [...view.pendingRead],
      });
    for (const listener of listeners) listener();
  };

  /** Tells Hum the waiting read marks, a batch at a time. */
  function flush(): Promise<void> {
    const turn = siteTurn;
    if (flushing?.turn === turn) return flushing.done;
    const site = state.view.siteId;
    const done = (async () => {
      for (;;) {
        const batch = state.view.pendingRead.slice(0, NOTIFICATION_READ_BATCH);
        if (batch.length === 0) return;
        const answer = await transport.markRead(site, batch);
        if (turn !== siteTurn) return;
        if (answer.kind === "ok") {
          dispatch({ type: "readTaken", ids: batch });
          continue;
        }
        // A saved mark waits for Hum to be reachable; without a shelf it can't wait.
        if (answer.kind === "unreachable") {
          if (!shelf)
            dispatch({ type: "readUndone", ids: [...state.view.pendingRead] });
          return;
        }
        dispatch({ type: "readUndone", ids: batch });
        const access = accessOf(answer.body);
        if (access) {
          dispatch({ type: "access", access });
          return;
        }
      }
    })().finally(() => {
      if (flushing?.done === done) flushing = null;
    });
    flushing = { turn, done };
    return done;
  }

  async function list(reads: InboxReads, opened: boolean): Promise<void> {
    const turn = feedTurn;
    const ask = ++listAsk;
    const asked = state.marks;
    const { siteId, filter } = state.view;
    const answer = await reads.list(
      siteId,
      state.local ? "all" : filter,
      null,
      opened,
    );
    if (turn !== feedTurn || ask !== listAsk) return;
    if (answer.kind === "ok") {
      try {
        const page = parseNotificationPage(answer.body);
        listGen += 1;
        dispatch({ type: "listed", page, asked, at: now() });
        return;
      } catch {
        // An unreadable list is a failed one.
      }
    }
    dispatch({
      type: "listFailed",
      access: answer.kind === "refused" ? accessOf(answer.body) : null,
    });
  }

  async function counts(reads: InboxReads = transport): Promise<void> {
    const turn = siteTurn;
    const site = state.view.siteId;
    const asks: Promise<void>[] = [];
    if (!state.local) {
      const ask = ++unreadAsk;
      const asked = state.marks;
      asks.push(
        reads.list(site, "unread", null).then((answer) => {
          if (turn !== siteTurn || ask !== unreadAsk) return;
          if (answer.kind === "refused") {
            const access = accessOf(answer.body);
            if (access) dispatch({ type: "access", access });
          }
          if (answer.kind !== "ok") return;
          try {
            const page = parseNotificationPage(answer.body);
            dispatch({ type: "unread", page, asked });
          } catch {
            // The badge keeps what it had.
          }
        }),
      );
    }
    if (reads.waiting) {
      const ask = ++waitingAsk;
      asks.push(
        reads.waiting(site).then((answer) => {
          if (turn !== siteTurn || ask !== waitingAsk) return;
          if (answer.kind === "refused") {
            const access = accessOf(answer.body);
            if (access) dispatch({ type: "access", access });
          }
          if (answer.kind !== "ok") return;
          try {
            dispatch({
              type: "waiting",
              counts: parseWaitingCounts(answer.body),
            });
          } catch {
            // Waiting for you keeps what it had.
          }
        }),
      );
    }
    await Promise.all(asks);
  }

  let allMarking: Promise<void> | null = null;
  let listGen = 0;
  let disposed = false;
  const end = () => {
    siteTurn += 1;
    feedTurn += 1;
    listGen += 1;
    allMarking = null;
  };

  return {
    snapshot: () => state.view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSite(siteId) {
      if (disposed || siteId === state.view.siteId) return;
      end();
      dispatch({ type: "site", siteId, saved: shelved(siteId) });
    },
    setFilter(filter) {
      if (disposed || filter === state.view.filter) return;
      if (!state.local) feedTurn += 1;
      dispatch({ type: "filter", filter });
    },
    async refresh(only, reads = transport) {
      if (disposed) return;
      const turn = siteTurn;
      const feed = only !== "counts";
      if (feed) dispatch({ type: "asking", at: now() });
      await flush();
      if (allMarking) await allMarking;
      if (turn !== siteTurn) return;
      await Promise.all([
        feed ? list(reads, only === "feed" && reads === transport) : undefined,
        only !== "feed" ? counts(reads) : undefined,
      ]);
    },
    async loadMore() {
      const { next, more, siteId, filter } = state.view;
      if (disposed || next === null || more === "loading") return;
      const turn = feedTurn;
      const gen = listGen;
      const asked = state.marks;
      dispatch({ type: "more" });
      const answer = await transport.list(
        siteId,
        state.local ? "all" : filter,
        next,
        true,
      );
      if (turn !== feedTurn || gen !== listGen) return;
      if (answer.kind === "ok") {
        try {
          const page = parseNotificationPage(answer.body);
          dispatch({ type: "moreListed", page, asked });
          return;
        } catch {
          // An unreadable page is a failed one.
        }
      }
      dispatch({
        type: "moreFailed",
        access: answer.kind === "refused" ? accessOf(answer.body) : null,
      });
    },
    async markRead(which) {
      if (disposed) return;
      const turn = siteTurn;
      // With a shelf, Mark all read marks the rows held, so it can wait offline.
      if (which !== "all" || state.local) {
        const ids =
          which === "all"
            ? state.view.rows.filter((r) => r.unread).map((r) => r.id)
            : which;
        dispatch({ type: "read", ids });
        await flush();
      } else {
        const unread = state.view.unread;
        const flipped = state.view.rows
          .filter((r) => r.unread)
          .map((r) => r.id);
        dispatch({ type: "readAll" });
        const runAll = (async () => {
          try {
            await flush();
            if (turn !== siteTurn) return;
            const answer = await transport.markRead(state.view.siteId, "all");
            if (turn !== siteTurn) return;
            if (answer.kind !== "ok") {
              dispatch({ type: "readUndone", ids: flipped, unread });
              const access =
                answer.kind === "refused" ? accessOf(answer.body) : null;
              if (access) dispatch({ type: "access", access });
            }
          } finally {
            if (turn === siteTurn) dispatch({ type: "readAllDone" });
          }
        })();
        const prevAll = allMarking;
        const nextAll = (prevAll ? prevAll.then(() => runAll) : runAll).finally(
          () => {
            if (allMarking === nextAll) allMarking = null;
          },
        );
        allMarking = nextAll;
        await runAll;
      }
      // Hum's count settles what this guessed.
      if (turn === siteTurn && !state.local) await counts();
    },
    reconcileWaiting(counts) {
      if (disposed) return;
      waitingAsk += 1;
      dispatch({ type: "waiting", counts });
    },
    dispose() {
      disposed = true;
      end();
      listeners.clear();
    },
  };
}
