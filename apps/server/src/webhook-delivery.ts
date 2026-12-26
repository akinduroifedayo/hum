import { isDeepStrictEqual } from "node:util";
import { type ActorTx, updateRecord, withActor } from "@hum/db";
import type { Pool } from "pg";
import { type ReadEvent, readEvents } from "./event-readers.ts";
import type { WebhookSendResult } from "./webhook-send.ts";
import type { WebhookDeliveryTarget, WebhookSetup } from "./webhook-setup.ts";
import { signWebhook } from "./webhook-signature.ts";

type Projection = Pick<WebhookDeliveryTarget, "siteId" | "accountId" | "held">;
export interface WebhookQueue {
  pool: Pool;
  setup: Pick<WebhookSetup, "deliveryTarget">;
  now: () => Date;
  maySend: (siteId: string) => Promise<boolean>;
  webhookPayload: (
    pool: Pool,
    input: { deliveryId: string; event: ReadEvent; target: Projection },
  ) => Promise<object | null>;
  send: (
    request: Pick<WebhookDeliveryTarget, "address" | "policy"> & {
      body: Buffer;
      headers: ReturnType<typeof signWebhook>;
    },
  ) => Promise<WebhookSendResult>;
  /** Write future Admin notices in the same transaction as switch-off. */
  switchedOff?: (
    tx: ActorTx,
    notice: { siteId: string; webhookId: string; deliveryId: string },
  ) => Promise<void>;
}

// Ten increasing gaps, totalling 72 hours.
const retryMinutes = [1, 4, 10, 15, 30, 60, 120, 480, 1440, 2160];
const actor = "system:webhooks";
interface Job {
  id: string;
  webhook_id: string;
  attempts: number;
  claim: string;
  event: ReadEvent;
}
interface Resend {
  siteId: string;
  deliveryId: string;
}

async function enqueue({ pool, now }: WebhookQueue) {
  await readEvents(pool, "webhooks", async (client, event) => {
    // Serialize with the stop trigger. A separate INSERT sees its committed
    // snapshot after a wait, even if the webhook has already resumed.
    await client.query(
      `SELECT w.id FROM webhook_event s JOIN webhook w ON w.id = ANY(s.subscribed)
       WHERE s.event_id=$1 AND s.epoch=(SELECT id FROM sync_epoch)
       ORDER BY w.id FOR SHARE OF w`,
      [event.id],
    );
    await client.query(
      `INSERT INTO webhook_delivery
      (webhook_id,event_id,created_at,state,skipped,due_at)
      SELECT w.id,s.event_id,$2,
        CASE WHEN disabled THEN 'skipped' ELSE 'waiting' END,
        CASE WHEN disabled THEN 'off' END,
        CASE WHEN NOT disabled THEN $2::timestamptz END
      FROM webhook_event s JOIN webhook w ON w.id = ANY(s.subscribed)
      CROSS JOIN LATERAL (SELECT w.off_reason IS NOT NULL OR w.id = ANY(s.switched_off) AS disabled) d
      WHERE s.event_id=$1 AND s.epoch=(SELECT id FROM sync_epoch) AND w.deleted_at IS NULL
      ON CONFLICT (event_id,webhook_id) DO NOTHING`,
      [event.id, now()],
    );
  });
}

// One per webhook per pass. A crash may repeat a POST with the same ID.
// The lease outlasts the sender's 15s deadline. Only its owner can finish.
async function claim({ pool, now }: WebhookQueue, resend?: Resend) {
  const at = now();
  await pool.query(
    "UPDATE webhook_delivery SET claim=NULL,claimed_until=NULL WHERE claimed_until <= $1",
    [at],
  );
  const { rows } = await pool.query<
    Pick<Job, "webhook_id" | "attempts" | "claim"> &
      ReadEvent & { delivery_id: string }
  >(
    `
    WITH candidates AS (
      SELECT next.* FROM webhook w
      CROSS JOIN LATERAL (
        SELECT d.id,d.attempts,d.due_at FROM webhook_delivery d JOIN webhook_event s ON s.event_id=d.event_id
        WHERE d.webhook_id=w.id AND s.epoch=(SELECT id FROM sync_epoch)
          AND d.created_at > $1::timestamptz - interval '720 hours'
          AND (($2::uuid IS NULL AND d.due_at <= $1)
            OR (d.id=$2 AND w.site_id=$3 AND d.due_at IS NULL))
          AND NOT EXISTS (SELECT FROM webhook_delivery busy
            WHERE busy.webhook_id=w.id AND busy.claim IS NOT NULL)
        ORDER BY d.due_at,d.id LIMIT 1
      ) AS next
      FOR UPDATE OF w SKIP LOCKED
    ), claimed AS (
      UPDATE webhook_delivery d SET claim=gen_random_uuid(),claimed_until=$1::timestamptz+interval '1 minute'
      FROM candidates c WHERE d.id=c.id AND d.claim IS NULL AND d.attempts=c.attempts AND d.due_at IS NOT DISTINCT FROM c.due_at
      RETURNING d.*
    )
    SELECT d.id delivery_id,d.webhook_id,d.attempts,d.claim,
           e.id,e.organisation_id,e.site_id,e.kind,e.record_table,e.record_id,
           e.actor,e.actor_person_id,e.actor_role,e.source,e.made_offline,
           e.made_at,e.created_at,e.changes
    FROM claimed d JOIN hum_event e ON e.id=d.event_id`,
    [at, resend?.deliveryId, resend?.siteId],
  );
  return rows.map(({ delivery_id, webhook_id, attempts, claim, ...event }) => ({
    id: delivery_id,
    webhook_id,
    attempts,
    claim,
    event,
  }));
}

async function attempt(q: WebhookQueue, job: Job, manual: boolean) {
  const { id, event } = job;
  const target = await q.setup.deliveryTarget(job.webhook_id);
  if ("notSent" in target) return { skip: target.notSent };
  const { siteId, accountId, held } = target;
  if (
    siteId !== event.site_id ||
    !target.events.some((kind) => kind === event.kind)
  )
    return { skip: "unsubscribed" };
  const payload = await q.webhookPayload(q.pool, {
    deliveryId: id,
    event,
    target: { siteId, accountId, held },
  });
  if (!payload) return { skip: "no_access" };
  if (!(await q.maySend(siteId))) return { skip: "workspace" };
  // Projection can take time. Never reuse it under different permissions.
  const latest = await q.setup.deliveryTarget(job.webhook_id);
  if ("notSent" in latest) return { skip: latest.notSent };
  if (
    latest.siteId !== siteId ||
    latest.accountId !== accountId ||
    !isDeepStrictEqual(latest.held, held) ||
    !latest.events.some((kind) => kind === event.kind)
  )
    return { skip: "changed" };
  const { address, policy, secrets } = latest;
  const current = await q.pool.query(
    `SELECT FROM webhook_delivery d JOIN webhook_event s ON s.event_id=d.event_id
     WHERE d.id=$1 AND d.claim=$2 AND d.claimed_until > $3
       AND s.epoch=(SELECT id FROM sync_epoch)
       AND (d.due_at IS NOT NULL OR $4)`,
    [id, job.claim, q.now(), manual],
  );
  if (!current.rowCount) return null;
  const body = Buffer.from(JSON.stringify(payload));
  const at = q.now();
  const headers = signWebhook(secrets, id, at, body);
  try {
    return { at, result: await q.send({ address, policy, body, headers }) };
  } catch {
    return { at, result: { outcome: "no_answer" as const } };
  }
}

async function finish(
  q: WebhookQueue,
  job: Job,
  manual: boolean,
  answer: Awaited<ReturnType<typeof attempt>>,
) {
  const { id, webhook_id, claim } = job;
  await withActor(q.pool, actor, async (tx) => {
    const db = tx.client;
    const {
      rows: [hook],
    } = await db.query<{ site_id: string; disabled: boolean }>(
      "SELECT site_id,off_reason IS NOT NULL OR deleted_at IS NOT NULL AS disabled FROM webhook WHERE id=$1 FOR UPDATE",
      [webhook_id],
    );
    if (!hook) return;
    const owned = await db.query<{ stopped: boolean }>(
      "UPDATE webhook_delivery SET claim=NULL,claimed_until=NULL WHERE id=$1 AND claim=$2 RETURNING state='skipped' AS stopped",
      [id, claim],
    );
    if (!owned.rowCount) return;
    const stopped = !manual && owned.rows[0]?.stopped;
    if (!answer) return;
    if (answer.skip !== undefined) {
      if (!manual && !stopped)
        await db.query(
          "UPDATE webhook_delivery SET state='skipped',skipped=$2,due_at=NULL WHERE id=$1",
          [id, answer.skip],
        );
      return;
    }
    const { at, result } = answer;
    const accepted = result.outcome === "accepted";
    const gap = manual || accepted ? undefined : retryMinutes[job.attempts];
    const stop = !accepted && !manual && (hook.disabled || stopped);
    const due =
      gap && !stop ? new Date(q.now().getTime() + gap * 60_000) : null;
    await db.query(
      `INSERT INTO webhook_try(delivery_id,attempt,tried_at,manual,outcome,status)
      VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        job.attempts + 1,
        at,
        manual,
        result.outcome,
        "status" in result ? result.status : null,
      ],
    );
    await db.query(
      `UPDATE webhook_delivery SET attempts=attempts+1,state=$2,skipped=$3,due_at=$4 WHERE id=$1`,
      [
        id,
        accepted ? "accepted" : stop ? "skipped" : due ? "retry" : "failed",
        stop ? "off" : null,
        due,
      ],
    );
    if (!manual && !accepted && !due && !stop) {
      await updateRecord(tx, "webhook", webhook_id, {
        off_reason: "failures",
        off_since: q.now(),
      });
      await q.switchedOff?.(tx, {
        siteId: hook.site_id,
        webhookId: webhook_id,
        deliveryId: id,
      });
    }
  });
}

/** Internal only. A future Admin caller must authorize the site before a one-shot resend. */
export async function drainWebhooks(q: WebhookQueue, resend?: Resend) {
  if (!resend) {
    await q.pool.query("SELECT hum_prune_webhook_deliveries()");
    await enqueue(q);
  }
  const jobs = await claim(q, resend);
  const manual = resend !== undefined;
  await Promise.all(
    jobs.map(async (job) =>
      finish(q, job, manual, await attempt(q, job, manual)),
    ),
  );
  return jobs.length;
}
