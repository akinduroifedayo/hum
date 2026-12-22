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

test("the report and schedule filters take an id each, and refuse anything else", () => {
  const query = parseDeliveryLogQuery({ report_id: id, schedule_id: id });
  assert.deepEqual([query?.reportId, query?.scheduleId], [id, id]);
  const none = parseDeliveryLogQuery({});
  assert.deepEqual([none?.reportId, none?.scheduleId], [null, null]);
  for (const key of ["report_id", "schedule_id"])
    for (const value of ["", "weekly", `${id},${id}`])
      assert.equal(parseDeliveryLogQuery({ [key]: value }), null, key);
});

test("the recipient filter takes a person, or every requester outside Hum but never an address (#288)", () => {
  assert.equal(parseDeliveryLogQuery({ person_id: id })?.personId, id);
  assert.equal(parseDeliveryLogQuery({ recipient: "outside" })?.outside, true);
  assert.equal(parseDeliveryLogQuery({})?.outside, false);
  assert.equal(
    parseDeliveryLogQuery({ person_id: id, recipient: "outside" }),
    null,
  );
  assert.equal(
    parseDeliveryLogQuery({ recipient: "outside@example.test" }),
    null,
  );
  assert.equal(
    "address" in
      (parseDeliveryLogQuery({ recipient_address: "a@example.test" }) ?? {}),
    false,
  );
});
