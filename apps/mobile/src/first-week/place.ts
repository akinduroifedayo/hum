import type { FirstWeekStep, FirstWeekStepState } from "@hum/session";
import type { TabId } from "../shell/tabs.ts";

/** The page of all six steps, and where it was opened. */
export interface FirstWeekPlace {
  siteId: string;
  from: TabId;
  /** A step's own tab is up instead. Going back to `from` brings it back. */
  away: boolean;
  /** The step whose tab was opened, to come back to. */
  step: FirstWeekStep | null;
}

/** A visit to Work for its complete work orders. Each press makes a new one. */
export interface ReadyWork {
  siteId: string;
}

export const afterTab = (
  was: FirstWeekPlace | null,
  to: TabId,
): FirstWeekPlace | null =>
  was?.away ? { ...was, away: to !== was.from } : null;

export function openStep(
  step: FirstWeekStepState,
  screens: {
    addAsset: () => void;
    printLabels: () => void;
    people: () => void;
    pms: () => void;
    tab: (id: TabId) => void;
    /** Work, with only its complete work orders. */
    ready: () => void;
  },
): void {
  switch (step.step) {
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
      if (step.known && step.counts.complete > 0) screens.ready();
      else screens.tab("work");
      break;
    case "report":
      screens.tab("reports");
      break;
  }
}
