import { withActor } from "@hum/db";
import type { NotificationKind } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { MailSendFailure } from "./mail-setup.ts";
import type { MailSettings } from "./mail-setup-input.ts";
import { sealMailPayload } from "./mail-setup-secret.ts";

type Db = Pool | PoolClient;
type MailRecord = { table: string; id: string };

/** A queued message. `html` is optional: payloads queued before it still send as text. */
export type MailMessage = { subject: string; text: string; html?: string };

type NewMail = {
  id: string;
  siteId: string;
  recipientAddress: string;
  recipientPersonId?: string;
  message: MailMessage;
} & (
  | { event: "invite" | "password_reset"; record?: never }
  | { event: NotificationKind; record: MailRecord }
);

export function lockSiteMail(db: PoolClient, siteId: string) {
  return db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('site_mail_setting:' || $1, 0))",
    [siteId],
  );
}

/** The caller's open transaction makes enqueue and its originating change atomic. */
export async function enqueueMail(
  db: PoolClient,
  secretKey: Buffer,
  mail: NewMail,
): Promise<boolean> {
  await lockSiteMail(db, mail.siteId);
  const result = await db.query(
    `WITH queued AS (
       INSERT INTO mail_delivery
         (id, site_id, event, recipient_person_id, recipient_address, record_table, record_id)
       SELECT $1, site_id, $3, $4, $5, $6, $7 FROM site_mail_setting
       WHERE site_id = $2 AND deleted_at IS NULL
       ON CONFLICT (id) DO NOTHING
       RETURNING id
     )
     INSERT INTO mail_queue (delivery_id, setting_id, payload_ciphertext, next_attempt_at)
     SELECT queued.id, s.id, $8, now() FROM queued
     JOIN site_mail_setting s ON s.site_id = $2 AND s.deleted_at IS NULL`,
    [
      mail.id,
      mail.siteId,
      mail.event,
      mail.recipientPersonId ?? null,
      mail.recipientAddress.trim(),
      mail.record?.table ?? null,
      mail.record?.id ?? null,
      sealMailPayload(
        secretKey,
        mail.siteId,
        mail.id,
        JSON.stringify(mail.message),
      ),
    ],
  );
  return result.rowCount === 1;
}

/** Claim immediately before handing this send to SMTP. The attempt count fences late replies. */
export async function beginMailAttempt(db: Db, siteId: string, id: string) {
  const result = await db.query<{
    attempt_count: number;
    recipient_address: string;
    payload_ciphertext: string;
    password_ciphertext: string | null;
    host: string;
    port: number;
    security: MailSettings["security"];
    username: string | null;
    from_name: string;
    from_address: string;
  }>(
    `UPDATE mail_delivery d SET
       outcome = 'sent', attempt_count = attempt_count + 1, last_attempt_at = now(),
       failure_reason = NULL, failure_code = NULL, failure_host = NULL, failure_port = NULL
     FROM mail_queue q JOIN site_mail_setting s ON s.id = q.setting_id
     WHERE d.site_id = $1 AND d.id = $2 AND q.delivery_id = d.id AND s.deleted_at IS NULL
       AND (d.outcome IS NULL OR d.outcome = 'failed') AND q.next_attempt_at <= now()
       AND d.created_at >= now() - interval '90 days'
     RETURNING d.attempt_count, d.recipient_address, q.payload_ciphertext,
       s.password_ciphertext, s.host, s.port, s.security, s.username, s.from_name, s.from_address`,
    [siteId, id],
  );
  return result.rows[0] ?? null;
}

type AttemptResult =
  | { outcome: "delivered" }
  | {
      outcome: "failed";
      failure: MailSendFailure;
      server: Pick<MailSettings, "host" | "port">;
      retryAt: Date | null;
    };

/**
 * Whether the server might have accepted the message despite this failure.
 * Only a failure that proves it never did is false: a refused TLS or sign-in,
 * a refused sender, or any explicit reply code. A timeout, a dropped connection
 * or no reply can come after the server already queued it.
 */
export function mayHaveLeft(failure: MailSendFailure): boolean {
  switch (failure.reason) {
    case "certificate":
    case "starttls":
    case "tls":
    case "sign_in":
    case "sender":
      return false;
    case "send":
      return failure.code === null;
    case "timeout":
    case "connect":
      return true;
  }
}

export async function finishMailAttempt(
  pool: Pool,
  siteId: string,
  id: string,
  attempt: number,
  result: AttemptResult,
): Promise<boolean> {
  const failure = result.outcome === "failed" ? result.failure : null;
  const server =
    result.outcome === "failed" &&
    (result.failure.reason === "connect" ||
      result.failure.reason === "starttls" ||
      result.failure.reason === "tls")
      ? result.server
      : null;
  return withActor(pool, "mail", async ({ client }) => {
    await lockSiteMail(client, siteId);
    const saved = await client.query(
      `WITH finished AS (
         UPDATE mail_delivery SET outcome = $4, failure_reason = $5, failure_code = $6,
           failure_host = $7, failure_port = $8, may_have_left = may_have_left OR $10
         WHERE site_id = $1 AND id = $2 AND attempt_count = $3 AND outcome = 'sent'
         RETURNING id
       ), retry AS (
         SELECT q.delivery_id, CASE WHEN s.deleted_at IS NULL THEN $9::timestamptz END AS at
         FROM mail_queue q JOIN finished ON finished.id = q.delivery_id
         JOIN site_mail_setting s ON s.id = q.setting_id
       )
       UPDATE mail_queue q SET next_attempt_at = retry.at,
         payload_ciphertext = CASE WHEN retry.at IS NULL THEN NULL ELSE q.payload_ciphertext END
       FROM retry WHERE q.delivery_id = retry.delivery_id`,
      [
        siteId,
        id,
        attempt,
        result.outcome,
        failure?.reason ?? null,
        failure && "code" in failure ? failure.code : null,
        server?.host ?? null,
        server?.port ?? null,
        result.outcome === "failed" ? result.retryAt : null,
        failure !== null && mayHaveLeft(failure),
      ],
    );
    return saved.rowCount === 1;
  });
}

export async function countWaitingMail(
  db: Db,
  siteId: string,
): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
     WHERE d.site_id = $1 AND (d.outcome IS NULL OR d.outcome = 'failed')
       AND NOT d.may_have_left
       AND q.next_attempt_at IS NOT NULL`,
    [siteId],
  );
  return rows[0]?.count ?? 0;
}

/**
 * In the same transaction as turning off the site's setup. In-flight SMTP stays
 * observable. Waiting mail stops either way, but an email whose earlier attempt
 * may have left keeps its last result rather than reading Not sent, even after
 * a later attempt failed.
 */
export async function dropWaitingMail(
  db: PoolClient,
  siteId: string,
): Promise<number> {
  const { rows } = await db.query<{ dropped: number }>(
    `WITH waiting AS (
       SELECT d.id, d.may_have_left AS uncertain
       FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
       WHERE d.site_id = $1 AND (d.outcome IS NULL OR d.outcome = 'failed')
         AND q.next_attempt_at IS NOT NULL
     ), dropped AS (
       UPDATE mail_delivery d SET outcome = 'not_sent',
         failure_reason = NULL, failure_code = NULL, failure_host = NULL, failure_port = NULL
       FROM waiting w WHERE d.id = w.id AND NOT w.uncertain
       RETURNING d.id
     ), stopped AS (
       UPDATE mail_queue q SET next_attempt_at = NULL, payload_ciphertext = NULL
       FROM waiting w WHERE q.delivery_id = w.id
       RETURNING q.delivery_id
     )
     SELECT (SELECT count(*)::int FROM dropped) AS dropped,
       (SELECT count(*)::int FROM stopped) AS stopped`,
    [siteId],
  );
  return rows[0]?.dropped ?? 0;
}
