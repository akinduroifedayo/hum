import {
  defaultOtherCostCategories,
  mayAddOtherCostOn,
  type OtherCostCategory,
  type OtherCostInput,
  parseOtherCostCategories,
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
// Supervisor's, online only.

const OTHER_COST = "work_order_other_cost";

export function otherCostChoices(store: DeviceStore, siteId: string) {
  const row = store
    .records("site_other_cost_setting")
    .find((r) => r.site_id === siteId && !r.data.deleted_at);
  const setting = row
    ? parseOtherCostCategories({ ...row.data, version: row.version })
    : defaultOtherCostCategories;
  return (setting?.categories ?? []).filter((category) => !category.retired_at);
}

export function otherCostDraftInput(
  description: string,
  amount: string,
  category: string | null,
  choices: readonly OtherCostCategory[],
): OtherCostInput | null {
  if (!category || !choices.some((choice) => choice.key === category))
    return null;
  // Decimal keyboards can send a comma; the shared parser takes decimal text.
  const input = parseOtherCostInput({
    description,
    amount: amount.trim().replace(",", "."),
    category_key: category,
    receipt_media_id: null,
  });
  return input && !("error" in input) ? input : null;
}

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
