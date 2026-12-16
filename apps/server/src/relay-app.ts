import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  type ApnsSettings,
  type FcmSettings,
  ProviderError,
  type PushProvider,
  parseServiceAccount,
  relayWake,
  WAKE_RECEIPT_HEADER,
} from "./push-relay.ts";
import {
  isInstallId,
  newRelayKey,
  type RateLimiter,
  RELAY_KEY,
  type RelayInstallStore,
  type RelayWakeReceipts,
  relayKeyHash,
} from "./relay-installs.ts";

// Hum's push relay (#414): the service Hum Cloud runs so a self-hosted Hum can
// reach Apple and Google without holding their keys. It knows installs by a
// key it issued, limits each one's rate, and forwards only the packet
// `push-relay.ts` allows: a device token, an opaque wake ID, an optional APNs
// scope and, for sealed text, ciphertext. It speaks the protocol
// `createHttpRelayClient` in `push.ts` expects.

export type RelayAppDeps = {
  installs: RelayInstallStore;
  provider: PushProvider;
  wakeReceipts?: RelayWakeReceipts;
  /** Per install. */
  limiter: RateLimiter;
  /** For issuing keys, across everyone. */
  issueLimiter: RateLimiter;
  /** Whether the relay hands out new install keys. */
  issuing?: boolean;
  /** Lets the operator revoke any install. No operator revoke without it. */
  adminKey?: string;
  log?: (line: string) => void;
};

// A packet is at most a 1 KB token and 3 KB of sealed text, plus framing.
const WAKE_BODY_LIMIT = 8 * 1024;

function bearer(header: string | undefined): string | null {
  const match = /^Bearer (\S+)$/i.exec(header ?? "");
  return match?.[1] ?? null;
}

/**
 * A provider failure for the log: Apple's or Google's status and reason, or
 * just the error's code or class, never a message that might hold the token.
 */
function failureName(err: unknown): string {
  if (err instanceof ProviderError) return err.message;
  if (err instanceof Error)
    return "code" in err && typeof err.code === "string" ? err.code : err.name;
  return typeof err;
}

function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function createRelayApp({
  installs,
  provider,
  wakeReceipts,
  limiter,
  issueLimiter,
  issuing = true,
  adminKey,
  log = (line) => console.error(line),
}: RelayAppDeps): Hono {
  const app = new Hono();
  const unauthorized = { error: "unauthorized" } as const;

  async function install(header: string | undefined) {
    const key = bearer(header);
    if (!key || !RELAY_KEY.test(key)) return null;
    const found = await installs.byKeyHash(relayKeyHash(key));
    return found && !found.revoked ? found : null;
  }

  app.post("/v1/installs", async (c) => {
    if (!issuing) return c.json({ error: "not_found" }, 404);
    const allowed = issueLimiter.take("issue");
    if (!allowed.ok) {
      c.header("retry-after", String(allowed.retryAfterSeconds));
      return c.json({ error: "rate_limited" }, 429);
    }
    const key = newRelayKey();
    const { id } = await installs.issue(relayKeyHash(key));
    c.header("cache-control", "no-store");
    return c.json({ install_id: id, key }, 201);
  });

  app.post("/v1/installs/revoke", async (c) => {
    const found = await install(c.req.header("authorization"));
    if (!found) return c.json(unauthorized, 401);
    await installs.revoke(found.id);
    return c.json({ revoked: true });
  });

  app.delete("/v1/installs/:id", async (c) => {
    const given = bearer(c.req.header("authorization"));
    if (!adminKey || !given || !sameSecret(given, adminKey))
      return c.json(unauthorized, 401);
    const id = c.req.param("id");
    if (!isInstallId(id) || !(await installs.revoke(id)))
      return c.json({ error: "not_found" }, 404);
    return c.json({ revoked: true });
  });

  const wakeApp = (receipts?: RelayWakeReceipts) =>
    new Hono().post(
      "/",
      bodyLimit({
        maxSize: WAKE_BODY_LIMIT,
        onError: (c) => c.json({ error: "too_large" }, 413),
      }),
      async (c) => {
        // The whole (capped) body arrives before the key is checked, so a key
        // revoked while a wake is still uploading forwards nothing.
        const text = await c.req.text();
        const found = await install(c.req.header("authorization"));
        if (!found) return c.json(unauthorized, 401);
        const allowed = limiter.take(found.id);
        if (!allowed.ok) {
          c.header("retry-after", String(allowed.retryAfterSeconds));
          return c.json({ error: "rate_limited" }, 429);
        }
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          raw = undefined;
        }
        let result: Awaited<ReturnType<typeof relayWake>>;
        try {
          result = await relayWake(
            receipts
              ? {
                  forward: (packet) =>
                    receipts(found.id, packet.wake_id.toLowerCase(), () =>
                      provider.forward(packet),
                    ),
                }
              : provider,
            raw,
          );
        } catch (err) {
          log(
            `push relay: install ${found.id} provider failed: ${failureName(err)}`,
          );
          return c.json({ error: "provider_failed" }, 502);
        }
        if (result.ok) {
          if (receipts) c.header(WAKE_RECEIPT_HEADER, "1");
          return c.json({ ok: true });
        }
        if (result.error === "invalid_device")
          return c.json({ error: result.error }, 410);
        if (result.error === "platform_unavailable")
          return c.json({ error: result.error }, 503);
        return c.json({ error: result.error }, 400);
      },
    );

  app.route("/v1/wake", wakeApp());
  if (wakeReceipts) app.route("/v2/wake", wakeApp(wakeReceipts));
  return app;
}

export type RelayConfig = {
  databaseUrl: string;
  port: number;
  issuing: boolean;
  adminKey?: string;
  rate: { perMinute: number; burst: number };
  issueRate: { perMinute: number; burst: number };
  apns?: ApnsSettings;
  fcm?: FcmSettings;
};

type Env = Record<string, string | undefined>;

function positive(
  env: Env,
  name: string,
  fallback: number,
  min = Number.MIN_VALUE,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min)
    throw new Error(
      min > Number.MIN_VALUE
        ? `${name} must be at least ${min}.`
        : `${name} must be a positive number.`,
    );
  return value;
}

/**
 * A refill rate per minute. Slower than one request a day gives a
 * Retry-After no client will wait out, and a small enough value underflows
 * to no refill at all (#791).
 */
function refillRate(env: Env, name: string, fallback: number): number {
  const value = positive(env, name, fallback);
  if (value < 1 / MINUTES_PER_DAY)
    throw new Error(
      `${name} must refill at least one request a day (1/${MINUTES_PER_DAY} per minute).`,
    );
  return value;
}

const MINUTES_PER_DAY = 24 * 60;

function httpsUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a URL.`);
  }
  if (url.protocol !== "https:") throw new Error(`${name} must use HTTPS.`);
  return value;
}

/** All or none of a provider's settings. */
function group(env: Env, names: string[]): Record<string, string> | undefined {
  const set = names.filter((n) => env[n]);
  if (set.length === 0) return undefined;
  if (set.length < names.length)
    throw new Error(
      `Set all of ${names.join(", ")} or none of them (missing ${names.filter((n) => !env[n]).join(", ")}).`,
    );
  return Object.fromEntries(names.map((n) => [n, env[n] as string]));
}

/** The relay's settings, all from its environment (guardrail 1). */
export function loadRelayConfig(
  env: Env,
  readFile: (path: string) => string,
): RelayConfig {
  const databaseUrl = env.HUM_RELAY_DATABASE_URL;
  if (!databaseUrl) throw new Error("HUM_RELAY_DATABASE_URL is required.");
  const port = positive(env, "HUM_RELAY_PORT", 8788);
  if (!Number.isInteger(port) || port > 65535)
    throw new Error("HUM_RELAY_PORT must be a port number.");
  const adminKey = env.HUM_RELAY_ADMIN_KEY || undefined;
  if (adminKey !== undefined && adminKey.length < 32)
    throw new Error("HUM_RELAY_ADMIN_KEY must be at least 32 characters.");
  // Each is also a bucket's size, which must hold at least one token.
  const issuePerHour = positive(env, "HUM_RELAY_ISSUE_PER_HOUR", 30, 1);

  const apnsEnv = group(env, [
    "HUM_RELAY_APNS_URL",
    "HUM_RELAY_APNS_TEAM_ID",
    "HUM_RELAY_APNS_KEY_ID",
    "HUM_RELAY_APNS_KEY_FILE",
    "HUM_RELAY_APNS_TOPIC",
  ]);
  const apns: ApnsSettings | undefined = apnsEnv && {
    url: httpsUrl("HUM_RELAY_APNS_URL", apnsEnv.HUM_RELAY_APNS_URL as string),
    teamId: apnsEnv.HUM_RELAY_APNS_TEAM_ID as string,
    keyId: apnsEnv.HUM_RELAY_APNS_KEY_ID as string,
    privateKey: readFile(apnsEnv.HUM_RELAY_APNS_KEY_FILE as string),
    topic: apnsEnv.HUM_RELAY_APNS_TOPIC as string,
  };

  const fcmEnv = group(env, [
    "HUM_RELAY_FCM_URL",
    "HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE",
  ]);
  let fcm: FcmSettings | undefined;
  if (fcmEnv) {
    const url = httpsUrl(
      "HUM_RELAY_FCM_URL",
      fcmEnv.HUM_RELAY_FCM_URL as string,
    );
    const account = parseServiceAccount(
      readFile(fcmEnv.HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE as string),
    );
    if (!account)
      throw new Error(
        "HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE must be a Google service-account JSON file.",
      );
    fcm = { url, ...account };
    // i18n-ignore: names a setting in an operator's start-up error
    httpsUrl("token_uri in HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE", fcm.tokenUri);
  }

  return {
    databaseUrl,
    port,
    issuing: env.HUM_RELAY_ISSUE !== "off",
    ...(adminKey !== undefined && { adminKey }),
    rate: {
      perMinute: refillRate(env, "HUM_RELAY_RATE_PER_MINUTE", 60),
      burst: positive(env, "HUM_RELAY_RATE_BURST", 120, 1),
    },
    issueRate: { perMinute: issuePerHour / 60, burst: issuePerHour },
    ...(apns && { apns }),
    ...(fcm && { fcm }),
  };
}
