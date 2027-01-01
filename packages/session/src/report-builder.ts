import {
  type Backlog,
  type BacklogOrder,
  backlogAssetText,
  backlogPriorityText,
  parseBacklog,
  parseBacklogOrder,
} from "./backlog.ts";
import {
  type BacklogFilters,
  backlogFilterFields,
  backlogReport,
  openingBacklogView,
} from "./backlog-report.ts";
import {
  type BacklogColumn,
  type BacklogSort,
  backlogColumns,
  backlogSortDirections,
  backlogSortFields,
} from "./backlog-sort.ts";
import { parseBacklogViewSettings } from "./backlog-view.ts";
import { labourTotal } from "./labour-estimate.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import {
  PM_COMPLIANCE_DAYS,
  PM_OUTCOMES,
  type PmComplianceCycle,
  type PmComplianceFilter,
  pmComplianceCycleId,
  pmComplianceCycles,
  pmComplianceTotals,
  pmComplianceWholeSite,
} from "./pm-compliance.ts";
import {
  type PmComplianceCyclesAnswer,
  parsePmComplianceCycle,
  parsePmComplianceCyclesAnswer,
} from "./pm-compliance-view.ts";
import {
  type CalculationComparison,
  parseCalculationComparison,
} from "./report-calculation.ts";
import {
  parseReportCalculation,
  type ReportCalculation,
} from "./report-chart-calculation.ts";
import {
  parseReportChartDetails,
  type ReportChartDetails,
  reportChartDetails,
} from "./report-chart-details.ts";
import {
  parseReportChartOptions,
  type ReportChartOptions,
  reportChartProblems,
  reportTemplateChartOptions,
} from "./report-chart-options.ts";
import {
  isPortableCombination,
  parseReportCombinations,
  type ReportCombination,
} from "./report-combination.ts";
import {
  MAINTENANCE_COST_MEASURES,
  type MaintenanceCost,
  type MaintenanceCostLeftOut,
  type MaintenanceCostMeasure,
  type MaintenanceCostPosting,
  type MaintenanceCostTarget,
  maintenanceCostEvidence,
  maintenanceCostKindLabel,
  maintenanceCostPostingId,
  type OtherCurrency,
  parseMaintenanceCost,
  parseMaintenanceCostPosting,
  parseMaintenanceCostTarget,
  parseOtherCurrencies,
  projectMaintenanceCost,
} from "./report-cost.ts";
import {
  blankReportPages,
  copyReportPages,
  parseReportPages,
  type ReportFilterField,
  type ReportPages,
} from "./report-pages.ts";
import {
  countOf,
  countOrNull,
  exactly,
  grantAccess,
  grantAccessOf,
  inField,
  listOf,
  NO_CREW,
  nameOf,
  numberOrNull,
  oneOf,
  type ReportGrantAccess,
  ReportProblem,
  revisionOf,
  timeOf,
  unique,
  uuidOf,
  uuidOrNull,
} from "./report-parse.ts";
import {
  PART_USAGE_MEASURES,
  type PartUsageMeasure,
  type PartUsageReportAnswer,
  type PartUsageReportMovement,
  type PartUsageTotals,
  parsePartUsageMovement,
  parsePartUsageReport,
  partUsageDefinition,
  partUsageEvidence,
  partUsageFigure,
  partUsageReport,
} from "./report-parts.ts";
import {
  parsePeriodDates,
  parseReportDates,
  parseWidgetDates,
  type ReportDates as ReportDashboardDates,
  type ReportPeriodDates,
  type ReportWidgetDates,
} from "./report-period.ts";
import { type PivotSettings, parsePivotSettings } from "./report-pivot.ts";
import {
  DOWNTIME_FIELDS,
  type DowntimeField,
  downtimeCauseText,
} from "./report-pivot-downtime.ts";
import {
  parseReliabilityComparison,
  parseReliabilityEvent,
  parseReliabilityReading,
  parseReliabilityTargetView,
  projectReliabilityChart,
  projectReliabilityReading,
  RELIABILITY_MEASURES,
  type ReliabilityAnswer,
  type ReliabilityChart,
  type ReliabilityComparison,
  type ReliabilityEvent,
  type ReliabilityMeasure,
  type ReliabilityReading,
  type ReliabilityTargetView,
  reliabilityEventId,
  reliabilityReading,
} from "./report-reliability.ts";
import { SavedViewProblem } from "./saved-view.ts";
import { dayLabel, isDay } from "./schedule.ts";
import {
  isWorkOrderStatus,
  workOrderStatuses,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import { isPriority } from "./work-order-priority.ts";

export {
  MAX_REPORT_NAME,
  NO_CREW,
  type ReportField,
  type ReportGrantAccess,
  ReportProblem,
} from "./report-parse.ts";

export const MAX_REPORT_CHARTS = 20;
/** The most evidence rows one answer holds for a chart. */
export const REPORT_PAGE_ROWS = 100;

const backlogCapability = {
  source: "backlog",
  dated: false,
  groups: ["priority", "status", "asset", "location"],
  filters: backlogFilterFields,
  records: ["asset", "location", "assignee"],
  columns: backlogColumns,
  sorts: backlogSortFields,
} as const;

const BACKLOG_MEASURES = {
  backlog_count: { ...backlogCapability, unit: "work_orders" },
  backlog_hours: { ...backlogCapability, unit: "hours" },
} as const;

export const REPORT_MEASURES = {
  ...BACKLOG_MEASURES,
  ...RELIABILITY_MEASURES,
  ...MAINTENANCE_COST_MEASURES,
  ...PART_USAGE_MEASURES,
  pm_compliance: {
    source: "pm_compliance",
    dated: true,
    groups: ["crew", "asset", "plan"],
    filters: ["asset", "crew"],
    records: ["asset", "crew"],
    columns: ["plan", "asset", "crew", "date", "outcome", "workOrder"],
    sorts: ["plan", "asset", "crew", "date", "outcome"],
    unit: "percent",
  },
} as const;

export type ReportMeasure = keyof typeof REPORT_MEASURES;
export type ReportUnit = (typeof REPORT_MEASURES)[ReportMeasure]["unit"];
export type ReportGroup =
  (typeof REPORT_MEASURES)[ReportMeasure]["groups"][number];
/** What a pivot may group by: downtime also splits by day, shift and cause. */
export type ReportPivotField = ReportGroup | DowntimeField;
const complianceOwnFilters = ["location", "plan"] as const;
type ComplianceOwnFilter = (typeof complianceOwnFilters)[number];
/**
 * A record a chart's filter can name. A PM compliance chart has `location` and
 * `plan` only when it was made with them, so a shared filter reaches no other.
 */
export type ReportRecordField =
  | (typeof REPORT_MEASURES)[ReportMeasure]["records"][number]
  | ComplianceOwnFilter;
export type ReportPresentation = "headline" | "bar" | "table";

type BacklogMeasures = keyof typeof BACKLOG_MEASURES;
type DatedMeasure = Exclude<ReportMeasure, BacklogMeasures>;
type Capability<M extends ReportMeasure> = (typeof REPORT_MEASURES)[M];
type BacklogGroupField = (typeof backlogCapability)["groups"][number];
type PmGroupField = Capability<"pm_compliance">["groups"][number];

const measureIn =
  <M extends ReportMeasure>(measures: Record<M, unknown>) =>
  (measure: ReportMeasure): measure is M =>
    Object.hasOwn(measures, measure);
const isBacklogMeasure = measureIn<BacklogMeasures>(BACKLOG_MEASURES);
const isReliabilityMeasure =
  measureIn<ReliabilityMeasure>(RELIABILITY_MEASURES);
const isCostMeasure = measureIn<MaintenanceCostMeasure>(
  MAINTENANCE_COST_MEASURES,
);
const isPartsMeasure = measureIn<PartUsageMeasure>(PART_USAGE_MEASURES);

const chartWith =
  <M extends ReportMeasure>(known: (measure: ReportMeasure) => measure is M) =>
  <C extends { readonly measure: ReportMeasure }>(
    chart: C,
  ): chart is Extract<C, { readonly measure: M }> =>
    known(chart.measure);
export const isReportBacklogChart = chartWith(isBacklogMeasure);
export const isReportReliabilityChart = chartWith(isReliabilityMeasure);
export const isReportCostChart = chartWith(isCostMeasure);
export const isReportPartsChart = chartWith(isPartsMeasure);

/** The last days up to today, or two fixed days, on the site's calendar. */
export type ReportDates =
  | { kind: "days"; days: (typeof PM_COMPLIANCE_DAYS)[number] }
  | { kind: "fixed"; from: string; to: string };

/** A dated chart's own days or moving period, or the report's shared one. */
export type ReportChartDates =
  | ReportDates
  | Exclude<ReportWidgetDates, { kind: "live" }>;

interface BacklogChartSettings {
  readonly measure: BacklogMeasures;
  readonly filters: BacklogFilters;
  /** Null until chosen: the report's shared period, or live without one. */
  readonly dates: ReportWidgetDates | null;
  readonly sort: BacklogSort;
  readonly columns: readonly BacklogColumn[];
}

interface DatedChartSettings<M extends DatedMeasure> {
  readonly measure: M;
  /** Record ids; a PM chart's `crew` and `location` may also be `none`, for cycles without one. */
  readonly filters: {
    readonly [Field in Capability<M>["filters"][number]]: string | null;
  };
  readonly dates: ReportChartDates;
  readonly sort: {
    readonly field: Capability<M>["sorts"][number];
    readonly direction: BacklogSort["direction"];
  };
  readonly columns: readonly Capability<M>["columns"][number][];
}
type ComplianceChartSettings = DatedChartSettings<"pm_compliance"> & {
  readonly filters: { readonly [Field in ComplianceOwnFilter]?: string | null };
};
type ReliabilityChartSettings = DatedChartSettings<ReliabilityMeasure> &
  Pick<ReliabilityChart, "filters">;
type CostChartSettings = DatedChartSettings<MaintenanceCostMeasure>;
type PartsChartSettings = DatedChartSettings<PartUsageMeasure>;

type ReportChartSettings =
  | BacklogChartSettings
  | ComplianceChartSettings
  | ReliabilityChartSettings
  | CostChartSettings
  | PartsChartSettings;

interface ChartHead<
  Group extends ReportGroup,
  Measure extends ReportMeasure,
  Field extends ReportPivotField = Group,
> {
  readonly id: string;
  readonly title: string | null;
  readonly presentation: ReportPresentation;
  readonly group: Group | null;
  /** Each of these is left out until the author chooses it. */
  readonly options?: ReportChartOptions;
  readonly pivot?: PivotSettings<Field, Measure>;
  readonly calculation?: ReportCalculation;
}

export type ReportBacklogChart = ChartHead<BacklogGroupField, BacklogMeasures> &
  BacklogChartSettings;
export type ReportComplianceChart = ChartHead<PmGroupField, "pm_compliance"> &
  ComplianceChartSettings;
export type ReportReliabilityChart = ChartHead<
  Capability<ReliabilityMeasure>["groups"][number],
  "downtime",
  DowntimeField
> &
  ReliabilityChartSettings;
export type ReportCostChart = ChartHead<
  Capability<MaintenanceCostMeasure>["groups"][number],
  never
> &
  CostChartSettings;
export type ReportPartsChart = ChartHead<
  Capability<PartUsageMeasure>["groups"][number],
  never
> &
  PartsChartSettings;
export type ReportChart =
  | ReportBacklogChart
  | ReportComplianceChart
  | ReportReliabilityChart
  | ReportCostChart
  | ReportPartsChart;
/** A chart that always covers some dates; Backlog may be live. */
export type ReportDatedChart = Exclude<ReportChart, ReportBacklogChart>;

/** What a report shows: settings only, never the records or their figures. */
export interface ReportDefinition {
  readonly charts: readonly ReportChart[];
  /** Left out until someone arranges the report. */
  readonly pages?: ReportPages;
  /** The period its charts share and what to compare it with, once chosen. */
  readonly dates?: ReportDashboardDates;
  /** Combined records, each with its own dates and filters. Left out when none. */
  readonly combined?: readonly ReportCombination[];
}

/**
 * A chart Hum can't read any more, such as one of a retired measure. Its
 * settings stay as they were until a person replaces or removes it, and
 * nothing runs or publishes it.
 */
export interface UnresolvedReportChart {
  readonly id: string;
  readonly title: string | null;
  readonly unresolved: {
    readonly measure: string;
    readonly [setting: string]: unknown;
  };
}
export type ReportDraftChart = ReportChart | UnresolvedReportChart;

/** What a draft or a past version holds. */
export interface ReportDraftDefinition {
  readonly charts: readonly ReportDraftChart[];
  readonly pages?: ReportPages;
  readonly dates?: ReportDashboardDates;
  readonly combined?: readonly ReportCombination[];
}

/** A record the template's reader picks at their own site. */
export interface ReportTemplateChoice {
  readonly chart: string;
  readonly field: ReportRecordField;
}

export interface ReportTemplateDefinition extends ReportDefinition {
  readonly choose: readonly ReportTemplateChoice[];
}

/** A named view's own settings for some of its report's charts. */
export interface ReportViewDefinition {
  readonly charts: readonly ({ readonly id: string } & ReportChartSettings)[];
}

/** A reader's own unsaved changes to a published report. */
export interface ReportReaderFilters {
  readonly view: ReportViewDefinition;
  /** Shared dates in place of the report's own; null keeps them. */
  readonly dates: ReportDashboardDates | null;
}

interface Saved<Definition> {
  id: string;
  /** Goes up with each saved change. */
  revision: number;
  name: string;
  definition: Definition;
}
/** What to save over the revision last read; 0 makes it. */
type Save<Definition> = Omit<Saved<Definition>, "id">;

const reportAccess = [...grantAccess, "owner"] as const;
/** Viewers read and run a report, editors also publish to it, its owner also shares it. */
export type ReportAccess = (typeof reportAccess)[number];

/** A report as last published, and what its reader may do with it. */
export interface SavedReport extends Saved<ReportDefinition> {
  access: ReportAccess;
}
export type SaveReport = Save<ReportDefinition>;

/** One person's unpublished changes to a report, private to them. */
export interface SavedReportDraft extends Saved<ReportDraftDefinition> {
  report_id: string;
  /** The report revision it changes; 0 for a report never saved. */
  base: number;
}
export type SaveReportDraft = Omit<SavedReportDraft, "id">;

/** Where a past version goes: a new draft, or over a revision of the person's own. */
export interface RestoreReport {
  draft_id: string;
  /** The published revision the person is looking at. */
  base: number;
  /** The draft revision to replace; 0 makes the draft. */
  revision: number;
}

export interface ReportGrant {
  person_id: string;
  name: string;
  access: ReportGrantAccess;
}

export type SavedReportTemplate = Saved<ReportTemplateDefinition>;
export type SaveReportTemplate = Save<ReportTemplateDefinition>;
export type SavedReportView = Saved<ReportViewDefinition>;
export type SaveReportView = Save<ReportViewDefinition>;

export interface ReportRefusal {
  error:
    | "not_found"
    | "changed"
    | "name_taken"
    /** A filter names a record this site doesn't have. */
    | "record_not_here"
    | "view_outdated"
    | "run_active"
    /** Only a finished run whose results are still kept can be exported. */
    | "run_not_ready"
    /** One export at a time: wait for the other, or cancel it. */
    | "export_active"
    | "export_not_ready"
    /** The run holds no finished results of a report as published. */
    | "nothing_to_capture"
    /** The reader sees the report but may not change this about it. */
    | "access_refused"
    /** A shared report changes only by publishing a draft. */
    | "publish_draft"
    /** A chart needs a replacement, or removing, first. */
    | "chart_unresolved"
    /** Nobody else with that id can read this site. */
    | "person_not_here"
    | "person_blocked"
    | "owner_active"
    /** The site has no such crew in use, or the role can't read it. */
    | "audience_not_here"
    /** The person can't open the replacement, or it can't take the link. */
    | "replacement_refused"
    | "schedule_paused"
    /**
     * It didn't fail, may have arrived, or its person may no longer get it; or
     * mail is off, or a restore left Hum nothing to send again.
     */
    | "not_retryable";
}

function datesOf(value: unknown): ReportChartDates {
  if (isObject(value) && (value.kind === "inherit" || value.kind === "own")) {
    const dates = inField("dates", () => parseWidgetDates(value));
    if (dates.kind !== "live") return dates;
  }
  if (isObject(value) && value.kind === "days") {
    const { days } = exactly(value, ["kind", "days"], "dates");
    return { kind: "days", days: oneOf(days, PM_COMPLIANCE_DAYS, "dates") };
  }
  const { kind, from, to } = exactly(value, ["kind", "from", "to"], "dates");
  if (
    kind !== "fixed" ||
    typeof from !== "string" ||
    typeof to !== "string" ||
    !isDay(from) ||
    !isDay(to) ||
    from > to
  )
    throw new ReportProblem("dates");
  return { kind, from, to };
}

const settingKeys = ["measure", "filters", "dates", "sort", "columns"] as const;

function backlogSettings(
  measure: BacklogMeasures,
  { filters, dates: given, sort, columns }: Record<string, unknown>,
): BacklogChartSettings {
  const dates =
    given === null ? null : inField("dates", () => parseWidgetDates(given));
  try {
    const read = parseBacklogViewSettings({
      measure: openingBacklogView.measure,
      presentation: openingBacklogView.presentation,
      filters,
      sort,
      columns,
    });
    return {
      measure,
      filters: read.filters,
      dates,
      sort: read.sort,
      columns: read.columns,
    };
  } catch (err) {
    if (err instanceof SavedViewProblem) throw new ReportProblem(err.field);
    throw err;
  }
}

/** The dates, sort and columns of a dated chart, from what its measure offers. */
function datedParts<Sort extends string, Column extends string>(
  given: Record<string, unknown>,
  offered: {
    readonly sorts: readonly Sort[];
    readonly columns: readonly Column[];
  },
) {
  const dates = datesOf(given.dates);
  const sort = exactly(given.sort, ["field", "direction"], "sort");
  return {
    dates,
    sort: {
      field: oneOf(sort.field, offered.sorts, "sort"),
      direction: oneOf(sort.direction, backlogSortDirections, "sort"),
    },
    columns: unique(
      listOf(
        given.columns,
        (each) => oneOf(each, offered.columns, "columns"),
        "columns",
      ),
      (each) => each,
      "columns",
    ),
  };
}

function complianceSettings(
  given: Record<string, unknown>,
): ComplianceChartSettings {
  const own = complianceOwnFilters.filter(
    (field) => isObject(given.filters) && Object.hasOwn(given.filters, field),
  );
  const filters = exactly<"asset" | "crew" | ComplianceOwnFilter>(
    given.filters,
    ["asset", "crew", ...own],
    "filters",
  );
  const idOrNone = (value: unknown) =>
    value === NO_CREW ? NO_CREW : uuidOrNull(value, "filters");
  return {
    measure: "pm_compliance",
    filters: {
      asset: uuidOrNull(filters.asset, "filters"),
      crew: idOrNone(filters.crew),
      ...(own.includes("location") && { location: idOrNone(filters.location) }),
      ...(own.includes("plan") && {
        plan: uuidOrNull(filters.plan, "filters"),
      }),
    },
    ...datedParts(given, REPORT_MEASURES.pm_compliance),
  };
}

function reliabilitySettings(
  measure: ReliabilityMeasure,
  given: Record<string, unknown>,
): ReliabilityChartSettings {
  const { filters } = given;
  const typed = isObject(filters) && Object.hasOwn(filters, "asset_type");
  const { asset, asset_type } = exactly<"asset" | "asset_type">(
    filters,
    typed ? ["asset", "asset_type"] : ["asset"],
    "filters",
  );
  return {
    measure,
    filters: {
      asset: uuidOrNull(asset, "filters"),
      ...(typed && { asset_type: uuidOrNull(asset_type, "filters") }),
    },
    ...datedParts(given, RELIABILITY_MEASURES[measure]),
  };
}

function costSettings(
  measure: MaintenanceCostMeasure,
  given: Record<string, unknown>,
): CostChartSettings {
  const filters = exactly(given.filters, ["asset", "location"], "filters");
  return {
    measure,
    filters: {
      asset: uuidOrNull(filters.asset, "filters"),
      location: uuidOrNull(filters.location, "filters"),
    },
    ...datedParts(given, MAINTENANCE_COST_MEASURES[measure]),
  };
}

function partsSettings(
  measure: PartUsageMeasure,
  given: Record<string, unknown>,
): PartsChartSettings {
  const filters = exactly(given.filters, ["part", "storeroom"], "filters");
  return {
    measure,
    filters: {
      part: uuidOrNull(filters.part, "filters"),
      storeroom: uuidOrNull(filters.storeroom, "filters"),
    },
    ...datedParts(given, PART_USAGE_MEASURES[measure]),
  };
}

const measures = Object.keys(REPORT_MEASURES) as ReportMeasure[];

function settingsOf(given: Record<string, unknown>): ReportChartSettings {
  const measure = oneOf(given.measure, measures, "measure");
  if (isReliabilityMeasure(measure)) return reliabilitySettings(measure, given);
  if (isCostMeasure(measure)) return costSettings(measure, given);
  if (isPartsMeasure(measure)) return partsSettings(measure, given);
  return measure === "pm_compliance"
    ? complianceSettings(given)
    : backlogSettings(measure, given);
}

type Presentations = readonly [ReportPresentation, ...ReportPresentation[]];
const presentationsFor = (group: ReportGroup | null): Presentations =>
  group === null ? ["headline", "table"] : ["bar", "table", "headline"];

/** The ways this chart can show, the recommended one first. */
export const reportPresentations = ({
  group,
}: Pick<ReportChart, "group">): Presentations => presentationsFor(group);

const groupOf = <T extends ReportGroup>(
  value: unknown,
  groups: readonly T[],
): T | null => (value === null ? null : oneOf(value, groups, "group"));

const titleOf = (value: unknown): string | null =>
  value === null ? null : nameOf(value, "charts");

const detailKeys = ["options", "pivot", "calculation"] as const;

const optionsFit = (chart: ReportChart): boolean =>
  !chart.options || reportChartProblems(chart, chart.options).length === 0;

const pivotOf = <F extends string, M extends string>(
  { pivot }: Record<string, unknown>,
  fields: readonly F[],
  measures: readonly M[],
): { pivot?: PivotSettings<F, M> } =>
  pivot === undefined
    ? {}
    : { pivot: parsePivotSettings(pivot, fields, measures) };

function withDetails(
  chart: ReportChart,
  { options, calculation }: Record<string, unknown>,
): ReportChart {
  const read: ReportChart = {
    ...chart,
    ...(options !== undefined && {
      options: inField("options", () => parseReportChartOptions(options)),
    }),
    ...(calculation !== undefined && {
      calculation: parseReportCalculation(calculation, chart.measure),
    }),
  };
  if (!optionsFit(read)) throw new ReportProblem("options");
  return read;
}

/** One chart alone. It may follow a shared period only its report can supply. */
export function parseReportChart(value: unknown): ReportChart {
  const given = exactly(
    value,
    [
      "id",
      "title",
      "presentation",
      "group",
      ...settingKeys,
      ...detailKeys.filter(
        (key) => isObject(value) && Object.hasOwn(value, key),
      ),
    ],
    "charts",
  );
  const settings = settingsOf(given);
  const head = {
    id: uuidOf(given.id, "charts"),
    title: titleOf(given.title),
  };
  const headBy = <T extends ReportGroup>(groups: readonly T[]) => {
    const group = groupOf(given.group, groups);
    return {
      ...head,
      presentation: oneOf(
        given.presentation,
        presentationsFor(group),
        "presentation",
      ),
      group,
    };
  };
  if (isReportReliabilityChart(settings)) {
    return withDetails(
      {
        ...headBy(RELIABILITY_MEASURES.downtime.groups),
        ...settings,
        ...pivotOf<DowntimeField, "downtime">(
          given,
          DOWNTIME_FIELDS,
          settings.measure === "downtime" ? ["downtime"] : [],
        ),
      },
      given,
    );
  }
  if (isReportCostChart(settings)) {
    const { groups } = MAINTENANCE_COST_MEASURES.cost_total;
    return withDetails(
      { ...headBy(groups), ...settings, ...pivotOf(given, groups, []) },
      given,
    );
  }
  if (isReportPartsChart(settings)) {
    const { groups } = PART_USAGE_MEASURES.parts_issued;
    return withDetails(
      { ...headBy(groups), ...settings, ...pivotOf(given, groups, []) },
      given,
    );
  }
  if (settings.measure === "pm_compliance") {
    const { groups } = REPORT_MEASURES.pm_compliance;
    return withDetails(
      {
        ...headBy(groups),
        ...settings,
        ...pivotOf(given, groups, ["pm_compliance"]),
      },
      given,
    );
  }
  const { groups } = backlogCapability;
  return withDetails(
    {
      ...headBy(groups),
      ...settings,
      ...pivotOf(given, groups, ["backlog_count", "backlog_hours"]),
    },
    given,
  );
}

/** A chart kept outside any report, which has no shared period to follow. */
export function parseStandaloneReportChart(value: unknown): ReportChart {
  const chart = parseReportChart(value);
  if (chart.dates?.kind === "inherit") throw new ReportProblem("dates");
  return chart;
}

function draftChartOf(value: unknown): ReportDraftChart {
  if (!isObject(value) || !Object.hasOwn(value, "unresolved"))
    return parseReportChart(value);
  const given = exactly(value, ["id", "title", "unresolved"], "charts");
  const { unresolved } = given;
  if (!isObject(unresolved)) throw new ReportProblem("charts");
  const { measure } = unresolved;
  if (typeof measure !== "string") throw new ReportProblem("measure");
  return {
    id: uuidOf(given.id, "charts"),
    title: titleOf(given.title),
    unresolved: { ...unresolved, measure },
  };
}

function pastChartOf(value: unknown): ReportDraftChart {
  try {
    return parseReportChart(value);
  } catch (err) {
    if (!(err instanceof ReportProblem) || !isObject(value)) throw err;
    const { id, title, ...unresolved } = value;
    return draftChartOf({ id, title, unresolved });
  }
}

function chartsOf<T extends { readonly id: string }>(
  value: unknown,
  read: (each: unknown) => T,
): T[] {
  const charts = unique(
    listOf(value, read, "charts"),
    ({ id }) => id,
    "charts",
  );
  if (charts.length === 0 || charts.length > MAX_REPORT_CHARTS)
    throw new ReportProblem("charts");
  return charts;
}

export const isUnresolvedReportChart = (
  chart: ReportDraftChart,
): chart is UnresolvedReportChart => "unresolved" in chart;

/** What pages need to know of a chart; an unresolved one keeps its old dates and filters. */
export function placedReportChart(chart: ReportDraftChart) {
  if (!isUnresolvedReportChart(chart)) return chart;
  const { dates, filters } = chart.unresolved;
  return {
    id: chart.id,
    dates:
      isObject(dates) && typeof dates.kind === "string"
        ? { kind: dates.kind }
        : null,
    filters: isObject(filters) ? filters : {},
  };
}

const lacksDates = ({ charts, dates }: ReportDraftDefinition): boolean =>
  !dates &&
  charts.some(
    (chart) =>
      !isUnresolvedReportChart(chart) && chart.dates?.kind === "inherit",
  );

function definitionOf<T extends ReportDraftChart>(
  value: unknown,
  read: (each: unknown) => T,
): {
  charts: T[];
  pages?: ReportPages;
  dates?: ReportDashboardDates;
  combined?: ReportCombination[];
} {
  const has = (key: "pages" | "dates" | "combined") =>
    isObject(value) && Object.hasOwn(value, key);
  const given = exactly(
    value,
    ["charts", ...(["pages", "dates", "combined"] as const).filter(has)],
    "definition",
  );
  const charts = chartsOf(given.charts, read);
  const definition = {
    charts,
    ...(has("pages") && {
      pages: parseReportPages(given.pages, charts.map(placedReportChart)),
    }),
    ...(has("dates") && {
      dates: inField("dates", () => parseReportDates(given.dates)),
    }),
    ...(has("combined") && {
      combined: parseReportCombinations(given.combined),
    }),
  };
  if (lacksDates(definition)) throw new ReportProblem("dates");
  return definition;
}

export const parseReportDefinition = (value: unknown): ReportDefinition =>
  definitionOf(value, parseReportChart);

export const parseReportDraftDefinition = (
  value: unknown,
): ReportDraftDefinition => definitionOf(value, draftChartOf);

/** A definition as an earlier Hum published it: what no longer reads is unresolved. */
export const parsePastReportDefinition = (
  value: unknown,
): ReportDraftDefinition => definitionOf(value, pastChartOf);

/** The definition to run or publish; null while a chart is unresolved. */
export function resolvedReportDefinition({
  charts,
  pages,
  dates,
  combined,
}: ReportDraftDefinition): ReportDefinition | null {
  const resolved = charts.flatMap((chart) =>
    isUnresolvedReportChart(chart) ? [] : [chart],
  );
  return resolved.length === charts.length
    ? {
        charts: resolved,
        ...(pages && { pages }),
        ...(dates && { dates }),
        ...(combined && { combined }),
      }
    : null;
}

/** The chart without the author's title, notes, axis words or references. */
const templateChart = (chart: ReportChart): ReportChart => ({
  ...chart,
  title: null,
  ...(chart.options && { options: reportTemplateChartOptions(chart.options) }),
  ...(chart.calculation && {
    calculation: { ...chart.calculation, description: null },
  }),
});

export function parseReportTemplateDefinition(
  value: unknown,
): ReportTemplateDefinition {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { choose: asked, ...rest } = value;
  const { charts, pages, dates, combined } = parseReportDefinition(rest);
  if (
    combined?.some(
      (each) => each.title !== null || !isPortableCombination(each),
    )
  )
    throw new ReportProblem("combined");
  if (
    pages &&
    JSON.stringify(pages) !== JSON.stringify(blankReportPages(pages))
  )
    throw new ReportProblem("pages");
  if (
    charts.some(
      (chart) =>
        JSON.stringify(chart) !== JSON.stringify(templateChart(chart)) ||
        reportRecordFilters(chart).length > 0,
    )
  )
    throw new ReportProblem("charts");
  const choose = listOf(
    asked,
    (each): ReportTemplateChoice => {
      const choice = exactly(each, ["chart", "field"], "choose");
      const chart = charts.find(({ id }) => id === choice.chart);
      if (!chart) throw new ReportProblem("choose");
      const field = oneOf(choice.field, recordFields(chart), "choose");
      if (filterAt(chart, field) !== null) throw new ReportProblem("choose");
      return { chart: chart.id, field };
    },
    "choose",
  );
  return {
    charts,
    ...(pages && { pages }),
    ...(dates && { dates }),
    ...(combined && { combined }),
    choose: unique(choose, (each) => `${each.chart}:${each.field}`, "choose"),
  };
}

export function parseReportViewDefinition(
  value: unknown,
): ReportViewDefinition {
  const { charts } = exactly(value, ["charts"], "definition");
  return {
    charts: unique(
      listOf(
        charts,
        (each) => {
          const given = exactly(each, ["id", ...settingKeys], "charts");
          return { id: uuidOf(given.id, "charts"), ...settingsOf(given) };
        },
        "charts",
      ),
      ({ id }) => id,
      "charts",
    ),
  };
}

export function parseReportReaderFilters(value: unknown): ReportReaderFilters {
  const given = exactly(value, ["view", "dates"], "source");
  const { dates } = given;
  return {
    view: parseReportViewDefinition(given.view),
    dates:
      dates === null ? null : inField("dates", () => parseReportDates(dates)),
  };
}

function saveOf<D>(body: unknown, read: (value: unknown) => D): Save<D> {
  const given = exactly(body, ["name", "revision", "definition"], "definition");
  return {
    name: nameOf(given.name, "name"),
    revision: revisionOf(given.revision),
    definition: read(given.definition),
  };
}

function savedOf<D>(value: unknown, read: (value: unknown) => D): Saved<D> {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { id, ...rest } = value;
  const saved = saveOf(rest, read);
  if (saved.revision === 0) throw new ReportProblem("revision");
  return { id: uuidOf(id, "id"), ...saved };
}

function savedList<T extends { id: string }>(
  body: unknown,
  key: "reports" | "templates" | "views" | "drafts",
  read: (value: unknown) => T,
): T[] {
  if (!isObject(body)) throw new ReportProblem("definition");
  return unique(
    listOf(body[key], read, "definition"),
    ({ id }) => id,
    "definition",
  );
}

export const parseSaveReport = (body: unknown): SaveReport =>
  saveOf(body, parseReportDefinition);
export function parseSavedReport(value: unknown): SavedReport {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { access, ...saved } = value;
  return {
    ...savedOf(saved, parseReportDefinition),
    access: oneOf(access, reportAccess, "access"),
  };
}
export const parseSavedReports = (body: unknown): SavedReport[] =>
  savedList(body, "reports", parseSavedReport);

export function parseSaveReportDraft(body: unknown): SaveReportDraft {
  if (!isObject(body)) throw new ReportProblem("definition");
  const { report_id, base, ...content } = body;
  return {
    ...saveOf(content, parseReportDraftDefinition),
    report_id: uuidOf(report_id, "id"),
    base: revisionOf(base),
  };
}
export function parseSavedReportDraft(value: unknown): SavedReportDraft {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { report_id, base, ...saved } = value;
  return {
    ...savedOf(saved, parseReportDraftDefinition),
    report_id: uuidOf(report_id, "id"),
    base: revisionOf(base),
  };
}
export const parseSavedReportDrafts = (body: unknown): SavedReportDraft[] =>
  savedList(body, "drafts", parseSavedReportDraft);

/** The draft revision to publish, so nothing newer goes out unseen. */
export const parsePublishReport = (body: unknown): { revision: number } => ({
  revision: revisionOf(exactly(body, ["revision"], "revision").revision),
});

export function parseRestoreReport(body: unknown): RestoreReport {
  const given = exactly(body, ["draft_id", "base", "revision"], "revision");
  return {
    draft_id: uuidOf(given.draft_id, "id"),
    base: revisionOf(given.base),
    revision: revisionOf(given.revision),
  };
}

export const parseSaveReportGrant = (
  body: unknown,
): Pick<ReportGrant, "access"> => ({
  access: grantAccessOf(exactly(body, ["access"], "access").access),
});
export function parseReportGrants(body: unknown): ReportGrant[] {
  const { grants } = exactly(body, ["grants"], "access");
  return unique(
    listOf(
      grants,
      (each): ReportGrant => {
        const given = exactly(each, ["person_id", "name", "access"], "access");
        return {
          person_id: uuidOf(given.person_id, "id"),
          name: str(given.name, "grant.name"),
          access: grantAccessOf(given.access),
        };
      },
      "access",
    ),
    ({ person_id }) => person_id,
    "access",
  );
}

export const parseSaveReportTemplate = (body: unknown): SaveReportTemplate =>
  saveOf(body, parseReportTemplateDefinition);
export const parseSavedReportTemplate = (value: unknown): SavedReportTemplate =>
  savedOf(value, parseReportTemplateDefinition);
export const parseSavedReportTemplates = (
  body: unknown,
): SavedReportTemplate[] =>
  savedList(body, "templates", parseSavedReportTemplate);

export const parseSaveReportView = (body: unknown): SaveReportView =>
  saveOf(body, parseReportViewDefinition);
export const parseSavedReportView = (value: unknown): SavedReportView =>
  savedOf(value, parseReportViewDefinition);
export const parseSavedReportViews = (body: unknown): SavedReportView[] =>
  savedList(body, "views", parseSavedReportView);

/** A blank chart of one measure, shown the recommended way. */
export function newReportChart(
  id: string,
  measure: ReportMeasure,
): ReportChart {
  const head = {
    id,
    title: null,
    presentation: presentationsFor(null)[0],
    group: null,
  };
  if (isBacklogMeasure(measure))
    return {
      ...head,
      measure,
      filters: openingBacklogView.filters,
      dates: null,
      sort: openingBacklogView.sort,
      columns: openingBacklogView.columns,
    };
  const dates: ReportDates = { kind: "days", days: 30 };
  const sort = { field: "date", direction: "desc" } as const;
  if (isReliabilityMeasure(measure))
    return {
      ...head,
      measure,
      filters: { asset: null },
      dates,
      sort,
      columns: RELIABILITY_MEASURES[measure].columns,
    };
  if (isCostMeasure(measure))
    return {
      ...head,
      measure,
      filters: { asset: null, location: null },
      dates,
      sort,
      columns: MAINTENANCE_COST_MEASURES[measure].columns,
    };
  if (isPartsMeasure(measure))
    return {
      ...head,
      measure,
      filters: { part: null, storeroom: null },
      dates,
      sort,
      columns: PART_USAGE_MEASURES[measure].columns,
    };
  return {
    ...head,
    measure,
    filters: { asset: null, crew: null },
    dates,
    sort,
    columns: REPORT_MEASURES.pm_compliance.columns,
  };
}

function regrouped(chart: ReportChart, group: ReportGroup | null): ReportChart {
  const [presentation] = presentationsFor(group);
  if (isReportReliabilityChart(chart))
    return {
      ...chart,
      presentation,
      group: groupOf(group, RELIABILITY_MEASURES.downtime.groups),
    };
  if (isReportCostChart(chart))
    return {
      ...chart,
      presentation,
      group: groupOf(group, MAINTENANCE_COST_MEASURES.cost_total.groups),
    };
  if (isReportPartsChart(chart))
    return {
      ...chart,
      presentation,
      group: groupOf(group, PART_USAGE_MEASURES.parts_issued.groups),
    };
  return chart.measure === "pm_compliance"
    ? {
        ...chart,
        presentation,
        group: groupOf(group, REPORT_MEASURES.pm_compliance.groups),
      }
    : {
        ...chart,
        presentation,
        group: groupOf(group, backlogCapability.groups),
      };
}

/**
 * Groups the chart and shows it the way recommended for that grouping. Chart
 * options that no longer fit are left out, so the result can always be saved.
 */
export function groupReportChart(
  chart: ReportChart,
  group: ReportGroup | null,
): ReportChart {
  const grouped = regrouped(chart, group);
  if (optionsFit(grouped)) return grouped;
  const { options: _, ...rest } = grouped;
  return rest;
}

export const showReportChartAs = (
  chart: ReportChart,
  presentation: ReportPresentation,
): ReportChart => ({
  ...chart,
  presentation: oneOf(presentation, reportPresentations(chart), "presentation"),
});

type ChartFilters = Partial<
  Record<ReportFilterField | ReportRecordField, string | null>
>;
type Filtered = Pick<ReportChartSettings, "measure" | "filters">;

const recordFields = ({
  measure,
  filters,
}: Filtered): readonly ReportRecordField[] =>
  measure === "pm_compliance"
    ? [
        ...REPORT_MEASURES.pm_compliance.records,
        ...complianceOwnFilters.filter((field) =>
          Object.hasOwn(filters, field),
        ),
      ]
    : REPORT_MEASURES[measure].records;

function filterAt(chart: Filtered, field: ReportRecordField): string | null {
  const filters: ChartFilters = chart.filters;
  return filters[field] ?? null;
}

/** The records a chart's filters name; `No crew` and `No location` name none. */
export const reportRecordFilters = (
  chart: Filtered,
): { field: ReportRecordField; id: string }[] =>
  recordFields(chart).flatMap((field) => {
    const id = filterAt(chart, field);
    return id === null || id === NO_CREW ? [] : [{ field, id }];
  });

/** Changes the filters the chart's measure has and ignores any other. */
export function filterReportChart(
  chart: ReportChart,
  changes: ChartFilters,
): ReportChart {
  const own: ChartFilters = Object.fromEntries(
    Object.entries(changes).filter(
      ([field]) =>
        Object.hasOwn(chart.filters, field) ||
        recordFields(chart).some((known) => known === field),
    ),
  );
  if (isReportReliabilityChart(chart))
    return { ...chart, filters: { ...chart.filters, ...own } };
  if (isReportCostChart(chart))
    return { ...chart, filters: { ...chart.filters, ...own } };
  if (isReportPartsChart(chart))
    return { ...chart, filters: { ...chart.filters, ...own } };
  return chart.measure === "pm_compliance"
    ? { ...chart, filters: { ...chart.filters, ...own } }
    : { ...chart, filters: { ...chart.filters, ...own } };
}

/**
 * The report with its shared filters set on the charts they reach, as a run
 * needs it. A named view goes on top of this, so its own filters win.
 */
export function resolveReportDefinition(
  definition: ReportDefinition,
): ReportDefinition {
  const { charts, pages } = definition;
  if (!pages || pages.filters.length === 0) return definition;
  return {
    ...definition,
    charts: charts.map((chart) =>
      filterReportChart(
        chart,
        Object.fromEntries(
          pages.filters
            .filter(({ except }) => !except.includes(chart.id))
            .map(({ field, value }) => [field, value]),
        ),
      ),
    ),
    pages: { ...pages, filters: [] },
  };
}

/**
 * One of the report's charts as the report shows it, to use outside it. A
 * shared period it follows becomes its own and still moves on with the days.
 */
export function standaloneReportChart(
  report: ReportDefinition,
  id: string,
): ReportChart | null {
  const { charts, dates } = resolveReportDefinition(report);
  const chart = charts.find((each) => each.id === id);
  if (!chart) return null;
  const follows = chart.dates === null || chart.dates.kind === "inherit";
  return dates && follows ? { ...chart, dates: { kind: "own", dates } } : chart;
}

/** Every record the report's charts and shared filters name. */
export const reportDefinitionRecords = ({
  charts,
  pages,
}: ReportDefinition): { field: ReportRecordField; id: string }[] => [
  ...charts.flatMap((chart) => reportRecordFilters(chart)),
  ...(pages?.filters ?? []).flatMap(({ field, value }) =>
    field === "priority" || value === NO_CREW ? [] : [{ field, id: value }],
  ),
];

/** Gives copied charts new ids, and the pages that place them the same ones. */
export function duplicateReport(
  { charts, pages, dates, combined }: ReportDefinition,
  newId: () => string,
): ReportDefinition {
  const ids = new Map(charts.map(({ id }) => [id, newId()]));
  return {
    charts: charts.map((chart) => ({
      ...chart,
      id: ids.get(chart.id) ?? newId(),
    })),
    ...(pages && { pages: copyReportPages(pages, ids, newId) }),
    ...(dates && { dates }),
    ...(combined && {
      combined: combined.map((each) => ({ ...each, id: newId() })),
    }),
  };
}

/**
 * Drops every record, title, written block, link and chart identity the
 * report had. A shared record filter is asked for again on each chart.
 * Combined records that use one site's own fields stay behind: without those
 * fields they would answer a wider question.
 */
export function reportTemplateOf(
  definition: ReportDefinition,
  newId: () => string,
): ReportTemplateDefinition {
  const { charts, pages, dates, combined } = duplicateReport(
    resolveReportDefinition(definition),
    newId,
  );
  const portable = (combined ?? [])
    .filter(isPortableCombination)
    .map((each) => ({ ...each, title: null }));
  const choose: ReportTemplateChoice[] = [];
  return {
    charts: charts.map((chart) => {
      const fields = reportRecordFilters(chart).map(({ field }) => field);
      choose.push(...fields.map((field) => ({ chart: chart.id, field })));
      return filterReportChart(
        templateChart(chart),
        Object.fromEntries(fields.map((field) => [field, null])),
      );
    }),
    ...(pages && { pages: blankReportPages(pages) }),
    ...(dates && { dates }),
    ...(portable.length > 0 && { combined: portable }),
    choose,
  };
}

/**
 * A report from a template and the reader's own records. A null id means
 * every record; a choice left out comes back as missing, never as every one.
 */
export function reportFromTemplate(
  template: ReportTemplateDefinition,
  choices: readonly (ReportTemplateChoice & { readonly id: string | null })[],
  newId: () => string,
): { definition: ReportDefinition } | { missing: ReportTemplateChoice[] } {
  const chosen = template.choose.map((wanted) => ({
    wanted,
    choice: choices.find(
      ({ chart, field }) => chart === wanted.chart && field === wanted.field,
    ),
  }));
  const missing = chosen.flatMap(({ wanted, choice }) =>
    choice ? [] : [wanted],
  );
  if (missing.length > 0) return { missing };
  const { choose: _, ...definition } = template;
  return {
    definition: duplicateReport(
      {
        ...definition,
        charts: template.charts.map((chart) =>
          filterReportChart(
            chart,
            Object.fromEntries(
              chosen.flatMap(({ choice }) =>
                choice?.chart === chart.id ? [[choice.field, choice.id]] : [],
              ),
            ),
          ),
        ),
      },
      newId,
    ),
  };
}

function viewedChart(
  chart: ReportChart,
  view: ReportChartSettings,
): ReportChart | null {
  if (isReportReliabilityChart(chart))
    return isReportReliabilityChart(view)
      ? { ...chart, ...view, measure: chart.measure }
      : null;
  if (isReportCostChart(chart))
    return isReportCostChart(view)
      ? { ...chart, ...view, measure: chart.measure }
      : null;
  if (isReportPartsChart(chart))
    return isReportPartsChart(view)
      ? { ...chart, ...view, measure: chart.measure }
      : null;
  if (chart.measure === "pm_compliance")
    return view.measure === "pm_compliance" ? { ...chart, ...view } : null;
  return isReportBacklogChart(view)
    ? { ...chart, ...view, measure: chart.measure }
    : null;
}

/** The report as the view shows it; null once the view no longer fits it. */
export function applyReportView(
  definition: ReportDefinition,
  view: ReportViewDefinition,
): ReportDefinition | null {
  const seen: ReportChart[] = [];
  for (const chart of definition.charts) {
    const own = view.charts.find(({ id }) => id === chart.id);
    const shown = own ? viewedChart(chart, own) : chart;
    if (!shown) return null;
    seen.push(shown);
  }
  const viewed = { ...definition, charts: seen };
  return !lacksDates(viewed) &&
    view.charts.every(({ id }) => seen.some((chart) => chart.id === id))
    ? viewed
    : null;
}

/** The report as its reader's changes show it; null once they no longer fit it. */
export const applyReaderFilters = (
  definition: ReportDefinition,
  { view, dates }: ReportReaderFilters,
): ReportDefinition | null =>
  applyReportView(dates ? { ...definition, dates } : definition, view);

/** Set when a result holds only its chart's first rows. */
export interface ReportPage {
  /** Worked out from every row, not only the ones sent. */
  figures: ReportProjection;
  /** The same for the chart's saved options, pivot and calculation. */
  details?: ReportChartDetails;
  /** Where the rows not sent begin. */
  next: number;
}

/** The dates a chart covers, and the same chart over the earlier ones. */
export interface ReportResultPeriod<Previous = ReportBacklogReading> {
  dates: ReportPeriodDates;
  /** Null when nothing is compared. */
  previous: Previous | null;
}

export interface ReportBacklogResult {
  source: "backlog";
  chart: ReportBacklogChart;
  backlog: Backlog;
  /** Left out when the chart is live. */
  period?: ReportResultPeriod;
  page?: ReportPage;
}
export interface ReportComplianceResult {
  source: "pm_compliance";
  chart: ReportComplianceChart;
  as_of: string;
  compliance: PmComplianceCyclesAnswer;
  /** The whole chart's calculation over the periods it compares, as it ran. */
  comparison?: CalculationComparison;
  /** Left out when the chart compares nothing. */
  period?: ReportResultPeriod<ReportComplianceReading>;
  page?: ReportPage;
}
export type ReportUnavailableReason =
  | "before_history"
  | "incomplete_history"
  | "dates_not_reached"
  /** The period starts and ends at the same instant. */
  | "empty_period";
export interface ReportUnavailableResult {
  source: "unavailable";
  chart: ReportChart;
  as_of: string;
  reason: ReportUnavailableReason;
  /** On missing Backlog history: when the site's records begin. */
  recorded_from?: string | null;
  period?: ReportResultPeriod;
}
export type ReportBacklogReading =
  | ReportBacklogResult
  | ReportUnavailableResult;
export type ReportComplianceReading =
  | ReportComplianceResult
  | ReportUnavailableResult;
export interface ReportReliabilityResult {
  source: "asset_stops";
  chart: ReportReliabilityChart;
  reliability: ReliabilityReading;
  /** The whole chart against the site's target, as it ran. */
  target?: ReliabilityTargetView;
  /** The whole chart against the days before, as it ran. */
  comparison?: ReliabilityComparison;
  /** Left out when the dates the chart follows compare nothing. */
  period?: ReportResultPeriod<
    ReportReliabilityResult | ReportUnavailableResult
  >;
  page?: ReportPage;
}
/** `cost` names the currency, and says when labour is left out. */
export interface ReportCostResult {
  source: "maintenance_cost";
  chart: ReportCostChart;
  cost: MaintenanceCost;
  /** Left out when the dates the chart follows compare nothing. */
  period?: ReportResultPeriod<ReportCostResult | ReportUnavailableResult>;
  page?: ReportPage;
}
export interface ReportPartsResult {
  source: "part_usage";
  chart: ReportPartsChart;
  usage: PartUsageReportAnswer;
  /** Left out when the dates the chart follows compare nothing. */
  period?: ReportResultPeriod<ReportPartsResult | ReportUnavailableResult>;
  page?: ReportPage;
}
export type ReportResult =
  | ReportBacklogResult
  | ReportComplianceResult
  | ReportReliabilityResult
  | ReportCostResult
  | ReportPartsResult
  | ReportUnavailableResult;

export const reportBacklogResult = (
  chart: ReportBacklogChart,
  backlog: Backlog,
): ReportBacklogResult => ({
  source: "backlog",
  chart,
  backlog: {
    ...backlog,
    orders: [
      ...backlogReport(backlog.orders, {
        ...openingBacklogView,
        filters: chart.filters,
        sort: chart.sort,
      }).orders,
    ],
  },
});

const cycleKeys: Record<
  ComplianceChartSettings["sort"]["field"],
  (cycle: PmComplianceCycle) => string | number | null
> = {
  plan: ({ pm }) => pm.number,
  asset: ({ asset }) => asset.name,
  crew: ({ crew }) => crew?.name ?? null,
  date: ({ on }) => on,
  outcome: ({ outcome }) => PM_OUTCOMES.indexOf(outcome),
};

type Rank = string | number | null;

function compareNullsLast(a: Rank, b: Rank, sign: 1 | -1 = 1): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return (
    sign *
    (typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b)))
  );
}

/** The answer for a part of the site: its target is the whole site's alone. */
export function withoutSiteTarget({
  target: _,
  definition,
  ...rest
}: PmComplianceCyclesAnswer): PmComplianceCyclesAnswer {
  return { ...rest, definition: { ...definition, target: null } };
}

export function reportComplianceResult(
  chart: ReportComplianceChart,
  at: string,
  compliance: PmComplianceCyclesAnswer,
): ReportComplianceResult {
  const { asset, crew, location = null, plan = null } = chart.filters;
  const filter: PmComplianceFilter = {};
  if (asset !== null) filter.asset = asset;
  if (crew !== null) filter.crew = crew === NO_CREW ? null : crew;
  if (location !== null)
    filter.location = location === NO_CREW ? null : location;
  if (plan !== null) filter.plan = plan;
  const key = cycleKeys[chart.sort.field];
  const sign = chart.sort.direction === "asc" ? 1 : -1;
  const wholeSite = pmComplianceWholeSite(filter);
  return {
    source: "pm_compliance",
    chart,
    as_of: at,
    compliance: {
      ...(wholeSite ? compliance : withoutSiteTarget(compliance)),
      cycles: pmComplianceCycles(compliance, filter).sort((a, b) =>
        compareNullsLast(key(a), key(b), sign),
      ),
    },
  };
}

const lengthOf = ({ from, to }: ReliabilityEvent) =>
  Date.parse(to) - Date.parse(from);
const eventKeys: Record<
  ReliabilityChartSettings["sort"]["field"],
  (event: ReliabilityEvent) => string | number
> = {
  date: ({ from }) => Date.parse(from),
  asset: ({ asset }) => asset.name,
  hours: lengthOf,
};

export function reportReliabilityResult(
  chart: ReportReliabilityChart,
  answer: ReliabilityAnswer,
): ReportReliabilityResult {
  const reading = reliabilityReading(answer, chart);
  const { target, comparison } = projectReliabilityChart(answer, chart);
  const { calendar } = answer;
  const split =
    chart.measure === "downtime" &&
    (chart.options !== undefined || chart.pivot !== undefined);
  const key = eventKeys[chart.sort.field];
  const sign = chart.sort.direction === "asc" ? 1 : -1;
  return {
    source: "asset_stops",
    chart,
    reliability: {
      ...reading,
      ...(split && calendar && { calendar }),
      events: reading.events.sort((a, b) =>
        compareNullsLast(key(a), key(b), sign),
      ),
    },
    target,
    comparison,
  };
}

export const reportCostResult = (
  chart: ReportCostChart,
  cost: MaintenanceCost,
): ReportCostResult => ({
  source: "maintenance_cost",
  chart,
  cost: { ...cost, postings: maintenanceCostEvidence(cost, chart) },
});

export const reportPartsResult = (
  chart: ReportPartsChart,
  usage: PartUsageReportAnswer,
): ReportPartsResult => ({
  source: "part_usage",
  chart,
  usage: {
    ...usage,
    movements: partUsageEvidence(
      partUsageReport(usage.movements, chart),
      chart.measure,
    ),
  },
});

const isBefore = (end: string) => {
  const limit = Date.parse(end);
  return (at: string) => Date.parse(at) < limit;
};

/**
 * The chart over an earlier period, up to the instant that period ends. A
 * matched period can end part way through a day, so no target judges it.
 */
export function reportReliabilityResultBefore(
  chart: ReportReliabilityChart,
  answer: ReliabilityAnswer,
  end: string,
): ReportReliabilityResult {
  const { calendar } = answer;
  const within = isBefore(end);
  const {
    target: _target,
    comparison: _comparison,
    ...result
  } = reportReliabilityResult(chart, {
    ...answer,
    period: { ...answer.period, ends_at: end },
    ...(calendar && {
      calendar: {
        ...calendar,
        shift_runs: calendar.shift_runs.filter(({ from }) => within(from)),
      },
    }),
  });
  return result;
}

/** The same for cost. */
export function reportCostResultBefore(
  chart: ReportCostChart,
  { monthly_target: _target, ...cost }: MaintenanceCost,
  end: string,
): ReportCostResult {
  const within = isBefore(end);
  return reportCostResult(chart, {
    ...cost,
    postings: cost.postings.filter(({ at }) => within(at)),
  });
}

/** The same for parts. */
export function reportPartsResultBefore(
  chart: ReportPartsChart,
  usage: PartUsageReportAnswer,
  end: string,
): ReportPartsResult {
  const within = isBefore(end);
  return reportPartsResult(chart, {
    ...usage,
    movements: usage.movements.filter(({ made_at }) => within(made_at)),
  });
}

/** Null values are unknown, never zero. */
export interface ReportFigure {
  value: number | null;
  /** The records behind it, and how many of them the value counts. */
  records: number | null;
  counted: number | null;
  /** On parts quantities only: null when no single unit covers them all. */
  stock_unit?: string | null;
  /** On cost only, and only when charges in other currencies are left out. */
  other_currencies?: OtherCurrency[];
}

export interface ReportGroupFigure extends ReportFigure {
  /** Null for records with nothing in this grouping, such as no asset. */
  key: string | null;
  label: string | null;
}

export type ReportGap =
  | {
      kind: "missing_estimates" | "left_out" | "ongoing" | "no_cost";
      count: number;
    }
  /** `excludes_labour`: the reader may not see labour cost, so none is in here. */
  | { kind: "nothing_due" | "no_events" | "excludes_labour" | "mixed_units" }
  | { kind: "history_starts"; at: string | null }
  | { kind: "unavailable"; reason: ReportUnavailableReason };

export interface ReportProjection {
  unit: ReportUnit;
  /** How the value is worked out; null when there is none. */
  calculation: string | null;
  scope: "site" | "subset";
  total: ReportFigure;
  groups: ReportGroupFigure[];
  gaps: ReportGap[];
  /** On stops and total cost only, and only for a reader who may know it. */
  target?: ReliabilityTargetView | MaintenanceCostTarget;
}

interface GroupPlace {
  key: string | null;
  label: string | null;
  rank: Rank;
}
type GroupBy<T> = (row: T) => GroupPlace;

const NO_GROUP: GroupPlace = { key: null, label: null, rank: null };

const backlogGroups: Record<BacklogGroupField, GroupBy<BacklogOrder>> = {
  priority: ({ priority }) => ({
    key: String(priority),
    label: backlogPriorityText(priority),
    rank: priority,
  }),
  status: ({ status }) => ({
    key: status,
    label: workOrderStatusLabels[status],
    rank: workOrderStatuses.indexOf(status),
  }),
  asset: ({ asset }) =>
    asset
      ? { key: asset.id, label: backlogAssetText(asset), rank: asset.name }
      : NO_GROUP,
  location: ({ locations }) => {
    const place = locations.at(-1);
    return place
      ? { key: place.id, label: place.name, rank: place.name }
      : NO_GROUP;
  },
};

const complianceGroups: Record<PmGroupField, GroupBy<PmComplianceCycle>> = {
  crew: ({ crew }) =>
    crew ? { key: crew.id, label: crew.name, rank: crew.name } : NO_GROUP,
  asset: ({ asset }) => ({
    key: asset.id,
    label: backlogAssetText(asset),
    rank: asset.name,
  }),
  plan: ({ pm }) => ({
    key: pm.id,
    label: `${pm.number} ${pm.name}`,
    rank: pm.number,
  }),
};

function groupFigures<T>(
  rows: readonly T[],
  by: GroupBy<T> | null,
  figure: (rows: readonly T[]) => ReportFigure,
): ReportGroupFigure[] {
  if (!by) return [];
  const found = new Map<string | null, { place: GroupPlace; rows: T[] }>();
  for (const row of rows) {
    const place = by(row);
    const group = found.get(place.key);
    if (group) group.rows.push(row);
    else found.set(place.key, { place, rows: [row] });
  }
  return [...found.values()]
    .sort(
      (a, b) =>
        compareNullsLast(a.place.rank, b.place.rank) ||
        compareNullsLast(a.place.key, b.place.key),
    )
    .map(({ place: { key, label }, rows: own }) => ({
      key,
      label,
      ...figure(own),
    }));
}

const backlogFigure =
  (measure: BacklogMeasures) =>
  (orders: readonly BacklogOrder[]): ReportFigure => {
    const records = orders.length;
    if (measure === "backlog_count")
      return { value: records, records, counted: records };
    const { hours, missing } = labourTotal(orders);
    return {
      value: missing > 0 && missing === records ? null : hours,
      records,
      counted: records - missing,
    };
  };

function complianceFigure(cycles: readonly PmComplianceCycle[]): ReportFigure {
  const { rate, due } = pmComplianceTotals(cycles);
  return { value: rate, records: cycles.length, counted: due };
}

const backlogBy = ({ group }: ReportBacklogChart) =>
  group === null ? null : backlogGroups[group];
const complianceBy = ({ group }: ReportComplianceChart) =>
  group === null ? null : complianceGroups[group];

const partsFigure = (
  measure: PartUsageMeasure,
  totals: PartUsageTotals,
): ReportFigure => ({
  ...partUsageFigure(measure, totals),
  stock_unit: totals.units.length === 1 ? (totals.units[0] ?? null) : null,
});

const otherCurrenciesIn = (
  coverage: MaintenanceCostLeftOut | undefined,
): Pick<ReportFigure, "other_currencies"> =>
  coverage && coverage.other_currencies.length > 0
    ? { other_currencies: coverage.other_currencies }
    : {};

/** The numbers of a headline, bar or table, counted from every row. */
export function projectReportChart(result: ReportResult): ReportProjection {
  if (result.source !== "unavailable" && result.page)
    return result.page.figures;
  const { chart } = result;
  const head = {
    unit: REPORT_MEASURES[chart.measure].unit,
    scope: Object.values(chart.filters).some((value) => value !== null)
      ? ("subset" as const)
      : ("site" as const),
  };
  if (result.source === "unavailable")
    return {
      ...head,
      calculation: null,
      total: { value: null, records: null, counted: null },
      groups: [],
      gaps: [{ kind: "unavailable", reason: result.reason }],
    };
  if (result.source === "asset_stops")
    return {
      ...head,
      calculation: result.reliability.calculation,
      ...projectReliabilityReading(result.reliability, result.chart),
      ...(result.target && { target: result.target }),
    };
  const gaps: ReportGap[] = [];
  if (result.source === "maintenance_cost") {
    const { monthly_target } = result.cost;
    const shown = projectMaintenanceCost(
      result.cost,
      result.chart,
      monthly_target ?? null,
    );
    if (shown.excludes_labour) gaps.push({ kind: "excludes_labour" });
    return {
      ...head,
      calculation: shown.calculation,
      total: { ...shown.total, ...otherCurrenciesIn(shown) },
      groups: shown.groups.map((group, index) => ({
        ...group,
        ...otherCurrenciesIn(shown.group_coverage[index]),
      })),
      gaps: [...gaps, ...shown.gaps],
      ...(monthly_target !== undefined &&
        shown.target && { target: shown.target }),
    };
  }
  if (result.source === "part_usage") {
    const { measure } = result.chart;
    const report = partUsageReport(result.usage.movements, result.chart);
    if (report.total.usage === null) gaps.push({ kind: "mixed_units" });
    return {
      ...head,
      calculation: partUsageDefinition(),
      total: partsFigure(measure, report.total),
      groups: report.groups.map((group) => ({
        key: group.key,
        label: group.label,
        ...partsFigure(measure, group),
      })),
      gaps,
    };
  }
  if (result.source === "backlog") {
    const { orders, definition } = result.backlog;
    const figure = backlogFigure(result.chart.measure);
    const { missing } = labourTotal(orders);
    if (result.chart.measure === "backlog_hours" && missing > 0)
      gaps.push({ kind: "missing_estimates", count: missing });
    return {
      ...head,
      calculation: definition,
      total: figure(orders),
      groups: groupFigures(orders, backlogBy(result.chart), figure),
      gaps,
    };
  }
  const { cycles, definition } = result.compliance;
  const { left_out, due } = pmComplianceTotals(cycles);
  if (left_out > 0) gaps.push({ kind: "left_out", count: left_out });
  if (due === 0) gaps.push({ kind: "nothing_due" });
  return {
    ...head,
    calculation: definition.metric,
    total: complianceFigure(cycles),
    groups: groupFigures(cycles, complianceBy(result.chart), complianceFigure),
    gaps,
  };
}

const rowsBehind = <T>(
  rows: readonly T[],
  by: GroupBy<T> | null,
  group: { key: string | null } | undefined,
): T[] =>
  group === undefined
    ? [...rows]
    : by
      ? rows.filter((row) => by(row).key === group.key)
      : [];

function movementsBehind(
  { chart, usage }: ReportPartsResult,
  of: { key: string | null } | undefined,
): PartUsageReportMovement[] {
  const report = partUsageReport(usage.movements, chart);
  if (of === undefined) return partUsageEvidence(report, chart.measure);
  const group = report.groups.find(({ key }) => key === of.key);
  return group ? partUsageEvidence(report, chart.measure, group) : [];
}

type ReportRows =
  | BacklogOrder[]
  | PmComplianceCycle[]
  | ReliabilityEvent[]
  | MaintenanceCostPosting[]
  | PartUsageReportMovement[];

/** The records the result holds behind the whole chart, or one of its groups. */
export function reportEvidence(
  result: ReportBacklogResult,
  group?: { key: string | null },
): BacklogOrder[];
export function reportEvidence(
  result: ReportComplianceResult,
  group?: { key: string | null },
): PmComplianceCycle[];
export function reportEvidence(
  result: ReportReliabilityResult,
  group?: { key: string | null },
): ReliabilityEvent[];
export function reportEvidence(
  result: ReportCostResult,
  group?: { key: string | null },
): MaintenanceCostPosting[];
export function reportEvidence(
  result: ReportPartsResult,
  group?: { key: string | null },
): PartUsageReportMovement[];
export function reportEvidence(
  result: ReportResult,
  group?: { key: string | null },
): ReportRows;
export function reportEvidence(
  result: ReportResult,
  group?: { key: string | null },
): ReportRows {
  switch (result.source) {
    case "asset_stops":
      return result.reliability.events.filter(
        ({ asset }) =>
          group === undefined ||
          (result.chart.group !== null && asset.id === group.key),
      );
    case "maintenance_cost":
      return maintenanceCostEvidence(result.cost, result.chart, group);
    case "part_usage":
      return movementsBehind(result, group);
    case "backlog":
      return rowsBehind(result.backlog.orders, backlogBy(result.chart), group);
    case "pm_compliance":
      return rowsBehind(
        result.compliance.cycles,
        complianceBy(result.chart),
        group,
      );
    case "unavailable":
      return [];
  }
}

/** The chart over the earlier period its result compares with, if it does. */
export const previousReportResult = (
  result: ReportResult,
): ReportResult | null => result.period?.previous ?? null;

/** The result, and the one it compares with, each cut to its first `limit` rows. */
export function firstReportPage<R extends ReportResult>(
  result: R,
  limit: number,
): R;
export function firstReportPage(
  result: ReportResult,
  limit: number,
): ReportResult {
  const first = firstRows(result, limit);
  switch (first.source) {
    case "backlog":
      return { ...first, ...firstPeriod(first.period, limit) };
    case "pm_compliance":
      return { ...first, ...firstPeriod(first.period, limit) };
    case "asset_stops":
      return { ...first, ...firstPeriod(first.period, limit) };
    case "maintenance_cost":
      return { ...first, ...firstPeriod(first.period, limit) };
    case "part_usage":
      return { ...first, ...firstPeriod(first.period, limit) };
    case "unavailable":
      return { ...first, ...firstPeriod(first.period, limit) };
  }
}

const firstPeriod = <P extends ReportResult>(
  period: ReportResultPeriod<P> | undefined,
  limit: number,
): { period?: ReportResultPeriod<P> } =>
  period?.previous
    ? {
        period: {
          ...period,
          previous: firstReportPage(period.previous, limit),
        },
      }
    : {};

/** A result that fits stays as it is. */
function firstRows(result: ReportResult, limit: number): ReportResult {
  if (result.source === "unavailable" || reportEvidence(result).length <= limit)
    return result;
  const { options, pivot, calculation } = result.chart;
  const page: ReportPage = {
    figures: projectReportChart(result),
    ...((options || pivot || calculation) && {
      details: reportChartDetails(result),
    }),
    next: limit,
  };
  switch (result.source) {
    case "backlog": {
      const { backlog } = result;
      const orders = backlog.orders.slice(0, limit);
      return { ...result, backlog: { ...backlog, orders }, page };
    }
    case "pm_compliance": {
      const { compliance } = result;
      const cycles = compliance.cycles.slice(0, limit);
      return { ...result, compliance: { ...compliance, cycles }, page };
    }
    case "asset_stops": {
      const { reliability } = result;
      const events = reliability.events.slice(0, limit);
      return { ...result, reliability: { ...reliability, events }, page };
    }
    case "maintenance_cost": {
      const { cost } = result;
      const postings = cost.postings.slice(0, limit);
      return { ...result, cost: { ...cost, postings }, page };
    }
    case "part_usage": {
      const { usage } = result;
      const movements = usage.movements.slice(0, limit);
      return { ...result, usage: { ...usage, movements }, page };
    }
  }
}

/** Which rows of a chart to send; without a group, the whole chart's. */
export interface ReportEvidenceAsk {
  /** Asks for the rows of `previousReportResult` instead. */
  period?: "previous" | undefined;
  group?: { key: string | null } | undefined;
  from: number;
  limit: number;
}

interface EvidenceRows<Source, Row> {
  source: Source;
  rows: Row[];
  /** Where the next page begins; null after the last row. */
  next: number | null;
}
export type ReportEvidencePage =
  | EvidenceRows<"backlog", BacklogOrder>
  | EvidenceRows<"pm_compliance", PmComplianceCycle>
  | EvidenceRows<"asset_stops", ReliabilityEvent>
  | EvidenceRows<"maintenance_cost", MaintenanceCostPosting>
  | EvidenceRows<"part_usage", PartUsageReportMovement>
  | EvidenceRows<"unavailable", never>;

function rowsFrom<T>(
  rows: readonly T[],
  { from, limit }: ReportEvidenceAsk,
): { rows: T[]; next: number | null } {
  const end = from + limit;
  return { rows: rows.slice(from, end), next: end < rows.length ? end : null };
}

export function reportEvidencePage(
  result: ReportResult,
  ask: ReportEvidenceAsk,
): ReportEvidencePage {
  switch (result.source) {
    case "backlog":
      return {
        source: "backlog",
        ...rowsFrom(reportEvidence(result, ask.group), ask),
      };
    case "pm_compliance":
      return {
        source: "pm_compliance",
        ...rowsFrom(reportEvidence(result, ask.group), ask),
      };
    case "asset_stops":
      return {
        source: "asset_stops",
        ...rowsFrom(reportEvidence(result, ask.group), ask),
      };
    case "maintenance_cost":
      return {
        source: "maintenance_cost",
        ...rowsFrom(reportEvidence(result, ask.group), ask),
      };
    case "part_usage":
      return {
        source: "part_usage",
        ...rowsFrom(reportEvidence(result, ask.group), ask),
      };
    case "unavailable":
      return { source: "unavailable", rows: [], next: null };
  }
}

const unavailableReasons = [
  "before_history",
  "incomplete_history",
  "dates_not_reached",
  "empty_period",
] as const satisfies readonly ReportUnavailableReason[];

export function parseReportGap(value: unknown): ReportGap {
  if (!isObject(value))
    throw new SessionViewError("figures.gaps is not an object");
  const kind = oneOf(
    value.kind,
    [
      "missing_estimates",
      "left_out",
      "ongoing",
      "no_cost",
      "nothing_due",
      "no_events",
      "excludes_labour",
      "mixed_units",
      "history_starts",
      "unavailable",
    ],
    "source",
  );
  switch (kind) {
    case "history_starts":
      return {
        kind,
        at: value.at === null ? null : timeOf(value.at, "gap.at"),
      };
    case "unavailable":
      return {
        kind,
        reason: oneOf(value.reason, unavailableReasons, "source"),
      };
    case "nothing_due":
    case "no_events":
    case "excludes_labour":
    case "mixed_units":
      return { kind };
    default:
      return { kind, count: countOf(value.count, "gap.count") };
  }
}

export const parseReportFigure = (
  given: Record<string, unknown>,
): ReportFigure => ({
  value: numberOrNull(given.value, "figure.value"),
  records: countOrNull(given.records, "figure.records"),
  counted: countOrNull(given.counted, "figure.counted"),
  ...(given.stock_unit !== undefined && {
    stock_unit:
      given.stock_unit === null
        ? null
        : str(given.stock_unit, "figure.stock_unit"),
  }),
  ...(given.other_currencies !== undefined && {
    other_currencies: parseOtherCurrencies(given.other_currencies),
  }),
});

/** Hum's own words come in the reader's language, not the server's. */
export function reportGroupLabel(
  group: ReportPivotField | null,
  key: string | null,
  sent: string | null,
): string | null {
  if (group === "day" && key !== null && isDay(key)) return dayLabel(key);
  if (group === "cause" && key !== null && sent !== null)
    return downtimeCauseText({ key, text: sent });
  const level = Number(key);
  if (group === "priority" && isPriority(level))
    return backlogPriorityText(level);
  if (group === "kind") return maintenanceCostKindLabel(key) ?? sent;
  return group === "status" && isWorkOrderStatus(key)
    ? workOrderStatusLabels[key]
    : sent;
}

function targetIn(
  value: unknown,
  chart: ReportChart,
): Pick<ReportProjection, "target"> {
  if (value === undefined) return {};
  if (isReportReliabilityChart(chart))
    return { target: parseReliabilityTargetView(value, chart.measure) };
  if (chart.measure === "cost_total")
    return { target: parseMaintenanceCostTarget(value) };
  throw new SessionViewError("figures.target is not its chart's");
}

function figuresOf(value: unknown, chart: ReportChart): ReportProjection {
  if (!isObject(value) || !isObject(value.total))
    throw new SessionViewError("figures is not an object");
  return {
    unit: oneOf(value.unit, [REPORT_MEASURES[chart.measure].unit], "measure"),
    calculation: str(value.calculation, "figures.calculation"),
    scope: oneOf(value.scope, ["site", "subset"], "filters"),
    total: parseReportFigure(value.total),
    groups: listOf(
      value.groups,
      (each): ReportGroupFigure => {
        if (!isObject(each))
          throw new SessionViewError("figures.groups is not an object");
        const key = each.key === null ? null : str(each.key, "group.key");
        const label =
          each.label === null ? null : str(each.label, "group.label");
        return {
          key,
          label: reportGroupLabel(chart.group, key, label),
          ...parseReportFigure(each),
        };
      },
      "group",
    ),
    gaps: listOf(value.gaps, parseReportGap, "source"),
    ...targetIn(value.target, chart),
  };
}

function pageOf(value: unknown, chart: ReportChart): { page?: ReportPage } {
  if (value === undefined) return {};
  if (!isObject(value)) throw new SessionViewError("page is not an object");
  const { options, pivot, calculation } = chart;
  return {
    page: {
      figures: figuresOf(value.figures, chart),
      ...((options || pivot || calculation) && {
        details: parseReportChartDetails(value.details, chart),
      }),
      next: countOf(value.next, "page.next"),
    },
  };
}

export function parseReportEvidencePage(body: unknown): ReportEvidencePage {
  if (!isObject(body)) throw new SessionViewError("page is not an object");
  const next = countOrNull(body.next, "page.next");
  const source = oneOf(
    body.source,
    [
      "backlog",
      "pm_compliance",
      "asset_stops",
      "maintenance_cost",
      "part_usage",
      "unavailable",
    ],
    "source",
  );
  switch (source) {
    case "backlog":
      return {
        source,
        rows: unique(
          listOf(body.rows, parseBacklogOrder, "source"),
          ({ id }) => id,
          "source",
        ),
        next,
      };
    case "pm_compliance":
      return {
        source,
        rows: unique(
          listOf(body.rows, parsePmComplianceCycle, "source"),
          pmComplianceCycleId,
          "source",
        ),
        next,
      };
    case "asset_stops":
      return {
        source,
        rows: unique(
          listOf(body.rows, parseReliabilityEvent, "source"),
          reliabilityEventId,
          "source",
        ),
        next,
      };
    case "maintenance_cost":
      return {
        source,
        rows: unique(
          listOf(body.rows, parseMaintenanceCostPosting, "source"),
          maintenanceCostPostingId,
          "source",
        ),
        next,
      };
    case "part_usage":
      return {
        source,
        rows: unique(
          listOf(body.rows, parsePartUsageMovement, "source"),
          ({ id }) => id,
          "source",
        ),
        next,
      };
    case "unavailable":
      return { source, rows: [], next: null };
  }
}

const readingFrom =
  <S extends ReportResult["source"]>(source: S) =>
  (
    result: ReportResult,
  ): result is Extract<ReportResult, { source: S | "unavailable" }> =>
    result.source === source || result.source === "unavailable";

function resultPeriodOf<Previous extends ReportResult>(
  value: unknown,
  chart: ReportChart,
  isReading: (result: ReportResult) => result is Previous,
): { period?: ReportResultPeriod<Previous> } {
  if (value === undefined) return {};
  if (!isObject(value)) throw new SessionViewError("period is not an object");
  const dates = parsePeriodDates(value.dates);
  if (value.previous === null) return { period: { dates, previous: null } };
  const previous = parseReportResult(value.previous);
  if (!isReading(previous) || previous.period || previous.chart.id !== chart.id)
    throw new SessionViewError("period.previous is not its chart's");
  return { period: { dates, previous } };
}

export function parseReportResult(value: unknown): ReportResult {
  if (!isObject(value)) throw new SessionViewError("result is not an object");
  const chart = parseReportChart(value.chart);
  if (value.source === "unavailable") {
    if (value.period !== undefined && !isReportBacklogChart(chart))
      throw new SessionViewError("period is not a Backlog chart's");
    return {
      source: "unavailable",
      chart,
      as_of: timeOf(value.as_of, "result.as_of"),
      reason: oneOf(value.reason, unavailableReasons, "source"),
      ...(value.recorded_from !== undefined && {
        recorded_from:
          value.recorded_from === null
            ? null
            : timeOf(value.recorded_from, "result.recorded_from"),
      }),
      ...resultPeriodOf(value.period, chart, readingFrom("backlog")),
    };
  }
  if (value.source !== REPORT_MEASURES[chart.measure].source)
    throw new SessionViewError("result is not from its chart's source");
  const page = pageOf(value.page, chart);
  if (isReportReliabilityChart(chart))
    return {
      source: "asset_stops",
      chart,
      reliability: parseReliabilityReading(value.reliability),
      ...(value.target !== undefined && {
        target: parseReliabilityTargetView(value.target, chart.measure),
      }),
      ...(value.comparison !== undefined && {
        comparison: parseReliabilityComparison(value.comparison),
      }),
      ...resultPeriodOf(value.period, chart, readingFrom("asset_stops")),
      ...page,
    };
  if (isReportCostChart(chart))
    return {
      source: "maintenance_cost",
      chart,
      cost: parseMaintenanceCost(value.cost),
      ...resultPeriodOf(value.period, chart, readingFrom("maintenance_cost")),
      ...page,
    };
  if (isReportPartsChart(chart))
    return {
      source: "part_usage",
      chart,
      usage: parsePartUsageReport(value.usage),
      ...resultPeriodOf(value.period, chart, readingFrom("part_usage")),
      ...page,
    };
  if (chart.measure !== "pm_compliance")
    return {
      source: "backlog",
      chart,
      backlog: parseBacklog(value.backlog),
      ...resultPeriodOf(value.period, chart, readingFrom("backlog")),
      ...page,
    };
  const compliance = parsePmComplianceCyclesAnswer(value.compliance);
  unique(compliance.cycles, pmComplianceCycleId, "source");
  return {
    source: "pm_compliance",
    chart,
    as_of: timeOf(value.as_of, "result.as_of"),
    compliance,
    ...(value.comparison !== undefined && {
      comparison: parseCalculationComparison(value.comparison),
    }),
    ...resultPeriodOf(value.period, chart, readingFrom("pm_compliance")),
    ...page,
  };
}

const runStates = [
  "running",
  "ready",
  "failed",
  "cancelled",
  "expired",
] as const;
export type ReportRunState = (typeof runStates)[number];

/** One preparation of a report's results, as they were when it ran. */
export interface ReportRun {
  id: string;
  report_id: string | null;
  name: string;
  state: ReportRunState;
  progress: { done: number; total: number };
  started_at: string;
  finished_at: string | null;
  /** Null in every state but `ready`. */
  results: ReportResult[] | null;
}

/** A run with the settings it was prepared from. */
export interface OpenedReportRun {
  run: ReportRun;
  definition: ReportDefinition;
}

/**
 * An unsaved definition to preview, the person's own Home widgets and report
 * pins by id, a draft, a past version, an earlier run of theirs to repeat, or
 * a saved report, maybe with one view of it or its reader's unsaved filters.
 * Preview changes to a saved report from its draft: only then do the results
 * go when the right to edit the report does.
 */
export type ReportRunSource =
  | { kind: "definition"; name: string; definition: ReportDefinition }
  | { kind: "home"; widgets: readonly string[] }
  | { kind: "draft"; draft_id: string }
  | { kind: "version"; report_id: string; revision: number }
  | { kind: "run"; run_id: string }
  | { kind: "report"; report_id: string; view_id: string | null }
  | { kind: "filtered"; report_id: string; filters: ReportReaderFilters };

export interface StartReportRun {
  id: string;
  source: ReportRunSource;
}

function runSourceOf(value: unknown): ReportRunSource {
  if (isObject(value) && value.kind === "report") {
    const given = exactly(value, ["kind", "report_id", "view_id"], "source");
    return {
      kind: "report",
      report_id: uuidOf(given.report_id, "source"),
      view_id: uuidOrNull(given.view_id, "source"),
    };
  }
  if (isObject(value) && value.kind === "filtered") {
    const given = exactly(value, ["kind", "report_id", "filters"], "source");
    return {
      kind: "filtered",
      report_id: uuidOf(given.report_id, "source"),
      filters: parseReportReaderFilters(given.filters),
    };
  }
  if (isObject(value) && value.kind === "draft") {
    const { draft_id } = exactly(value, ["kind", "draft_id"], "source");
    return { kind: "draft", draft_id: uuidOf(draft_id, "source") };
  }
  if (isObject(value) && value.kind === "run") {
    const { run_id } = exactly(value, ["kind", "run_id"], "source");
    return { kind: "run", run_id: uuidOf(run_id, "source") };
  }
  if (isObject(value) && value.kind === "home") {
    const given = exactly(value, ["kind", "widgets"], "source");
    const widgets = unique(
      listOf(given.widgets, (id) => uuidOf(id, "source"), "source"),
      (id) => id,
      "source",
    );
    if (widgets.length === 0 || widgets.length > MAX_REPORT_CHARTS)
      throw new ReportProblem("source");
    return { kind: "home", widgets };
  }
  if (isObject(value) && value.kind === "version") {
    const given = exactly(value, ["kind", "report_id", "revision"], "source");
    return {
      kind: "version",
      report_id: uuidOf(given.report_id, "source"),
      revision: revisionOf(given.revision),
    };
  }
  const given = exactly(value, ["kind", "name", "definition"], "source");
  return {
    kind: oneOf(given.kind, ["definition"], "source"),
    name: nameOf(given.name, "name"),
    definition: parseReportDefinition(given.definition),
  };
}

export function parseStartReportRun(body: unknown): StartReportRun {
  const given = exactly(body, ["id", "source"], "source");
  return { id: uuidOf(given.id, "id"), source: runSourceOf(given.source) };
}

export function parseReportRun(body: unknown): ReportRun {
  if (!isObject(body) || !isObject(body.progress))
    throw new SessionViewError("run is not an object");
  const state = oneOf(body.state, runStates, "source");
  const results =
    body.results === null
      ? null
      : listOf(body.results, parseReportResult, "source");
  const finished_at =
    body.finished_at === null
      ? null
      : timeOf(body.finished_at, "run.finished_at");
  if (
    (state === "ready") !== (results !== null) ||
    (state === "running") !== (finished_at === null)
  )
    throw new SessionViewError("run does not match its state");
  return {
    id: str(body.id, "run.id"),
    report_id:
      body.report_id === null ? null : str(body.report_id, "run.report_id"),
    name: str(body.name, "run.name"),
    state,
    progress: {
      done: countOf(body.progress.done, "run.progress.done"),
      total: countOf(body.progress.total, "run.progress.total"),
    },
    started_at: timeOf(body.started_at, "run.started_at"),
    finished_at,
    results,
  };
}

export function parseOpenedReportRun(body: unknown): OpenedReportRun {
  if (!isObject(body)) throw new SessionViewError("run is not an object");
  return {
    run: parseReportRun(body.run),
    definition: parseReportDefinition(body.definition),
  };
}
