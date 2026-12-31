import type { BacklogFilters, WorkOrderStatus } from "@hum/session";
import { unfinishedStatuses } from "@hum/session/work-movement";
import type { WorkNowKind } from "@hum/session/work-report-words";
import type { QueueScope } from "../../work-orders-model.ts";

/** Work orders opened on exactly the ones a figure counted. */
export interface WorkNowQueue {
  statuses: readonly WorkOrderStatus[];
  late: boolean;
  priorities: readonly number[];
  scope: QueueScope | null;
}

const STATUSES: Record<
  Exclude<WorkNowKind, "backlog">,
  readonly WorkOrderStatus[]
> = {
  unfinished: unfinishedStatuses,
  // Late work is unfinished work past its finish time, as Hum counts it.
  overdue: unfinishedStatuses,
  on_hold: ["on_hold"],
  awaiting_sign_off: ["complete"],
};

/** What `Right now` opens in Work orders, under the report's own filters. */
export function workNowQueue(
  what: Exclude<WorkNowKind, "backlog">,
  { asset, location, assignee, priority }: BacklogFilters,
): WorkNowQueue {
  return {
    statuses: STATUSES[what],
    late: what === "overdue",
    priorities: priority === null ? [] : [Number(priority)],
    scope:
      asset === null && location === null && assignee === null
        ? null
        : { asset, location, assignee },
  };
}
