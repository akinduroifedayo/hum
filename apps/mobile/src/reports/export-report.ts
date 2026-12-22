import {
  type BacklogFilters,
  filterReportChart,
  groupReportChart,
  newReportChart,
  type ReportChart,
  type ReportExport,
  type ReportExportFormat,
  type ReportRun,
  type ReportRunSource,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { ComplianceError } from "../pm-compliance/api.ts";
import { readStatus } from "../pms/contents.ts";
import type { ReportRunsApi } from "./overview-api.ts";

const POLL_MS = 1_000;
const TRIES = 3;

export type CsvFormat = Exclude<ReportExportFormat, "pdf">;

export interface ExportSource {
  source: ReportRunSource;
  charts: string[];
}

/** A report's PM chart filters by asset only, so any other filter leaves it out. */
export const exportsPms = ({
  location,
  priority,
  assignee,
}: BacklogFilters): boolean =>
  location === null && priority === null && assignee === null;

/** The overview as an unsaved report: Backlog now, and PMs over the period. */
export function overviewReport({
  name,
  filters,
  period,
  pms,
  newId,
}: {
  name: string;
  filters: BacklogFilters;
  period: { from: string; to: string };
  pms: boolean;
  newId: () => string;
}): ExportSource {
  const measures = ["backlog_count", "backlog_hours"] as const;
  const charts: ReportChart[] = measures.map((measure) =>
    filterReportChart(
      groupReportChart(newReportChart(newId(), measure), "priority"),
      filters,
    ),
  );
  const pm = newReportChart(newId(), "pm_compliance");
  if (pms && exportsPms(filters) && pm.measure === "pm_compliance")
    charts.push({
      ...pm,
      filters: { ...pm.filters, asset: filters.asset },
      dates: { kind: "fixed", from: period.from, to: period.to },
    });
  return {
    source: { kind: "definition", name, definition: { charts } },
    charts: charts.map(({ id }) => id),
  };
}

export type ExportStep =
  | { kind: "report"; done: number; total: number }
  | { kind: "file" };

export type ExportEnd =
  | { kind: "ready"; csv: string }
  | { kind: "cancelled" | "busy" | "gone" | "failed" }
  | { kind: "signed_out"; error: "signed_out" | "session_ended" };

function endOf(answer: Answer<unknown, ComplianceError>): ExportEnd {
  if (answer.kind !== "refused") return { kind: "failed" };
  const { error } = answer.error;
  if (error === "run_active" || error === "export_active")
    return { kind: "busy" };
  const status = readStatus(answer);
  if (status === "gone") return { kind: "gone" };
  return status === "signed_out"
    ? {
        kind: "signed_out",
        error: error === "session_ended" ? "session_ended" : "signed_out",
      }
    : { kind: "failed" };
}

/** Runs the report, makes its file and reads it. An abort cancels it in Hum too. */
export async function exportReport({
  api,
  report,
  format,
  newId,
  wait,
  signal,
  onStep,
}: {
  api: ReportRunsApi;
  report: ExportSource;
  format: CsvFormat;
  newId: () => string;
  wait: (ms: number) => Promise<void>;
  signal: AbortSignal;
  onStep: (step: ExportStep) => void;
}): Promise<ExportEnd> {
  const ask = async <T>(
    send: () => Promise<Answer<T, ComplianceError>>,
  ): Promise<Answer<T, ComplianceError>> => {
    let answer = await send();
    for (
      let tries = 1;
      tries < TRIES && answer.kind === "unreachable" && !signal.aborted;
      tries += 1
    ) {
      await wait(POLL_MS);
      if (!signal.aborted) answer = await send();
    }
    return answer;
  };
  const follow = async <T extends ReportRun | ReportExport>(
    start: () => Promise<Answer<T, ComplianceError>>,
    read: () => Promise<Answer<T, ComplianceError>>,
    see: (value: T) => void,
  ): Promise<Answer<T, ComplianceError>> => {
    let answer = await ask(start);
    while (
      answer.kind === "ok" &&
      answer.value.finished_at === null &&
      !signal.aborted
    ) {
      see(answer.value);
      await wait(POLL_MS);
      if (!signal.aborted) answer = await ask(read);
    }
    return answer;
  };
  const finished = (
    answer: Answer<ReportRun | ReportExport, ComplianceError>,
  ): ExportEnd | null => {
    if (answer.kind !== "ok") return endOf(answer);
    if (answer.value.state === "ready") return null;
    return {
      kind: answer.value.state === "cancelled" ? "cancelled" : "failed",
    };
  };

  // The signal has gone off by now, so this tries again without looking at it.
  const cancelInHum = async (
    send: () => Promise<Answer<unknown, ComplianceError>>,
  ): Promise<ExportEnd> => {
    let answer = await send();
    for (
      let tries = 1;
      tries < TRIES && answer.kind === "unreachable";
      tries += 1
    ) {
      await wait(POLL_MS);
      answer = await send();
    }
    return { kind: "cancelled" };
  };

  const run = newId();
  onStep({ kind: "report", done: 0, total: report.charts.length });
  const ran = await follow(
    () => api.start({ id: run, source: report.source }),
    () => api.read(run),
    ({ progress }) => onStep({ kind: "report", ...progress }),
  );
  if (signal.aborted) return cancelInHum(() => api.cancel(run));
  const runEnd = finished(ran);
  if (runEnd) return runEnd;

  const file = newId();
  onStep({ kind: "file" });
  const made = await follow(
    () =>
      api.startExport(run, {
        id: file,
        format,
        handoff: "download",
        charts: report.charts,
      }),
    () => api.readExport(run, file),
    () => {},
  );
  if (signal.aborted) return cancelInHum(() => api.cancelExport(run, file));
  const fileEnd = finished(made);
  if (fileEnd) return fileEnd;

  const csv = await ask(() => api.csv(run, file));
  if (signal.aborted) return { kind: "cancelled" };
  return csv.kind === "ok" ? { kind: "ready", csv: csv.value } : endOf(csv);
}
