import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ProtocolError,
  parsePullRequest,
  parsePushRequest,
} from "../src/protocol.ts";

const change = {
  change_id: "c-1",
  table: "site",
  record_id: "6F1C2A52-0D0E-4B65-9A57-1F0D7C3B9A01",
  site_id: "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01",
  op: "update",
  fields: { name: "North Plant" },
  base: { name: 3 },
  made_at: "2026-12-02T10:00:00.000Z",
};

describe("protocol parsing at the server boundary", () => {
  it("accepts a well-formed push and lower-cases ids", () => {
    const { changes } = parsePushRequest({ changes: [change] });
    assert.equal(changes[0]?.record_id, "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01");
    assert.deepEqual(changes[0]?.fields, { name: "North Plant" });
  });

  it("accepts on-the-spot metadata only on a work order create with valid timer snapshots", () => {
    const start = {
      person_id: change.site_id,
      machine_stopped: false,
      timer_snapshot: [],
    };
    const create = {
      ...change,
      table: "work_order",
      op: "create",
      on_the_spot: start,
    };
    assert.deepEqual(
      parsePushRequest({ changes: [create] }).changes[0]?.on_the_spot,
      start,
    );
    for (const bad of [
      { ...create, op: "update" },
      { ...create, table: "asset" },
      {
        ...create,
        on_the_spot: { ...start, timer_snapshot: [{ since: "bad" }] },
      },
    ]) {
      assert.throws(() => parsePushRequest({ changes: [bad] }), ProtocolError);
    }
  });

  it("keeps a change's reason as sent", () => {
    const { changes } = parsePushRequest({
      changes: [{ ...change, reason: " Breakdown on line 3 " }],
    });
    assert.equal(changes[0]?.reason, " Breakdown on line 3 ");
  });

  for (const [what, bad] of [
    ["an unknown op", { ...change, op: "upsert" }],
    ["a record id that is not a uuid", { ...change, record_id: "site-1" }],
    ["a table name that is not an identifier", { ...change, table: "site;" }],
    [
      "a field name that is not an identifier",
      { ...change, fields: { "a b": 1 } },
    ],
    ["a negative base version", { ...change, base: { name: -1 } }],
    ["a missing change id", { ...change, change_id: "" }],
    ["a timestamp that is not one", { ...change, made_at: "yesterday" }],
    ["a reason that is not text", { ...change, reason: 7 }],
  ] as const) {
    it(`refuses ${what}`, () => {
      assert.throws(() => parsePushRequest({ changes: [bad] }), ProtocolError);
    });
  }

  it("refuses a pull whose cursors are not keyed by site uuid", () => {
    assert.throws(
      () => parsePullRequest({ cursors: { "site-1": "" } }),
      ProtocolError,
    );
    assert.deepEqual(parsePullRequest({ cursors: {} }), { cursors: {} });
  });
});
