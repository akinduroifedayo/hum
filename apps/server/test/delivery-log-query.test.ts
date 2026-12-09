import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeDeliveryCursor,
  parseDeliveryLogQuery,
} from "../src/delivery-log-query.ts";

const id = "84739ea5-9a67-4d6b-a9f7-aab6a4396d95";
const at = "2026-12-09T02:00:00.123456Z";

test("delivery pagination preserves database precision and accepts legacy push cursors", () => {
  for (const channel of ["push", "email"] as const) {
    const before = encodeDeliveryCursor(at, id, channel);
    assert.deepEqual(parseDeliveryLogQuery({ before })?.before, {
      at,
      id,
      channel,
    });
  }
  assert.deepEqual(parseDeliveryLogQuery({ before: `${at}_${id}` })?.before, {
    at,
    id,
    channel: "push",
  });
  for (const before of [
    `${at}_${id}_`,
    `${at}_${id}_sms`,
    `${at}_${id}_push_email`,
  ]) {
    assert.equal(parseDeliveryLogQuery({ before }), null);
  }
});

test("the recipient filter accepts a person or a trimmed address", () => {
  assert.equal(parseDeliveryLogQuery({ person_id: id })?.personId, id);
  assert.equal(
    parseDeliveryLogQuery({ recipient_address: "  Outside@Example.test  " })
      ?.address,
    "Outside@Example.test",
  );
  assert.equal(
    parseDeliveryLogQuery({
      person_id: id,
      recipient_address: "outside@example.test",
    }),
    null,
  );
  for (const recipient_address of [" ", "x\0y", "a".repeat(255)]) {
    assert.equal(parseDeliveryLogQuery({ recipient_address }), null);
  }
});
