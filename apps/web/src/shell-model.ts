import { isRole, type Role } from "@hum/session";

export type IconId =
  | "brand"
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
  | "sidebar"
  | "plus"
  | "copy"
  | "clock"
  | "image-off"
  | "mic-off"
  | "ban"
  | "person-plus"
  | "link-off"
  | "pin"
  | "move"
  | "more"
  | "grid"
  | "tree"
  | "plus"
  | "archive"
  | "power"
  | "pause"
  | "history"
  | "refresh"
  | "info"
  | "kind-text"
  | "kind-number"
  | "kind-choice"
  | "kind-boolean"
  | "arrow-up"
  | "arrow-down"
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
  | "image";

export interface ShellModule {
  id: "work-orders" | "pms" | "assets" | "parts" | "reports";
  label: string;
  icon: IconId;
  built: boolean;
}

export const modules: readonly ShellModule[] = [
  { id: "work-orders", label: "Work orders", icon: "doc", built: true },
  { id: "pms", label: "PMs", icon: "calendar", built: false },
  { id: "assets", label: "Assets", icon: "motor", built: true },
  { id: "parts", label: "Parts", icon: "cube", built: false },
  { id: "reports", label: "Reports", icon: "bars", built: false },
];

export interface Tooltip {
  title: string;
  badge?: string;
  body?: string;
}

export function moduleTooltip(module: ShellModule): Tooltip {
  if (module.built) return { title: module.label };
  return {
    title: module.label,
    badge: "Coming later",
    body: `${module.label} will be added in a later version. Sites, locations, assets, and people are ready now.`,
  };
}

export function moduleMessage(module: ShellModule): string | null {
  return module.built
    ? null
    : `${module.label} will be added in a later version.`;
}

export type LaterFeature = "commandMenu" | "manage";

const laterMessages: Record<LaterFeature, string> = {
  commandMenu: "The command menu is coming in a later version.",
  manage: "The Manage menu is coming in a later version.",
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
      return { text: "Saved on device", tone: "amber" };
    case "queued":
      return { text: `Queued · ${state.count}`, tone: "amber" };
    case "uploading":
      return {
        text: `Uploading · ${state.done} of ${state.total}`,
        tone: "focus",
      };
    case "synced":
      return { text: "Synced", tone: "clear" };
    case "needs_review":
      return {
        text: `${state.count} ${state.count === 1 ? "needs" : "need"} review`,
        tone: "redline",
      };
  }
}

export const copy = {
  modulesNav: "Modules",
  hum: "Hum",
  siteBadgeLabel: (code: string, name: string) => `Site ${code}, ${name}`,
  manage: "Manage",
  settings: "Settings",
  accountLabel: (name: string) => `Your account, ${name}`,
  roleAtSite: (role: string, site: string) => `${role} · ${site}`,
  signOut: "Sign out",
  dismiss: "Dismiss",
  commandMenu: "Command menu",
  commandKey: "⌘K",
  assets: "Assets",
  clearFilter: "Clear filter",
  breadcrumb: "Breadcrumb",
  emptyValue: "—",
  syncLabel: "Sync status: ",
  noConnection: "No connection",
  conflictInbox: "Conflict Inbox",
  more: "More",
} as const;

export function navSplit<T extends { current: boolean }>(
  items: readonly T[],
): { shown: readonly T[]; more: readonly T[]; moreCurrent: boolean } {
  if (items.length <= 4) return { shown: items, more: [], moreCurrent: false };
  const more = items.slice(3);
  return {
    shown: items.slice(0, 3),
    more,
    moreCurrent: more.some((item) => item.current),
  };
}

export type Layout = "wide" | "compact";

export function layoutFor(width: number): Layout {
  return width >= 1280 ? "wide" : "compact";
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
