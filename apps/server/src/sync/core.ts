import { PERSON_NAME } from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

export const CORE_ADAPTERS = {
  site: defineTableAdapter("site", {
    pull: {
      guest: { where: "x.id = $1" },
      requester: {
        where: "x.id = $1",
        base: `jsonb_build_object('id', x.id, 'code', x.code, 'name', x.name,
        'time_zone', x.time_zone, 'currency', x.currency, 'version', x.version,
        'field_versions', '{}'::jsonb, 'max_file_bytes', x.max_file_bytes,
        'request_sign_in_required', x.request_sign_in_required,
        'request_photo_limit', x.request_photo_limit, 'deleted_at', x.deleted_at)`,
      },
    },
  }),
  // Pull shows each person the conflicts Foundation rule 14 lets them see.
  sync_conflict: defineTableAdapter("sync_conflict", {
    pull: {
      // i18n-ignore: SQL conjunction in the pull filter.
      where: (sql) => ` AND ${sql.reviewPurchaseVisible}`,
      row: (sql) =>
        sql.conflictView(
          `CASE WHEN ${sql.seesDetails} OR x.route = 'review_queue' THEN ${sql.person} ELSE '' END`,
        ),
      // A guest's own late entries on the work orders assigned to them.
      guest: {
        where: `x.site_id = $1 AND x.client_person_id::text = $5::text
      AND x.route = 'review_queue' AND EXISTS (
        SELECT 1 FROM sync_change ch
        WHERE ch.change_id = x.change_id
          AND (CASE WHEN x.table_name IN ('work_order', 'work_order_closeout')
            THEN x.record_id::text
            WHEN x.table_name = 'comment_version' THEN
              (SELECT c.work_order_id::text FROM comment c
               WHERE c.id::text = ch.payload -> 'fields' ->> 'comment_id')
            ELSE ch.payload -> 'fields' ->> 'work_order_id' END)
             IN (SELECT w.id::text FROM work_order w
                 WHERE w.site_id = $1 AND w.assignee_ids ? $5::text))`,
        base: "hum_conflict_view(x, $5::text, false)",
      },
    },
  }),
  // A label print is a physical fact: it applies on arrival, never late (WO rule 18).
  label_print: defineTableAdapter("label_print"),
  work_sub_type: defineTableAdapter("work_sub_type"),
  site_priority_setting: defineTableAdapter("site_priority_setting"),
  site_hold_reasons: defineTableAdapter("site_hold_reasons"),
  site_stop_reasons: defineTableAdapter("site_stop_reasons"),
  site_other_cost_setting: defineTableAdapter("site_other_cost_setting"),
  site_labour_setting: defineTableAdapter("site_labour_setting", {
    pull: {
      row: () => `jsonb_build_object('id', x.id, 'site_id', x.site_id,
                            'version', x.version, 'field_versions', x.field_versions,
                            'deleted_at', x.deleted_at, 'sync_seq', x.sync_seq,
                            'categories', x.categories, 'name_keys', x.name_keys,
                            'labour_cost_open', x.labour_cost_open)`,
    },
  }),
  site_closeout_setting: defineTableAdapter("site_closeout_setting", {
    pull: { guest: { where: "x.site_id = $1" } },
  }),
  site_shift: defineTableAdapter("site_shift"),
  site_crew: defineTableAdapter("site_crew"),
  // A name to pick and show, never an email (#157, #176).
  site_guest: defineTableAdapter("site_guest", {
    pull: {
      row: (_sql, stored) => `${stored} || ${PERSON_NAME}`,
      guest: {
        where: "x.site_id = $1 AND x.person_id::text = $5",
        row: PERSON_NAME,
      },
    },
  }),
  site_member: defineTableAdapter("site_member", {
    pull: {
      // A phone's people to pick and tell: never an outside agent (#571).
      where: () =>
        " AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = x.person_id)",
      row: (_sql, stored) => `${stored} || ${PERSON_NAME}`,
    },
  }),
  planner_week: defineTableAdapter("planner_week"),
  planner_week_baseline: defineTableAdapter("planner_week_baseline"),
  planner_week_change: defineTableAdapter("planner_week_change"),
  planner_week_event: defineTableAdapter("planner_week_event"),
} satisfies Partial<TableAdapterMap>;
