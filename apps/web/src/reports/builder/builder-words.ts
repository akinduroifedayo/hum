import { t } from "@hum/i18n/web";
import {
  dayWithYear,
  type FormulaBaseUnit,
  formulaAmountText,
  type REPORT_MEASURES,
  type ReportChart,
  type ReportChartUnit,
  type ReportFilterField,
  type ReportMeasure,
  type ReportPivotField,
  type ReportRecordField,
  reportChartProblemText,
  reportMeasureLabel,
} from "@hum/session";
import { noFigureText, type OtherCurrency } from "@hum/session/report-cost";
import type { ReportDraftProblem } from "../../report-draft-session.ts";
import type {
  BuilderView,
  ReportContentProblem,
  SharedDates,
  ViewChoice,
} from "./builder-edits.ts";
import type {
  ReportPreviewProblem,
  ReportSaveProblem,
} from "./report-author.ts";

export type ReportColumn =
  (typeof REPORT_MEASURES)[ReportMeasure]["columns"][number];
type AnyField = ReportPivotField | ReportFilterField | ReportRecordField;

export const chartName = ({
  title,
  measure,
}: Pick<ReportChart, "title" | "measure">): string =>
  title ?? reportMeasureLabel(measure);

export const viewText = (view: BuilderView): string =>
  t(`web.report-builder.view.${view}`);
export const fieldText = (field: AnyField): string =>
  t(`web.report-builder.field.${field}`);
export const columnText = (column: ReportColumn): string =>
  t(`web.report-builder.column.${column}`);

/** A way to show the chart, and why it can't be used yet. */
export const viewChoiceText = ({
  view,
  recommended,
  problem,
}: ViewChoice): string =>
  problem
    ? t("web.report-builder.view.refused", {
        view: viewText(view),
        reason: reportChartProblemText(problem),
      })
    : recommended
      ? t("web.report-builder.view.recommended", { view: viewText(view) })
      : viewText(view);

export const saveProblemText = (problem: ReportSaveProblem): string =>
  t(`web.report-builder.problem.${problem}`);
export const previewProblemText = (problem: ReportPreviewProblem): string =>
  t(`web.report-builder.preview.${problem}`);
export const askProblemText = (problem: ReportDraftProblem): string =>
  t(`web.report-builder.ask.${problem}`);
export const contentProblemText = (problem: ReportContentProblem): string =>
  t(`web.report-builder.incomplete.${problem}`);

export function periodText({ period }: SharedDates): string {
  switch (period.kind) {
    case "rolling":
      return t("web.report-builder.period.last", { count: period.days });
    case "to_date":
      return t(`web.report-builder.period.${period.unit}`);
    case "fixed":
      return t("web.report-builder.period.between", {
        from: dayWithYear(period.from),
        to: dayWithYear(period.to),
      });
  }
}

export const comparisonText = (
  kind: SharedDates["comparison"]["kind"],
): string => t(`web.report-builder.comparison.${kind}`);

const formulaUnits: Record<
  Exclude<ReportChartUnit, "money" | "stock_units">,
  FormulaBaseUnit
> = {
  work_orders: { kind: "work_orders" },
  cycles: { kind: "records" },
  hours: { kind: "hours" },
  percent: { kind: "percent" },
  share: { kind: "percent" },
};

/** An amount with its unit. Null is unknown, never zero. */
export function amountText(
  value: number | null,
  unit: ReportChartUnit,
  {
    currency,
    stock,
    others,
  }: {
    currency: string | null;
    stock?: string | null;
    /** What a cost figure leaves out, so a null one says it has none of its own. */
    others?: readonly OtherCurrency[] | undefined;
  },
): string {
  if (value === null && currency !== null && others)
    return noFigureText(currency);
  if (value === null)
    return formulaAmountText({ state: "missing", unit: { kind: "number" } });
  if (unit === "stock_units" || (unit === "money" && currency === null)) {
    const amount = value.toLocaleString(undefined, {
      maximumFractionDigits: 3,
    });
    return stock
      ? t("web.report-builder.amount.stock", { amount, unit: stock })
      : amount;
  }
  const known =
    unit === "money"
      ? { kind: "money" as const, currency: currency ?? "" }
      : formulaUnits[unit];
  return formulaAmountText({
    state: "known",
    value: value.toFixed(4).replace(/\.?0+$/, ""),
    unit: known,
  });
}
