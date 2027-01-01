import { parseAssetCommand, parseDowntimeCommand } from "@hum/session";
import { openStopOrder } from "../access.ts";
import { applyDowntimeCommand } from "../asset-downtime.ts";
import { applyAssetCommand } from "../assets.ts";
import { lockPartReservations } from "../part-reservation-store.ts";
import { GUEST_STOP_ASSETS, lockAssets, lockLateChoice } from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

/** A phone drops a record that an undone import kept, as it drops a removed one. */
const UNDONE_IS_REMOVED =
  "jsonb_build_object('deleted_at', coalesce(x.deleted_at, x.undone_at))";

export const ASSET_ADAPTERS = {
  location: defineTableAdapter("location", {
    pull: {
      more: () => ` || ${UNDONE_IS_REMOVED}`,
      guest: {
        row: UNDONE_IS_REMOVED,
        where: `x.site_id = $1 AND (x.id IN (SELECT w.location_id FROM work_order w
      WHERE w.site_id = $1 AND w.assignee_ids ? $5::text)
      OR x.id IN (SELECT a.location_id FROM asset a WHERE a.site_id = $1
        AND a.id IN ${GUEST_STOP_ASSETS}))`,
      },
    },
    review: { late: true },
    inbox: {
      recordSql:
        "(SELECT to_jsonb(l) FROM location l WHERE l.id = c.record_id AND l.site_id = c.site_id)",
      refusalSql: `(
    SELECT jsonb_build_object('code', l.code, 'name', l.name, 'name_message_key', l.name_message_key, 'field_versions', l.field_versions)
    FROM location l WHERE l.id = ch.record_id AND l.site_id = ch.site_id)`,
    },
  }),
  asset: defineTableAdapter("asset", {
    pull: {
      more: () => ` || ${UNDONE_IS_REMOVED}`,
      guest: {
        where: `x.site_id = $1 AND (x.id IN (SELECT w.asset_id FROM work_order w
      WHERE w.site_id = $1 AND w.assignee_ids ? $5::text) OR x.id IN ${GUEST_STOP_ASSETS})`,
        row: `jsonb_build_object('criticality_by', '{}'::jsonb) || ${UNDONE_IS_REMOVED}`,
      },
    },
    push: {
      command: (fields, { seen }) => {
        const command = parseAssetCommand(fields);
        return (
          command && {
            kind: command.kind,
            apply: (tx, person, id, site, at, now) =>
              applyAssetCommand(
                tx,
                person,
                id,
                command,
                site,
                at,
                new Date(now()),
                seen,
              ),
          }
        );
      },
    },
    review: {
      late: true,
      commandShows: ["state", "location_id", "parent_id", "criticality"],
      lockBeforeAccept: async (tx, conflict, sent) => {
        if (await lockLateChoice(tx, conflict, sent)) return;
        await lockAssets(tx, conflict.site_id);
        if (sent.op === "command")
          await lockPartReservations(tx, conflict.site_id);
      },
    },
    inbox: {
      recordSql:
        "(SELECT to_jsonb(a) FROM asset a WHERE a.id = c.record_id AND a.site_id = c.site_id)",
      refusalSql: `(
    SELECT jsonb_build_object('code', a.code, 'name', a.name, 'field_versions', a.field_versions)
    FROM asset a WHERE a.id = ch.record_id AND a.site_id = ch.site_id)`,
    },
  }),
  asset_event: defineTableAdapter("asset_event"),
  asset_downtime: defineTableAdapter("asset_downtime", {
    pull: {
      // A work order this reader can't open is never named, nor when it was
      // linked (#1734).
      more: () => ` || jsonb_build_object('work_order_id', ${openStopOrder("x")},
        'recorded_by_name', (SELECT p.name FROM person p WHERE p.id::text = x.created_by),
        'field_versions', x.field_versions - 'work_order_id')`,
    },
    push: {
      command: (fields) => {
        const command = parseDowntimeCommand(fields);
        return (
          command && {
            kind: command.kind,
            apply: (tx, person, id, site, at) =>
              applyDowntimeCommand(tx, person, id, command, site, at),
          }
        );
      },
    },
    review: {
      late: true,
      commandShows: [
        "stopped_at",
        "restarted_at",
        "planned",
        "start_uncertain",
        "stop_reason",
        "failed",
        "component",
      ],
    },
  }),
  // Flags and their photos show to their raiser and to handlers (#98).
  equipment_flag: defineTableAdapter("equipment_flag", {
    pull: { raisedBy: true },
  }),
  equipment_flag_photo: defineTableAdapter("equipment_flag_photo", {
    pull: { raisedBy: true },
  }),
} satisfies Partial<TableAdapterMap>;
