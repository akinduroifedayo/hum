import { t } from "@hum/i18n/web";
import {
  type CommentProgram,
  type InboxKind,
  isRole,
  type NotificationActor,
  type NotificationEntry,
  type NotificationEventRecord,
  type NotificationView,
  type NotificationWhatParams,
  notificationWhat,
  roleName,
  type Session,
  siteToday,
  type UpgradeOrder,
  type WaitingCounts,
  type WordsBy,
} from "@hum/session";
import { clockText, dayLabel } from "./audit-model.ts";
import { notificationsCopy as words } from "./notifications-copy.ts";
import type { IconId } from "./shell-model.ts";
import { age } from "./triage-model.ts";
import { workOrderStatusIcon } from "./work-order-status-icon.ts";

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
  kind: InboxKind;
  params: NotificationWhatParams;
}): string {
  return notificationWhat(what.kind, what.params);
}

/** A sentence with a program in it: the row draws the badge and name between the words. */
export interface ProgramSentence {
  before: string;
  program: CommentProgram;
  after: string;
}

/**
 * `[Agent] Plant Copilot mentioned you on WO-1042` (DESIGN.md, *Comment*):
 * a program's mention, which then needs no who line. Null for anything else.
 */
export function programMention(
  row: Pick<NotificationView, "code">,
  { what, actor }: Pick<NotificationEntry, "what" | "actor">,
): ProgramSentence | null {
  if (what.kind !== "mentioned" || !actor?.program || !row.code) return null;
  // The whole sentence is one message, so a translation may put the program anywhere.
  const place = "\u0000";
  const [before = "", after = ""] = words
    .programMentioned(place, row.code)
    .split(place);
  return { before, program: actor.program, after };
}

/** `Priya Nair, Planner`, the name alone without a known role, or null for Hum itself. */
export function whoText(actor: NotificationActor | null): string | null {
  if (!actor) return null;
  return actor.role && isRole(actor.role)
    ? words.who(actor.name, roleName(actor.role))
    : actor.name;
}

/** Who stands beside the time: nobody where the words name them already (`Rejected by Grace Mensah.`). */
export function metaWho({
  what,
  actor,
}: Pick<NotificationEntry, "what" | "actor">): string | null {
  return what.params.by ? null : whoText(actor);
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
 * reason icons, `approval`, `requested` flags, `rule` automation).
 */
export function kindIcon(
  kind: InboxKind,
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
    case "recheck_reopened":
    case "work_reopened":
      return "refresh";
    case "work_rescheduled":
      return workOrderStatusIcon.scheduled;
    case "breakdown_on_the_spot":
    case "safety_on_the_spot":
      return "downtime";
    case "priority_one_created":
    case "webhook_switched_off":
      return "alert";
    case "safety_procedure_waiting":
    case "approval_waiting":
    case "approval_upgrade_summary":
    case "approval_approved":
    case "approval_rejected":
    case "approval_reassigned":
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
    case "automation_rule_notice":
    case "automation_rule_paused":
    case "purchase_suggested":
      return "source-automation";
    default:
      // Queue kinds never reach the feed (rule 4).
      return "info";
  }
}

export interface RowText {
  icon: IconId;
  code: string | null;
  title: string;
  /** The program whose words the title is. */
  by?: WordsBy | undefined;
  /** What happened, or `N updates` for a grouped row. */
  what: string;
  /** In place of `what`, on a single row about a program's mention. */
  mention: ProgramSentence | null;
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
  const mention = grouped ? null : programMention(row, row);
  return {
    icon: kindIcon(row.what.kind, row.what.params),
    code: row.code,
    title: row.title ?? row.code ?? "",
    ...(row.title_by && { by: row.title_by }),
    what: grouped ? words.updates(row.update_count) : whatText(row.what),
    mention,
    grouped,
    // Due work, the summaries, a switched-off webhook, a rule's notice and its pause come from Hum: `Hum · 06:00`.
    who: mention
      ? null
      : (metaWho(row) ??
        (row.what.kind === "work_due" ||
        row.what.kind === "pm_work_orders_summary" ||
        row.what.kind === "approval_upgrade_summary" ||
        row.what.kind === "webhook_switched_off" ||
        row.what.kind === "automation_rule_notice" ||
        row.what.kind === "automation_rule_paused" ||
        row.what.kind === "purchase_suggested"
          ? words.hum
          : null)),
    when: whenText(row.at, now, timeZone),
  };
}

export interface WaitingView {
  key: "approvals" | "requests" | "conflicts";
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
  const rows: WaitingView[] = [];
  if (!counts) return rows;
  const { approvals, requests, conflicts, review } = counts;
  if (approvals)
    rows.push({
      key: "approvals",
      label: t("web.approvals.title"),
      sub:
        approvals.count > 0
          ? words.waitingSub(
              approvals.count,
              oldestAge(approvals.oldest_age_seconds, now),
            )
          : t("web.approvals.none"),
      count: approvals.count,
      tone: "neutral",
    });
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
  | { kind: "work_order"; id: string; step?: string }
  /** The approval that waits; its work order for who is asked nothing here any more (#1488). */
  | { kind: "approval"; id: string; orderId: string }
  /** Everything that waits for the reader's approval: the upgrade's summary (#1481). */
  | { kind: "approvals" }
  | { kind: "document"; id: string }
  | { kind: "asset"; id: string }
  | { kind: "location"; id: string }
  | { kind: "pm"; id: string }
  /** The flag itself; its list when the flag can't be found. */
  | { kind: "equipment_flag"; id: string; list: "handle" | "yours" }
  /** A mention's row lands on its comment (#706); `commentId` is absent otherwise. */
  | { kind: "request"; id: string; commentId?: string }
  | { kind: "part_transfer_site"; id: string; siteId: string }
  | { kind: "part_stock_alert"; id: string; siteId: string | null }
  /** What an automation rule suggested, in the request form. */
  | { kind: "purchase_suggestion"; id: string; siteId: string | null }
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
  /** The newest export of this run, asked for again when it opens (#1297). */
  | { kind: "report_export"; run: string; siteId: string }
  /** This run itself: its figures, or why there are none and a way to retry. */
  | { kind: "report_run"; run: string; siteId: string }
  /** Settings › Webhooks, at this one's row. */
  | { kind: "webhook"; id: string }
  /** The rule itself, on its site's rules. */
  | { kind: "automation_rule"; id: string; siteId: string }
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
  work_order: (row) =>
    row.kind === "approval_waiting" && row.approval_id
      ? { kind: "approval", id: row.approval_id, orderId: row.record_id }
      : {
          kind: "work_order",
          id: row.record_id,
          ...(row.what.params.step_id ? { step: row.what.params.step_id } : {}),
        },
  document: (row) => ({ kind: "document", id: row.record_id }),
  asset: (row) => ({ kind: "asset", id: row.record_id }),
  location: (row) => ({ kind: "location", id: row.record_id }),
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
  pm: (row) => ({ kind: "pm", id: row.record_id }),
  meter_reading: () => ({ kind: "notifications" }),
  agent: () => ({ kind: "notifications" }),
  site: (row) => ({
    kind:
      row.kind === "approval_upgrade_summary" ? "approvals" : "notifications",
  }),
  home_default: () => ({ kind: "notifications" }),
  automation_rule: (row) =>
    row.site_id
      ? { kind: "automation_rule", id: row.record_id, siteId: row.site_id }
      : { kind: "notifications" },
  automation_rule_run: (row) => ({
    kind: "purchase_suggestion",
    id: row.record_id,
    siteId: row.site_id,
  }),
  // Proposal events tell nobody (#572), so no row reaches a person.
  agent_proposal: () => ({ kind: "notifications" }),
  agent_grant: () => ({ kind: "notifications" }),
  part: () => ({ kind: "notifications" }),
  part_transfer_site: (row) =>
    row.site_id
      ? { kind: "part_transfer_site", id: row.record_id, siteId: row.site_id }
      : { kind: "notifications" },
  vendor: () => ({ kind: "notifications" }),
  report_run: (row) =>
    row.site_id
      ? {
          kind:
            row.kind === "report_export_ready" ||
            row.kind === "report_export_failed"
              ? "report_export"
              : "report_run",
          run: row.record_id,
          siteId: row.site_id,
        }
      : { kind: "notifications" },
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

/** Keep the read mark on the summary, but navigate to this one order. */
export function upgradeOrderOpen(
  row: NotificationView,
  order: UpgradeOrder,
): NotificationView {
  return {
    ...row,
    record_table: "work_order",
    record_id: order.id,
    code: order.code,
    title: order.title,
    ...(order.title_by && { title_by: order.title_by }),
  };
}

function isNotificationEventRecord(
  table: string,
): table is NotificationEventRecord {
  return Object.hasOwn(RECORD_TARGETS, table);
}

export function recordTarget(row: NotificationView): RecordTarget {
  if (row.record_table === "webhook")
    return { kind: "webhook", id: row.record_id };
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
