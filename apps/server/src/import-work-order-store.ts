import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord } from "@hum/db";
import { siteDayBoundary, siteInstantFrom } from "@hum/session";
import type { WorkOrderOutcome } from "./import-work-orders.ts";
import { givenPriority } from "./work-orders.ts";

export type ValidWorkOrder = Extract<WorkOrderOutcome, { result: "valid" }>;

/** The site's priority table or an asset's rating changed since the review. */
export class ImportPriorityChanged extends Error {
  readonly outcome: number;
  constructor(outcome: number) {
    super("work_order_import_priority_changed");
    this.outcome = outcome;
  }
}

/**
 * Writes reviewed work orders into an import's own transaction, and returns
 * their ids in the order given. The caller has made the `import_batch` in this
 * transaction, as the Admin running it, with that batch as the audit source;
 * the database checks each of these and refuses the write otherwise. Any error
 * must roll the whole import back.
 */
export async function writeImportedWorkOrders(
  tx: ActorTx,
  batch: { id: string; site_id: string },
  outcomes: readonly ValidWorkOrder[],
): Promise<string[]> {
  // The settings read below are this site's, so the orders must be too.
  if (outcomes.some(({ order }) => order.site_id !== batch.site_id))
    throw new Error("work_order_import_refused");
  const site = await tx.client.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [batch.site_id],
  );
  const zone = site.rows[0]?.time_zone;
  if (!zone) throw new Error("work_order_import_refused");
  const ids: string[] = [];
  for (const [position, reviewed] of outcomes.entries()) {
    const { source_id, origins, people, order } = reviewed;
    const { created_on, due } = order;
    const given = await givenPriority(
      tx.client,
      batch.site_id,
      order.asset_id,
      order.urgency,
      created_on ? new Date(siteDayBoundary(created_on, zone)) : null,
    );
    if (given.priority !== order.priority)
      throw new ImportPriorityChanged(position);
    const id = randomUUID();
    // First: this row is what lets the work order start Planned or Closed.
    await tx.client.query(
      `INSERT INTO work_order_import (site_id, work_order_id, batch_id, source_id,
         status, created_on, due, started_on, completed_on, closed_on,
         origins, people, history)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        order.site_id,
        id,
        batch.id,
        source_id,
        order.status,
        created_on,
        due,
        order.started_on,
        order.completed_on,
        order.closed_on,
        JSON.stringify(origins),
        JSON.stringify(people.map(({ index: _, ...person }) => person)),
        JSON.stringify(order.history),
      ],
    );
    await createRecord(tx, "work_order", {
      id,
      site_id: order.site_id,
      asset_id: order.asset_id,
      location_id: order.location_id,
      title: order.title,
      description: order.description,
      estimated_hours: order.estimated_hours,
      work_type: order.work_type,
      urgency: order.urgency,
      // Spelled out, so the guard on starting work (#1455) can read it.
      status:
        order.status === "approved"
          ? "approved"
          : order.status === "planned"
            ? "planned"
            : "closed",
      assignee_ids: JSON.stringify(order.assignee_ids),
      ...given,
      ...(due && { finish_by: siteInstantFrom(due, "23:59", zone) }),
    });
    ids.push(id);
  }
  return ids;
}
