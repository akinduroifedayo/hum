import type { Backlog, PmComplianceFilters } from "@hum/session";
import type { PmComplianceRange } from "../pm-compliance/model.ts";
import type { ComplianceStore, Slot } from "../pm-compliance/store.ts";
import type { CostStore } from "../reports/cost-store.ts";
import type { ReaderState } from "../reports/custom-report-store.ts";

/** What Reports holds, and which page of it is on top. */
export interface ReportsInFront {
  /** Null anywhere but Reports and the reports opened from it or Home. */
  page: "overview" | "backlog" | "compliance" | "custom" | "cost" | null;
  /** Something else is over that page. */
  covered: boolean;
  /** Hum refused the overview. */
  gone: boolean;
  /** Backlog's figures, which the overview is drawn from too. */
  backlog: Slot<Backlog> | null;
  compliance: {
    store: Pick<ComplianceStore, "summary">;
    /** Null until the open report has said which range it shows. */
    range: PmComplianceRange | null;
    filters: PmComplianceFilters;
  } | null;
  custom: ReaderState | undefined;
  cost?: Pick<CostStore, "state"> | null;
}

export interface ReportOpening {
  key: string;
  /** Null for one of Hum's own reports. */
  report: string | null;
}

const holds = (slot: Slot<unknown> | null): boolean =>
  slot !== null && slot.saved !== null && slot.status !== "gone";

/**
 * The report a person has in front of them, once its figures are there: the
 * phone's `reportOnScreen` (apps/web/src/report-opened.ts), so the first week's
 * report step is done for the same reason on both.
 */
export function reportInFront({
  page,
  covered,
  gone,
  backlog,
  compliance,
  custom,
  cost = null,
}: ReportsInFront): ReportOpening | null {
  if (page === null || covered) return null;
  if (page === "custom")
    return custom?.kind === "open" &&
      !custom.unchecked &&
      !custom.running &&
      custom.results !== null
      ? { key: `custom:${custom.report.id}`, report: custom.report.id }
      : null;
  const ready = {
    overview: () => !gone && holds(backlog),
    backlog: () => holds(backlog),
    cost: () => cost !== null && cost.state().shown !== null,
    compliance: () =>
      compliance !== null &&
      compliance.range !== null &&
      holds(compliance.store.summary(compliance.range, compliance.filters)),
  }[page]();
  return ready ? { key: page, report: null } : null;
}
