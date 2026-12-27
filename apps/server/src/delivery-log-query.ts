import { decodeCursor } from "./notification-inbox.ts";
import { UUID_TEXT } from "./notifications.ts";

const PAGE_SIZE = 50;
const outcomes = ["sent", "delivered", "failed", "not_sent"] as const;
export type DeliveryOutcome = (typeof outcomes)[number];
export type DeliveryChannel = "push" | "email";

function isChannel(value: string): value is DeliveryChannel {
  return value === "push" || value === "email";
}

function decodeDeliveryCursor(value: string) {
  const parts = value.split("_");
  const channel = parts.length === 2 ? "push" : parts.pop();
  const cursor = decodeCursor(parts.join("_"));
  return cursor && channel && isChannel(channel)
    ? { ...cursor, channel }
    : null;
}

export function encodeDeliveryCursor(
  at: string,
  id: string,
  channel: DeliveryChannel,
): string {
  return `${at}_${id}_${channel}`;
}

export function parseDeliveryLogQuery(query: Record<string, string>) {
  const before =
    query.before === undefined ? null : decodeDeliveryCursor(query.before);
  const limit = query.limit ?? String(PAGE_SIZE);
  const personId = query.person_id ?? null;
  const recipient = query.recipient ?? null;
  const selected = query.outcome?.split(",") ?? [];
  const channel = query.channel ?? null;
  const reportId = query.report_id ?? null;
  const scheduleId = query.schedule_id ?? null;
  if (
    (query.before !== undefined && !before) ||
    !/^\d{1,2}$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > PAGE_SIZE ||
    (personId !== null && !UUID_TEXT.test(personId)) ||
    (recipient !== null && (recipient !== "outside" || personId !== null)) ||
    selected.some((value) => !outcomes.some((outcome) => outcome === value)) ||
    (channel !== null && !isChannel(channel)) ||
    (reportId !== null && !UUID_TEXT.test(reportId)) ||
    (scheduleId !== null && !UUID_TEXT.test(scheduleId))
  ) {
    return null;
  }
  return {
    before,
    limit: Number(limit),
    personId,
    outside: recipient === "outside",
    outcomes: selected,
    channel,
    reportId,
    scheduleId,
  };
}

// No email a restore brought back is newer than this; null where none was.
// Each Hum's clock may lead the next one's, so an earlier restore's export,
// which only its audit entry still tells, counts as well.
const RESTORED_UNTIL = `(SELECT max(greatest(r.restored_at, r.package_at, (
    SELECT max((a.after_value ->> 'package_at')::timestamptz) FROM audit_entry a
    WHERE a.table_name = 'restore_completion' AND a.id <= r.restored_audit_id
  ))) FROM restore_completion r)`;

// Both sources are bounded to the selected site and retention window before
// the recipient picker, counts, or cursor can see them.
export function deliverySends(pushRows: string): string {
  return `
    SELECT push.id, push.person_id, push.name, push.record_table, push.record_id,
           push.event, push.created_at, push.attempt_count, push.outcome,
           push.failure, push.sealed, push.sealed_key_missing, 'push'::text AS channel, NULL::text AS address,
           NULL::text AS mail_failure, NULL::integer AS failure_code,
           NULL::text AS failure_host, NULL::integer AS failure_port,
           false AS stopped, false AS restored
    FROM (${pushRows}) push
    UNION ALL
    SELECT m.id, m.recipient_person_id, p.name, m.record_table, m.record_id,
           m.event, m.created_at, m.attempt_count, coalesce(m.outcome, 'not_sent'),
           NULL::text, NULL::boolean, NULL::boolean,
           'email',
           CASE WHEN m.recipient_person_id IS NOT NULL THEN m.recipient_address END,
           m.failure_reason, m.failure_code,
           m.failure_host, m.failure_port,
           m.outcome IS NULL,
           -- Hum keeps the queue row of every email it queued itself.
           q.delivery_id IS NULL AND coalesce(m.created_at <= ${RESTORED_UNTIL}, false)
    FROM mail_delivery m
    LEFT JOIN mail_queue q ON q.delivery_id = m.id
    LEFT JOIN person p ON p.id = m.recipient_person_id AND p.organisation_id = $2
    WHERE m.site_id = $1 AND m.created_at > now() - interval '90 days'
      AND (m.outcome IS NOT NULL
           OR (q.delivery_id IS NOT NULL AND q.next_attempt_at IS NULL))
  `;
}

const scheduleId = `CASE WHEN sends.channel = 'email'
  AND sends.event = 'report_schedule' AND sends.record_table = 'report_schedule'
  THEN sends.record_id END`;

// `schedules` holds only reports the reader ($11) may open now. Rows, filters
// and choices all go through it, so a private report reads like a missing one.
export function deliveryPageSql(sends: string): string {
  return `WITH sends AS (${sends}), schedules AS (
    SELECT s.id AS schedule_id, r.id AS report_id, r.name AS report_name,
           s.cadence, s.run_time
    FROM report_schedule s
    JOIN report r ON r.id = s.report_id AND r.site_id = s.site_id
    WHERE s.site_id = $1
      AND EXISTS (SELECT 1 FROM sends WHERE ${scheduleId} = s.id)
      AND hum_reads_site($1, $11::uuid)
      AND hum_report_access(r.id, $11::uuid) IS NOT NULL
  ), matches AS (
    SELECT sends.*, schedules.schedule_id
    FROM sends
    LEFT JOIN schedules ON ${scheduleId} = schedules.schedule_id
    WHERE ($3::uuid IS NULL OR person_id = $3)
      AND (NOT $4::boolean OR (channel = 'email' AND person_id IS NULL))
      AND (cardinality($5::text[]) = 0 OR outcome = ANY($5))
      AND ($6::text IS NULL OR channel = $6)
      AND ($12::uuid IS NULL OR schedules.report_id = $12)
      AND ($13::uuid IS NULL OR schedules.schedule_id = $13)
  ), page AS (
    SELECT * FROM matches
    WHERE ($7::timestamptz IS NULL
           OR (created_at, id, channel) < ($7, $8::uuid, $9::text))
    ORDER BY created_at DESC, id DESC, channel DESC
    LIMIT $10
  )
  SELECT (SELECT count(*)::integer FROM sends) AS total,
         (SELECT count(*)::integer FROM matches) AS matched,
         (EXISTS (SELECT 1 FROM site_mail_setting WHERE site_id = $1)
          OR EXISTS (SELECT 1 FROM sends WHERE channel = 'email')) AS email_available,
         coalesce((
           SELECT jsonb_agg(
             jsonb_build_object(
               'id', schedule_id, 'report_id', report_id,
               'report_name', report_name, 'cadence', cadence, 'time', run_time
             )
             ORDER BY lower(report_name), report_id, schedule_id
           ) FROM schedules
         ), '[]'::jsonb) AS schedules,
         coalesce((
           SELECT jsonb_agg(
             to_jsonb(page) || jsonb_build_object(
               'created_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
             )
             ORDER BY created_at DESC, id DESC, channel DESC
           ) FROM page
         ), '[]'::jsonb) AS rows`;
}

export function deliveryRecipientsSql(sends: string): string {
  return `WITH sends AS (${sends}), people AS (
    SELECT sends.person_id AS id, sends.name, min(sends.address) AS address
    FROM sends
    WHERE sends.person_id IS NOT NULL AND sends.name IS NOT NULL
      AND ($3 = '' OR strpos(lower(sends.name), lower($3)) > 0
           OR strpos(lower(sends.address), lower($3)) > 0
           OR EXISTS (
             SELECT 1 FROM login l
             WHERE l.person_id = sends.person_id AND l.deleted_at IS NULL
               AND strpos(l.email, lower($3)) > 0
           ))
    GROUP BY sends.person_id, sends.name
  ), outside AS (
    SELECT NULL::uuid AS id, NULL::text AS name, NULL::text AS address
    WHERE $3 = '' AND EXISTS (
      SELECT 1 FROM sends WHERE channel = 'email' AND person_id IS NULL
    )
  )
  SELECT *, id IS NULL AS outside
  FROM (SELECT * FROM people UNION ALL SELECT * FROM outside) choices
  ORDER BY id IS NULL, name, id LIMIT $4::integer`;
}
