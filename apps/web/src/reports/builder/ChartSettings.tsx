import { t } from "@hum/i18n/web";
import {
  filterReportChart,
  groupReportChart,
  isReportBacklogChart,
  MAX_REPORT_NAME,
  REPORT_MEASURES,
  type ReportChart,
  type ReportContent,
  type ReportFilterField,
  type ReportGroup,
  type ReportMeasure,
  type ReportRecordField,
  reportMeasureLabel,
} from "@hum/session";
import type { ReactNode } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Switch } from "@/switch.tsx";
import { Icon } from "../../shell/Icon.tsx";
import {
  type BuilderView,
  blockOf,
  changeMeasure,
  compareChart,
  datesOf,
  type ReportEdit,
  remakeChart,
  resizeBlock,
  type SharedDates,
  setChartDates,
  showChartAs,
  viewChoices,
  viewOf,
} from "./builder-edits.ts";
import {
  columnText,
  fieldText,
  periodText,
  type ReportColumn,
  viewChoiceText,
  viewText,
} from "./builder-words.ts";
import { DatesField, OPENING_DATES } from "./DatesField.tsx";
import { SegmentField, SelectField, TextField } from "./fields.tsx";
import { FilterField } from "./RecordFilter.tsx";
import type { ReportRecords } from "./report-records.ts";

export interface ChartFieldProps {
  chart: ReportChart;
  disabled: boolean;
  /** Changes this chart as it stands now; null leaves it. */
  onChart: (change: (chart: ReportChart) => ReportChart | null) => void;
}

export function ChartTitleField({ chart, disabled, onChart }: ChartFieldProps) {
  return (
    <TextField
      label={t("web.report-builder.chart.title")}
      value={chart.title ?? ""}
      placeholder={reportMeasureLabel(chart.measure)}
      maxLength={MAX_REPORT_NAME}
      disabled={disabled}
      onCommit={(title) =>
        onChart((now) => remakeChart(now, { title: title || null }))
      }
    />
  );
}

const measures = Object.keys(REPORT_MEASURES) as ReportMeasure[];

export function MeasureField({ chart, disabled, onChart }: ChartFieldProps) {
  return (
    <SelectField
      label={t("web.report-builder.chart.measure")}
      value={chart.measure}
      disabled={disabled}
      choices={measures.map((measure) => ({
        value: measure,
        label: reportMeasureLabel(measure),
      }))}
      onChange={(measure) => onChart((now) => changeMeasure(now, measure))}
    />
  );
}

export function ViewField({ chart, disabled, onChart }: ChartFieldProps) {
  return (
    <SelectField<BuilderView>
      label={t("web.report-builder.chart.type")}
      value={viewOf(chart)}
      disabled={disabled}
      choices={viewChoices(chart).map((choice) => ({
        value: choice.view,
        label: viewChoiceText(choice),
        disabled: choice.problem !== null,
      }))}
      onChange={(view) => onChart((now) => showChartAs(now, view))}
    />
  );
}

const QUICK_VIEWS: readonly BuilderView[] = [
  "area",
  "line",
  "bar",
  "headline",
  "table",
];

/** The few types a person switches between most, or every type when it shows another. */
export function QuickViewField(props: ChartFieldProps) {
  const { chart, disabled, onChart } = props;
  const open = new Set(
    viewChoices(chart).flatMap(({ view, problem }) => (problem ? [] : [view])),
  );
  const quick = QUICK_VIEWS.filter((view) => open.has(view)).slice(0, 3);
  const now = viewOf(chart);
  if (quick.length < 2 || !quick.includes(now)) return <ViewField {...props} />;
  return (
    <SegmentField<BuilderView>
      label={t("web.report-builder.chart.type")}
      value={now}
      disabled={disabled}
      choices={quick.map((view) => ({ value: view, label: viewText(view) }))}
      onChange={(view) => onChart((each) => showChartAs(each, view))}
    />
  );
}

const NO_GROUP = "none";

export function GroupField({ chart, disabled, onChart }: ChartFieldProps) {
  const groups: readonly ReportGroup[] = REPORT_MEASURES[chart.measure].groups;
  return (
    <SelectField<ReportGroup | typeof NO_GROUP>
      label={t("web.report-builder.chart.group")}
      value={chart.group ?? NO_GROUP}
      disabled={disabled}
      choices={[
        { value: NO_GROUP, label: t("web.report-builder.chart.noGroup") },
        ...groups.map((group) => ({ value: group, label: fieldText(group) })),
      ]}
      onChange={(group) =>
        onChart((now) =>
          groupReportChart(now, group === NO_GROUP ? null : group),
        )
      }
    />
  );
}

const STANDARD_ROWS = 4;
const TALL_ROWS = 6;

export function HeightField({
  content,
  chart,
  disabled,
  edit,
  newId,
}: {
  content: ReportContent;
  chart: string;
  disabled: boolean;
  edit: ReportEdit;
  newId: () => string;
}) {
  const size = blockOf(content, chart)?.size;
  const tall = (size?.rows ?? STANDARD_ROWS) > STANDARD_ROWS;
  return (
    <SegmentField
      label={t("web.report-builder.chart.height")}
      value={tall ? "tall" : "standard"}
      disabled={disabled}
      choices={[
        {
          value: "standard",
          label: t("web.report-builder.chart.height.standard"),
        },
        { value: "tall", label: t("web.report-builder.chart.height.tall") },
      ]}
      onChange={(height) =>
        edit((now) =>
          resizeBlock(
            now,
            chart,
            {
              columns: blockOf(now, chart)?.size.columns ?? 6,
              rows: height === "tall" ? TALL_ROWS : STANDARD_ROWS,
            },
            newId,
          ),
        )
      }
    />
  );
}

export function CompareSwitch({
  chart,
  shared,
  disabled,
  onChart,
}: ChartFieldProps & { shared: SharedDates | null }) {
  const dates = datesOf(chart, shared);
  return (
    <div>
      <Switch
        labelPlacement="start"
        isSelected={!!dates && dates.comparison.kind !== "none"}
        isDisabled={disabled || !dates}
        onChange={(on) => onChart((now) => compareChart(now, on, shared))}
      >
        {t("web.report-builder.chart.compare")}
      </Switch>
      {dates ? null : (
        <p className="hum-field-help">
          {t("web.report-builder.chart.compareLive")}
        </p>
      )}
    </div>
  );
}

type DatesChoice = "live" | "shared" | "own";

export function ChartDates({
  chart,
  shared,
  timeZone,
  disabled,
  onChart,
}: ChartFieldProps & { shared: SharedDates | null; timeZone: string }) {
  const dates = datesOf(chart, shared);
  const follows = chart.dates === null || chart.dates.kind === "inherit";
  const choice: DatesChoice = !dates
    ? "live"
    : follows && shared
      ? "shared"
      : "own";
  return (
    <>
      <SelectField<DatesChoice>
        label={t("web.report-builder.dates.label")}
        value={choice}
        disabled={disabled}
        choices={[
          ...(isReportBacklogChart(chart)
            ? [
                {
                  value: "live" as const,
                  label: t("web.report-builder.dates.live"),
                },
              ]
            : []),
          ...(shared
            ? [
                {
                  value: "shared" as const,
                  label: t("web.report-builder.dates.shared", {
                    dates: periodText(shared),
                  }),
                },
              ]
            : []),
          { value: "own", label: t("web.report-builder.dates.own") },
        ]}
        onChange={(next) =>
          onChart((now) =>
            remakeChart(now, {
              dates:
                next === "own"
                  ? {
                      kind: "own",
                      dates: datesOf(now, shared) ?? OPENING_DATES,
                    }
                  : { kind: next === "shared" ? "inherit" : "live" },
            }),
          )
        }
      />
      {choice === "own" && dates ? (
        <DatesField
          value={dates}
          timeZone={timeZone}
          disabled={disabled}
          onChange={(next) =>
            onChart((now) => setChartDates(now, next, shared))
          }
        />
      ) : null}
    </>
  );
}

type AnyFilter = ReportFilterField | Exclude<ReportRecordField, "plan">;

export function ChartFilters({
  content,
  chart,
  records,
  disabled,
  onChart,
}: ChartFieldProps & { content: ReportContent; records: ReportRecords }) {
  const { filters, records: named } = REPORT_MEASURES[chart.measure];
  const fields = [...new Set<AnyFilter>([...filters, ...named])];
  const values: Partial<Record<AnyFilter, string | null>> = chart.filters;
  const wide = content.definition.pages?.filters ?? [];
  return fields.map((field) => {
    const over = wide.find(
      (each) => each.field === field && !each.except.includes(chart.id),
    );
    return (
      <div key={field}>
        <FilterField
          field={field}
          value={over ? over.value : (values[field] ?? null)}
          records={records}
          disabled={disabled || over !== undefined}
          onChange={(value) =>
            onChart((now) => filterReportChart(now, { [field]: value }))
          }
        />
        {over ? (
          <p className="hum-field-help">
            {t("web.report-builder.filter.fromReport")}
          </p>
        ) : null}
      </div>
    );
  });
}

export function SortFields({ chart, disabled, onChart }: ChartFieldProps) {
  const sorts: readonly ReportColumn[] = REPORT_MEASURES[chart.measure].sorts;
  const { field, direction } = chart.sort;
  const sort = (next: { field?: ReportColumn; direction?: "asc" | "desc" }) =>
    onChart((now) => remakeChart(now, { sort: { ...now.sort, ...next } }));
  return (
    <>
      <SelectField<ReportColumn>
        label={t("web.report-builder.sort.label")}
        value={field}
        disabled={disabled}
        choices={sorts.map((each) => ({
          value: each,
          label: columnText(each),
        }))}
        onChange={(next) => sort({ field: next })}
      />
      <SegmentField
        label={t("web.report-builder.sort.direction")}
        value={direction}
        disabled={disabled}
        choices={[
          { value: "asc", label: t("web.report-builder.sort.asc") },
          { value: "desc", label: t("web.report-builder.sort.desc") },
        ]}
        onChange={(next) => sort({ direction: next })}
      />
    </>
  );
}

export function StepButtons({
  name,
  first,
  last,
  disabled,
  onStep,
  children,
}: {
  name: string;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onStep: (by: -1 | 1) => void;
  children?: ReactNode;
}) {
  return (
    <span className="rb-steps">
      <button
        type="button"
        className="rb-icon-btn"
        aria-label={t("web.report-builder.move.earlier", { name })}
        disabled={disabled || first}
        onClick={() => onStep(-1)}
      >
        <Icon id="arrow-up" size={16} />
      </button>
      <button
        type="button"
        className="rb-icon-btn"
        aria-label={t("web.report-builder.move.later", { name })}
        disabled={disabled || last}
        onClick={() => onStep(1)}
      >
        <Icon id="arrow-down" size={16} />
      </button>
      {children}
    </span>
  );
}

export function ColumnsField({ chart, disabled, onChart }: ChartFieldProps) {
  const all: readonly ReportColumn[] = REPORT_MEASURES[chart.measure].columns;
  const shown: readonly ReportColumn[] = chart.columns;
  const rest = all.filter((column) => !shown.includes(column));
  const set = (columns: readonly ReportColumn[]) =>
    onChart((now) => remakeChart(now, { columns }));
  return (
    <ul className="rb-list" aria-label={t("web.report-builder.columns.label")}>
      {[...shown, ...rest].map((column) => {
        const at = shown.indexOf(column);
        const name = columnText(column);
        return (
          <li key={column}>
            <Checkbox
              isSelected={at >= 0}
              isDisabled={disabled}
              onChange={(on) =>
                set(
                  on
                    ? [...shown, column]
                    : shown.filter((each) => each !== column),
                )
              }
            >
              {name}
            </Checkbox>
            {at >= 0 ? (
              <StepButtons
                name={name}
                first={at === 0}
                last={at === shown.length - 1}
                disabled={disabled}
                onStep={(by) => {
                  const others = shown.filter((each) => each !== column);
                  set([
                    ...others.slice(0, at + by),
                    column,
                    ...others.slice(at + by),
                  ]);
                }}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
