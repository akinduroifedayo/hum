// What the web shell shows, kept out of React so node:test can check it.
// Every word the shell puts on screen lives in this file; the glossary test
// in test/shell-model.test.ts scans it.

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
  | "close";

export interface ShellModule {
  id: "work-orders" | "pms" | "assets" | "parts" | "reports";
  label: string;
  icon: IconId;
  built: boolean;
}

/** The dock's primary modules, top to bottom. Manage sits apart at the bottom. */
export const modules: readonly ShellModule[] = [
  { id: "work-orders", label: "Work orders", icon: "doc", built: false },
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

/** The toast an unbuilt module shows when pressed; null for a built one. */
export function moduleMessage(module: ShellModule): string | null {
  return module.built
    ? null
    : `${module.label} will be added in a later version.`;
}

export type LaterFeature =
  | "newAsset"
  | "addLocation"
  | "commandMenu"
  | "siteSwitcher"
  | "account"
  | "manage"
  | "conflictInbox";

const laterMessages: Record<LaterFeature, string> = {
  newAsset: "Adding assets is coming in a later version.",
  addLocation: "Adding locations is coming in a later version.",
  commandMenu: "The command menu is coming in a later version.",
  siteSwitcher: "Switching sites is coming in a later version.",
  account: "Your account is coming in a later version.",
  manage: "The Manage menu is coming in a later version.",
  conflictInbox: "The Conflict Inbox is coming in a later version.",
};

export function laterVersionMessage(feature: LaterFeature): string {
  return laterMessages[feature];
}

/** The five sync states in GLOSSARY.md. #63 feeds the real one. */
export type SyncState =
  | { kind: "saved-on-device" }
  | { kind: "queued"; count: number }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "synced" }
  | { kind: "needs-review"; count: number };

export type SyncTone = "amber" | "focus" | "clear" | "redline";

export function syncPill(state: SyncState): { text: string; tone: SyncTone } {
  switch (state.kind) {
    case "saved-on-device":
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
    case "needs-review":
      return {
        text: `${state.count} ${state.count === 1 ? "needs" : "need"} review`,
        tone: "redline",
      };
  }
}

/** Fixed shell copy. Functions take the values they interpolate. */
export const copy = {
  modulesNav: "Modules",
  hum: "Hum",
  siteBadgeLabel: (code: string, name: string) => `Site ${code}, ${name}`,
  manage: "Manage",
  accountLabel: (name: string) => `Your account, ${name}`,
  commandMenu: "Command menu",
  commandKey: "⌘K",
  assets: "Assets",
  filterLabel: "Filter assets",
  filterPlaceholder: "Filter asset, location, code…",
  clearFilter: "Clear filter",
  noAssets: "No assets yet",
  noResults: (query: string) => `No results for "${query}"`,
  noResultsHint: "Try an asset code, location name, or serial number.",
  resetSearch: "Reset search",
  assetCount: (n: number) => `${n} ${n === 1 ? "asset" : "assets"}`,
  openTray: (n: number) => `Assets · ${n}`,
  closeTray: "Close assets",
  breadcrumb: "Breadcrumb",
  emptyTitle: "Add your first asset",
  emptyBody: (site: string) =>
    `Build your location and asset tree for ${site} to print QR labels and record every change in the audit trail.`,
  emptyTitleReadOnly: "No assets yet",
  emptyBodyReadOnly: (site: string) =>
    `Assets at ${site} show here once a person who manages assets adds them.`,
  newAsset: "+ New asset",
  addLocation: "Add location",
  railLabel: "Asset details",
  railTabs: "Asset panel",
  details: "Details",
  activity: (n: number) => `Activity · ${n}`,
  noAssetSelected: "No asset selected",
  noAssetSelectedHelp:
    "Select an asset to view its state, condition signal, criticality, and audit trail.",
  noActivity: "No activity yet",
  railRows: ["Asset state", "Condition signal", "Criticality", "QR label"],
  emptyValue: "—",
  syncLabel: "Sync status: ",
} as const;

export type Layout = "wide" | "compact";

/** DESIGN.md Layout: wide at 1280px and up, compact below. */
export function layoutFor(width: number): Layout {
  return width >= 1280 ? "wide" : "compact";
}

/** `?role=Technician` previews another role, in development builds only. */
export function roleFromSearch(search: string, isDev: boolean): Role | null {
  if (!isDev) return null;
  const value = new URLSearchParams(search).get("role");
  return value !== null && isRole(value) ? value : null;
}

/** Whether a key press should jump to the filter field. */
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
