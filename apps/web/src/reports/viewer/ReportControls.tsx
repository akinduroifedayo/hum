import { t } from "@hum/i18n/web";
import {
  filterReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportFilterField,
} from "@hum/session";
import { datesOf, setChartDates } from "../builder/builder-edits.ts";
import { DatesField } from "../builder/DatesField.tsx";
import { FilterField } from "../builder/RecordFilter.tsx";
import { useReportRecords } from "../builder/report-records.ts";
import {
  type OpenViewer,
  type ReportViewer,
  viewerChanges,
} from "./report-viewer.ts";

const fieldsOf = ({ measure }: ReportChart): readonly ReportFilterField[] =>
  REPORT_MEASURES[measure].filters;

/** The one value every chart with this filter has, else null. */
function sharedValue(
  charts: readonly ReportChart[],
  field: ReportFilterField,
): string | null {
  const values = charts
    .filter((chart) => fieldsOf(chart).includes(field))
    .map((chart) => new Map(Object.entries(chart.filters)).get(field) ?? null);
  const [first = null] = values;
  return values.every((value) => value === first) ? first : null;
}

/** The report's period and filters, for this reader only. */
export function ReportControls({
  site,
  state,
  viewer,
  timeZone,
  disabled,
}: {
  site: string;
  state: OpenViewer;
  viewer: ReportViewer;
  timeZone: string;
  disabled: boolean;
}) {
  const records = useReportRecords(site);
  const { charts, dates } = state.definition;
  const shared = dates ?? null;
  const fields = [...new Set(charts.flatMap(fieldsOf))];
  const period = charts
    .map((chart) => datesOf(chart, shared))
    .find((each) => each !== null);
  return (
    <section
      className="rvw-controls wash-card"
      aria-label={t("web.report-viewer.filters")}
    >
      <div className="rvw-fields">
        {period ? (
          <DatesField
            value={period}
            timeZone={timeZone}
            disabled={disabled}
            onChange={(next) =>
              void viewer.change((chart) =>
                datesOf(chart, shared)
                  ? setChartDates(chart, next, shared)
                  : null,
              )
            }
          />
        ) : null}
        {fields.map((field) => (
          <FilterField
            key={field}
            field={field}
            value={sharedValue(charts, field)}
            records={records}
            disabled={disabled}
            onChange={(value) =>
              void viewer.change((chart) =>
                fieldsOf(chart).includes(field)
                  ? filterReportChart(chart, { [field]: value })
                  : null,
              )
            }
          />
        ))}
      </div>
      {JSON.stringify(state.opened) ===
      JSON.stringify(state.definition) ? null : (
        <div className="rvw-row">
          {viewerChanges(state) ? (
            <p className="pmc-note">{t("web.report-viewer.ownChanges")}</p>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={disabled}
            onClick={() => void viewer.clearChanges()}
          >
            {t("web.report-viewer.clearChanges")}
          </button>
        </div>
      )}
    </section>
  );
}
