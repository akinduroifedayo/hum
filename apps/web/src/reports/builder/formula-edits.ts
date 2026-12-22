import { t } from "@hum/i18n/web";
import {
  type Formula,
  type FormulaCondition,
  type FormulaExpression,
  type FormulaFunction,
  type FormulaSource,
  formulaExpressionText,
  formulaProblemText,
  parseReportCalculation,
  previewFormula,
  type ReportCalculation,
  type ReportMeasure,
  ReportProblem,
  reportFormulaInputs,
} from "@hum/session";

export type FormulaInputs = Pick<FormulaSource, "counts" | "fields">;
export type ExpressionKind = FormulaExpression["kind"];
export type ConditionKind = FormulaCondition["kind"];
/** What a part of a formula may read: totals, one record, or the formula's own figure. */
export type FormulaPlace = "total" | "record" | "format";

const ZERO: FormulaExpression = {
  kind: "number",
  value: "0",
  unit: { kind: "number" },
};

const fieldIn = ({ fields }: FormulaInputs): FormulaExpression => {
  const [first] = fields;
  return first ? { kind: "field", field: first.id } : ZERO;
};

const plainPart = (
  inputs: FormulaInputs,
  place: FormulaPlace,
): FormulaExpression =>
  place === "record"
    ? fieldIn(inputs)
    : place === "format"
      ? { kind: "result" }
      : { kind: "count", where: null };

const PER_RECORD: readonly FormulaFunction[] = [
  "add",
  "subtract",
  "multiply",
  "if",
];

/** The functions that can stand here; totals can't go inside totals. */
export const allowsFunction = (
  kind: FormulaFunction,
  place: FormulaPlace,
): boolean => place === "total" || PER_RECORD.includes(kind);

/** Another kind of part, keeping what both kinds have. */
export function changeExpression(
  now: FormulaExpression,
  kind: ExpressionKind,
  inputs: FormulaInputs,
  place: FormulaPlace,
): FormulaExpression {
  if (now.kind === kind) return now;
  const part = plainPart(inputs, place);
  const where = "where" in now ? now.where : null;
  switch (kind) {
    case "number":
      return ZERO;
    case "field":
      return fieldIn(inputs);
    case "result":
      return { kind };
    case "count":
      return { kind, where };
    case "sum":
    case "average":
    case "smallest":
    case "largest":
      return { kind, of: "of" in now ? now.of : fieldIn(inputs), where };
    case "if":
      return {
        kind,
        when: newCondition("compare", inputs, place),
        yes: now,
        no: ZERO,
      };
    default:
      return "left" in now
        ? { kind, left: now.left, right: now.right }
        : { kind, left: now, right: part };
  }
}

export function newCondition(
  kind: ConditionKind,
  inputs: FormulaInputs,
  place: FormulaPlace,
): FormulaCondition {
  const of = plainPart(inputs, place);
  switch (kind) {
    case "compare":
      return { kind, left: of, op: "gt", right: ZERO };
    case "range":
      return {
        kind,
        of,
        from: { value: "0", inclusive: true },
        to: { value: "10", inclusive: true },
      };
    case "known":
      return { kind, of };
    case "class":
      return { kind, name: "" };
    case "and":
    case "or":
      return { kind, of: [newCondition("compare", inputs, place)] };
  }
}

export const newCalculation = (name: string): ReportCalculation => ({
  name,
  description: null,
  formula: {
    expression: { kind: "count", where: null },
    classes: null,
    formats: [],
  },
  comparison: { kind: "none" },
});

export type CalculationCheck =
  | { state: "ready"; calculation: ReportCalculation; words: string }
  | { state: "problem"; why: string };

export const formulaWords = (
  { expression }: Formula,
  inputs: FormulaInputs,
): string => formulaExpressionText(expression, inputs);

/** Whether the calculation can be kept, in words either way. */
export function checkCalculation(
  given: ReportCalculation,
  measure: ReportMeasure,
): CalculationCheck {
  const inputs = reportFormulaInputs(measure);
  if (!inputs)
    return { state: "problem", why: t("web.report-builder.formula.notHere") };
  const tried = previewFormula(given.formula, { ...inputs, records: [] });
  if (tried.state === "invalid")
    return { state: "problem", why: formulaProblemText(tried.problem) };
  try {
    const calculation = parseReportCalculation(given, measure);
    return {
      state: "ready",
      calculation,
      words: formulaWords(calculation.formula, inputs),
    };
  } catch (err) {
    if (!(err instanceof ReportProblem)) throw err;
    return {
      state: "problem",
      why:
        given.name.trim() === ""
          ? t("web.report-builder.formula.needsName")
          : t("web.report-builder.formula.refused"),
    };
  }
}
