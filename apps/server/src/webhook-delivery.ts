import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type RuleCallSkip,
  ruleCallSkips,
  type WebhookTestAnswer,
} from "@hum/session";
import type { DatabaseError, Pool, PoolClient } from "pg";
import { SYSTEM_AUTOMATION } from "./automation-safety.ts";
import { type ReadEvent, readEvents } from "./event-readers.ts";
import { API_VERSION } from "./key-errors.ts";
import { type NotificationMailer, peopleWhoMay } from "./notifications.ts";
import { DEADLINE_MS, type WebhookSendResult } from "./webhook-send.ts";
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
  /** How long one payload may take to build. */
  buildMs?: number;
  mailer?: Pick<NotificationMailer, "enqueue"> | null;
  switchedOff?: (
    tx: ActorTx,
    notice: {
      siteId: string;
      webhookId: string;
      deliveryId: string;
      admins: string[];
    },
  ) => Promise<void>;
}

// Ten increasing gaps, totalling 72 hours.
const retryMinutes = [1, 4, 10, 15, 30, 60, 120, 480, 1440, 2160];
const actor = "system:webhooks";
const BUILD_MS = 10_000;
const LEASE_MS = 60_000;
/** The longest wait between two tries to build a payload. */
const REBUILD_MS = 6 * 60 * 60_000;
/** How long a resend waits for a send already under way: that one's deadline, and a little. */
export const TURN_MS = DEADLINE_MS + 5_000;
interface Job {
  id: string;
  webhook_id: string;
  attempts: number;
  automatic: number;
  scheduled: boolean;
  /** An automation rule asked for it, so it needs no subscription. */
  by_rule: boolean;
  claim: string;
  event: ReadEvent | null;
  created: Date;
}
interface Resend {
  siteId: string;
  deliveryId: string;
  personId?: string;
  authorized?: () => Promise<boolean>;
  /** When it is too late to start, by the computer's own clock. */
  startBy?: number;
}

/**
 * PostgreSQL puts a row's values in some errors, and a URL parser its input,
 * so only this much of one is ever said.
 */
export function errorKind(error: unknown): string {
  const { name, code, constraint } = Object(error) as Partial<DatabaseError>;
  return [name, code, constraint].filter(Boolean).join(", ");
}

// A manual answer belongs to the resend, even when it ends the schedule.
// An old claim cleared before 0237 left no evidence of a possible dispatch.
export const POSSIBLE_DISPATCH =
  "(d.dispatch_started_at IS NOT NULL OR d.claimed_at_upgrade IS TRUE)";
const NO_AUTOMATIC_TRY = `NOT EXISTS (
  SELECT FROM webhook_try t WHERE t.delivery_id=d.id AND NOT t.manual)`;
const SETTLED = "d.due_at IS NULL AND d.claim IS NULL";

/**
 * Queues an event for the webhooks subscribed to it when it was written, or for
 * the one an automation rule calls. Call it with those webhooks locked, after
 * `oneCauseAtATime`. An event reaches a webhook once, whoever asked first; a
 * rule's call only brings back one that stopped for want of a subscription.
 * Neither reaches a webhook that may not hear of the event.
 */
async function queueDeliveries(
  client: PoolClient,
  event: string,
  at: Date,
  calledByRule: string | null = null,
) {
  const { rows } = await client.query<
    Stopped & { id: string; settled: boolean; no_automatic_try: boolean }
  >(
    `INSERT INTO webhook_delivery AS d
      (webhook_id,event_id,created_at,state,skipped,stopped_by,due_at,by_rule)
      SELECT w.id,s.event_id,$2,
        CASE WHEN disabled THEN 'skipped' ELSE 'waiting' END,
        CASE WHEN disabled THEN 'off' END,
        CASE WHEN w.id=ANY(s.paused) THEN 'paused' ELSE w.off_reason END,
        CASE WHEN NOT disabled THEN $2::timestamptz END,
        $3::uuid IS NOT NULL
      FROM webhook_event s JOIN hum_event e ON e.id = s.event_id
      JOIN webhook w ON CASE WHEN $3::uuid IS NULL THEN w.id = ANY(s.subscribed) ELSE w.id = $3 END
      CROSS JOIN LATERAL (SELECT w.off_reason IS NOT NULL OR w.id = ANY(s.switched_off) AS disabled) o
      WHERE s.event_id=$1 AND s.epoch=(SELECT id FROM sync_epoch) AND w.deleted_at IS NULL
        AND hum_webhook_hears(w.site_id,w.account_id,e.site_id,e.record_table,e.record_id)
      ON CONFLICT (event_id,webhook_id) DO UPDATE SET by_rule=true,
        (state,skipped,stopped_by,due_at) = (
          SELECT v.state,v.skipped,v.stopped_by,v.due_at FROM (VALUES
            (true,EXCLUDED.state,EXCLUDED.skipped,EXCLUDED.stopped_by,EXCLUDED.due_at),
            (false,d.state,d.skipped,d.stopped_by,d.due_at)
          ) AS v(again,state,skipped,stopped_by,due_at)
          WHERE v.again = (NOT d.by_rule AND coalesce(d.skipped IN ('unsubscribed','changed'),false)))
        WHERE EXCLUDED.by_rule
      RETURNING d.id,d.state,d.skipped,d.stopped_by,d.attempts,
        ${POSSIBLE_DISPATCH} AS possible_dispatch, ${SETTLED} AS settled,
        ${NO_AUTOMATIC_TRY} AS no_automatic_try`,
    [event, at, calledByRule],
  );
  return rows;
}

/** A rule and the webhooks' own reader may queue the same event at once. */
const oneCauseAtATime = (client: PoolClient, event: string) =>
  client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('webhook-event:' || $1, 0))",
    [event],
  );

type Stopped = {
  state: string;
  skipped: string | null;
  stopped_by: string | null;
  possible_dispatch: boolean;
  attempts: number;
};

/** What a settled delivery with no recorded automatic try can tell its rule. */
function notCalled(delivery: Stopped): RuleCallSkip | null {
  if (delivery.possible_dispatch) return "unconfirmed";
  // Without dispatch evidence, keep the ordinary skip reasons limited to
  // deliveries with no tries at all. A manual outcome has its own log.
  const { state, skipped, stopped_by, attempts } = delivery;
  if (attempts > 0 || (state !== "skipped" && state !== "failed")) return null;
  if (state === "failed" || skipped === "off")
    return stopped_by === "paused" ? "paused" : "off";
  return ruleCallSkips.find((reason) => reason === skipped) ?? "changed";
}

/** What a rule's run keeps about a call. `skipped` is null while nothing has stopped it. */
export type RuleCall = {
  kind: "webhook";
  webhook: string;
  skipped: RuleCallSkip | null;
};

/**
 * Queues an automation rule's call to a webhook of its site, in the run's own
 * transaction, so nothing is sent unless the run commits (#1503).
 */
export async function callWebhook(
  client: PoolClient,
  call: { site: string; event: string; run: string; webhook: string },
): Promise<RuleCall> {
  const { site, event, run, webhook } = call;
  await oneCauseAtATime(client, event);
  // Waits for a pause under way, then sees it.
  const found = await client.query(
    "SELECT FROM webhook WHERE id=$1 AND site_id=$2 AND deleted_at IS NULL FOR SHARE",
    [webhook, site],
  );
  if (!found.rowCount) return { kind: "webhook", webhook, skipped: "removed" };
  // There is none when the rule was given this webhook after the event.
  await client.query(
    `INSERT INTO webhook_event (event_id,epoch,subscribed,switched_off)
     VALUES ($1,(SELECT id FROM sync_epoch),'{}','{}') ON CONFLICT DO NOTHING`,
    [event],
  );
  const [delivery] = await queueDeliveries(client, event, new Date(), webhook);
  // Failing here would hold up every rule of this event for good.
  if (!delivery) return { kind: "webhook", webhook, skipped: "no_access" };
  // The upsert holds the delivery lock. Keep the link while an automatic
  // call can still run, including after a failed manual resend.
  if (!delivery.no_automatic_try)
    return { kind: "webhook", webhook, skipped: null };
  const skipped = delivery.settled ? notCalled(delivery) : null;
  if (!delivery.settled)
    await client.query(
      "UPDATE webhook_delivery SET rule_runs=array_append(rule_runs,$2) WHERE id=$1",
      [delivery.id, run],
    );
  return { kind: "webhook", webhook, skipped };
}

const CORRECTED_AT_ONCE = 100;

/**
 * Corrects the runs that say they called a webhook when the call was stopped
 * before its first recorded automatic try. A manual resend cannot settle
 * an earlier uncertain dispatch. One from before a restore or a copy, which its event's
 * epoch shows, may have been sent with no try written down, so its run says
 * only that this install won't send it.
 */
async function correctRuleRuns(pool: Pool) {
  // All of them: a restore can bring more than one batch, too old to outlast the pruning.
  while ((await correctSomeRuns(pool)) === CORRECTED_AT_ONCE);
}

function correctSomeRuns(pool: Pool): Promise<number> {
  return withActor(pool, SYSTEM_AUTOMATION, async (tx) => {
    const { rows: stopped } = await tx.client.query<
      Stopped & {
        id: string;
        webhook_id: string;
        rule_runs: string[];
        here: boolean;
      }
    >(
      `SELECT id,webhook_id,state,skipped,stopped_by,attempts,rule_runs,
              ${POSSIBLE_DISPATCH} AS possible_dispatch,
              EXISTS (SELECT FROM webhook_event s WHERE s.event_id=d.event_id
                        AND s.epoch=(SELECT id FROM sync_epoch)) AS here
       FROM webhook_delivery d
       WHERE rule_runs <> '{}' AND ${SETTLED}
         AND (d.attempts=0 OR ${POSSIBLE_DISPATCH}) AND ${NO_AUTOMATIC_TRY}
       ORDER BY id LIMIT ${CORRECTED_AT_ONCE} FOR UPDATE SKIP LOCKED`,
    );
    if (stopped.length === 0) return 0;
    for (const delivery of stopped) {
      const skipped = delivery.here ? notCalled(delivery) : "restore";
      const { rows: runs } = await tx.client.query<{
        id: string;
        did: { kind: string; webhook?: string }[];
        rule_id: string;
        name: string;
        author: string;
        role: string | null;
        company: boolean | null;
      }>(
        `SELECT r.id,r.did,r.rule_id,a.source_name AS name,a.source_by_id AS author,
                a.source_by_role AS role,a.source_by_company_role AS company
         FROM automation_rule_run r JOIN audit_entry a
           ON a.table_name='automation_rule_run' AND a.record_id=r.id AND a.action='create'
         WHERE r.id = ANY($1::uuid[]) ORDER BY r.id FOR UPDATE OF r`,
        [delivery.rule_runs],
      );
      for (const { id, did, rule_id, name, author, role, company } of runs) {
        await setAuditContext(tx, {
          source: {
            kind: "automation_rule",
            id: rule_id,
            name,
            by: {
              personId: author,
              role: role ? { role, company: company === true } : null,
            },
          },
        });
        await updateRecord(tx, "automation_rule_run", id, {
          did: JSON.stringify(
            did.map((done) =>
              done.kind === "webhook" && done.webhook === delivery.webhook_id
                ? { ...done, skipped }
                : done,
            ),
          ),
        });
      }
    }
    await tx.client.query(
      "UPDATE webhook_delivery SET rule_runs='{}',unconfirmed_before_resend=NULL WHERE id = ANY($1::uuid[])",
      [stopped.map((delivery) => delivery.id)],
    );
    return stopped.length;
  });
}

async function enqueue({ pool, now }: WebhookQueue) {
  await readEvents(pool, "webhooks", async (client, event) => {
    await oneCauseAtATime(client, event.id);
    // Serialize with the stop trigger. A separate INSERT sees its committed
    // snapshot after a wait, even if the webhook has already resumed.
    await client.query(
      `SELECT w.id FROM webhook_event s JOIN webhook w ON w.id = ANY(s.subscribed)
       WHERE s.event_id=$1 AND s.epoch=(SELECT id FROM sync_epoch)
       ORDER BY w.id FOR SHARE OF w`,
      [event.id],
    );
    await queueDeliveries(client, event.id, now());
  });
}

// One per webhook per pass. A crash may repeat a POST with the same ID.
// The lease outlasts building a payload, and then a send. Only its owner can
// decide what comes next.
async function claim({ pool, now }: WebhookQueue, resend?: Resend) {
  const at = now();
  await pool.query(
    "UPDATE webhook_delivery SET claim=NULL,claimed_until=NULL WHERE claimed_until <= $1",
    [at],
  );
  const { rows } = await pool.query<
    Omit<Job, "id" | "event"> & ReadEvent & { delivery_id: string }
  >(
    `
    WITH candidates AS (
      SELECT next.* FROM webhook w
      CROSS JOIN LATERAL (
        SELECT d.id,d.attempts,d.due_at FROM webhook_delivery d LEFT JOIN webhook_event s ON s.event_id=d.event_id
        WHERE d.webhook_id=w.id AND coalesce(s.epoch,d.test_epoch)=(SELECT id FROM sync_epoch)
          AND d.created_at > $1::timestamptz - interval '720 hours'
          AND (($2::uuid IS NULL AND d.due_at <= $1)
            OR (d.id=$2 AND w.site_id=$3 AND w.deleted_at IS NULL AND w.off_reason IS NULL))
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
    SELECT d.id delivery_id,d.created_at AS created,d.webhook_id,d.attempts,d.claim,d.by_rule,
           d.due_at IS NOT NULL AS scheduled,
           (SELECT count(*)::int FROM webhook_try t
            WHERE t.delivery_id=d.id AND NOT t.manual) AS automatic,
           e.id,e.organisation_id,e.site_id,e.kind,e.record_table,e.record_id,
           e.actor,e.actor_person_id,e.actor_role,e.source,e.made_offline,
           e.made_at,e.created_at,e.changes
    FROM claimed d LEFT JOIN hum_event e ON e.id=d.event_id`,
    [at, resend?.deliveryId, resend?.siteId],
  );
  return rows.map(
    ({
      delivery_id,
      webhook_id,
      attempts,
      automatic,
      scheduled,
      by_rule,
      claim,
      created,
      ...event
    }) => ({
      id: delivery_id,
      webhook_id,
      attempts,
      automatic,
      scheduled,
      by_rule,
      claim,
      created,
      event: event.id ? event : null,
    }),
  );
}

/** Builds a payload, or gives up on it. One that comes later is dropped. */
function built(q: WebhookQueue, building: Promise<object | null>) {
  const late = AbortSignal.timeout(q.buildMs ?? BUILD_MS);
  return Promise.race([
    building,
    new Promise<never>((_, reject) => {
      late.addEventListener("abort", () => reject(late.reason));
    }),
  ]);
}

async function attempt(q: WebhookQueue, job: Job, resend?: Resend) {
  const { id, event } = job;
  const target = await q.setup.deliveryTarget(job.webhook_id);
  if ("notSent" in target) return { skip: target.notSent };
  const { siteId, accountId, held } = target;
  const asked = ({ events }: WebhookDeliveryTarget) =>
    !event || job.by_rule || events.some((kind) => kind === event.kind);
  if (
    (event && event.site_id !== null && siteId !== event.site_id) ||
    !asked(target)
  )
    return { skip: "unsubscribed" };
  const payload = event
    ? await built(
        q,
        q.webhookPayload(q.pool, {
          deliveryId: id,
          event,
          target: { siteId, accountId, held },
        }),
      )
    : testPayload(id, job.created);
  if (!payload) return { skip: "no_access" };
  if (!(await q.maySend(siteId))) return { skip: "workspace" };
  // Projection can take time. Never reuse it under different permissions.
  const latest = await q.setup.deliveryTarget(job.webhook_id);
  if ("notSent" in latest) return { skip: latest.notSent };
  if (
    latest.siteId !== siteId ||
    latest.accountId !== accountId ||
    !isDeepStrictEqual(latest.held, held) ||
    !asked(latest)
  )
    return { skip: "changed" };
  if (resend?.authorized && !(await resend.authorized()))
    return { skip: "no_access" };
  // Claimed afresh, or a slow projection leaves too little of the lease to send in.
  const now = q.now();
  const until = new Date(now.getTime() + LEASE_MS);
  // A crash after this point can leave no try even if the receiver accepted.
  // Mark subscriptions too: a rule can join the same delivery later.
  const current = await q.pool.query(
    `UPDATE webhook_delivery d SET claimed_until=$5,
       dispatch_started_at=CASE WHEN $4 THEN dispatch_started_at ELSE $3 END
     WHERE d.id=$1 AND d.claim=$2 AND d.claimed_until > $3
       AND coalesce((SELECT s.epoch FROM webhook_event s WHERE s.event_id=d.event_id),d.test_epoch)=(SELECT id FROM sync_epoch)
       AND EXISTS(SELECT FROM webhook w WHERE w.id=d.webhook_id AND w.off_reason IS NULL AND w.deleted_at IS NULL)
       AND (d.due_at IS NOT NULL OR $4)`,
    [id, job.claim, now, !!resend, until],
  );
  if (!current.rowCount) return null;
  // The renewal itself can be slow. Another worker would send this one too.
  if (until.getTime() - q.now().getTime() < TURN_MS) return null;
  return send(q, id, latest, payload);
}

function testPayload(id: string, at: Date) {
  return {
    id,
    type: "test",
    version: API_VERSION,
    timestamp: at.toISOString(),
    data: {},
  };
}

async function send(
  q: Pick<WebhookQueue, "now" | "send">,
  id: string,
  { address, policy, secrets }: WebhookDeliveryTarget,
  payload: object,
) {
  const body = Buffer.from(JSON.stringify(payload));
  const at = q.now();
  const headers = signWebhook(secrets, id, at, body);
  try {
    return { at, result: await q.send({ address, policy, body, headers }) };
  } catch {
    return { at, result: { outcome: "no_answer" as const } };
  }
}

function refusal(result: WebhookSendResult) {
  return result.outcome === "refused"
    ? "problem" in result
      ? result.problem
      : result.reason
    : null;
}

export async function testWebhook(
  q: Pick<WebhookQueue, "pool" | "now" | "send">,
  id: string,
  webhookId: string,
  target: WebhookDeliveryTarget,
  person: string,
): Promise<WebhookTestAnswer> {
  const { at, result } = await send(q, id, target, testPayload(id, q.now()));
  const status = "status" in result ? result.status : null;
  await q.pool.query(
    `WITH logged AS (
 INSERT INTO webhook_delivery(id,webhook_id,created_at,test_epoch,state,attempts)
 VALUES ($1,$2,$3,(SELECT id FROM sync_epoch),$4,1) RETURNING id)
 INSERT INTO webhook_try(delivery_id,attempt,tried_at,manual,outcome,status,refusal,person_id)
 SELECT id,1,$3,false,$5,$6,$7,$8 FROM logged`,
    [
      id,
      webhookId,
      at,
      result.outcome === "accepted" ? "accepted" : "failed",
      result.outcome,
      status,
      refusal(result),
      person,
    ],
  );
  return {
    outcome: result.outcome === "refused" ? "not_accepted" : result.outcome,
    status,
    at: at.toISOString(),
    replayed: false,
  };
}

/**
 * Everything up to the send is Hum's own work, so what fails there is Hum's
 * fault: it says nothing of the receiver and isn't a try.
 */
async function tried(q: WebhookQueue, job: Job, resend?: Resend) {
  try {
    return await attempt(q, job, resend);
  } catch (error) {
    // An error's own text can hold a record's values.
    console.error("could not build a webhook:", job.id, errorKind(error));
    return "unbuilt" as const;
  }
}

/** True once it was sent, whatever the answer. */
async function finish(
  q: WebhookQueue,
  job: Job,
  resend: Resend | undefined,
  answer: Awaited<ReturnType<typeof tried>>,
) {
  const { id, webhook_id, claim } = job;
  const manual = !!resend;
  return withActor(q.pool, actor, async (tx) => {
    const db = tx.client;
    const {
      rows: [hook],
    } = await db.query<{ site_id: string; disabled: boolean }>(
      "SELECT site_id,off_reason IS NOT NULL OR deleted_at IS NOT NULL AS disabled FROM webhook WHERE id=$1 FOR UPDATE",
      [webhook_id],
    );
    if (!hook) return;
    const {
      rows: [owned],
    } = await db.query<{ stopped: boolean; by_rule: boolean }>(
      "UPDATE webhook_delivery SET claim=NULL,claimed_until=NULL WHERE id=$1 AND claim=$2 RETURNING state IN ('skipped','failed') AS stopped,by_rule",
      [id, claim],
    );
    const owner = owned !== undefined;
    const stopped = !manual && owned?.stopped;
    if (!answer) return;
    if (answer === "unbuilt") {
      // It waits as long again as it has waited so far, so a payload that can
      // never be built costs little, and its webhook's others go on.
      const now = q.now().getTime();
      const waited = now - job.created.getTime();
      const wait = Math.min(Math.max(waited, 60_000), REBUILD_MS);
      if (owner && !manual && !stopped)
        await db.query("UPDATE webhook_delivery SET due_at=$2 WHERE id=$1", [
          id,
          new Date(now + wait),
        ]);
      return;
    }
    if ("skip" in answer) {
      // A rule called it meanwhile, which needs no subscription: it stays due.
      const called =
        owned?.by_rule &&
        !job.by_rule &&
        ["unsubscribed", "changed"].includes(answer.skip);
      if (owner && !manual && !stopped && !called)
        await db.query(
          "UPDATE webhook_delivery SET state='skipped',skipped=$2,due_at=NULL WHERE id=$1",
          [id, answer.skip],
        );
      return;
    }
    const { at, result } = answer;
    const accepted = result.outcome === "accepted";
    // Neither the receiver's fault nor any better on a second try.
    const tooLarge = refusal(result) === "too_large";
    const gap =
      manual || accepted || tooLarge ? undefined : retryMinutes[job.automatic];
    const stop = !accepted && !manual && (hook.disabled || stopped);
    const due =
      gap && !stop ? new Date(q.now().getTime() + gap * 60_000) : null;
    await db.query(
      `INSERT INTO webhook_try(delivery_id,attempt,tried_at,manual,outcome,status,person_id,refusal)
      SELECT id,attempts+1,$2,$3,$4,$5,$6,$7 FROM webhook_delivery WHERE id=$1`,
      [
        id,
        at,
        manual,
        result.outcome,
        "status" in result ? result.status : null,
        resend?.personId,
        refusal(result),
      ],
    );
    // A failed resend adds history only when automatic work was pending.
    // Keep the live schedule or the stop trigger's decision, even after resume.
    // So does a send that outlived its lease: another may be deciding by now.
    if (!accepted && (!owner || stopped || (manual && job.scheduled))) {
      await db.query(
        "UPDATE webhook_delivery SET attempts=attempts+1 WHERE id=$1",
        [id],
      );
      return true;
    }
    await db.query(
      `UPDATE webhook_delivery SET attempts=attempts+1,state=$2,skipped=$3,due_at=$4 WHERE id=$1`,
      [
        id,
        accepted ? "accepted" : stop ? "skipped" : due ? "retry" : "failed",
        stop ? "off" : null,
        due,
      ],
    );
    if (!manual && !accepted && !due && !stop && !tooLarge) {
      const since = q.now();
      await updateRecord(tx, "webhook", webhook_id, {
        off_reason: "failures",
        off_since: since,
      });
      const {
        rows: [site],
      } = await db.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id=$1",
        [hook.site_id],
      );
      if (!site) throw new Error("Missing webhook site");
      const admins = await peopleWhoMay(
        db,
        site.organisation_id,
        hook.site_id,
        "setUpWebhooks",
      );
      const notices = await db.query<{
        id: string;
        person_id: string;
        email: string;
      }>(
        `WITH notices AS (INSERT INTO notification(organisation_id,person_id,site_id,kind,record_table,record_id,first_event_at,last_event_at)
      SELECT $1,person,$2,'webhook_switched_off','webhook',$3,$4,$4 FROM unnest($5::uuid[]) AS person
      RETURNING id,person_id)
      SELECT n.*,l.email FROM notices n JOIN login l ON l.person_id=n.person_id AND l.deleted_at IS NULL`,
        [site.organisation_id, hook.site_id, webhook_id, since, admins],
      );
      if (q.mailer)
        for (const notice of notices.rows) {
          // A broken mail setup must not undo switch-off or another Admin's notice.
          await db.query("SAVEPOINT webhook_mail");
          try {
            await q.mailer.enqueue(db, {
              notificationId: notice.id,
              personId: notice.person_id,
              address: notice.email,
              siteId: hook.site_id,
              kind: "webhook_switched_off",
              record: { table: "webhook", id: webhook_id },
            });
          } catch {
            await db.query("ROLLBACK TO SAVEPOINT webhook_mail");
            console.error("Webhook switch-off email not queued", notice.id);
          }
          await db.query("RELEASE SAVEPOINT webhook_mail");
        }
      await q.switchedOff?.(tx, {
        admins,
        siteId: hook.site_id,
        webhookId: webhook_id,
        deliveryId: id,
      });
    }
    return true;
  });
}

/** Whether a delivery that couldn't be claimed only waits for its receiver's turn. */
async function waits({ pool }: WebhookQueue, { deliveryId }: Resend) {
  const { rowCount } = await pool.query(
    `SELECT FROM webhook_delivery d JOIN webhook w ON w.id=d.webhook_id
     WHERE d.id=$1 AND d.claim IS NULL AND w.off_reason IS NULL AND w.deleted_at IS NULL`,
    [deliveryId],
  );
  return rowCount === 1;
}

/** Starts one due delivery for each webhook, for the worker. */
export async function startWebhooks(q: WebhookQueue) {
  // Before pruning, and never in the way of a send: the next pass tries again.
  await correctRuleRuns(q.pool).catch((error) =>
    console.error("could not correct a rule's runs:", errorKind(error)),
  );
  await q.pool.query("SELECT hum_prune_webhook_deliveries()");
  await enqueue(q);
  return (await claim(q)).map(async (job) =>
    finish(q, job, undefined, await tried(q, job)),
  );
}

/**
 * Sends one delivery again for an Admin the caller has authorized. `sent`
 * whatever the answer. `unreached`: it was too late to start, or Hum couldn't
 * build it.
 */
export async function resendWebhook(
  q: WebhookQueue,
  resend: Resend,
): Promise<"sent" | "skipped" | "unreached"> {
  const until = resend.startBy ?? Date.now() + TURN_MS;
  while (Date.now() < until) {
    const [job] = await claim(q, resend);
    if (job) {
      const answer = await tried(q, job, resend);
      const sent = await finish(q, job, resend, answer);
      if (sent) return "sent";
      return answer === "unbuilt" ? "unreached" : "skipped";
    }
    if (!(await waits(q, resend))) return "skipped";
    await delay(100);
  }
  return "unreached";
}

/** One pass, or one resend, to its end. Returns how many it claimed or sent. */
export async function drainWebhooks(q: WebhookQueue, resend?: Resend) {
  if (resend) return Number((await resendWebhook(q, resend)) === "sent");
  const started = await startWebhooks(q);
  // Each to its end, whatever became of another.
  const ends = await Promise.allSettled(started);
  const failed = ends.find((end) => end.status === "rejected");
  if (failed) throw failed.reason;
  await correctRuleRuns(q.pool);
  return started.length;
}
