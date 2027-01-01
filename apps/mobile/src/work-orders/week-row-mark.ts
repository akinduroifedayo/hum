import type { WorkOrder } from "@hum/session";
import { approvalStateOf } from "./approval.ts";
import type { RowState } from "./list.ts";

export type WeekRowMark =
  | "break-in"
  | "approval"
  | "not-ready"
  | "conflict"
  | "reading"
  | null;

/**
 * The one mark a row of the week carries (#1704). The first that applies wins:
 * break-in, an approval that stops the start, not ready, a conflict, the PM's
 * reading, then an approval that stops nothing. The row's label says them all.
 */
export function weekRowMark({
  breakIn,
  approval,
  ready,
  conflict,
  status,
}: {
  breakIn: boolean;
  approval: RowState | null;
  ready: boolean;
  conflict: string | undefined;
  /** What the PM's reading says, if it has one. */
  status: string | null | undefined;
}): WeekRowMark {
  if (breakIn) return "break-in";
  if (approval?.tone === "amber") return "approval";
  if (!ready) return "not-ready";
  if (conflict) return "conflict";
  if (status) return "reading";
  return approval ? "approval" : null;
}

/** A PM's dates stay as plain facts beside another mark; its verdict doesn't. */
export function readingBeside<
  T extends {
    status: string | null;
    reason: string | null;
    noForecast: boolean;
  },
>(mark: WeekRowMark, lines: T): T {
  if (mark === "reading") return lines;
  return {
    ...lines,
    status: null,
    reason: lines.noForecast ? null : lines.reason,
  };
}

/** The approval of PMs placed together that stops one of them from starting. */
export function stoppedApprovalOf(
  orders: readonly WorkOrder[],
): RowState | null {
  for (const order of orders) {
    const state = approvalStateOf(order);
    if (state?.tone === "amber") return state;
  }
  return null;
}
