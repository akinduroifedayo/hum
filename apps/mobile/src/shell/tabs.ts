import { type Action, can, type Role } from "@hum/session";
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
    built: false,
    message: comingLater.today,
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

export const defaultTab: TabId = "assets";

export function tabById(id: TabId): Tab {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) throw new Error(`Unknown tab ${id}`);
  return tab;
}

export const hasAddButton = (held: readonly Role[]) =>
  tabs.some((t) => mayAdd(t.id, held));

/** Any role held at the site that allows the tab's add combines (Foundation rule 10). */
export function mayAdd(id: TabId, held: readonly Role[]): boolean {
  const tab = tabById(id);
  if (!tab.built || tab.add === null) return false;
  const { needs } = tab.add;
  return held.some((r) => can(r, needs));
}
