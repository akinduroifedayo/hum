import { bool, isObject, SessionViewError, str } from "./parse.ts";
import {
  parseReportChart,
  parseReportDraftDefinition,
  placedReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportDraftChart,
  type ReportDraftDefinition,
  ReportProblem,
  type UnresolvedReportChart,
} from "./report-builder.ts";
import type { ReportContent } from "./report-edits.ts";
import { fitReportPages } from "./report-pages.ts";
import { settled } from "./settled.ts";

const chartSettings = [
  "measure",
  "title",
  "presentation",
  "group",
  "filters",
  "dates",
  "sort",
  "columns",
  "options",
  "pivot",
  "calculation",
] as const;
export type ReportChartSetting = (typeof chartSettings)[number];

/** A chart that differs, matched by its id. */
export type ReportChartChange = { id: string; title: string | null } & (
  | { change: "added" | "removed" }
  | { change: "changed"; settings: ReportChartSetting[] }
);

export interface ReportChanges {
  /** The earlier name; null when it stayed the same. */
  renamed_from: string | null;
  /** Whether the charts in both come in another order. */
  rearranged: boolean;
  charts: ReportChartChange[];
  /** Set when the layout, shared filters, connections or links differ. */
  pages_changed?: true;
  /** Set when the period the charts share, or its comparison, differs. */
  dates_changed?: true;
  /** Set when the combined records differ. */
  combined_changed?: true;
}

/** One publication of a report: who made it, when, and what it changed. */
export interface ReportVersionSummary {
  revision: number;
  name: string;
  at: string;
  by: string | null;
  /** Null for the report's first version. */
  changes: ReportChanges | null;
}

export interface ReportVersion extends ReportVersionSummary {
  definition: ReportDraftDefinition;
}

export interface ReportVersions {
  /** The newest first. */
  versions: ReportVersionSummary[];
  /** Ask for the ones before this revision; null at the end. */
  next: number | null;
}

function changedSettings(
  before: ReportDraftChart,
  after: ReportDraftChart,
): ReportChartSetting[] {
  const read = (chart: ReportDraftChart): Record<string, unknown> =>
    "unresolved" in chart
      ? { ...chart.unresolved, title: chart.title }
      : { ...chart };
  const was = read(before);
  const now = read(after);
  return chartSettings.filter((key) => settled(was[key]) !== settled(now[key]));
}

/** What `after` changes about `before`. */
export function compareReportContent(
  before: ReportContent,
  after: ReportContent,
): ReportChanges {
  const was = new Map(before.definition.charts.map((c) => [c.id, c]));
  const now = new Map(after.definition.charts.map((c) => [c.id, c]));
  const kept = (ids: Iterable<string>) =>
    [...ids].filter((id) => was.has(id) && now.has(id)).join();
  const charts: ReportChartChange[] = [];
  for (const [id, chart] of now) {
    const { title } = chart;
    const earlier = was.get(id);
    if (!earlier) {
      charts.push({ id, title, change: "added" });
      continue;
    }
    const settings = changedSettings(earlier, chart);
    if (settings.length > 0)
      charts.push({ id, title, change: "changed", settings });
  }
  for (const [id, { title }] of was)
    if (!now.has(id)) charts.push({ id, title, change: "removed" });
  const repaged =
    settled(before.definition.pages) !== settled(after.definition.pages);
  const redated =
    settled(before.definition.dates) !== settled(after.definition.dates);
  const recombined =
    settled(before.definition.combined) !== settled(after.definition.combined);
  return {
    renamed_from: before.name === after.name ? null : before.name,
    rearranged: kept(was.keys()) !== kept(now.keys()),
    charts,
    ...(repaged && { pages_changed: true as const }),
    ...(redated && { dates_changed: true as const }),
    ...(recombined && { combined_changed: true as const }),
  };
}

/**
 * The chart under each measure that can keep every one of its settings, with
 * its identity. None fits when empty: start again with `newReportChart` and
 * the same id.
 */
export function suggestReportReplacements({
  id,
  title,
  unresolved,
}: UnresolvedReportChart): ReportChart[] {
  return Object.keys(REPORT_MEASURES).flatMap((measure) => {
    try {
      return [parseReportChart({ ...unresolved, id, title, measure })];
    } catch (err) {
      if (err instanceof ReportProblem) return [];
      throw err;
    }
  });
}

/** Puts `chart` where the chart with its id was; its link passes only what it has. */
export function replaceReportChart(
  { charts, pages, dates, combined }: ReportDraftDefinition,
  chart: ReportChart,
): ReportDraftDefinition {
  const next = charts.map((each) => (each.id === chart.id ? chart : each));
  return {
    charts: next,
    ...(pages && { pages: fitReportPages(pages, next.map(placedReportChart)) }),
    ...(dates && { dates }),
    ...(combined && { combined }),
  };
}

function revisionAt(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new SessionViewError(`${path} is not a revision`);
  return value;
}

const textOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);

function listAt<T>(
  value: unknown,
  path: string,
  read: (each: unknown) => T,
): T[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map(read);
}

function settingAt(value: unknown): ReportChartSetting {
  const found = chartSettings.find((each) => each === value);
  if (!found) throw new SessionViewError("setting is not a chart setting");
  return found;
}

function chartChangeOf(value: unknown): ReportChartChange {
  if (!isObject(value)) throw new SessionViewError("change is not an object");
  const { change } = value;
  const chart = {
    id: str(value.id, "change.id"),
    title: textOrNull(value.title, "change.title"),
  };
  if (change === "added" || change === "removed") return { ...chart, change };
  if (change !== "changed")
    throw new SessionViewError("change is not a known change");
  return {
    ...chart,
    change,
    settings: listAt(value.settings, "change.settings", settingAt),
  };
}

function changesOf(value: unknown): ReportChanges | null {
  if (value === null) return null;
  if (!isObject(value)) throw new SessionViewError("changes is not an object");
  return {
    renamed_from: textOrNull(value.renamed_from, "changes.renamed_from"),
    rearranged: bool(value.rearranged, "changes.rearranged"),
    charts: listAt(value.charts, "changes.charts", chartChangeOf),
    ...(value.pages_changed !== undefined &&
      bool(value.pages_changed, "changes.pages_changed") && {
        pages_changed: true as const,
      }),
    ...(value.dates_changed !== undefined &&
      bool(value.dates_changed, "changes.dates_changed") && {
        dates_changed: true as const,
      }),
    ...(value.combined_changed !== undefined &&
      bool(value.combined_changed, "changes.combined_changed") && {
        combined_changed: true as const,
      }),
  };
}

function summaryOf(value: unknown): ReportVersionSummary {
  if (!isObject(value)) throw new SessionViewError("version is not an object");
  const at = str(value.at, "version.at");
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError("version.at is not a time");
  return {
    revision: revisionAt(value.revision, "version.revision"),
    name: str(value.name, "version.name"),
    at,
    by: textOrNull(value.by, "version.by"),
    changes: changesOf(value.changes),
  };
}

export function parseReportVersion(body: unknown): ReportVersion {
  const summary = summaryOf(body);
  return {
    ...summary,
    definition: parseReportDraftDefinition(
      isObject(body) ? body.definition : null,
    ),
  };
}

export function parseReportVersions(body: unknown): ReportVersions {
  if (!isObject(body)) throw new SessionViewError("versions is not an object");
  return {
    versions: listAt(body.versions, "versions", summaryOf),
    next: body.next === null ? null : revisionAt(body.next, "versions.next"),
  };
}
