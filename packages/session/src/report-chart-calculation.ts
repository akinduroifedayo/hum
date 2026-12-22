import { t } from "@hum/i18n/session";
import type { BacklogOrder } from "./backlog.ts";
import { labourEstimate } from "./labour-estimate.ts";
import {
  PM_COUNTED_OUTCOMES,
  type PmComplianceCycle,
} from "./pm-compliance.ts";
import {
  projectReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportMeasure,
  type ReportResult,
  reportEvidence,
} from "./report-builder.ts";
import {
  type CalculationComparison,
  compareCalculation,
} from "./report-calculation.ts";
import {
  evaluateFormula,
  type FormulaBaseUnit,
  type FormulaField,
  type FormulaOutcome,
  type FormulaRecord,
  type FormulaSource,
} from "./report-formula.ts";
import {
  parseReportFormulaDefinition,
  type ReportFormulaDefinition,
} from "./report-formula-library.ts";
import { exactly, inField, ReportProblem } from "./report-parse.ts";
import {
  parseReportComparison,
  type ReportClock,
  type ReportComparison,
  type ReportEffectiveDates,
  type ReportEffectivePeriod,
  resolveReportDates,
} from "./report-period.ts";
import { siteDayBoundary } from "./sites.ts";

/** A formula kept whole in its chart, and the earlier dates to compare it with. */
export interface ReportCalculation extends ReportFormulaDefinition {
  /** `none` for a measure without dates. */
  readonly comparison: ReportComparison;
}

export interface ReportCalculationFigures {
  total: FormulaOutcome;
  /** Each from its own records, never from other groups' figures. */
  groups: {
    key: string | null;
    label: string | null;
    outcome: FormulaOutcome;
  }[];
}

interface Input<T> {
  label: () => string;
  unit: FormulaBaseUnit;
  read: (row: T) => string | null;
}
type Inputs<T> = Readonly<Record<string, Input<T>>>;

const orderInputs: Inputs<BacklogOrder> = {
  labour_hours: {
    label: () => t("session.labour.hours"),
    unit: { kind: "hours" },
    read: (order) => {
      const estimate = labourEstimate(order);
      return estimate.kind === "missing"
        ? null
        : (estimate.hundredths / 100).toFixed(2);
    },
  },
  estimated_hours: {
    label: () => t("session.report-calculation.input.estimatedHours"),
    unit: { kind: "hours" },
    read: ({ estimated_hours }) => estimated_hours?.toFixed(2) ?? null,
  },
  planned_headcount: {
    label: () => t("session.labour.crewSize"),
    unit: { kind: "number" },
    read: ({ planned_headcount }) => planned_headcount?.toFixed(0) ?? null,
  },
};

const cyclesWith = (
  outcomes: readonly PmComplianceCycle["outcome"][],
  label: () => string,
): Input<PmComplianceCycle> => ({
  label,
  unit: { kind: "records" },
  read: ({ outcome }) => (outcomes.includes(outcome) ? "1" : "0"),
});

const cycleInputs: Inputs<PmComplianceCycle> = {
  due: cyclesWith(PM_COUNTED_OUTCOMES, () =>
    t("session.report-calculation.input.due"),
  ),
  on_time: cyclesWith(["on_time"], () =>
    t("session.report-calculation.input.onTime"),
  ),
  early: cyclesWith(["early"], () =>
    t("session.report-calculation.input.early"),
  ),
  late: cyclesWith(["late"], () => t("session.report-calculation.input.late")),
  overdue: cyclesWith(["overdue"], () =>
    t("session.report-calculation.input.overdue"),
  ),
  skipped: cyclesWith(["skipped"], () =>
    t("session.report-calculation.input.skipped"),
  ),
  paused: cyclesWith(["paused"], () =>
    t("session.report-calculation.input.paused"),
  ),
  switched_off: cyclesWith(["switched_off"], () =>
    t("session.report-calculation.input.switchedOff"),
  ),
};

const fieldsOf = <T>(inputs: Inputs<T>): FormulaField[] =>
  Object.entries(inputs).map(([id, { label, unit }]) => ({
    id,
    label: label(),
    unit,
    access: "allowed",
  }));

const recordOf = <T>(inputs: Inputs<T>, id: string, row: T): FormulaRecord => ({
  id,
  values: Object.fromEntries(
    Object.entries(inputs).map(([field, { read }]) => [field, read(row)]),
  ),
});

const cycleRecord = (cycle: PmComplianceCycle): FormulaRecord =>
  recordOf(
    cycleInputs,
    `${cycle.pm.id}:${cycle.cycle}:${cycle.asset.id}`,
    cycle,
  );

/** The values a formula over this measure can use. */
export const reportFormulaInputs = (
  measure: ReportMeasure,
): Pick<FormulaSource, "counts" | "fields"> =>
  measure === "pm_compliance"
    ? { counts: "records", fields: fieldsOf(cycleInputs) }
    : { counts: "work_orders", fields: fieldsOf(orderInputs) };

/** Refuses a formula that can't be worked out over the measure's own values. */
export function parseReportCalculation(
  value: unknown,
  measure: ReportMeasure,
): ReportCalculation {
  const { comparison, ...definition } = exactly(
    value,
    ["name", "description", "formula", "comparison"],
    "calculation",
  );
  const calculation = inField("calculation", () => ({
    ...parseReportFormulaDefinition(definition),
    comparison: parseReportComparison(comparison),
  }));
  const checked = evaluateFormula(calculation.formula, {
    ...reportFormulaInputs(measure),
    records: [],
  });
  if (
    checked.state === "invalid" ||
    (calculation.comparison.kind !== "none" && !REPORT_MEASURES[measure].dated)
  )
    throw new ReportProblem("calculation");
  return calculation;
}

function recordsBehind(
  result: ReportResult,
  group?: { key: string | null },
): FormulaRecord[] {
  switch (result.source) {
    case "backlog":
      return reportEvidence(result, group).map((order) =>
        recordOf(orderInputs, order.id, order),
      );
    case "pm_compliance":
      return reportEvidence(result, group).map(cycleRecord);
    case "unavailable":
      return [];
  }
}

/** Needs every row of the result: `reportChartDetails` sees to that. */
export function reportCalculationFigures(
  result: ReportResult,
  { formula }: ReportCalculation,
): ReportCalculationFigures {
  const inputs = reportFormulaInputs(result.chart.measure);
  const outcome = (group?: { key: string | null }) =>
    evaluateFormula(formula, {
      ...inputs,
      records: recordsBehind(result, group),
    });
  return {
    total: outcome(),
    groups: projectReportChart(result).groups.map(({ key, label }) => ({
      key,
      label,
      outcome: outcome({ key }),
    })),
  };
}

/** The periods the chart's calculation compares; null when it compares none. */
export function reportCalculationDates(
  { calculation, dates }: ReportChart,
  clock: ReportClock,
): ReportEffectiveDates | null {
  if (!calculation || calculation.comparison.kind === "none" || !dates)
    return null;
  return resolveReportDates(
    {
      period:
        dates.kind === "days" ? { kind: "rolling", days: dates.days } : dates,
      comparison: calculation.comparison,
    },
    clock,
  );
}

/** Compares the formula over PM cycles, each placed at the start of its site day. */
export function compareReportCalculation(
  { formula }: ReportCalculation,
  dates: ReportEffectiveDates,
  history: {
    recorded_from: string | null;
    cycles: (period: ReportEffectivePeriod) => readonly PmComplianceCycle[];
  },
): CalculationComparison {
  const starts = new Map<string, string>();
  const startOf = (day: string): string => {
    const start = starts.get(day) ?? siteDayBoundary(day, dates.time_zone);
    starts.set(day, start);
    return start;
  };
  return compareCalculation(formula, dates, {
    ...reportFormulaInputs("pm_compliance"),
    recorded_from: history.recorded_from,
    records: (period) =>
      history
        .cycles(period)
        .map((cycle) => ({ ...cycleRecord(cycle), at: startOf(cycle.on) })),
  });
}
