import { BACKLOG_MEASURES } from "./backlog-limits.ts";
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
import { isUuid } from "./parse.ts";
import {
  exactly,
  oneOf,
  parseSavedView,
  parseSavedViews,
  parseSaveView,
  type SavedView,
  SavedViewProblem,
  type SaveView,
} from "./saved-view.ts";
import { priorities } from "./work-order-priority.ts";

export type SavedBacklogView = SavedView<BacklogViewSettings>;
export type SaveBacklogView = SaveView<BacklogViewSettings>;

function filterOf(field: BacklogFilterField, value: unknown): string | null {
  if (value === null) return null;
  if (field === "priority")
    return oneOf(value, priorities.map(String), "filters");
  if (!isUuid(value)) throw new SavedViewProblem("filters");
  return value.toLowerCase();
}

export function parseBacklogFilters(value: unknown): BacklogFilters {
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
  if (!Array.isArray(value)) throw new SavedViewProblem("columns");
  const columns = value.map((each) => oneOf(each, backlogColumns, "columns"));
  if (new Set(columns).size !== columns.length)
    throw new SavedViewProblem("columns");
  return columns;
}

export function parseBacklogViewSettings(value: unknown): BacklogViewSettings {
  const given = exactly(
    value,
    ["measure", "presentation", "filters", "sort", "columns"],
    "settings",
  );
  return {
    measure: oneOf(given.measure, BACKLOG_MEASURES, "measure"),
    presentation: oneOf(
      given.presentation,
      backlogPresentations,
      "presentation",
    ),
    filters: parseBacklogFilters(given.filters),
    sort: sortOf(given.sort),
    columns: columnsOf(given.columns),
  };
}

export const parseSaveBacklogView = (body: unknown): SaveBacklogView =>
  parseSaveView(body, parseBacklogViewSettings);

export const parseSavedBacklogView = (value: unknown): SavedBacklogView =>
  parseSavedView(value, parseBacklogViewSettings);

export const parseSavedBacklogViews = (body: unknown): SavedBacklogView[] =>
  parseSavedViews(body, parseBacklogViewSettings);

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
}: Pick<SavedBacklogView, "settings">): BacklogView => ({
  ...settings,
  listed: null,
});
