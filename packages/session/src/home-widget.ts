import {
  type EffectiveHomeFilter,
  type HomeFilterField,
  type HomeFilters,
  homeFilterFields,
} from "./home-filter.ts";
import { isHomeLayoutRevision } from "./home-layout.ts";
import { isObject } from "./parse.ts";
import {
  filterReportChart,
  isReportBacklogChart,
  parseReportChart,
  parseStandaloneReportChart,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportProjection,
  type ReportResult,
  standaloneReportChart,
} from "./report-builder.ts";
import { fitReportPages } from "./report-pages.ts";
import {
  exactly,
  listOf,
  oneOf,
  ReportProblem,
  unique,
  uuidOf,
} from "./report-parse.ts";

/** A builder chart with a name of its own, since no report names it. */
export type HomeWidgetChart = ReportChart & { readonly title: string };

/** What a widget shows: settings only, never the records or their figures. */
export interface HomeWidgetSettings {
  /** Carries the widget's own id, so its results are told apart. */
  readonly chart: HomeWidgetChart;
  /** The filters it takes from Home; the chart's own values wait under them. */
  readonly home: readonly HomeFilterField[];
}

/** What to save over the revision last read; 0 makes it. */
export interface SaveHomeWidget extends HomeWidgetSettings {
  readonly revision: number;
}

/** A person's own chart on Home at one site, placed and removed as a pin is. */
export interface HomeWidget extends SaveHomeWidget {
  readonly id: string;
}

const isNamed = (chart: ReportChart): chart is HomeWidgetChart =>
  chart.title !== null;

const compatibleFields = ({ filters }: ReportChart) =>
  homeFilterFields.filter((field) => Object.hasOwn(filters, field));

export function parseSaveHomeWidget(id: string, body: unknown): SaveHomeWidget {
  const given = exactly(body, ["revision", "chart", "home"], "definition");
  const { revision } = given;
  if (!isHomeLayoutRevision(revision)) throw new ReportProblem("revision");
  const chart = parseStandaloneReportChart(given.chart);
  if (chart.id !== id) throw new ReportProblem("id");
  if (!isNamed(chart)) throw new ReportProblem("name");
  const fields = compatibleFields(chart);
  const home = listOf(
    given.home,
    (each) => oneOf(each, fields, "filters"),
    "filters",
  );
  return { revision, chart, home: unique(home, (field) => field, "filters") };
}

export function parseHomeWidget(value: unknown): HomeWidget {
  if (!isObject(value)) throw new ReportProblem("definition");
  const { id: given, ...rest } = value;
  const id = uuidOf(given, "id");
  const saved = parseSaveHomeWidget(id, rest);
  if (saved.revision === 0) throw new ReportProblem("revision");
  return { id, ...saved };
}

export const parseHomeWidgets = (body: unknown): HomeWidget[] =>
  unique(
    listOf(
      exactly(body, ["widgets"], "definition").widgets,
      parseHomeWidget,
      "definition",
    ),
    ({ id }) => id,
    "definition",
  );

/** Each filter the widget has, as it applies now. */
export function homeWidgetFilters(
  { chart, home: follows }: HomeWidgetSettings,
  home: HomeFilters,
): EffectiveHomeFilter[] {
  const own: Readonly<Partial<Record<HomeFilterField, string | null>>> =
    chart.filters;
  return compatibleFields(chart).map((field) =>
    follows.includes(field)
      ? { field, from: "home", value: home[field] ?? null }
      : { field, from: "own", value: own[field] ?? null },
  );
}

/** The widget's chart with Home's filters on the fields that follow them. */
export const resolveHomeWidget = (
  widget: HomeWidgetSettings,
  home: HomeFilters,
): ReportChart =>
  filterReportChart(
    widget.chart,
    Object.fromEntries(
      homeWidgetFilters(widget, home).map(({ field, value }) => [field, value]),
    ),
  );

interface WidgetHead {
  id: string;
  name: string;
  /** What Reports would show the same way. */
  chart: ReportChart;
}
export type HomeWidgetCard =
  /** Nothing is prepared for the chart as it is, so there is no number: never zero. */
  | ({ state: "unread" } & WidgetHead)
  | ({
      state: "shown";
      result: ReportResult;
      figures: ReportProjection;
    } & WidgetHead);

const sameChart = (a: ReportChart, b: ReportChart) =>
  JSON.stringify(parseReportChart(a)) === JSON.stringify(parseReportChart(b));

/** A chart on Home over a run's results; one prepared for older settings or filters never shows. */
export function homeChartCard(
  id: string,
  name: string,
  chart: ReportChart,
  results: readonly ReportResult[] | null,
): HomeWidgetCard {
  const head = { id, name, chart };
  const result = results?.find((each) => sameChart(each.chart, chart));
  return result
    ? { state: "shown", ...head, result, figures: projectReportChart(result) }
    : { state: "unread", ...head };
}

export const homeWidgetCard = (
  widget: HomeWidget,
  home: HomeFilters,
  results: readonly ReportResult[] | null,
): HomeWidgetCard =>
  homeChartCard(
    widget.id,
    widget.chart.title,
    resolveHomeWidget(widget, home),
    results,
  );

/**
 * A copy of a report's chart, with the filters and period the report shows it
 * with, to save as widget `id`. Apply a named view first to keep that view's.
 */
export function homeWidgetFromReport(
  report: ReportDefinition,
  chartId: string,
  id: string,
  title: string,
): HomeWidgetSettings | null {
  const chart = standaloneReportChart(report, chartId);
  return chart ? { chart: { ...chart, id, title }, home: [] } : null;
}

export const duplicateHomeWidget = (
  { chart, home }: HomeWidgetSettings,
  id: string,
): SaveHomeWidget => ({ revision: 0, chart: { ...chart, id }, home });

/**
 * The report with a copy of the widget as it shows now, or a new report of
 * only that. Shared filters and dates pass the copy by, so its result stays
 * the same.
 */
export function copyHomeWidgetToReport(
  widget: HomeWidgetSettings,
  home: HomeFilters,
  report: ReportDefinition | null,
  newId: () => string,
): ReportDefinition {
  const shown = resolveHomeWidget(widget, home);
  const id = newId();
  const chart: ReportChart =
    report?.dates && isReportBacklogChart(shown) && shown.dates === null
      ? { ...shown, id, dates: { kind: "live" } }
      : { ...shown, id };
  const charts = [...(report?.charts ?? []), chart];
  if (!report?.pages) return { ...report, charts };
  const pages = fitReportPages(report.pages, charts);
  return {
    ...report,
    charts,
    pages: {
      ...pages,
      filters: pages.filters.map((filter) => ({
        ...filter,
        except: [...filter.except, chart.id],
      })),
    },
  };
}
