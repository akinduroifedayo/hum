import type {
  FirstWeekStep,
  FirstWeekStepState,
  FirstWeekSuggestion,
} from "@hum/session";
import type { TabId } from "../shell/tabs.ts";
import type { ListChoice } from "../work-orders/list.ts";

/** The page of all six steps, and where it was opened. */
export interface FirstWeekPlace {
  siteId: string;
  from: TabId;
  /** A step's own tab is up instead. Going back to `from` brings it back. */
  away: boolean;
  /** The step whose tab was opened, to come back to. */
  step: FirstWeekStep | null;
}

/**
 * A visit to Work for its complete work orders, or for what `choice` names.
 * Each press makes a new one.
 */
export interface ReadyWork {
  siteId: string;
  choice?: ListChoice;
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

/** Opens a record the suggestion counted, where this phone holds it. */
export function openSource(
  { kind, id, code }: FirstWeekSuggestion["sources"][number],
  phone: {
    holdsAsset: (id: string) => boolean;
    holdsPm: (id: string) => boolean;
    asset: (id: string) => void;
    pm: (id: string) => void;
    missing: (code: string) => void;
  },
): void {
  const [holds, open] =
    kind === "pm" ? [phone.holdsPm, phone.pm] : [phone.holdsAsset, phone.asset];
  if (holds(id)) open(id);
  else phone.missing(code);
}
