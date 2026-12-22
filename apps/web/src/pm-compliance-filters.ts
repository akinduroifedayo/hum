import { t } from "@hum/i18n/web";
import {
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceFilterField,
  type PmComplianceFilters,
  type PmCompliancePresentation,
  type PmComplianceRange,
  type PmComplianceScope,
  pmComplianceFilterFields,
  pmComplianceFiltersQuery,
  pmComplianceQuery,
  pmComplianceSummaryQuery,
} from "@hum/session";

/** What one set of numbers was asked for. */
export interface PmComplianceAsk {
  range: PmComplianceRange;
  filters: PmComplianceFilters;
}

export interface PmComplianceChoice {
  id: string;
  name: string;
  code?: string | null;
}

export const noPmComplianceFilters = openingPmComplianceView.filters;

export const pmComplianceFiltered = (filters: PmComplianceFilters): boolean =>
  pmComplianceFilterFields.some((field) => filters[field] !== null);

export const pmComplianceAskKey = ({
  range,
  filters,
}: PmComplianceAsk): string => pmComplianceSummaryQuery(range, filters);

/** The cycles behind a number, inside the filters that number was counted with. */
export function pmComplianceCyclesQuery(
  range: PmComplianceRange,
  scope: PmComplianceScope,
  filters: PmComplianceFilters = noPmComplianceFilters,
): string {
  const { kind } = scope.group;
  // A row's own group is already inside the filters, and names the field once.
  const rest = kind === "site" ? filters : { ...filters, [kind]: null };
  return [pmComplianceQuery(range, scope), pmComplianceFiltersQuery(rest)]
    .filter(Boolean)
    .join("&");
}

type Choices = Record<PmComplianceFilterField, PmComplianceChoice[]>;

/**
 * What each filter can pick: only what the report already shows this person.
 * A saved choice missing from it stays visible without a name.
 */
export function pmComplianceFilterChoices(
  value: Pick<
    PmComplianceAnswer,
    "crews" | "assets" | "locations" | "plans"
  > | null,
  filters: PmComplianceFilters,
): Choices {
  const found: Choices = {
    crew: (value?.crews ?? []).map(
      ({ crew }) => crew ?? { id: "none", name: t("web.pm-compliance.noCrew") },
    ),
    asset: (value?.assets ?? []).map(({ asset: { id, name, code } }) => ({
      id,
      name,
      code,
    })),
    location: (value?.locations ?? []).map(({ location }) =>
      location
        ? { id: location.id, name: location.name, code: location.code ?? null }
        : { id: "none", name: t("web.pm-compliance.noLocation") },
    ),
    plan: (value?.plans ?? []).map(({ plan: { id, name, number } }) => ({
      id,
      name,
      code: number,
    })),
  };
  const of = (field: PmComplianceFilterField): PmComplianceChoice[] => {
    const listed = found[field].sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
    const chosen = filters[field];
    return chosen === null || listed.some(({ id }) => id === chosen)
      ? listed
      : [
          ...listed,
          {
            id: chosen,
            name: value
              ? t("web.pm-compliance.filter.gone")
              : t("web.pm-compliance.loading"),
          },
        ];
  };
  return {
    crew: of("crew"),
    asset: of("asset"),
    location: of("location"),
    plan: of("plan"),
  };
}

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
