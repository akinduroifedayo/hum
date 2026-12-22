import {
  type EffectiveHomeFilter,
  type HomeFilterField,
  type HomeFilters,
  type HomePinFilterChanges,
  type HomePinFilterRule,
  type HomePinFilters,
  homeFilterEntries,
  ownHomeFilters,
  parseHomePinFilters,
} from "./home-filter.ts";
import { homePinFilters } from "./home-pin.ts";
import {
  type HomeWidgetCard,
  type HomeWidgetSettings,
  homeChartCard,
  parseSaveHomeWidget,
} from "./home-widget.ts";
import { isObject } from "./parse.ts";
import {
  filterReportChart,
  parseReportChart,
  parseStandaloneReportChart,
  type ReportChart,
  type ReportResult,
  type SavedReport,
  standaloneReportChart,
} from "./report-builder.ts";
import {
  exactly,
  listOf,
  nameOf,
  ReportProblem,
  unique,
  uuidOf,
} from "./report-parse.ts";

/** Links Home to one chart of a report; a widget is the unlinked copy of one. */
export interface AddHomeReportPin {
  readonly report_id: string;
  readonly chart_id: string;
}

interface PlacedReportPin extends AddHomeReportPin {
  readonly id: string;
}

export interface AvailableHomeReportPin extends PlacedReportPin {
  readonly state: "available";
  readonly report_name: string;
  /** As last published, with the report's shared filters and period. */
  readonly chart: ReportChart;
  /**
   * The person's own changes. One the chart has no field for is kept, unused,
   * until a publication has it again.
   */
  readonly filters: HomePinFilters;
}

/** The report or its chart isn't open to the person now; it never says which. */
export interface UnavailableHomeReportPin extends PlacedReportPin {
  readonly state: "unavailable";
}

export type HomeReportPin = AvailableHomeReportPin | UnavailableHomeReportPin;

export function parseAddHomeReportPin(body: unknown): AddHomeReportPin {
  const given = exactly(body, ["report_id", "chart_id"], "source");
  return {
    report_id: uuidOf(given.report_id, "source"),
    chart_id: uuidOf(given.chart_id, "source"),
  };
}

/** The pin over its report as published; null when that isn't open to the person. */
export function homeReportPinFrom(
  { id, report_id, chart_id }: PlacedReportPin,
  report: Pick<SavedReport, "name" | "definition"> | null,
  filters: HomePinFilters,
): HomeReportPin {
  const placed = { id, report_id, chart_id };
  const chart = report && standaloneReportChart(report.definition, chart_id);
  return report && chart
    ? {
        ...placed,
        state: "available",
        report_name: report.name,
        chart,
        filters,
      }
    : { ...placed, state: "unavailable" };
}

export function parseHomeReportPin(value: unknown): HomeReportPin {
  if (!isObject(value)) throw new ReportProblem("definition");
  const placed = {
    id: uuidOf(value.id, "id"),
    report_id: uuidOf(value.report_id, "source"),
    chart_id: uuidOf(value.chart_id, "source"),
  };
  if (value.state === "unavailable") return { ...placed, state: "unavailable" };
  if (value.state !== "available") throw new ReportProblem("access");
  const chart = parseStandaloneReportChart(value.chart);
  if (chart.id !== placed.chart_id) throw new ReportProblem("charts");
  return {
    ...placed,
    state: "available",
    report_name: nameOf(value.report_name, "name"),
    chart,
    filters: parseHomePinFilters(value.filters),
  };
}

export const parseHomeReportPins = (body: unknown): HomeReportPin[] =>
  unique(
    listOf(
      exactly(body, ["pins"], "definition").pins,
      parseHomeReportPin,
      "definition",
    ),
    ({ id }) => id,
    "definition",
  );

/** The pin with some overrides changed; null when one doesn't fit its chart. */
export function changeHomeReportPinFilters(
  pin: AvailableHomeReportPin,
  changes: HomePinFilterChanges,
): AvailableHomeReportPin | null {
  const { chart } = pin;
  const asked = homeFilterEntries<HomePinFilterRule>(changes);
  if (asked.some(([field]) => !Object.hasOwn(chart.filters, field)))
    return null;
  let kept: Readonly<Partial<Record<HomeFilterField, string | null>>>;
  try {
    kept = parseReportChart(
      filterReportChart(chart, ownHomeFilters(changes)),
    ).filters;
  } catch (err) {
    if (err instanceof ReportProblem) return null;
    throw err;
  }
  const changed = asked.map(
    ([field, rule]): [HomeFilterField, HomePinFilterRule] => [
      field,
      rule.from === "own" ? { from: "own", value: kept[field] ?? null } : rule,
    ],
  );
  const rules = homeFilterEntries<HomePinFilterRule>({
    ...pin.filters,
    ...changes,
    ...Object.fromEntries(changed),
  });
  return { ...pin, filters: Object.fromEntries(rules) };
}

/** Each filter the published chart has, as it applies now. */
export const homeReportPinFilters = (
  { chart, filters }: AvailableHomeReportPin,
  home: HomeFilters,
): EffectiveHomeFilter[] =>
  homePinFilters({ link: "linked", settings: chart, filters }, home);

/**
 * The published chart as this pin shows it. It carries the pin's id, so the
 * results of two pins of one chart are told apart.
 */
export const resolveHomeReportPin = (
  pin: AvailableHomeReportPin,
  home: HomeFilters,
): ReportChart => ({
  ...filterReportChart(
    pin.chart,
    Object.fromEntries(
      homeReportPinFilters(pin, home).map(({ field, value }) => [field, value]),
    ),
  ),
  id: pin.id,
});

export const homeReportPinName = ({
  chart,
  report_name,
}: AvailableHomeReportPin): string => chart.title ?? report_name;

/**
 * The pin as a widget of its own under the same id, with the filters and
 * period it shows now. A filter that follows Home still does. Null when its
 * chart isn't open or can't take the pin's filters.
 */
export function homeWidgetFromReportPin(
  pin: HomeReportPin,
  title: string,
): HomeWidgetSettings | null {
  if (pin.state === "unavailable") return null;
  const filters = homeReportPinFilters(pin, {});
  const own = filters.filter(({ from }) => from === "own");
  const followed = filters.filter(({ from }) => from === "home");
  const filtered = filterReportChart(
    pin.chart,
    Object.fromEntries(own.map(({ field, value }) => [field, value])),
  );
  try {
    const { chart, home } = parseSaveHomeWidget(pin.id, {
      revision: 0,
      chart: { ...filtered, id: pin.id, title },
      home: followed.map(({ field }) => field),
    });
    return { chart, home };
  } catch (err) {
    if (err instanceof ReportProblem) return null;
    throw err;
  }
}

/**
 * The pin over another report's chart, with the filters it shows now that
 * aren't its old report's. Null when that chart isn't there or can't take
 * them all, or when one would lift a limit the old chart didn't have.
 */
export function replaceHomeReportPin(
  pin: HomeReportPin,
  report: Pick<SavedReport, "id" | "name" | "definition">,
  chart_id: string,
): AvailableHomeReportPin | null {
  if (pin.state === "unavailable") return null;
  const target = homeReportPinFrom(
    { id: pin.id, report_id: report.id, chart_id },
    report,
    {},
  );
  if (target.state === "unavailable") return null;
  type Limits = Readonly<Partial<Record<HomeFilterField, string | null>>>;
  const before: Limits = pin.chart.filters;
  const after: Limits = target.chart.filters;
  const carried = homeFilterEntries<HomePinFilterRule>(pin.filters).filter(
    ([field, rule]) =>
      Object.hasOwn(before, field) &&
      (Object.hasOwn(after, field) ||
        rule.from === "home" ||
        rule.value !== null),
  );
  const widens = carried.some(([field, rule]) => {
    const limit = after[field] ?? null;
    const lifts = rule.from === "home" || rule.value === null;
    return lifts && limit !== null && limit !== before[field];
  });
  return widens
    ? null
    : changeHomeReportPinFilters(target, Object.fromEntries(carried));
}

export type HomeReportPinCard =
  | { state: "unavailable"; id: string }
  | HomeWidgetCard;

/** A pin over a run's results; one prepared for an earlier publication never shows. */
export const homeReportPinCard = (
  pin: HomeReportPin,
  home: HomeFilters,
  results: readonly ReportResult[] | null,
): HomeReportPinCard =>
  pin.state === "unavailable"
    ? { state: "unavailable", id: pin.id }
    : homeChartCard(
        pin.id,
        homeReportPinName(pin),
        resolveHomeReportPin(pin, home),
        results,
      );
