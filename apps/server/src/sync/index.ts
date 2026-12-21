import { ASSET_ADAPTERS } from "./assets.ts";
import { COMMENT_ADAPTERS } from "./comments.ts";
import { CORE_ADAPTERS } from "./core.ts";
import { PART_ADAPTERS } from "./parts.ts";
import { PM_ADAPTERS } from "./pms.ts";
import { REQUEST_ADAPTERS } from "./requests.ts";
import {
  defineTableAdapter,
  type TableAdapter,
  type TableAdapterMap,
} from "./types.ts";
import { WORK_ORDER_ADAPTERS } from "./work-orders.ts";

export { serialInspectionOrder } from "./parts.ts";
export { lockAssets, UUID_TEXT } from "./shared.ts";
export type {
  InboxRules,
  PullRules,
  PullSql,
  RestrictedPull,
} from "./types.ts";

/** Each synced table's rules, by table. */
export const TABLE_ADAPTERS: TableAdapterMap = {
  ...CORE_ADAPTERS,
  ...ASSET_ADAPTERS,
  ...WORK_ORDER_ADAPTERS,
  ...PART_ADAPTERS,
  ...COMMENT_ADAPTERS,
  ...REQUEST_ADAPTERS,
  ...PM_ADAPTERS,
};

/**
 * Records that wait in the review queue without syncing: a document's
 * Needs update note (#1104), sent online and kept for a Supervisor.
 */
export const REVIEW_ONLY_INBOX_ADAPTERS = {
  document_note: defineTableAdapter("document_note", {
    inbox: {
      recordSql: `(
    SELECT jsonb_build_object('name', ch.payload -> 'fields' ->> 'title', 'version', 0)
    FROM sync_change ch WHERE ch.change_id = c.change_id)`,
      recordWithDetailOnly: true,
      // The note shows as its one field to whoever sees the entry's details.
      view: (row) => ({
        when: `${row}.route = 'review_queue'
                       AND (visible.item ->> 'detail')::boolean`,
        shows: `visible.item || jsonb_build_object(
                     'field', 'note', 'client_value', visible.item -> 'entry_fields',
                     'client_made_at', nullif(visible.item ->> 'client_made_at', ''))`,
      }),
    },
  }),
};

/** Every adapter the Conflict Inbox reads, review-only records first. */
export const INBOX_ADAPTERS: readonly TableAdapter<string>[] = [
  ...Object.values(REVIEW_ONLY_INBOX_ADAPTERS),
  ...Object.values(TABLE_ADAPTERS),
];

/**
 * The adapter for a registry table. A table outside `SYNC_REGISTRY`, as a
 * test registry adds, gets one with every rule closed.
 */
export function adapterFor(table: string): TableAdapter<string> {
  return Object.hasOwn(TABLE_ADAPTERS, table)
    ? TABLE_ADAPTERS[table as keyof TableAdapterMap]
    : defineTableAdapter(table);
}
