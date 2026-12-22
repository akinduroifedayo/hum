import { t } from "@hum/i18n/session";
import type {
  CalculationComparison,
  CalculationPeriod,
} from "./report-calculation.ts";
import type { FormulaFigure, FormulaSource } from "./report-formula.ts";
import {
  explainFormula,
  formulaAmountText,
  formulaDecimalText,
  formulaOutcomeText,
} from "./report-formula-text.ts";
import type { ReportEffectivePeriod } from "./report-period.ts";
import { dayWithYear } from "./schedule.ts";

function datesText({ from, to, ended }: ReportEffectivePeriod): string {
  const days =
    from === to
      ? dayWithYear(from)
      : t("session.report-calculation.dates", {
          from: dayWithYear(from),
          to: dayWithYear(to),
        });
  return ended ? days : t("session.report-calculation.soFar", { dates: days });
}

export interface CalculationPeriodText {
  dates: string;
  figure: string;
  /** How the figure was reached, or why there is none. */
  why: string[];
}

export function calculationPeriodText(
  { dates, figure }: CalculationPeriod,
  source: Pick<FormulaSource, "fields">,
  locale?: string,
): CalculationPeriodText {
  const shown = datesText(dates);
  switch (figure.state) {
    case "no_time":
      return {
        dates: shown,
        figure: t("session.report-formula.noResult"),
        why: [t("session.report-calculation.noTimeWhy")],
      };
    case "unavailable":
      return {
        dates: shown,
        figure: t("session.report-formula.unknown"),
        why: [
          figure.reason === "before_history"
            ? t("session.report-calculation.beforeHistoryWhy")
            : t("session.report-calculation.incompleteHistoryWhy"),
        ],
      };
    default:
      return {
        dates: shown,
        figure: formulaOutcomeText(figure, locale),
        why: explainFormula(figure, source, locale),
      };
  }
}

export function calculationChangeText(
  change: FormulaFigure | null,
  locale?: string,
): string {
  if (change === null) return t("session.report-calculation.cannotCompare");
  if (change.value === "0") return t("session.report-calculation.noChange");
  const down = change.value.startsWith("-");
  const value = down ? change.value.slice(1) : change.value;
  const amount =
    change.unit.kind === "percent"
      ? t("session.report-calculation.points", {
          count: Number(value),
          value: formulaDecimalText(value, locale),
        })
      : formulaAmountText({ state: "known", value, unit: change.unit }, locale);
  return down
    ? t("session.report-calculation.down", { amount })
    : t("session.report-calculation.up", { amount });
}

/** Why there are no periods to show. */
export function calculationStateText(
  comparison: Exclude<CalculationComparison, { state: "dated" }>,
): string {
  switch (comparison.state) {
    case "live":
      return t("session.report-calculation.live");
    case "not_started": {
      const day = dayWithYear(comparison.from);
      return comparison.which === "period"
        ? t("session.report-calculation.periodNotStarted", { day })
        : t("session.report-calculation.comparisonNotStarted", { day });
    }
    default:
      return formulaOutcomeText(comparison);
  }
}
