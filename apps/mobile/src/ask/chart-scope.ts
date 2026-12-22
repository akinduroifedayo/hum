import { t } from "@hum/i18n/mobile";
import {
  type AskScope,
  type AskState,
  type BacklogFilters,
  backlogFilterFields,
  type ChartDays,
  type ChartFilterField,
  type ChartFilters,
  dayWithYear,
  explainReportChart,
  type MonitorState,
  type ReportPick,
  type ReportResult,
} from "@hum/session";
import { askableChart } from "../home/figures.ts";
import { chartName, fieldText } from "../reports/custom-report-model.ts";

/** Where the chart was on show when the person asked. */
export type ChartOrigin =
  | { kind: "report"; report: string }
  | { kind: "pin"; pin: string };

export interface AskedChart {
  origin: ChartOrigin;
  scope: AskScope;
  /** The chart, its dates and which of its filters the answers use. */
  note: string;
}

const fields: readonly ChartFilterField[] = [
  ...backlogFilterFields,
  "asset_type",
  "crew",
  "plan",
  "part",
  "storeroom",
];

/** A group that means the same as the Backlog filter of its name. */
function choiceFilter(choice: ReportPick | null): ChartFilters | null {
  if (!choice || choice.key === null) return null;
  switch (choice.field) {
    case "asset":
      return { asset: choice.key };
    case "priority":
      return { priority: choice.key };
    default:
      return null;
  }
}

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
    choice = null,
  }: {
    result: ReportResult;
    name?: string;
    /** The report's name; null for a widget made on Home. */
    report: string | null;
    /** The group the reader narrowed this chart to. */
    choice?: ReportPick | null;
  },
): AskedChart {
  const { filters: held, dates } = explainReportChart(result);
  const chosen = choiceFilter(choice);
  const all: ChartFilters = { ...held, ...chosen };
  const filters: BacklogFilters = {
    asset: named(all.asset),
    location: named(all.location),
    priority: named(all.priority),
    assignee: named(all.assignee),
  };
  const used = backlogFilterFields.filter((field) => filters[field] !== null);
  const unused = fields.filter(
    (field) => all[field] !== undefined && !used.some((each) => each === field),
  );
  return {
    origin,
    scope: {
      source: origin.kind === "pin" ? "home" : "reports",
      filters,
      from: null,
    },
    note: [
      report === null
        ? t("mobile.ask.chart.about", { chart: name })
        : t("mobile.ask.chart.aboutIn", { chart: name, report }),
      ...(dates
        ? [t("mobile.ask.chart.dates", { dates: daysText(dates) })]
        : []),
      t("mobile.ask.chart.scope"),
      ...(used.length > 0
        ? [t("mobile.ask.chart.used", { filters: list(used) })]
        : []),
      ...(unused.length > 0
        ? [t("mobile.ask.pmUnused", { filters: list(unused) })]
        : []),
      ...(choice && !chosen ? [t("mobile.ask.chart.choice")] : []),
    ].join(" "),
  };
}

/**
 * The note, only on the conversation that chart started and while the person
 * can still see the chart. It names the chart and its report, so it goes with
 * them.
 */
export function askedChartNote(
  asked: AskedChart | null,
  state: AskState,
  shown: { report: string | null; pins: MonitorState["pins"] },
): string | null {
  if (!asked || state.kind !== "ready" || state.scope !== asked.scope)
    return null;
  const { origin } = asked;
  const stands =
    origin.kind === "report"
      ? shown.report === origin.report
      : shown.pins.some(
          ({ id, slot }) =>
            id === origin.pin && askableChart(id, slot) !== null,
        );
  return stands ? asked.note : null;
}
