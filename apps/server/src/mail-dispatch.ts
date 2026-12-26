import { withActor } from "@hum/db";
import type { NotificationKind } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  beginMailAttempt,
  finishMailAttempt,
  lockSiteMail,
  type MailMessage,
} from "./mail-delivery.ts";
import { openMailPassword, openMailPayload } from "./mail-setup-secret.ts";
import { MAIL_SEND_DEADLINE_MS, type MailSmtpSender } from "./smtp-test.ts";

const BATCH_SIZE = 16;
const MINUTE = 60_000;
/**
 * How long a claim may stay `sent` before Hum treats it as cut off by a crash
 * (#705). Each send's deadline starts before its claim transaction opens, so
 * the claim's stamp (that transaction's start) is never earlier than the
 * deadline's start, and a live process has let go of SMTP by stamp + deadline.
 * The attempt count fences its late database write.
 */
export const MAIL_CLAIM_LEASE_MS = 10 * MINUTE;
if (MAIL_SEND_DEADLINE_MS * 2 > MAIL_CLAIM_LEASE_MS)
  throw new Error("The mail claim lease must outlast the send deadline.");

export type DueMail = {
  id: string;
  site_id: string;
  event:
    | NotificationKind
    | "invite"
    | "password_reset"
    | "report_schedule"
    | "full_export";
  recipient_person_id: string | null;
  recipient_address: string;
  record_table: string | null;
  record_id: string | null;
};

export function createMailDispatcher({
  pool,
  secretKey,
  maySend,
  compose,
  send,
  now = () => new Date(),
  sendDeadlineMs = MAIL_SEND_DEADLINE_MS,
  startDeadline = () => AbortSignal.timeout(sendDeadlineMs),
}: {
  pool: Pool;
  secretKey: Buffer;
  maySend: (mail: DueMail, db: PoolClient, now: Date) => Promise<boolean>;
  /**
   * Prepares a message afresh for this attempt; null sends the queued one.
   * What it returns runs last before the claim, in its transaction. It decides
   * again whether the email may go: `refused` stops it as `maySend` does.
   */
  compose?: (
    mail: DueMail,
  ) => Promise<((db: PoolClient) => Promise<MailMessage | "refused">) | null>;
  send: MailSmtpSender;
  now?: () => Date;
  /** Tests shorten this; production keeps it well inside the lease. */
  sendDeadlineMs?: number;
  /** Starts one send's deadline. Tests take it over to end it at a set point. */
  startDeadline?: () => AbortSignal;
}) {
  return {
    async dispatch(): Promise<void> {
      // A claim still `sent` past its lease lost its process before SMTP
      // answered. Show it as interrupted and send it again, unless the
      // site's mail was turned off since. Each claim is settled under its
      // site's lock, so turn-off is either already visible or comes after.
      const { rows: stale } = await pool.query<{ id: string; site_id: string }>(
        `SELECT d.id, d.site_id FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
         WHERE d.outcome = 'sent' AND q.next_attempt_at IS NOT NULL
           AND d.last_attempt_at <= now() - make_interval(secs => $1)`,
        [MAIL_CLAIM_LEASE_MS / 1000],
      );
      for (const claim of stale)
        await withActor(pool, "mail", async ({ client }) => {
          await lockSiteMail(client, claim.site_id);
          await client.query(
            `WITH interrupted AS (
               UPDATE mail_delivery d SET outcome = 'failed', failure_reason = 'interrupted',
                 may_have_left = true
               FROM mail_queue q
               WHERE d.id = $1 AND q.delivery_id = d.id AND d.outcome = 'sent'
                 AND q.next_attempt_at IS NOT NULL
                 AND d.last_attempt_at <= now() - make_interval(secs => $2)
               RETURNING d.id, q.setting_id
             )
             UPDATE mail_queue q SET
               next_attempt_at = CASE WHEN s.deleted_at IS NULL THEN now() END,
               payload_ciphertext = CASE WHEN s.deleted_at IS NULL THEN q.payload_ciphertext END
             FROM interrupted JOIN site_mail_setting s ON s.id = interrupted.setting_id
             WHERE q.delivery_id = interrupted.id`,
            [claim.id, MAIL_CLAIM_LEASE_MS / 1000],
          );
        });
      const { rows } = await pool.query<DueMail>(
        `SELECT d.id, d.site_id, d.event, d.recipient_person_id, d.recipient_address,
                d.record_table, d.record_id
         FROM mail_queue q JOIN mail_delivery d ON d.id = q.delivery_id
         WHERE q.next_attempt_at <= now() AND (d.outcome IS NULL OR d.outcome = 'failed')
           AND d.created_at >= now() - interval '90 days'
         ORDER BY q.next_attempt_at, d.id LIMIT $1`,
        [BATCH_SIZE],
      );
      for (const row of rows) {
        const finish = await compose?.(row);
        // Started before the claim's transaction, whose start is the stamp
        // the lease counts from: lock waits and checks spend the deadline too.
        const signal = startDeadline();
        const claim = await withActor(pool, "mail", async ({ client }) => {
          await lockSiteMail(client, row.site_id);
          const allowed = await maySend(row, client, now());
          const composed = allowed ? await finish?.(client) : "refused";
          if (composed !== "refused") {
            // Spent waiting or checking: leave it due for the next pass
            // rather than claim a send that has no time left.
            if (signal.aborted) return null;
            const attempt = await beginMailAttempt(client, row.site_id, row.id);
            return attempt && { attempt, composed };
          }

          // Keep any previous attempt visible, but clear the private queued message.
          await client.query(
            `UPDATE mail_queue q SET next_attempt_at = NULL, payload_ciphertext = NULL
             FROM mail_delivery d WHERE q.delivery_id = d.id AND d.id = $1
               AND (d.outcome IS NULL OR d.outcome = 'failed')`,
            [row.id],
          );
          return null;
        });
        if (!claim) continue;
        const {
          payload_ciphertext,
          password_ciphertext,
          attempt_count,
          recipient_address,
          ...settings
        } = claim.attempt;
        let failure: Awaited<ReturnType<MailSmtpSender>>;
        let sending = false;
        try {
          const message: MailMessage =
            claim.composed ??
            JSON.parse(
              openMailPayload(
                secretKey,
                row.site_id,
                row.id,
                payload_ciphertext,
              ),
            );
          const password = password_ciphertext
            ? openMailPassword(secretKey, row.site_id, password_ciphertext)
            : null;
          sending = true;
          failure = await send({
            settings,
            password,
            recipient: recipient_address,
            subject: message.subject,
            text: message.text,
            html: message.html,
            signal,
          });
        } catch {
          failure = { reason: "send", code: null, mayHaveLeft: sending };
        }
        const retryAt = new Date(
          now().getTime() + MINUTE * Math.min(60, 2 ** (attempt_count - 1)),
        );
        await finishMailAttempt(
          pool,
          row.site_id,
          row.id,
          attempt_count,
          failure
            ? { outcome: "failed", failure, server: settings, retryAt }
            : { outcome: "delivered" },
        );
      }
    },
  };
}
