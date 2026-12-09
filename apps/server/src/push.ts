import { updateRecord, withActor } from "@hum/db";
import { isPushMode, notificationWhat, type PushMode } from "@hum/session";
import type { Pool } from "pg";
import { heldAt, mayDo, rolesOf } from "./access.ts";
import type { Identity } from "./auth.ts";
import {
  hasInbox,
  type NotificationsService,
  type NotificationView,
} from "./notification-inbox.ts";
import type { PushCandidate } from "./notifications.ts";
import { UUID_TEXT } from "./notifications.ts";
import {
  type PushPlatform,
  RELAY_TOKEN,
  type RelayPacket,
} from "./push-relay.ts";
import { isSealedKey, sealText } from "./push-sealed.ts";

/**
 * Push from a self-hosted Hum (#414, Notifications rule 10). The server
 * never hands record words to the relay: each new notification that may push
 * becomes one wake per signed-in phone, and the relay gets only the phone's
 * token, the wake's random ID and, in sealed mode, ciphertext only that phone
 * can open. The phone then fetches the text with `GET /api/push/wakes/:id`
 * on its own session, or shows "New activity in Hum" when it can't.
 *
 * An Admin picks the mode for the whole server: `fetch` (default), `sealed`
 * or `off`. A phone that registered no sealed key gets a fetch wake in sealed
 * mode. Push wakes are the notifications class (rule 11): no audit entry,
 * gone with their notification after 90 days.
 */

export { isPushMode, type PushMode, pushModes } from "@hum/session";

/** Sends one packet to the relay Hum Cloud runs. */
export interface RelayClient {
  send(packet: RelayPacket): Promise<boolean>;
}

export interface WakeText {
  title: string;
  body: string;
}

export interface WakeView {
  wake_id: string;
  text: WakeText;
  notification: NotificationView;
}

export type PushError = {
  error: "no_inbox" | "not_phone" | "bad_request" | "not_found" | "forbidden";
};

export interface PushService {
  /** The calling phone session's push token, and its sealed key when it has one. */
  register(
    who: Identity,
    body: { platform: PushPlatform; token: string; sealed_key: string | null },
  ): Promise<{ ok: true } | PushError>;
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
  /** Hands each candidate's wakes to the relay; returns how many went. */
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
    title: clip(title, TITLE_MAX),
    // A push has no who line, so a mention or comment names its writer here.
    body: clip(
      notificationWhat(view.what.kind, {
        ...view.what.params,
        who: view.actor?.name ?? null,
      }),
      BODY_MAX,
    ),
  };
}

/** What a sealed wake carries: its two lines and what a tap opens. */
export function sealedPlaintext(view: NotificationView): string {
  return JSON.stringify({
    ...wakeText(view),
    notification_id: view.id,
    record_table: view.record_table,
    record_id: view.record_id,
    // A tap opens the record at its own site and names it while it loads.
    site_id: view.site_id,
    code: view.code,
  });
}

interface DeviceRow {
  id: string;
  platform: PushPlatform;
  token: string;
  sealed_key: string | null;
}

export function createPushService({
  pool,
  notifications,
  relay,
}: {
  pool: Pool;
  notifications: NotificationsService;
  /** The relay this self-hosted server sends through; none sends nothing. */
  relay: RelayClient | null;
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

  async function pushTo(
    candidate: PushCandidate,
    mode: PushMode,
  ): Promise<{ sent: number; failed: number }> {
    const devices = await pool.query<DeviceRow>(
      `SELECT d.id, d.platform, d.token, d.sealed_key
       FROM push_device d
       JOIN auth_session s ON s.id = d.auth_session_id AND s.deleted_at IS NULL
       JOIN person p ON p.id = d.person_id
                    AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       WHERE d.person_id = $1 AND d.ended_at IS NULL`,
      [candidate.person_id],
    );
    if (devices.rows.length === 0) return { sent: 0, failed: 0 };
    let sent = 0;
    let failed = 0;
    for (const device of devices.rows) {
      // A previous device's relay call may have waited while access changed.
      const view = await notifications.get(
        candidate.person_id,
        candidate.notification_id,
      );
      if (!view || "error" in view) break;

      const sealed = mode === "sealed" && device.sealed_key !== null;
      const text = sealed ? sealedPlaintext(view) : null;
      const made = await pool.query<{ id: string }>(
        `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [candidate.notification_id, device.id, candidate.person_id, sealed],
      );
      const wakeId = made.rows[0]?.id as string;
      const packet: RelayPacket = {
        platform: device.platform,
        token: device.token,
        wake_id: wakeId,
        envelope: sealed
          ? {
              mode: "sealed",
              ciphertext: sealText(
                device.sealed_key as string,
                wakeId,
                text as string,
              ),
            }
          : { mode: "wake_only" },
      };
      let ok = false;
      try {
        ok = (await relay?.send(packet)) ?? false;
      } catch (err) {
        console.error("could not reach the push relay:", err);
      }
      await pool.query(
        "UPDATE push_wake SET outcome = $2, sent_at = now() WHERE id = $1",
        [wakeId, ok ? "sent" : "failed"],
      );
      if (ok) sent++;
      else failed++;
    }
    return { sent, failed };
  }

  return {
    modeForPerson,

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
      return { ok: true };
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
      const res = await pool.query<{ notification_id: string }>(
        `SELECT w.notification_id FROM push_wake w
         JOIN push_device d ON d.id = w.push_device_id
         WHERE w.id = $1 AND d.auth_session_id = $2 AND w.person_id = $3`,
        [wakeId.toLowerCase(), who.session_id, who.person_id],
      );
      const notificationId = res.rows[0]?.notification_id;
      if (!notificationId) return { error: "not_found" };
      const view = await notifications.get(who.person_id, notificationId);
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

    async send(candidates) {
      let sent = 0;
      let failed = 0;
      if (!relay || candidates.length === 0) return { sent, failed };
      const modes = new Map<string, PushMode>();
      for (const candidate of candidates) {
        const organisationId = await organisationOf(candidate.person_id);
        if (!organisationId) continue;
        let mode = modes.get(organisationId);
        if (!mode) {
          mode = await serverMode(organisationId);
          modes.set(organisationId, mode);
        }
        if (mode === "off") continue;
        try {
          const result = await pushTo(candidate, mode);
          sent += result.sent;
          failed += result.failed;
        } catch (err) {
          console.error(
            `could not push notification ${candidate.notification_id}:`,
            err,
          );
        }
      }
      return { sent, failed };
    },
  };
}

/** The relay over HTTPS: `POST <url>/v1/wake` with this install's key. */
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
}): RelayClient {
  const endpoint = new URL("v1/wake", url.endsWith("/") ? url : `${url}/`);
  if (endpoint.protocol !== "https:")
    throw new Error("The push relay URL must use HTTPS.");
  return {
    async send(packet) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          // i18n-ignore: an HTTP auth scheme, not words for a person
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(packet),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return res.ok;
    },
  };
}
