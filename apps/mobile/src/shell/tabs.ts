import { type Action, can, type Role } from "@hum/session";
import { hasInbox } from "../inbox/model.ts";
import { moreBadge, tabLabels } from "./copy.ts";

/**
 * The phone's shared tabs in their fixed order (DESIGN.md, *Phone tabs by
 * permission*): `Home` always first, `More` always last.
 */
export const tabOrder = [
  "home",
  "work",
  "scan",
  "stock",
  "requests",
  "inbox",
  "reports",
  "assets",
  "more",
] as const;

export type TabId = (typeof tabOrder)[number];

/** Who the tabs are for: the roles held at the current site, and whether a guest login. */
export interface Who {
  held: readonly Role[];
  guest: boolean;
}

const any = (who: Who, action: Action) => who.held.some((r) => can(r, action));
/** A Requester makes requests; no permission names it, so the role does. */
const requests = (who: Who) => !who.guest && who.held.includes("Requester");

/**
 * Each way a tab can be permitted, and whether that way's module is built on
 * the phone. A tab shows when one of its ways is both; an unbuilt way is
 * absent, never a disabled tab. When a module ships, flip its `built`.
 */
interface Way {
  may: (who: Who) => boolean;
  built: boolean;
}

const ways: Record<Exclude<TabId, "home" | "more">, readonly Way[]> = {
  // Reading is enough; a guest works their assigned work orders (assets rule 8).
  work: [{ may: (w) => w.guest || any(w, "readSiteRecords"), built: true }],
  // Flag equipment that is not in Hum, or make a request by QR (#146).
  scan: [
    { may: (w) => !w.guest && any(w, "flagEquipment"), built: true },
    { may: requests, built: true },
  ],
  // Issue parts (Parts rule 3) or mark the parts kitted check (DESIGN.md Phone tabs by permission).
  stock: [
    {
      may: (w) =>
        !w.guest &&
        (any(w, "markPartsKittedCheck") || w.held.includes("Technician")),
      built: true,
    },
  ],
  requests: [
    { may: requests, built: true },
    // The triage list.
    { may: (w) => any(w, "triageRequests"), built: false },
  ],
  // Notifications rule 1: no guest feed, as shipped.
  inbox: [{ may: (w) => !w.guest && hasInbox(w.held), built: true }],
  reports: [{ may: (w) => !w.guest && any(w, "readSiteRecords"), built: true }],
  assets: [{ may: (w) => !w.guest && any(w, "readSiteRecords"), built: true }],
};

const shows = (id: TabId, who: Who) =>
  id === "home" ||
  id === "more" ||
  ways[id].some((way) => way.built && way.may(who));

/** At most `Home`, this many tabs, then `More`. */
const barRoom = 3;

export interface TabLayout {
  /** The bar's items in order; empty when only `Home` and `More` are permitted. */
  bar: readonly TabId[];
  /** `More`'s tab rows: the overflow in the fixed order, `Inbox` first. */
  more: readonly TabId[];
}

export function tabLayout(who: Who): TabLayout {
  const permitted = tabOrder.filter(
    (id) => id !== "home" && id !== "more" && shows(id, who),
  );
  if (permitted.length === 0) return { bar: [], more: [] };
  const overflow = permitted.slice(barRoom);
  return {
    bar: ["home", ...permitted.slice(0, barRoom), "more"],
    more: [
      ...overflow.filter((id) => id === "inbox"),
      ...overflow.filter((id) => id !== "inbox"),
    ],
  };
}

/** Whether a tab is on the bar or in `More` for this layout. */
export const reaches = (layout: TabLayout, id: TabId) =>
  id === "home" || layout.bar.includes(id) || layout.more.includes(id);

/** The tab to stay on after the layout changes (a site switch): `Home` when it went. */
export const tabAfterChange = (tab: TabId, layout: TabLayout): TabId =>
  reaches(layout, tab) ? tab : "home";

/** The bar item drawn as current: a tab opened from `More` keeps `More` lit. */
export const barSelection = (tab: TabId, layout: TabLayout): TabId =>
  layout.bar.includes(tab) ? tab : "more";

export const defaultTab: TabId = "home";

/** The Inbox's one badge (#409): crimson for items to review, else neutral. */
export interface TabBadge {
  count: number;
  tone: "crimson" | "neutral";
}

/** Where the Inbox badge sits: on `Inbox`, or on `More` while `Inbox` is in it. */
export function tabBadges(
  layout: TabLayout,
  inbox: TabBadge | null,
): Partial<Record<TabId, TabBadge>> {
  if (!inbox) return {};
  if (layout.bar.includes("inbox")) return { inbox };
  return layout.more.includes("inbox") ? { more: inbox } : {};
}

/** A bar item's accessible name: its label, and for `More` the badge it carries. */
export function tabName(id: TabId, badge: TabBadge | undefined): string {
  if (id !== "more" || !badge) return tabLabels[id];
  return badge.tone === "crimson"
    ? moreBadge.needReview(badge.count)
    : moreBadge.unread(badge.count);
}

/** Every add action, in the add sheet's order (DESIGN.md, *Add*). */
export const addOrder = ["work-order", "request", "flag", "asset"] as const;
export type AddAction = (typeof addOrder)[number];

const adds: Record<AddAction, (who: Who) => boolean> = {
  // A Planner plans; a Technician starts on-the-spot work (WO rule 4).
  "work-order": (w) =>
    any(w, "planWorkOrders") || (!w.guest && w.held.includes("Technician")),
  request: requests,
  flag: (w) => !w.guest && any(w, "flagEquipment"),
  asset: (w) => !w.guest && any(w, "editAssetsAndLocations"),
};

/** The add actions these roles may take, in the sheet's order. */
export const addActions = (who: Who): readonly AddAction[] =>
  addOrder.filter((action) => adds[action](who));

/**
 * What `+` (iOS) or the FAB (Android) is: nothing without an add action;
 * `Request` when that is the only one (the round `+` named `Request` on iOS,
 * the extended FAB `Request` on Android); the one action itself; or the add
 * sheet.
 */
export type AddButton =
  | { kind: "none" }
  | { kind: "request" }
  | { kind: "one"; action: AddAction }
  | { kind: "sheet"; actions: readonly AddAction[] };

export function addButton(actions: readonly AddAction[]): AddButton {
  const [only] = actions;
  if (only === undefined) return { kind: "none" };
  if (actions.length > 1) return { kind: "sheet", actions };
  return only === "request"
    ? { kind: "request" }
    : { kind: "one", action: only };
}

/**
 * Where flagging equipment is a role's main action on Assets, when it can't
 * add there (#98, rule 9).
 */
const flagWhereNoAdd: Partial<Record<TabId, Action>> = {
  assets: "flagEquipment",
};

/** The one primary a tab's floating slot holds for these roles. */
export type PrimaryAction = "add" | "flag";

export function primaryAction(
  id: TabId,
  held: readonly Role[],
): PrimaryAction | null {
  if (mayAdd(id, held)) return "add";
  const needs = flagWhereNoAdd[id];
  return needs && held.some((r) => can(r, needs)) ? "flag" : null;
}

/** Assets' and Stock's own `+`: who may add there. */
const addOn: Partial<Record<TabId, Action>> = {
  assets: "editAssetsAndLocations",
  stock: "editParts",
};

/** Any role held at the site that allows the tab's add combines (Foundation rule 10). */
export function mayAdd(id: TabId, held: readonly Role[]): boolean {
  const needs = addOn[id];
  return needs !== undefined && held.some((r) => can(r, needs));
}
