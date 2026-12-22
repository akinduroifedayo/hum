import { isObject, SessionViewError, str } from "./parse.ts";
import { MAX_REPORT_CHARTS } from "./report-builder.ts";
import {
  countOf,
  exactly,
  listOf,
  oneOf,
  ReportProblem,
  timeOf,
  unique,
  uuidOf,
  uuidOrNull,
} from "./report-parse.ts";

const formats = ["pdf", "summary_csv", "detail_csv"] as const;
export type ReportExportFormat = (typeof formats)[number];

const handoffs = ["preview", "download"] as const;
export type ReportExportHandoff = (typeof handoffs)[number];

interface ExportHead {
  readonly id: string;
  readonly handoff: ReportExportHandoff;
}
/** The charts to include, in any order. */
export interface StartChartsExport extends ExportHead {
  readonly format: ReportExportFormat;
  readonly charts: readonly string[];
}
/** The person's own handover, by id, as the run supports it. */
export interface StartHandoverExport extends ExportHead {
  readonly format: "pdf";
  readonly handover: string;
}
/** One file to make from a ready run. */
export type StartReportExport = StartChartsExport | StartHandoverExport;

export function parseStartReportExport(body: unknown): StartReportExport {
  if (isObject(body) && Object.hasOwn(body, "handover")) {
    const given = exactly(
      body,
      ["id", "format", "handoff", "handover"],
      "format",
    );
    return {
      id: uuidOf(given.id, "id"),
      format: oneOf(given.format, ["pdf"], "format"),
      handoff: oneOf(given.handoff, handoffs, "handoff"),
      handover: uuidOf(given.handover, "handover"),
    };
  }
  const given = exactly(body, ["id", "format", "handoff", "charts"], "format");
  const charts = unique(
    listOf(given.charts, (each) => uuidOf(each, "charts"), "charts"),
    (id) => id,
    "charts",
  );
  if (charts.length === 0 || charts.length > MAX_REPORT_CHARTS)
    throw new ReportProblem("charts");
  return {
    id: uuidOf(given.id, "id"),
    format: oneOf(given.format, formats, "format"),
    handoff: oneOf(given.handoff, handoffs, "handoff"),
    charts,
  };
}

const exportStates = [
  "preparing",
  "ready",
  "failed",
  "cancelled",
  "expired",
] as const;
export type ReportExportState = (typeof exportStates)[number];

/** How one export is going. Its file is fetched apart, while it is `ready`. */
export interface ReportExport {
  id: string;
  run_id: string;
  format: ReportExportFormat;
  handoff: ReportExportHandoff;
  state: ReportExportState;
  record_count: number;
  started_at: string;
  finished_at: string | null;
}

/**
 * One of a run's exports, to find it from any browser. Read it by its id for
 * how it is going: that checks access to what it holds.
 */
export interface ReportExportEntry {
  readonly id: string;
  readonly format: ReportExportFormat;
  readonly handoff: ReportExportHandoff;
  /** The handover it was made from, in place of the run's charts. */
  readonly handover: string | null;
  /** The run's charts its person kept out of the file; none for a handover. */
  readonly left_out: readonly string[];
}

export function parseReportExportEntries(body: unknown): ReportExportEntry[] {
  if (!isObject(body)) throw new SessionViewError("exports is not an object");
  return listOf(
    body.exports,
    (each) => {
      if (!isObject(each)) throw new ReportProblem("source");
      return {
        id: uuidOf(each.id, "id"),
        format: oneOf(each.format, formats, "format"),
        handoff: oneOf(each.handoff, handoffs, "handoff"),
        handover: uuidOrNull(each.handover, "handover"),
        left_out: listOf(
          each.left_out,
          (chart) => uuidOf(chart, "charts"),
          "charts",
        ),
      };
    },
    "source",
  );
}

export function parseReportExport(body: unknown): ReportExport {
  if (!isObject(body)) throw new SessionViewError("export is not an object");
  const state = oneOf(body.state, exportStates, "source");
  const finished_at =
    body.finished_at === null
      ? null
      : timeOf(body.finished_at, "export.finished_at");
  if ((state === "preparing") !== (finished_at === null))
    throw new SessionViewError("export does not match its state");
  return {
    id: str(body.id, "export.id"),
    run_id: str(body.run_id, "export.run_id"),
    format: oneOf(body.format, formats, "format"),
    handoff: oneOf(body.handoff, handoffs, "handoff"),
    state,
    record_count: countOf(body.record_count, "export.record_count"),
    started_at: timeOf(body.started_at, "export.started_at"),
    finished_at,
  };
}
