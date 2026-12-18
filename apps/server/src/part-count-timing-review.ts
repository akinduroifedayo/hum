import { type ActorTx, createRecord } from "@hum/db";
import { emitEvent } from "./events.ts";

export async function queueCountTimingReview(
  tx: ActorTx,
  site: string,
  device: string,
  count: { id: string; bin: string; quantity: string; madeAt: Date },
  movement: { id: string; quantity: string; madeAt: Date },
) {
  const changeId = `count-timing:${count.id}:${movement.id}`;
  const receivedAt = new Date();
  const payload = {
    change_id: changeId,
    table: "part_bin_count",
    op: "create",
    record_id: count.id,
    site_id: site,
    made_offline: true,
    made_at: movement.madeAt.toISOString(),
    fields: {
      bin: count.bin,
      counted_quantity: count.quantity,
      counted_at: count.madeAt.toISOString(),
      movement_quantity: movement.quantity,
    },
  };
  const inserted = await tx.client.query(
    `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
       table_name, record_id, outcome, response, payload)
     VALUES ($1, $2, $3, $4, 'part_bin_count', $5, 'late', '{}'::jsonb, $6::jsonb)
     ON CONFLICT (change_id) DO NOTHING`,
    [changeId, site, device, tx.actor, count.id, JSON.stringify(payload)],
  );
  if (!inserted.rowCount) return;
  const queued = await createRecord(tx, "sync_conflict", {
    site_id: site,
    table_name: "part_bin_count",
    record_id: count.id,
    client_person_id: tx.actor,
    client_device_id: device,
    change_id: changeId,
    route: "review_queue",
    late_reason: "count_timing",
    late_at: receivedAt,
  });
  await emitEvent(tx, {
    kind: "review_entry_waiting",
    siteId: site,
    recordId: queued.id,
  });
}
