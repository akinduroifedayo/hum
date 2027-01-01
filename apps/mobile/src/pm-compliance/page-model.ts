import {
  type CriticalityLevel,
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilters,
  type PmCompliancePresentation,
  type PmComplianceViewSettings,
  type PmCoverageMachine,
  type PmCoverageTab,
  type PmDueFacts,
  type PmDueTab,
  type PmGapReason,
  type PmMarkKind,
  pmCoverageGroups,
  pmDueFacts,
  pmPageText,
} from "@hum/session";
import type { IconName } from "../shell/icons";
import {
  type LoadStatus,
  type PmComplianceScope,
  pickFrom,
  type RangePick,
  wholeSiteFilters,
} from "./model.ts";
import type { Slot } from "./store.ts";

/** The PM compliance page on a phone, as a person left it (#1709). */

export const PM_MORE = ["how", "cycles", "crew", "asset", "off"] as const;
export type PmMore = (typeof PM_MORE)[number];

export type PmLevel = CriticalityLevel | "none";

export interface PhonePmPage {
  query: string;
  machines: {
    tab: PmCoverageTab;
    all: boolean;
    /** The groups opened; null until one is pressed, when the first is open. */
    open: readonly PmLevel[] | null;
  };
  due: {
    tab: PmDueTab;
    view: "date" | "week";
    all: boolean;
    /** Steps of weeks before the latest. */
    back: number;
  };
}

export const openingPhonePmPage: PhonePmPage = {
  query: "",
  machines: { tab: "gap", all: false, open: null },
  due: { tab: "missed", view: "date", all: false, back: 0 },
};

/** Rows a list starts with; the rest wait for `Show all`. */
export const PM_PAGE_ROWS = 25;

export const pmFirstRows = <T>(rows: readonly T[], all: boolean): T[] =>
  all ? [...rows] : rows.slice(0, PM_PAGE_ROWS);

export const pmLevelKey = (level: CriticalityLevel | null): PmLevel =>
  level ?? "none";

const EVERY_LEVEL: readonly PmLevel[] = ["A", "B", "C", "D", "none"];

export type PmJump = "missed" | "gaps";

/** `Show the N`: every row behind that number, whatever was open before. */
export function pmPageShowing(page: PhonePmPage, to: PmJump): PhonePmPage {
  return to === "gaps"
    ? {
        ...page,
        query: "",
        machines: { tab: "gap", all: true, open: EVERY_LEVEL },
      }
    : {
        ...page,
        query: "",
        due: { tab: "missed", view: "date", all: true, back: 0 },
      };
}

export const pmFold = (
  open: readonly PmLevel[],
  level: PmLevel,
): readonly PmLevel[] =>
  open.includes(level) ? open.filter((of) => of !== level) : [...open, level];

export const pmSearching = ({ query }: Pick<PhonePmPage, "query">) =>
  query.trim() !== "";

/**
 * The machines under their criticality. A search opens every group, so what it
 * finds is never behind a closed one.
 */
export function pmMachineGroups(
  rows: readonly PmCoverageMachine[],
  page: Pick<PhonePmPage, "query" | "machines">,
) {
  return pmCoverageGroups(rows).map(({ level, rows: found }, at) => {
    const { machines } = page;
    const open =
      pmSearching(page) ||
      (machines.open?.includes(pmLevelKey(level)) ?? at === 0);
    return {
      level,
      count: found.length,
      open,
      rows: open ? pmFirstRows(found, machines.all) : [],
    };
  });
}

export const pmMarkIcons: Record<PmMarkKind, IconName> = {
  on_time: "check",
  early: "timer",
  late_done: "clock",
  still_open: "late-open",
  overdue: "warning",
  skipped: "close",
  paused: "pause",
  switched_off: "power",
};

export const pmGapIcons: Record<PmGapReason, IconName> = {
  paused: "pause",
  import: "download",
  switched_off: "power",
  type_default: "power",
  ended: "archive",
  none: "minus",
};

export const pmMoreIcons: Record<PmMore, IconName> = {
  how: "info",
  cycles: "calendar",
  crew: "people",
  asset: "assets",
  off: "power",
};

export function pmMoreText(more: PmMore): string {
  switch (more) {
    case "how":
      return pmPageText.how();
    case "cycles":
      return pmPageText.cycles();
    case "crew":
      return pmPageText.byCrew();
    case "asset":
      return pmPageText.byAsset();
    case "off":
      return pmPageText.switchedOff();
  }
}

/** Every cycle behind the due work: with no outcome asked for, Hum sends the left-out ones too. */
export const ALL_CYCLES: PmComplianceScope = {
  number: "due",
  group: { kind: "site" },
};

/** How two reads that make one card came back. */
export const bothRead = (one: LoadStatus, other: LoadStatus): LoadStatus =>
  (["gone", "failed", "loading", "idle"] as const).find(
    (status) => one === status || other === status,
  ) ?? "ok";

/**
 * The figures of the due work. The cycles give them all. With no connection
 * and only the summary saved, as `Home` saves it, the split and the rows are
 * not known: `split` stays empty and the card offers no rows.
 */
export function pmPageFacts(
  summary: Slot<PmComplianceAnswer>,
  work: Slot<PmComplianceCyclesAnswer>,
  online: boolean,
): { facts: PmDueFacts; savedAt: number; rows: boolean } | null {
  if (work.saved && (summary.saved || !online))
    return {
      // An older copy of the cycles doesn't say the target.
      facts: pmDueFacts({
        target: summary.saved?.value.site.target ?? null,
        ...work.saved.value,
      }),
      savedAt: work.saved.savedAt,
      rows: true,
    };
  if (online || !summary.saved) return null;
  const {
    target,
    state,
    more_on_time_needed: _,
    ...totals
  } = summary.saved.value.site;
  const missed = totals.due - totals.counts.on_time;
  return {
    facts: {
      totals,
      target,
      state,
      missed,
      split: [],
      tabs: {
        missed,
        on_time: totals.counts.on_time,
        left_out: totals.left_out,
        all: totals.due + totals.left_out,
      },
    },
    savedAt: summary.saved.savedAt,
    rows: false,
  };
}

/** How the page was left for a machine, so Back finds it the same. */
export interface PmPagePlace {
  pick: RangePick;
  filters: PmComplianceFilters;
  presentation: PmCompliancePresentation;
  page: PhonePmPage;
  y: number;
  /** The machine it left for. */
  machine: string;
}

export const openingPmPlace = (
  place: PmPagePlace | null,
  view: PmComplianceViewSettings | null,
): Omit<PmPagePlace, "y" | "machine"> =>
  place ?? {
    pick: pickFrom(view?.range),
    filters: view?.filters ?? wholeSiteFilters,
    presentation: view?.presentation ?? openingPmComplianceView.presentation,
    page: openingPhonePmPage,
  };
