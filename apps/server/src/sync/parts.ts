import type { ActorTx } from "@hum/db";
import type { Change } from "@hum/sync";
import { lockPartReservations } from "../part-reservation-store.ts";
import { parseTransferCommand } from "../part-transfer-input.ts";
import {
  applyTransferCommand,
  lockTransferCommand,
} from "../part-transfers.ts";
import {
  parseSyncedSerialInspection,
  parseSyncedSerialRemoval,
  repairOrderForInspection,
} from "../serial-spare-inspection-store.ts";
import {
  createdForWorkOrder,
  entryWorkOrderSql,
  recordWorkOrder,
} from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

/** The repair work order a serial spare's inspection is judged by. */
export async function serialInspectionOrder(tx: ActorTx, change: Change) {
  const inspection = parseSyncedSerialInspection(
    change.record_id,
    change.fields,
  );
  return inspection
    ? repairOrderForInspection(tx, change.site_id, inspection.cycleId)
    : null;
}

const exactReplay = () => true;

const lockReservations = async (tx: ActorTx, conflict: { site_id: string }) =>
  lockPartReservations(tx, conflict.site_id);

export const PART_ADAPTERS = {
  work_order_part_reservation: defineTableAdapter(
    "work_order_part_reservation",
  ),
  work_order_part_pick: defineTableAdapter("work_order_part_pick"),
  part_movement: defineTableAdapter("part_movement", {
    pull: {
      more: () =>
        " || jsonb_build_object('amount', x.amount::text, 'unit_cost', x.unit_cost::text, 'variance', x.variance::text, 'receipt_unit_cost', x.receipt_unit_cost::text)",
    },
    push: { exactReplay },
    review: { createMayExist: true },
    inbox: {
      recordSql: `(
    SELECT to_jsonb(m) || jsonb_build_object('code', p.code, 'name', p.name,
      'state', w.status, 'asset_retired', a.state = 'retired', 'work_order_code', w.code,
      'amount', m.amount::text)
    FROM part_movement m JOIN part p ON p.id = m.part_id
    LEFT JOIN work_order w ON w.id = m.work_order_id
    LEFT JOIN asset a ON a.id = m.asset_id
    WHERE m.id = c.record_id AND m.site_id = c.site_id)`,
      detailFields: [
        "amount",
        "currency",
        "issue_id",
        "pending",
        "quantity",
        "work_order_code",
      ],
      workOrderOf: (record) =>
        typeof record.work_order_id === "string" ? record.work_order_id : null,
    },
  }),
  part_bin_count: defineTableAdapter("part_bin_count", {
    push: { exactReplay },
    inbox: {
      recordSql: `(
    SELECT jsonb_build_object('id', b.id, 'code', p.code, 'name', p.name || ' · ' || sb.name,
      'version', 0, 'field_versions', '{}'::jsonb)
    FROM sync_change ch
    JOIN part_bin b ON b.id::text = coalesce(
      ch.payload -> 'fields' ->> 'bin', ch.payload -> 'fields' ->> 'part_bin_id'
    ) AND b.site_id = c.site_id
    JOIN part p ON p.id = b.part_id
    JOIN storeroom_bin sb ON sb.id = b.bin_id
    WHERE ch.change_id = c.change_id AND b.deleted_at IS NULL
  )`,
      // A held count's cost variance at the average it was judged on, in the
      // currency saved with it (DESIGN.md, Discrepancy approval).
      view: (row) => ({
        when: `${row}.late_reason = 'count_discrepancy'
                       AND (visible.item ->> 'detail')::boolean`,
        shows: `visible.item || coalesce((
                     SELECT jsonb_build_object('cost_variance', jsonb_build_object(
                       'amount', round(-(judged.payload -> 'fields' ->> 'proposed_adjustment')::numeric
                                       * (judged.response ->> 'average')::numeric, 4)::text,
                       'currency', judged.response ->> 'currency'))
                     FROM sync_change judged
                     WHERE judged.change_id = ${row}.change_id
                       AND judged.response ->> 'average' IS NOT NULL
                       AND judged.response ->> 'currency' IS NOT NULL), '{}'::jsonb)`,
      }),
    },
  }),
  serial_spare_repair_cycle: defineTableAdapter("serial_spare_repair_cycle", {
    push: { exactReplay },
    review: {
      late: true,
      entryWorkOrder: (change) =>
        change.op === "create"
          ? (parseSyncedSerialRemoval(change.fields)?.orderId ?? null)
          : null,
      lockBeforeAccept: lockReservations,
    },
    inbox: {
      recordSql: entryWorkOrderSql("repair_work_order_id"),
      workOrderOf: recordWorkOrder,
    },
  }),
  serial_spare_action: defineTableAdapter("serial_spare_action", {
    push: { exactReplay },
    review: {
      late: true,
      entryWorkOrder: createdForWorkOrder,
      reviewOrder: serialInspectionOrder,
      lockBeforeAccept: lockReservations,
    },
    inbox: {
      recordSql: `(
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title,
      'state', w.status, 'asset_retired', a.state = 'retired',
      'version', coalesce(ins.version, 0), 'field_versions', coalesce(ins.field_versions, '{}'::jsonb),
      'outcome', ins.outcome)
    FROM sync_change ch
    JOIN serial_spare_repair_cycle rc ON rc.site_id = c.site_id
      AND rc.id::text = lower(ch.payload -> 'fields' ->> 'cycle_id')
    JOIN work_order w ON w.id = rc.repair_work_order_id AND w.site_id = rc.site_id
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    LEFT JOIN serial_spare_action ins ON ins.id = c.record_id AND ins.site_id = c.site_id
    WHERE ch.change_id = c.change_id AND ch.site_id = c.site_id)`,
      workOrderOf: recordWorkOrder,
    },
  }),
  part_site_cost: defineTableAdapter("part_site_cost"),
  part_bin: defineTableAdapter("part_bin"),
  part_transfer_site: defineTableAdapter("part_transfer_site", {
    push: {
      command: (fields, { changeId }) => {
        const command = parseTransferCommand(fields);
        return (
          command && {
            kind: command.kind,
            apply: (tx, _person, id, site, at, now) =>
              applyTransferCommand(
                tx,
                site,
                id,
                changeId,
                command,
                at,
                now(),
                true,
              ),
          }
        );
      },
      exactReplay,
    },
    review: {
      late: true,
      commandShows: ["snapshot"],
      lockBeforeAccept: async (tx, _conflict, sent) => {
        const transfer = parseTransferCommand(sent.fields);
        if (transfer)
          await lockTransferCommand(
            tx,
            sent.site_id,
            sent.record_id,
            sent.change_id,
            transfer,
            true,
          );
      },
    },
  }),
} satisfies Partial<TableAdapterMap>;
