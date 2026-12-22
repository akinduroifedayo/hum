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
  if (
    (query.before !== undefined && !before) ||
    !/^\d{1,2}$/.test(limit) ||
    Number(limit) < 1 ||
    Number(limit) > PAGE_SIZE ||
    (personId !== null && !UUID_TEXT.test(personId)) ||
    (recipient !== null && (recipient !== "outside" || personId !== null)) ||
    selected.some((value) => !outcomes.some((outcome) => outcome === value)) ||
    (channel !== null && !isChannel(channel))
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
  };
}

// Both sources are bounded to the selected site and retention window before
// the recipient picker, counts, or cursor can see them.
export function deliverySends(pushRows: string): string {
  return `
    SELECT push.id, push.person_id, push.name, push.record_table, push.record_id,
           push.event, push.created_at, push.attempt_count, push.outcome,
           push.failure, push.sealed, push.sealed_key_missing, 'push'::text AS channel, NULL::text AS address,
           NULL::text AS mail_failure, NULL::integer AS failure_code,
           NULL::text AS failure_host, NULL::integer AS failure_port,
           false AS stopped
    FROM (${pushRows}) push
    UNION ALL
    SELECT m.id, m.recipient_person_id, p.name, m.record_table, m.record_id,
           m.event, m.created_at, m.attempt_count, coalesce(m.outcome, 'not_sent'),
           NULL::text, NULL::boolean, NULL::boolean,
           'email',
           CASE WHEN m.recipient_person_id IS NOT NULL THEN m.recipient_address END,
           m.failure_reason, m.failure_code,
           m.failure_host, m.failure_port,
           m.outcome IS NULL
    FROM mail_delivery m
    LEFT JOIN mail_queue q ON q.delivery_id = m.id
    LEFT JOIN person p ON p.id = m.recipient_person_id AND p.organisation_id = $2
    WHERE m.site_id = $1 AND m.created_at > now() - interval '90 days'
      AND (m.outcome IS NOT NULL
           OR (q.delivery_id IS NOT NULL AND q.next_attempt_at IS NULL))
  `;
}

export function deliveryPageSql(sends: string): string {
  return `WITH sends AS (${sends}), matches AS (
    SELECT * FROM sends
    WHERE ($3::uuid IS NULL OR person_id = $3)
      AND (NOT $4::boolean OR (channel = 'email' AND person_id IS NULL))
      AND (cardinality($5::text[]) = 0 OR outcome = ANY($5))
      AND ($6::text IS NULL OR channel = $6)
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
  ORDER BY id IS NULL, name, id LIMIT 50`;
}
