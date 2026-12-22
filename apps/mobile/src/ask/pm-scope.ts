import { t } from "@hum/i18n/mobile";
import {
  type BacklogFilters,
  openingBacklogView,
  type PmComplianceFilters,
  pmComplianceFilterFields,
} from "@hum/session";
import { filterFieldText } from "../pm-compliance/copy.ts";

/** The PM report's filters that Backlog jobs share: a named asset or location. */
export const askPmFilters = ({
  asset,
  location,
}: PmComplianceFilters): BacklogFilters => ({
  ...openingBacklogView.filters,
  asset,
  location: location === "none" ? null : location,
});

/** What Ask Hum covers from the PM report, naming each filter it can't use. */
export function askPmNote(filters: PmComplianceFilters): string {
  const used = askPmFilters(filters);
  const unused = pmComplianceFilterFields.filter(
    (field) =>
      filters[field] !== null &&
      !((field === "asset" || field === "location") && used[field] !== null),
  );
  return [
    t("mobile.ask.pmScope"),
    ...(unused.length > 0
      ? [
          t("mobile.ask.pmUnused", {
            filters: unused
              .map((field) => filterFieldText(field).label)
              .join(", "),
          }),
        ]
      : []),
  ].join(" ");
}
