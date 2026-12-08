import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePushData, pushPlaceholder } from "../src/push-payload.ts";

// What APNs and FCM carry to a phone signed in to a self-hosted Hum (#414).

const WAKE = "0d8f6b2e-41a7-4c3e-9b0a-5f2d7e1c8a64";
const SEALED = "BEx9-q_7Zk2Pw0aVw3sT";

describe("push data from the provider", () => {
  it("reads a fetch wake and a sealed wake", () => {
    assert.deepEqual(parsePushData({ hum_wake: WAKE }), {
      wakeId: WAKE,
      sealed: null,
    });
    assert.deepEqual(parsePushData({ hum_wake: WAKE, hum_sealed: SEALED }), {
      wakeId: WAKE,
      sealed: SEALED,
    });
  });

  it("reads FCM data, whose absent keys come as null, and APNs userInfo", () => {
    assert.deepEqual(
      parsePushData({ hum_wake: WAKE, hum_sealed: null, dataString: null }),
      { wakeId: WAKE, sealed: null },
    );
    assert.deepEqual(
      parsePushData({
        aps: { alert: { title: "Hum" }, "mutable-content": 1 },
        hum_wake: WAKE,
      }),
      { wakeId: WAKE, sealed: null },
    );
  });

  it("is not a Hum push without a well-formed wake ID", () => {
    for (const raw of [
      null,
      "hum_wake",
      [WAKE],
      {},
      { hum_wake: 42 },
      { hum_wake: "WO-0142" },
      { hum_wake: WAKE.toUpperCase() },
      { hum_wake: `${WAKE} ` },
    ])
      assert.equal(parsePushData(raw), null, JSON.stringify(raw));
  });

  it("refuses sealed text that isn't base64url within the relay's bound", () => {
    for (const sealed of [
      "",
      "a",
      "abcde",
      "has space",
      "plus+slash/",
      "x".repeat(3073),
      7,
    ])
      assert.equal(
        parsePushData({ hum_wake: WAKE, hum_sealed: sealed }),
        null,
        String(sealed),
      );
  });
});

describe("the placeholder", () => {
  it("names nothing but Hum", () => {
    assert.deepEqual(pushPlaceholder(), {
      title: "Hum",
      body: "New activity in Hum",
    });
  });
});
