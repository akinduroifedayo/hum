import { t } from "@hum/i18n/web";
import {
  type ReportChart,
  type ReportContent,
  reportFormulaInputs,
} from "@hum/session";
import { useState } from "react";
import {
  editChart,
  type ReportEdit,
  remakeChart,
  restoreChart,
  withoutCalculation,
} from "./builder-edits.ts";
import { ChartConnections } from "./ChartConnections.tsx";
import { ChartOptionsFields, PivotFields } from "./ChartOptions.tsx";
import {
  ChartDates,
  ChartFilters,
  ChartTitleField,
  ColumnsField,
  GroupField,
  MeasureField,
  SortFields,
  ViewField,
} from "./ChartSettings.tsx";
import { FormulaEditor } from "./FormulaEditor.tsx";
import { Section } from "./fields.tsx";
import { newCalculation } from "./formula-edits.ts";
import type { FormulaLibrary } from "./formula-library.ts";
import type { LinkTargets } from "./link-targets.ts";
import type { ReportRecords } from "./report-records.ts";

interface ChartPanelProps {
  content: ReportContent;
  chart: ReportChart;
  edit: ReportEdit;
  records: ReportRecords;
  /** Left out for a chart outside a report, which has nothing to connect to. */
  targets?: LinkTargets;
  formulas: FormulaLibrary;
  /** Told whether the formula editor holds a change the chart doesn't use yet. */
  onFormulaDraft?: ((unused: boolean) => void) | undefined;
  timeZone: string;
  newId: () => string;
  disabled: boolean;
}

function FormulaSection({
  chart,
  edit,
  formulas,
  onFormulaDraft,
  timeZone,
  disabled,
}: Pick<
  ChartPanelProps,
  "chart" | "edit" | "formulas" | "onFormulaDraft" | "timeZone" | "disabled"
>) {
  const [adding, setAdding] = useState(false);
  const [refused, setRefused] = useState(false);
  const { calculation } = chart;
  const onChart = editChart(edit, chart.id);
  if (!calculation && !adding)
    return (
      <button
        type="button"
        className="rb-text-btn"
        disabled={disabled}
        onClick={() => setAdding(true)}
      >
        {t("web.report-builder.formula.add")}
      </button>
    );
  return (
    <>
      <FormulaEditor
        key={JSON.stringify(calculation ?? null)}
        measure={chart.measure}
        value={
          calculation ?? newCalculation(t("web.report-builder.formula.new"))
        }
        library={formulas}
        onDraft={onFormulaDraft}
        timeZone={timeZone}
        disabled={disabled}
        applyLabel={t("web.report-builder.formula.apply")}
        onApply={(next) => {
          const fits = remakeChart(chart, { calculation: next }) !== null;
          setRefused(!fits);
          if (!fits) return;
          setAdding(false);
          onChart((now) => remakeChart(now, { calculation: next }));
        }}
      />
      {refused ? (
        <p className="hum-field-error" role="alert">
          {t("web.report-builder.formula.refused")}
        </p>
      ) : null}
      <button
        type="button"
        className="rb-text-btn"
        disabled={disabled}
        onClick={() => {
          setAdding(false);
          setRefused(false);
          if (calculation) onChart(withoutCalculation);
        }}
      >
        {calculation
          ? t("web.report-builder.formula.remove")
          : t("web.report-builder.cancel")}
      </button>
    </>
  );
}

/** Every setting of one chart. Mount it with the chart's id as its key. */
export function ChartPanel({
  content,
  chart,
  edit,
  records,
  targets,
  formulas,
  onFormulaDraft,
  timeZone,
  newId,
  disabled,
}: ChartPanelProps) {
  const onChart = editChart(edit, chart.id);
  const field = { chart, disabled, onChart };
  const shared = content.definition.dates ?? null;
  const table = chart.presentation === "table" && !chart.options;
  return (
    <div className="rb-panel">
      <ChartTitleField {...field} />
      <MeasureField {...field} />
      <ViewField {...field} />
      {chart.pivot ? null : <GroupField {...field} />}
      <ChartOptionsFields {...field} />
      <Section title={t("web.report-builder.section.dates")} open>
        <ChartDates {...field} shared={shared} timeZone={timeZone} />
      </Section>
      <Section title={t("web.report-builder.section.filters")} open>
        <ChartFilters {...field} content={content} records={records} />
      </Section>
      <Section title={t("web.report-builder.section.table")}>
        {table ? <PivotFields {...field} /> : null}
        <SortFields {...field} />
        <ColumnsField {...field} />
      </Section>
      {reportFormulaInputs(chart.measure) ? (
        <Section title={t("web.report-builder.section.formula")}>
          <FormulaSection
            chart={chart}
            edit={edit}
            formulas={formulas}
            onFormulaDraft={onFormulaDraft}
            timeZone={timeZone}
            disabled={disabled}
          />
        </Section>
      ) : null}
      {targets ? (
        <Section title={t("web.report-builder.section.connections")}>
          <ChartConnections
            content={content}
            chart={chart}
            edit={edit}
            newId={newId}
            disabled={disabled}
            targets={targets}
          />
        </Section>
      ) : null}
      <button
        type="button"
        className="rb-text-btn"
        disabled={disabled}
        onClick={() => onChart(restoreChart)}
      >
        {t("web.report-builder.restore")}
      </button>
    </div>
  );
}
