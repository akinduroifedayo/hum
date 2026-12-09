import {
  isPushScope,
  isSealedText,
  PUSH_DATA_KEYS,
  pushPlaceholder,
  WAKE_ID,
} from "@hum/session";

// The relay sees a platform, a device token, an opaque wake ID, an optional APNs source scope and, in
// sealed mode, ciphertext only the phone can open. It has no record model: anything else
// in a packet is refused, never dropped, so record words can't ride along.

type RelayEnvelope =
  | { mode: "wake_only" }
  | { mode: "sealed"; ciphertext: string };

export type PushPlatform = "ios" | "android";

export type RelayPacket = {
  /** Which push service delivers it: Apple's or Google's. */
  readonly platform: PushPlatform;
  readonly token: string;
  readonly wake_id: string;
  readonly scope?: string;
  readonly envelope: RelayEnvelope;
};

export interface PushProvider {
  forward(packet: RelayPacket): Promise<void>;
}

export type RelayRefusal =
  | "not_object"
  | "unknown_field"
  | "bad_platform"
  | "bad_token"
  | "bad_wake_id"
  | "bad_scope"
  | "bad_envelope";

const PACKET_KEYS = ["platform", "token", "wake_id", "envelope", "scope"];
export const RELAY_TOKEN = /^[A-Za-z0-9_.:-]{16,1024}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((k) => keys.includes(k));
}

function parseEnvelope(raw: unknown): RelayEnvelope | null {
  if (!isObject(raw)) return null;
  if (raw.mode === "wake_only" && onlyKeys(raw, ["mode"]))
    return { mode: "wake_only" };
  if (
    raw.mode === "sealed" &&
    onlyKeys(raw, ["mode", "ciphertext"]) &&
    isSealedText(raw.ciphertext)
  )
    return { mode: "sealed", ciphertext: raw.ciphertext };
  return null;
}

function parseRelayPacket(raw: unknown): RelayPacket | { error: RelayRefusal } {
  if (!isObject(raw)) return { error: "not_object" };
  if (!onlyKeys(raw, PACKET_KEYS)) return { error: "unknown_field" };
  const { platform, token, wake_id } = raw;
  if (platform !== "ios" && platform !== "android")
    return { error: "bad_platform" };
  if (typeof token !== "string" || !RELAY_TOKEN.test(token))
    return { error: "bad_token" };
  if (typeof wake_id !== "string" || !WAKE_ID.test(wake_id))
    return { error: "bad_wake_id" };
  const scope = raw.scope;
  if ("scope" in raw && (platform !== "ios" || !isPushScope(scope)))
    return { error: "bad_scope" };
  const envelope = parseEnvelope(raw.envelope);
  if (!envelope) return { error: "bad_envelope" };
  return {
    platform,
    token,
    wake_id,
    envelope,
    ...(isPushScope(scope) && { scope }),
  };
}

/** Hands a packet to the provider once registration and rate limits pass. */
export async function relayWake(
  provider: PushProvider,
  raw: unknown,
): Promise<{ ok: true } | { ok: false; error: RelayRefusal }> {
  const packet = parseRelayPacket(raw);
  if ("error" in packet) return { ok: false, error: packet.error };
  await provider.forward(packet);
  return { ok: true };
}

/**
 * What the relay hands Apple or Google for a packet. APNs gets a visible
 * alert with the placeholder words and `mutable-content`, so the phone's
 * notification service extension can swap in the real text, and every Hum
 * push shares one thread. No collapse ID: it would make a push that did get
 * its text replace, or be replaced by, a placeholder; the extension keeps
 * placeholders to one instead. FCM gets a data-only message at high priority,
 * so the app wakes and posts the notification itself.
 */
export type ProviderMessage =
  | {
      platform: "ios";
      token: string;
      headers: { "apns-push-type": "alert"; "apns-priority": "10" };
      payload: {
        aps: {
          alert: { title: string; body: string };
          "mutable-content": 1;
          "thread-id": "hum";
          sound: "default";
        };
      } & PushData & { hum_scope?: string };
    }
  | {
      platform: "android";
      message: {
        token: string;
        data: PushData;
        android: { priority: "high" };
      };
    };

type PushData = { hum_wake: string; hum_sealed?: string };

export function providerMessage(packet: RelayPacket): ProviderMessage {
  const data: PushData = {
    [PUSH_DATA_KEYS.wake]: packet.wake_id,
    ...(packet.envelope.mode === "sealed"
      ? { [PUSH_DATA_KEYS.sealed]: packet.envelope.ciphertext }
      : {}),
  };
  if (packet.platform === "android")
    return {
      platform: "android",
      message: { token: packet.token, data, android: { priority: "high" } },
    };
  return {
    platform: "ios",
    token: packet.token,
    headers: { "apns-push-type": "alert", "apns-priority": "10" },
    payload: {
      aps: {
        alert: pushPlaceholder(),
        "mutable-content": 1,
        "thread-id": "hum",
        sound: "default",
      },
      ...data,
      ...(packet.scope && { [PUSH_DATA_KEYS.scope]: packet.scope }),
    },
  };
}
