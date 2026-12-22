import {
  type BacklogOrder,
  backlogAssetText,
  backlogLocationText,
} from "./backlog.ts";
import { labourEstimate } from "./labour-estimate.ts";
import { byBacklogOrder } from "./planner-week.ts";
import { workOrderStatuses } from "./work-order-lifecycle.ts";

export const backlogColumns = [
  "priority",
  "status",
  "labour",
  "asset",
  "location",
  "assignee",
] as const;
export type BacklogColumn = (typeof backlogColumns)[number];

export const backlogSortFields = ["workOrder", ...backlogColumns] as const;
export const backlogSortDirections = ["asc", "desc"] as const;

export interface BacklogSort {
  readonly field: (typeof backlogSortFields)[number];
  readonly direction: (typeof backlogSortDirections)[number];
}

type SortKey = string | number | null;

const keyOf: Record<BacklogSort["field"], (order: BacklogOrder) => SortKey> = {
  workOrder: ({ code, id }) => code ?? id,
  priority: ({ priority }) => priority,
  status: ({ status }) => workOrderStatuses.indexOf(status),
  labour: (order) => {
    const estimate = labourEstimate(order);
    return estimate.kind === "missing" ? null : estimate.hundredths;
  },
  asset: ({ asset }) => asset && backlogAssetText(asset),
  location: ({ locations }) => backlogLocationText(locations) || null,
  assignee: ({ assigned }) =>
    assigned.map((person) => person.name).join(", ") || null,
};

function compareKeys(a: SortKey, b: SortKey, sign: 1 | -1): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return (
    sign *
    (typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b)))
  );
}

/** A missing value comes last either way; equal rows keep Planner's order. */
export function sortBacklog(
  orders: readonly BacklogOrder[],
  { field, direction }: BacklogSort,
): BacklogOrder[] {
  const sign = direction === "asc" ? 1 : -1;
  return orders
    .map((order) => ({ order, key: keyOf[field](order) }))
    .sort(
      (a, b) =>
        compareKeys(a.key, b.key, sign) || byBacklogOrder(a.order, b.order),
    )
    .map(({ order }) => order);
}
