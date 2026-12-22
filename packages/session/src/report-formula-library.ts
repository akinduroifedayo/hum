import { isObject } from "./parse.ts";
import {
  MAX_REPORT_NAME,
  type ReportField,
  ReportProblem,
} from "./report-builder.ts";
import {
  type Formula,
  FormulaProblem,
  parseFormula,
} from "./report-formula.ts";
import {
  type FormulaFunctionChoice,
  formulaFunctions,
} from "./report-formula-text.ts";

export const MAX_FORMULA_DESCRIPTION = 500;

/**
 * All a report needs to use a formula. It names no saved formula, so nothing
 * done to a private one can reach a report that embeds this.
 */
export interface ReportFormulaDefinition {
  readonly name: string;
  readonly description: string | null;
  readonly formula: Formula;
}

/** What to save over the revision last read; 0 makes it. */
export interface SaveReportFormula extends ReportFormulaDefinition {
  readonly revision: number;
}

/** A person's own formula, for any site of theirs. */
export interface SavedReportFormula extends SaveReportFormula {
  readonly id: string;
}

export type ReportFormulaChoice =
  | ({ readonly origin: "built_in" } & FormulaFunctionChoice)
  | ({ readonly origin: "personal" } & SavedReportFormula);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNPRINTABLE = /[\p{Cc}\p{Cs}]/u;
const definitionKeys = ["name", "description", "formula"] as const;

function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    throw new ReportProblem("definition");
  return value as Record<K, unknown>;
}

function textOf(value: unknown, max: number, field: ReportField): string {
  if (typeof value !== "string") throw new ReportProblem(field);
  const text = value.trim();
  if (text.length > max) throw new ReportProblem(field);
  return text;
}

function nameOf(value: unknown): string {
  const name = textOf(value, MAX_REPORT_NAME, "name");
  if (name === "" || UNPRINTABLE.test(name)) throw new ReportProblem("name");
  return name;
}

function descriptionOf(value: unknown): string | null {
  if (value === null) return null;
  const text = textOf(value, MAX_FORMULA_DESCRIPTION, "description");
  if (UNPRINTABLE.test(text.replaceAll("\n", "")))
    throw new ReportProblem("description");
  return text || null;
}

function formulaOf(value: unknown): Formula {
  try {
    return parseFormula(value);
  } catch (err) {
    if (err instanceof FormulaProblem) throw new ReportProblem("formula");
    throw err;
  }
}

const definitionOf = (
  given: Record<(typeof definitionKeys)[number], unknown>,
): ReportFormulaDefinition => ({
  name: nameOf(given.name),
  description: descriptionOf(given.description),
  formula: formulaOf(given.formula),
});

export const parseReportFormulaDefinition = (
  value: unknown,
): ReportFormulaDefinition => definitionOf(exactly(value, definitionKeys));

export function parseSaveReportFormula(body: unknown): SaveReportFormula {
  const given = exactly(body, [...definitionKeys, "revision"]);
  const { revision } = given;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    throw new ReportProblem("revision");
  return { ...definitionOf(given), revision };
}

export function parseSavedReportFormula(value: unknown): SavedReportFormula {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { id, ...rest } = value;
  if (typeof id !== "string" || !UUID.test(id)) throw new ReportProblem("id");
  const saved = parseSaveReportFormula(rest);
  if (saved.revision === 0) throw new ReportProblem("revision");
  return { ...saved, id: id.toLowerCase() };
}

export function parseSavedReportFormulas(body: unknown): SavedReportFormula[] {
  if (!isObject(body) || !Array.isArray(body.formulas))
    throw new ReportProblem("definition");
  const formulas = body.formulas.map(parseSavedReportFormula);
  if (new Set(formulas.map(({ id }) => id)).size !== formulas.length)
    throw new ReportProblem("definition");
  return formulas;
}

/** The definition to keep in a report: a separate copy, without its id. */
export const embedReportFormula = (
  from: ReportFormulaDefinition,
): ReportFormulaDefinition => definitionOf(from);

/** A new personal formula from any other, a shared report's included. */
export const copyReportFormula = (
  from: ReportFormulaDefinition,
  name: string,
): SaveReportFormula => ({ ...definitionOf({ ...from, name }), revision: 0 });

/** What an author can pick from. The origin tells two of the same name apart. */
export const reportFormulaLibrary = (
  saved: readonly SavedReportFormula[],
  advanced: boolean,
): ReportFormulaChoice[] => [
  ...formulaFunctions(advanced).map((each) => ({
    origin: "built_in" as const,
    ...each,
  })),
  ...saved.map((each) => ({ origin: "personal" as const, ...each })),
];
