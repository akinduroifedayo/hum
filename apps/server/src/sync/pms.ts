import { applyPmSkip, parsePmSkip } from "../pms.ts";
import {
  createdForWorkOrder,
  GUEST_ASSIGNED,
  GUEST_STOP_ASSETS,
  idField,
  recordWorkOrder,
} from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

export const PM_ADAPTERS = {
  pm: defineTableAdapter("pm", {
    push: {
      command: (fields) => {
        const command = parsePmSkip(fields);
        return (
          command && {
            kind: command.kind,
            apply: (tx, person, id, site, at, now) =>
              applyPmSkip(tx, person, id, site, command, at, now),
          }
        );
      },
    },
    review: {
      late: true,
      commandShows: ["cycle_index", "next_due_on", "next_due_reading"],
    },
  }),
  pm_cycle_outcome: defineTableAdapter("pm_cycle_outcome"),
  meter: defineTableAdapter("meter", {
    pull: {
      guest: {
        where: `x.site_id=$1 AND (EXISTS (SELECT 1 FROM work_order w WHERE w.site_id=$1 AND w.asset_id=x.asset_id AND w.work_type='preventive' AND w.assignee_ids ? $5::text)
      OR x.asset_id IN ${GUEST_STOP_ASSETS})`,
      },
    },
  }),
  meter_reading: defineTableAdapter("meter_reading", {
    pull: {
      // A phone from before #1472 drops a reading whose source it doesn't
      // know, so it gets the nearest one it does; a later one reads
      // `stored_source` first. The program's name comes with it: a phone
      // doesn't get an agent's or integration's membership.
      more: () =>
        ` || CASE WHEN x.source = 'api' THEN jsonb_build_object('source', 'sensor', 'stored_source', 'api',
          'program_name', (SELECT p.name FROM person p WHERE p.id::text = x.created_by)) ELSE '{}'::jsonb END`,
      guest: {
        where: `x.site_id=$1 AND x.created_by=$5::text AND x.work_order_id IN ${GUEST_ASSIGNED}`,
      },
    },
    access: {
      // A reading on a meter of the PM work order's asset or one of its stops.
      guestWorkOrder: async (tx, change) => {
        const meter = idField(change, "meter_id"),
          order = idField(change, "work_order_id");
        if (change.op !== "create" || !meter || !order) return null;
        const found = await tx.client.query(
          `SELECT 1 FROM work_order w JOIN meter m ON m.site_id=w.site_id AND (m.asset_id=w.asset_id
           OR m.asset_id IN (SELECT c.asset_id FROM work_order_checkpoint c
             WHERE c.work_order_id=w.id AND c.deleted_at IS NULL))
         WHERE w.id=$1 AND w.site_id=$2 AND m.id=$3 AND w.work_type='preventive' AND w.deleted_at IS NULL AND m.deleted_at IS NULL`,
          [order, change.site_id, meter],
        );
        return found.rowCount ? order : null;
      },
    },
    review: {
      late: true,
      entryWorkOrder: createdForWorkOrder,
      createMayExist: true,
    },
    inbox: {
      recordSql: `(SELECT jsonb_build_object('name', m.name, 'version',0,'field_versions','{}'::jsonb,'id',r.work_order_id,
      'checkpoint', CASE WHEN k.id IS NOT NULL THEN jsonb_build_object('position', k.position, 'name', a.name, 'code', a.code) END)
    FROM meter_reading r JOIN meter m ON m.id=r.meter_id AND m.site_id=r.site_id
    LEFT JOIN work_order_checkpoint k ON k.work_order_id=r.work_order_id AND k.asset_id=m.asset_id AND k.deleted_at IS NULL
    LEFT JOIN asset a ON a.id=k.asset_id
    WHERE r.id=c.record_id AND r.site_id=c.site_id)`,
      workOrderOf: recordWorkOrder,
    },
  }),
  meter_decision: defineTableAdapter("meter_decision", {
    pull: {
      guest: {
        where: `x.site_id=$1 AND EXISTS (SELECT 1 FROM meter_reading r WHERE r.site_id=x.site_id AND r.id=x.reading_id AND r.created_by=$5::text AND r.work_order_id IN ${GUEST_ASSIGNED})`,
      },
    },
  }),
} satisfies Partial<TableAdapterMap>;
