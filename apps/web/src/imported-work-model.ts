import { t } from "@hum/i18n/web";
import {
  dayWithYear,
  type ImportedLineField,
  type ImportedPeopleField,
  importedLineFields,
  importedPeopleFields,
  isLocked,
  oldClosedDay,
  sitePhotoTime,
  type WorkOrder,
  type WorkOrderDetail,
} from "@hum/session";

/**
 * Work an import brought in (#1489), in words. Every day here is the one its
 * file gave. What the file lacked is left out or said to be missing: the time
 * Hum got the work never stands in for it.
 */

type Dated = Pick<WorkOrder, "imported" | "status_since">;

/** When work closed or was cancelled: `written` for Hum's own moment, else the old system's day. */
export function closedText(
  order: Dated,
  timeZone: string,
  written: (at: string, timeZone: string) => string = sitePhotoTime,
): string {
  const day = oldClosedDay(order);
  if (day === undefined) return written(order.status_since, timeZone);
  if (day !== null) return dayWithYear(day);
  const completed = order.imported?.completed_on;
  return completed
    ? t("web.pms.happenedCompleted", { date: dayWithYear(completed) })
    : t("web.imported.noClosedDay");
}

/** When it was raised: Hum's own moment, else the old system's day. */
export function raisedText(
  order: Pick<WorkOrder, "imported" | "created_at">,
  timeZone: string,
  written: (at: string, timeZone: string) => string,
): string {
  if (!order.imported) return written(order.created_at, timeZone);
  return order.imported.created_on
    ? dayWithYear(order.imported.created_on)
    : t("web.imported.notInFile");
}

/** Whether `finish_by` still says something. For finished imported work, only the file's due day does. */
export const hasFinish = (
  order: Pick<WorkOrder, "imported" | "status">,
): boolean => !order.imported || !isLocked(order.status);

/** When it was to finish: Hum's own moment, else the day the file gave finished work. */
export function finishText(
  order: Pick<WorkOrder, "imported" | "status" | "finish_by">,
  timeZone: string,
  written: (at: string, timeZone: string) => string,
): string {
  if (hasFinish(order)) return written(order.finish_by, timeZone);
  const due = order.imported?.due;
  return due ? dayWithYear(due) : t("web.imported.notInFile");
}

const PEOPLE: Record<ImportedPeopleField, () => string> = {
  assigned_to: () => t("web.imported.assignedTo"),
  completed_by: () => t("web.imported.completedBy"),
  primary_user: () => t("web.imported.primaryUser"),
  contractors: () => t("web.imported.contractors"),
};

const LINE: Record<ImportedLineField, () => string> = {
  problem: () => t("web.imported.problem"),
  cause: () => t("web.imported.cause"),
  remedy: () => t("web.imported.remedy"),
  time_taken: () => t("web.imported.timeTaken"),
  parts_used: () => t("web.imported.partsUsed"),
};

export interface ImportedRow {
  label: string;
  value: string;
}

export interface ImportedView {
  /** Its old number, days and people. */
  rows: ImportedRow[];
  /** Its lines, each with a title when there are several. */
  lines: { title: string | null; rows: ImportedRow[] }[];
}

/** The old record on the work order's page, or null for work made in Hum. */
export function importedView(
  detail: Pick<WorkOrderDetail, "work_order" | "imported_history">,
): ImportedView | null {
  const old = detail.work_order.imported;
  if (!old) return null;
  const { people = [], lines = [] } = detail.imported_history ?? {};
  const day = (value: string | null) => value && dayWithYear(value);
  const given = (rows: { label: string; value: string | null }[]) =>
    rows.filter((row): row is ImportedRow => row.value !== null);
  return {
    rows: given([
      { label: t("web.imported.number"), value: old.source_id },
      { label: t("web.imported.created"), value: day(old.created_on) },
      { label: t("web.imported.due"), value: day(old.due) },
      { label: t("web.imported.started"), value: day(old.started_on) },
      { label: t("web.imported.completed"), value: day(old.completed_on) },
      {
        label: t("web.imported.closed"),
        value:
          day(old.closed_on) ??
          (oldClosedDay(detail.work_order) === null
            ? t("web.imported.notInFile")
            : null),
      },
      ...importedPeopleFields.map((field) => ({
        label: PEOPLE[field](),
        value:
          people
            .filter((person) => person.field === field)
            .map((person) => person.name)
            .join(", ") || null,
      })),
    ]),
    lines: lines.map((line, i) => ({
      title:
        lines.length > 1
          ? t("web.imported.line", { number: i + 1, count: lines.length })
          : null,
      rows: given(
        importedLineFields.map((field) => ({
          label: LINE[field](),
          value: line[field],
        })),
      ),
    })),
  };
}
