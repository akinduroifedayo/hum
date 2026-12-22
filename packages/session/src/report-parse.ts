import { isObject, SessionViewError, str } from "./parse.ts";
import type { SavedViewField } from "./saved-view.ts";

export const MAX_REPORT_NAME = 80;

/** The crew filter's value for work with no crew. */
export const NO_CREW = "none";

export type ReportField =
  | SavedViewField
  | "id"
  | "definition"
  | "description"
  | "formula"
  | "charts"
  | "pages"
  | "group"
  | "dates"
  | "combined"
  | "options"
  | "pivot"
  | "calculation"
  | "choose"
  | "source"
  | "access"
  | "request"
  | "handover"
  | "audience"
  | "favorite"
  | "tags"
  | "folder"
  | "opened"
  | "report"
  | "actor"
  | "event"
  | "cursor"
  | "format"
  | "handoff"
  | "choices"
  | "cadence"
  | "time"
  | "recipients"
  | "summary";

/** A definition Hum can't keep whole: refused, never repaired. */
export class ReportProblem extends SessionViewError {
  readonly field: ReportField;
  constructor(field: ReportField) {
    super(field);
    this.field = field;
  }
}

/** Names the report field for a problem a narrower parser found inside it. */
export function inField<T>(field: ReportField, read: () => T): T {
  try {
    return read();
  } catch (err) {
    if (err instanceof SessionViewError) throw new ReportProblem(field);
    throw err;
  }
}

export function countOf(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

export const countOrNull = (value: unknown, path: string) =>
  value === null ? null : countOf(value, path);

export function numberOf(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new SessionViewError(`${path} is not a number`);
  return value;
}

export const numberOrNull = (value: unknown, path: string) =>
  value === null ? null : numberOf(value, path);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
  field: ReportField,
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    throw new ReportProblem(field);
  return value as Record<K, unknown>;
}

export function oneOf<T extends string | number>(
  value: unknown,
  known: readonly T[],
  field: ReportField,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new ReportProblem(field);
  return found;
}

export function listOf<T>(
  value: unknown,
  read: (each: unknown) => T,
  field: ReportField,
): T[] {
  if (!Array.isArray(value)) throw new ReportProblem(field);
  return value.map((each) => read(each));
}

export function uuidOf(value: unknown, field: ReportField): string {
  if (typeof value !== "string" || !UUID.test(value))
    throw new ReportProblem(field);
  return value.toLowerCase();
}

export const uuidOrNull = (value: unknown, field: ReportField) =>
  value === null ? null : uuidOf(value, field);

export function revisionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new ReportProblem("revision");
  return value;
}

export function nameOf(value: unknown, field: ReportField): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (
    name.length === 0 ||
    name.length > MAX_REPORT_NAME ||
    /[\p{Cc}\p{Cs}]/u.test(name)
  )
    throw new ReportProblem(field);
  return name;
}

export function timeOf(value: unknown, path: string): string {
  const at = str(value, path);
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

export function unique<T>(
  values: T[],
  key: (value: T) => unknown,
  field: ReportField,
): T[] {
  if (new Set(values.map(key)).size !== values.length)
    throw new ReportProblem(field);
  return values;
}

export const grantAccess = ["viewer", "editor"] as const;
export type ReportGrantAccess = (typeof grantAccess)[number];

export const grantAccessOf = (value: unknown): ReportGrantAccess =>
  oneOf(value, grantAccess, "access");
