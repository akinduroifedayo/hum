import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptEffect,
  movementMoney,
  parseConflictCommand,
  parseConflictRow,
  parseLateChoice,
  parseReviewRow,
  rejectReasonProblem,
  wasNowOf,
} from "../src/index.ts";

const base = {
  id: "r1",
  site_id: "s1",
  table_name: "asset",
  record_id: "a1",
  status: "open",
  route: "review_queue",
  version: 1,
};

describe("late entries (#77)", () => {
  it("shows the Needs update note without exposing document or version IDs (#1104)", () => {
    const row = parseReviewRow({
      ...base,
      table_name: "document_note",
      detail: true,
      late_reason: "access_ended",
      entry_op: "create",
      entry_fields: {
        title: "Seal drawing",
        note: "Check bore",
        version_id: "v1",
        document_id: "d1",
      },
    });
    assert.ok(row?.detail);
    assert.equal(acceptEffect(row, null), "apply");
    assert.deepEqual(wasNowOf(row), [
      { field: "Needs update", was: null, now: "Check bore" },
    ]);
  });

  it("shows a held count's cost variance only when Hum sent it (#1121)", () => {
    const held = {
      ...base,
      table_name: "part_bin_count",
      detail: true,
      late_reason: "count_discrepancy",
      late_was: { expected_quantity: "10.000" },
      entry_op: "create",
      entry_fields: {
        quantity: "8.000",
        proposed_adjustment: "-2.000",
        reason: "Two seals missing",
      },
    };
    const rows = (row: Record<string, unknown>) => {
      const entry = parseReviewRow(row);
      assert.ok(entry?.detail);
      return wasNowOf(entry);
    };
    const without = rows(held);
    assert.ok(!without.some(({ field }) => field === "Cost variance"));
    assert.deepEqual(
      rows({ ...held, cost_variance: { amount: "16.0000", currency: "USD" } }),
      [
        ...without.slice(0, 2),
        { field: "Cost variance", was: null, now: movementMoney("USD", 16) },
        ...without.slice(2),
      ],
    );
    assert.deepEqual(
      rows({ ...held, cost_variance: { amount: "", currency: "USD" } }),
      without,
      "a malformed amount never draws a row",
    );
  });

  it("reads a late entry whole for its author and reviewers, and only its marker for others", () => {
    const row = parseReviewRow({
      ...base,
      detail: true,
      late_reason: "retired",
      late_at: "2026-12-04T10:00:00Z",
      late_was: { make: "Old" },
      entry_op: "update",
      entry_fields: { make: "New" },
      change_id: "c1",
      client_person_id: "p1",
      client_name: "Pia Planner",
      client_device: "phone",
      client_made_at: "2026-12-04T09:00:00Z",
      client_made_offline: true,
      client_received_at: "2026-12-04T11:00:00Z",
      resolution: "rejected",
      reject_reason: "Scrapped",
    });
    assert.equal(row?.detail, true);
    assert.equal(row?.detail && row.reject_reason, "Scrapped");
    assert.deepEqual(row?.detail && row.fields, { make: "New" });
    assert.equal(row?.detail && row.pending, false, "open: nothing to undo");
    const pending = parseReviewRow({
      ...base,
      detail: true,
      late_reason: "retired",
      entry_op: "update",
      status: "resolved",
      resolution: "noted",
      resolved_change_id: "d1",
      undo_until: "2026-12-04T11:00:30Z",
    });
    assert.deepEqual(
      pending?.detail && [pending.pending, pending.resolved_change_id],
      [true, "d1"],
      "decided, with Hum still taking its Undo",
    );
    const final = parseReviewRow({
      ...base,
      detail: true,
      late_reason: "retired",
      entry_op: "update",
      status: "resolved",
      resolution: "noted",
      undo_until: null,
    });
    assert.equal(final?.detail && final.pending, false);
    assert.deepEqual(parseReviewRow({ ...base, detail: false }), {
      detail: false,
      id: "r1",
      site_id: "s1",
      table_name: "asset",
      record_id: "a1",
      status: "open",
      version: 1,
    });
    assert.equal(parseReviewRow({ ...base, route: "conflict_inbox" }), null);
    assert.equal(
      parseConflictRow({ ...base, field: "make", detail: false }),
      null,
      "a late entry is never read as a clash",
    );
  });

  it("reads a late Conflict Inbox choice as the one field and the value its author picked (#240)", () => {
    const row = parseReviewRow({
      ...base,
      detail: true,
      late_reason: "access_ended",
      late_was: { model: "Server model" },
      late_choice: { field: "model", keep: "server", value: "Seen model" },
      entry_op: "command",
      entry_fields: { kind: "settle", keep: "server", seen: 2 },
    });
    assert.deepEqual(row?.detail && [row.op, row.fields, row.choice], [
      "choice",
      { model: "Seen model" },
      { field: "model", keep: "server" },
    ]);
    assert.deepEqual(row?.detail && wasNowOf(row), [
      { field: "Model", was: "Server model", now: "Seen model" },
    ]);
    const plain = parseReviewRow({
      ...base,
      detail: true,
      late_reason: "access_ended",
      late_choice: null,
      entry_op: "update",
      entry_fields: { model: "New" },
    });
    assert.deepEqual(plain?.detail && [plain.op, plain.choice], [
      "update",
      null,
    ]);
    assert.equal(
      parseLateChoice({ field: "model", keep: "mine", value: 1 }),
      null,
    );
    assert.equal(parseLateChoice({ field: "model", keep: "device" }), null);
  });

  it("keeps an entry that arrived on a Retired asset as a note, even once restored; leaves every Retired asset unchanged", () => {
    const entry = (
      late_reason: "retired" | "access_ended",
      op = "update",
      kind?: string,
    ) => ({
      late_reason,
      table_name: "asset",
      op,
      fields: kind ? { kind } : { make: "X" },
    });
    assert.equal(acceptEffect(entry("retired"), "in_storage"), "keep_as_note");
    assert.equal(
      acceptEffect(entry("access_ended"), "retired"),
      "keep_as_note",
    );
    assert.equal(acceptEffect(entry("access_ended"), "in_service"), "apply");
    assert.equal(
      acceptEffect(entry("access_ended", "command", "restore"), "retired"),
      "keep_as_note",
    );
    assert.equal(
      acceptEffect(entry("access_ended", "command", "state"), "retired"),
      "keep_as_note",
    );
  });

  it("parses accept and reject; a reject needs 1 to 500 characters", () => {
    assert.deepEqual(parseConflictCommand({ kind: "accept", seen: 4 }), {
      kind: "accept",
      seen: 4,
    });
    assert.equal(parseConflictCommand({ kind: "accept" }), null);
    assert.equal(parseConflictCommand({ kind: "accept", seen: 1, x: 1 }), null);
    assert.deepEqual(
      parseConflictCommand({ kind: "reject", reason: "  Gone  " }),
      { kind: "reject", reason: "Gone" },
    );
    assert.equal(parseConflictCommand({ kind: "reject", reason: " " }), null);
    assert.equal(rejectReasonProblem("x".repeat(500)), null);
    assert.equal(rejectReasonProblem("x".repeat(501)), "too_long");
    assert.equal(rejectReasonProblem(""), "blank");
  });
});
