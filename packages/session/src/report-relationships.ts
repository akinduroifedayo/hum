import { t } from "@hum/i18n/session";
import {
  type AssetFieldValue,
  type AssetType,
  type AssetTypeField,
  type AssetTypeOption,
  type AssetValues,
  type FieldKind,
  formatAssetValue,
} from "./asset-types.ts";
import { type AssetState, assetStateLabels, assetStates } from "./assets.ts";
import { backlogPriorityText } from "./backlog.ts";
import { roundTenThousandthsToCents, tenThousandths } from "./labour-cost.ts";
import type { NameBy } from "./words-by.ts";
import {
  type WorkOrderStatus,
  workOrderStatuses,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import { type Priority, priorities } from "./work-order-priority.ts";
import { type WorkType, workTypeLabels, workTypes } from "./work-orders.ts";

export type ReportRecord = "asset" | "work_order" | "labour" | "part";
/** The records whose fields a report filters, groups and calculates by. */
export type ReportSubject = Extract<ReportRecord, "asset" | "work_order">;

/**
 * How many subjects one record belongs to. An asset has many work orders and
 * a route covers many assets, so groups across "many" overlap. Labour and
 * parts entries belong to one of each: a route's labour stays with its
 * location, and a checkpoint's parts go to that asset (cost rule 6).
 */
export const reportRelationships = {
  asset: { asset: "one", work_order: "many" },
  work_order: { asset: "many", work_order: "one" },
  labour: { asset: "one", work_order: "one" },
  part: { asset: "one", work_order: "one" },
} as const satisfies Record<
  ReportRecord,
  Record<ReportSubject, "one" | "many">
>;

export interface CombinedReportField
  extends Pick<AssetTypeField, "id" | "kind" | "unit" | "options"> {
  record: ReportSubject;
  source: "hum" | "asset_type" | "custom";
  label: string;
}

const choices = <T extends string | number>(
  ids: readonly T[],
  label: (id: T) => string,
): AssetTypeOption[] =>
  ids.map((id) => ({ id: String(id), label: label(id), removed: false }));

const ownFields = (types: readonly AssetType[]): CombinedReportField[] => [
  {
    id: "asset.type",
    record: "asset",
    source: "hum",
    kind: "choice",
    label: t("session.report.field.assetType"),
    options: types.map(({ id, name }) => ({ id, label: name, removed: false })),
  },
  {
    id: "asset.state",
    record: "asset",
    source: "hum",
    kind: "choice",
    label: t("session.report.field.assetState"),
    options: choices(assetStates, (state) => assetStateLabels[state]),
  },
  {
    id: "work_order.status",
    record: "work_order",
    source: "hum",
    kind: "choice",
    label: t("session.report.field.status"),
    options: choices(
      workOrderStatuses,
      (status) => workOrderStatusLabels[status],
    ),
  },
  {
    id: "work_order.priority",
    record: "work_order",
    source: "hum",
    kind: "choice",
    label: t("session.report.field.priority"),
    options: choices(priorities, backlogPriorityText),
  },
  {
    id: "work_order.work_type",
    record: "work_order",
    source: "hum",
    kind: "choice",
    label: t("session.report.field.workType"),
    options: choices(workTypes, (type) => workTypeLabels[type]),
  },
];

/** An asset's values by report field id. A value nobody recorded is left out. */
export const assetReportValues = (asset: {
  asset_type_id: string | null;
  state: AssetState;
  field_values: AssetValues;
}): AssetValues => ({
  ...asset.field_values,
  ...(asset.asset_type_id === null
    ? {}
    : { "asset.type": asset.asset_type_id }),
  "asset.state": asset.state,
});

export const workOrderReportValues = (order: {
  status: WorkOrderStatus;
  priority: Priority;
  work_type: WorkType;
}): AssetValues => ({
  "work_order.status": order.status,
  "work_order.priority": String(order.priority),
  "work_order.work_type": order.work_type,
});

/** A field someone defined: an asset type's now, a custom one in Launch 2. */
export const extraReportField = (
  source: "asset_type" | "custom",
  record: ReportSubject,
  field: Pick<AssetTypeField, "id" | "name" | "kind" | "unit" | "options">,
  owner?: string,
): CombinedReportField => ({
  id: field.id,
  record,
  source,
  kind: field.kind,
  label: owner === undefined ? field.name : `${owner} · ${field.name}`,
  ...(field.unit === undefined ? {} : { unit: field.unit }),
  ...(field.options === undefined ? {} : { options: field.options }),
});

/** Every field a report can use at Launch 1. */
export const reportFields = (
  types: readonly AssetType[],
): CombinedReportField[] => [
  ...ownFields(types),
  ...types.flatMap((type) =>
    type.fields.map((field) =>
      extraReportField("asset_type", "asset", field, type.name),
    ),
  ),
];

export type ReportFieldUse = "filter" | "range" | "group" | "calculate";
export type ReportFieldProblem =
  | "unknown_field"
  | "no_order"
  | "needs_ranges"
  | "not_a_number";

const categoricalUses = ["filter", "group"] as const;
const usesOf: Record<FieldKind, readonly ReportFieldUse[]> = {
  text: categoricalUses,
  choice: categoricalUses,
  boolean: categoricalUses,
  date: ["filter", "range", "group"],
  number: ["filter", "range", "calculate"],
};
const refusalOf: Record<
  Exclude<ReportFieldUse, "filter">,
  ReportFieldProblem
> = {
  range: "no_order",
  group: "needs_ranges",
  calculate: "not_a_number",
};

const fieldProblem = (
  field: CombinedReportField | undefined,
  use: ReportFieldUse,
): ReportFieldProblem | null => {
  if (!field) return "unknown_field";
  return use === "filter" || usesOf[field.kind].includes(use)
    ? null
    : refusalOf[use];
};

/** Every field with what stops it from this use, so an author sees why. */
export const reportFieldChoices = (
  fields: readonly CombinedReportField[],
  use: ReportFieldUse,
): { field: CombinedReportField; problem: ReportFieldProblem | null }[] =>
  fields.map((field) => ({ field, problem: fieldProblem(field, use) }));

export const reportFieldProblemText = (problem: ReportFieldProblem): string =>
  ({
    unknown_field: t("session.report.problem.unknownField"),
    no_order: t("session.report.problem.noOrder"),
    needs_ranges: t("session.report.problem.needsRanges"),
    not_a_number: t("session.report.problem.notANumber"),
  })[problem];

export const workOrderActivities = [
  "all",
  "with_work_orders",
  "without_work_orders",
] as const;
export type WorkOrderActivity = (typeof workOrderActivities)[number];

export const workOrderActivityText = (activity: WorkOrderActivity): string =>
  ({
    all: t("session.report.activity.all"),
    with_work_orders: t("session.report.activity.with"),
    without_work_orders: t("session.report.activity.without"),
  })[activity];

export type ReportFilter =
  | { field: string; is: readonly AssetFieldValue[] }
  /** Both ends included; null leaves that end open. */
  | { field: string; from: string | number | null; to: string | number | null };

export type CombinedReportMeasure =
  | { kind: "count"; record: ReportRecord }
  | { kind: "hours_worked" | "parts_cost" | "parts_quantity" }
  | { kind: "sum" | "average"; field: string };

export interface CombinedReport {
  /** Judged on the work orders the filters keep. */
  activity: WorkOrderActivity;
  /** Every filter must match. */
  filters: readonly ReportFilter[];
  group: string | null;
  measures: readonly CombinedReportMeasure[];
}

/** The first field the report can't use as it asks, or null. */
export function combinedReportProblem(
  report: CombinedReport,
  fields: readonly CombinedReportField[],
): { field: string; problem: ReportFieldProblem } | null {
  const uses: [field: string, use: ReportFieldUse][] = [
    ...report.filters.map((filter): [string, ReportFieldUse] => [
      filter.field,
      "is" in filter ? "filter" : "range",
    ]),
    ...(report.group === null
      ? []
      : [[report.group, "group"] as [string, ReportFieldUse]]),
    ...report.measures.flatMap((measure): [string, ReportFieldUse][] =>
      "field" in measure ? [[measure.field, "calculate"]] : [],
    ),
  ];
  for (const [id, use] of uses) {
    const problem = fieldProblem(
      fields.find((field) => field.id === id),
      use,
    );
    if (problem) return { field: id, problem };
  }
  return null;
}

export type CombinedReportChart = "bar" | "table" | "headline";

/** The basic builder's charts, the best fit first. */
export const reportChartChoices = ({
  group,
}: Pick<CombinedReport, "group">): {
  chart: CombinedReportChart;
  problem: "needs_group" | null;
}[] =>
  group === null
    ? [
        { chart: "headline", problem: null },
        { chart: "table", problem: null },
        { chart: "bar", problem: "needs_group" },
      ]
    : [
        { chart: "bar", problem: null },
        { chart: "table", problem: null },
        { chart: "headline", problem: null },
      ];

function fieldOf(
  fields: readonly CombinedReportField[],
  id: string,
): CombinedReportField {
  const field = fields.find((known) => known.id === id);
  if (!field) throw new Error(`report field ${id} is not known`);
  return field;
}

function measuredRecord(
  measure: CombinedReportMeasure,
  fields: readonly CombinedReportField[],
): ReportRecord {
  switch (measure.kind) {
    case "count":
      return measure.record;
    case "hours_worked":
      return "labour";
    case "parts_cost":
    case "parts_quantity":
      return "part";
    default:
      return fieldOf(fields, measure.field).record;
  }
}

/** Whether groups can add up to more than the total, so parts of a whole mislead. */
export const reportGroupsOverlap = (
  measure: CombinedReportMeasure,
  group: CombinedReportField,
  fields: readonly CombinedReportField[],
): boolean =>
  reportRelationships[measuredRecord(measure, fields)][group.record] === "many";

export interface ReportRow {
  id: string;
  code: string;
  name: string;
  /** By report field id; a missing key was never recorded. */
  values: AssetValues;
}

export interface ReportOrder extends ReportRow, NameBy {
  /** The asset its labour belongs to; null for work on a location or route. */
  asset_id: string | null;
  /** Every asset it covers, each route checkpoint's included. */
  asset_ids: readonly string[];
  lead_id: string | null;
  /** The lead, the others and the crew, each once. */
  assigned_ids: readonly string[];
}

export interface ReportLabour {
  work_order_id: string;
  person_id: string;
  started_at: string;
  /** Null while the timer runs. */
  ms: number | null;
}

export interface ReportPart {
  id: string;
  work_order_id: string;
  asset_id: string | null;
  /** Negative for a return, as `amount` is. */
  quantity: number;
  unit: string;
  /** Decimal text, up to four places. */
  amount: string;
}

/** Whether the reader sees every work order the period had. */
export type ReportCoverage =
  | { complete: true }
  | { complete: false; reason: "restricted" }
  | { complete: false; reason: "before_history"; recorded_from: string | null };

/** What to say beside figures that may be short; null when they aren't. */
export function reportCoverageText(coverage: ReportCoverage): string | null {
  if (coverage.complete) return null;
  if (coverage.reason === "restricted")
    return t("session.report.coverage.restricted");
  return coverage.recorded_from === null
    ? t("session.report.coverage.noHistory")
    : t("session.report.coverage.beforeHistory", {
        day: coverage.recorded_from,
      });
}

/** One period's records at one site, each row once, never joined. */
export interface CombinedRecords {
  coverage: ReportCoverage;
  currency: string;
  assets: readonly ReportRow[];
  orders: readonly ReportOrder[];
  labour: readonly ReportLabour[];
  parts: readonly ReportPart[];
}

export type CombinedReportUnit =
  | { kind: "count" | "hours" }
  | { kind: "money"; currency: string }
  /** Null when there are no parts, or their units differ. */
  | { kind: "quantity"; unit: string | null };

export interface CombinedReportFigure {
  /**
   * Hours to one decimal and money in minor units, each rounded once. Null
   * when nothing recorded can answer, which is not zero.
   */
  value: number | null;
  unit: CombinedReportUnit;
  /** Records left out for want of a value: for hours, orders with none logged. */
  missing: number;
}

export type ReportGroupKey =
  | { state: "value"; value: AssetFieldValue }
  | { state: "not_recorded" }
  | { state: "no_record" };

export interface CombinedReportGroup {
  key: ReportGroupKey;
  label: string;
  /** In the order of the report's measures. */
  figures: CombinedReportFigure[];
  assets: ReportRow[];
  work_orders: ReportOrder[];
}

export type ReportAnswer =
  | {
      state: "unavailable";
      coverage: Extract<ReportCoverage, { complete: false }>;
    }
  | {
      state: "available";
      coverage: ReportCoverage;
      /** Each record once, so groups that overlap add up to more. */
      totals: CombinedReportFigure[];
      groups: CombinedReportGroup[];
      assets: ReportRow[];
      work_orders: ReportOrder[];
      /** The labour behind the hours, and the work orders it can belong to. */
      time: { work_orders: ReportOrder[]; labour: ReportLabour[] };
      /** Entries on these work orders that belong to none of the chosen assets. */
      left_out: { labour: number; parts: number };
    };

interface Selection {
  assets: ReportRow[];
  orders: ReportOrder[];
  /** The orders whose labour belongs here. */
  timed: ReportOrder[];
  labour: ReportLabour[];
  parts: ReportPart[];
}

/** Finished time by work order, then person. Time of no length isn't logged work. */
export function loggedTime(
  labour: readonly ReportLabour[],
): Map<string, Map<string, number>> {
  const logged = new Map<string, Map<string, number>>();
  for (const { work_order_id, person_id, ms } of labour) {
    if (ms === null || ms <= 0) continue;
    const people = logged.get(work_order_id) ?? new Map<string, number>();
    people.set(person_id, (people.get(person_id) ?? 0) + ms);
    logged.set(work_order_id, people);
  }
  return logged;
}

const TENTH_HOUR_MS = 360_000;
const tenthsOfHours = (ms: number) =>
  Math.floor((ms + TENTH_HOUR_MS / 2) / TENTH_HOUR_MS) / 10;

function hoursFigure({ labour, timed }: Selection): CombinedReportFigure {
  const logged = loggedTime(labour);
  const missing = timed.filter((order) => !logged.has(order.id)).length;
  const ms = [...logged.values()]
    .flatMap((people) => [...people.values()])
    .reduce((sum, own) => sum + own, 0);
  return {
    value: logged.size === 0 && missing > 0 ? null : tenthsOfHours(ms),
    unit: { kind: "hours" },
    missing,
  };
}

function quantityFigure({ parts }: Selection): CombinedReportFigure {
  const units = new Set(parts.map((part) => part.unit));
  const thousandths = parts.reduce(
    (sum, part) => sum + Math.round(part.quantity * 1000),
    0,
  );
  const [unit = null] = units;
  return units.size > 1
    ? { value: null, unit: { kind: "quantity", unit: null }, missing: 0 }
    : {
        value: thousandths / 1000,
        unit: { kind: "quantity", unit },
        missing: 0,
      };
}

function fieldFigure(
  { assets, orders }: Selection,
  kind: "sum" | "average",
  field: CombinedReportField,
): CombinedReportFigure {
  const rows: readonly ReportRow[] = field.record === "asset" ? assets : orders;
  const known = rows
    .map((row) => row.values[field.id])
    .filter((value) => typeof value === "number");
  const sum = known.reduce((total, value) => total + value, 0);
  const empty = known.length === 0 && (kind === "average" || rows.length > 0);
  return {
    value: empty ? null : kind === "sum" ? sum : sum / known.length,
    unit: { kind: "quantity", unit: field.unit ?? null },
    missing: rows.length - known.length,
  };
}

function figureOf(
  selection: Selection,
  measure: CombinedReportMeasure,
  fields: readonly CombinedReportField[],
  currency: string,
): CombinedReportFigure {
  switch (measure.kind) {
    case "count": {
      const counted = {
        asset: selection.assets,
        work_order: selection.orders,
        labour: selection.labour,
        part: selection.parts,
      } satisfies Record<ReportRecord, readonly unknown[]>;
      return {
        value: counted[measure.record].length,
        unit: { kind: "count" },
        missing: 0,
      };
    }
    case "hours_worked":
      return hoursFigure(selection);
    case "parts_quantity":
      return quantityFigure(selection);
    case "parts_cost":
      return {
        value: Number(
          roundTenThousandthsToCents(
            selection.parts.reduce(
              (sum, part) => sum + tenThousandths(part.amount),
              0n,
            ),
          ),
        ),
        unit: { kind: "money", currency },
        missing: 0,
      };
    default:
      return fieldFigure(
        selection,
        measure.kind,
        fieldOf(fields, measure.field),
      );
  }
}

const compareValues = (a: AssetFieldValue, b: AssetFieldValue): number =>
  typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b));

function passes(row: ReportRow, filter: ReportFilter): boolean {
  const value = row.values[filter.field];
  if (value === undefined) return false;
  if ("is" in filter) return filter.is.includes(value);
  return (
    (filter.from === null || compareValues(value, filter.from) >= 0) &&
    (filter.to === null || compareValues(value, filter.to) <= 0)
  );
}

function keysOf(
  field: CombinedReportField,
  subjects: readonly ReportRow[],
): ReportGroupKey[] {
  if (subjects.length === 0) return [{ state: "no_record" }];
  const values = new Set(subjects.map((row) => row.values[field.id]));
  return [...values].map((value) =>
    value === undefined ? { state: "not_recorded" } : { state: "value", value },
  );
}

function groupLabel(field: CombinedReportField, key: ReportGroupKey): string {
  if (key.state === "value") return formatAssetValue(field, key.value);
  if (key.state === "not_recorded") return t("session.report.notRecorded");
  return field.record === "asset"
    ? t("session.report.noAsset")
    : t("session.report.noWorkOrder");
}

const LAST = Number.MAX_SAFE_INTEGER;

/** Recorded values first, choices in their own order, then the gaps. */
function groupRank(field: CombinedReportField, key: ReportGroupKey): number {
  if (key.state === "no_record") return LAST;
  if (key.state === "not_recorded") return LAST - 1;
  if (key.value === true) return -1;
  const at = field.options?.findIndex((option) => option.id === key.value);
  return at === undefined ? 0 : at < 0 ? LAST - 2 : at;
}

function groupSelection(
  selection: Selection,
  field: CombinedReportField,
): { key: ReportGroupKey; selection: Selection }[] {
  const groups = new Map<
    string,
    { key: ReportGroupKey; selection: Selection }
  >();
  const into = (subjects: readonly ReportRow[]): Selection[] =>
    keysOf(field, subjects).map((key) => {
      const id = JSON.stringify(key);
      const group = groups.get(id) ?? {
        key,
        selection: { assets: [], orders: [], timed: [], labour: [], parts: [] },
      };
      groups.set(id, group);
      return group.selection;
    });

  const assets = new Map(selection.assets.map((row) => [row.id, row]));
  const orders = new Map(selection.orders.map((row) => [row.id, row]));
  const assetsAt = (ids: readonly (string | null)[]) =>
    ids.flatMap((id) => (id === null ? [] : (assets.get(id) ?? [])));
  const coveredBy = new Map<string, ReportOrder[]>();
  for (const order of selection.orders)
    for (const id of order.asset_ids)
      coveredBy.set(id, [...(coveredBy.get(id) ?? []), order]);

  const byAsset = field.record === "asset";
  for (const asset of selection.assets)
    for (const group of into(
      byAsset ? [asset] : (coveredBy.get(asset.id) ?? []),
    ))
      group.assets.push(asset);
  for (const order of selection.orders)
    for (const group of into(byAsset ? assetsAt(order.asset_ids) : [order]))
      group.orders.push(order);
  for (const order of selection.timed)
    for (const group of into(byAsset ? assetsAt([order.asset_id]) : [order]))
      group.timed.push(order);
  for (const entry of selection.labour) {
    const order = orders.get(entry.work_order_id);
    if (!order) continue;
    for (const group of into(byAsset ? assetsAt([order.asset_id]) : [order]))
      group.labour.push(entry);
  }
  for (const entry of selection.parts) {
    const order = orders.get(entry.work_order_id);
    if (!order) continue;
    for (const group of into(byAsset ? assetsAt([entry.asset_id]) : [order]))
      group.parts.push(entry);
  }
  return [...groups.values()];
}

/**
 * Combines one period's records. Each record is chosen once and measured from
 * its own list, never from joined rows, so an order with three labour and
 * five parts entries is still one order. Assets without work orders are named
 * only when every work order in the period is known.
 */
export function combineRecords(
  records: CombinedRecords,
  report: CombinedReport,
  fields: readonly CombinedReportField[],
): ReportAnswer {
  const { coverage, currency } = records;
  if (report.activity === "without_work_orders" && !coverage.complete)
    return { state: "unavailable", coverage };

  const filtersOn = (record: ReportSubject) =>
    report.filters.filter(
      (filter) => fieldOf(fields, filter.field).record === record,
    );
  const assetFilters = filtersOn("asset");
  const orderFilters = filtersOn("work_order");
  const orders = records.orders.filter((order) =>
    orderFilters.every((filter) => passes(order, filter)),
  );
  const active = new Set(orders.flatMap((order) => order.asset_ids));
  const assets = records.assets.filter(
    (asset) =>
      assetFilters.every((filter) => passes(asset, filter)) &&
      (report.activity === "all" ||
        active.has(asset.id) === (report.activity === "with_work_orders")),
  );

  const narrowed = report.activity !== "all" || assetFilters.length > 0;
  const chosen = new Set(assets.map((asset) => asset.id));
  const belongs = (asset: string | null) =>
    !narrowed || (asset !== null && chosen.has(asset));
  const kept = new Map(
    orders
      .filter((order) => !narrowed || order.asset_ids.some(belongs))
      .map((order) => [order.id, order]),
  );
  const labour = records.labour.filter((entry) =>
    kept.has(entry.work_order_id),
  );
  const parts = records.parts.filter((entry) => kept.has(entry.work_order_id));
  const selection: Selection = {
    assets,
    orders: [...kept.values()],
    timed: [...kept.values()].filter((order) => belongs(order.asset_id)),
    labour: labour.filter((entry) =>
      belongs(kept.get(entry.work_order_id)?.asset_id ?? null),
    ),
    parts: parts.filter((entry) => belongs(entry.asset_id)),
  };

  const figuresOf = (of: Selection) =>
    report.measures.map((measure) => figureOf(of, measure, fields, currency));
  const field = report.group === null ? null : fieldOf(fields, report.group);
  const reads = (record: ReportRecord) =>
    report.measures.some(
      (measure) => measuredRecord(measure, fields) === record,
    );
  const readsHours = report.measures.some(
    (measure) => measure.kind === "hours_worked",
  );
  /** Entries no measure reads would open a group that shows a false zero. */
  const measured: Selection = {
    ...selection,
    timed: readsHours ? selection.timed : [],
    labour: reads("labour") ? selection.labour : [],
    parts: reads("part") ? selection.parts : [],
  };
  const groups = field
    ? groupSelection(measured, field)
        .map(({ key, selection: own }) => ({
          key,
          label: groupLabel(field, key),
          figures: figuresOf(own),
          assets: own.assets,
          work_orders: own.orders,
        }))
        .sort(
          (a, b) =>
            groupRank(field, a.key) - groupRank(field, b.key) ||
            a.label.localeCompare(b.label),
        )
    : [];
  return {
    state: "available",
    coverage,
    totals: figuresOf(selection),
    groups,
    assets,
    work_orders: selection.orders,
    time: { work_orders: selection.timed, labour: selection.labour },
    left_out: {
      labour: labour.length - selection.labour.length,
      parts: parts.length - selection.parts.length,
    },
  };
}
