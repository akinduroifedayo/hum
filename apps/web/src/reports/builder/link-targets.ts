import {
  isUnresolvedReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportContent,
  type ReportFilterField,
  type ReportLink,
  reportFilterFields,
  reportLinksFit,
  resolvedReportDefinition,
  type SavedReport,
} from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type { createReportBuilderApi } from "../../report-builder-api.ts";
import { linkChart } from "./builder-edits.ts";

export type LinkTargets =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; reports: readonly SavedReport[] };

/** The other reports this person can open, read once per site. */
export function useLinkTargets(
  site: string,
  report: string | null,
  list: ReturnType<typeof createReportBuilderApi>["list"],
): LinkTargets {
  const [reports, setReports] = useState<SavedReport[] | "failed" | null>(null);
  const turn = useRef(0);
  const load = useCallback(() => {
    turn.current += 1;
    const mine = turn.current;
    setReports(null);
    void list(site).then((answer) => {
      if (mine === turn.current)
        setReports(answer.ok ? answer.value : "failed");
    });
  }, [site, list]);
  useEffect(() => {
    load();
    return () => {
      turn.current += 1;
    };
  }, [load]);
  if (reports === null) return { state: "loading" };
  if (reports === "failed") return { state: "failed", retry: load };
  return {
    state: "ready",
    reports: reports.filter(({ id }) => id !== report),
  };
}

/** The chart's filters a link can carry: the ones that are set. */
export const passableFilters = (chart: ReportChart): ReportFilterField[] => {
  const known: readonly string[] = REPORT_MEASURES[chart.measure].filters;
  const values: Readonly<Record<string, unknown>> = { ...chart.filters };
  return reportFilterFields.filter(
    (field) => known.includes(field) && (values[field] ?? null) !== null,
  );
};

/**
 * Whether the destination has a chart for everything the link would pass.
 * While another chart still needs replacing Hum can't tell, so it says yes and
 * publishing checks again.
 */
export function linkFits(
  content: ReportContent,
  from: string,
  link: Omit<ReportLink, "from">,
  destination: SavedReport,
): boolean {
  if (content.definition.charts.some(isUnresolvedReportChart)) return true;
  const source = resolvedReportDefinition(
    linkChart(content, from, link, () => crypto.randomUUID()).definition,
  );
  if (!source?.pages) return true;
  const only = {
    ...source,
    pages: {
      ...source.pages,
      links: source.pages.links.filter((each) => each.from === from),
    },
  };
  return reportLinksFit(only, link.report, destination.definition);
}
