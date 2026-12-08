import {
  mayAddOtherCostOn,
  type OtherCostInput,
  parseOtherCostInput,
  type Role,
  type SiteCrew,
  type WorkOrderPlan,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";

// Adding an other cost on the phone with no signal (#416; Labour and other
// cost rule 5). Each line is an add-only create with an id made here, so a
// resend names the same record and Hum applies it once. Corrections are a
// Supervisor's, online only. The screen arrives with slice 4.

const OTHER_COST = "work_order_other_cost";

export type OtherCostOrder = Pick<
  WorkOrderPlan,
  "lead_id" | "assignee_ids" | "crew_id"
> & { id: string; site_id: string; status?: string };

export type AddOtherCost =
  | { ok: true; id: string }
  | { ok: false; problem: "invalid" | "locked" | "not_allowed" };

/**
 * Queues one other cost on a work order: description, amount in the site's
 * currency, a category key from the site's list and an optional receipt
 * photo already queued as `media` on the work order. `now` is when it was
 * spent by this phone's clock.
 */
export function addOtherCost(
  store: DeviceStore,
  order: OtherCostOrder,
  input: Omit<OtherCostInput, "recorded_at">,
  now: string,
  who: {
    id: string;
    roles: readonly Role[];
    crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  },
): AddOtherCost {
  if (order.status === "closed" || order.status === "cancelled")
    return { ok: false, problem: "locked" };
  if (!mayAddOtherCostOn(order, who.id, who.crews, who.roles))
    return { ok: false, problem: "not_allowed" };
  const line = parseOtherCostInput({ ...input, recorded_at: now });
  if (!line || "error" in line) return { ok: false, problem: "invalid" };
  const fields: Record<string, Json> = {
    work_order_id: order.id,
    description: line.description,
    amount: line.amount,
    category_key: line.category_key,
    receipt_media_id: line.receipt_media_id,
    recorded_at: now,
  };
  const { record_id } = store.create(OTHER_COST, order.site_id, fields);
  return { ok: true, id: record_id };
}
