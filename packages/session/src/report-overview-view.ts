import {
  exactly,
  oneOf,
  parseSavedView,
  parseSavedViews,
  parseSaveView,
  type SavedView,
  SavedViewProblem,
  type SaveView,
} from "./saved-view.ts";

export const MAX_REPORT_OVERVIEW_TITLE = 48;
export const reportOverviewStyles = ["area", "line", "bars"] as const;
export const reportOverviewHeights = ["standard", "tall"] as const;
export const reportOverviewBreakdowns = [
  "priority",
  "assignee",
  "age",
] as const;

export type ReportOverviewStyle = (typeof reportOverviewStyles)[number];
export type ReportOverviewHeight = (typeof reportOverviewHeights)[number];
export type ReportOverviewBreakdown = (typeof reportOverviewBreakdowns)[number];

/** A person's layout of the Reports overview. An empty title shows the default one. */
export interface ReportOverviewSettings {
  readonly title: string;
  readonly style: ReportOverviewStyle;
  readonly height: ReportOverviewHeight;
  readonly compare: boolean;
  readonly limit: boolean;
  readonly by: ReportOverviewBreakdown;
}

export type SavedReportOverviewView = SavedView<ReportOverviewSettings>;
export type SaveReportOverviewView = SaveView<ReportOverviewSettings>;

/** The name that holds a person's one layout at a site; nobody reads it. */
export const REPORT_OVERVIEW_LAYOUT = "overview";

export const openingReportOverviewSettings: ReportOverviewSettings = {
  title: "",
  style: "area",
  height: "standard",
  compare: true,
  limit: true,
  by: "priority",
};

function titleOf(value: unknown): string {
  const title = typeof value === "string" ? value.trim() : null;
  if (
    title === null ||
    title.length > MAX_REPORT_OVERVIEW_TITLE ||
    /\p{Cc}/u.test(title)
  )
    throw new SavedViewProblem("settings");
  return title;
}

function switchOf(value: unknown): boolean {
  if (typeof value !== "boolean") throw new SavedViewProblem("settings");
  return value;
}

export function parseReportOverviewSettings(
  value: unknown,
): ReportOverviewSettings {
  const given = exactly(
    value,
    ["title", "style", "height", "compare", "limit", "by"],
    "settings",
  );
  return {
    title: titleOf(given.title),
    style: oneOf(given.style, reportOverviewStyles, "settings"),
    height: oneOf(given.height, reportOverviewHeights, "settings"),
    compare: switchOf(given.compare),
    limit: switchOf(given.limit),
    by: oneOf(given.by, reportOverviewBreakdowns, "settings"),
  };
}

export const parseSavedReportOverviewView = (
  value: unknown,
): SavedReportOverviewView =>
  parseSavedView(value, parseReportOverviewSettings);

export const parseSavedReportOverviewViews = (
  body: unknown,
): SavedReportOverviewView[] =>
  parseSavedViews(body, parseReportOverviewSettings);

export const parseSaveReportOverviewView = (
  body: unknown,
): SaveReportOverviewView => parseSaveView(body, parseReportOverviewSettings);
