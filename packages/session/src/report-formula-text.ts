import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type {
  FormulaAmount,
  FormulaBound,
  FormulaComparison,
  FormulaCondition,
  FormulaExpression,
  FormulaFunction,
  FormulaOutcome,
  FormulaProblemDetail,
  FormulaRange,
  FormulaSource,
  FormulaStep,
  FormulaUnit,
} from "./report-formula.ts";

export interface FormulaFunctionChoice {
  kind: FormulaFunction;
  name: string;
  help: string;
}

const functions = perLanguage(() => ({
  basic: [
    {
      kind: "count",
      name: t("session.report-formula.count"),
      help: t("session.report-formula.count.help"),
    },
    {
      kind: "sum",
      name: t("session.report-formula.sum"),
      help: t("session.report-formula.sum.help"),
    },
    {
      kind: "average",
      name: t("session.report-formula.average"),
      help: t("session.report-formula.average.help"),
    },
    {
      kind: "add",
      name: t("session.report-formula.add"),
      help: t("session.report-formula.add.help"),
    },
    {
      kind: "subtract",
      name: t("session.report-formula.subtract"),
      help: t("session.report-formula.subtract.help"),
    },
    {
      kind: "multiply",
      name: t("session.report-formula.multiply"),
      help: t("session.report-formula.multiply.help"),
    },
    {
      kind: "divide",
      name: t("session.report-formula.divide"),
      help: t("session.report-formula.divide.help"),
    },
    {
      kind: "percentage",
      name: t("session.report-formula.percentage"),
      help: t("session.report-formula.percentage.help"),
    },
  ] satisfies FormulaFunctionChoice[],
  advanced: [
    {
      kind: "smallest",
      name: t("session.report-formula.smallest"),
      help: t("session.report-formula.smallest.help"),
    },
    {
      kind: "largest",
      name: t("session.report-formula.largest"),
      help: t("session.report-formula.largest.help"),
    },
    {
      kind: "if",
      name: t("session.report-formula.if"),
      help: t("session.report-formula.if.help"),
    },
  ] satisfies FormulaFunctionChoice[],
}));

/** What an author can choose from; the advanced ones only once asked for. */
export function formulaFunctions(advanced: boolean): FormulaFunctionChoice[] {
  const { basic, advanced: more } = functions;
  return advanced ? [...basic, ...more] : [...basic];
}

const unitWords = perLanguage(() => ({
  number: t("session.report-formula.unit.number"),
  percent: t("session.report-formula.unit.percent"),
  hours: t("session.report-formula.unit.hours"),
  work_orders: t("session.report-formula.unit.work_orders"),
  records: t("session.report-formula.unit.records"),
}));

const perWords = perLanguage(() => ({
  hours: t("session.report-formula.per.hours"),
  work_orders: t("session.report-formula.per.work_orders"),
  records: t("session.report-formula.per.records"),
}));

export function formulaUnitText(unit: FormulaUnit): string {
  if (unit.kind === "money") return unit.currency;
  if (unit.kind !== "rate") return unitWords[unit.kind];
  return t("session.report-formula.rate", {
    amount: formulaUnitText(unit.over),
    per: perWords[unit.per],
  });
}

const decimalFormats = new Map<string, Intl.NumberFormat>();

/** Formats decimal text without a JS number, which would round long values. */
export function formulaDecimalText(
  value: string,
  locale?: string,
  options: Intl.NumberFormatOptions = { maximumFractionDigits: 4 },
): string {
  const key = JSON.stringify([locale, options]);
  let format = decimalFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    decimalFormats.set(key, format);
  }
  return format.format(value as `${number}`);
}

/** Decimal text with its unit, as the reader's language writes numbers. */
function figureText(value: string, unit: FormulaUnit, locale?: string): string {
  const counted = () => ({
    count: Number(value),
    value: formulaDecimalText(value, locale, {
      maximumFractionDigits: 4,
      useGrouping: false,
    }),
  });
  switch (unit.kind) {
    case "money":
      return formulaDecimalText(value, locale, {
        style: "currency",
        currency: unit.currency,
      });
    case "rate":
      return t("session.report-formula.rate", {
        amount: figureText(value, unit.over, locale),
        per: perWords[unit.per],
      });
    case "work_orders":
      return t("session.report-formula.workOrderAmount", counted());
    case "records":
      return t("session.report-formula.recordAmount", counted());
  }
  const plain = formulaDecimalText(value, locale);
  if (unit.kind === "hours")
    return t("session.backlog.hours", { hours: plain });
  return unit.kind === "percent"
    ? t("session.report-formula.percent", { value: plain })
    : plain;
}

export function formulaAmountText(
  amount: FormulaAmount,
  locale?: string,
): string {
  switch (amount.state) {
    case "known":
      return figureText(amount.value, amount.unit, locale);
    case "missing":
      return t("session.report-formula.unknown");
    case "no_result":
      return t("session.report-formula.noResult");
  }
}

export function formulaProblemText(problem: FormulaProblemDetail): string {
  switch (problem.kind) {
    case "malformed":
      return t("session.report-formula.problem.malformed");
    case "too_large":
      return t("session.report-formula.problem.too_large");
    case "number":
      return t("session.report-formula.problem.number");
    case "name":
      return t("session.report-formula.problem.name");
    case "range":
      return t("session.report-formula.problem.range");
    case "classes":
      return t("session.report-formula.problem.classes");
    case "unknown_class":
      return t("session.report-formula.problem.unknown_class");
    case "unknown_field":
      return t("session.report-formula.problem.unknown_field");
    case "needs_total":
      return t("session.report-formula.problem.needs_total");
    case "nested_total":
      return t("session.report-formula.problem.nested_total");
    case "ratio_per_record":
      return t("session.report-formula.problem.ratio_per_record");
    case "units_differ":
      return t("session.report-formula.problem.units_differ", {
        left: formulaUnitText(problem.left),
        right: formulaUnitText(problem.right),
      });
    case "units_unsupported":
      return t("session.report-formula.problem.units_unsupported", {
        left: formulaUnitText(problem.left),
        right: formulaUnitText(problem.right),
      });
  }
}

/** The headline: a figure, or the one reason there isn't one. */
export function formulaOutcomeText(
  outcome: FormulaOutcome,
  locale?: string,
): string {
  switch (outcome.state) {
    case "restricted":
      return t("session.report-formula.restricted");
    case "invalid":
      return formulaProblemText(outcome.problem);
    default:
      return formulaAmountText(outcome, locale);
  }
}

function comparisonText(
  op: FormulaComparison,
  sides: { left: string; right: string },
): string {
  switch (op) {
    case "lt":
      return t("session.report-formula.compare.lt", sides);
    case "lte":
      return t("session.report-formula.compare.lte", sides);
    case "eq":
      return t("session.report-formula.compare.eq", sides);
    case "neq":
      return t("session.report-formula.compare.neq", sides);
    case "gte":
      return t("session.report-formula.compare.gte", sides);
    case "gt":
      return t("session.report-formula.compare.gt", sides);
  }
}

function rangeText(
  { from, to }: FormulaRange,
  figure: (bound: FormulaBound) => string,
): string {
  const low =
    from &&
    (from.inclusive
      ? t("session.report-formula.range.atLeast", { value: figure(from) })
      : t("session.report-formula.range.above", { value: figure(from) }));
  const high =
    to &&
    (to.inclusive
      ? t("session.report-formula.range.atMost", { value: figure(to) })
      : t("session.report-formula.range.below", { value: figure(to) }));
  return low && high
    ? t("session.report-formula.range.both", { low, high })
    : (low ?? high ?? "");
}

function wordsFor(source: Pick<FormulaSource, "fields">, locale?: string) {
  const labelOf = (id: string) =>
    source.fields.find((field) => field.id === id)?.label ??
    t("session.report-formula.goneField");

  function expression(from: FormulaExpression): string {
    switch (from.kind) {
      case "number":
        return figureText(from.value, from.unit, locale);
      case "field":
        return labelOf(from.field);
      case "result":
        return t("session.report-formula.result");
      case "count":
        return filtered(t("session.report-formula.countOf"), from.where);
      case "sum":
        return filtered(
          t("session.report-formula.sumOf", { of: expression(from.of) }),
          from.where,
        );
      case "average":
        return filtered(
          t("session.report-formula.averageOf", { of: expression(from.of) }),
          from.where,
        );
      case "smallest":
        return filtered(
          t("session.report-formula.smallestOf", { of: expression(from.of) }),
          from.where,
        );
      case "largest":
        return filtered(
          t("session.report-formula.largestOf", { of: expression(from.of) }),
          from.where,
        );
      case "if":
        return t("session.report-formula.ifOf", {
          when: condition(from.when),
          yes: expression(from.yes),
          no: expression(from.no),
        });
    }
    const left = operand(from.left);
    const right = operand(from.right);
    switch (from.kind) {
      case "add":
        return `${left} + ${right}`;
      case "subtract":
        return `${left} − ${right}`;
      case "multiply":
        return `${left} × ${right}`;
      case "divide":
        return `${left} ÷ ${right}`;
      case "percentage":
        return t("session.report-formula.percentageOf", { left, right });
    }
  }

  const operand = (from: FormulaExpression): string =>
    "left" in from || from.kind === "if"
      ? `(${expression(from)})`
      : expression(from);

  const filtered = (value: string, where: FormulaCondition | null): string =>
    where
      ? t("session.report-formula.where", { value, when: condition(where) })
      : value;

  function condition(from: FormulaCondition): string {
    switch (from.kind) {
      case "compare":
        return comparisonText(from.op, {
          left: operand(from.left),
          right: operand(from.right),
        });
      case "range":
        return t("session.report-formula.range", {
          value: operand(from.of),
          range: rangeText(from, plainBound),
        });
      case "known":
        return t("session.report-formula.known", { value: operand(from.of) });
      case "class":
        return t("session.report-formula.class", { name: from.name });
      default:
        return from.of
          .map((each) =>
            each.kind === "and" || each.kind === "or"
              ? `(${condition(each)})`
              : condition(each),
          )
          .join(
            from.kind === "and"
              ? t("session.report-formula.and")
              : t("session.report-formula.or"),
          );
    }
  }

  const plainBound = ({ value }: FormulaBound) =>
    figureText(value, { kind: "number" }, locale);

  return { expression, condition };
}

/** A formula or one of its steps in words, for a reader to check. */
export const formulaExpressionText = (
  expression: FormulaExpression,
  source: Pick<FormulaSource, "fields">,
  locale?: string,
): string => wordsFor(source, locale).expression(expression);

export const formulaConditionText = (
  condition: FormulaCondition,
  source: Pick<FormulaSource, "fields">,
  locale?: string,
): string => wordsFor(source, locale).condition(condition);

function stepText(
  { expression, amount, records, known }: FormulaStep,
  source: Pick<FormulaSource, "fields">,
  locale?: string,
): string {
  const parts = [
    t("session.report-formula.step", {
      what: formulaExpressionText(expression, source, locale),
      amount: formulaAmountText(amount, locale),
    }),
  ];
  if (records && records.missing > 0)
    parts.push(
      t("session.report-formula.stepMissing", { count: records.missing }),
    );
  else if (records)
    parts.push(t("session.report-formula.stepFrom", { count: records.used }));
  if (known !== null)
    parts.push(
      t("session.report-formula.stepKnown", {
        amount: figureText(known, amount.unit, locale),
      }),
    );
  return parts.length > 1 ? `${parts.join(". ")}.` : parts.join("");
}

/** How the figure was reached, one line a step, ending with what it means. */
export function explainFormula(
  outcome: FormulaOutcome,
  source: Pick<FormulaSource, "fields">,
  locale?: string,
): string[] {
  if (outcome.state === "restricted")
    return [t("session.report-formula.restrictedWhy")];
  if (outcome.state === "invalid") return [formulaProblemText(outcome.problem)];
  const lines = outcome.steps.map((step) => stepText(step, source, locale));
  if (outcome.state === "missing")
    return [...lines, t("session.report-formula.missingWhy")];
  if (outcome.state === "no_result")
    return [
      ...lines,
      outcome.reason === "no_records"
        ? t("session.report-formula.noRecordsWhy")
        : t("session.report-formula.divideByZeroWhy"),
    ];
  const { class: found, unit } = outcome;
  return found
    ? [
        ...lines,
        t("session.report-formula.classIs", {
          name: found.name,
          range: rangeText(found, ({ value }) =>
            figureText(value, unit, locale),
          ),
        }),
      ]
    : lines;
}
