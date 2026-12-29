import type {
  WebhookLog,
  WebhookLogDetail,
  WebhookLogQuery,
  WebhookLogRow,
  WebhookTry,
} from "@hum/session";
import type { Pool } from "pg";
import { decodeCursor, encodeCursor } from "./notification-inbox.ts";
import { POSSIBLE_DISPATCH } from "./webhook-delivery.ts";

/**
 * Every delivery the log has, with its `result`: 30 days, made by this install.
 * What a webhook's row counts comes from here too, so it fits the list it opens.
 */
export const loggedDeliveries = (now: string) => `
 SELECT d.*,CASE WHEN d.state='waiting' THEN 'retry' ELSE d.state END AS result
 FROM webhook_delivery d LEFT JOIN webhook_event s ON s.event_id=d.event_id
 WHERE d.created_at > ${now}::timestamptz - interval '720 hours'
   AND coalesce(s.epoch,d.test_epoch)=(SELECT id FROM sync_epoch)`;

/**
 * Whether delivery `d` was skipped since webhook `w` went off. While `w` is on
 * there is no such time, so each one skipped counts.
 */
export const SKIPPED_SINCE_OFF = `(d.result='skipped'
 AND (w.off_since IS NULL OR w.deleted_at IS NOT NULL OR d.created_at >= w.off_since))`;

// Only the record reference and event times cross the log boundary.
export async function webhookLog(
  pool: Pool,
  site: string,
  now: Date,
  query: WebhookLogQuery,
  id?: string,
): Promise<WebhookLog> {
  const cursor = query.before ? decodeCursor(query.before) : null;
  const limit = query.limit ?? 50;
  const { rows } = await pool.query<{
    delivery: WebhookLogRow | null;
    total: number;
    skipped_count: number;
    off_since: Date | null;
    cursor_at: string | null;
  }>(
    `
 WITH available AS (
 SELECT d.*,${POSSIBLE_DISPATCH} AS possible_dispatch,w.name,w.deleted_at IS NOT NULL AS removed
 FROM (${loggedDeliveries("$2")}) d JOIN webhook w ON w.id=d.webhook_id
 WHERE w.site_id=$1
   AND ($3::uuid IS NULL OR w.id=$3)
   AND ($4::uuid IS NULL OR d.id=$4)
   AND (NOT $9 OR ${SKIPPED_SINCE_OFF})
 ), page AS (
 SELECT * FROM available WHERE ($5::text[] IS NULL OR result=ANY($5))
 AND ($6::timestamptz IS NULL OR (created_at,id)<($6,$7::uuid))
 ORDER BY created_at DESC,id DESC LIMIT $8
 ), totals AS (
 SELECT count(*) FILTER (WHERE $5::text[] IS NULL OR result=ANY($5))::int total,
 count(*) FILTER (WHERE result='skipped')::int skipped_count FROM available
 )
 SELECT totals.*,
 (SELECT off_since FROM webhook WHERE $9 AND id=$3 AND site_id=$1 AND deleted_at IS NULL) AS off_since,
 to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
 CASE WHEN p.id IS NOT NULL THEN jsonb_build_object(
 'id',p.id,'webhook_id',p.webhook_id,'name',p.name,'removed',p.removed,
 'event',coalesce(e.kind,'test'),'record_id',e.record_id,'record_table',e.record_table,
 'created_at',p.created_at,'made_at',e.made_at,'reached_at',coalesce(e.created_at,p.created_at),
 'result',p.result,'skipped',CASE WHEN p.skipped='off' AND p.stopped_by='paused' THEN 'paused' ELSE p.skipped END,
 'attempts',p.attempts,'next_try',p.due_at,'outcome',t.outcome,'status',t.status,'refusal',t.refusal)
 || CASE WHEN p.attempts=0 AND p.possible_dispatch
         THEN '{"possible_dispatch":true}'::jsonb ELSE '{}'::jsonb END
 END AS delivery FROM totals LEFT JOIN page p ON true
 LEFT JOIN hum_event e ON e.id=p.event_id
 LEFT JOIN webhook_try t ON t.delivery_id=p.id AND t.attempt=p.attempts
 ORDER BY p.created_at DESC,p.id DESC`,
    [
      site,
      now,
      query.webhook_id,
      id,
      query.result,
      cursor?.at,
      cursor?.id,
      limit + 1,
      query.skipped_since_off ?? false,
    ],
  );
  const deliveries = rows.flatMap((r) => (r.delivery ? [r.delivery] : []));
  const last = rows[limit - 1];
  return {
    deliveries: deliveries.slice(0, limit),
    total: rows[0]?.total ?? 0,
    skipped_count: rows[0]?.skipped_count ?? 0,
    off_since: rows[0]?.off_since?.toISOString() ?? null,
    next:
      deliveries.length > limit && last?.delivery && last.cursor_at
        ? encodeCursor(last.cursor_at, last.delivery.id)
        : null,
  };
}

export async function webhookLogDetail(
  pool: Pool,
  site: string,
  now: Date,
  id: string,
): Promise<WebhookLogDetail | null> {
  const [delivery] = (await webhookLog(pool, site, now, {}, id)).deliveries;
  if (!delivery) return null;
  const { rows } = await pool.query<Omit<WebhookTry, "at"> & { at: Date }>(
    `SELECT t.tried_at AS at,t.outcome,t.status,t.refusal,t.manual,p.name AS by_name
 FROM webhook_try t LEFT JOIN person p ON t.person_id=p.id
 WHERE t.delivery_id=$1 ORDER BY t.attempt`,
    [id],
  );
  return {
    delivery,
    tries: rows.map((r) => ({ ...r, at: r.at.toISOString() })),
  };
}
