import { t } from "@hum/i18n/web";
import {
  type PmComplianceFilterField,
  pmComplianceFilterFields,
  pmCompliancePresentations,
} from "@hum/session";
import { useRef } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmCompliancePresentationText } from "../pm-compliance-copy.ts";
import { onChoice } from "../segments.ts";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import type { PmCompliance } from "./usePmCompliance.ts";
import "../pm-compliance.css";

function fieldText(field: PmComplianceFilterField) {
  switch (field) {
    case "crew":
      return {
        label: t("web.pm-compliance.col.crew"),
        all: t("web.pm-compliance.filter.allCrews"),
      };
    case "asset":
      return {
        label: t("web.pm-compliance.col.asset"),
        all: t("web.pm-compliance.filter.allAssets"),
      };
    case "location":
      return {
        label: t("web.pm-compliance.col.location"),
        all: t("web.pm-compliance.filter.allLocations"),
      };
    case "plan":
      return {
        label: t("web.pm-compliance.col.pm"),
        all: t("web.pm-compliance.filter.allPms"),
      };
  }
}

/** Which part of the site the report counts, and which part of it comes first. */
export function PmComplianceControls({
  pmc,
}: {
  pmc: Pick<
    PmCompliance,
    | "online"
    | "settings"
    | "filtered"
    | "report"
    | "choices"
    | "filterResets"
    | "filterBy"
    | "clearFilters"
    | "present"
  >;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { filters, presentation } = pmc.settings;
  return (
    <section className="pmc-filters">
      <h2 className="sr-only" tabIndex={-1} ref={heading}>
        {t("web.pm-compliance.filter.title")}
      </h2>
      {pmComplianceFilterFields.map((field) => {
        const { label, all } = fieldText(field);
        const options = pmc.choices[field];
        return (
          <RecordPicker
            key={`${field}:${pmc.filterResets}`}
            label={label}
            placeholder={all}
            disabled={!pmc.online || (!pmc.report && options.length === 0)}
            options={options}
            value={filters[field]}
            onChange={(id) => pmc.filterBy(field, id)}
          />
        );
      })}
      <SegmentedControl
        aria-label={t("web.pm-compliance.showFirst")}
        selectedKeys={[presentation]}
        onSelectionChange={onChoice(pmc.present)}
      >
        {pmCompliancePresentations.map((as) => (
          <SegmentedControlItem key={as} id={as} fitLabel>
            {pmCompliancePresentationText(as)}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {pmc.filtered ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!pmc.online}
          onClick={() => {
            heading.current?.focus({ preventScroll: true });
            pmc.clearFilters();
          }}
        >
          {t("web.pm-compliance.filter.clear")}
        </button>
      ) : null}
      {pmc.filtered ? (
        <p className="pmc-note">{t("web.pm-compliance.filter.recovery")}</p>
      ) : null}
    </section>
  );
}
