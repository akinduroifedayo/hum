import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import http2 from "node:http2";
import { performance } from "node:perf_hooks";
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

/**
 * What a provider made of a packet: handed over, the device token is dead or
 * belongs elsewhere (the server forgets that phone), or this relay has no
 * sender for the platform. Any other failure throws.
 */
export type ForwardOutcome = "sent" | "invalid_device" | "platform_unavailable";

export interface PushProvider {
  forward(packet: RelayPacket): Promise<ForwardOutcome>;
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
export const WAKE_RECEIPT_HEADER = "x-hum-wake-receipt";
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

/**
 * Hands a packet to the provider. The relay app calls it once the install's
 * key and rate limit pass (`relay-app.ts`).
 */
export async function relayWake(
  provider: PushProvider,
  raw: unknown,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: RelayRefusal | Exclude<ForwardOutcome, "sent">;
    }
> {
  const packet = parseRelayPacket(raw);
  if ("error" in packet) return { ok: false, error: packet.error };
  const outcome = await provider.forward(packet);
  return outcome === "sent" ? { ok: true } : { ok: false, error: outcome };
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

// Apple and Google. Hum Cloud's relay is the only place that holds their push
// keys (spec hum-cloud.md item 8), and these senders are the only code that
// talks to them (guardrail 4). Every endpoint comes from the relay's settings.

/** Routes a packet to its platform's sender. */
export function createPlatformProvider(
  senders: Partial<Record<PushPlatform, PushProvider>>,
): PushProvider {
  return {
    async forward(packet) {
      const sender = senders[packet.platform];
      return sender ? sender.forward(packet) : "platform_unavailable";
    },
  };
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function signedJwt(
  header: Record<string, string>,
  claims: Record<string, string | number>,
  key: KeyObject,
): string {
  const head = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature =
    key.asymmetricKeyType === "ec"
      ? sign("sha256", Buffer.from(head), { key, dsaEncoding: "ieee-p1363" })
      : sign("sha256", Buffer.from(head), key);
  return `${head}.${base64url(signature)}`;
}

// The error codes Apple and Google document. A provider failure names one of
// these or `unrecognised`, never a string echoed from the response, which
// could carry the device token into the relay's log.
// i18n-ignore: APNs reason codes
const APNS_REASONS = new Set([
  "BadCollapseId",
  "BadDeviceToken",
  "BadExpirationDate",
  "BadMessageId",
  "BadPriority",
  "BadTopic",
  "DeviceTokenNotForTopic",
  "DuplicateHeaders",
  "IdleTimeout",
  "InvalidPushType",
  "MissingDeviceToken",
  "MissingTopic",
  "PayloadEmpty",
  "TopicDisallowed",
  "BadCertificate",
  "BadCertificateEnvironment",
  "ExpiredProviderToken",
  "Forbidden",
  "InvalidProviderToken",
  "MissingProviderToken",
  "UnrelatedKeyIdInToken",
  "BadEnvironmentKeyInToken",
  "BadPath",
  "MethodNotAllowed",
  "ExpiredToken",
  "Unregistered",
  "PayloadTooLarge",
  "TooManyProviderTokenUpdates",
  "TooManyRequests",
  "InternalServerError",
  "ServiceUnavailable",
  "Shutdown",
]);
// i18n-ignore: FCM error codes and google.rpc statuses
const FCM_REASONS = new Set([
  "UNSPECIFIED_ERROR",
  "INVALID_ARGUMENT",
  "UNREGISTERED",
  "SENDER_ID_MISMATCH",
  "QUOTA_EXCEEDED",
  "UNAVAILABLE",
  "INTERNAL",
  "THIRD_PARTY_AUTH_ERROR",
  "UNAUTHENTICATED",
  "PERMISSION_DENIED",
  "NOT_FOUND",
  "RESOURCE_EXHAUSTED",
]);

/** A provider answered something other than success or a dead token. */
export class ProviderError extends Error {
  readonly status: number;
  readonly reason: string;
  constructor(
    provider: string,
    status: number,
    given: string,
    known: ReadonlySet<string> = new Set(),
  ) {
    const reason = !given ? "" : known.has(given) ? given : "unrecognised";
    super(`${provider} ${status}${reason ? ` ${reason}` : ""}`);
    // i18n-ignore: an error class name for logs
    this.name = "ProviderError";
    this.status = status;
    this.reason = reason;
  }
}

export type Http2Request = {
  origin: string;
  path: string;
  headers: Record<string, string>;
  body: string;
};
export type Http2Post = (
  request: Http2Request,
) => Promise<{ status: number; body: string }>;

/**
 * POSTs over HTTP/2, keeping one session per origin open as Apple asks, and
 * opening a new one once a session closes, errors or is told to go away, or
 * when a request times out before the peer ever finished setting it up (a
 * stalled TCP or TLS handshake would otherwise hold every later push).
 */
export function createHttp2Poster({
  timeoutMs = 10_000,
}: {
  timeoutMs?: number;
} = {}): { post: Http2Post; close(): void } {
  const sessions = new Map<string, http2.ClientHttp2Session>();
  // Sessions whose peer has sent its SETTINGS, i.e. finished connecting.
  const ready = new WeakSet<http2.ClientHttp2Session>();
  function session(origin: string): http2.ClientHttp2Session {
    const open = sessions.get(origin);
    if (open && !open.closed && !open.destroyed) return open;
    const fresh = http2.connect(origin);
    const forget = () => {
      if (sessions.get(origin) === fresh) sessions.delete(origin);
    };
    fresh.on("close", forget);
    fresh.on("goaway", forget);
    fresh.on("error", forget);
    fresh.once("remoteSettings", () => ready.add(fresh));
    // An idle session must not keep the process alive.
    fresh.unref();
    sessions.set(origin, fresh);
    return fresh;
  }
  function retire(origin: string, s: http2.ClientHttp2Session) {
    if (sessions.get(origin) === s) sessions.delete(origin);
    s.destroy();
  }
  return {
    post({ origin, path, headers, body }) {
      return new Promise((resolve, reject) => {
        let req: http2.ClientHttp2Stream;
        let s: http2.ClientHttp2Session;
        try {
          s = session(origin);
          req = s.request({
            ":method": "POST",
            ":path": path,
            ...headers,
          });
        } catch (err) {
          reject(err);
          return;
        }
        let status = 0;
        let text = "";
        req.setEncoding("utf8");
        req.setTimeout(timeoutMs, () => {
          reject(new Error(`HTTP/2 request timed out after ${timeoutMs} ms`));
          if (ready.has(s)) req.close(http2.constants.NGHTTP2_CANCEL);
          else retire(origin, s);
        });
        req.on("response", (h) => {
          status = Number(h[":status"]);
        });
        req.on("data", (chunk: string) => {
          text += chunk;
        });
        req.on("end", () => resolve({ status, body: text }));
        req.on("error", reject);
        req.end(body);
      });
    },
    close() {
      for (const s of sessions.values()) s.close();
      sessions.clear();
    },
  };
}

export type ApnsSettings = {
  /** Apple's push origin (production or sandbox), from the relay's settings. */
  url: string;
  teamId: string;
  keyId: string;
  /** The `.p8` signing key, PEM. */
  privateKey: string;
  /** The app's bundle ID. */
  topic: string;
};

// Apple wants a provider token refreshed no more than every 20 minutes and no
// less than every 60.
const APNS_TOKEN_AGE_MS = 40 * 60_000;
// Apple's `reason` codes, not words for a person.
// i18n-ignore: APNs reason codes
const APNS_DEAD_TOKEN = new Set(["BadDeviceToken", "DeviceTokenNotForTopic"]);
const APNS_BAD_PROVIDER_TOKEN = new Set([
  // i18n-ignore: APNs reason code
  "ExpiredProviderToken",
  // i18n-ignore: APNs reason code
  "InvalidProviderToken",
]);

function jsonField(text: string, field: string): string {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && field in value) {
      const found = (value as Record<string, unknown>)[field];
      if (typeof found === "string") return found;
    }
  } catch {}
  return "";
}

/** Sends iOS packets to APNs with a token-based (ES256) connection. */
export function createApnsProvider(
  settings: ApnsSettings,
  {
    post,
    now = Date.now,
    elapsed = () => performance.now(),
  }: {
    post: Http2Post;
    /** Wall time, for the token's `iat`. */
    now?: () => number;
    /** Monotonic time, for the token's age, so a clock step can't stretch it. */
    elapsed?: () => number;
  },
): PushProvider {
  const key = createPrivateKey(settings.privateKey);
  let cached: { jwt: string; made: number } | null = null;
  function providerToken(): string {
    const made = elapsed();
    if (cached && made - cached.made < APNS_TOKEN_AGE_MS) return cached.jwt;
    const jwt = signedJwt(
      { alg: "ES256", kid: settings.keyId },
      { iss: settings.teamId, iat: Math.floor(now() / 1000) },
      key,
    );
    cached = { jwt, made };
    return jwt;
  }
  return {
    async forward(packet) {
      const message = providerMessage(packet);
      if (message.platform !== "ios")
        throw new Error("The APNs sender only takes iOS packets.");
      const jwt = providerToken();
      const res = await post({
        origin: settings.url,
        path: `/3/device/${message.token}`,
        headers: {
          // i18n-ignore: an HTTP auth scheme, not words for a person
          authorization: `bearer ${jwt}`,
          "apns-topic": settings.topic,
          ...message.headers,
          "content-type": "application/json",
        },
        body: JSON.stringify(message.payload),
      });
      if (res.status === 200) return "sent";
      const reason = jsonField(res.body, "reason");
      if (
        res.status === 410 ||
        (res.status === 400 && APNS_DEAD_TOKEN.has(reason))
      )
        return "invalid_device";
      // Drop only the token this request carried: a late refusal of an older
      // one mustn't burn a newer token inside Apple's 20-minute window.
      if (APNS_BAD_PROVIDER_TOKEN.has(reason) && cached?.jwt === jwt)
        cached = null;
      throw new ProviderError("APNs", res.status, reason, APNS_REASONS);
    },
  };
}

export type FcmSettings = {
  /** Google's FCM origin, from the relay's settings. */
  url: string;
  projectId: string;
  clientEmail: string;
  /** The service account's private key, PEM. */
  privateKey: string;
  /** Where the service account trades its assertion for an access token. */
  tokenUri: string;
};

/** The fields the relay needs from a Google service-account JSON file. */
export function parseServiceAccount(
  text: string,
): Omit<FcmSettings, "url"> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  const { project_id, client_email, private_key, token_uri } = value;
  if (
    typeof project_id !== "string" ||
    typeof client_email !== "string" ||
    typeof private_key !== "string" ||
    typeof token_uri !== "string"
  )
    return null;
  return {
    projectId: project_id,
    clientEmail: client_email,
    privateKey: private_key,
    tokenUri: token_uri,
  };
}

// The OAuth scope FCM's HTTP v1 API asks for: an identifier, not a host the
// relay calls.
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const ACCESS_TOKEN_MARGIN_MS = 60_000;

type FcmFailure = { status: string; codes: string[]; fields: string[] };

function fcmFailure(body: unknown): FcmFailure {
  const failure: FcmFailure = { status: "", codes: [], fields: [] };
  if (!isObject(body) || !isObject(body.error)) return failure;
  if (typeof body.error.status === "string") failure.status = body.error.status;
  const details = Array.isArray(body.error.details) ? body.error.details : [];
  for (const detail of details) {
    if (!isObject(detail)) continue;
    if (typeof detail.errorCode === "string")
      failure.codes.push(detail.errorCode);
    const violations = Array.isArray(detail.fieldViolations)
      ? detail.fieldViolations
      : [];
    for (const v of violations)
      if (isObject(v) && typeof v.field === "string")
        failure.fields.push(v.field);
  }
  return failure;
}

/** Sends Android packets to FCM's HTTP v1 API as a service account. */
export function createFcmProvider(
  settings: FcmSettings,
  {
    fetchImpl = fetch,
    now = Date.now,
    elapsed = () => performance.now(),
    timeoutMs = 10_000,
  }: {
    fetchImpl?: typeof fetch;
    /** Wall time, for the assertion's `iat` and `exp`. */
    now?: () => number;
    /** Monotonic time, for when the access token runs out. */
    elapsed?: () => number;
    timeoutMs?: number;
  } = {},
): PushProvider {
  const key = createPrivateKey(settings.privateKey);
  const endpoint = new URL(
    `v1/projects/${encodeURIComponent(settings.projectId)}/messages:send`,
    settings.url.endsWith("/") ? settings.url : `${settings.url}/`,
  );
  let cached: { token: string; until: number } | null = null;
  async function accessToken(): Promise<string> {
    const asked = elapsed();
    if (cached && asked < cached.until) return cached.token;
    const iat = Math.floor(now() / 1000);
    const assertion = signedJwt(
      { alg: "RS256", typ: "JWT" },
      {
        iss: settings.clientEmail,
        scope: FCM_SCOPE,
        aud: settings.tokenUri,
        iat,
        exp: iat + 3600,
      },
      key,
    );
    const res = await fetchImpl(settings.tokenUri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body: unknown = await res.json().catch(() => null);
    if (
      !res.ok ||
      !isObject(body) ||
      typeof body.access_token !== "string" ||
      typeof body.expires_in !== "number"
    )
      throw new ProviderError("Google OAuth", res.status, "");
    cached = {
      token: body.access_token,
      until: asked + body.expires_in * 1000 - ACCESS_TOKEN_MARGIN_MS,
    };
    return cached.token;
  }
  return {
    async forward(packet) {
      const message = providerMessage(packet);
      if (message.platform !== "android")
        throw new Error("The FCM sender only takes Android packets.");
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          // i18n-ignore: an HTTP auth scheme, not words for a person
          authorization: `Bearer ${await accessToken()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ message: message.message }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return "sent";
      const failure = fcmFailure(await res.json().catch(() => null));
      if (
        failure.codes.includes("UNREGISTERED") ||
        (res.status === 400 && failure.fields.includes("message.token"))
      )
        return "invalid_device";
      if (res.status === 401) cached = null;
      const code = failure.codes.find((c) => FCM_REASONS.has(c));
      throw new ProviderError(
        "FCM",
        res.status,
        code ?? failure.status,
        FCM_REASONS,
      );
    },
  };
}
