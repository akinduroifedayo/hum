import { type Action, can, type Role } from "@hum/session";
import { comingLater, tabLabels } from "./copy.ts";

export type TabId = keyof typeof tabLabels;

export type Tab =
  | { id: TabId; label: string; built: false; message: string }
  | {
      id: TabId;
      label: string;
      built: true;
      add: { needs: Action; message: string } | null;
    };

export const tabs: readonly Tab[] = [
  {
    id: "today",
    label: tabLabels.today,
    built: false,
    message: comingLater.today,
  },
  {
    id: "assets",
    label: tabLabels.assets,
    built: true,
    add: { needs: "editAssetsAndLocations", message: comingLater.add },
  },
  {
    id: "parts",
    label: tabLabels.parts,
    built: false,
    message: comingLater.parts,
  },
  { id: "inbox", label: tabLabels.inbox, built: true, add: null },
];

export const defaultTab: TabId = "assets";

export function tabById(id: TabId): Tab {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) throw new Error(`Unknown tab ${id}`);
  return tab;
}

export const hasAddButton = (role: Role) =>
  tabs.some((t) => addButton(t.id, role) !== null);

export function addButton(id: TabId, role: Role): { message: string } | null {
  const tab = tabById(id);
  if (!tab.built || !tab.add || !can(role, tab.add.needs)) return null;
  return { message: tab.add.message };
}
