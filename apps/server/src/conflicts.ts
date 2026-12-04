import type { Pool } from "pg";
import { type HeldRoles, mayDo, rolesAt } from "./access.ts";
import type { Identity } from "./auth.ts";

export function conflictVisibility(
  held: HeldRoles,
): "everyone" | "own" | "marker" {
  if (mayDo(held, "settleAnyConflict")) return "everyone";
  return mayDo(held, "settleOwnConflict") ? "own" : "marker";
}

/** A conflict row as `hum_conflict_view` projects it, with the record as it is now. */
export interface InboxConflict {
  row: Record<string, unknown>;
  record: {
    code: string | null;
    name: string | null;
    value: unknown;
    /** The field's version now: what a choice sends as `seen`. */
    field_version: number;
  } | null;
}

/** This browser's choice that reached Hum after someone settled first. */
export interface SettledFirst {
  row: Record<string, unknown>;
  record: { code: string | null; name: string | null } | null;
  change_id: string;
  fields: Record<string, unknown>;
  made_at: string;
  made_offline: boolean;
  received_at: string;
}

interface InboxRefusal {
  change_id: string;
  site_id: string;
  table_name: "asset" | "location";
  record_id: string;
  op: "create" | "update" | "command";
  fields: Record<string, unknown>;
  reason: string;
  received_at: string;
  record: {
    code: string;
    name: string;
    field_versions: Record<string, number>;
  } | null;
}

export interface ConflictsView {
  /** Every open conflict at the site: details only where Foundation rule 14 allows. */
  open: InboxConflict[];
  refused: InboxRefusal[];
  settled_first: SettledFirst[];
  may_settle_own: boolean;
  sees_all: boolean;
}

export interface ConflictsService {
  list(
    who: Identity,
    siteId: string,
  ): Promise<ConflictsView | { error: "not_found" }>;
}

const RECORD_SQL = `CASE c.table_name
  WHEN 'asset' THEN (SELECT to_jsonb(a) FROM asset a WHERE a.id = c.record_id)
  WHEN 'location' THEN (SELECT to_jsonb(l) FROM location l WHERE l.id = c.record_id)
END`;

const REFUSAL_RECORD_SQL = `CASE ch.table_name
  WHEN 'asset' THEN (
    SELECT jsonb_build_object('code', a.code, 'name', a.name, 'field_versions', a.field_versions)
    FROM asset a WHERE a.id = ch.record_id AND a.site_id = ch.site_id)
  WHEN 'location' THEN (
    SELECT jsonb_build_object('code', l.code, 'name', l.name, 'field_versions', l.field_versions)
    FROM location l WHERE l.id = ch.record_id AND l.site_id = ch.site_id)
END`;

/**
 * The web's Conflict Inbox reads (#76). Choices go through
 * `POST /api/sync/push`, the phone's path, so both apply them the same way.
 */
export function createConflictsService({
  pool,
}: {
  pool: Pool;
}): ConflictsService {
  return {
    async list(who, siteId) {
      const held = await rolesAt(pool, who.person_id, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      const visibility = conflictVisibility(held);
      const seesAll = visibility === "everyone";
      const viewer = visibility === "marker" ? "" : who.person_id;
      const open = await pool.query<{
        row: Record<string, unknown>;
        record: Record<string, unknown> | null;
        field: string;
      }>(
        `SELECT hum_conflict_view(c, $2, $3) AS row, ${RECORD_SQL} AS record, c.field
         FROM sync_conflict c
         WHERE c.site_id = $1 AND c.status = 'open'
         ORDER BY c.created_at, c.id`,
        [siteId, viewer, seesAll],
      );
      const late = await pool.query<{
        row: Record<string, unknown>;
        record: Record<string, unknown> | null;
        change_id: string;
        fields: Record<string, unknown>;
        made_at: string;
        made_offline: boolean | null;
        received_at: Date;
      }>(
        `SELECT hum_conflict_view(c, $2, $3) AS row, ${RECORD_SQL} AS record, ch.change_id,
                ch.payload -> 'fields' AS fields, ch.payload ->> 'made_at' AS made_at,
                (ch.payload ->> 'made_offline')::boolean AS made_offline,
                ch.created_at AS received_at
         FROM sync_change ch
         JOIN sync_conflict c ON c.id = ch.record_id
         WHERE c.site_id = $1 AND ch.person_id = $2 AND ch.device_id = $4
           AND ch.table_name = 'sync_conflict' AND ch.outcome = 'refused'
           AND ch.response ->> 'reason' = 'settled_first'
           AND NOT EXISTS (
             SELECT 1 FROM sync_change d
             WHERE d.person_id = $2 AND d.outcome = 'applied'
               AND hum_refusal_target(d) = ch.change_id)
         ORDER BY ch.created_at`,
        [siteId, viewer, seesAll, who.device_id],
      );
      const refused = await pool.query<
        Omit<InboxRefusal, "received_at"> & { received_at: Date }
      >(
        `SELECT ch.change_id, ch.site_id, ch.table_name, ch.record_id, ch.payload ->> 'op' AS op,
                ch.payload -> 'fields' AS fields, ch.response ->> 'reason' AS reason,
                ch.created_at AS received_at, ${REFUSAL_RECORD_SQL} AS record
         FROM sync_change ch
         WHERE ch.site_id = $1 AND ch.person_id = $2 AND ch.outcome = 'refused'
           AND ch.table_name IN ('asset', 'location')
           AND ch.payload ->> 'op' IN ('create', 'update', 'command')
           AND ch.response ->> 'reason' <> 'not_a_member'
           AND ch.response ->> 'detail' IS DISTINCT FROM 'not_resendable'
           AND NOT EXISTS (
             SELECT 1 FROM sync_change action
             WHERE action.site_id = ch.site_id AND action.person_id = ch.person_id
               AND action.table_name = ch.table_name AND action.record_id = ch.record_id
               AND hum_refusal_target(action) = ch.change_id)
         ORDER BY ch.created_at, ch.change_id`,
        [siteId, viewer],
      );
      return {
        open: open.rows.map(({ row, record, field }) => ({
          row,
          record: record && {
            code: typeof record.code === "string" ? record.code : null,
            name: typeof record.name === "string" ? record.name : null,
            value: record[field] ?? null,
            field_version: Number(
              (record.field_versions as Record<string, number> | undefined)?.[
                field
              ] ?? 0,
            ),
          },
        })),
        refused: refused.rows.map((row) => ({
          ...row,
          received_at: row.received_at.toISOString(),
        })),
        settled_first: late.rows.map((r) => ({
          row: r.row,
          record: r.record && {
            code: typeof r.record.code === "string" ? r.record.code : null,
            name: typeof r.record.name === "string" ? r.record.name : null,
          },
          change_id: r.change_id,
          fields: r.fields,
          made_at: r.made_at,
          made_offline: r.made_offline === true,
          received_at: r.received_at.toISOString(),
        })),
        may_settle_own: visibility !== "marker",
        sees_all: seesAll,
      };
    },
  };
}
