import { backlogMeasures } from "./backlog.ts";
import {
  type BacklogFilterField,
  type BacklogFilters,
  type BacklogView,
  type BacklogViewSettings,
  backlogFilterFields,
  backlogPresentations,
} from "./backlog-report.ts";
import {
  type BacklogColumn,
  type BacklogSort,
  backlogColumns,
  backlogSortDirections,
  backlogSortFields,
} from "./backlog-sort.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import { priorities } from "./work-order-priority.ts";

export const MAX_BACKLOG_VIEW_NAME = 80;

/** A person's own view at one site: its settings, never the work orders. */
export interface SavedBacklogView {
  id: string;
  /** Goes up with each saved change. */
  revision: number;
  name: string;
  settings: BacklogViewSettings;
}

/** What to save over the revision last read; 0 makes the view. */
export type SaveBacklogView = Omit<SavedBacklogView, "id">;

export type BacklogViewField =
  | "name"
  | "revision"
  | "settings"
  | keyof BacklogViewSettings;

export type BacklogViewRefusal =
  | { error: "not_found" }
  | { error: "backlog_view_changed" }
  | { error: "backlog_view_name_taken" };

/** Settings Hum can't keep whole: refused, never repaired by leaving some out. */
export class BacklogViewProblem extends SessionViewError {
  readonly field: BacklogViewField;
  constructor(field: BacklogViewField) {
    super(field);
    this.field = field;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
  field: BacklogViewField,
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => key in value)
  )
    throw new BacklogViewProblem(field);
  return value as Record<K, unknown>;
}

function oneOf<T extends string>(
  value: unknown,
  known: readonly T[],
  field: BacklogViewField,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new BacklogViewProblem(field);
  return found;
}

function filterOf(field: BacklogFilterField, value: unknown): string | null {
  if (value === null) return null;
  if (field === "priority")
    return oneOf(value, priorities.map(String), "filters");
  if (typeof value !== "string" || !UUID.test(value))
    throw new BacklogViewProblem("filters");
  return value.toLowerCase();
}

function filtersOf(value: unknown): BacklogFilters {
  const given = exactly(value, backlogFilterFields, "filters");
  return {
    asset: filterOf("asset", given.asset),
    location: filterOf("location", given.location),
    priority: filterOf("priority", given.priority),
    assignee: filterOf("assignee", given.assignee),
  };
}

function sortOf(value: unknown): BacklogSort {
  const given = exactly(value, ["field", "direction"], "sort");
  return {
    field: oneOf(given.field, backlogSortFields, "sort"),
    direction: oneOf(given.direction, backlogSortDirections, "sort"),
  };
}

function columnsOf(value: unknown): BacklogColumn[] {
  if (!Array.isArray(value)) throw new BacklogViewProblem("columns");
  const columns = value.map((each) => oneOf(each, backlogColumns, "columns"));
  if (new Set(columns).size !== columns.length)
    throw new BacklogViewProblem("columns");
  return columns;
}

export function parseBacklogViewSettings(value: unknown): BacklogViewSettings {
  const given = exactly(
    value,
    ["measure", "presentation", "filters", "sort", "columns"],
    "settings",
  );
  return {
    measure: oneOf(given.measure, backlogMeasures, "measure"),
    presentation: oneOf(
      given.presentation,
      backlogPresentations,
      "presentation",
    ),
    filters: filtersOf(given.filters),
    sort: sortOf(given.sort),
    columns: columnsOf(given.columns),
  };
}

export function parseSaveBacklogView(body: unknown): SaveBacklogView {
  const given = exactly(body, ["name", "revision", "settings"], "settings");
  const name = typeof given.name === "string" ? given.name.trim() : "";
  if (
    name.length === 0 ||
    name.length > MAX_BACKLOG_VIEW_NAME ||
    /\p{Cc}/u.test(name)
  )
    throw new BacklogViewProblem("name");
  const { revision } = given;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    throw new BacklogViewProblem("revision");
  return {
    name,
    revision,
    settings: parseBacklogViewSettings(given.settings),
  };
}

export function parseSavedBacklogView(value: unknown): SavedBacklogView {
  if (!isObject(value)) throw new BacklogViewProblem("settings");
  const { id, ...rest } = value;
  const saved = parseSaveBacklogView(rest);
  if (saved.revision === 0) throw new BacklogViewProblem("revision");
  return { id: str(id, "view.id"), ...saved };
}

export function parseSavedBacklogViews(body: unknown): SavedBacklogView[] {
  if (!isObject(body) || !Array.isArray(body.views))
    throw new SessionViewError("views is not a list");
  const views = body.views.map(parseSavedBacklogView);
  if (new Set(views.map((view) => view.id)).size !== views.length)
    throw new SessionViewError("views lists a view twice");
  return views;
}

/** The part of a view that is saved: an open bar or missing list is not. */
export const backlogViewSettings = ({
  measure,
  presentation,
  filters,
  sort,
  columns,
}: BacklogView): BacklogViewSettings => ({
  measure,
  presentation,
  filters,
  sort,
  columns,
});

export const openSavedBacklogView = ({
  settings,
}: SavedBacklogView): BacklogView => ({ ...settings, listed: null });
