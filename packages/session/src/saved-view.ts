import type { BacklogFilterField } from "./backlog-report.ts";
import { isObject, SessionViewError, str } from "./parse.ts";

export const MAX_SAVED_VIEW_NAME = 80;

/** What to save over the revision last read; 0 makes the view. */
export interface SaveView<S> {
  /** Goes up with each saved change. */
  revision: number;
  name: string;
  settings: S;
}

/** A person's own view of a report at one site: its settings, never the records. */
export interface SavedView<S> extends SaveView<S> {
  id: string;
}

/** The tables that hold saved views; each names its own refusals. */
export type SavedViewTable = "backlog_view" | "pm_compliance_view";

export type SavedViewRefusal<T extends SavedViewTable> =
  | { error: "not_found" }
  | { error: `${T}_changed` }
  | { error: `${T}_name_taken` };

export type SavedViewField =
  | BacklogFilterField
  | "name"
  | "revision"
  | "settings"
  | "measure"
  | "presentation"
  | "filters"
  | "sort"
  | "columns"
  | "range"
  | "id"
  | "kind"
  | "summary"
  | "audience"
  | "widgets"
  | "default"
  | "defaults"
  | "start"
  | "design"
  | "to_add";

/** Settings Hum can't keep whole: refused, never repaired by leaving some out. */
export class SavedViewProblem extends SessionViewError {
  readonly field: SavedViewField;
  constructor(field: SavedViewField) {
    super(field);
    this.field = field;
  }
}

export function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
  field: SavedViewField,
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => key in value)
  )
    throw new SavedViewProblem(field);
  return value as Record<K, unknown>;
}

export function oneOf<T extends string | number>(
  value: unknown,
  known: readonly T[],
  field: SavedViewField,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new SavedViewProblem(field);
  return found;
}

/** A name a person typed, trimmed. */
export function savedName(value: unknown, field: SavedViewField): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (
    name.length === 0 ||
    name.length > MAX_SAVED_VIEW_NAME ||
    /\p{Cc}/u.test(name)
  )
    throw new SavedViewProblem(field);
  return name;
}

export function parseSaveView<S>(
  body: unknown,
  parseSettings: (value: unknown) => S,
): SaveView<S> {
  const given = exactly(body, ["name", "revision", "settings"], "settings");
  const name = savedName(given.name, "name");
  const { revision } = given;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    throw new SavedViewProblem("revision");
  return { name, revision, settings: parseSettings(given.settings) };
}

export function parseSavedView<S>(
  value: unknown,
  parseSettings: (value: unknown) => S,
): SavedView<S> {
  if (!isObject(value)) throw new SavedViewProblem("settings");
  const { id, ...rest } = value;
  const saved = parseSaveView(rest, parseSettings);
  if (saved.revision === 0) throw new SavedViewProblem("revision");
  return { id: str(id, "view.id"), ...saved };
}

export function parseSavedViews<S>(
  body: unknown,
  parseSettings: (value: unknown) => S,
): SavedView<S>[] {
  if (!isObject(body) || !Array.isArray(body.views))
    throw new SessionViewError("views is not a list");
  const views = body.views.map((view) => parseSavedView(view, parseSettings));
  if (new Set(views.map((view) => view.id)).size !== views.length)
    throw new SessionViewError("views lists a view twice");
  return views;
}
