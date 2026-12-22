import {
  type AskSource,
  askFailure,
  type MonitorPin,
  type MonitorReads,
  monitorPinCard,
  type SavedReport,
} from "@hum/session";
import type { CustomReportApi } from "../reports/custom-report-api.ts";
import { chartName } from "../reports/custom-report-model.ts";
import { isRefused } from "../reports/custom-report-store.ts";
import type { AskedChart } from "./chart-scope.ts";

export type ChartReads = Pick<CustomReportApi, "open"> &
  Pick<MonitorReads, "pin">;

type Source = Awaited<ReturnType<AskSource>>;
type Figure = {
  measure: AskedChart["measure"];
  calculation?: AskedChart["calculation"];
};
type Asked = Pick<AskedChart, "origin" | "source"> & Figure;

const GONE = { state: "no_access" } as const;

const named = (...names: string[]): Source => ({
  state: "open",
  names: [...new Set(names)],
});

const sameFigure = (now: Figure, asked: Figure): boolean =>
  now.measure === asked.measure &&
  JSON.stringify(now.calculation?.formula) ===
    JSON.stringify(asked.calculation?.formula);

function chartIn(
  { name, definition }: SavedReport,
  id: string,
  asked: Figure,
): Source {
  const chart = definition.charts.find((each) => each.id === id);
  return chart && sameFigure(chart, asked)
    ? named(name, chartName(chart))
    : GONE;
}

function pinNames(
  data: MonitorPin,
  title: string | null,
  asked: Omit<Asked, "origin">,
): Source {
  const card = monitorPinCard(data);
  if (!("name" in card)) return GONE;
  const name = title ?? card.name;
  if ("widget" in data)
    return asked.source === null && sameFigure(data.widget.chart, asked)
      ? named(name)
      : GONE;
  if (!("report_pin" in data) || data.report_pin.state !== "available")
    return GONE;
  const { report_id, chart_id, chart, report_name } = data.report_pin;
  return asked.source?.report === report_id &&
    asked.source.chart === chart_id &&
    sameFigure(chart, asked)
    ? named(report_name, name)
    : GONE;
}

/**
 * Reads the chart's published report or its pin again, as the person may open
 * it now. `title` is the person's own name for the pin, when they gave it one.
 */
export function chartSource(
  reads: ChartReads,
  { origin, ...asked }: Asked,
  title: string | null = null,
): AskSource {
  return async () => {
    if (origin.kind === "report") {
      const read = await reads.open(origin.report);
      if (read.kind === "ok") return chartIn(read.value, origin.chart, asked);
      if (read.kind === "unreachable") return { state: "unverified" };
      const { error } = read.error;
      return isRefused(error) ? GONE : askFailure(error);
    }
    const read = await reads.pin(origin.pin, new AbortController().signal);
    if (read.kind === "ok") return pinNames(read.value.data, title, asked);
    if (read.kind === "failed") return { state: "unverified" };
    return read.loss === "access"
      ? GONE
      : { state: "signed_out", error: "signed_out" };
  };
}
