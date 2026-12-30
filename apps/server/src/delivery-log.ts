import { recordText } from "@hum/i18n/session";
import {
  isNotificationKind,
  type NotificationKind,
  parseReportCadence,
  type ReportCadence,
  type WordsBy,
} from "@hum/session";
import type { Pool } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { wordsOfOrders } from "./agent-fields.ts";
import { APPROVAL_KINDS } from "./approval-notices.ts";
import {
  type DeliveryOutcome,
  deliveryPageSql,
  deliveryRecipientsSql,
  deliverySends,
  encodeDeliveryCursor,
  parseDeliveryLogQuery,
} from "./delivery-log-query.ts";
import type { DueMail } from "./mail-dispatch.ts";
import { canRead } from "./notifications.ts";
import type { PushFailure } from "./push.ts";

type Recipient = { id: string; name: string };
type RecipientChoice =
  | Recipient
  | { id: string; name: string; address: string }
  | { outside: true };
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
  title_by?: WordsBy;
  target: { kind: RecordKind; id: string } | null;
};

export interface DeliverySend {
  id: string;
  created_at: string;
  outcome: DeliveryOutcome;
  attempt_count: number | null;
  record: DeliveryRecord | null;
}

export interface PushDeliveryEntry extends DeliverySend {
  channel: "push";
  event: NotificationKind | null;
  recipient: Recipient;
  outcome: Exclude<DeliveryOutcome, "not_sent">;
  failure: PushFailure | null;
  sealed: boolean;
  sealed_key_missing: boolean | null;
}

export interface EmailDeliveryEntry extends DeliverySend {
  channel: "email";
  event: DueMail["event"] | null;
  recipient: { id: string | null; name: string | null; address: string | null };
  /** Hum's check before the first attempt stopped it, not the mail service being off. */
  stopped: boolean;
  /** A restore from a full export brought it back, so Hum never sends it again. */
  restored: boolean;
  /** One of the page's `schedules`; null when the reader can't open its report. */
  schedule_id: string | null;
  failure: {
    reason: string;
    code: number | null;
    server: string | null;
  } | null;
}

/** A report schedule with emails in the log, for a report the reader can open. */
export interface DeliverySchedule {
  id: string;
  report_id: string;
  report_name: string;
  cadence: ReportCadence;
  time: string;
}

type DeliveryEntry = PushDeliveryEntry | EmailDeliveryEntry;
export interface DeliveryLogPage<
  Entry extends DeliverySend = PushDeliveryEntry,
> {
  entries: Entry[];
  total: number;
  matched: number;
  next: string | null;
  email_available: boolean;
  /** Whatever the filters, so they can offer every choice. */
  schedules: DeliverySchedule[];
}

interface SendRow {
  id: string;
  created_at: string;
  person_id: string | null;
  name: string | null;
  event: string | null;
  record_table: string | null;
  record_id: string | null;
  attempt_count: number | null;
}

interface PushRow extends SendRow {
  channel: "push";
  person_id: string;
  name: string;
  outcome: PushDeliveryEntry["outcome"];
  failure: PushFailure | null;
  sealed: boolean;
  sealed_key_missing: boolean | null;
}

interface EmailRow extends SendRow {
  channel: "email";
  outcome: DeliveryOutcome;
  address: string | null;
  mail_failure: string | null;
  failure_code: number | null;
  failure_host: string | null;
  failure_port: number | null;
  stopped: boolean;
  restored: boolean;
  schedule_id: string | null;
}

// Match the notification's actual site (null means no proven sending site).
// Devices share a logical attempt round, so take the highest count per fanout.
const pushRows = `
  SELECT n.id, n.person_id, p.name, n.record_table, n.record_id,
         coalesce(counts.event_kind, CASE WHEN n.update_count = 1 THEN n.kind END) AS event,
         counts.created_at, counts.attempt_count,
         CASE WHEN best.fetched_at IS NOT NULL THEN 'delivered'
              ELSE best.outcome END AS outcome,
         CASE WHEN best.fetched_at IS NULL AND best.outcome = 'failed'
              THEN best.failure END AS failure,
         best.sealed, best.sealed_key_missing
  FROM notification n
  JOIN person p ON p.id = n.person_id AND p.organisation_id = n.organisation_id
  JOIN LATERAL (
    SELECT min(fanout.created_at) AS created_at,
           (array_agg(fanout.event_kind ORDER BY fanout.created_at, fanout.first_wake_id))[1] AS event_kind,
           CASE WHEN bool_and(fanout.attempt_id IS NOT NULL)
                THEN sum(fanout.sends)::integer END AS attempt_count
    FROM (
      SELECT w.attempt_id, min(w.created_at) AS created_at,
             (array_agg(w.id ORDER BY w.created_at, w.id))[1] AS first_wake_id,
             (array_agg(w.event_kind ORDER BY w.created_at, w.id))[1] AS event_kind,
             max(coalesce(w.send_count, 1)) AS sends
      FROM push_wake w
      WHERE w.notification_id = n.id AND w.person_id = n.person_id
      GROUP BY w.attempt_id
    ) fanout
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

const sends = deliverySends(pushRows);
// Approvals are people's to read: a key's log, its totals and its recipients
// leave their sends out.
const keySends = `SELECT * FROM (${sends}) every
  WHERE event IS NULL
    OR event NOT IN (${APPROVAL_KINDS.map((kind) => `'${kind}'`).join(", ")})`;
const forPeople = {
  page: deliveryPageSql(sends),
  recipients: deliveryRecipientsSql(sends),
};
const forKeys = {
  page: deliveryPageSql(keySends),
  recipients: deliveryRecipientsSql(keySends),
};

function mailFailure(row: EmailRow): EmailDeliveryEntry["failure"] {
  if (row.outcome !== "failed" || !row.mail_failure) return null;
  const host = row.failure_host;
  return {
    reason: row.mail_failure,
    code: row.failure_code,
    server:
      host && row.failure_port !== null
        ? `${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${row.failure_port}`
        : null,
  };
}

export function createDeliveryLogService({ pool }: { pool: Pool }) {
  async function authorise(
    personId: string,
    siteId: string,
  ): Promise<
    | {
        organisation_id: string;
        canOpenRequest: boolean;
        sql: typeof forPeople;
      }
    | LogError
  > {
    const found = await pool.query<{
      organisation_id: string;
      agent: boolean;
    }>(
      `SELECT s.organisation_id, hum_is_agent($1::uuid::text) AS agent FROM site s
       WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [personId, siteId],
    );
    const site = found.rows[0];
    if (!site) return { error: "not_found" };
    const held = await rolesAt(pool, personId, siteId);
    return mayDo(held, "setNotificationDefaults")
      ? {
          organisation_id: site.organisation_id,
          canOpenRequest: mayDo(held, "triageRequests"),
          sql: site.agent ? forKeys : forPeople,
        }
      : { error: "forbidden" };
  }

  async function recordFor(
    personId: string,
    siteId: string,
    { record_table: table, record_id: id }: SendRow,
    canOpenRequest: boolean,
  ): Promise<DeliveryRecord | null> {
    if (!table || !id || !Object.hasOwn(recordTitles, table)) return null;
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
              r.deleted_at IS NULL ${kind === "asset" ? "AND r.undone_at IS NULL" : ""} AS live
       FROM ${kind} r WHERE r.id = $1 AND r.site_id = $2`,
      [id, siteId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const readable = row.live && (await canRead(pool, personId, kind, id));
    // A document or flag can have record-specific permissions.
    if (
      !readable &&
      (row.live || kind === "document" || kind === "equipment_flag")
    )
      return null;
    const title_by =
      kind === "work_order" && row.title
        ? (await wordsOfOrders(pool, [id])).title(id, row.title)
        : undefined;
    return {
      kind,
      code: row.code,
      title: recordText(row.title_key, row.title),
      ...(title_by && { title_by }),
      target:
        readable && (kind !== "request" || canOpenRequest)
          ? { kind, id }
          : null,
    };
  }

  return {
    async list(
      personId: string,
      siteId: string,
      raw: Record<string, string>,
      /** A key's page size (#1456); a person's is in `raw`. */
      size?: number,
    ): Promise<DeliveryLogPage<DeliveryEntry> | LogError> {
      const site = await authorise(personId, siteId);
      if ("error" in site) return site;
      const query = parseDeliveryLogQuery(raw);
      if (!query) return { error: "bad_request" };
      const limit = size ?? query.limit;
      const result = await pool.query<{
        total: number;
        matched: number;
        rows: (PushRow | EmailRow)[];
        email_available: boolean;
        schedules: (Omit<DeliverySchedule, "cadence"> & { cadence: unknown })[];
      }>(site.sql.page, [
        siteId,
        site.organisation_id,
        query.personId,
        query.outside,
        query.outcomes,
        query.channel,
        query.before?.at ?? null,
        query.before?.id ?? null,
        query.before?.channel ?? null,
        limit + 1,
        personId,
        query.reportId,
        query.scheduleId,
      ]);
      const {
        total = 0,
        matched = 0,
        rows = [],
        email_available = false,
        schedules = [],
      } = result.rows[0] ?? {};
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      const entries = await Promise.all(
        page.map(async (row): Promise<DeliveryEntry> => {
          const event = isNotificationKind(row.event) ? row.event : null;
          const send = {
            id: row.id,
            created_at: row.created_at,
            record: await recordFor(personId, siteId, row, site.canOpenRequest),
            attempt_count: row.attempt_count,
          };
          if (row.channel === "email") {
            return {
              ...send,
              channel: "email",
              event:
                row.event === "invite" ||
                row.event === "password_reset" ||
                row.event === "report_schedule" ||
                row.event === "full_export"
                  ? row.event
                  : event,
              recipient: {
                id: row.person_id,
                name: row.name,
                address: row.address,
              },
              outcome: row.outcome,
              failure: mailFailure(row),
              stopped: row.stopped,
              restored: row.restored,
              schedule_id: row.schedule_id,
            };
          }
          return {
            ...send,
            channel: "push",
            event,
            recipient: { id: row.person_id, name: row.name },
            outcome: row.outcome,
            failure: row.failure,
            sealed: row.sealed || row.sealed_key_missing === true,
            sealed_key_missing: row.sealed_key_missing,
          };
        }),
      );
      return {
        entries,
        total,
        matched,
        email_available,
        schedules: schedules.map((schedule) => ({
          ...schedule,
          cadence: parseReportCadence(schedule.cadence),
        })),
        next:
          rows.length > limit && last
            ? encodeDeliveryCursor(last.created_at, last.id, last.channel)
            : null,
      };
    },

    async recipients(
      personId: string,
      siteId: string,
      search: string,
      /** The most to offer; null for all, which a key reads in pages (#1456). */
      most: number | null = 50,
    ): Promise<{ recipients: RecipientChoice[] } | LogError> {
      const site = await authorise(personId, siteId);
      if ("error" in site) return site;
      const term = search.trim();
      if (term.length > 254 || term.includes("\0"))
        return { error: "bad_request" };
      const list = await pool.query<{
        id: string | null;
        name: string | null;
        address: string | null;
        outside: boolean;
      }>(site.sql.recipients, [siteId, site.organisation_id, term, most]);
      return {
        recipients: list.rows.flatMap(
          ({ id, name, address, outside }): RecipientChoice[] => {
            if (outside) return [{ outside: true }];
            if (id === null || name === null) return [];
            return address !== null ? [{ id, name, address }] : [{ id, name }];
          },
        ),
      };
    },
  };
}

export type DeliveryLogService = ReturnType<typeof createDeliveryLogService>;
