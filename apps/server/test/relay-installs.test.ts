import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { freshDatabase } from "@hum/db/testing";
import {
  createPgRelayInstallStore,
  createRateLimiter,
  newRelayKey,
  RELAY_KEY,
  relayKeyHash,
  relayMigrationsDir,
} from "../src/relay-installs.ts";

describe("relay install store (Postgres)", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  before(async () => {
    db = await freshDatabase(relayMigrationsDir);
  });
  after(async () => {
    await db?.close();
  });

  it("keeps a hash per install and revokes it once", async () => {
    const store = createPgRelayInstallStore(db.appPool);
    const key = newRelayKey();
    const hash = relayKeyHash(key);
    const { id } = await store.issue(hash);
    assert.deepEqual(await store.byKeyHash(hash), { id, revoked: false });
    assert.equal(await store.byKeyHash(relayKeyHash(newRelayKey())), null);
    const { rows } = await db.pool.query(
      "SELECT key_hash, revoked_at FROM relay_install WHERE id = $1",
      [id],
    );
    assert.deepEqual(rows, [{ key_hash: hash, revoked_at: null }]);
    assert.equal(await store.revoke(id), true);
    assert.equal(await store.revoke(id), false);
    assert.deepEqual(await store.byKeyHash(hash), { id, revoked: true });
    assert.equal(await store.revoke(randomUUID()), false);
  });

  it("refuses anything but a SHA-256 hex hash", async () => {
    const store = createPgRelayInstallStore(db.appPool);
    await assert.rejects(store.issue(newRelayKey()));
  });

  it("can't issue the same hash twice", async () => {
    const store = createPgRelayInstallStore(db.appPool);
    const hash = relayKeyHash(newRelayKey());
    await store.issue(hash);
    await assert.rejects(store.issue(hash));
  });
});

describe("relay keys", () => {
  it("are random, URL-safe and hashed with SHA-256", () => {
    const a = newRelayKey();
    const b = newRelayKey();
    assert.match(a, RELAY_KEY);
    assert.notEqual(a, b);
    assert.match(relayKeyHash(a), /^[0-9a-f]{64}$/);
    assert.equal(relayKeyHash(a), relayKeyHash(a));
    assert.notEqual(relayKeyHash(a), relayKeyHash(b));
  });
});

describe("rate limiter", () => {
  it("allows a burst, then one per refill interval, per key", () => {
    let clock = 0;
    const limiter = createRateLimiter({
      perMinute: 6,
      burst: 2,
      now: () => clock,
    });
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.deepEqual(limiter.take("a"), { ok: false, retryAfterSeconds: 10 });
    assert.deepEqual(limiter.take("b"), { ok: true });
    clock += 4000;
    assert.deepEqual(limiter.take("a"), { ok: false, retryAfterSeconds: 6 });
    clock += 6000;
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.equal(limiter.take("a").ok, false);
    clock += 60 * 60_000;
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.equal(limiter.take("a").ok, false);
  });

  it("refuses a bucket that could never hold one token", () => {
    assert.throws(() => createRateLimiter({ perMinute: 60, burst: 0.5 }));
    assert.throws(() => createRateLimiter({ perMinute: 0, burst: 5 }));
  });

  it("refuses a rate too small to ever refill (#791)", () => {
    // 1e-320 / 60_000 underflows to 0 tokens per ms.
    assert.throws(
      () => createRateLimiter({ perMinute: 1e-320, burst: 1 }),
      RangeError,
    );
    assert.throws(
      () => createRateLimiter({ perMinute: Infinity, burst: 1 }),
      RangeError,
    );
  });

  it("names a finite wait at the slowest rate it accepts", () => {
    let clock = 0;
    const limiter = createRateLimiter({
      perMinute: 1 / 1440,
      burst: 1,
      now: () => clock,
    });
    assert.deepEqual(limiter.take("a"), { ok: true });
    const refused = limiter.take("a");
    assert.deepEqual(refused, { ok: false, retryAfterSeconds: 86_400 });
    clock += 86_400_000;
    assert.deepEqual(limiter.take("a"), { ok: true });
  });

  it("never lengthens a wait when the clock steps back", () => {
    let clock = 10 * 60 * 60_000;
    const limiter = createRateLimiter({
      perMinute: 60,
      burst: 1,
      now: () => clock,
    });
    assert.deepEqual(limiter.take("a"), { ok: true });
    clock -= 60 * 60_000;
    assert.deepEqual(limiter.take("a"), { ok: false, retryAfterSeconds: 1 });
    clock += 1000;
    assert.deepEqual(limiter.take("a"), { ok: true });
  });

  it("uses a monotonic clock by default", () => {
    const limiter = createRateLimiter({ perMinute: 60, burst: 1 });
    assert.deepEqual(limiter.take("a"), { ok: true });
    assert.equal(limiter.take("a").ok, false);
  });

  it("forgets full buckets so idle installs cost nothing", () => {
    let clock = 0;
    const limiter = createRateLimiter({
      perMinute: 60,
      burst: 1,
      now: () => clock,
    });
    for (let i = 0; i < 100; i++) limiter.take(`install-${i}`);
    assert.equal(limiter.size(), 100);
    clock += 2000;
    limiter.take("other");
    assert.equal(limiter.size(), 1);
  });
});
