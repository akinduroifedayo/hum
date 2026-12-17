import type { Readiness } from "@hum/session";
import type {
  AllocatedPartReservation,
  PartReservationAllocation,
} from "./part-reservations.ts";
import { countsFrom } from "./stock-counts.ts";
import {
  effectiveWorkOrderReadiness,
  type PartsKitFacts,
} from "./work-order-readiness.ts";

interface WorkOrderKitInput {
  readonly readiness: Readiness;
  readonly kit: Omit<PartsKitFacts, "stock">;
  /** All stock reservation lines for this work order outside the affected bin. */
  readonly other_stock: PartsKitFacts["stock"];
}

/** Project the bin balance and every affected work order from a post-change allocation. */
export function partReservationEffects(
  allocation: PartReservationAllocation,
  onOrder: number,
  workOrders: ReadonlyMap<string, WorkOrderKitInput>,
) {
  const byWorkOrder = new Map<string, AllocatedPartReservation[]>();
  for (const row of allocation.reservations) {
    const rows = byWorkOrder.get(row.work_order_id);
    if (rows) rows.push(row);
    else byWorkOrder.set(row.work_order_id, [row]);
  }

  const readiness = new Map<string, Readiness>();
  for (const [id, stock] of byWorkOrder) {
    const workOrder = workOrders.get(id);
    if (!workOrder) throw new RangeError("missing reservation work order");
    readiness.set(
      id,
      effectiveWorkOrderReadiness(workOrder.readiness, {
        parts: {
          ...workOrder.kit,
          stock: [...stock, ...workOrder.other_stock],
        },
      }),
    );
  }
  return {
    counts: countsFrom(allocation.on_hand, allocation.reserved, onOrder),
    readiness,
  };
}
