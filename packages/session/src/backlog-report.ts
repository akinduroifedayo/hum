import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type Backlog,
  type BacklogOrder,
  backlogAssetText,
  backlogCopy,
  backlogCountText,
  backlogDefinitionText,
  backlogLabourText,
  backlogLocationText,
  backlogPriorityText,
  backlogShown,
} from "./backlog.ts";
import {
  type BacklogJudgement,
  type BacklogLimits,
  type BacklogMeasure,
  backlogJudgement,
} from "./backlog-limits.ts";
import {
  type BacklogColumn,
  type BacklogSort,
  backlogColumns,
  sortBacklog,
} from "./backlog-sort.ts";
import { labourEstimateText, labourSum } from "./labour-estimate.ts";
import { workOrderStatusLabels } from "./work-order-lifecycle.ts";
import { type Priority, priorities } from "./work-order-priority.ts";

export const backlogFilterFields = [
  "asset",
  "location",
  "priority",
  "assignee",
] as const;
export type BacklogFilterField = (typeof backlogFilterFields)[number];

/** The chosen id per field; a priority's id is its number. */
export type BacklogFilters = Readonly<
  Record<BacklogFilterField, string | null>
>;

export const backlogPresentations = ["headline", "bars", "table"] as const;
export type BacklogPresentation = (typeof backlogPresentations)[number];

export interface BacklogViewSettings {
  readonly filters: BacklogFilters;
  readonly measure: BacklogMeasure;
  readonly presentation: BacklogPresentation;
  readonly sort: BacklogSort;
  /** The table's columns after the work order, in order. */
  readonly columns: readonly BacklogColumn[];
}

export type BacklogDrilldown = Priority | "missing";

export interface BacklogView extends BacklogViewSettings {
  /** What the list is narrowed to: an open priority bar, or missing estimates. */
  readonly listed: BacklogDrilldown | null;
}

export interface BacklogChoice {
  id: string;
  code?: string | null;
  name: string;
  detail?: string;
}

/** Work orders, and whether a site target may judge how many there are. */
export interface BacklogSelection {
  scope: "site" | "subset";
  orders: readonly BacklogOrder[];
}

export interface BacklogGroup extends BacklogSelection {
  scope: "subset";
  priority: Priority;
}

/** Both measures, the bars and the table all come from `orders`. */
export interface BacklogReport extends BacklogSelection {
  groups: BacklogGroup[];
  open: BacklogGroup | null;
  /** The records listed: the open bar's, the missing estimates, else `orders`. */
  evidence: BacklogSelection;
}

export const openingBacklogView: BacklogView = {
  filters: { asset: null, location: null, priority: null, assignee: null },
  measure: "count",
  presentation: "headline",
  sort: { field: "priority", direction: "asc" },
  columns: backlogColumns,
  listed: null,
};

const choicesOf: Record<
  BacklogFilterField,
  (order: BacklogOrder) => BacklogChoice[]
> = {
  asset: ({ asset }) => (asset ? [asset] : []),
  location: ({ locations }) =>
    locations.map((place, depth) =>
      depth === 0
        ? place
        : {
            ...place,
            detail: backlogLocationText(locations.slice(0, depth + 1)),
          },
    ),
  priority: ({ priority }) => [
    { id: String(priority), name: backlogPriorityText(priority) },
  ],
  assignee: ({ assigned }) => assigned,
};

export const isBacklogFiltered = (filters: BacklogFilters) =>
  backlogFilterFields.some((field) => filters[field] !== null);

const matches = (order: BacklogOrder, filters: BacklogFilters) =>
  backlogFilterFields.every(
    (field) =>
      filters[field] === null ||
      choicesOf[field](order).some((choice) => choice.id === filters[field]),
  );

/** The whole site has no orders. An empty filtered view can't say so. */
export const isBacklogClear = ({ scope, orders }: BacklogSelection): boolean =>
  scope === "site" && orders.length === 0;

export function backlogReport(
  all: readonly BacklogOrder[],
  { filters, presentation, sort, listed }: BacklogView,
): BacklogReport {
  const whole: BacklogSelection = {
    scope: isBacklogFiltered(filters) ? "subset" : "site",
    orders: sortBacklog(
      all.filter((order) => matches(order, filters)),
      sort,
    ),
  };
  const groups = priorities.map(
    (level): BacklogGroup => ({
      scope: "subset",
      priority: level,
      orders: whole.orders.filter((order) => order.priority === level),
    }),
  );
  const open =
    presentation === "bars"
      ? (groups.find((g) => g.priority === listed && g.orders.length > 0) ??
        null)
      : null;
  const evidence: BacklogSelection =
    listed === "missing"
      ? { scope: "subset", orders: backlogShown(whole.orders, true) }
      : (open ?? whole);
  return { ...whole, groups, open, evidence };
}

export function backlogChoices(
  all: readonly BacklogOrder[],
  filters: BacklogFilters,
): Record<BacklogFilterField, BacklogChoice[]> {
  const of = (field: BacklogFilterField): BacklogChoice[] => {
    const found = new Map(
      all.flatMap(choicesOf[field]).map((choice) => [choice.id, choice]),
    );
    const listed = [...found.values()].sort(
      (a, b) =>
        (a.detail ?? a.name).localeCompare(b.detail ?? b.name) ||
        (a.code ?? a.id).localeCompare(b.code ?? b.id),
    );
    const chosen = filters[field];
    return chosen === null || found.has(chosen)
      ? listed
      : [...listed, { id: chosen, name: t("session.backlog.filterGone") }];
  };
  return {
    asset: of("asset"),
    location: of("location"),
    priority: of("priority"),
    assignee: of("assignee"),
  };
}

const withBarClosed = (view: BacklogView): BacklogView => ({
  ...view,
  listed: view.listed === "missing" ? "missing" : null,
});

/** Closes an open bar; a list of missing estimates narrows with the filter. */
export const filterBacklog = (
  view: BacklogView,
  field: BacklogFilterField,
  id: string | null,
): BacklogView => ({
  ...withBarClosed(view),
  filters: { ...view.filters, [field]: id },
});

/** Lists every record again, in the same measure and presentation. */
export const clearBacklogFilters = (view: BacklogView): BacklogView => ({
  ...view,
  filters: openingBacklogView.filters,
  listed: null,
});

export const measureBacklogBy = (
  view: BacklogView,
  measure: BacklogMeasure,
): BacklogView => ({ ...view, measure });

export const showBacklogAs = (
  view: BacklogView,
  presentation: BacklogPresentation,
): BacklogView => ({ ...withBarClosed(view), presentation });

export const openBacklogGroup = (
  view: BacklogView,
  priority: Priority | null,
): BacklogView => ({ ...view, listed: priority });

export const backlogReportCopy = perLanguage(() => ({
  showAs: t("session.backlog.showAs"),
  presentations: {
    headline: t("session.backlog.showAs.headline"),
    bars: t("session.backlog.showAs.bars"),
    table: t("session.backlog.showAs.table"),
  } satisfies Record<BacklogPresentation, string>,
  filters: t("session.backlog.filters"),
  fields: {
    asset: t("session.backlog.field.asset"),
    location: t("session.backlog.field.location"),
    priority: t("session.backlog.field.priority"),
    assignee: t("session.backlog.field.assignee"),
  } satisfies Record<BacklogFilterField, string>,
  all: {
    asset: t("session.backlog.all.asset"),
    location: t("session.backlog.all.location"),
    priority: t("session.backlog.all.priority"),
    assignee: t("session.backlog.all.assignee"),
  } satisfies Record<BacklogFilterField, string>,
  clearFilters: t("session.backlog.clearFilters"),
  noMatches: t("session.backlog.noMatches"),
  noMatchesBody: t("session.backlog.noMatchesBody"),
  byPriority: t("session.backlog.byPriority"),
  showAll: t("session.backlog.showAll"),
  workOrder: t("session.backlog.column.workOrder"),
  status: t("session.backlog.column.status"),
  targetSubset: t("session.backlog.targetSubset"),
}));

/** Null for part of the site, which no limit judges (Metric target rule 18). */
export const judgeBacklogSelection = (
  { scope, orders }: BacklogSelection,
  limits: BacklogLimits,
): BacklogJudgement | null =>
  backlogJudgement(
    orders,
    limits,
    scope === "site" ? "whole_site" : "part_of_site",
  );

/** How the number is worked out, with its targets only for the whole site. */
export const backlogSelectionDefinition = (
  backlog: Backlog,
  scope: BacklogSelection["scope"],
): string =>
  scope === "site" ? backlogDefinitionText(backlog) : backlog.definition;

export const backlogNoneMissingText = (
  scope: BacklogSelection["scope"],
): string =>
  scope === "site"
    ? backlogCopy.noneMissing
    : t("session.backlog.noneMissingSubset");

/** An open bar's heading, and each bar's spoken name: `P1 · 3 work orders`. */
export const backlogGroupText = (group: BacklogGroup): string =>
  [backlogPriorityText(group.priority), backlogCountText(group)].join(" · ");

/** Both measures of the same orders, the viewer's first. */
export function backlogMeasureTexts(
  selection: BacklogSelection,
  measure: BacklogMeasure,
): [first: string, second: string] {
  const count = backlogCountText(selection);
  const labour = backlogLabourText(selection.orders);
  return measure === "count" ? [count, labour] : [labour, count];
}

/** A bar's exact size, so bars add up to the whole: orders, or hundredths of known hours. */
export const backlogBarSize = (
  { orders }: BacklogSelection,
  measure: BacklogMeasure,
): number =>
  measure === "count" ? orders.length : labourSum(orders).hundredths;

/** The list's heading, and its one way to narrow or to list everything again. */
export function backlogListHead(
  view: BacklogView,
  { orders, open }: BacklogReport,
): { title: string; action: { label: string; view: BacklogView } | null } {
  const every: BacklogView = { ...view, listed: null };
  if (open)
    return {
      title: backlogGroupText(open),
      action: { label: backlogReportCopy.showAll, view: every },
    };
  if (view.listed === "missing")
    return {
      title: backlogCopy.missingOrders,
      action: { label: backlogCopy.showAll, view: every },
    };
  return {
    title: backlogCopy.orders,
    action:
      backlogShown(orders, true).length > 0
        ? {
            label: backlogCopy.showMissing,
            view: { ...view, listed: "missing" },
          }
        : null,
  };
}

/** One choice as a single line: `AST-0001 · Filler F-1`. */
export const backlogChoiceText = ({ code, name }: BacklogChoice): string =>
  [code, name].filter(Boolean).join(" · ");

export function backlogColumnText(column: BacklogColumn): string {
  if (column === "status") return backlogReportCopy.status;
  if (column === "labour") return backlogCopy.measureHours;
  return backlogReportCopy.fields[column];
}

/** A table row's values after its title, on web and phones alike. */
export function backlogOrderCells(
  order: BacklogOrder,
  columns: readonly BacklogColumn[] = backlogColumns,
): { column: BacklogColumn; text: string }[] {
  const text: Record<BacklogColumn, string> = {
    priority: backlogPriorityText(order.priority),
    status: workOrderStatusLabels[order.status],
    labour: labourEstimateText(order),
    asset: order.asset
      ? backlogAssetText(order.asset)
      : t("session.backlog.noAsset"),
    location: backlogLocationText(order.locations),
    assignee:
      order.assigned.map((person) => person.name).join(", ") ||
      t("session.backlog.noOneAssigned"),
  };
  return columns.map((column) => ({ column, text: text[column] }));
}

export const backlogCellText = (cell: {
  column: BacklogColumn;
  text: string;
}): string =>
  t("session.backlog.cell", {
    column: backlogColumnText(cell.column),
    value: cell.text,
  });
