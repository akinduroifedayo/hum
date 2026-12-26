import type { ReportView } from "./reports/ReportViews.tsx";

interface OpenedReport {
  id: string;
  /** Its figures are on the screen, not only its name. */
  ready: boolean;
}

/** What the Reports page holds. */
export interface ReportsScreen {
  /** What is open over Hum's own reports, or null for those. */
  page: "report" | "run" | "snapshot" | "builder" | null;
  view: ReportView;
  loaded: Readonly<Record<ReportView, boolean>>;
  report: OpenedReport | null;
  run: OpenedReport | null;
  snapshot: OpenedReport | null;
}

export interface ReportOpening {
  key: string;
  /** The saved report, or which of Hum's own. */
  report: string | { own: ReportView };
}

/**
 * The report a person has in front of them, once it has loaded. Given only
 * while Reports is the page, so a Home pin, Ask Hum, an export or a report
 * still preparing behind another page is never one.
 */
export function reportOnScreen(
  screen: ReportsScreen | null,
): ReportOpening | null {
  if (!screen || screen.page === "builder") return null;
  if (screen.page === null)
    return screen.loaded[screen.view]
      ? { key: screen.view, report: { own: screen.view } }
      : null;
  const opened = screen[screen.page];
  return opened?.ready
    ? { key: `${screen.page}:${opened.id}`, report: opened.id }
    : null;
}

/** Tells each opening once, however often the report is read while it is open. */
export function createReportOpenings(
  tell: (report: ReportOpening["report"]) => void,
) {
  let last: string | null = null;
  return {
    show(opening: ReportOpening | null) {
      if (!opening || opening.key === last) return;
      last = opening.key;
      tell(opening.report);
    },
    /** The report library records its own openings. */
    recorded(report: string) {
      last = `report:${report}`;
    },
    /** The person left Reports, so the next one is a new opening. */
    left() {
      last = null;
    },
  };
}
