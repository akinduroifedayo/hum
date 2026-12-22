import { t } from "@hum/i18n/session";
import type { BacklogOrder } from "./backlog.ts";
import { labourEstimate } from "./labour-estimate.ts";
import {
  PM_COUNTED_OUTCOMES,
  type PmComplianceCycle,
  pmComplianceCycleId,
} from "./pm-compliance.ts";
import {
  projectReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportComplianceChart,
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
  type ReportDates,
  type ReportEffectiveDates,
  type ReportEffectivePeriod,
  type ReportPeriod,
  type ReportPeriodDates,
  resolveReportDates,
  widgetDatesIn,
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
  recordOf(cycleInputs, pmComplianceCycleId(cycle), cycle);

type ReportFormulaInputs = Pick<FormulaSource, "counts" | "fields">;

const cycleFormulaInputs = (): ReportFormulaInputs => ({
  counts: "records",
  fields: fieldsOf(cycleInputs),
});

/** The values a formula over this measure can use; null when it takes none. */
export function reportFormulaInputs(
  measure: ReportMeasure,
): ReportFormulaInputs | null {
  switch (REPORT_MEASURES[measure].source) {
    case "pm_compliance":
      return cycleFormulaInputs();
    case "backlog":
      return { counts: "work_orders", fields: fieldsOf(orderInputs) };
    case "asset_stops":
    case "maintenance_cost":
    case "part_usage":
      return null;
  }
}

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
  const inputs = reportFormulaInputs(measure);
  if (!inputs) throw new ReportProblem("calculation");
  const checked = evaluateFormula(calculation.formula, {
    ...inputs,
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
    case "asset_stops":
    case "maintenance_cost":
    case "part_usage":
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
  if (!inputs) throw new ReportProblem("calculation");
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

/** The period a chart asks for, its report's shared one if it follows that; null when live. */
export function reportChartPeriod(
  { dates }: Pick<ReportChart, "dates">,
  dashboard: ReportDates | null,
): ReportPeriod | null {
  switch (dates?.kind) {
    case "days":
      return { kind: "rolling", days: dates.days };
    case "fixed":
      return dates;
    default:
      return widgetDatesIn(dates, dashboard)?.period ?? null;
  }
}

/** The periods the chart's calculation compares; null when it compares none. */
export function reportCalculationDates(
  chart: ReportChart,
  clock: ReportClock,
  dashboard: ReportDates | null = null,
): ReportPeriodDates | null {
  const { calculation } = chart;
  if (!calculation || calculation.comparison.kind === "none") return null;
  const period = reportChartPeriod(chart, dashboard);
  return (
    period &&
    resolveReportDates({ period, comparison: calculation.comparison }, clock)
  );
}

/**
 * The periods a PM chart compares: its calculation's, or else those of the
 * dates it follows. Null when it compares none.
 */
export function reportComparedDates(
  chart: ReportComplianceChart,
  clock: ReportClock,
  dashboard: ReportDates | null = null,
): ReportPeriodDates | null {
  const calculated = reportCalculationDates(chart, clock, dashboard);
  if (calculated) return calculated;
  const { dates } = chart;
  if (dates.kind === "days" || dates.kind === "fixed") return null;
  const asked = widgetDatesIn(dates, dashboard);
  return asked && asked.comparison.kind !== "none"
    ? resolveReportDates(asked, clock)
    : null;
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
    ...cycleFormulaInputs(),
    recorded_from: history.recorded_from,
    records: (period) =>
      history
        .cycles(period)
        .map((cycle) => ({ ...cycleRecord(cycle), at: startOf(cycle.on) })),
  });
}
