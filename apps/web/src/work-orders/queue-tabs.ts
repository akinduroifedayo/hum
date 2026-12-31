import type { QueueFilters, WorkOrderView } from "../work-orders-model.ts";

export type QueueTab = "open" | "waiting" | "progress" | "closed";

export function queueTab(
  shown: WorkOrderView,
  filters: QueueFilters,
): QueueTab {
  if (shown === "closed") return "closed";
  if (filters.notReady) return "waiting";
  return filters.statuses.length === 1 && filters.statuses[0] === "in_progress"
    ? "progress"
    : "open";
}

export function tabFilters(tab: QueueTab, filters: QueueFilters): QueueFilters {
  return {
    ...filters,
    statuses: tab === "progress" ? ["in_progress"] : [],
    notReady: tab === "waiting",
    late: false,
    scope: null,
  };
}

/** Whether the person narrowed the list beyond the tab they are on. */
export function filtersBeyondTab(
  shown: WorkOrderView,
  filters: QueueFilters,
  priorities: readonly number[],
): boolean {
  const tab = queueTab(shown, filters);
  return (
    priorities.length > 0 ||
    filters.mine ||
    filters.unplanned ||
    !!filters.late ||
    !!filters.scope ||
    (tab !== "progress" && filters.statuses.length > 0)
  );
}
