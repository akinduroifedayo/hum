import { type Action, can, type Role } from "@hum/session";
import { hasInbox } from "../inbox/model.ts";
import { comingLater, tabLabels } from "./copy.ts";

export type TabId = keyof typeof tabLabels;

export type Tab =
  | { id: TabId; label: string; built: false; message: string }
  | {
      id: TabId;
      label: string;
      built: true;
      /** The action a role needs to see `+`; what `+` adds is the tab's own. */
      add: { needs: Action } | null;
    };

export const tabs: readonly Tab[] = [
  {
    id: "today",
    label: tabLabels.today,
    built: true,
    add: { needs: "planWorkOrders" },
  },
  {
    id: "assets",
    label: tabLabels.assets,
    built: true,
    add: { needs: "editAssetsAndLocations" },
  },
  {
    id: "parts",
    label: tabLabels.parts,
    built: false,
    message: comingLater.parts,
  },
  { id: "inbox", label: tabLabels.inbox, built: true, add: null },
];

/** A guest's own account (#176); staff reach theirs from the site sheet. */
const accountTab: Tab = {
  id: "account",
  label: tabLabels.account,
  built: true,
  add: null,
};

export const defaultTab: TabId = "assets";

/** A guest's two destinations (#176): their assigned work, and their account. */
export const guestTabs: readonly Tab[] = [
  ...tabs.filter((t) => t.id === "today"),
  accountTab,
];

/** The tabs these roles see: the Inbox only for those who have one (#259). */
export const tabsFor = (held: readonly Role[]): readonly Tab[] =>
  tabs.filter((t) => t.id !== "inbox" || hasInbox(held));

export function tabById(id: TabId): Tab {
  const tab = [...tabs, accountTab].find((t) => t.id === id);
  if (!tab) throw new Error(`Unknown tab ${id}`);
  return tab;
}

export const hasAddButton = (held: readonly Role[]) =>
  tabs.some((t) => mayAdd(t.id, held));

/**
 * Where flagging equipment is a role's main action on a tab, when it can't
 * add there (#98, rule 9). Once work orders exist a Technician's main action
 * on these screens becomes work, and flagging moves into the `+` menu: change
 * this table, not the button.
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

/** Whether any tab gives these roles a floating primary, so the bar makes room. */
export const hasPrimarySlot = (held: readonly Role[]) =>
  tabs.some((t) => primaryAction(t.id, held) !== null);

/** Any role held at the site that allows the tab's add combines (Foundation rule 10). */
export function mayAdd(id: TabId, held: readonly Role[]): boolean {
  const tab = tabById(id);
  if (!tab.built || tab.add === null) return false;
  const { needs } = tab.add;
  return held.some((r) => can(r, needs));
}
