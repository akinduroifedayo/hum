import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import {
  fixedReadingMessage,
  verifyFixedReading,
} from "../src/fixed-reading-proof.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const key = publicKey
  .export({ format: "der", type: "spki" })
  .toString("base64url");
const context = {
  approvalId: "00000000-0000-4000-8000-000000000001",
  siteId: "00000000-0000-4000-8000-000000000002",
  agentId: "00000000-0000-4000-8000-000000000003",
  keyId: "00000000-0000-4000-8000-000000000004",
  meterId: "00000000-0000-4000-8000-000000000005",
  sourceRevision: "sensor-a/v1",
  mappingRevision: "temperature-celsius/v1",
  minimum: -10,
  maximum: 80,
};
const event = {
  eventId: "00000000-0000-4000-8000-000000000006",
  value: 21.5,
  recordedAt: "2027-01-01T12:00:00.000Z",
};
const signature = sign(
  null,
  fixedReadingMessage(context, event),
  privateKey,
).toString("base64url");

test("a pinned device authenticates the exact reviewed reading", () => {
  assert.equal(verifyFixedReading(key, context, event, signature), true);
});

test("changing the key, operation context, value, time, or event invalidates the proof", () => {
  for (const [field, value] of Object.entries(context)) {
    const changed = typeof value === "number" ? value + 1 : value + "-changed";
    assert.equal(
      verifyFixedReading(
        key,
        { ...context, [field]: changed },
        event,
        signature,
      ),
      false,
      field,
    );
  }
  for (const [field, value] of Object.entries(event)) {
    const changed = typeof value === "number" ? value + 1 : value + "-changed";
    assert.equal(
      verifyFixedReading(
        key,
        context,
        { ...event, [field]: changed },
        signature,
      ),
      false,
      field,
    );
  }
  assert.equal(verifyFixedReading(key, context, event, ""), false);
  assert.equal(
    verifyFixedReading("caller-claimed-key", context, event, signature),
    false,
  );
  assert.equal(
    verifyFixedReading(key, context, event, signature + "=="),
    false,
  );
});

test("even the device signer cannot authorize an out-of-range reading", () => {
  const outside = { ...event, value: 90 };
  const proof = sign(
    null,
    fixedReadingMessage(context, outside),
    privateKey,
  ).toString("base64url");
  assert.equal(verifyFixedReading(key, context, outside, proof), false);
});
