import { createHash, randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import type { ForwardOutcome } from "./push-relay.ts";

// Who may push through the relay, and how fast. One revocable key per
// install (spec hum-cloud.md item 8, Notifications rule 10).

/** The relay's own migrations, for its own database. */
export const relayMigrationsDir = fileURLToPath(
  new URL("../relay-migrations", import.meta.url),
);

export const RELAY_KEY = /^hum_relay_[A-Za-z0-9_-]{43}$/;

/** A new install key: 256 random bits. Shown once, stored only as a hash. */
export function newRelayKey(): string {
  return `hum_relay_${randomBytes(32).toString("base64url")}`;
}

export function relayKeyHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export type RelayInstall = { id: string; revoked: boolean };

export interface RelayInstallStore {
  issue(keyHash: string): Promise<{ id: string }>;
  byKeyHash(keyHash: string): Promise<RelayInstall | null>;
  /** True when it revoked a live install; false for unknown or already revoked. */
  revoke(id: string): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isInstallId(value: string): boolean {
  return UUID.test(value);
}

export function createPgRelayInstallStore(pool: pg.Pool): RelayInstallStore {
  return {
    async issue(keyHash) {
      const { rows } = await pool.query<{ id: string }>(
        "INSERT INTO relay_install (key_hash) VALUES ($1) RETURNING id",
        [keyHash],
      );
      const row = rows[0];
      if (!row) throw new Error("relay_install insert returned no row");
      return { id: row.id };
    },
    async byKeyHash(keyHash) {
      const { rows } = await pool.query<{ id: string; revoked: boolean }>(
        "SELECT id, revoked_at IS NOT NULL AS revoked FROM relay_install WHERE key_hash = $1",
        [keyHash],
      );
      const row = rows[0];
      return row ? { id: row.id, revoked: row.revoked } : null;
    },
    async revoke(id) {
      if (!isInstallId(id)) return false;
      const { rowCount } = await pool.query(
        "UPDATE relay_install SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL",
        [id],
      );
      return rowCount === 1;
    },
  };
}

export type RelayWakeReceipts = (
  installId: string,
  wakeId: string,
  forward: () => Promise<ForwardOutcome>,
) => Promise<ForwardOutcome>;

export function createPgRelayWakeReceipts(pool: pg.Pool): RelayWakeReceipts {
  return async (installId, wakeId, forward) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`relay_wake:${installId}:${wakeId}`],
      );
      const receipt = await client.query(
        "SELECT 1 FROM relay_wake_receipt WHERE install_id = $1 AND wake_id = $2",
        [installId, wakeId],
      );
      const outcome = receipt.rowCount ? "sent" : await forward();
      if (outcome === "sent" && !receipt.rowCount) {
        await client.query(
          "INSERT INTO relay_wake_receipt (install_id, wake_id) VALUES ($1, $2)",
          [installId, wakeId],
        );
      }
      await client.query("COMMIT");
      return outcome;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };
}

export type RateLimiter = {
  take(key: string): { ok: true } | { ok: false; retryAfterSeconds: number };
  /** Buckets held in memory. */
  size(): number;
};

/**
 * A token bucket per key: `burst` at once, then `perMinute`. Held in this
 * process's memory, so a restart starts every install full. Time is
 * monotonic, so a wall-clock step never drains or overfills a bucket.
 */
export function createRateLimiter({
  perMinute,
  burst,
  now = () => performance.now(),
}: {
  perMinute: number;
  burst: number;
  now?: () => number;
}): RateLimiter {
  // A bucket that can't hold one token, or a rate that rounds to no refill
  // (#791), would refuse forever.
  const perMs = perMinute / 60_000;
  if (!(burst >= 1) || !(perMs > 0) || !Number.isFinite(perMs))
    throw new RangeError(
      "A rate limit needs burst >= 1 and a finite perMinute that refills.",
    );
  const refillMs = burst / perMs;
  const buckets = new Map<string, { tokens: number; at: number }>();
  let swept = now();
  const level = (b: { tokens: number; at: number }, at: number) =>
    Math.min(burst, b.tokens + Math.max(0, at - b.at) * perMs);
  return {
    take(key) {
      const at = now();
      if (at - swept >= refillMs || at < swept) {
        for (const [k, b] of buckets)
          if (level(b, at) >= burst) buckets.delete(k);
        swept = at;
      }
      const bucket = buckets.get(key);
      const tokens = bucket ? level(bucket, at) : burst;
      if (tokens >= 1) {
        buckets.set(key, { tokens: tokens - 1, at });
        return { ok: true };
      }
      buckets.set(key, { tokens, at });
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((1 - tokens) / perMs / 1000)),
      };
    },
    size: () => buckets.size,
  };
}
