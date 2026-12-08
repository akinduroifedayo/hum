import {
  type CategoryChange,
  type CategoryCorrection,
  parseCategoryCorrection,
  type WorkOrderLabour,
} from "@hum/session";
import type { TimeCategoryFailure } from "./cost-api.ts";
import { costCopy as words } from "./cost-copy.ts";
import { timeCategoryText } from "./cost-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// Correcting a time category on Time (#416; Labour and other cost rule 8).
// Time reads the work order's labour without its money (rule 7): a Supervisor
// corrects whether or not they may see labour cost.

/** One time entry as Time shows it: no rate, cost or currency. */
export interface TimeEntryRow {
  timeId: string;
  /** The cost row the correction replaces. */
  costId: string;
  personName: string;
  duration: string;
  categoryKey: string;
  /** `Overtime × 1.5`. */
  category: string;
  /** Oldest first; the original category stays in history. */
  corrections: CategoryChange[];
}

/**
 * Stopped entries with a category. A running timer has no time or cost row
 * yet, and an entry from before categories has nothing to correct, so
 * neither is offered.
 */
export function timeEntryRows(labour: WorkOrderLabour): TimeEntryRow[] {
  return labour.lines.flatMap((line) =>
    line.time_id && line.cost_id && line.ended_at !== null && line.category
      ? [
          {
            timeId: line.time_id,
            costId: line.cost_id,
            personName: line.person_name,
            duration: formatDuration(line.ms),
            categoryKey: line.category.key,
            category: timeCategoryText(line.category),
            corrections: line.corrections,
          },
        ]
      : [],
  );
}

/** The current row for an entry, or null once it is gone or replaced. */
export function currentEntry(
  rows: readonly TimeEntryRow[],
  entry: TimeEntryRow,
): TimeEntryRow | null {
  const now = rows.find((row) => row.timeId === entry.timeId);
  return now && now.costId === entry.costId ? now : null;
}

/** `POST /api/work-order-time/:id/category`, replacing the row the person saw. */
export function categoryCorrection(
  entry: TimeEntryRow,
  category: string,
  reason: string,
): CategoryCorrection | null {
  const input = parseCategoryCorrection({
    category,
    reason,
    replaces: entry.costId,
  });
  return input && !("error" in input) ? input : null;
}

/** Refusals that mean the entry on screen is no longer the one to correct. */
export function refreshesEntry(error: TimeCategoryFailure["error"]): boolean {
  return (
    error === "time_category_changed" ||
    error === "time_category_not_correctable" ||
    error === "time_category_role_refused" ||
    error === "work_order_time_category_invalid" ||
    error === "role_refused" ||
    error === "not_found"
  );
}

export function correctionProblem(error: TimeCategoryFailure["error"]): string {
  switch (error) {
    case "time_category_changed":
      return words.timeChanged;
    case "time_category_unchanged":
      return words.timeUnchanged;
    case "work_order_time_category_invalid":
      return words.categoryInvalid;
    case "time_category_not_correctable":
    case "time_category_role_refused":
    case "role_refused":
    case "not_found":
      return words.timeStopped;
    case "no_connection":
      return words.timeOffline;
    default:
      return words.timeSaveFailed;
  }
}
