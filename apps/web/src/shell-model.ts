import { t } from "@hum/i18n/web";
import {
  isRole,
  liveCrews,
  liveShifts,
  localClock,
  type Role,
  type ScheduleSetup,
  shiftOnAt,
} from "@hum/session";

export type IconId =
  | "status-requested"
  | "status-approved"
  | "status-rejected"
  | "status-to-plan"
  | "status-planned"
  | "status-scheduled"
  | "status-started"
  | "status-complete"
  | "status-closed"
  | "paperclip"
  | "doc"
  | "calendar"
  | "motor"
  | "cad-motor"
  | "cube"
  | "bars"
  | "gear"
  | "search"
  | "menu"
  | "close"
  | "eye"
  | "chevron-down"
  | "alert"
  | "warning"
  | "lock"
  | "wifi-off"
  | "check-circle"
  | "sign-out"
  | "key"
  | "chevron-right"
  | "check"
  | "building"
  | "pencil"
  | "person"
  | "expand"
  | "shrink"
  | "sidebar"
  | "plus"
  | "copy"
  | "clock"
  | "image-off"
  | "mic-off"
  | "play"
  | "pause-bars"
  | "ban"
  | "person-plus"
  | "link-off"
  | "pin"
  | "move"
  | "more"
  | "tree"
  | "plus"
  | "archive"
  | "power"
  | "pause"
  | "history"
  | "shield-check"
  | "refresh"
  | "info"
  | "kind-text"
  | "kind-number"
  | "kind-choice"
  | "kind-boolean"
  | "arrow-up"
  | "arrow-down"
  | "minus"
  | "late-open"
  | "table"
  | "flag"
  | "filter"
  | "phone"
  | "download"
  | "printer"
  | "link"
  | "source-import"
  | "source-sensor"
  | "source-agent"
  | "source-integration"
  | "source-automation"
  | "image"
  | "hold"
  | "timer"
  | "part"
  | "machine-access"
  | "vendor"
  | "approval"
  | "information"
  | "checklist"
  | "reading"
  | "note"
  | "break-in"
  | "site"
  | "crew"
  | "work-order"
  | "not-scored"
  | "planner-week"
  | "eye-off"
  | "receipt"
  | "route"
  | "grip"
  | "bell"
  | "downtime"
  | "at"
  | "comment"
  | "mail"
  | "send"
  | "sparkles"
  | "star"
  // Navigation icons from brand/icons (#678).
  | "pm-schedule"
  | "asset"
  | "part"
  | "reports"
  | "today"
  | "inbox"
  | "manage"
  | "notifications"
  // PM readings in the planner's week, from brand/icons (#533).
  | "early"
  | "late"
  | "no-forecast";

export interface ShellModule {
  id: "home" | "work-orders" | "pms" | "assets" | "parts" | "reports";
  label: string;
  icon: IconId;
  built: boolean;
}

export const modules: readonly ShellModule[] = [
  {
    id: "home",
    label: t("web.shell-model.modules.home"),
    icon: "today",
    built: true,
  },
  {
    id: "work-orders",
    label: t("web.shell-model.modules.label"),
    icon: "work-order",
    built: true,
  },
  {
    id: "pms",
    label: t("web.shell-model.modules.label.2"),
    icon: "pm-schedule",
    built: true,
  },
  {
    id: "assets",
    label: t("web.shell-model.modules.label.3"),
    icon: "asset",
    built: true,
  },
  {
    id: "parts",
    label: t("web.shell-model.modules.label.4"),
    icon: "part",
    built: true,
  },
  {
    id: "reports",
    label: t("web.shell-model.modules.label.5"),
    icon: "reports",
    built: true,
  },
];

export const barModules = modules.slice(0, 4);
export const moreModules = modules.slice(4);

export interface Tooltip {
  title: string;
  badge?: string;
  body?: string;
}

export function moduleTooltip(module: ShellModule): Tooltip {
  if (module.built) return { title: module.label };
  return {
    title: module.label,
    badge: t("web.shell-model.moduleTooltip.badge"),
    body: t("web.shell-model.moduleTooltip.body", { label: module.label }),
  };
}

export function moduleMessage(module: ShellModule): string | null {
  return module.built
    ? null
    : `${module.label} will be added in a later version.`;
}

export type LaterFeature = "manage";

const laterMessages: Record<LaterFeature, string> = {
  manage: t("web.shell-model.laterMessages.manage"),
};

export function laterVersionMessage(feature: LaterFeature): string {
  return laterMessages[feature];
}

export type SyncState =
  | { kind: "saved_on_device" }
  | { kind: "queued"; count: number }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "synced" }
  | { kind: "needs_review"; count: number };

export type SyncTone = "amber" | "focus" | "clear" | "redline";

export function syncPill(state: SyncState): { text: string; tone: SyncTone } {
  switch (state.kind) {
    case "saved_on_device":
      return { text: t("web.shell-model.syncPill.text"), tone: "amber" };
    case "queued":
      return {
        text: t("web.shell-model.syncPill.text.2", { countText: state.count }),
        tone: "amber",
      };
    case "uploading":
      return {
        text: t("web.shell-model.syncPill.text.3", {
          done: state.done,
          total: state.total,
        }),
        tone: "focus",
      };
    case "synced":
      return { text: t("web.shell-model.syncPill.text.4"), tone: "clear" };
    case "needs_review":
      return {
        text: t("web.shell-model.syncPill.text.7", {
          countText: state.count,
          value:
            state.count === 1
              ? t("web.shell-model.syncPill.text.5")
              : t("web.shell-model.syncPill.text.6"),
        }),
        tone: "redline",
      };
  }
}

/** The shell's sync status where it shows: the footer and the narrow head. */
export interface SyncStatusView {
  text: string;
  tone: SyncTone;
  offline: boolean;
  /** Records that need review: the pill opens Conflict Inbox when allowed. */
  review: number | null;
}

/**
 * What the shell's sync status shows (#821): null when everything is in
 * sync. An outstanding review takes priority over a lost connection.
 */
export function syncStatusView(
  sync: SyncState,
  online: boolean,
): SyncStatusView | null {
  const review =
    sync.kind === "needs_review" && sync.count > 0 ? sync.count : null;
  if (!online && review === null)
    return {
      text: copy.noConnection,
      tone: "clear",
      offline: true,
      review: null,
    };
  if (sync.kind === "synced") return null;
  if (sync.kind === "needs_review" && sync.count <= 0) return null;
  const pill = syncPill(sync);
  return {
    text: pill.text,
    tone: pill.tone,
    offline: false,
    review,
  };
}

export const copy = {
  modulesNav: t("web.shell-model.copy.modulesNav"),
  hum: t("web.shell-model.copy.hum"),
  siteBadgeLabel: (code: string, name: string) =>
    t("web.shell-model.copy.siteBadgeLabel", { code, name }),
  manage: t("web.shell-model.copy.manage"),
  settings: t("web.shell-model.copy.settings"),
  accountLabel: (name: string) =>
    t("web.shell-model.copy.accountLabel", { name }),
  roleAtSite: (role: string, site: string) => `${role} · ${site}`,
  signOut: t("web.shell-model.copy.signOut"),
  dismiss: t("web.shell-model.copy.dismiss"),
  commandMenu: t("web.shell-model.copy.commandMenu"),
  searchAndCommands: t("web.shell-model.copy.searchAndCommands"),
  assets: t("web.shell-model.copy.assets"),
  clearFilter: t("web.shell-model.copy.clearFilter"),
  breadcrumb: t("web.shell-model.copy.breadcrumb"),
  emptyValue: "—",
  syncLabel: t("web.shell-model.copy.syncLabel"),
  noConnection: t("web.shell-model.copy.noConnection"),
  conflictInbox: t("web.shell-model.copy.conflictInbox"),
  more: t("web.shell-model.copy.more"),
  onShift: (count: number) => t("web.shell-model.copy.onShift", { count }),
  signedInAs: (name: string) => t("web.shell-model.copy.signedInAs", { name }),
} as const;

export type Layout = "wide" | "compact";

export function layoutFor(width: number): Layout {
  return width >= 1280 ? "wide" : "compact";
}

export type ShellNav = "sidebar" | "bar";

export function navFor(width: number): ShellNav {
  return width >= 768 ? "sidebar" : "bar";
}

/**
 * The footer's people on shift (#858): active people in a live crew whose
 * shift is on at `now`, by the site's clock. Someone in two crews counts once.
 */
export function peopleOnShift(setup: ScheduleSetup, now: Date): number {
  return shiftRoster(setup, now).length;
}

export function shiftRoster(setup: ScheduleSetup, now: Date) {
  const { day, clock } = localClock(now, setup.time_zone);
  const on = new Set(
    liveShifts(setup.shifts)
      .filter((s) => shiftOnAt(s, day, clock))
      .map((s) => s.id),
  );
  const assigned = new Set(
    liveCrews(setup.crews)
      .filter((c) => c.shift_id !== null && on.has(c.shift_id))
      .flatMap((c) => c.member_ids),
  );
  const roster = new Map(
    setup.people
      .filter((person) => person.active && assigned.has(person.id))
      .map((person) => [person.id, person]),
  );
  return [...roster.values()];
}

/** The browser's default text size; 200% text doubles it. */
const DEFAULT_TEXT_PX = 16;

/**
 * Below 768px, and at 200% text whatever the width, dialogs that have one
 * open as their full-screen sheet (DESIGN.md › Narrow web and 200%).
 */
export function sheetFor(width: number, rootFontPx: number): boolean {
  return navFor(width) === "bar" || rootFontPx >= 2 * DEFAULT_TEXT_PX;
}

export type ShellPage =
  | "home"
  | "purchases"
  | "work-orders"
  | "pms"
  | "assets"
  | "parts"
  | "reports"
  | "sites"
  | "people"
  | "asset-types"
  | "labour"
  | "audit"
  | "ai"
  | "priority"
  | "hold-reasons"
  | "purchase-approval-settings"
  | "approval-rules"
  | "automation-rules"
  | "close-out"
  | "request-links"
  | "crews"
  | "mail-service"
  | "webhooks"
  | "webhook-log"
  | "machine-feeds"
  | "import"
  | "full-export"
  | "conflicts"
  | "notifications"
  | "notification-settings"
  | "notification-defaults"
  | "delivery-log"
  /** The read-only request view (#706), drawn over the page it was opened from. */
  | "request";

/** The nav item a page keeps selected. */
export type NavSection =
  | "home"
  | "purchases"
  | "work-orders"
  | "pms"
  | "assets"
  | "parts"
  | "reports"
  | "conflicts"
  | "notifications"
  | "manage";

/**
 * Pages that belong to no section (#753, DESIGN.md › Layout): selection
 * follows the page's section, never the way the person got there. `null`
 * highlights no sidebar item or bottom tab, `Manage` and `More` included, and
 * the narrow header shows the page's own title. Every new page must pick one.
 */
export const pageSection: Record<ShellPage, NavSection | null> = {
  home: "home",
  "work-orders": "work-orders",
  pms: "pms",
  assets: "assets",
  parts: "parts",
  purchases: "purchases",
  reports: "reports",
  conflicts: "conflicts",
  notifications: "notifications",
  "notification-settings": null,
  request: null,
  sites: "manage",
  people: "manage",
  "asset-types": "manage",
  labour: "manage",
  audit: "manage",
  ai: "manage",
  priority: "manage",
  "hold-reasons": "manage",
  "close-out": "manage",
  "purchase-approval-settings": "manage",
  "approval-rules": "manage",
  "automation-rules": "manage",
  "request-links": "manage",
  crews: "manage",
  "mail-service": "manage",
  webhooks: "manage",
  "webhook-log": "manage",
  "machine-feeds": "manage",
  import: "manage",
  "full-export": "manage",
  "notification-defaults": "manage",
  "delivery-log": "manage",
};

/**
 * Pages whose narrow header shows their own title, not their section's.
 * Every page with no section must be here (the Dock needs a title for each).
 */
export const ownTitlePages = [
  "notifications",
  "notification-settings",
  "delivery-log",
  "webhook-log",
  "request",
] as const satisfies readonly ShellPage[];
export type OwnTitlePage = (typeof ownTitlePages)[number];

export function narrowTitleIsOwn(page: ShellPage): page is OwnTitlePage {
  return (ownTitlePages as readonly ShellPage[]).includes(page);
}

/**
 * Where the rail goes: beside the sheet when wide; inside whichever sheet is
 * open when compact (the work sheet or a flag list), under its rows.
 */
export function railSlot(layout: Layout): "beside" | "in-sheet" {
  return layout === "compact" ? "in-sheet" : "beside";
}

export function roleFromSearch(search: string, isDev: boolean): Role | null {
  if (!isDev) return null;
  const value = new URLSearchParams(search).get("role");
  return value !== null && isRole(value) ? value : null;
}

export function isFilterShortcut(
  key: string,
  target: { tagName: string; isContentEditable: boolean } | null,
): boolean {
  if (key !== "/") return false;
  if (!target) return true;
  const tag = target.tagName.toLowerCase();
  return (
    !target.isContentEditable &&
    tag !== "input" &&
    tag !== "textarea" &&
    tag !== "select"
  );
}
