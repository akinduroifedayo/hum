import {
  type AssetFieldValue,
  type CombinedReportField,
  type CombinedReportMeasure,
  MAX_COMBINED_FILTERS,
  MAX_COMBINED_MEASURES,
  MAX_REPORT_COMBINATIONS,
  parseReportCombination,
  type ReportCombination,
  type ReportContent,
  type ReportFilter,
  ReportProblem,
} from "@hum/session";

export const newCombination = (id: string): ReportCombination => ({
  id,
  title: null,
  chart: "headline",
  dates: { kind: "days", days: 30 },
  report: {
    activity: "all",
    filters: [],
    group: null,
    measures: [
      { kind: "count", record: "asset" },
      { kind: "count", record: "work_order" },
    ],
  },
  credit: null,
});

export const combinationsOf = ({
  definition,
}: ReportContent): readonly ReportCombination[] => definition.combined ?? [];

function withCombinations(
  { name, definition }: ReportContent,
  combined: readonly ReportCombination[],
): ReportContent {
  const { combined: _, ...rest } = definition;
  return {
    name,
    definition: combined.length > 0 ? { ...rest, combined } : rest,
  };
}

/** Null when the report has no room for another. */
export function addCombination(
  content: ReportContent,
  item: ReportCombination,
): ReportContent | null {
  const all = combinationsOf(content);
  return all.length >= MAX_REPORT_COMBINATIONS
    ? null
    : withCombinations(content, [...all, item]);
}

export const removeCombination = (
  content: ReportContent,
  id: string,
): ReportContent =>
  withCombinations(
    content,
    combinationsOf(content).filter((each) => each.id !== id),
  );

export type CombinationChange = (item: ReportCombination) => ReportCombination;

/** The combination after a change; null when Hum couldn't keep it whole. */
export function changedCombination(
  item: ReportCombination,
  change: CombinationChange,
): ReportCombination | null {
  try {
    return parseReportCombination(change(item));
  } catch (err) {
    if (err instanceof ReportProblem) return null;
    throw err;
  }
}

/** Changes one as it stands when called, and nothing once it is gone. */
export function changeCombination(
  content: ReportContent,
  id: string,
  change: CombinationChange,
): ReportContent | null {
  const all = combinationsOf(content);
  const item = all.find((each) => each.id === id);
  const next = item && changedCombination(item, change);
  return next
    ? withCombinations(
        content,
        all.map((each) => (each.id === id ? next : each)),
      )
    : null;
}

const withReport = (
  item: ReportCombination,
  report: Partial<ReportCombination["report"]>,
): ReportCombination => ({ ...item, report: { ...item.report, ...report } });

/** A grouping shows as bars, and without one bars have nothing to compare. */
export function groupBy(
  item: ReportCombination,
  group: string | null,
): ReportCombination {
  const next = withReport(item, { group });
  if (group === null)
    return item.chart === "bar" ? { ...next, chart: "headline" } : next;
  return item.report.group === null && item.chart === "headline"
    ? { ...next, chart: "bar" }
    : next;
}

export const setActivity = (
  item: ReportCombination,
  activity: ReportCombination["report"]["activity"],
): ReportCombination => withReport(item, { activity });

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export const hasMeasure = (
  { report }: ReportCombination,
  measure: CombinedReportMeasure,
): boolean => report.measures.some((each) => same(each, measure));

/** Adds or takes away a measure. The last one stays. */
export function toggleMeasure(
  item: ReportCombination,
  measure: CombinedReportMeasure,
): ReportCombination {
  const { measures } = item.report;
  if (!hasMeasure(item, measure))
    return measures.length >= MAX_COMBINED_MEASURES
      ? item
      : withReport(item, { measures: [...measures, measure] });
  return measures.length === 1
    ? item
    : withReport(item, {
        measures: measures.filter((each) => !same(each, measure)),
      });
}

export const recordMeasures: readonly CombinedReportMeasure[] = [
  { kind: "count", record: "asset" },
  { kind: "count", record: "work_order" },
  { kind: "count", record: "labour" },
  { kind: "hours_worked" },
  { kind: "count", record: "part" },
  { kind: "parts_quantity" },
  { kind: "parts_cost" },
];

export const addFilter = (
  item: ReportCombination,
  filter: ReportFilter,
): ReportCombination =>
  item.report.filters.length >= MAX_COMBINED_FILTERS
    ? item
    : withReport(item, { filters: [...item.report.filters, filter] });

export const removeFilter = (
  item: ReportCombination,
  at: number,
): ReportCombination =>
  withReport(item, {
    filters: item.report.filters.filter((_, index) => index !== at),
  });

/** A filter while its author is still filling it in. */
export interface FilterDraft {
  mode: "is" | "range";
  /** Chosen option ids, for a field with choices. */
  picked: readonly string[];
  text: string;
  from: string;
  to: string;
}

export const newFilterDraft = (
  kind: CombinedReportField["kind"],
): FilterDraft => ({
  mode: kind === "number" || kind === "date" ? "range" : "is",
  picked: [],
  text: "",
  from: "",
  to: "",
});

/** Undefined when it doesn't read as this kind of value. */
function readValue(
  kind: CombinedReportField["kind"],
  text: string,
): AssetFieldValue | undefined {
  const given = text.trim();
  if (given === "") return undefined;
  if (kind === "number") {
    const amount = Number(given);
    return Number.isFinite(amount) ? amount : undefined;
  }
  if (kind === "boolean") return given === "true";
  return given;
}

/** Whether a pair of dates ends before it starts. */
export const isBackwards = (
  { kind }: Pick<CombinedReportField, "kind">,
  { mode, from, to }: FilterDraft,
): boolean =>
  kind === "date" && mode === "range" && from !== "" && to !== "" && from > to;

/** The filter the draft makes; null until it has a value Hum can use. */
export function filterOf(
  { id, kind }: Pick<CombinedReportField, "id" | "kind">,
  draft: FilterDraft,
): ReportFilter | null {
  if (draft.mode === "is") {
    if (kind === "choice")
      return draft.picked.length > 0 ? { field: id, is: draft.picked } : null;
    const value = readValue(kind, draft.text);
    return value === undefined ? null : { field: id, is: [value] };
  }
  const end = (text: string) => {
    if (text.trim() === "") return null;
    const value = readValue(kind, text);
    return typeof value === "boolean" ? undefined : value;
  };
  const from = end(draft.from);
  const to = end(draft.to);
  if (from === undefined || to === undefined) return null;
  if (from === null && to === null) return null;
  return { field: id, from, to };
}
