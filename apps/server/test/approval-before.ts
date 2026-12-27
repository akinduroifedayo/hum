import { createRecord, type RecordFields, updateRecord } from "@hum/db";
import { holdWorkFromBefore } from "../src/approval-upgrade.ts";
import {
  h,
  id,
  line,
  press,
  schedule,
  site,
  writeAs,
} from "./approval-harness.ts";

/** Work as a Hum from before approvals left it: saved by the same writes, with nobody asked (#1481). */

export async function madeBefore(
  estimated_cost: number | null,
  over: Record<string, unknown> = {},
  by = id("Planner"),
): Promise<string> {
  const { id: order } = await writeAs(by, (tx) =>
    createRecord<RecordFields>(tx, "work_order", {
      site_id: site,
      asset_id: press,
      location_id: line,
      title: "Made before the upgrade",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
      work_type: "corrective",
      urgency: "normal",
      ...over,
    }),
  );
  if (estimated_cost !== null) await costBefore(order, estimated_cost);
  return order;
}
export const costBefore = (order: string, estimated_cost: number | null) =>
  writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "work_order", order, { estimated_cost }),
  );
/** The same, scheduled for the Technician. */
export async function jobBefore(
  estimated_cost: number | null,
  over: Record<string, unknown> = {},
): Promise<string> {
  const order = await madeBefore(estimated_cost, over);
  await schedule(order);
  return order;
}

/** What a server does before it listens. */
export const upgrade = () => holdWorkFromBefore(h.appPool);
