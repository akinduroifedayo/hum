import { t } from "@hum/i18n/mobile";
import {
  type AskScope,
  type AskState,
  askDatesOf,
  askGroupFilter,
  type BacklogFilters,
  backlogFilterFields,
  type ChartDays,
  type ChartFilterField,
  type ChartFilters,
  dayWithYear,
  explainReportChart,
  type HomeLayout,
  type MonitorState,
  type ReportChart,
  type ReportPick,
  type ReportResult,
} from "@hum/session";
import { type AskableChart, askableChart } from "../home/figures.ts";
import { chartName, fieldText } from "../reports/custom-report-model.ts";
import {
  type OpenReport,
  shownCharts,
} from "../reports/custom-report-store.ts";

/** Where the chart was on show when the person asked. */
export type ChartOrigin =
  | { kind: "report"; report: string; chart: string }
  | { kind: "pin"; pin: string };

export interface AskedChart {
  origin: ChartOrigin;
  /** The published chart a pin showed. The same pin can be given another. */
  source: AskableChart["source"];
  /** A chart published again with another measure is no longer this one. */
  measure: ReportChart["measure"];
  calculation: ReportChart["calculation"];
  scope: AskScope;
  /** The chart, its dates and which of its filters the answers use. */
  note: string;
  /** What the note was written from. New figures alone don't change it. */
  basis: string;
}

/** What the person can see now that a note could be about. */
export interface ChartsShown {
  report: OpenReport | null;
  pins: MonitorState["pins"];
  /** Home as saved, for the titles its widgets were given. */
  layout: Pick<HomeLayout, "design"> | null;
}

const fields: readonly ChartFilterField[] = [
  ...backlogFilterFields,
  "asset_type",
  "crew",
  "plan",
  "part",
  "storeroom",
];

/** `none` asks for records without one, which Backlog can't filter by. */
const named = (value: string | undefined): string | null =>
  value === undefined || value === "none" ? null : value;

const daysText = ({ from, to }: ChartDays): string =>
  from === to
    ? dayWithYear(from)
    : t("mobile.customReport.period.between", {
        from: dayWithYear(from),
        to: dayWithYear(to),
      });

const list = (used: readonly ChartFilterField[]) =>
  used.map(fieldText).join(", ");

/** A new conversation's start from one chart, as its figures were read. */
export function askAboutChart(
  origin: ChartOrigin,
  {
    result,
    name = chartName(result.chart),
    report,
    source = null,
    choice = null,
  }: {
    result: ReportResult;
    name?: string;
    /** The report's name; null for a widget made on Home. */
    report: string | null;
    source?: AskableChart["source"];
    /** The group the reader narrowed this chart to. */
    choice?: ReportPick | null;
  },
): AskedChart {
  const { filters: held, dates } = explainReportChart(result);
  const chosen = choice && askGroupFilter(choice, held);
  const all: ChartFilters = { ...held, ...chosen };
  const filters: BacklogFilters = {
    asset: named(all.asset),
    location: named(all.location),
    priority: named(all.priority),
    assignee: named(all.assignee),
  };
  const asked = askDatesOf(result);
  const used = backlogFilterFields.filter((field) => filters[field] !== null);
  const unused = fields.filter(
    (field) => all[field] !== undefined && !used.some((each) => each === field),
  );
  return {
    origin,
    source,
    measure: result.chart.measure,
    calculation: result.chart.calculation,
    scope: {
      source: origin.kind === "pin" ? "home" : "reports",
      filters,
      ...asked,
    },
    note: [
      report === null
        ? t("mobile.ask.chart.about", { chart: name })
        : t("mobile.ask.chart.aboutIn", { chart: name, report }),
      ...(dates
        ? [t("mobile.ask.chart.dates", { dates: daysText(dates) })]
        : []),
      asked.to === undefined
        ? t("mobile.ask.chart.scope")
        : t("mobile.ask.chart.scopeDated"),
      ...(used.length > 0
        ? [t("mobile.ask.chart.used", { filters: list(used) })]
        : []),
      ...(unused.length > 0
        ? [t("mobile.ask.pmUnused", { filters: list(unused) })]
        : []),
      ...(choice && !chosen ? [t("mobile.ask.chart.choice")] : []),
    ].join(" "),
    basis: JSON.stringify([name, report, source, result.chart, dates, choice]),
  };
}

/** One chart of the open report. Null until its figures are read and checked. */
export function askOpenChart(
  open: OpenReport,
  chart: string,
): AskedChart | null {
  if (open.unchecked) return null;
  const { report, selection, arrived } = open;
  const shown = shownCharts(open).find(
    ({ result }) => result.chart.id === chart,
  );
  if (!shown) return null;
  const narrowed = shown.effect === "filter" || selection?.chart === chart;
  return askAboutChart(
    { kind: "report", report: report.id, chart },
    {
      result: shown.result,
      report: report.name,
      choice: narrowed ? (selection ?? arrived) : null,
    },
  );
}

/** The person's own name for the pin a chart was asked from, if they gave one. */
export const askedTitle = (
  origin: ChartOrigin,
  layout: ChartsShown["layout"],
): string | null =>
  origin.kind === "pin"
    ? (layout?.design.widgets.find(({ pin_id }) => pin_id === origin.pin)
        ?.title ?? null)
    : null;

function askedAgain(
  origin: ChartOrigin,
  { report, pins, layout }: ChartsShown,
): AskedChart | null {
  if (origin.kind === "report")
    return report?.report.id === origin.report
      ? askOpenChart(report, origin.chart)
      : null;
  const slot = pins.find(({ id }) => id === origin.pin)?.slot;
  const chart =
    slot && askableChart(origin.pin, slot, askedTitle(origin, layout));
  return chart ? askAboutChart(origin, chart) : null;
}

/**
 * The note, only on the conversation that chart started and while the person
 * can still see that chart as it was. It names the chart, its report, dates and
 * filters, so it goes once any of them changes.
 */
export function askedChartNote(
  asked: AskedChart | null,
  state: AskState,
  shown: ChartsShown,
): string | null {
  if (!asked || state.kind !== "ready" || state.scope !== asked.scope)
    return null;
  return askedAgain(asked.origin, shown)?.basis === asked.basis
    ? asked.note
    : null;
}
