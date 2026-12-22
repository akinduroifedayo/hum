import { MAX_REPORT_CHARTS } from "./report-builder.ts";
import {
  exactly,
  listOf,
  oneOf,
  ReportProblem,
  unique,
  uuidOf,
} from "./report-parse.ts";

const formats = ["pdf", "summary_csv", "detail_csv"] as const;
export type ReportExportFormat = (typeof formats)[number];

const handoffs = ["preview", "download"] as const;

/** One file made from a ready run: the charts to include, in any order. */
export interface ReportExportRequest {
  readonly format: ReportExportFormat;
  readonly handoff: (typeof handoffs)[number];
  readonly charts: readonly string[];
}

export function parseReportExport(body: unknown): ReportExportRequest {
  const given = exactly(body, ["format", "handoff", "charts"], "format");
  const charts = unique(
    listOf(given.charts, (each) => uuidOf(each, "charts"), "charts"),
    (id) => id,
    "charts",
  );
  if (charts.length === 0 || charts.length > MAX_REPORT_CHARTS)
    throw new ReportProblem("charts");
  return {
    format: oneOf(given.format, formats, "format"),
    handoff: oneOf(given.handoff, handoffs, "handoff"),
    charts,
  };
}
