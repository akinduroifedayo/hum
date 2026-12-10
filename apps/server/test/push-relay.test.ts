import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { parsePushData } from "@hum/session";
import {
  type PushProvider,
  providerMessage,
  type RelayPacket,
  relayWake,
} from "../src/push-relay.ts";

function fakeProvider(): PushProvider & { sent: RelayPacket[] } {
  const sent: RelayPacket[] = [];
  return {
    sent,
    async forward(packet) {
      sent.push(packet);
      return "sent";
    },
  };
}

const TOKEN = "a3f0".repeat(16);

async function relayed(raw: unknown) {
  const provider = fakeProvider();
  const result = await relayWake(provider, raw);
  return { result, sent: provider.sent };
}

describe("push relay ingress", () => {
  it("forwards a wake-only packet as exactly its three fields", async () => {
    const wake_id = randomUUID();
    const raw = {
      platform: "ios",
      token: TOKEN,
      wake_id,
      envelope: { mode: "wake_only" },
    };
    const { result, sent } = await relayed(JSON.parse(JSON.stringify(raw)));
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(sent, [raw]);
  });

  it("carries only a valid iOS source scope into APNs", async () => {
    const raw = {
      platform: "ios",
      token: TOKEN,
      wake_id: randomUUID(),
      scope: "a".repeat(64),
      envelope: { mode: "wake_only" },
    } as const;
    const { result, sent } = await relayed(raw);
    assert.deepEqual(result, { ok: true });
    const [packet] = sent;
    assert.ok(packet);
    const message = providerMessage(packet);
    assert.equal(message.platform, "ios");
    assert.equal(message.payload.hum_scope, raw.scope);
    for (const extra of [
      { scope: "https://hum.example.test" },
      { scope: "" },
      { platform: "android" },
    ]) {
      assert.deepEqual(await relayed({ ...raw, ...extra }), {
        result: { ok: false, error: "bad_scope" },
        sent: [],
      });
    }
  });

  it("forwards a sealed packet with its ciphertext untouched", async () => {
    const raw = {
      platform: "android",
      token: "fcm-device_01:APA91bHq.Zx",
      wake_id: randomUUID(),
      envelope: { mode: "sealed", ciphertext: "q7Xk-2_bPz0aVw" },
    };
    const { result, sent } = await relayed(raw);
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(sent, [raw]);
  });

  it("refuses record fields or a sender URL beside the packet", async () => {
    for (const extra of [
      { title: "Pump 3 seal leaking" },
      { work_order_id: randomUUID() },
      { server_url: "https://hum.example.test" },
      JSON.parse('{"__proto__": {"title": "Pump 3"}}'),
    ]) {
      const { result, sent } = await relayed({
        platform: "ios",
        token: TOKEN,
        wake_id: randomUUID(),
        envelope: { mode: "wake_only" },
        ...extra,
      });
      assert.deepEqual(result, { ok: false, error: "unknown_field" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses a wake ID that isn't a lower-case UUID", async () => {
    for (const wake_id of [
      "Pump 3 seal leaking",
      "WO-0042",
      randomUUID().toUpperCase(),
      `${randomUUID()} `,
      `{${randomUUID()}}`,
      randomUUID().replaceAll("-", ""),
      42,
      null,
    ]) {
      const { result, sent } = await relayed({
        platform: "ios",
        token: TOKEN,
        wake_id,
        envelope: { mode: "wake_only" },
      });
      assert.deepEqual(result, { ok: false, error: "bad_wake_id" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses a platform other than Apple's or Google's", async () => {
    for (const platform of ["web", "IOS", "", null, undefined, 1]) {
      const { result, sent } = await relayed({
        platform,
        token: TOKEN,
        wake_id: randomUUID(),
        envelope: { mode: "wake_only" },
      });
      assert.deepEqual(result, { ok: false, error: "bad_platform" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses a malformed token", async () => {
    for (const token of [
      "",
      "short",
      "Pump 3 seal leaking at the north line",
      "x".repeat(1025),
      `${TOKEN}\n`,
      ["a", "b"],
      undefined,
    ]) {
      const { result, sent } = await relayed({
        platform: "ios",
        token,
        wake_id: randomUUID(),
        envelope: { mode: "wake_only" },
      });
      assert.deepEqual(result, { ok: false, error: "bad_token" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses an envelope that mixes or misnames the modes", async () => {
    for (const envelope of [
      { mode: "wake_only", ciphertext: "q7Xk2bPz" },
      { mode: "sealed" },
      { mode: "sealed", ciphertext: "q7Xk2bPz", title: "Pump 3" },
      { mode: "plain", text: "Pump 3 seal leaking" },
      { ciphertext: "q7Xk2bPz" },
      "wake_only",
      null,
      undefined,
    ]) {
      const { result, sent } = await relayed({
        platform: "ios",
        token: TOKEN,
        wake_id: randomUUID(),
        envelope,
      });
      assert.deepEqual(result, { ok: false, error: "bad_envelope" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses sealed text that isn't bounded unpadded base64url", async () => {
    for (const ciphertext of [
      "",
      "Pump 3 seal leaking",
      "q7Xk2bPz==",
      "q7Xk+2/b",
      "q7Xk2",
      "A".repeat(3073),
      42,
    ]) {
      const { result, sent } = await relayed({
        platform: "ios",
        token: TOKEN,
        wake_id: randomUUID(),
        envelope: { mode: "sealed", ciphertext },
      });
      assert.deepEqual(result, { ok: false, error: "bad_envelope" });
      assert.deepEqual(sent, []);
    }
  });

  it("refuses a body that isn't an object", async () => {
    for (const raw of [null, "packet", [TOKEN], 7]) {
      const { result, sent } = await relayed(raw);
      assert.deepEqual(result, { ok: false, error: "not_object" });
      assert.deepEqual(sent, []);
    }
  });
});

describe("provider message", () => {
  const wake_id = "0d8f6b2e-41a7-4c3e-9b0a-5f2d7e1c8a64";

  it("gives APNs the placeholder alert the extension rewrites", () => {
    const message = providerMessage({
      platform: "ios",
      token: TOKEN,
      wake_id,
      envelope: { mode: "sealed", ciphertext: "q7Xk-2_bPz0aVw" },
    });
    assert.deepEqual(message, {
      platform: "ios",
      token: TOKEN,
      headers: { "apns-push-type": "alert", "apns-priority": "10" },
      payload: {
        aps: {
          alert: { title: "Hum", body: "New activity in Hum" },
          "mutable-content": 1,
          "thread-id": "hum",
          sound: "default",
        },
        hum_wake: wake_id,
        hum_sealed: "q7Xk-2_bPz0aVw",
      },
    });
    assert.deepEqual(
      parsePushData(message.platform === "ios" ? message.payload : null),
      { wakeId: wake_id, sealed: "q7Xk-2_bPz0aVw" },
    );
  });

  it("gives FCM a data-only message at high priority", () => {
    const message = providerMessage({
      platform: "android",
      token: "fcm-device_01:APA91bHq.Zx",
      wake_id,
      envelope: { mode: "wake_only" },
    });
    assert.deepEqual(message, {
      platform: "android",
      message: {
        token: "fcm-device_01:APA91bHq.Zx",
        data: { hum_wake: wake_id },
        android: { priority: "high" },
      },
    });
    assert.deepEqual(
      parsePushData(
        message.platform === "android" ? message.message.data : null,
      ),
      { wakeId: wake_id, sealed: null },
    );
  });
});
