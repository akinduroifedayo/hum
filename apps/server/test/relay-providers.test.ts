import assert from "node:assert/strict";
import {
  generateKeyPairSync,
  type KeyObject,
  randomUUID,
  verify,
} from "node:crypto";
import http2 from "node:http2";
import net, { type AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  createApnsProvider,
  createFcmProvider,
  createHttp2Poster,
  createPlatformProvider,
  type Http2Post,
  type PushProvider,
  providerMessage,
  type RelayPacket,
} from "../src/push-relay.ts";

const TOKEN = "a3f0".repeat(16);

function packet(over: Partial<RelayPacket> = {}): RelayPacket {
  return {
    platform: "ios",
    token: TOKEN,
    wake_id: randomUUID(),
    envelope: { mode: "wake_only" },
    ...over,
  };
}

function decodeJwt(jwt: string) {
  const [h, c, s] = jwt.split(".");
  assert.ok(h && c && s, jwt);
  const json = (part: string) =>
    JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  return {
    header: json(h),
    claims: json(c),
    signed: Buffer.from(`${h}.${c}`),
    signature: Buffer.from(s, "base64url"),
  };
}

describe("APNs sender", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const settings = {
    url: "https://apns.example",
    teamId: "TEAM123456",
    keyId: "KEY1234567",
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    topic: "com.example.hum",
  };

  function apns(
    answers: { status: number; body?: string }[] = [],
    start = 1_700_000_000_000,
  ) {
    let clock = start;
    let mono = 0;
    const calls: Parameters<Http2Post>[] = [];
    const post: Http2Post = async (...args) => {
      calls.push(args);
      const answer = answers.shift() ?? { status: 200 };
      return { status: answer.status, body: answer.body ?? "" };
    };
    const provider = createApnsProvider(settings, {
      post,
      now: () => clock,
      elapsed: () => mono,
    });
    return {
      provider,
      calls,
      tick: (ms: number) => {
        clock += ms;
        mono += ms;
      },
      /** Steps only the wall clock, as an NTP correction would. */
      stepWall: (ms: number) => {
        clock += ms;
      },
    };
  }

  function bearer(call: Parameters<Http2Post>[0] | undefined) {
    const auth = call?.headers.authorization ?? "";
    assert.match(auth, /^bearer /);
    return auth.slice("bearer ".length);
  }

  it("posts the provider message to the device path with a signed ES256 token", async () => {
    const a = apns();
    const p = packet({
      scope: "b".repeat(64),
      envelope: { mode: "sealed", ciphertext: "QUJD" },
    });
    assert.equal(await a.provider.forward(p), "sent");
    assert.equal(a.calls.length, 1);
    const [req] = a.calls[0] ?? [];
    assert.ok(req);
    const message = providerMessage(p);
    assert.equal(message.platform, "ios");
    if (message.platform !== "ios") return;
    assert.equal(req.origin, "https://apns.example");
    assert.equal(req.path, `/3/device/${TOKEN}`);
    assert.equal(req.headers["apns-topic"], "com.example.hum");
    assert.equal(req.headers["apns-push-type"], "alert");
    assert.equal(req.headers["apns-priority"], "10");
    assert.equal(req.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(req.body), message.payload);
    const jwt = decodeJwt(bearer(req));
    assert.deepEqual(jwt.header, { alg: "ES256", kid: "KEY1234567" });
    assert.deepEqual(jwt.claims, { iss: "TEAM123456", iat: 1_700_000_000 });
    assert.ok(
      verify(
        "sha256",
        jwt.signed,
        { key: publicKey as KeyObject, dsaEncoding: "ieee-p1363" },
        jwt.signature,
      ),
    );
  });

  it("reuses its token for 40 minutes, then signs a new one", async () => {
    const a = apns();
    await a.provider.forward(packet());
    a.tick(39 * 60_000);
    await a.provider.forward(packet());
    a.tick(2 * 60_000);
    await a.provider.forward(packet());
    const [t1, t2, t3] = a.calls.map(([req]) => bearer(req));
    assert.equal(t1, t2);
    assert.notEqual(t2, t3);
  });

  it("ages its token by elapsed time, so a wall-clock step neither keeps nor drops it early", async () => {
    const a = apns();
    await a.provider.forward(packet());
    a.stepWall(2 * 60 * 60_000);
    await a.provider.forward(packet());
    a.stepWall(-3 * 60 * 60_000);
    a.tick(41 * 60_000);
    await a.provider.forward(packet());
    const [t1, t2, t3] = a.calls.map(([req]) => bearer(req));
    assert.equal(t1, t2);
    assert.notEqual(t2, t3);
    // The new token still carries wall time as its issue time.
    assert.equal(
      decodeJwt(t3 ?? "").claims.iat,
      1_700_000_000 - 60 * 60 + 41 * 60,
    );
  });

  it("maps a dead or foreign device token to invalid_device", async () => {
    const a = apns([
      { status: 410, body: JSON.stringify({ reason: "Unregistered" }) },
      { status: 400, body: JSON.stringify({ reason: "BadDeviceToken" }) },
      {
        status: 400,
        body: JSON.stringify({ reason: "DeviceTokenNotForTopic" }),
      },
    ]);
    for (let i = 0; i < 3; i++)
      assert.equal(await a.provider.forward(packet()), "invalid_device");
  });

  it("throws on any other answer, naming the status and reason only", async () => {
    const a = apns([
      { status: 400, body: JSON.stringify({ reason: "PayloadTooLarge" }) },
      { status: 500, body: "not json" },
    ]);
    await assert.rejects(a.provider.forward(packet()), (err: Error) => {
      assert.match(err.message, /400 PayloadTooLarge/);
      assert.ok(!err.message.includes(TOKEN));
      return true;
    });
    await assert.rejects(a.provider.forward(packet()), /500/);
  });

  it("names an undocumented reason unrecognised, so an echoed token never reaches a log", async () => {
    const a = apns([{ status: 400, body: JSON.stringify({ reason: TOKEN }) }]);
    await assert.rejects(a.provider.forward(packet()), (err: Error) => {
      assert.equal(err.message, "APNs 400 unrecognised");
      return true;
    });
  });

  it("signs a fresh token after Apple refuses the current one", async () => {
    const a = apns([
      { status: 403, body: JSON.stringify({ reason: "ExpiredProviderToken" }) },
    ]);
    await assert.rejects(a.provider.forward(packet()), /ExpiredProviderToken/);
    a.tick(1000);
    await a.provider.forward(packet());
    const [t1, t2] = a.calls.map(([req]) => bearer(req));
    assert.notEqual(t1, t2);
  });

  it("drops only the token a refused request carried, so a late refusal can't burn a newer one", async () => {
    let clock = 1_700_000_000_000;
    const calls: Parameters<Http2Post>[] = [];
    const answers: ((a: { status: number; body: string }) => void)[] = [];
    const post: Http2Post = (...args) => {
      calls.push(args);
      return new Promise((resolve) => answers.push(resolve));
    };
    const provider = createApnsProvider(settings, {
      post,
      now: () => clock,
      elapsed: () => clock,
    });
    const refused = {
      status: 403,
      body: JSON.stringify({ reason: "ExpiredProviderToken" }),
    };
    // Two pushes go out on the same token, A.
    const first = provider.forward(packet());
    const second = provider.forward(packet());
    answers[0]?.(refused);
    await assert.rejects(first, /ExpiredProviderToken/);
    // Apple refused A, so the next push signs B.
    clock += 1000;
    const third = provider.forward(packet());
    answers[2]?.({ status: 200, body: "" });
    await third;
    // The second push's refusal of A arrives late: B must survive it.
    answers[1]?.(refused);
    await assert.rejects(second, /ExpiredProviderToken/);
    clock += 1000;
    const fourth = provider.forward(packet());
    answers[3]?.({ status: 200, body: "" });
    await fourth;
    const [a1, a2, b, after] = calls.map(([req]) => bearer(req));
    assert.equal(a1, a2);
    assert.notEqual(b, a1);
    assert.equal(after, b);
  });

  it("refuses an Android packet", async () => {
    const a = apns();
    await assert.rejects(a.provider.forward(packet({ platform: "android" })));
    assert.equal(a.calls.length, 0);
  });
});

describe("HTTP/2 transport", () => {
  it("posts over one reused HTTP/2 session and returns status and body", async (t) => {
    const seen: { path: string; auth: string; body: string }[] = [];
    let sessions = 0;
    const server = http2.createServer();
    server.on("session", () => {
      sessions++;
    });
    server.on("stream", (stream, headers) => {
      let body = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        body += chunk;
      });
      stream.on("end", () => {
        seen.push({
          path: String(headers[":path"]),
          auth: String(headers.authorization),
          body,
        });
        stream.respond({ ":status": 410 });
        stream.end(JSON.stringify({ reason: "Unregistered" }));
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const poster = createHttp2Poster({ timeoutMs: 2000 });
    t.after(async () => {
      poster.close();
      await new Promise((resolve) => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (let i = 0; i < 2; i++) {
      const res = await poster.post({
        origin,
        path: `/3/device/${TOKEN}`,
        headers: { authorization: "bearer x" },
        body: '{"a":1}',
      });
      assert.deepEqual(res, {
        status: 410,
        body: JSON.stringify({ reason: "Unregistered" }),
      });
    }
    assert.equal(sessions, 1);
    assert.deepEqual(seen[0], {
      path: `/3/device/${TOKEN}`,
      auth: "bearer x",
      body: '{"a":1}',
    });
  });

  it("times out a request that gets no answer", async (t) => {
    const server = http2.createServer();
    server.on("stream", () => {});
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const poster = createHttp2Poster({ timeoutMs: 100 });
    t.after(async () => {
      poster.close();
      await new Promise((resolve) => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await assert.rejects(
      poster.post({ origin, path: "/", headers: {}, body: "" }),
      /timed out/,
    );
  });
});

describe("HTTP/2 transport, stalled connection", () => {
  it("drops a session whose setup never finishes, so the next push reconnects", async (t) => {
    // Accepts TCP but never speaks HTTP/2, like a stalled TLS handshake.
    const sockets: net.Socket[] = [];
    const server = net.createServer((socket) => {
      sockets.push(socket);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const poster = createHttp2Poster({ timeoutMs: 100 });
    t.after(async () => {
      poster.close();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (let i = 0; i < 2; i++) {
      await assert.rejects(
        poster.post({ origin, path: "/", headers: {}, body: "" }),
        /timed out/,
      );
    }
    assert.equal(sockets.length, 2);
  });
});

describe("FCM sender", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const settings = {
    url: "https://fcm.example",
    projectId: "hum-test",
    clientEmail: "relay@hum-test.iam.example",
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    tokenUri: "https://oauth.example/token",
  };

  function fcm(sendAnswers: { status: number; body?: unknown }[] = []) {
    let clock = 1_700_000_000_000;
    const tokenRequests: URLSearchParams[] = [];
    const sends: { url: string; auth: string; body: unknown }[] = [];
    let issued = 0;
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === settings.tokenUri) {
        assert.equal(init?.method, "POST");
        assert.equal(
          new Headers(init?.headers).get("content-type"),
          "application/x-www-form-urlencoded",
        );
        tokenRequests.push(new URLSearchParams(String(init?.body)));
        issued++;
        return Response.json({
          access_token: `ya29.token-${issued}`,
          expires_in: 3600,
          token_type: "Bearer",
        });
      }
      sends.push({
        url,
        auth: new Headers(init?.headers).get("authorization") ?? "",
        body: JSON.parse(String(init?.body)),
      });
      const answer = sendAnswers.shift() ?? {
        status: 200,
        body: { name: "projects/hum-test/messages/1" },
      };
      return Response.json(answer.body ?? {}, { status: answer.status });
    }) as typeof fetch;
    let mono = 0;
    const provider = createFcmProvider(settings, {
      fetchImpl,
      now: () => clock,
      elapsed: () => mono,
    });
    return {
      provider,
      tokenRequests,
      sends,
      tick: (ms: number) => {
        clock += ms;
        mono += ms;
      },
      /** Steps only the wall clock, as an NTP correction would. */
      stepWall: (ms: number) => {
        clock += ms;
      },
    };
  }

  const android = (over: Partial<RelayPacket> = {}) =>
    packet({ platform: "android", ...over });

  it("trades a signed service-account assertion for a token, then sends the data message", async () => {
    const f = fcm();
    const p = android({ envelope: { mode: "sealed", ciphertext: "QUJD" } });
    assert.equal(await f.provider.forward(p), "sent");
    assert.equal(f.tokenRequests.length, 1);
    const form = f.tokenRequests[0];
    assert.equal(
      form?.get("grant_type"),
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    );
    const jwt = decodeJwt(form?.get("assertion") ?? "");
    assert.deepEqual(jwt.header, { alg: "RS256", typ: "JWT" });
    assert.deepEqual(jwt.claims, {
      iss: "relay@hum-test.iam.example",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth.example/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    assert.ok(verify("sha256", jwt.signed, publicKey, jwt.signature));
    const message = providerMessage(p);
    assert.equal(message.platform, "android");
    if (message.platform !== "android") return;
    assert.deepEqual(f.sends, [
      {
        url: "https://fcm.example/v1/projects/hum-test/messages:send",
        auth: "Bearer ya29.token-1",
        body: { message: message.message },
      },
    ]);
  });

  it("reuses the access token until a minute before it expires", async () => {
    const f = fcm();
    await f.provider.forward(android());
    f.tick(58 * 60_000);
    await f.provider.forward(android());
    f.tick(2 * 60_000);
    await f.provider.forward(android());
    assert.equal(f.tokenRequests.length, 2);
    assert.deepEqual(
      f.sends.map((s) => s.auth),
      ["Bearer ya29.token-1", "Bearer ya29.token-1", "Bearer ya29.token-2"],
    );
  });

  it("runs the access token out by elapsed time, not the wall clock", async () => {
    const f = fcm();
    await f.provider.forward(android());
    f.stepWall(2 * 60 * 60_000);
    await f.provider.forward(android());
    f.stepWall(-3 * 60 * 60_000);
    f.tick(60 * 60_000);
    await f.provider.forward(android());
    assert.equal(f.tokenRequests.length, 2);
    const claims = decodeJwt(f.tokenRequests[1]?.get("assertion") ?? "").claims;
    assert.equal(claims.iat, 1_700_000_000 - 60 * 60 + 60 * 60);
  });

  it("maps an unregistered or rejected registration token to invalid_device", async () => {
    const f = fcm([
      {
        status: 404,
        body: {
          error: {
            code: 404,
            status: "NOT_FOUND",
            details: [
              {
                "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError",
                errorCode: "UNREGISTERED",
              },
            ],
          },
        },
      },
      {
        status: 400,
        body: {
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.BadRequest",
                fieldViolations: [
                  { field: "message.token", description: "Invalid token" },
                ],
              },
            ],
          },
        },
      },
    ]);
    assert.equal(await f.provider.forward(android()), "invalid_device");
    assert.equal(await f.provider.forward(android()), "invalid_device");
  });

  it("throws on other errors and fetches a new token after a 401", async () => {
    const f = fcm([
      {
        status: 400,
        body: {
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.BadRequest",
                fieldViolations: [{ field: "message.data" }],
              },
            ],
          },
        },
      },
      { status: 500, body: { error: { code: 500, status: TOKEN } } },
      {
        status: 401,
        body: { error: { code: 401, status: "UNAUTHENTICATED" } },
      },
    ]);
    await assert.rejects(f.provider.forward(android()), /400 INVALID_ARGUMENT/);
    await assert.rejects(
      f.provider.forward(android()),
      /FCM 500 unrecognised$/,
    );
    await assert.rejects(f.provider.forward(android()), /401/);
    await f.provider.forward(android());
    assert.equal(f.tokenRequests.length, 2);
  });

  it("refuses an iOS packet", async () => {
    const f = fcm();
    await assert.rejects(f.provider.forward(packet()));
    assert.equal(f.sends.length, 0);
  });
});

describe("platform routing", () => {
  it("hands each packet to its platform's sender, or says none is set up", async () => {
    const seen: string[] = [];
    const ios: PushProvider = {
      async forward(p) {
        seen.push(`ios:${p.wake_id}`);
        return "sent";
      },
    };
    const provider = createPlatformProvider({ ios });
    const p = packet();
    assert.equal(await provider.forward(p), "sent");
    assert.equal(
      await provider.forward(packet({ platform: "android" })),
      "platform_unavailable",
    );
    assert.deepEqual(seen, [`ios:${p.wake_id}`]);
  });
});
