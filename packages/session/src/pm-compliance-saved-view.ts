import { isObject, isUuid } from "./parse.ts";
import { PM_COMPLIANCE_DAYS } from "./pm-compliance.ts";
import {
  type PmComplianceAnswer,
  type PmComplianceRange,
  pmComplianceQuery,
} from "./pm-compliance-view.ts";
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
import { isDay } from "./schedule.ts";

export const pmComplianceFilterFields = [
  "crew",
  "asset",
  "location",
  "plan",
] as const;
export type PmComplianceFilterField = (typeof pmComplianceFilterFields)[number];

/** The chosen id per field; `none` keeps cycles with no crew or no location. */
export type PmComplianceFilters = Readonly<
  Record<PmComplianceFilterField, string | null>
>;

export const pmCompliancePresentations = [
  "headline",
  "timeline",
  "comparison",
] as const;
export type PmCompliancePresentation =
  (typeof pmCompliancePresentations)[number];

export interface PmComplianceViewSettings {
  /** As chosen: `days` ends on the site's today at every read. */
  readonly range: PmComplianceRange;
  readonly filters: PmComplianceFilters;
  readonly presentation: PmCompliancePresentation;
}

export const openingPmComplianceView: PmComplianceViewSettings = {
  range: { kind: "days", days: 30 },
  filters: { crew: null, asset: null, location: null, plan: null },
  presentation: "headline",
};

/** What the report opens with. A part with nothing to draw gives way to the headline. */
export function pmComplianceLead(
  presentation: PmCompliancePresentation,
  value: Pick<PmComplianceAnswer, "site" | "periods" | "comparison">,
): PmCompliancePresentation {
  switch (presentation) {
    case "timeline":
      return value.periods?.length && value.site.due > 0
        ? "timeline"
        : "headline";
    case "comparison":
      return value.comparison ? "comparison" : "headline";
    case "headline":
      return "headline";
  }
}

export type SavedPmComplianceView = SavedView<PmComplianceViewSettings>;
export type SavePmComplianceView = SaveView<PmComplianceViewSettings>;

function rangeOf(value: unknown): PmComplianceRange {
  if (isObject(value) && value.kind === "days") {
    const { days } = exactly(value, ["kind", "days"], "range");
    return { kind: "days", days: oneOf(days, PM_COMPLIANCE_DAYS, "range") };
  }
  const { kind, from, to } = exactly(value, ["kind", "from", "to"], "range");
  if (kind !== "dates" || !isDay(from) || !isDay(to) || from > to)
    throw new SavedViewProblem("range");
  return { kind, from, to };
}

function filterOf(
  field: PmComplianceFilterField,
  value: unknown,
): string | null {
  if (value === null) return null;
  if (value === "none" && (field === "crew" || field === "location"))
    return value;
  if (!isUuid(value)) throw new SavedViewProblem("filters");
  return value.toLowerCase();
}

function filtersOf(value: unknown): PmComplianceFilters {
  const given = exactly(value, pmComplianceFilterFields, "filters");
  return {
    crew: filterOf("crew", given.crew),
    asset: filterOf("asset", given.asset),
    location: filterOf("location", given.location),
    plan: filterOf("plan", given.plan),
  };
}

export function parsePmComplianceViewSettings(
  value: unknown,
): PmComplianceViewSettings {
  const given = exactly(
    value,
    ["range", "filters", "presentation"],
    "settings",
  );
  return {
    range: rangeOf(given.range),
    filters: filtersOf(given.filters),
    presentation: oneOf(
      given.presentation,
      pmCompliancePresentations,
      "presentation",
    ),
  };
}

export const parseSavePmComplianceView = (
  body: unknown,
): SavePmComplianceView => parseSaveView(body, parsePmComplianceViewSettings);

export const parseSavedPmComplianceView = (
  value: unknown,
): SavedPmComplianceView =>
  parseSavedView(value, parsePmComplianceViewSettings);

export const parseSavedPmComplianceViews = (
  body: unknown,
): SavedPmComplianceView[] =>
  parseSavedViews(body, parsePmComplianceViewSettings);

/** The filters as `GET /pm-compliance` takes them; empty for the whole site. */
export const pmComplianceFiltersQuery = (
  filters: PmComplianceFilters,
): string =>
  pmComplianceFilterFields
    .flatMap((field) =>
      filters[field] === null ? [] : [`${field}=${filters[field]}`],
    )
    .join("&");

export const pmComplianceSummaryQuery = (
  range: PmComplianceRange,
  filters: PmComplianceFilters = openingPmComplianceView.filters,
): string =>
  [
    pmComplianceQuery(range),
    range.kind === "dates" &&
      range.compare &&
      `compare_from=${range.compare.from}&compare_to=${range.compare.to}`,
    pmComplianceFiltersQuery(filters),
  ]
    .filter(Boolean)
    .join("&");
