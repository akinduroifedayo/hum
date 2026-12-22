import type { BacklogOrder } from "./backlog.ts";
import { labourEstimate, labourSum, labourTotal } from "./labour-estimate.ts";
import { SessionViewError } from "./parse.ts";
import { type PmComplianceCycle, pmComplianceTotals } from "./pm-compliance.ts";
import {
  groupReportChart,
  projectReportChart,
  type ReportBacklogResult,
  type ReportComplianceResult,
  type ReportGroup,
  type ReportPage,
  type ReportUnit,
  reportEvidence,
} from "./report-builder.ts";
import {
  countOf,
  exactly,
  inField,
  listOf,
  oneOf,
  ReportProblem,
} from "./report-parse.ts";

type Rank = string | number | null;

/** Where a record falls in one grouping; a null key has nothing there. */
export interface PivotPlace {
  readonly key: string | null;
  readonly label: string | null;
  readonly rank: Rank;
}

export interface PivotAmount<T> {
  /** As shown, rounded once; null is unknown, never zero. */
  readonly value: number | null;
  /** Exact: on-time cycles, hundredths of an hour, or milliseconds. */
  readonly numerator: number;
  /** Null when the value isn't a rate. */
  readonly denominator: number | null;
  readonly counted: readonly T[];
}

export interface PivotMeasure<T> {
  readonly unit: ReportUnit;
  readonly amount: (rows: readonly T[]) => PivotAmount<T>;
}

export interface PivotSource<T, F extends string, M extends string> {
  readonly rows: readonly T[];
  /** The record a row is evidence of; rows may share one. */
  readonly evidence: (row: T) => string;
  readonly place: (field: F) => (row: T) => PivotPlace;
  readonly measures: Readonly<Record<M, PivotMeasure<T>>>;
}

export interface PivotSettings<F extends string, M extends string> {
  /** Outermost grouping first. */
  readonly rows: readonly F[];
  readonly columns: readonly F[];
  readonly measures: readonly M[];
  /** Null keeps each grouping's own order. */
  readonly sort: {
    readonly measure: M;
    readonly direction: "asc" | "desc";
  } | null;
  /** Keeps some of the outermost row groups; totals still cover them all. */
  readonly limit: (PivotLimit & { readonly measure: M }) | null;
}

export interface PivotLimit {
  readonly keep: "top" | "bottom";
  readonly count: number;
}

export interface PivotFigure<M extends string> {
  measure: M;
  unit: ReportUnit;
  value: number | null;
  numerator: number;
  denominator: number | null;
  /** Ids of the records behind it, and of those the value counts. */
  records: string[];
  counted: string[];
}

export interface PivotHeader {
  /** A key per grouping; empty for the grand total. */
  path: (string | null)[];
  label: string | null;
  expandable: boolean;
}

export interface PivotLine<M extends string> extends PivotHeader {
  /** One cell per column, each with one figure per measure. */
  cells: PivotFigure<M>[][];
}

/** Both lists start with the grand total, and a group comes before its own. */
export interface PivotTable<M extends string> {
  columns: PivotHeader[];
  rows: PivotLine<M>[];
  omitted: { groups: number; figures: PivotFigure<M>[] } | null;
}

export type PivotSettingsProblem =
  | "no_measures"
  | "repeated"
  | "measure_not_shown"
  | "limit";

export function pivotSettingsProblem({
  rows,
  columns,
  measures,
  sort,
  limit,
}: PivotSettings<string, string>): PivotSettingsProblem | null {
  if (measures.length === 0) return "no_measures";
  const fields = [...rows, ...columns];
  if (
    new Set(fields).size !== fields.length ||
    new Set(measures).size !== measures.length
  )
    return "repeated";
  if ([sort, limit].some((by) => by !== null && !measures.includes(by.measure)))
    return "measure_not_shown";
  return limit !== null && isBadCount(limit.count) ? "limit" : null;
}

const isBadCount = (count: number) => !Number.isSafeInteger(count) || count < 1;

/** Reads settings that use only these groupings and measures, or refuses them. */
export function parsePivotSettings<F extends string, M extends string>(
  value: unknown,
  fields: readonly F[],
  measures: readonly M[],
): PivotSettings<F, M> {
  const given = exactly(
    value,
    ["rows", "columns", "measures", "sort", "limit"],
    "pivot",
  );
  const fieldOf = (each: unknown) => oneOf(each, fields, "pivot");
  const measureOf = (each: unknown) => oneOf(each, measures, "pivot");
  const sort =
    given.sort === null
      ? null
      : exactly(given.sort, ["measure", "direction"], "pivot");
  const limit =
    given.limit === null
      ? null
      : exactly(given.limit, ["keep", "count", "measure"], "pivot");
  const settings: PivotSettings<F, M> = {
    rows: listOf(given.rows, fieldOf, "pivot"),
    columns: listOf(given.columns, fieldOf, "pivot"),
    measures: listOf(given.measures, measureOf, "pivot"),
    sort: sort && {
      measure: measureOf(sort.measure),
      direction: oneOf(sort.direction, ["asc", "desc"], "pivot"),
    },
    limit: limit && {
      keep: oneOf(limit.keep, ["top", "bottom"], "pivot"),
      count: inField("pivot", () => countOf(limit.count, "limit.count")),
      measure: measureOf(limit.measure),
    },
  };
  if (pivotSettingsProblem(settings)) throw new ReportProblem("pivot");
  return settings;
}

export class PivotTooLarge extends SessionViewError {}

/** `n` over `d` to one decimal, halves up, in one step; `d` is above zero. */
export const pivotTenths = (n: number, d: number): number =>
  Math.floor((20 * n + d) / (2 * d)) / 10;

export const pivotPercent = (n: number, d: number): number =>
  pivotTenths(100 * n, d);

interface Group<T> {
  place: PivotPlace;
  rows: T[];
}
interface Node<T> {
  path: (string | null)[];
  label: string | null;
  rows: readonly T[];
}

/** A missing value comes last. */
function compareRanks(a: Rank, b: Rank): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b));
}

function groupsBy<T>(
  rows: readonly T[],
  place: (row: T) => PivotPlace,
): Group<T>[] {
  const found = new Map<string | null, Group<T>>();
  for (const row of rows) {
    const at = place(row);
    const group = found.get(at.key);
    if (group) group.rows.push(row);
    else found.set(at.key, { place: at, rows: [row] });
  }
  return [...found.values()].sort(
    (a, b) =>
      compareRanks(a.place.rank, b.place.rank) ||
      compareRanks(a.place.key, b.place.key),
  );
}

/** By exact value, unknown last either way; ties keep the order given. */
function byValue<T>(
  groups: readonly Group<T>[],
  { amount }: PivotMeasure<T>,
  direction: "asc" | "desc",
): Group<T>[] {
  const sign = direction === "asc" ? 1 : -1;
  return groups
    .map((group) => {
      const { value, numerator, denominator } = amount(group.rows);
      return {
        group,
        exact: value === null ? null : numerator / (denominator ?? 1),
      };
    })
    .sort((a, b) =>
      a.exact === null || b.exact === null
        ? compareRanks(a.exact, b.exact)
        : sign * (a.exact - b.exact),
    )
    .map(({ group }) => group);
}

function nodesUnder<T>(
  node: Node<T>,
  groupsAt: (rows: readonly T[], depth: number) => readonly Group<T>[],
): Node<T>[] {
  return [
    node,
    ...groupsAt(node.rows, node.path.length).flatMap(({ place, rows }) =>
      nodesUnder(
        { path: [...node.path, place.key], label: place.label, rows },
        groupsAt,
      ),
    ),
  ];
}

export function pivotFigure<T, F extends string, M extends string>(
  { evidence, measures }: PivotSource<T, F, M>,
  measure: M,
  rows: readonly T[],
): PivotFigure<M> {
  const { unit, amount } = measures[measure];
  const { counted, ...figure } = amount(rows);
  return {
    measure,
    unit,
    ...figure,
    records: [...new Set(rows.map(evidence))],
    counted: [...new Set(counted.map(evidence))],
  };
}

/**
 * Every subtotal and total is worked out from its own records, never from the
 * groups inside it, so rates divide summed counts and shared time counts once.
 * Throws `PivotTooLarge` rather than work out more than `most` cells.
 */
export function pivotTable<T, F extends string, M extends string>(
  source: PivotSource<T, F, M>,
  settings: PivotSettings<F, M>,
  most = Number.POSITIVE_INFINITY,
): PivotTable<M> {
  const { measures, sort, limit } = settings;
  const rowPlaces = settings.rows.map(source.place);
  const columnPlaces = settings.columns.map(source.place);
  const groupsAt =
    (places: typeof rowPlaces) => (rows: readonly T[], depth: number) => {
      const place = places[depth];
      return place ? groupsBy(rows, place) : [];
    };
  const figures = (rows: readonly T[]) =>
    measures.map((measure) => pivotFigure(source, measure, rows));

  const outer = groupsAt(rowPlaces)(source.rows, 0);
  const ranked = limit
    ? byValue(
        outer,
        source.measures[limit.measure],
        limit.keep === "top" ? "desc" : "asc",
      )
    : outer;
  const kept = new Set(limit ? ranked.slice(0, limit.count) : ranked);
  const left = outer.filter((group) => !kept.has(group));

  const root: Node<T> = { path: [], label: null, rows: source.rows };
  const header = (
    { path, label, rows }: Node<T>,
    fields: readonly F[],
  ): PivotHeader => ({
    path,
    label,
    expandable: path.length < fields.length && rows.length > 0,
  });
  const columns = nodesUnder(root, groupsAt(columnPlaces)).map((node) => ({
    header: header(node, settings.columns),
    rows: new Set(node.rows),
  }));
  const lines = nodesUnder(root, (rows, depth) => {
    const groups =
      depth === 0
        ? outer.filter((group) => kept.has(group))
        : groupsAt(rowPlaces)(rows, depth);
    return sort
      ? byValue(groups, source.measures[sort.measure], sort.direction)
      : groups;
  });
  if (columns.length * lines.length > most)
    throw new PivotTooLarge("pivot_too_large");
  return {
    columns: columns.map((column) => column.header),
    rows: lines.map((node) => ({
      ...header(node, settings.rows),
      cells: columns.map((column) =>
        figures(node.rows.filter((row) => column.rows.has(row))),
      ),
    })),
    omitted:
      left.length > 0
        ? {
            groups: left.length,
            figures: figures(left.flatMap(({ rows }) => rows)),
          }
        : null,
  };
}

export const pivotPathId = (path: PivotHeader["path"]): string =>
  JSON.stringify(path);

/** The headers on show when only `expanded` groups are open. */
export const visiblePivotHeaders = <H extends PivotHeader>(
  headers: readonly H[],
  expanded: ReadonlySet<string>,
): H[] =>
  headers.filter(({ path }) =>
    path
      .slice(1)
      .every((_, i) => expanded.has(pivotPathId(path.slice(0, i + 1)))),
  );

const backlogMeasures = {
  backlog_count: {
    unit: "work_orders",
    amount: (orders) => ({
      value: orders.length,
      numerator: orders.length,
      denominator: null,
      counted: orders,
    }),
  },
  backlog_hours: {
    unit: "hours",
    amount: (orders) => {
      const { hours, missing } = labourTotal(orders);
      return {
        value: missing > 0 && missing === orders.length ? null : hours,
        numerator: labourSum(orders).hundredths,
        denominator: null,
        counted: orders.filter(
          (order) => labourEstimate(order).kind !== "missing",
        ),
      };
    },
  },
} as const satisfies Record<string, PivotMeasure<BacklogOrder>>;

const complianceMeasures = {
  pm_compliance: {
    unit: "percent",
    amount: (cycles) => {
      const { counts, due } = pmComplianceTotals(cycles);
      return {
        value: due > 0 ? pivotPercent(counts.on_time, due) : null,
        numerator: counts.on_time,
        denominator: due,
        counted: cycles.filter(
          ({ outcome }) => outcome !== "paused" && outcome !== "switched_off",
        ),
      };
    },
  },
} as const satisfies Record<string, PivotMeasure<PmComplianceCycle>>;

/** Reads the report builder's own groups, so a pivot can't name them its way. */
function builderPlace<T>(
  groups: readonly { key: string | null; label: string | null }[],
  behind: (group: { key: string | null }) => readonly T[],
): (row: T) => PivotPlace {
  const places = new Map<T, PivotPlace>();
  groups.forEach(({ key, label }, rank) => {
    for (const row of behind({ key })) places.set(row, { key, label, rank });
  });
  return (row) => places.get(row) ?? { key: null, label: null, rank: null };
}

function refuseFirstRows({ page }: { page?: ReportPage }): void {
  if (page) throw new ReportProblem("source");
}

/** Refuses a result with only its first rows; `completeReportResult` reads the rest. */
export function pivotBacklog(
  result: ReportBacklogResult,
  settings: PivotSettings<ReportGroup, keyof typeof backlogMeasures>,
  most?: number,
): PivotTable<keyof typeof backlogMeasures> {
  refuseFirstRows(result);
  return pivotTable(
    {
      rows: result.backlog.orders,
      evidence: ({ id }) => id,
      place: (field: ReportGroup) => {
        const chart = groupReportChart(result.chart, field);
        if (chart.measure === "pm_compliance")
          throw new ReportProblem("measure");
        const grouped: ReportBacklogResult = { ...result, chart };
        return builderPlace(projectReportChart(grouped).groups, (group) =>
          reportEvidence(grouped, group),
        );
      },
      measures: backlogMeasures,
    },
    settings,
    most,
  );
}

/**
 * Refuses first rows as `pivotBacklog` does. A cycle's evidence id is its
 * plan, cycle and asset: a route has one per stop.
 */
export function pivotCompliance(
  result: ReportComplianceResult,
  settings: PivotSettings<ReportGroup, keyof typeof complianceMeasures>,
  most?: number,
): PivotTable<keyof typeof complianceMeasures> {
  refuseFirstRows(result);
  return pivotTable(
    {
      rows: result.compliance.cycles,
      evidence: ({ pm, cycle, asset }) => `${pm.id}:${cycle}:${asset.id}`,
      place: (field: ReportGroup) => {
        const chart = groupReportChart(result.chart, field);
        if (chart.measure !== "pm_compliance")
          throw new ReportProblem("measure");
        const grouped: ReportComplianceResult = { ...result, chart };
        return builderPlace(projectReportChart(grouped).groups, (group) =>
          reportEvidence(grouped, group),
        );
      },
      measures: complianceMeasures,
    },
    settings,
    most,
  );
}
