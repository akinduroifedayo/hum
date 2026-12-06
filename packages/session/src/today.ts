import {
  isAssignedTo,
  type SiteCrew,
  siteToday,
  type WorkOrderPlan,
} from "./schedule.ts";
import type { WorkOrder } from "./work-orders.ts";

/**
 * The technician's list for today (#161, story 10; DESIGN.md #145 Day list
 * A): the work in progress on top, then what's up next by priority, then
 * what carried over from before today, then what they finished today.
 */
export const todaySections = [
  "active",
  "up_next",
  "carried_over",
  "done",
] as const;
export type TodaySection = (typeof todaySections)[number];

export type TodayOrder = Pick<
  WorkOrder,
  | "id"
  | "code"
  | "status"
  | "status_since"
  | "priority"
  | "finish_by"
  | "scheduled_day"
> &
  Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;

export interface TodayContext {
  personId: string;
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  /** The site's calendar day now (`siteToday`). */
  today: string;
  timeZone: string;
  /** Work orders the person has logged time on, assigned to them or not. */
  worked: ReadonlySet<string>;
}

/**
 * Where a work order sits on the person's list today, or null when it isn't
 * on it. Theirs is work they lead, are another technician on or their crew
 * holds (WO rule 8), or have logged time on (on-the-spot work has no
 * assignment, WO rule 4).
 */
export function todaySection(
  order: TodayOrder,
  ctx: TodayContext,
): TodaySection | null {
  if (
    !isAssignedTo(order, ctx.personId, ctx.crews) &&
    !ctx.worked.has(order.id)
  )
    return null;
  switch (order.status) {
    case "in_progress":
      return "active";
    case "complete":
    case "closed":
      return siteToday(new Date(order.status_since), ctx.timeZone) === ctx.today
        ? "done"
        : null;
    case "cancelled":
      return null;
    default:
      if (order.scheduled_day === ctx.today) return "up_next";
      return order.status === "on_hold" ? "carried_over" : null;
  }
}

const NO_CODE = "￿";

/** Priority, then the earliest finish by, then the code; no code yet goes last. */
export function byTodayOrder(a: TodayOrder, b: TodayOrder): number {
  return (
    a.priority - b.priority ||
    a.finish_by.localeCompare(b.finish_by) ||
    (a.code ?? NO_CODE).localeCompare(b.code ?? NO_CODE) ||
    a.id.localeCompare(b.id)
  );
}

/** Done shows the latest finished first. */
function byFinishedLatest(a: TodayOrder, b: TodayOrder): number {
  return b.status_since.localeCompare(a.status_since) || byTodayOrder(a, b);
}

export function todayLists<W extends TodayOrder>(
  orders: readonly W[],
  ctx: TodayContext,
): Record<TodaySection, W[]> {
  const lists: Record<TodaySection, W[]> = {
    active: [],
    up_next: [],
    carried_over: [],
    done: [],
  };
  for (const order of orders) {
    const section = todaySection(order, ctx);
    if (section) lists[section].push(order);
  }
  lists.active.sort(byTodayOrder);
  lists.up_next.sort(byTodayOrder);
  lists.carried_over.sort(byTodayOrder);
  lists.done.sort(byFinishedLatest);
  return lists;
}
