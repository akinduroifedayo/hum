import { t } from "@hum/i18n/web";
import {
  DOWNTIME_FIELDS,
  MAX_REPORT_NAME,
  MAX_REPORT_REFERENCES,
  REPORT_MEASURES,
  type ReportChart,
  type ReportChartControl,
  type ReportChartOptions,
  type ReportMeasure,
  type ReportPivotField,
  type ReportStack,
  type ReportValueAxis,
  reportChartAmounts,
  reportChartControls,
  reportChartIntervals,
  reportChartLegends,
  reportChartProblems,
  reportChartProblemText,
  reportMeasureLabel,
} from "@hum/session";
import { useState } from "react";
import { Switch } from "@/switch.tsx";
import {
  pivotFields,
  pivotMeasures,
  remakeChart,
  withoutPivot,
} from "./builder-edits.ts";
import { fieldText } from "./builder-words.ts";
import type { ChartFieldProps } from "./ChartSettings.tsx";
import {
  inOrder,
  NumberField,
  Section,
  SegmentField,
  SelectField,
  TextField,
} from "./fields.tsx";

const MOST = 1_000_000_000;
type SetOptions = (patch: Readonly<Record<string, unknown>>) => void;
interface ControlProps {
  chart: ReportChart;
  options: ReportChartOptions;
  disabled: boolean;
  set: SetOptions;
}

const switchOf = (
  label: string,
  on: boolean,
  disabled: boolean,
  onChange: (on: boolean) => void,
) => (
  <Switch
    labelPlacement="start"
    isSelected={on}
    isDisabled={disabled}
    onChange={onChange}
  >
    {label}
  </Switch>
);

const BY_GROUP = "group";

function IntervalField({ chart, options, disabled, set }: ControlProps) {
  if (!("interval" in options)) return null;
  const grouped = options.view === "stacked_bar" && chart.group !== null;
  return (
    <SelectField
      label={t("web.report-builder.option.interval")}
      value={options.interval ?? BY_GROUP}
      disabled={disabled || grouped}
      choices={[
        ...(options.interval === null
          ? [{ value: BY_GROUP, label: t("web.report-builder.option.byGroup") }]
          : []),
        ...reportChartIntervals.map((interval) => ({
          value: interval,
          label: t(`web.report-builder.interval.${interval}`),
        })),
      ]}
      onChange={(interval) =>
        set({ interval: interval === BY_GROUP ? null : interval })
      }
    />
  );
}

const stacksOf = ({ measure, group }: ReportChart): ReportStack[] => {
  const all: readonly ReportStack[] =
    measure === "backlog_count" || measure === "backlog_hours"
      ? REPORT_MEASURES[measure].groups
      : measure === "downtime"
        ? ["asset"]
        : ["outcome"];
  return all.filter((stack) => stack !== group);
};

function PaletteField({ options, disabled, set }: ControlProps) {
  const [first, second, third] = options.colors;
  const all = [first, second, third];
  return (
    <SelectField
      label={t("web.report-builder.option.colors")}
      value={first}
      disabled={disabled}
      choices={(["iris", "teal", "rose"] as const).map((color) => ({
        value: color,
        label: t(`web.report-builder.color.${color}`),
      }))}
      onChange={(color) =>
        set({ colors: [color, ...all.filter((each) => each !== color)] })
      }
    />
  );
}

function AxisFields({
  title,
  axis,
  disabled,
  onChange,
}: {
  title: string;
  axis: ReportValueAxis;
  disabled: boolean;
  onChange: (axis: ReportValueAxis) => void;
}) {
  return (
    <fieldset className="rb-group" disabled={disabled}>
      <legend className="hum-label">{title}</legend>
      <TextField
        label={t("web.report-builder.axis.title")}
        value={axis.title ?? ""}
        maxLength={MAX_REPORT_NAME}
        onCommit={(text) => onChange({ ...axis, title: text || null })}
      />
      <div className="rb-pair">
        {(["min", "max"] as const).map((end) => (
          <NumberField
            key={end}
            label={t(`web.report-builder.axis.${end}`)}
            value={axis[end]}
            min={0}
            max={MOST}
            optional
            placeholder={t("web.report-builder.axis.automatic")}
            onCommit={(value) => onChange({ ...axis, [end]: value })}
          />
        ))}
      </div>
    </fieldset>
  );
}

function AxesFields({ options, disabled, set }: ControlProps) {
  if (!("axes" in options)) return null;
  const { axes } = options;
  return (
    <>
      <TextField
        label={t("web.report-builder.axis.x")}
        value={axes.x ?? ""}
        maxLength={MAX_REPORT_NAME}
        disabled={disabled}
        onCommit={(text) => set({ axes: { ...axes, x: text || null } })}
      />
      <AxisFields
        title={t("web.report-builder.axis.y")}
        axis={axes.y}
        disabled={disabled}
        onChange={(y) => set({ axes: { ...axes, y } })}
      />
      {"bars" in axes ? (
        <AxisFields
          title={t("web.report-builder.axis.bars")}
          axis={axes.bars}
          disabled={disabled}
          onChange={(bars) => set({ axes: { ...axes, bars } })}
        />
      ) : null}
    </>
  );
}

function ReferencesField({ options, disabled, set }: ControlProps) {
  if (!("references" in options)) return null;
  const { references } = options;
  const replace = (at: number, change: object) =>
    set({
      references: references.map((each, index) =>
        index === at ? { ...each, ...change } : each,
      ),
    });
  return (
    <fieldset className="rb-group" disabled={disabled}>
      <legend className="hum-label">
        {t("web.report-builder.reference.label")}
      </legend>
      <p className="hum-field-help">{t("web.report-builder.reference.help")}</p>
      {inOrder(references).map(({ item: reference, at, key }) => (
        <div className="rb-reference" key={key}>
          <TextField
            label={t("web.report-builder.reference.name")}
            value={reference.label}
            maxLength={MAX_REPORT_NAME}
            onCommit={(label) => {
              if (label) replace(at, { label });
            }}
          />
          <NumberField
            label={t("web.report-builder.reference.value")}
            value={reference.value}
            min={0}
            max={MOST}
            onCommit={(value) => {
              if (value !== null) replace(at, { value });
            }}
          />
          <button
            type="button"
            className="rb-text-btn"
            onClick={() =>
              set({ references: references.filter((_, index) => index !== at) })
            }
          >
            {t("web.report-builder.reference.remove", {
              name: reference.label,
            })}
          </button>
        </div>
      ))}
      {references.length < MAX_REPORT_REFERENCES ? (
        <button
          type="button"
          className="rb-text-btn"
          onClick={() =>
            set({
              references: [
                ...references,
                { label: t("web.report-builder.reference.new"), value: 0 },
              ],
            })
          }
        >
          {t("web.report-builder.reference.add")}
        </button>
      ) : null}
    </fieldset>
  );
}

const EVERY = "all";

/** Some of the groups, by size. */
function LimitFields({
  value,
  disabled,
  onChange,
}: {
  value: { keep: "top" | "bottom"; count: number } | null;
  disabled: boolean;
  onChange: (value: { keep: "top" | "bottom"; count: number } | null) => void;
}) {
  return (
    <>
      <SelectField<"top" | "bottom" | typeof EVERY>
        label={t("web.report-builder.limit.label")}
        value={value?.keep ?? EVERY}
        disabled={disabled}
        choices={[
          { value: EVERY, label: t("web.report-builder.limit.all") },
          { value: "top", label: t("web.report-builder.limit.top") },
          { value: "bottom", label: t("web.report-builder.limit.bottom") },
        ]}
        onChange={(keep) =>
          onChange(keep === EVERY ? null : { keep, count: value?.count ?? 5 })
        }
      />
      {value ? (
        <NumberField
          label={t("web.report-builder.limit.count")}
          value={value.count}
          min={1}
          max={100}
          whole
          disabled={disabled}
          onCommit={(count) => {
            if (count !== null) onChange({ ...value, count });
          }}
        />
      ) : null}
    </>
  );
}

function Control({
  control,
  ...props
}: ControlProps & { control: ReportChartControl }) {
  const { chart, options, disabled, set } = props;
  switch (control) {
    case "interval":
      return <IntervalField {...props} />;
    case "stack":
      return "stack" in options ? (
        <SelectField<ReportStack>
          label={t("web.report-builder.option.stack")}
          value={options.stack}
          disabled={disabled}
          choices={stacksOf(chart).map((stack) => ({
            value: stack,
            label:
              stack === "outcome"
                ? t("web.report-builder.column.outcome")
                : fieldText(stack),
          }))}
          onChange={(stack) => set({ stack })}
        />
      ) : null;
    case "amounts":
      return "amounts" in options ? (
        <SegmentField
          label={t("web.report-builder.option.amounts")}
          value={options.amounts}
          disabled={disabled}
          choices={reportChartAmounts.map((amounts) => ({
            value: amounts,
            label: t(`web.report-builder.amounts.${amounts}`),
          }))}
          onChange={(amounts) => set({ amounts, precision: null })}
        />
      ) : null;
    case "labels":
      return switchOf(
        t("web.report-builder.option.labels"),
        options.labels === "values",
        disabled,
        (on) => set({ labels: on ? "values" : "none" }),
      );
    case "legend":
      return (
        <SelectField
          label={t("web.report-builder.option.legend")}
          value={options.legend}
          disabled={disabled}
          choices={reportChartLegends.map((legend) => ({
            value: legend,
            label: t(`web.report-builder.legend.${legend}`),
          }))}
          onChange={(legend) => set({ legend })}
        />
      );
    case "colors":
      return <PaletteField {...props} />;
    case "precision":
      return (
        <SelectField
          label={t("web.report-builder.option.precision")}
          value={options.precision === null ? "auto" : `${options.precision}`}
          disabled={disabled}
          choices={[
            { value: "auto", label: t("web.report-builder.precision.auto") },
            ...[0, 1, 2].map((count) => ({
              value: String(count),
              label: t("web.report-builder.precision.count", { count }),
            })),
          ]}
          onChange={(precision) =>
            set({ precision: precision === "auto" ? null : Number(precision) })
          }
        />
      );
    case "axes":
      return <AxesFields {...props} />;
    case "references":
      return <ReferencesField {...props} />;
    case "trendline":
      return "trendline" in options
        ? switchOf(
            t("web.report-builder.option.trendline"),
            options.trendline,
            disabled,
            (trendline) => set({ trendline }),
          )
        : null;
    case "max":
      return options.view === "gauge" ? (
        <NumberField
          label={t("web.report-builder.option.max")}
          value={options.max}
          min={1}
          max={MOST}
          optional={REPORT_MEASURES[chart.measure].unit === "percent"}
          placeholder="100"
          disabled={disabled}
          onCommit={(max) => set({ max })}
        />
      ) : null;
    case "limit":
      return options.view === "pareto" ? (
        <LimitFields
          value={options.limit}
          disabled={disabled}
          onChange={(limit) => set({ limit })}
        />
      ) : null;
  }
}

/** Each setting the chart's type has; the finer ones wait until asked for. */
export function ChartOptionsFields({
  chart,
  disabled,
  onChart,
}: ChartFieldProps) {
  const [refused, setRefused] = useState({ options: "", why: "" });
  const { options } = chart;
  if (!options) return null;
  const saved = JSON.stringify(options);
  const problem = refused.options === saved ? refused.why : null;
  const set: SetOptions = (patch) => {
    const next = { ...options, ...patch } as ReportChartOptions;
    if (remakeChart(chart, { options: next })) {
      setRefused({ options: "", why: "" });
      onChart((now) => remakeChart(now, { options: next }));
      return;
    }
    const [first] = reportChartProblems(chart, next);
    setRefused({
      options: saved,
      why: first
        ? reportChartProblemText(first)
        : t("web.report-builder.option.refused"),
    });
  };
  const { basic, advanced } = reportChartControls[options.view];
  const props = { chart, options, disabled, set };
  return (
    <>
      {basic.map((control) => (
        <Control key={control} control={control} {...props} />
      ))}
      {problem ? (
        <p className="hum-field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <Section title={t("web.report-builder.section.advanced")}>
        {advanced.map((control) => (
          <Control key={control} control={control} {...props} />
        ))}
      </Section>
    </>
  );
}

const NONE = "none";
type PivotChoice = ReportPivotField | typeof NONE;

export function PivotFields({ chart, disabled, onChart }: ChartFieldProps) {
  const fields = pivotFields(chart, DOWNTIME_FIELDS);
  const [first] = fields;
  if (!first) return null;
  const { pivot } = chart;
  const measures = pivotMeasures(chart);
  const set = (patch: object) =>
    onChart((now) =>
      remakeChart(now, { pivot: { ...(now.pivot ?? {}), ...patch } }),
    );
  const rows: readonly ReportPivotField[] = pivot?.rows ?? [];
  const columns: readonly ReportPivotField[] = pivot?.columns ?? [];
  const shown: readonly ReportMeasure[] = pivot?.measures ?? [];
  const axis = (
    label: string,
    value: ReportPivotField | undefined,
    taken: readonly ReportPivotField[],
    onChange: (field: ReportPivotField | null) => void,
  ) => (
    <SelectField<PivotChoice>
      label={label}
      value={value ?? NONE}
      disabled={disabled}
      choices={[
        { value: NONE, label: t("web.report-builder.chart.noGroup") },
        ...fields.map((field) => ({
          value: field,
          label: fieldText(field),
          disabled: field !== value && taken.includes(field),
        })),
      ]}
      onChange={(field) => onChange(field === NONE ? null : field)}
    />
  );
  const taken = [...rows, ...columns];
  const [outer, inner] = rows;
  const pivotLimit = pivot?.limit ?? null;
  return (
    <>
      {switchOf(
        t("web.report-builder.pivot.on"),
        pivot !== undefined,
        disabled,
        (on) =>
          onChart((now) => {
            if (!on) return withoutPivot(now);
            const { options: _, ...plain } = now;
            return remakeChart(plain, {
              presentation: "table",
              pivot: {
                rows: [now.group ?? first],
                columns: [],
                measures: [now.measure],
                sort: null,
                limit: null,
              },
            });
          }),
      )}
      {pivot ? (
        <>
          {axis(t("web.report-builder.pivot.rows"), outer, taken, (field) =>
            set({
              rows: field ? [field, ...(inner ? [inner] : [])] : [],
              ...(field === null && { limit: null }),
            }),
          )}
          {outer
            ? axis(
                t("web.report-builder.pivot.inside"),
                inner,
                taken,
                (field) => set({ rows: field ? [outer, field] : [outer] }),
              )
            : null}
          {axis(
            t("web.report-builder.pivot.columns"),
            columns[0],
            taken,
            (field) => set({ columns: field ? [field] : [] }),
          )}
          {measures.length > 1
            ? measures.map((measure) => (
                <div key={measure}>
                  {switchOf(
                    reportMeasureLabel(measure),
                    shown.includes(measure),
                    disabled || (shown.length === 1 && shown[0] === measure),
                    (on) =>
                      set({
                        measures: measures.filter((each) =>
                          each === measure ? on : shown.includes(each),
                        ),
                        ...(!on && { sort: null, limit: null }),
                      }),
                  )}
                </div>
              ))
            : null}
          <SelectField
            label={t("web.report-builder.pivot.order")}
            value={pivot.sort?.direction ?? NONE}
            disabled={disabled}
            choices={[
              { value: NONE, label: t("web.report-builder.pivot.order.own") },
              {
                value: "desc",
                label: t("web.report-builder.pivot.order.desc"),
              },
              { value: "asc", label: t("web.report-builder.pivot.order.asc") },
            ]}
            onChange={(direction) =>
              set({
                sort:
                  direction === NONE ? null : { measure: shown[0], direction },
              })
            }
          />
          {outer ? (
            <LimitFields
              value={
                pivotLimit && { keep: pivotLimit.keep, count: pivotLimit.count }
              }
              disabled={disabled}
              onChange={(limit) =>
                set({ limit: limit && { ...limit, measure: shown[0] } })
              }
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
