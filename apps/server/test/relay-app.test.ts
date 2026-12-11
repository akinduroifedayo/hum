import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createHttpRelayClient } from "../src/push.ts";
import {
  type ForwardOutcome,
  ProviderError,
  type PushProvider,
  type RelayPacket,
} from "../src/push-relay.ts";
import {
  createRelayApp,
  loadRelayConfig,
  type RelayAppDeps,
} from "../src/relay-app.ts";
import {
  createRateLimiter,
  RELAY_KEY,
  type RelayInstallStore,
  relayKeyHash,
} from "../src/relay-installs.ts";

const TOKEN = "a3f0".repeat(16);

function memoryInstalls(): RelayInstallStore & {
  rows: { id: string; keyHash: string; revoked: boolean }[];
} {
  const rows: { id: string; keyHash: string; revoked: boolean }[] = [];
  return {
    rows,
    async issue(keyHash) {
      const id = randomUUID();
      rows.push({ id, keyHash, revoked: false });
      return { id };
    },
    async byKeyHash(keyHash) {
      const row = rows.find((r) => r.keyHash === keyHash);
      return row ? { id: row.id, revoked: row.revoked } : null;
    },
    async revoke(id) {
      const row = rows.find((r) => r.id === id && !r.revoked);
      if (!row) return false;
      row.revoked = true;
      return true;
    },
  };
}

function fakeProvider(
  answer: ForwardOutcome | (() => Promise<ForwardOutcome>) = "sent",
): PushProvider & { sent: RelayPacket[] } {
  const sent: RelayPacket[] = [];
  return {
    sent,
    async forward(packet) {
      sent.push(packet);
      return typeof answer === "function" ? answer() : answer;
    },
  };
}

function relay(over: Partial<RelayAppDeps> = {}) {
  let clock = 1_000_000;
  const now = () => clock;
  const installs = memoryInstalls();
  const provider = fakeProvider();
  const logs: string[] = [];
  const deps: RelayAppDeps = {
    installs,
    provider,
    limiter: createRateLimiter({ perMinute: 60, burst: 3, now }),
    issueLimiter: createRateLimiter({ perMinute: 1, burst: 5, now }),
    log: (line) => logs.push(line),
    ...over,
  };
  const app = createRelayApp(deps);
  const request = (path: string, init?: RequestInit) =>
    app.request(`https://relay.test${path}`, init);
  return {
    app,
    request,
    installs,
    provider: deps.provider as ReturnType<typeof fakeProvider>,
    logs,
    tick: (ms: number) => {
      clock += ms;
    },
    async register() {
      const res = await request("/v1/installs", { method: "POST" });
      assert.equal(res.status, 201, await res.clone().text());
      return (await res.json()) as { install_id: string; key: string };
    },
  };
}

function wakePacket(over: Record<string, unknown> = {}) {
  return {
    platform: "android",
    token: TOKEN,
    wake_id: randomUUID(),
    envelope: { mode: "wake_only" },
    ...over,
  };
}

function wake(
  key: string | null,
  body: unknown,
  extra: Record<string, string> = {},
) {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      ...extra,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

describe("relay install keys", () => {
  it("issues one key per install, shown once and kept only as a hash", async () => {
    const r = relay();
    const res = await r.request("/v1/installs", { method: "POST" });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = (await res.json()) as { install_id: string; key: string };
    assert.match(body.key, RELAY_KEY);
    assert.match(body.install_id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(r.installs.rows, [
      { id: body.install_id, keyHash: relayKeyHash(body.key), revoked: false },
    ]);
    assert.ok(!JSON.stringify(r.installs.rows).includes(body.key));
    const second = await r.register();
    assert.notEqual(second.key, body.key);
    assert.notEqual(second.install_id, body.install_id);
  });

  it("limits how fast keys are issued", async () => {
    const r = relay({
      issueLimiter: createRateLimiter({ perMinute: 1, burst: 1, now: () => 0 }),
    });
    await r.register();
    const res = await r.request("/v1/installs", { method: "POST" });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("retry-after")) >= 1);
    assert.equal(r.installs.rows.length, 1);
  });

  it("issues nothing when issuing is off", async () => {
    const r = relay({ issuing: false });
    const res = await r.request("/v1/installs", { method: "POST" });
    assert.equal(res.status, 404);
    assert.equal(r.installs.rows.length, 0);
  });

  it("lets an install revoke its own key, after which it can't push", async () => {
    const r = relay();
    const { key } = await r.register();
    const res = await r.request("/v1/installs/revoke", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { revoked: true });
    const after = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(after.status, 401);
    assert.deepEqual(await after.json(), { error: "unauthorized" });
    assert.equal(r.provider.sent.length, 0);
    const again = await r.request("/v1/installs/revoke", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
    });
    assert.equal(again.status, 401);
  });

  it("lets the operator revoke an install only with the admin key", async () => {
    const adminKey = "operator-secret-0123456789abcdef";
    const r = relay({ adminKey });
    const { install_id, key } = await r.register();
    const del = (auth: string | null, id = install_id) =>
      r.request(`/v1/installs/${id}`, {
        method: "DELETE",
        headers: auth ? { authorization: auth } : {},
      });
    assert.equal((await del(null)).status, 401);
    assert.equal((await del(`Bearer ${key}`)).status, 401);
    assert.equal((await del(`Bearer ${adminKey}x`)).status, 401);
    const ok = await del(`Bearer ${adminKey}`);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { revoked: true });
    assert.equal((await del(`Bearer ${adminKey}`)).status, 404);
    assert.equal((await del(`Bearer ${adminKey}`, randomUUID())).status, 404);
    assert.equal((await del(`Bearer ${adminKey}`, "not-a-uuid")).status, 404);
    const after = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(after.status, 401);
  });

  it("has no operator revoke when no admin key is set", async () => {
    const r = relay();
    const { install_id } = await r.register();
    const res = await r.request(`/v1/installs/${install_id}`, {
      method: "DELETE",
      headers: { authorization: "Bearer " },
    });
    assert.equal(res.status, 401);
    assert.equal(r.installs.rows[0]?.revoked, false);
  });
});

describe("relay wake", () => {
  it("forwards a registered install's packet to the provider", async () => {
    const r = relay();
    const { key } = await r.register();
    const packet = wakePacket();
    const res = await r.request("/v1/wake", wake(key, packet));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(r.provider.sent, [packet]);
  });

  it("refuses a missing, malformed or unknown key before parsing the packet", async () => {
    const r = relay();
    await r.register();
    for (const auth of [
      null,
      "Basic abc",
      "Bearer",
      "Bearer hum_relay_short",
      `Bearer hum_relay_${"A".repeat(43)}`,
    ]) {
      const res = await r.request(
        "/v1/wake",
        wake(null, "{", auth ? { authorization: auth } : {}),
      );
      assert.equal(res.status, 401, String(auth));
      assert.deepEqual(await res.json(), { error: "unauthorized" });
    }
    assert.equal(r.provider.sent.length, 0);
  });

  it("checks the key after the whole body arrives, so a key revoked mid-upload forwards nothing", async () => {
    const r = relay();
    const { key, install_id } = await r.register();
    const text = JSON.stringify(wakePacket());
    let finish: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(text.slice(0, 10)));
        await held;
        controller.enqueue(encoder.encode(text.slice(10)));
        controller.close();
      },
    });
    const pending = r.request("/v1/wake", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body,
      duplex: "half",
    } as RequestInit);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(await r.installs.revoke(install_id), true);
    finish();
    const res = await pending;
    assert.equal(res.status, 401);
    assert.equal(r.provider.sent.length, 0);
  });

  it("refuses a bad packet with its refusal code and forwards nothing", async () => {
    const r = relay({
      limiter: createRateLimiter({ perMinute: 60, burst: 20, now: () => 0 }),
    });
    const { key } = await r.register();
    const cases: [unknown, string][] = [
      ["not json", "not_object"],
      [[1], "not_object"],
      [wakePacket({ title: "WO-0142 Pump" }), "unknown_field"],
      [wakePacket({ platform: "web" }), "bad_platform"],
      [wakePacket({ token: "x" }), "bad_token"],
      [wakePacket({ wake_id: "nope" }), "bad_wake_id"],
      [wakePacket({ envelope: { mode: "plain", text: "hi" } }), "bad_envelope"],
    ];
    for (const [body, error] of cases) {
      const res = await r.request("/v1/wake", wake(key, body));
      assert.equal(res.status, 400, error);
      assert.equal(
        res.headers.get("content-type")?.split(";")[0],
        "application/json",
      );
      assert.deepEqual(await res.json(), { error });
    }
    assert.equal(r.provider.sent.length, 0);
  });

  it("refuses an oversized body", async () => {
    const r = relay();
    const { key } = await r.register();
    const res = await r.request(
      "/v1/wake",
      wake(key, wakePacket({ token: "a".repeat(20_000) })),
    );
    assert.equal(res.status, 413);
    assert.equal(r.provider.sent.length, 0);
  });

  it("limits each install's rate on its own and refills over time", async () => {
    const r = relay();
    const a = await r.register();
    const b = await r.register();
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await r.request("/v1/wake", wake(a.key, wakePacket()))).status,
        200,
      );
    const held = await r.request("/v1/wake", wake(a.key, wakePacket()));
    assert.equal(held.status, 429);
    assert.equal(held.headers.get("retry-after"), "1");
    assert.equal(r.provider.sent.length, 3);
    assert.equal(
      (await r.request("/v1/wake", wake(b.key, wakePacket()))).status,
      200,
    );
    r.tick(1000);
    assert.equal(
      (await r.request("/v1/wake", wake(a.key, wakePacket()))).status,
      200,
    );
  });

  it("answers 410 invalid_device when the provider says the token is gone", async () => {
    const r = relay({ provider: fakeProvider("invalid_device") });
    const { key } = await r.register();
    const res = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(res.status, 410);
    assert.deepEqual(await res.json(), { error: "invalid_device" });
  });

  it("answers 503 when the relay has no provider for the platform", async () => {
    const r = relay({ provider: fakeProvider("platform_unavailable") });
    const { key } = await r.register();
    const res = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "platform_unavailable" });
  });

  it("answers 502 when the provider fails, and logs without the token", async () => {
    const r = relay({
      provider: fakeProvider(async () => {
        throw new Error(`APNs 500 InternalServerError for ${TOKEN}`);
      }),
    });
    const { install_id, key } = await r.register();
    const res = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: "provider_failed" });
    assert.equal(r.logs.length, 1);
    assert.ok(r.logs[0]?.includes(install_id));
    assert.ok(!r.logs.join("\n").includes(TOKEN));
    assert.ok(!r.logs.join("\n").includes(key));
  });

  it("logs a provider's echoed text as unrecognised, never verbatim", async () => {
    const r = relay({
      provider: fakeProvider(async () => {
        throw new ProviderError("APNs", 400, TOKEN, new Set(["BadTopic"]));
      }),
    });
    const { key } = await r.register();
    const res = await r.request("/v1/wake", wake(key, wakePacket()));
    assert.equal(res.status, 502);
    assert.match(r.logs[0] ?? "", /APNs 400 unrecognised$/);
    assert.ok(!r.logs.join("\n").includes(TOKEN));
  });
});

describe("relay and the server's relay client", () => {
  function clientFor(r: ReturnType<typeof relay>, key: string) {
    return createHttpRelayClient({
      url: "https://relay.test/",
      key,
      fetchImpl: ((input: string | URL | Request, init?: RequestInit) =>
        r.app.request(String(input), init)) as typeof fetch,
    });
  }

  it("speaks the protocol the server's client expects", async () => {
    const r = relay();
    const { key } = await r.register();
    const client = clientFor(r, key);
    const packet = {
      platform: "ios" as const,
      token: TOKEN,
      wake_id: randomUUID(),
      scope: client.iosScope("device-1"),
      envelope: { mode: "wake_only" as const },
    };
    assert.equal(await client.send(packet), true);
    assert.deepEqual(r.provider.sent, [packet]);
    for (let i = 0; i < 2; i++) await client.send(packet);
    assert.deepEqual(await client.send(packet), {
      failure: "relay_rate_limited",
    });
  });

  it("passes invalid_device through to the server", async () => {
    const r = relay({ provider: fakeProvider("invalid_device") });
    const { key } = await r.register();
    const res = await clientFor(r, key).send({
      platform: "android",
      token: TOKEN,
      wake_id: randomUUID(),
      envelope: { mode: "wake_only" },
    });
    assert.deepEqual(res, { failure: "invalid_device" });
  });

  it("is a plain failure for a revoked key", async () => {
    const r = relay();
    const { install_id, key } = await r.register();
    await r.installs.revoke(install_id);
    const res = await clientFor(r, key).send({
      platform: "android",
      token: TOKEN,
      wake_id: randomUUID(),
      envelope: { mode: "wake_only" },
    });
    assert.equal(res, false);
  });
});

describe("relay settings", () => {
  const files: Record<string, string> = {
    "/k/apns.p8":
      "-----BEGIN PRIVATE KEY-----\nAPNS\n-----END PRIVATE KEY-----\n",
    "/k/fcm.json": JSON.stringify({
      project_id: "hum-test",
      client_email: "relay@hum-test.iam.example",
      private_key:
        "-----BEGIN PRIVATE KEY-----\nFCM\n-----END PRIVATE KEY-----\n",
      token_uri: "https://oauth.example/token",
    }),
  };
  const readFile = (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error(`no file ${path}`);
    return text;
  };
  const base = { HUM_RELAY_DATABASE_URL: "postgres://relay@db/relay" };

  it("needs a database and starts with defaults otherwise", () => {
    assert.throws(
      () => loadRelayConfig({}, readFile),
      /HUM_RELAY_DATABASE_URL/,
    );
    const config = loadRelayConfig(base, readFile);
    assert.equal(config.databaseUrl, base.HUM_RELAY_DATABASE_URL);
    assert.equal(config.port, 8788);
    assert.equal(config.issuing, true);
    assert.equal(config.adminKey, undefined);
    assert.deepEqual(config.rate, { perMinute: 60, burst: 120 });
    assert.deepEqual(config.issueRate, { perMinute: 0.5, burst: 30 });
    assert.equal(config.apns, undefined);
    assert.equal(config.fcm, undefined);
  });

  it("reads every setting from the environment", () => {
    const config = loadRelayConfig(
      {
        ...base,
        HUM_RELAY_PORT: "9001",
        HUM_RELAY_ISSUE: "off",
        HUM_RELAY_ADMIN_KEY: "operator-secret-0123456789abcdef",
        HUM_RELAY_RATE_PER_MINUTE: "30",
        HUM_RELAY_RATE_BURST: "40",
        HUM_RELAY_ISSUE_PER_HOUR: "6",
        HUM_RELAY_APNS_URL: "https://apns.example",
        HUM_RELAY_APNS_TEAM_ID: "TEAM123456",
        HUM_RELAY_APNS_KEY_ID: "KEY1234567",
        HUM_RELAY_APNS_KEY_FILE: "/k/apns.p8",
        HUM_RELAY_APNS_TOPIC: "com.example.hum",
        HUM_RELAY_FCM_URL: "https://fcm.example",
        HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE: "/k/fcm.json",
      },
      readFile,
    );
    assert.equal(config.port, 9001);
    assert.equal(config.issuing, false);
    assert.equal(config.adminKey, "operator-secret-0123456789abcdef");
    assert.deepEqual(config.rate, { perMinute: 30, burst: 40 });
    assert.deepEqual(config.issueRate, { perMinute: 0.1, burst: 6 });
    assert.deepEqual(config.apns, {
      url: "https://apns.example",
      teamId: "TEAM123456",
      keyId: "KEY1234567",
      privateKey: files["/k/apns.p8"],
      topic: "com.example.hum",
    });
    assert.deepEqual(config.fcm, {
      url: "https://fcm.example",
      projectId: "hum-test",
      clientEmail: "relay@hum-test.iam.example",
      privateKey:
        "-----BEGIN PRIVATE KEY-----\nFCM\n-----END PRIVATE KEY-----\n",
      tokenUri: "https://oauth.example/token",
    });
  });

  it("refuses half a provider, a bad number, a short admin key or a plain-HTTP provider", () => {
    assert.throws(
      () =>
        loadRelayConfig(
          { ...base, HUM_RELAY_APNS_URL: "https://a.example" },
          readFile,
        ),
      /HUM_RELAY_APNS_/,
    );
    assert.throws(
      () =>
        loadRelayConfig(
          { ...base, HUM_RELAY_FCM_URL: "https://f.example" },
          readFile,
        ),
      /HUM_RELAY_FCM_/,
    );
    // #791: a rate that rounds to no refill would answer Retry-After: Infinity.
    for (const rate of ["1e-320", "1e-300", "0.0001"])
      assert.throws(
        () =>
          loadRelayConfig(
            { ...base, HUM_RELAY_RATE_PER_MINUTE: rate },
            readFile,
          ),
        /HUM_RELAY_RATE_PER_MINUTE must refill at least one request a day/,
        rate,
      );
    assert.equal(
      loadRelayConfig(
        { ...base, HUM_RELAY_RATE_PER_MINUTE: String(1 / 1440) },
        readFile,
      ).rate.perMinute,
      1 / 1440,
    );
    assert.throws(
      () => loadRelayConfig({ ...base, HUM_RELAY_RATE_BURST: "0" }, readFile),
      /HUM_RELAY_RATE_BURST/,
    );
    assert.throws(
      () => loadRelayConfig({ ...base, HUM_RELAY_RATE_BURST: "0.5" }, readFile),
      /HUM_RELAY_RATE_BURST must be at least 1/,
    );
    assert.throws(
      () =>
        loadRelayConfig({ ...base, HUM_RELAY_ISSUE_PER_HOUR: "0.5" }, readFile),
      /HUM_RELAY_ISSUE_PER_HOUR must be at least 1/,
    );
    assert.throws(
      () => loadRelayConfig({ ...base, HUM_RELAY_PORT: "http" }, readFile),
      /HUM_RELAY_PORT/,
    );
    assert.throws(
      () =>
        loadRelayConfig({ ...base, HUM_RELAY_ADMIN_KEY: "short" }, readFile),
      /HUM_RELAY_ADMIN_KEY/,
    );
    assert.throws(
      () =>
        loadRelayConfig(
          {
            ...base,
            HUM_RELAY_FCM_URL: "http://fcm.example",
            HUM_RELAY_FCM_SERVICE_ACCOUNT_FILE: "/k/fcm.json",
          },
          readFile,
        ),
      /HTTPS/,
    );
  });
});
