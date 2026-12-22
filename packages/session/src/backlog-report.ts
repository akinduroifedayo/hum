import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type BacklogOrder,
  backlogAssetText,
  backlogCopy,
  backlogCountText,
  backlogLocationText,
  backlogPriorityText,
} from "./backlog.ts";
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

export interface BacklogView {
  readonly filters: BacklogFilters;
  readonly presentation: BacklogPresentation;
  /** The priority bar opened to its records. */
  readonly priority: Priority | null;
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

/** The headline, the bars and the table all count `orders`. */
export interface BacklogReport extends BacklogSelection {
  groups: BacklogGroup[];
  open: BacklogGroup | null;
  /** The records listed: the open bar's, else all of `orders`. */
  evidence: BacklogSelection;
}

export const openingBacklogView: BacklogView = {
  filters: { asset: null, location: null, priority: null, assignee: null },
  presentation: "headline",
  priority: null,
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

const isFiltered = (filters: BacklogFilters) =>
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
  { filters, presentation, priority }: BacklogView,
): BacklogReport {
  const whole: BacklogSelection = {
    scope: isFiltered(filters) ? "subset" : "site",
    orders: all.filter((order) => matches(order, filters)),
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
      ? (groups.find((g) => g.priority === priority && g.orders.length > 0) ??
        null)
      : null;
  return { ...whole, groups, open, evidence: open ?? whole };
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

export const filterBacklog = (
  view: BacklogView,
  field: BacklogFilterField,
  id: string | null,
): BacklogView => ({
  ...view,
  filters: { ...view.filters, [field]: id },
  priority: null,
});

export const clearBacklogFilters = (view: BacklogView): BacklogView => ({
  ...view,
  filters: openingBacklogView.filters,
  priority: null,
});

export const showBacklogAs = (
  view: BacklogView,
  presentation: BacklogPresentation,
): BacklogView => ({ ...view, presentation, priority: null });

export const openBacklogGroup = (
  view: BacklogView,
  priority: Priority | null,
): BacklogView => ({ ...view, priority });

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
}));

export const backlogTargetText = (scope: BacklogSelection["scope"]): string =>
  scope === "site" ? backlogCopy.noTarget : t("session.backlog.targetSubset");

/** An open bar's heading, and each bar's spoken name: `P1 · 3 work orders`. */
export const backlogGroupText = (group: BacklogGroup): string =>
  [backlogPriorityText(group.priority), backlogCountText(group)].join(" · ");

/** One choice as a single line: `AST-0001 · Filler F-1`. */
export const backlogChoiceText = ({ code, name }: BacklogChoice): string =>
  [code, name].filter(Boolean).join(" · ");

export const backlogColumns = [
  "priority",
  "status",
  "asset",
  "location",
  "assignee",
] as const;
export type BacklogColumn = (typeof backlogColumns)[number];

export const backlogColumnText = (column: BacklogColumn): string =>
  column === "status"
    ? backlogReportCopy.status
    : backlogReportCopy.fields[column];

/** A table row's values after its title, on web and phones alike. */
export function backlogOrderCells(
  order: BacklogOrder,
): { column: BacklogColumn; text: string }[] {
  const text: Record<BacklogColumn, string> = {
    priority: backlogPriorityText(order.priority),
    status: workOrderStatusLabels[order.status],
    asset: order.asset
      ? backlogAssetText(order.asset)
      : t("session.backlog.noAsset"),
    location: backlogLocationText(order.locations),
    assignee:
      order.assigned.map((person) => person.name).join(", ") ||
      t("session.backlog.noOneAssigned"),
  };
  return backlogColumns.map((column) => ({ column, text: text[column] }));
}

export const backlogCellText = (cell: {
  column: BacklogColumn;
  text: string;
}): string =>
  t("session.backlog.cell", {
    column: backlogColumnText(cell.column),
    value: cell.text,
  });
