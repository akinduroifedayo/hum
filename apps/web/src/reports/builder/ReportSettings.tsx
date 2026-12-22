import { t } from "@hum/i18n/web";
import {
  isUnresolvedReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportContent,
  type ReportFilterField,
  reportFilterFields,
} from "@hum/session";
import { Checkbox } from "@/checkbox.tsx";
import { Switch } from "@/switch.tsx";
import {
  exceptFromFilter,
  followSharedDates,
  type ReportEdit,
  setSharedDates,
  setSharedFilter,
} from "./builder-edits.ts";
import { chartName } from "./builder-words.ts";
import { DatesField, OPENING_DATES } from "./DatesField.tsx";
import { inOrder, Section } from "./fields.tsx";
import { FilterField } from "./RecordFilter.tsx";
import type { ReportRecords } from "./report-records.ts";

const takesFilter = ({ measure }: ReportChart, field: ReportFilterField) =>
  (REPORT_MEASURES[measure].filters as readonly string[]).includes(field);

/** What applies to every chart in the report: its dates and its filters. */
export function ReportSettings({
  content,
  edit,
  records,
  timeZone,
  newId,
  disabled,
}: {
  content: ReportContent;
  edit: ReportEdit;
  records: ReportRecords;
  timeZone: string;
  newId: () => string;
  disabled: boolean;
}) {
  const { dates, pages } = content.definition;
  const charts = content.definition.charts.flatMap((chart) =>
    isUnresolvedReportChart(chart) ? [] : [chart],
  );
  const apart =
    dates !== undefined &&
    charts.some((chart) => chart.dates?.kind !== "inherit");
  const fields = reportFilterFields.filter((field) =>
    charts.some((chart) => takesFilter(chart, field)),
  );
  return (
    <div className="rb-panel">
      <Section title={t("web.report-builder.report.dates")} open>
        <Switch
          labelPlacement="start"
          isSelected={dates !== undefined}
          isDisabled={disabled}
          onChange={(on) =>
            edit((now) => setSharedDates(now, on ? OPENING_DATES : null))
          }
        >
          {t("web.report-builder.report.sharedDates")}
        </Switch>
        {dates ? (
          <>
            <DatesField
              value={dates}
              timeZone={timeZone}
              disabled={disabled}
              onChange={(next) => edit((now) => setSharedDates(now, next))}
            />
            {apart ? (
              <button
                type="button"
                className="rb-text-btn"
                disabled={disabled}
                onClick={() => edit(followSharedDates)}
              >
                {t("web.report-builder.report.followDates")}
              </button>
            ) : null}
          </>
        ) : null}
      </Section>
      <Section title={t("web.report-builder.report.filters")} open>
        <p className="hum-field-help">
          {t("web.report-builder.report.filtersHelp")}
        </p>
        {fields.length === 0 ? (
          <p className="rb-note">{t("web.report-builder.report.noFilters")}</p>
        ) : null}
        {fields.map((field) => {
          const filter = pages?.filters.find((each) => each.field === field);
          const takers = charts.filter((chart) => takesFilter(chart, field));
          return (
            <div key={field} className="rb-shared-filter">
              <FilterField
                field={field}
                value={filter?.value ?? null}
                records={records}
                disabled={disabled}
                onChange={(value) =>
                  edit((now) => setSharedFilter(now, field, value, newId))
                }
              />
              {filter ? (
                <fieldset className="rb-group" disabled={disabled}>
                  <legend className="hum-field-help">
                    {t("web.report-builder.report.appliesTo")}
                  </legend>
                  {inOrder(takers).map(({ item: chart, key }) => (
                    <Checkbox
                      key={key}
                      isSelected={!filter.except.includes(chart.id)}
                      isDisabled={disabled}
                      onChange={(on) =>
                        edit((now) =>
                          exceptFromFilter(now, field, chart.id, !on, newId),
                        )
                      }
                    >
                      {chartName(chart)}
                    </Checkbox>
                  ))}
                </fieldset>
              ) : null}
            </div>
          );
        })}
      </Section>
    </div>
  );
}
