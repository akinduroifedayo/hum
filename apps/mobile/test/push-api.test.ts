import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pushApi } from "../src/push/push-api.ts";

// The push routes (#414) go through humFetch's options.fetch here.

const SERVER = "https://hum.example.test";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const WAKE = "0b6f4c1e-3a52-4d7e-9c11-5e2a7b8d9f01";
const TOKEN = "phone-session-token";

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function server(status: number, answer: unknown) {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (url: string, init: RequestInit) => {
      sent.push({
        url,
        method: init.method ?? "GET",
        headers: init.headers as Record<string, string>,
        body:
          init.body === undefined ? undefined : JSON.parse(String(init.body)),
      });
      return new Response(status === 204 ? null : JSON.stringify(answer), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

describe("push api", () => {
  it("reads the push mode from the person's notification settings", async () => {
    const hum = server(200, { push_mode: "sealed", version: 3 });
    const answer = await pushApi(SERVER, TOKEN, hum).mode(SITE);
    assert.deepEqual(answer, { kind: "ok", value: "sealed" });
    assert.equal(
      hum.sent[0]?.url,
      `${SERVER}/api/notification-settings?site=${SITE}`,
    );
    assert.equal(hum.sent[0]?.headers.authorization, `Bearer ${TOKEN}`);
  });

  it("answers null on Hum Cloud and no_inbox for a Requester", async () => {
    assert.deepEqual(
      await pushApi(SERVER, TOKEN, server(200, { push_mode: null })).mode(SITE),
      { kind: "ok", value: null },
    );
    assert.deepEqual(
      await pushApi(SERVER, TOKEN, server(403, { error: "no_inbox" })).mode(
        SITE,
      ),
      { kind: "refused", error: { error: "no_inbox" } },
    );
  });

  it("treats a mode it doesn't know as no answer", async () => {
    assert.deepEqual(
      await pushApi(SERVER, TOKEN, server(200, { push_mode: "loud" })).mode(
        SITE,
      ),
      { kind: "unreachable" },
    );
  });

  it("registers and ends the device", async () => {
    const hum = server(204, null);
    const api = pushApi(SERVER, TOKEN, hum);
    const body = {
      platform: "android" as const,
      token: "fcm-token-1",
      sealed_key: "BPq3x-sealed-key-for-tests",
    };
    assert.equal((await api.register(body)).kind, "ok");
    assert.equal((await api.unregister()).kind, "ok");
    assert.deepEqual(
      hum.sent.map((s) => [s.method, s.url, s.body]),
      [
        ["POST", `${SERVER}/api/push/device`, body],
        ["DELETE", `${SERVER}/api/push/device`, undefined],
      ],
    );
  });

  it("reads the opaque scope from registration and accepts an older response", async () => {
    const body = {
      platform: "ios",
      token: "apns-token-1",
      sealed_key: null,
    } as const;
    const scope = "a".repeat(64);
    for (const [answer, value] of [
      [{ ok: true, scope }, scope],
      [{ ok: true }, null],
      [{ ok: true, scope: SERVER }, null],
    ] as const) {
      assert.deepEqual(
        await pushApi(SERVER, TOKEN, server(200, answer)).register(body),
        { kind: "ok", value },
      );
    }
  });

  it("hands back the wake answer as Hum sent it", async () => {
    const wake = { wake_id: WAKE, text: { title: "", body: "Moved to Ready" } };
    const hum = server(200, wake);
    assert.deepEqual(await pushApi(SERVER, TOKEN, hum).wake(WAKE), {
      kind: "ok",
      value: wake,
    });
    assert.equal(hum.sent[0]?.url, `${SERVER}/api/push/wakes/${WAKE}`);
  });

  it("sends no token over plain http in a release build", async () => {
    const hum = server(200, { push_mode: "fetch" });
    const answer = await pushApi("http://hum.example.test", TOKEN, hum).mode(
      SITE,
    );
    assert.deepEqual(answer, { kind: "unreachable" });
    assert.equal(hum.sent.length, 0);
  });
});
