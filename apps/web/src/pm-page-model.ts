import {
  type PmComplianceCycle,
  type PmCoverageTab,
  type PmDueTab,
  type PmGapReason,
  type PmMarkKind,
  pmComplianceCycleId,
  pmPageText,
} from "@hum/session";
import type { IconId } from "./shell-model.ts";

/** The PM compliance page as a person left it (#1709). */

export const PM_MORE = ["how", "cycles", "crew", "asset", "off"] as const;
export type PmMore = (typeof PM_MORE)[number];

export interface PmPage {
  query: string;
  machines: { tab: PmCoverageTab; all: boolean };
  due: {
    tab: PmDueTab;
    view: "date" | "week";
    oldestFirst: boolean;
    all: boolean;
  };
  more: PmMore | null;
  /** The work needing attention, from the page's `More`. */
  attention: boolean;
}

export const openingPmPage: PmPage = {
  query: "",
  machines: { tab: "gap", all: false },
  due: { tab: "missed", view: "date", oldestFirst: false, all: false },
  more: null,
  attention: false,
};

/** Rows a list starts with; the rest wait for `Show all`. */
export const PM_PAGE_ROWS = 25;

export const pmFirstRows = <T>(rows: readonly T[], all: boolean): T[] =>
  all ? [...rows] : rows.slice(0, PM_PAGE_ROWS);

export type PmJump = "missed" | "gaps";

/** `Show the N`: every row behind that number, whatever was open before. */
export function pmPageShowing(page: PmPage, to: PmJump): PmPage {
  return to === "gaps"
    ? { ...page, query: "", machines: { tab: "gap", all: true } }
    : {
        ...page,
        query: "",
        due: { ...page.due, tab: "missed", view: "date", all: true },
      };
}

export const pmMarkIcons: Record<PmMarkKind, IconId> = {
  on_time: "check-circle",
  early: "timer",
  late_done: "clock",
  still_open: "late-open",
  overdue: "warning",
  skipped: "close",
  paused: "pause",
  switched_off: "power",
};

export const pmGapIcons: Record<PmGapReason, IconId> = {
  paused: "pause",
  import: "download",
  switched_off: "power",
  type_default: "power",
  ended: "archive",
  none: "minus",
};

/** The control that opens one cycle, its `data-opens`. */
export const pmCycleKey = (cycle: PmComplianceCycle): string =>
  `cycle/${pmComplianceCycleId(cycle)}`;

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
