import { isObject, SessionViewError, str } from "./parse.ts";
import type { ReportUnavailableReason } from "./report-builder.ts";
import {
  type FormulaFigure,
  type FormulaOutcome,
  type FormulaRecord,
  type FormulaSource,
  formulaChange,
  parseFormulaFigure,
  parseFormulaOutcome,
  previewFormula,
} from "./report-formula.ts";
import { exactly, inField, oneOf, ReportProblem } from "./report-parse.ts";
import {
  parseEffectivePeriod,
  type ReportEffectiveDates,
  type ReportEffectivePeriod,
} from "./report-period.ts";
import { isDay } from "./schedule.ts";

export interface CalculationRecord extends FormulaRecord {
  /** The instant that decides which period it counts in. */
  readonly at: string;
}

/** What a calculation reads. No field or record has dates of its own to set. */
export interface CalculationSource extends Omit<FormulaSource, "records"> {
  /** When these records began; null when there are none yet. */
  readonly recorded_from: string | null;
  /** May return more than the period: only records dated inside it count. */
  readonly records: (
    period: ReportEffectivePeriod,
  ) => readonly CalculationRecord[];
}

export type CalculationFigure =
  | FormulaOutcome
  /** The period starts and ends at the same instant. */
  | { state: "no_time" }
  | {
      state: "unavailable";
      reason: Exclude<
        ReportUnavailableReason,
        "dates_not_reached" | "empty_period"
      >;
    };

export interface CalculationPeriod {
  dates: ReportEffectivePeriod;
  figure: CalculationFigure;
}

export type CalculationComparison =
  | Extract<FormulaOutcome, { state: "restricted" | "invalid" }>
  | Exclude<ReportEffectiveDates, { state: "dated" }>
  | {
      state: "dated";
      time_zone: string;
      as_of: string;
      current: CalculationPeriod;
      previous: CalculationPeriod | null;
      /** Null unless both periods have a figure. */
      change: FormulaFigure | null;
    };

function instant(value: string): number {
  const at = Date.parse(value);
  if (Number.isNaN(at)) throw new SessionViewError(`${value} is not a time`);
  return at;
}

/** Why a site's records can't answer for a period; null when they can. */
export function reportPeriodGap(
  period: Pick<ReportEffectivePeriod, "start" | "end">,
  recorded_from: string | null,
): Exclude<ReportUnavailableReason, "dates_not_reached"> | null {
  const start = instant(period.start);
  const end = instant(period.end);
  if (start >= end) return "empty_period";
  const recorded =
    recorded_from === null ? Number.POSITIVE_INFINITY : instant(recorded_from);
  if (recorded <= start) return null;
  return recorded >= end ? "before_history" : "incomplete_history";
}

function figureOf(
  formula: unknown,
  source: CalculationSource,
  period: ReportEffectivePeriod,
): CalculationFigure {
  const gap = reportPeriodGap(period, source.recorded_from);
  if (gap === "empty_period") return { state: "no_time" };
  if (gap) return { state: "unavailable", reason: gap };
  const start = instant(period.start);
  const end = instant(period.end);
  const records = source.records(period).filter((record) => {
    const at = instant(record.at);
    return at >= start && at < end;
  });
  return previewFormula(formula, { ...source, records });
}

function periodFrom(value: unknown): CalculationPeriod {
  const { dates, figure } = exactly(value, ["dates", "figure"], "calculation");
  return {
    dates: inField("calculation", () => parseEffectivePeriod(dates)),
    figure: figureFrom(figure),
  };
}

function dayOf(value: unknown): string {
  if (!isDay(value)) throw new ReportProblem("calculation");
  return value;
}

function figureFrom(value: unknown): CalculationFigure {
  if (!isObject(value)) throw new ReportProblem("calculation");
  if (value.state === "no_time") return { state: "no_time" };
  if (value.state === "unavailable")
    return {
      state: "unavailable",
      reason: oneOf(
        value.reason,
        ["before_history", "incomplete_history"],
        "calculation",
      ),
    };
  return parseFormulaOutcome(value);
}

/** Reads back a comparison a report run prepared from a checked formula. */
export function parseCalculationComparison(
  value: unknown,
): CalculationComparison {
  if (!isObject(value)) throw new ReportProblem("calculation");
  const state = oneOf(
    value.state,
    ["dated", "not_started", "restricted"],
    "calculation",
  );
  if (state === "restricted") return { state };
  const reading = {
    time_zone: str(value.time_zone, "comparison.time_zone"),
    as_of: str(value.as_of, "comparison.as_of"),
  };
  if (state === "not_started")
    return {
      state,
      ...reading,
      which: oneOf(value.which, ["period", "comparison"], "calculation"),
      from: dayOf(value.from),
    };
  return {
    state,
    ...reading,
    current: periodFrom(value.current),
    previous: value.previous === null ? null : periodFrom(value.previous),
    change: value.change === null ? null : parseFormulaFigure(value.change),
  };
}

/**
 * Works one formula out over each of the resolved periods. Access and units
 * are settled first, so a refused one never reads a record.
 */
export function compareCalculation(
  formula: unknown,
  dates: ReportEffectiveDates,
  source: CalculationSource,
): CalculationComparison {
  const checked = previewFormula(formula, { ...source, records: [] });
  if (checked.state === "restricted" || checked.state === "invalid")
    return checked;
  if (dates.state !== "dated") return dates;

  const periodOf = (period: ReportEffectivePeriod): CalculationPeriod => ({
    dates: period,
    figure: figureOf(formula, source, period),
  });
  const current = periodOf(dates.current);
  const previous = dates.previous && periodOf(dates.previous);
  return {
    state: "dated",
    time_zone: dates.time_zone,
    as_of: dates.as_of,
    current,
    previous,
    change:
      current.figure.state === "known" && previous?.figure.state === "known"
        ? formulaChange(current.figure, previous.figure)
        : null,
  };
}
