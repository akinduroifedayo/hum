import { isObject, SessionViewError } from "./parse.ts";

export const FORMULA_LIMITS = {
  depth: 12,
  nodes: 100,
  /** Classes, formats, or conditions joined by one AND or OR. */
  choices: 10,
  name: 40,
} as const;

const countUnits = ["work_orders", "records"] as const;
const plainUnits = ["number", "percent", "hours", ...countUnits] as const;
type PerUnit = "hours" | (typeof countUnits)[number];

export type FormulaBaseUnit =
  | { readonly kind: (typeof plainUnits)[number] }
  | { readonly kind: "money"; readonly currency: string };
export type FormulaUnit =
  | FormulaBaseUnit
  | {
      readonly kind: "rate";
      readonly over: FormulaBaseUnit;
      readonly per: PerUnit;
    };

const totalKinds = ["sum", "average", "smallest", "largest"] as const;
const mathKinds = [
  "add",
  "subtract",
  "multiply",
  "divide",
  "percentage",
] as const;
const expressionKinds = [
  "number",
  "field",
  "result",
  "count",
  ...totalKinds,
  ...mathKinds,
  "if",
] as const;
const conditionKinds = [
  "compare",
  "range",
  "known",
  "class",
  "and",
  "or",
] as const;
const comparisons = ["lt", "lte", "eq", "neq", "gte", "gt"] as const;
export const formulaTones = ["good", "attention", "critical"] as const;

export type FormulaComparison = (typeof comparisons)[number];
export type FormulaTone = (typeof formulaTones)[number];
export type FormulaFunction = Exclude<
  (typeof expressionKinds)[number],
  "number" | "field" | "result"
>;

export type FormulaExpression =
  | {
      readonly kind: "number";
      /** Decimal text, so nothing is lost before the arithmetic. */
      readonly value: string;
      readonly unit: FormulaBaseUnit;
    }
  /** One record's own value: only inside a total or a total's `where`. */
  | { readonly kind: "field"; readonly field: string }
  /** The formula's own figure as shown: only inside a format. */
  | { readonly kind: "result" }
  | { readonly kind: "count"; readonly where: FormulaCondition | null }
  | {
      readonly kind: (typeof totalKinds)[number];
      readonly of: FormulaExpression;
      readonly where: FormulaCondition | null;
    }
  | {
      readonly kind: (typeof mathKinds)[number];
      readonly left: FormulaExpression;
      readonly right: FormulaExpression;
    }
  | {
      readonly kind: "if";
      readonly when: FormulaCondition;
      readonly yes: FormulaExpression;
      readonly no: FormulaExpression;
    };

export interface FormulaBound {
  readonly value: string;
  readonly inclusive: boolean;
}
/** In the unit of what it bounds; null leaves that end open. */
export interface FormulaRange {
  readonly from: FormulaBound | null;
  readonly to: FormulaBound | null;
}

export type FormulaCondition =
  | {
      readonly kind: "compare";
      readonly left: FormulaExpression;
      readonly op: FormulaComparison;
      readonly right: FormulaExpression;
    }
  | ({
      readonly kind: "range";
      readonly of: FormulaExpression;
    } & FormulaRange)
  /** Whether a value is there at all: the one way to leave missing ones out. */
  | { readonly kind: "known"; readonly of: FormulaExpression }
  /** The formula's own class: only inside a format. */
  | { readonly kind: "class"; readonly name: string }
  | { readonly kind: "and" | "or"; readonly of: readonly FormulaCondition[] };

/** Each class ends where the next begins, so none overlap or leave a gap. */
export interface FormulaClasses {
  readonly bands: readonly {
    readonly name: string;
    readonly to: FormulaBound;
  }[];
  readonly above: string;
}

/** The label says what the tone shows, for a reader who can't see colour. */
export interface FormulaFormat {
  readonly tone: FormulaTone;
  readonly label: string;
}

export interface Formula {
  readonly expression: FormulaExpression;
  readonly classes: FormulaClasses | null;
  /** The first one that holds applies. */
  readonly formats: readonly (FormulaFormat & {
    readonly when: FormulaCondition;
  })[];
}

export type FormulaProblemDetail =
  | {
      kind:
        | "malformed"
        | "too_large"
        | "number"
        | "name"
        | "range"
        | "classes"
        | "unknown_class"
        | "unknown_field"
        | "needs_total"
        | "nested_total"
        | "ratio_per_record";
    }
  | {
      kind: "units_differ" | "units_unsupported";
      left: FormulaUnit;
      right: FormulaUnit;
    };

/** A formula Hum can't work out: refused, never repaired. */
export class FormulaProblem extends SessionViewError {
  readonly problem: FormulaProblemDetail;
  constructor(problem: FormulaProblemDetail) {
    super(problem.kind);
    this.problem = problem;
  }
}

function refuse(problem: FormulaProblemDetail): never {
  throw new FormulaProblem(problem);
}

interface Ratio {
  num: bigint;
  /** Always above zero. */
  den: bigint;
}

const whole = (value: number): Ratio => ({ num: BigInt(value), den: 1n });

function reduced(num: bigint, den: bigint): Ratio {
  let a = num < 0n ? -num : num;
  let b = den < 0n ? -den : den;
  while (b > 0n) [a, b] = [b, a % b];
  const by = den < 0n ? -a : a;
  return { num: num / by, den: den / by };
}

const plus = (a: Ratio, b: Ratio): Ratio =>
  a.den === b.den
    ? { num: a.num + b.num, den: a.den }
    : reduced(a.num * b.den + b.num * a.den, a.den * b.den);
const minus = (a: Ratio, b: Ratio): Ratio =>
  plus(a, { num: -b.num, den: b.den });
const times = (a: Ratio, b: Ratio): Ratio =>
  reduced(a.num * b.num, a.den * b.den);
const over = (a: Ratio, b: Ratio): Ratio =>
  reduced(a.num * b.den, a.den * b.num);

function order(a: Ratio, b: Ratio): -1 | 0 | 1 {
  const gap = a.num * b.den - b.num * a.den;
  return gap < 0n ? -1 : gap > 0n ? 1 : 0;
}

function ratioOf(decimal: string): Ratio {
  const [, sign = "", units = "0", part = ""] =
    /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal) ?? [];
  const num = BigInt(units + part);
  return { num: sign ? -num : num, den: 10n ** BigInt(part.length) };
}

function placesOf(unit: FormulaUnit): number {
  switch (unit.kind) {
    case "number":
      return 2;
    case "money":
      return (
        new Intl.NumberFormat("en", {
          style: "currency",
          currency: unit.currency,
        }).resolvedOptions().maximumFractionDigits ?? 2
      );
    case "rate":
      return placesOf(unit.over);
    default:
      return 1;
  }
}

/** The figure as shown: rounded once, halves away from zero as money is. */
function shownText({ num, den }: Ratio, unit: FormulaUnit): string {
  const places = placesOf(unit);
  const scale = 10n ** BigInt(places);
  const abs = num < 0n ? -num : num;
  const rounded = (2n * abs * scale + den) / (2n * den);
  const part = (rounded % scale)
    .toString()
    .padStart(places, "0")
    .replace(/0+$/, "");
  const text = `${rounded / scale}${part && `.${part}`}`;
  return num < 0n && rounded > 0n ? `-${text}` : text;
}

function within(value: Ratio, { from, to }: FormulaRange): boolean {
  const passes = (bound: FormulaBound | null, side: -1 | 1) => {
    if (bound === null) return true;
    const at = order(value, ratioOf(bound.value));
    return at === side || (at === 0 && bound.inclusive);
  };
  return passes(from, 1) && passes(to, -1);
}

const LITERAL = /^-?\d{1,12}(\.\d{1,4})?$/;
const RECORDED = /^-?\d{1,18}(\.\d{1,6})?$/;
const FIELD = /^[a-z][a-z0-9_]{0,39}$/;
const CURRENCY = /^[A-Z]{3}$/;

function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    refuse({ kind: "malformed" });
  return value as Record<K, unknown>;
}

function oneOf<T extends string>(value: unknown, known: readonly T[]): T {
  return known.find((each) => each === value) ?? refuse({ kind: "malformed" });
}

const kindOf = <T extends string>(value: unknown, known: readonly T[]): T =>
  oneOf(isObject(value) ? value.kind : null, known);

function choicesOf(value: unknown): unknown[] {
  if (!Array.isArray(value)) refuse({ kind: "malformed" });
  if (value.length > FORMULA_LIMITS.choices) refuse({ kind: "too_large" });
  return value;
}

function numberOf(value: unknown): string {
  if (typeof value !== "string" || !LITERAL.test(value))
    refuse({ kind: "number" });
  return value;
}

function nameOf(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (
    name.length === 0 ||
    name.length > FORMULA_LIMITS.name ||
    /[\p{Cc}\p{Cs}]/u.test(name)
  )
    refuse({ kind: "name" });
  return name;
}

function unitOf(value: unknown): FormulaBaseUnit {
  if (!isObject(value) || value.kind !== "money")
    return { kind: oneOf(exactly(value, ["kind"]).kind, plainUnits) };
  const { currency } = exactly(value, ["kind", "currency"]);
  if (typeof currency !== "string" || !CURRENCY.test(currency))
    refuse({ kind: "malformed" });
  return { kind: "money", currency };
}

function boundOf(value: unknown): FormulaBound {
  const given = exactly(value, ["value", "inclusive"]);
  const { inclusive } = given;
  if (typeof inclusive !== "boolean") refuse({ kind: "malformed" });
  return { value: numberOf(given.value), inclusive };
}

function rangeOf(given: { from: unknown; to: unknown }): FormulaRange {
  const from = given.from === null ? null : boundOf(given.from);
  const to = given.to === null ? null : boundOf(given.to);
  if (!from && !to) refuse({ kind: "range" });
  if (from && to) {
    const at = order(ratioOf(from.value), ratioOf(to.value));
    if (at > 0 || (at === 0 && !(from.inclusive && to.inclusive)))
      refuse({ kind: "range" });
  }
  return { from, to };
}

type Place = "record" | "total" | "format";

function formulaReader() {
  let nodes = 0;
  function enter(depth: number) {
    nodes += 1;
    if (nodes > FORMULA_LIMITS.nodes || depth > FORMULA_LIMITS.depth)
      refuse({ kind: "too_large" });
  }

  function expression(
    value: unknown,
    place: Place,
    depth: number,
  ): FormulaExpression {
    enter(depth);
    const inner = depth + 1;
    const whereOf = (where: unknown) =>
      where === null ? null : condition(where, "record", inner);
    const kind = kindOf(value, expressionKinds);
    switch (kind) {
      case "number": {
        const given = exactly(value, ["kind", "value", "unit"]);
        return { kind, value: numberOf(given.value), unit: unitOf(given.unit) };
      }
      case "field": {
        const { field } = exactly(value, ["kind", "field"]);
        if (typeof field !== "string" || !FIELD.test(field))
          refuse({ kind: "malformed" });
        if (place !== "record") refuse({ kind: "needs_total" });
        return { kind, field };
      }
      case "result":
        exactly(value, ["kind"]);
        if (place !== "format") refuse({ kind: "malformed" });
        return { kind };
      case "count": {
        const given = exactly(value, ["kind", "where"]);
        if (place === "record") refuse({ kind: "nested_total" });
        return { kind, where: whereOf(given.where) };
      }
      case "sum":
      case "average":
      case "smallest":
      case "largest": {
        const given = exactly(value, ["kind", "of", "where"]);
        if (place === "record") refuse({ kind: "nested_total" });
        return {
          kind,
          of: expression(given.of, "record", inner),
          where: whereOf(given.where),
        };
      }
      case "if": {
        const given = exactly(value, ["kind", "when", "yes", "no"]);
        return {
          kind,
          when: condition(given.when, place, inner),
          yes: expression(given.yes, place, inner),
          no: expression(given.no, place, inner),
        };
      }
      default: {
        const given = exactly(value, ["kind", "left", "right"]);
        if (place === "record" && (kind === "divide" || kind === "percentage"))
          refuse({ kind: "ratio_per_record" });
        return {
          kind,
          left: expression(given.left, place, inner),
          right: expression(given.right, place, inner),
        };
      }
    }
  }

  function condition(
    value: unknown,
    place: Place,
    depth: number,
  ): FormulaCondition {
    enter(depth);
    const inner = depth + 1;
    const kind = kindOf(value, conditionKinds);
    switch (kind) {
      case "compare": {
        const given = exactly(value, ["kind", "left", "op", "right"]);
        return {
          kind,
          left: expression(given.left, place, inner),
          op: oneOf(given.op, comparisons),
          right: expression(given.right, place, inner),
        };
      }
      case "range": {
        const given = exactly(value, ["kind", "of", "from", "to"]);
        return {
          kind,
          of: expression(given.of, place, inner),
          ...rangeOf(given),
        };
      }
      case "known":
        return {
          kind,
          of: expression(exactly(value, ["kind", "of"]).of, place, inner),
        };
      case "class": {
        const { name } = exactly(value, ["kind", "name"]);
        if (place !== "format") refuse({ kind: "malformed" });
        return { kind, name: nameOf(name) };
      }
      default: {
        const of = choicesOf(exactly(value, ["kind", "of"]).of);
        if (of.length < 2) refuse({ kind: "malformed" });
        return { kind, of: of.map((each) => condition(each, place, inner)) };
      }
    }
  }

  return { expression, condition };
}

function classesOf(value: unknown): FormulaClasses {
  const given = exactly(value, ["bands", "above"]);
  const bands = choicesOf(given.bands).map((each) => {
    const band = exactly(each, ["name", "to"]);
    return { name: nameOf(band.name), to: boundOf(band.to) };
  });
  const above = nameOf(given.above);
  const names = [...bands.map(({ name }) => name), above];
  const rising = bands.every((band, n) => {
    const next = bands[n + 1];
    return !next || order(ratioOf(band.to.value), ratioOf(next.to.value)) < 0;
  });
  if (
    bands.length === 0 ||
    !rising ||
    new Set(names.map((name) => name.toLowerCase())).size !== names.length
  )
    refuse({ kind: "classes" });
  return { bands, above };
}

/** Reads a formula from anywhere, within `FORMULA_LIMITS`. */
export function parseFormula(value: unknown): Formula {
  const given = exactly(value, ["expression", "classes", "formats"]);
  const read = formulaReader();
  return {
    expression: read.expression(given.expression, "total", 1),
    classes: given.classes === null ? null : classesOf(given.classes),
    formats: choicesOf(given.formats).map((each) => {
      const format = exactly(each, ["when", "tone", "label"]);
      return {
        when: read.condition(format.when, "format", 1),
        tone: oneOf(format.tone, formulaTones),
        label: nameOf(format.label),
      };
    }),
  };
}

export interface FormulaField {
  readonly id: string;
  readonly label: string;
  readonly unit: FormulaBaseUnit;
  /** This reader's access now. Hum never reads a restricted field's values. */
  readonly access: "allowed" | "restricted";
}

export interface FormulaRecord {
  readonly id: string;
  /** Decimal text by field. Null or absent is missing, never zero. */
  readonly values: Readonly<Record<string, string | null>>;
}

/** The records one figure covers: a whole chart's, one group's, or just one. */
export interface FormulaSource {
  /** What one record is, so a count has a unit. */
  readonly counts: (typeof countUnits)[number];
  readonly fields: readonly FormulaField[];
  readonly records: readonly FormulaRecord[];
}

export type FormulaNoResult = "no_records" | "divide_by_zero";
type Unanswered =
  | { state: "missing" }
  | { state: "no_result"; reason: FormulaNoResult };
type Reading<T> = { state: "known"; value: T } | Unanswered;

/** A figure as shown, in decimal text, or why there is none. */
export type FormulaAmount = Reading<string> & { unit: FormulaUnit };

/** One part of the working: data to show, never anything to run. */
export interface FormulaStep {
  expression: FormulaExpression;
  amount: FormulaAmount;
  /** For a total: the records it used, and those missing a value it needs. */
  records: { used: number; missing: number } | null;
  /** For a sum with values missing: what the known ones come to. */
  known: string | null;
}

export interface FormulaClass extends FormulaRange {
  name: string;
}

export type FormulaOutcome =
  | ({ state: "known"; value: string; unit: FormulaUnit } & {
      class: FormulaClass | null;
      format: FormulaFormat | null;
      steps: FormulaStep[];
    })
  | (Unanswered & { unit: FormulaUnit; steps: FormulaStep[] })
  /** Carries nothing else, so nothing about the hidden data can show. */
  | { state: "restricted" }
  | { state: "invalid"; problem: FormulaProblemDetail };

const answered = <T>(value: T): Reading<T> => ({ state: "known", value });
const MISSING: Unanswered = { state: "missing" };

/** Missing wins: once it is recorded there may be a result after all. */
function firstUnanswered(
  readings: readonly Reading<unknown>[],
): Unanswered | null {
  let found: Unanswered | null = null;
  for (const reading of readings) {
    if (reading.state === "missing") return reading;
    if (reading.state === "no_result") found ??= reading;
  }
  return found;
}

function both<T, R>(
  a: Reading<T>,
  b: Reading<T>,
  use: (a: T, b: T) => Reading<R>,
): Reading<R> {
  return a.state === "known" && b.state === "known"
    ? use(a.value, b.value)
    : (firstUnanswered([a, b]) ?? MISSING);
}

function unitKey(unit: FormulaUnit): string {
  if (unit.kind === "rate") return `${unitKey(unit.over)}/${unit.per}`;
  return unit.kind === "money" ? unit.currency : unit.kind;
}

const sameUnit = (left: FormulaUnit, right: FormulaUnit) =>
  unitKey(left) === unitKey(right);

function sharedUnit(left: FormulaUnit, right: FormulaUnit): FormulaUnit {
  if (!sameUnit(left, right)) refuse({ kind: "units_differ", left, right });
  return left;
}

/** `percent` marks 20% of $500: the percentage is a share, not a count. */
function productUnit(
  left: FormulaUnit,
  right: FormulaUnit,
): { unit: FormulaUnit; percent: boolean } {
  if (left.kind === "number") return { unit: right, percent: false };
  if (right.kind === "number") return { unit: left, percent: false };
  if (left.kind === "percent") return { unit: right, percent: true };
  if (right.kind === "percent") return { unit: left, percent: true };
  if (left.kind === "rate" && left.per === right.kind)
    return { unit: left.over, percent: false };
  if (right.kind === "rate" && right.per === left.kind)
    return { unit: right.over, percent: false };
  return refuse({ kind: "units_unsupported", left, right });
}

function quotientUnit(left: FormulaUnit, right: FormulaUnit): FormulaUnit {
  if (right.kind === "number") return left;
  if (sameUnit(left, right)) return { kind: "number" };
  if (
    left.kind !== "number" &&
    left.kind !== "percent" &&
    left.kind !== "rate" &&
    right.kind !== "percent" &&
    right.kind !== "money" &&
    right.kind !== "rate"
  )
    return { kind: "rate", over: left, per: right.kind };
  return refuse({ kind: "units_unsupported", left, right });
}

interface Scope {
  /** Just the one record while reading inside a total. */
  records: readonly FormulaRecord[];
  result: { value: Ratio; class: string | null } | null;
  steps: FormulaStep[] | null;
}
interface Compiled {
  unit: FormulaUnit;
  read: (scope: Scope) => Reading<Ratio>;
}
type Test = (scope: Scope) => Reading<boolean>;

const HUNDRED = whole(100);

function mathOf(
  kind: (typeof mathKinds)[number],
  left: FormulaUnit,
  right: FormulaUnit,
): { unit: FormulaUnit; run: (a: Ratio, b: Ratio) => Reading<Ratio> } {
  const divide = (a: Ratio, b: Ratio): Reading<Ratio> =>
    b.num === 0n
      ? { state: "no_result", reason: "divide_by_zero" }
      : answered(over(a, b));
  switch (kind) {
    case "add":
      return {
        unit: sharedUnit(left, right),
        run: (a, b) => answered(plus(a, b)),
      };
    case "subtract":
      return {
        unit: sharedUnit(left, right),
        run: (a, b) => answered(minus(a, b)),
      };
    case "multiply": {
      const { unit, percent } = productUnit(left, right);
      return {
        unit,
        run: (a, b) =>
          answered(percent ? over(times(a, b), HUNDRED) : times(a, b)),
      };
    }
    case "divide":
      return { unit: quotientUnit(left, right), run: divide };
    case "percentage":
      sharedUnit(left, right);
      return {
        unit: { kind: "percent" },
        run: (a, b) => divide(times(a, HUNDRED), b),
      };
  }
}

const holds: Record<FormulaComparison, (at: -1 | 0 | 1) => boolean> = {
  lt: (at) => at < 0,
  lte: (at) => at <= 0,
  eq: (at) => at === 0,
  neq: (at) => at !== 0,
  gte: (at) => at >= 0,
  gt: (at) => at > 0,
};

function combined(
  kind: (typeof totalKinds)[number],
  values: readonly Ratio[],
): Reading<Ratio> {
  if (kind === "sum") return answered(values.reduce(plus, whole(0)));
  const [first, ...rest] = values;
  if (!first) return { state: "no_result", reason: "no_records" };
  if (kind === "average")
    return answered(over(rest.reduce(plus, first), whole(values.length)));
  const side = kind === "smallest" ? -1 : 1;
  return answered(
    rest.reduce((best, each) => (order(each, best) === side ? each : best)),
  );
}

const amountOf = (reading: Reading<Ratio>, unit: FormulaUnit): FormulaAmount =>
  reading.state === "known"
    ? { state: "known", value: shownText(reading.value, unit), unit }
    : { ...reading, unit };

export interface FormulaFigure {
  readonly value: string;
  readonly unit: FormulaUnit;
}

/** From one figure to another, both as shown, so the three always agree. */
export function formulaChange(
  now: FormulaFigure,
  before: FormulaFigure,
): FormulaFigure {
  const unit = sharedUnit(now.unit, before.unit);
  const change = minus(ratioOf(now.value), ratioOf(before.value));
  return { value: shownText(change, unit), unit };
}

/** Settles every unit once, then reads as many records as there are. */
function formulaCompiler(
  { fields, counts }: Pick<FormulaSource, "fields" | "counts">,
  result: { unit: FormulaUnit; classes: readonly string[] } | null,
) {
  function total(
    from: Extract<FormulaExpression, { where: unknown }>,
  ): Compiled {
    const of = from.kind === "count" ? null : expression(from.of);
    const where = from.where && condition(from.where);
    const unit = of?.unit ?? { kind: counts };
    return {
      unit,
      read({ records, steps }) {
        const values: Ratio[] = [];
        let missing = 0;
        for (const record of records) {
          const own: Scope = { records: [record], result: null, steps: null };
          const chosen = where?.(own) ?? answered(true);
          if (chosen.state === "known" && !chosen.value) continue;
          const value = of ? of.read(own) : answered(whole(1));
          if (chosen.state === "known" && value.state === "known")
            values.push(value.value);
          else missing += 1;
        }
        const kind = from.kind === "count" ? "sum" : from.kind;
        const found = combined(kind, values);
        const reading = missing > 0 ? MISSING : found;
        steps?.push({
          expression: from,
          amount: amountOf(reading, unit),
          records: { used: values.length, missing },
          known:
            missing > 0 &&
            values.length > 0 &&
            from.kind === "sum" &&
            found.state === "known"
              ? shownText(found.value, unit)
              : null,
        });
        return reading;
      },
    };
  }

  const noted = (from: FormulaExpression, { unit, read }: Compiled) => ({
    unit,
    read(scope: Scope) {
      const reading = read(scope);
      scope.steps?.push({
        expression: from,
        amount: amountOf(reading, unit),
        records: null,
        known: null,
      });
      return reading;
    },
  });

  function expression(from: FormulaExpression): Compiled {
    switch (from.kind) {
      case "number": {
        const value = answered(ratioOf(from.value));
        return { unit: from.unit, read: () => value };
      }
      case "field": {
        const field = fields.find(({ id }) => id === from.field);
        if (!field) return refuse({ kind: "unknown_field" });
        return {
          unit: field.unit,
          read({ records }) {
            const value = records[0]?.values[field.id] ?? null;
            if (value === null) return MISSING;
            if (!RECORDED.test(value))
              throw new SessionViewError("record value is not a decimal");
            return answered(ratioOf(value));
          },
        };
      }
      case "result":
        if (!result) return refuse({ kind: "malformed" });
        return {
          unit: result.unit,
          read: (scope) =>
            scope.result ? answered(scope.result.value) : MISSING,
        };
      case "count":
      case "sum":
      case "average":
      case "smallest":
      case "largest":
        return total(from);
      case "if": {
        const when = condition(from.when);
        const yes = expression(from.yes);
        const no = expression(from.no);
        return noted(from, {
          unit: sharedUnit(yes.unit, no.unit),
          read(scope) {
            const chosen = when(scope);
            if (chosen.state !== "known") return chosen;
            return (chosen.value ? yes : no).read(scope);
          },
        });
      }
      default: {
        const left = expression(from.left);
        const right = expression(from.right);
        const { unit, run } = mathOf(from.kind, left.unit, right.unit);
        return noted(from, {
          unit,
          read: (scope) => both(left.read(scope), right.read(scope), run),
        });
      }
    }
  }

  function condition(from: FormulaCondition): Test {
    switch (from.kind) {
      case "compare": {
        const left = expression(from.left);
        const right = expression(from.right);
        sharedUnit(left.unit, right.unit);
        return (scope) =>
          both(left.read(scope), right.read(scope), (a, b) =>
            answered(holds[from.op](order(a, b))),
          );
      }
      case "range": {
        const of = expression(from.of);
        return (scope) => {
          const value = of.read(scope);
          return value.state === "known"
            ? answered(within(value.value, from))
            : value;
        };
      }
      case "known": {
        const of = expression(from.of);
        return (scope) => answered(of.read(scope).state === "known");
      }
      case "class":
        if (!result?.classes.includes(from.name))
          return refuse({ kind: "unknown_class" });
        return (scope) => answered(scope.result?.class === from.name);
      default: {
        const tests = from.of.map(condition);
        const settles = from.kind === "or";
        return (scope) => {
          const readings = tests.map((test) => test(scope));
          return readings.some(
            (each) => each.state === "known" && each.value === settles,
          )
            ? answered(settles)
            : (firstUnanswered(readings) ?? answered(!settles));
        };
      }
    }
  }

  return { expression, condition };
}

function classRanges(classes: FormulaClasses | null): FormulaClass[] {
  if (!classes) return [];
  let from: FormulaBound | null = null;
  const ranges: FormulaClass[] = [];
  for (const { name, to } of classes.bands) {
    ranges.push({ name, from, to });
    from = { value: to.value, inclusive: !to.inclusive };
  }
  return [...ranges, { name: classes.above, from, to: null }];
}

/** The fields a formula needs, each once, wherever in it they are used. */
export function formulaFields(formula: Formula): string[] {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (isObject(node)) {
      if (node.kind === "field" && typeof node.field === "string")
        found.add(node.field);
      else Object.values(node).forEach(visit);
    }
  };
  visit(formula);
  return [...found];
}

function outcomeOf(formula: Formula, source: FormulaSource): FormulaOutcome {
  const used = formulaFields(formula).map(
    (id) =>
      source.fields.find((field) => field.id === id) ??
      refuse({ kind: "unknown_field" }),
  );
  if (used.some(({ access }) => access !== "allowed"))
    return { state: "restricted" };

  const { unit, read } = formulaCompiler(source, null).expression(
    formula.expression,
  );
  const ranges = classRanges(formula.classes);
  const rules = formulaCompiler(source, {
    unit,
    classes: ranges.map(({ name }) => name),
  });
  const formats = formula.formats.map(({ when, tone, label }) => ({
    test: rules.condition(when),
    format: { tone, label },
  }));

  const { records } = source;
  const steps: FormulaStep[] = [];
  const amount = amountOf(read({ records, result: null, steps }), unit);
  if (amount.state !== "known") return { ...amount, steps };

  const value = ratioOf(amount.value);
  const found = ranges.find((range) => within(value, range)) ?? null;
  const shown: Scope = {
    records,
    result: { value, class: found?.name ?? null },
    steps: null,
  };
  let format: FormulaFormat | null = null;
  for (const rule of formats) {
    const applies = rule.test(shown);
    if (applies.state === "known" && !applies.value) continue;
    if (applies.state === "known") format = rule.format;
    break;
  }
  return { ...amount, class: found, format, steps };
}

function attempt(run: () => FormulaOutcome): FormulaOutcome {
  try {
    return run();
  } catch (err) {
    if (err instanceof FormulaProblem)
      return { state: "invalid", problem: err.problem };
    throw err;
  }
}

const FIGURE = /^-?\d+(\.\d+)?$/;

function figureValueOf(value: unknown): string {
  if (typeof value !== "string" || !FIGURE.test(value))
    refuse({ kind: "number" });
  return value;
}

function anyUnitOf(value: unknown): FormulaUnit {
  if (!isObject(value) || value.kind !== "rate") return unitOf(value);
  const given = exactly(value, ["kind", "over", "per"]);
  return {
    kind: "rate",
    over: unitOf(given.over),
    per: oneOf(given.per, ["hours", ...countUnits]),
  };
}

export function parseFormulaFigure(value: unknown): FormulaFigure {
  const given = exactly(value, ["value", "unit"]);
  return { value: figureValueOf(given.value), unit: anyUnitOf(given.unit) };
}

function amountFrom(value: unknown): FormulaAmount {
  if (!isObject(value)) return refuse({ kind: "malformed" });
  const unit = anyUnitOf(value.unit);
  const state = oneOf(value.state, ["known", "missing", "no_result"]);
  switch (state) {
    case "known":
      return { state, value: figureValueOf(value.value), unit };
    case "missing":
      return { state, unit };
    case "no_result":
      return {
        state,
        reason: oneOf(value.reason, ["no_records", "divide_by_zero"]),
        unit,
      };
  }
}

function recordCountOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    refuse({ kind: "malformed" });
  return value;
}

function stepFrom(value: unknown): FormulaStep {
  const given = exactly(value, ["expression", "amount", "records", "known"]);
  const records =
    given.records === null ? null : exactly(given.records, ["used", "missing"]);
  return {
    expression: formulaReader().expression(given.expression, "total", 1),
    amount: amountFrom(given.amount),
    records: records && {
      used: recordCountOf(records.used),
      missing: recordCountOf(records.missing),
    },
    known: given.known === null ? null : figureValueOf(given.known),
  };
}

function classFrom(value: unknown): FormulaClass {
  const given = exactly(value, ["name", "from", "to"]);
  return { name: nameOf(given.name), ...rangeOf(given) };
}

function formatFrom(value: unknown): FormulaFormat {
  const given = exactly(value, ["tone", "label"]);
  return { tone: oneOf(given.tone, formulaTones), label: nameOf(given.label) };
}

/** Reads back an outcome worked out elsewhere. One from an invalid formula is refused. */
export function parseFormulaOutcome(value: unknown): FormulaOutcome {
  if (!isObject(value)) return refuse({ kind: "malformed" });
  if (value.state === "restricted") return { state: "restricted" };
  const amount = amountFrom(value);
  if (!Array.isArray(value.steps)) return refuse({ kind: "malformed" });
  const steps = value.steps.map(stepFrom);
  return amount.state === "known"
    ? {
        ...amount,
        class: value.class === null ? null : classFrom(value.class),
        format: value.format === null ? null : formatFrom(value.format),
        steps,
      }
    : { ...amount, steps };
}

/**
 * Works a formula out over these records. For a group pass its own records:
 * its figure and class come from them, never from other figures or classes.
 */
export const evaluateFormula = (
  formula: Formula,
  source: FormulaSource,
): FormulaOutcome => attempt(() => outcomeOf(formula, source));

/** The same for a formula not read yet, such as one still being written. */
export const previewFormula = (
  value: unknown,
  source: FormulaSource,
): FormulaOutcome => attempt(() => outcomeOf(parseFormula(value), source));
