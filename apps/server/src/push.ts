import { createHmac, randomUUID } from "node:crypto";
import { updateRecord, withActor } from "@hum/db";
import {
  creditedWords,
  isPushMode,
  type NotificationKind,
  notificationPushBody,
  type PushMode,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldAt, mayDo, rolesOf } from "./access.ts";
import { stillTold } from "./approval-notices.ts";
import type { Identity } from "./auth.ts";
import {
  decodeCursor,
  encodeCursor,
  hasInbox,
  type NotificationsService,
  type NotificationView,
} from "./notification-inbox.ts";
import {
  keptQuietFor,
  lockNotices,
  PUSH_STANDS,
  type PushCandidate,
  sharesPush,
  UUID_TEXT,
} from "./notifications.ts";
import {
  type PushPlatform,
  RELAY_TOKEN,
  type RelayPacket,
  WAKE_RECEIPT_HEADER,
} from "./push-relay.ts";
import { pushDecisions } from "./push-rules.ts";
import { isSealedKey, sealText } from "./push-sealed.ts";

/**
 * Push from a self-hosted Hum (#414, Notifications rule 10). The server
 * never hands record words to the relay: each notification that may push
 * becomes one wake per signed-in phone, and the relay gets only the phone's
 * token, the wake's random ID, the opaque iOS scope and, in sealed mode,
 * ciphertext only that phone can open. The phone can fetch the text with
 * `GET /api/push/wakes/:id` on its own session, or show the placeholder.
 *
 * An Admin picks the mode for the whole server: `fetch` (default), `sealed`
 * or `off`. A phone that registered no sealed key gets a fetch wake in sealed
 * mode. Push wakes are the notifications class (rule 11): no audit entry,
 * gone with their notification after 90 days.
 */

export { isPushMode, type PushMode, pushModes } from "@hum/session";

/** Sends one packet to the relay Hum Cloud runs. */
export interface RelayClient {
  send(
    packet: RelayPacket,
    queued?: { beginLegacySend(): Promise<boolean> },
  ): Promise<boolean | { failure: PushFailure }>;
  iosScope?(deviceId: string): string;
}

export type PushFailure =
  | "relay_unreachable"
  | "relay_rate_limited"
  | "invalid_device";

export interface WakeText {
  title: string;
  body: string;
}

export interface WakeView {
  wake_id: string;
  text: WakeText;
  notification: NotificationView;
}

/** Where one wake got to (rule 11): the phone fetched it, else the relay call's outcome. */
export const pushLogStatuses = [
  "pending",
  "sent",
  "failed",
  "delivered",
] as const;
export type PushLogStatus = (typeof pushLogStatuses)[number];

export const PUSH_LOG_PAGE_SIZE = 50;
export const PUSH_LOG_PAGE_MAX = 200;

/** One wake in the delivery log: who, which phone, what about, never its words. */
export interface PushLogEntry {
  wake_id: string;
  created_at: string;
  person: { id: string; name: string };
  platform: PushPlatform;
  mode: "sealed" | "wake_only";
  status: PushLogStatus;
  sent_at: string | null;
  delivered_at: string | null;
  notification: { kind: string; record_table: string; record_id: string };
}

export interface PushLogPage {
  wakes: PushLogEntry[];
  /** Pass as `before` for the next page; null at the end. */
  next: string | null;
}

export interface PushLogQuery {
  before: string | null;
  limit: number;
  person_id: string | null;
  status: PushLogStatus | null;
}

export type PushError = {
  error: "no_inbox" | "not_phone" | "bad_request" | "not_found" | "forbidden";
};

export interface PushService {
  /** The calling phone session's push token, and its sealed key when it has one. */
  register(
    who: Identity,
    body: { platform: PushPlatform; token: string; sealed_key: string | null },
  ): Promise<{ ok: true; scope?: string } | PushError>;
  /** Stops pushes to the calling phone session. */
  unregister(who: Identity): Promise<{ ok: true } | PushError>;
  /** The text behind a wake, for the phone it was sent to. */
  wake(who: Identity, wakeId: string): Promise<WakeView | PushError>;
  /** The server mode shown to the person on their own notification settings. */
  modeForPerson(personId: string): Promise<PushMode | null>;
  mode(personId: string): Promise<{ mode: PushMode } | PushError>;
  setMode(
    personId: string,
    mode: PushMode,
  ): Promise<{ mode: PushMode } | PushError>;
  /** The organisation's delivery log of the last 90 days, newest first (rule 11). */
  log(personId: string, query: PushLogQuery): Promise<PushLogPage | PushError>;
  enqueue(
    db: Pool | PoolClient,
    candidates: readonly PushCandidate[],
  ): Promise<void>;
  dispatchReady(): Promise<{ sent: number; failed: number }>;
  /** Queues candidates and runs one delivery pass. */
  send(
    candidates: readonly PushCandidate[],
  ): Promise<{ sent: number; failed: number }>;
}

// Room for the sealed body in the relay's 3072-character bound.
const TITLE_MAX = 160;
const BODY_MAX = 240;

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** The push's two lines (rule 8): code and title, then what happened. */
export function wakeText(view: NotificationView): WakeText {
  const title = [view.code, view.title].filter(Boolean).join(" ");
  return {
    // The words are cut, never the name of the program that wrote them.
    title: creditedWords(title, view.title_by, TITLE_MAX),
    // A push has no who line, so a mention or comment names its writer here.
    body: clip(
      notificationPushBody(view.what.kind, {
        ...view.what.params,
        who: view.actor?.name ?? null,
      }),
      BODY_MAX,
    ),
  };
}

/** What a sealed wake carries: its two lines and what a tap opens. */
export function sealedPlaintext(
  view: NotificationView,
  scope?: string,
): string {
  return JSON.stringify({
    ...wakeText(view),
    ...(scope && { scope }),
    notification_id: view.id,
    record_table: view.record_table,
    record_id: view.record_id,
    // A tap opens the record at its own site and names it while it loads.
    site_id: view.site_id,
    code: view.code,
    // A push that asks for an approval opens that approval instead.
    ...(view.kind === "approval_waiting" && { approval_id: view.approval_id }),
  });
}

interface LogRow {
  id: string;
  cursor_at: string;
  created_at: Date;
  person_id: string;
  name: string;
  platform: PushPlatform;
  sealed: boolean;
  status: PushLogStatus;
  sent_at: Date | null;
  fetched_at: Date | null;
  kind: string;
  record_table: string;
  record_id: string;
}

interface PendingWake {
  id: string;
  notification_id: string;
  record_id: string;
  person_id: string;
  push_device_id: string;
  attempt_count: number;
  event_kind: NotificationKind;
  due_shift_end: Date | null;
}

interface ActiveDevice {
  platform: PushPlatform;
  token: string;
  device_id: string;
  sealed_key: string | null;
  push_from_server: PushMode;
}

const PUSH_BATCH_SIZE = 16;
const PUSH_CLAIM_SECONDS = 30;

export function createPushService({
  pool,
  notifications,
  relay,
  now = () => new Date(),
}: {
  pool: Pool;
  notifications: NotificationsService;
  /** The relay this self-hosted server sends through; none sends nothing. */
  relay: RelayClient | null;
  now?: () => Date;
}): PushService {
  async function serverMode(organisationId: string): Promise<PushMode> {
    const res = await pool.query<{ push_from_server: string }>(
      "SELECT push_from_server FROM organisation WHERE id = $1",
      [organisationId],
    );
    const mode = res.rows[0]?.push_from_server;
    return isPushMode(mode) ? mode : "fetch";
  }

  async function organisationOf(personId: string): Promise<string | null> {
    const res = await pool.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM person WHERE id = $1 AND deleted_at IS NULL",
      [personId],
    );
    return res.rows[0]?.organisation_id ?? null;
  }

  async function modeForPerson(personId: string): Promise<PushMode | null> {
    const organisationId = await organisationOf(personId);
    return organisationId ? serverMode(organisationId) : null;
  }

  async function mayChooseMode(personId: string): Promise<boolean> {
    const person = (await rolesOf(pool, [personId])).get(personId);
    // A server-wide choice: a company role that sets notification defaults.
    return !!person && mayDo(heldAt(person, null), "setNotificationDefaults");
  }

  /**
   * One wake per notification and phone. A rejection takes over one that never
   * got through, under the same ID, so the relay still delivers it once.
   */
  async function enqueue(
    db: Pool | PoolClient,
    candidates: readonly PushCandidate[],
  ): Promise<void> {
    if (!relay) return;
    for (const candidate of candidates) {
      await db.query(
        `INSERT INTO push_wake AS w (
           notification_id, push_device_id, person_id, sealed, attempt_id,
           event_kind, sealed_key_missing, next_attempt_at, attempt_count, send_count,
           due_shift_end
         )
         SELECT $1, d.id, d.person_id,
                o.push_from_server = 'sealed' AND d.sealed_key IS NOT NULL,
                $2, $3, o.push_from_server = 'sealed' AND d.sealed_key IS NULL,
                now(), 0, 0, $5
         FROM push_device d
         JOIN auth_session s ON s.id = d.auth_session_id AND s.deleted_at IS NULL
         JOIN person p ON p.id = d.person_id
                      AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
         JOIN organisation o ON o.id = p.organisation_id AND o.push_from_server <> 'off'
         WHERE d.person_id = $4 AND d.ended_at IS NULL
         ON CONFLICT (notification_id, push_device_id)
           WHERE attempt_count IS NOT NULL DO UPDATE
           SET event_kind = excluded.event_kind, attempt_id = excluded.attempt_id,
               next_attempt_at = excluded.next_attempt_at
           WHERE excluded.event_kind = 'approval_rejected'
             AND (${PUSH_STANDS}) IS NOT TRUE`,
        [
          candidate.notification_id,
          randomUUID(),
          candidate.kind,
          candidate.person_id,
          candidate.due_shift_end ?? null,
        ],
      );
    }
  }

  async function claim(): Promise<PendingWake | undefined> {
    const { rows } = await pool.query<PendingWake>(
      `WITH due AS (
         SELECT id FROM push_wake
         WHERE next_attempt_at <= now()
         ORDER BY next_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
       )
       UPDATE push_wake w SET
         next_attempt_at = clock_timestamp() + make_interval(secs => $1),
         attempt_count = w.attempt_count + 1
       FROM due WHERE w.id = due.id
       RETURNING w.id, w.notification_id, w.person_id, w.push_device_id,
                 (SELECT n.record_id FROM notification n WHERE n.id = w.notification_id),
                 w.attempt_count, w.event_kind, w.due_shift_end`,
      [PUSH_CLAIM_SECONDS],
    );
    return rows[0];
  }

  /** Ends a wake that didn't get through with `sql`, and hands its push on. */
  async function giveUp(
    wake: PendingWake,
    sql: string,
    values: unknown[],
  ): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await lockNotices(client, wake.person_id, wake.record_id);
      await client.query(sql, values);
      await enqueue(client, await keptQuietFor(client, wake.notification_id));
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function activeDevice(
    wake: PendingWake,
  ): Promise<ActiveDevice | undefined> {
    const { rows } = await pool.query<ActiveDevice>(
      `SELECT d.platform, d.token, d.sealed_key, s.device_id, o.push_from_server
       FROM push_device d
       JOIN auth_session s ON s.id = d.auth_session_id AND s.deleted_at IS NULL
       JOIN person p ON p.id = d.person_id
                    AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       JOIN organisation o ON o.id = p.organisation_id AND o.push_from_server <> 'off'
       WHERE d.id = $1 AND d.ended_at IS NULL`,
      [wake.push_device_id],
    );
    return rows[0];
  }

  /**
   * What a wake tells its person now; null once it shouldn't. A rejection's
   * wake speaks only of the rejection, whatever else its row took in.
   */
  async function viewOf({
    person_id,
    notification_id,
    event_kind,
  }: Pick<PendingWake, "person_id" | "notification_id" | "event_kind">) {
    const only =
      event_kind === "approval_rejected"
        ? ("approval_rejected" as const)
        : null;
    return (await stillTold(pool, person_id, notification_id, only))
      ? notifications.get(person_id, notification_id, { only })
      : null;
  }

  async function dispatchReady(): Promise<{ sent: number; failed: number }> {
    let sent = 0;
    let failed = 0;
    if (!relay) return { sent, failed };

    for (let n = 0; n < PUSH_BATCH_SIZE; n++) {
      const wake = await claim();
      if (!wake) break;
      const view = await viewOf(wake);
      const device =
        view && !("error" in view) ? await activeDevice(wake) : undefined;
      const at = now();
      const withinShift = !wake.due_shift_end || at < wake.due_shift_end;
      const decision =
        view && !("error" in view) && device && withinShift
          ? (
              await pushDecisions(
                pool,
                wake.event_kind,
                view.site_id,
                [wake.person_id],
                at,
              )
            ).get(wake.person_id)
          : "off";
      if (!view || "error" in view || !device || decision !== "push") {
        // A push that waits is held once, not again for each row that shared it.
        await giveUp(
          wake,
          `WITH stopped AS (
             UPDATE push_wake SET next_attempt_at = NULL
             WHERE id = $1 AND attempt_count = $2
             RETURNING notification_id
           )
           UPDATE notification n SET push_held_at = coalesce(n.push_held_at, $3)
           FROM stopped WHERE n.id = stopped.notification_id AND $4
             AND NOT EXISTS (
               SELECT 1 FROM push_wake w
               WHERE w.notification_id = n.id AND (w.outcome = 'sent' OR w.fetched_at IS NOT NULL)
             )
             AND NOT EXISTS (
               SELECT 1 FROM notification h
               WHERE ${sharesPush("n", "h")} AND h.push_held_at IS NOT NULL
             )`,
          [wake.id, wake.attempt_count, at, decision === "held"],
        );
        continue;
      }

      const scope =
        device.platform === "ios"
          ? relay.iosScope?.(device.device_id)
          : undefined;
      const key =
        device.push_from_server === "sealed" ? device.sealed_key : null;
      const started = await pool.query(
        `UPDATE push_wake SET next_attempt_at = clock_timestamp() + make_interval(secs => $3),
                             send_count = send_count + 1
         WHERE id = $1 AND attempt_count = $2 AND next_attempt_at > clock_timestamp()`,
        [wake.id, wake.attempt_count, PUSH_CLAIM_SECONDS],
      );
      if (started.rowCount !== 1) continue;
      let legacy = false;
      const beginLegacySend = async () => {
        if (wake.attempt_count !== 1) return false;
        const marked = await pool.query(
          `UPDATE push_wake SET next_attempt_at = NULL, outcome = 'failed'
           WHERE id = $1 AND attempt_count = $2 AND next_attempt_at > clock_timestamp()`,
          [wake.id, wake.attempt_count],
        );
        legacy = marked.rowCount === 1;
        return legacy;
      };
      let result: Awaited<ReturnType<RelayClient["send"]>>;
      try {
        result = await relay.send(
          {
            platform: device.platform,
            token: device.token,
            wake_id: wake.id,
            ...(scope && { scope }),
            envelope: key
              ? {
                  mode: "sealed",
                  ciphertext: sealText(
                    key,
                    wake.id,
                    sealedPlaintext(view, scope),
                  ),
                }
              : { mode: "wake_only" },
          },
          { beginLegacySend },
        );
      } catch {
        result = { failure: "relay_unreachable" };
      }

      const failure = typeof result === "object" ? result.failure : null;
      const retrySeconds =
        !legacy &&
        (failure === "relay_unreachable" || failure === "relay_rate_limited")
          ? Math.min(3600, 60 * 2 ** Math.min(wake.attempt_count - 1, 6))
          : null;
      const tried = `UPDATE push_wake SET outcome = $3, failure = $4, sent_at = now(),
           next_attempt_at = now() + make_interval(secs => $5),
           sealed = $6, sealed_key_missing = $7
         WHERE id = $1 AND attempt_count = $2`;
      const values = [
        wake.id,
        wake.attempt_count,
        result === true ? "sent" : "failed",
        failure,
        retrySeconds,
        key !== null,
        device.push_from_server === "sealed" && !key,
      ];
      if (result === true || retrySeconds !== null)
        await pool.query(tried, values);
      else await giveUp(wake, tried, values);
      if (result === true) sent++;
      else failed++;
    }
    return { sent, failed };
  }

  return {
    modeForPerson,
    enqueue,
    dispatchReady,

    async register(who, { platform, token, sealed_key }) {
      if (who.client !== "phone" || !who.session_id)
        return { error: "not_phone" };
      if (
        !RELAY_TOKEN.test(token) ||
        (sealed_key !== null && !isSealedKey(sealed_key))
      )
        return { error: "bad_request" };
      const person = (await rolesOf(pool, [who.person_id])).get(who.person_id);
      if (!hasInbox(person)) return { error: "no_inbox" };
      await pool.query(
        `INSERT INTO push_device (organisation_id, person_id, auth_session_id,
                                  platform, token, sealed_key)
         SELECT p.organisation_id, p.id, $2, $3, $4, $5 FROM person p WHERE p.id = $1
         ON CONFLICT (auth_session_id) DO UPDATE
           SET platform = excluded.platform, token = excluded.token,
               sealed_key = excluded.sealed_key, ended_at = NULL, updated_at = now()`,
        [who.person_id, who.session_id, platform, token, sealed_key],
      );
      const scope =
        platform === "ios" ? relay?.iosScope?.(who.device_id) : undefined;
      return { ok: true, ...(scope && { scope }) };
    },

    async unregister(who) {
      if (who.client !== "phone" || !who.session_id)
        return { error: "not_phone" };
      await pool.query(
        `UPDATE push_device SET ended_at = now(), updated_at = now()
         WHERE auth_session_id = $1 AND ended_at IS NULL`,
        [who.session_id],
      );
      return { ok: true };
    },

    async wake(who, wakeId) {
      if (who.client !== "phone" || !who.session_id)
        return { error: "not_phone" };
      if (!UUID_TEXT.test(wakeId)) return { error: "not_found" };
      // Only the phone the wake was sent to, on the session that registered it.
      const res = await pool.query<
        Pick<PendingWake, "person_id" | "notification_id" | "event_kind">
      >(
        `SELECT w.person_id, w.notification_id, w.event_kind FROM push_wake w
         JOIN push_device d ON d.id = w.push_device_id
         WHERE w.id = $1 AND d.auth_session_id = $2 AND w.person_id = $3`,
        [wakeId.toLowerCase(), who.session_id, who.person_id],
      );
      const wake = res.rows[0];
      const view = wake ? await viewOf(wake) : null;
      if (!view || "error" in view) return { error: "not_found" };
      await pool.query(
        "UPDATE push_wake SET fetched_at = coalesce(fetched_at, now()) WHERE id = $1",
        [wakeId.toLowerCase()],
      );
      return {
        wake_id: wakeId.toLowerCase(),
        text: wakeText(view),
        notification: view,
      };
    },

    async mode(personId) {
      if (!(await mayChooseMode(personId))) return { error: "forbidden" };
      const mode = await modeForPerson(personId);
      return mode === null ? { error: "forbidden" } : { mode };
    },

    async setMode(personId, mode) {
      if (!(await mayChooseMode(personId))) return { error: "forbidden" };
      const organisationId = await organisationOf(personId);
      if (!organisationId) return { error: "forbidden" };
      // A setting, not a notification: the record trigger audits it.
      if ((await serverMode(organisationId)) !== mode)
        await withActor(pool, personId, (tx) =>
          updateRecord(tx, "organisation", organisationId, {
            push_from_server: mode,
          }),
        );
      return { mode };
    },

    async log(personId, { before, limit, person_id, status }) {
      if (!(await mayChooseMode(personId))) return { error: "forbidden" };
      const organisationId = await organisationOf(personId);
      if (!organisationId) return { error: "forbidden" };
      const cursor = before === null ? null : decodeCursor(before);
      if (before !== null && cursor === null) return { error: "bad_request" };
      // The retention sweep removes older wakes with their notification.
      const res = await pool.query<LogRow>(
        `SELECT * FROM (
           SELECT w.id, w.created_at, w.sent_at, w.fetched_at, w.sealed,
                  w.person_id, p.name, d.platform,
                  n.kind, n.record_table, n.record_id,
                  to_char(w.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
                  CASE WHEN w.fetched_at IS NOT NULL THEN 'delivered'
                       ELSE coalesce(w.outcome, 'pending') END AS status
           FROM push_wake w
           JOIN person p ON p.id = w.person_id
           JOIN push_device d ON d.id = w.push_device_id
           JOIN notification n ON n.id = w.notification_id
           WHERE p.organisation_id = $1
             AND w.created_at > now() - interval '90 days'
             AND NOT (w.attempt_count IS NOT NULL AND w.outcome IS NULL
                      AND w.next_attempt_at IS NULL)
             AND ($2::uuid IS NULL OR w.person_id = $2::uuid)
             AND ($3::timestamptz IS NULL OR (w.created_at, w.id) < ($3::timestamptz, $4::uuid))
         ) log
         WHERE $5::text IS NULL OR log.status = $5::text
         ORDER BY created_at DESC, id DESC
         LIMIT $6`,
        [
          organisationId,
          person_id,
          cursor?.at ?? null,
          cursor?.id ?? null,
          status,
          limit + 1,
        ],
      );
      const page = res.rows.slice(0, limit);
      const last = page.at(-1);
      return {
        wakes: page.map((row) => ({
          wake_id: row.id,
          created_at: row.created_at.toISOString(),
          person: { id: row.person_id, name: row.name },
          platform: row.platform,
          mode: row.sealed ? "sealed" : "wake_only",
          status: row.status,
          sent_at: row.sent_at?.toISOString() ?? null,
          delivered_at: row.fetched_at?.toISOString() ?? null,
          notification: {
            kind: row.kind,
            record_table: row.record_table,
            record_id: row.record_id,
          },
        })),
        next:
          res.rows.length > limit && last
            ? encodeCursor(last.cursor_at, last.id)
            : null,
      };
    },

    async send(candidates) {
      await enqueue(pool, candidates);
      return dispatchReady();
    },
  };
}

const transportCodes = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);

function relayTransportFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError)
    return error.errors.some(relayTransportFailure);
  if (
    "code" in error &&
    typeof error.code === "string" &&
    (transportCodes.has(error.code) ||
      error.code.startsWith("ERR_TLS_") ||
      error.code.startsWith("CERT_") ||
      error.code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
      error.code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
      error.code === "SELF_SIGNED_CERT_IN_CHAIN")
  )
    return true;
  return relayTransportFailure(error.cause);
}

async function relayError(res: Response): Promise<unknown> {
  if (
    res.ok ||
    res.status === 429 ||
    res.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return null;
  const body: unknown = await res.json().catch(() => null);
  return body && typeof body === "object" && "error" in body
    ? body.error
    : null;
}

/** Sends HTTPS wakes with the install key, using receipt-backed v2 for queued wakes. */
export function createHttpRelayClient({
  url,
  key,
  timeoutMs = 5000,
  fetchImpl = fetch,
}: {
  url: string;
  key: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): RelayClient & Required<Pick<RelayClient, "iosScope">> {
  const base = url.endsWith("/") ? url : `${url}/`;
  const legacyEndpoint = new URL("v1/wake", base);
  const receiptEndpoint = new URL("v2/wake", base);
  if (legacyEndpoint.protocol !== "https:")
    throw new Error("The push relay URL must use HTTPS.");
  const post = (endpoint: URL, packet: RelayPacket, signal: AbortSignal) =>
    fetchImpl(endpoint, {
      method: "POST",
      headers: {
        // i18n-ignore: an HTTP auth scheme, not words for a person
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(packet),
      signal,
      ...(endpoint === receiptEndpoint && { redirect: "error" }),
    });
  return {
    iosScope: (deviceId) =>
      createHmac("sha256", key)
        // i18n-ignore: domain separator for deriving the opaque APNs scope
        .update("hum:push:ios-scope:v1\0")
        .update(deviceId)
        .digest("hex"),
    async send(packet, queued) {
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        let endpoint = queued ? receiptEndpoint : legacyEndpoint;
        let res = await post(endpoint, packet, signal);
        if (queued && res.status === 404) {
          // Only a first attempt can downgrade, and the durable claim must
          // become non-retryable before the legacy relay sees the packet.
          if (!(await queued.beginLegacySend()))
            return { failure: "relay_unreachable" };
          endpoint = legacyEndpoint;
          res = await post(endpoint, packet, signal);
        }
        let error = await relayError(res);
        // Older relays reject the new field before forwarding. Retry once
        // with the original packet so older deployments still show a wake.
        if (packet.scope && res.status === 400 && error === "unknown_field") {
          const { scope: _scope, ...legacy } = packet;
          res = await post(endpoint, legacy, signal);
          error = await relayError(res);
        }
        if (res.ok)
          return endpoint === receiptEndpoint &&
            res.headers.get(WAKE_RECEIPT_HEADER) !== "1"
            ? { failure: "relay_unreachable" }
            : true;
        if (res.status === 429) return { failure: "relay_rate_limited" };
        if (error === "invalid_device") return { failure: "invalid_device" };
        if (error === "provider_failed" || error === "platform_unavailable")
          return { failure: "relay_unreachable" };
        return false;
      } catch (err) {
        if (signal.aborted || relayTransportFailure(err))
          return { failure: "relay_unreachable" };
        throw err;
      }
    },
  };
}
