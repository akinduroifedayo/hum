import type { FirstWeekStep } from "@hum/session";
import type { TabId } from "../shell/tabs.ts";

/** The page of all six steps, and where it was opened. */
export interface FirstWeekPlace {
  siteId: string;
  from: TabId;
  /** A step's own tab is up instead. Going back to `from` brings it back. */
  away: boolean;
}

export const afterTab = (
  was: FirstWeekPlace | null,
  to: TabId,
): FirstWeekPlace | null =>
  was?.away ? { ...was, away: to !== was.from } : null;

/** Opens the screen where a step is done. */
export function openStep(
  step: FirstWeekStep,
  screens: {
    addAsset: () => void;
    printLabels: () => void;
    people: () => void;
    pms: () => void;
    tab: (id: TabId) => void;
  },
): void {
  switch (step) {
    case "data":
      screens.addAsset();
      break;
    case "labels":
      screens.printLabels();
      break;
    case "people":
      screens.people();
      break;
    case "pms":
      screens.pms();
      break;
    case "close":
      screens.tab("work");
      break;
    case "report":
      screens.tab("reports");
      break;
  }
}
