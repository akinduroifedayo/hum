import { t } from "@hum/i18n/web";
import {
  type BacklogView,
  backlogCopy,
  type PmComplianceViewSettings,
  REPORT_MEASURES,
  type ReportBacklogChart,
  type ReportComplianceChart,
} from "@hum/session";
import type { DeliverableReport } from "./delivery-session.ts";

/** Fixed, so the same screen always asks for the same report. */
const COMPLIANCE_CHART = "7d0f6a52-3c1e-4b8a-9f64-1a2b3c4d5e01";
const BACKLOG_CHART = "7d0f6a52-3c1e-4b8a-9f64-1a2b3c4d5e02";

const standard = (
  name: string,
  chart: ReportBacklogChart | ReportComplianceChart,
): DeliverableReport => ({
  name,
  source: { kind: "definition", name, definition: { charts: [chart] } },
  run: null,
  saved: null,
});

/**
 * The PM compliance screen's figure and crews, for its dates and filters. Null
 * with a location or plan chosen: a report can't filter by those, and a file
 * of the wider figure would look like the screen's.
 */
export function complianceReport({
  range,
  filters: { asset, crew, location, plan },
}: Pick<
  PmComplianceViewSettings,
  "range" | "filters"
>): DeliverableReport | null {
  if (location !== null || plan !== null) return null;
  return standard(t("web.pm-compliance.title"), {
    id: COMPLIANCE_CHART,
    title: null,
    presentation: "bar",
    group: "crew",
    measure: "pm_compliance",
    filters: { asset, crew },
    dates:
      range.kind === "days"
        ? range
        : { kind: "fixed", from: range.from, to: range.to },
    sort: { field: "date", direction: "desc" },
    columns: REPORT_MEASURES.pm_compliance.columns,
  });
}

/** The Backlog screen's figure as measured, filtered and sorted on it. */
export const backlogScreenReport = ({
  measure,
  filters,
  sort,
  columns,
}: BacklogView): DeliverableReport =>
  standard(backlogCopy.title, {
    id: BACKLOG_CHART,
    title: null,
    presentation: "bar",
    group: "priority",
    measure: measure === "count" ? "backlog_count" : "backlog_hours",
    filters,
    dates: null,
    sort,
    columns,
  });
