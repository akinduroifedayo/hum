import { recordText } from "@hum/i18n/session";
import { isNotificationKind, type NotificationKind } from "@hum/session";
import type { Pool } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { decodeCursor, encodeCursor } from "./notification-inbox.ts";
import { canRead, UUID_TEXT } from "./notifications.ts";
import type { PushFailure } from "./push.ts";

const PAGE_SIZE = 50;
const outcomes = ["sent", "delivered", "failed", "not_sent"] as const;
type Outcome = (typeof outcomes)[number];
type Recipient = { id: string; name: string };
type LogError = { error: "bad_request" | "not_found" | "forbidden" };

const recordTitles = {
  work_order: "r.title",
  asset: "r.name",
  document: "r.title",
  equipment_flag: "r.name",
  request: `coalesce(
    (SELECT name FROM asset WHERE id = r.asset_id AND site_id = r.site_id),
    (SELECT name FROM location WHERE id = r.location_id AND site_id = r.site_id)
  )`,
} as const;
type RecordKind = keyof typeof recordTitles;

type DeliveryRecord = {
  kind: RecordKind;
  code: string | null;
  title: string | null;
  target: { kind: RecordKind; id: string } | null;
};

export interface DeliverySend {
  id: string;
  created_at: string;
  outcome: Outcome;
  attempt_count: number | null;
  record: DeliveryRecord | null;
}

export interface PushDeliveryEntry extends DeliverySend {
  channel: "push";
  event: NotificationKind | null;
  recipient: Recipient;
  outcome: Exclude<Outcome, "not_sent">;
  failure: PushFailure | null;
  sealed: boolean;
  sealed_key_missing: boolean | null;
}

// The SMTP lane can supply its own entry variant through the same page contract.
export interface DeliveryLogPage<
  Entry extends DeliverySend = PushDeliveryEntry,
> {
  entries: Entry[];
  total: number;
  matched: number;
  next: string | null;
}

interface PushRow {
  id: string;
  created_at: string;
  person_id: string;
  name: string;
  event: string;
  record_table: string;
  record_id: string;
  outcome: PushDeliveryEntry["outcome"];
  attempt_count: number | null;
  failure: PushFailure | null;
  sealed: boolean;
  sealed_key_missing: boolean | null;
}

// Match the notification's actual site (null means no proven sending site).
// Start time and attempts belong to the logical send even after a repeat.
const pushRows = `
  SELECT n.id, n.person_id, p.name, n.kind, n.record_table, n.record_id,
         counts.created_at, counts.attempt_count,
         CASE WHEN best.fetched_at IS NOT NULL THEN 'delivered'
              ELSE best.outcome END AS outcome,
         CASE WHEN best.fetched_at IS NULL AND best.outcome = 'failed'
              THEN best.failure END AS failure,
         best.sealed, best.sealed_key_missing
  FROM notification n
  JOIN person p ON p.id = n.person_id AND p.organisation_id = n.organisation_id
  JOIN LATERAL (
    SELECT min(w.created_at) AS created_at,
           CASE WHEN bool_and(w.attempt_id IS NOT NULL)
                THEN count(DISTINCT w.attempt_id)::integer END AS attempt_count
    FROM push_wake w
    WHERE w.notification_id = n.id AND w.person_id = n.person_id
  ) counts ON counts.created_at > now() - interval '90 days'
  JOIN LATERAL (
    SELECT w.outcome, w.failure, w.sealed, w.sealed_key_missing, w.fetched_at
    FROM push_wake w
    WHERE w.notification_id = n.id AND w.person_id = n.person_id
      AND (w.outcome IS NOT NULL OR w.fetched_at IS NOT NULL)
    ORDER BY CASE WHEN w.fetched_at IS NOT NULL AND w.sealed_key_missing IS NOT TRUE THEN 0
                  WHEN w.fetched_at IS NOT NULL THEN 1
                  WHEN w.outcome = 'sent' THEN 2 ELSE 3 END,
             w.created_at DESC, w.id DESC
    LIMIT 1
  ) best ON true
  WHERE n.site_id = $1 AND n.organisation_id = $2
`;

function parseQuery(query: Record<string, string>) {
  const before = query.before === undefined ? null : decodeCursor(query.before);
  const limit = query.limit ?? String(PAGE_SIZE);
  const personId = query.person_id ?? null;
  const selected = query.outcome?.split(",") ?? [];
  const channel = query.channel ?? null;
  if (
    (query.before !== undefined && !before) ||
    !/^\d{1,2}$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > PAGE_SIZE ||
    (personId !== null && !UUID_TEXT.test(personId)) ||
    selected.some((value) => !outcomes.some((outcome) => outcome === value)) ||
    (channel !== null && channel !== "push" && channel !== "email")
  )
    return null;
  return {
    before,
    limit: Number(limit),
    personId,
    outcomes: selected as Outcome[],
    channel,
  };
}

export function createDeliveryLogService({ pool }: { pool: Pool }) {
  async function authorise(
    personId: string,
    siteId: string,
  ): Promise<{ organisation_id: string } | LogError> {
    const found = await pool.query<{ organisation_id: string }>(
      `SELECT s.organisation_id FROM site s
       WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [personId, siteId],
    );
    const site = found.rows[0];
    if (!site) return { error: "not_found" };
    const held = await rolesAt(pool, personId, siteId);
    return mayDo(held, "setNotificationDefaults")
      ? site
      : { error: "forbidden" };
  }

  async function recordFor(
    personId: string,
    siteId: string,
    { record_table: table, record_id: id }: PushRow,
  ): Promise<DeliveryRecord | null> {
    if (!Object.hasOwn(recordTitles, table)) return null;
    const kind = table as RecordKind;
    const result = await pool.query<{
      code: string | null;
      title: string | null;
      title_key: string | null;
      live: boolean;
    }>(
      `SELECT ${kind === "work_order" || kind === "asset" ? "r.code" : "NULL"} AS code,
              ${recordTitles[kind]} AS title,
              ${kind === "document" ? "r.title_message_key" : "NULL"} AS title_key,
              r.deleted_at IS NULL AS live
       FROM ${kind} r WHERE r.id = $1 AND r.site_id = $2`,
      [id, siteId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const open = row.live && (await canRead(pool, personId, kind, id));
    // A document or flag can have record-specific permissions.
    if (!open && (row.live || kind === "document" || kind === "equipment_flag"))
      return null;
    return {
      kind,
      code: row.code,
      title: recordText(row.title_key, row.title),
      target: open ? { kind, id } : null,
    };
  }

  return {
    async list(
      personId: string,
      siteId: string,
      raw: Record<string, string>,
    ): Promise<DeliveryLogPage | LogError> {
      const site = await authorise(personId, siteId);
      if ("error" in site) return site;
      const query = parseQuery(raw);
      if (!query) return { error: "bad_request" };
      const result = await pool.query<{
        total: number;
        matched: number;
        rows: PushRow[];
      }>(
        `WITH sends AS (${pushRows}), matches AS (
           SELECT * FROM sends
           WHERE ($3::uuid IS NULL OR person_id = $3)
             AND (cardinality($4::text[]) = 0 OR outcome = ANY($4))
             AND ($5::text IS NULL OR $5 = 'push')
         ), page AS (
           SELECT * FROM matches
           WHERE ($6::timestamptz IS NULL OR (created_at, id) < ($6, $7::uuid))
           ORDER BY created_at DESC, id DESC
           LIMIT $8
         ), details AS (
           SELECT page.id, page.person_id, page.name, page.record_table, page.record_id,
                  page.outcome, page.failure, page.attempt_count, page.sealed, page.sealed_key_missing,
                  coalesce(first_event.kind, page.kind) AS event,
                  to_char(page.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM page
           LEFT JOIN LATERAL (
             SELECT e.kind FROM notification_item i JOIN hum_event e ON e.id = i.event_id
             WHERE i.notification_id = page.id AND i.person_id = page.person_id
               AND e.site_id = $1 AND e.organisation_id = $2
             ORDER BY e.created_at, i.created_at, i.id
             LIMIT 1
           ) first_event ON true
         )
         SELECT (SELECT count(*)::integer FROM sends) AS total,
                (SELECT count(*)::integer FROM matches) AS matched,
                coalesce((
                  SELECT jsonb_agg(details ORDER BY created_at DESC, id DESC) FROM details
                ), '[]'::jsonb) AS rows`,
        [
          siteId,
          site.organisation_id,
          query.personId,
          query.outcomes,
          query.channel,
          query.before?.at ?? null,
          query.before?.id ?? null,
          query.limit + 1,
        ],
      );
      const { total = 0, matched = 0, rows = [] } = result.rows[0] ?? {};
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        entries: await Promise.all(
          page.map(
            async (row): Promise<PushDeliveryEntry> => ({
              id: row.id,
              created_at: row.created_at,
              channel: "push",
              event: isNotificationKind(row.event) ? row.event : null,
              recipient: { id: row.person_id, name: row.name },
              record: await recordFor(personId, siteId, row),
              outcome: row.outcome,
              failure: row.failure,
              attempt_count: row.attempt_count,
              sealed: row.sealed || row.sealed_key_missing === true,
              sealed_key_missing: row.sealed_key_missing,
            }),
          ),
        ),
        total,
        matched,
        next:
          rows.length > query.limit && last
            ? encodeCursor(last.created_at, last.id)
            : null,
      };
    },

    async recipients(
      personId: string,
      siteId: string,
      search: string,
    ): Promise<{ recipients: Recipient[] } | LogError> {
      const site = await authorise(personId, siteId);
      if ("error" in site) return site;
      const term = search.trim();
      if (term.length > 254 || term.includes("\0"))
        return { error: "bad_request" };
      const list = await pool.query<Recipient>(
        `WITH sends AS (${pushRows})
         SELECT DISTINCT sends.person_id AS id, sends.name
         FROM sends
         LEFT JOIN login l ON l.person_id = sends.person_id AND l.deleted_at IS NULL
         WHERE strpos(lower(sends.name), lower($3)) > 0
            OR strpos(l.email, lower($3)) > 0 OR $3 = ''
         ORDER BY sends.name, id LIMIT 50`,
        [siteId, site.organisation_id, term],
      );
      return { recipients: list.rows };
    },
  };
}

export type DeliveryLogService = ReturnType<typeof createDeliveryLogService>;
