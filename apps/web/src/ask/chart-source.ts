import {
  type AskRefusal,
  type AskSource,
  askFailure,
  isReportBacklogChart,
  MONITOR_READ_MS,
  type MonitorPin,
  type MonitorReads,
  monitorPinCard,
  type ReportChart,
  type ReportDefinition,
} from "@hum/session";
import type { createReportBuilderApi } from "../report-builder-api.ts";
import { chartName } from "../reports/builder/builder-words.ts";
import { isRefused } from "../reports/viewer/records-reader.ts";
import { type ChartOrigin, linkedChart } from "./ask-model.ts";

export type ChartSourceApi = Pick<
  ReturnType<typeof createReportBuilderApi>,
  "open" | "opened"
> &
  Pick<MonitorReads, "pin">;

type Source = Awaited<ReturnType<AskSource>>;

const GONE = { state: "no_access" } as const;

const refusal = (error: string): AskRefusal =>
  isRefused(error) ? GONE : askFailure(error);

const named = (...names: string[]): Source => ({
  state: "open",
  names: [...new Set(names)],
});

const countsJobs = (chart: ReportChart): boolean =>
  isReportBacklogChart(chart) && !chart.calculation;

function chartIn(name: string, { charts }: ReportDefinition, id: string) {
  const chart = charts.find((each) => each.id === id);
  return chart && countsJobs(chart) ? named(name, chartName(chart)) : GONE;
}

function pinNames(
  data: MonitorPin,
  { title, source }: Extract<ChartOrigin, { kind: "pin" }>,
): Source {
  const now = linkedChart(data);
  if (now?.report !== source?.report || now?.chart !== source?.chart)
    return GONE;
  const card = monitorPinCard(data);
  if (!("name" in card)) return GONE;
  const name = title ?? card.name;
  if ("widget" in data)
    return countsJobs(data.widget.chart) ? named(name) : GONE;
  if ("pin" in data) return data.pin.kind === "backlog" ? named(name) : GONE;
  if (data.report_pin.state !== "available") return GONE;
  const { chart, report_name } = data.report_pin;
  return countsJobs(chart) ? named(report_name, name) : GONE;
}

/** Reads the chart's report, run or pin again as the person may open it now. */
export function chartSource(
  api: ChartSourceApi,
  site: string,
  origin: ChartOrigin,
): AskSource {
  return async () => {
    switch (origin.kind) {
      case "report": {
        const read = await api.open(site, origin.report);
        return read.ok
          ? chartIn(read.value.name, read.value.definition, origin.chart)
          : refusal(read.error.error);
      }
      case "run": {
        const read = await api.opened(site, origin.run);
        return read.ok
          ? chartIn(read.value.run.name, read.value.definition, origin.chart)
          : refusal(read.error.error);
      }
      case "pin": {
        const read = await api.pin(
          origin.pin,
          AbortSignal.timeout(MONITOR_READ_MS),
        );
        if (read.kind === "ok") return pinNames(read.value.data, origin);
        if (read.kind === "failed") return { state: "unverified" };
        return read.loss === "access"
          ? GONE
          : { state: "signed_out", error: "signed_out" };
      }
    }
  };
}
