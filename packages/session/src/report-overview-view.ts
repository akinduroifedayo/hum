import { isObject } from "./parse.ts";
import { DEFAULT_OVERVIEW_PERIOD } from "./report-overview-dates.ts";
import { parseReportPeriod, type ReportPeriod } from "./report-period.ts";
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

/** A person's layout and dates for the Reports overview. An empty title shows the default one. */
export interface ReportOverviewSettings {
  readonly title: string;
  readonly style: ReportOverviewStyle;
  readonly height: ReportOverviewHeight;
  readonly compare: boolean;
  readonly limit: boolean;
  readonly by: ReportOverviewBreakdown;
  /** The dates the person last chose, as they chose them: rolling, to date or fixed. */
  readonly period: ReportPeriod;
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
  period: DEFAULT_OVERVIEW_PERIOD,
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

function savedPeriod(value: unknown): ReportPeriod {
  try {
    return parseReportPeriod(value);
  } catch {
    throw new SavedViewProblem("settings");
  }
}

export function parseReportOverviewSettings(
  value: unknown,
): ReportOverviewSettings {
  // Layouts saved before the overview kept dates have none.
  const given = exactly(
    isObject(value) && !("period" in value)
      ? { ...value, period: DEFAULT_OVERVIEW_PERIOD }
      : value,
    ["title", "style", "height", "compare", "limit", "by", "period"],
    "settings",
  );
  return {
    title: titleOf(given.title),
    style: oneOf(given.style, reportOverviewStyles, "settings"),
    height: oneOf(given.height, reportOverviewHeights, "settings"),
    compare: switchOf(given.compare),
    limit: switchOf(given.limit),
    by: oneOf(given.by, reportOverviewBreakdowns, "settings"),
    period: savedPeriod(given.period),
  };
}

/**
 * The settings as every Hum has sent and stored them, and the period beside
 * them. A Hum or an open tab from before the period reads `settings` by its own
 * exact list, so the period never goes inside.
 */
export function splitReportOverviewSettings({
  period,
  ...layout
}: ReportOverviewSettings) {
  return { layout, period };
}

function withPeriod(view: unknown): unknown {
  if (!isObject(view) || !("period" in view)) return view;
  const { period, settings, ...rest } = view;
  return {
    ...rest,
    settings: isObject(settings) ? { ...settings, period } : settings,
  };
}

/** A view without a period, from a Hum before it, opens on the default one. */
export const parseSavedReportOverviewView = (
  value: unknown,
): SavedReportOverviewView =>
  parseSavedView(withPeriod(value), parseReportOverviewSettings);

export const parseSavedReportOverviewViews = (
  body: unknown,
): SavedReportOverviewView[] =>
  parseSavedViews(
    isObject(body) && Array.isArray(body.views)
      ? { ...body, views: body.views.map(withPeriod) }
      : body,
    parseReportOverviewSettings,
  );

/** The period a save sends as text; without one, the saved period stays. */
export function parseSentPeriod(sent: string | undefined): ReportPeriod | null {
  if (sent === undefined) return null;
  try {
    return parseReportPeriod(JSON.parse(sent));
  } catch {
    throw new SavedViewProblem("settings");
  }
}

export const parseSaveReportOverviewView = (
  body: unknown,
): SaveReportOverviewView => parseSaveView(body, parseReportOverviewSettings);
