import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ConflictMarker,
  codeDifference,
  correctedValue,
  fieldReviewFor,
  fieldReviewsOf,
  parseConflictCommand,
  parseConflictRow,
} from "../src/conflicts.ts";

describe("comparing printed codes", () => {
  it("isolates the changed characters, keeping the common prefix and suffix intact", () => {
    assert.deepEqual(codeDifference("CA-150 S", "CA-150 L"), {
      before: "CA-150 ",
      changed: "S",
      after: "",
    });
    assert.deepEqual(codeDifference("07-AB1", "07-XB1"), {
      before: "07-",
      changed: "A",
      after: "B1",
    });
    assert.deepEqual(codeDifference("M-10", "M-1"), {
      before: "M-1",
      changed: "0",
      after: "",
    });
  });
  it("leaves whole replacements, matches, missing and non-ASCII values intact", () => {
    for (const [a, b] of [
      ["Equal", "Equal"],
      ["X", "Y"],
      ["CA", "CA-10"],
      ["CA", ""],
      ["A-ü", "A-u"],
    ] as const)
      assert.equal(codeDifference(a, b), null);
  });
});
describe("Conflict Inbox shapes (#76)", () => {
  it("reads a choice only in its exact shape", () => {
    assert.deepEqual(
      parseConflictCommand({ kind: "settle", keep: "device", seen: 3 }),
      { kind: "settle", keep: "device", seen: 3 },
    );
    assert.deepEqual(
      parseConflictCommand({
        kind: "settle",
        keep: "corrected",
        value: "Lab 1A",
        seen: 3,
      }),
      { kind: "settle", keep: "corrected", value: "Lab 1A", seen: 3 },
    );
    assert.equal(
      parseConflictCommand({ kind: "settle", keep: "corrected", seen: 3 }),
      null,
    );
    assert.equal(
      parseConflictCommand({
        kind: "settle",
        keep: "device",
        value: 1,
        seen: 3,
      }),
      null,
    );
    assert.equal(
      parseConflictCommand({ kind: "settle", keep: "both", seen: 3 }),
      null,
    );
    assert.equal(
      parseConflictCommand({ kind: "settle", keep: "server", seen: -1 }),
      null,
    );
    assert.equal(
      parseConflictCommand({ kind: "settle", keep: "server", seen: 1, x: 1 }),
      null,
    );
    assert.deepEqual(parseConflictCommand({ kind: "undo", change_id: "c1" }), {
      kind: "undo",
      change_id: "c1",
    });
    assert.equal(parseConflictCommand({ kind: "undo" }), null);
  });

  it("keeps a marker row free of values", () => {
    const row = parseConflictRow({
      id: "a",
      site_id: "s",
      table_name: "location",
      record_id: "r",
      field: "name",
      status: "open",
      version: 1,
      detail: false,
      client_value: "leaked",
    });
    assert.deepEqual(row, {
      detail: false,
      id: "a",
      site_id: "s",
      table_name: "location",
      record_id: "r",
      field: "name",
      status: "open",
      version: 1,
    });
  });

  it("writes a corrected value the way the record stores it", () => {
    assert.deepEqual(correctedValue("location", "name", "  Lab 1A "), {
      value: "Lab 1A",
    });
    assert.equal(correctedValue("location", "name", "   "), null);
    assert.deepEqual(correctedValue("asset", "serial_number", " "), {
      value: null,
    });
    assert.deepEqual(correctedValue("asset", "installed_on", "2026-01-31"), {
      value: "2026-01-31",
    });
    assert.equal(correctedValue("asset", "installed_on", "31/01/2026"), null);
    assert.equal(correctedValue("asset", "field_values", "x"), null);
  });
});

describe("Field review marks (#235)", () => {
  const marker = (
    id: string,
    over: Partial<ConflictMarker> = {},
  ): ConflictMarker => ({
    id,
    site_id: "s1",
    table_name: "asset",
    record_id: "a1",
    field: "name",
    status: "open",
    version: 1,
    ...over,
  });

  it("marks only this record's open clashes, each by its own conflict id and field", () => {
    const rows = [
      marker("c-serial", { field: "serial_number" }),
      marker("c-name"),
      marker("c-other-record", { record_id: "a2" }),
      marker("c-location", { table_name: "location", record_id: "a1" }),
      marker("c-resolved", { field: "make", status: "resolved" }),
    ];
    const reviews = fieldReviewsOf(rows, "asset", "a1", new Set());
    assert.deepEqual(
      reviews.map((r) => [r.conflictId, r.field]),
      [
        ["c-name", "name"],
        ["c-serial", "serial_number"],
      ],
    );
    assert.equal(
      fieldReviewFor(reviews, "serial_number")?.conflictId,
      "c-serial",
    );
    assert.equal(fieldReviewFor(reviews, "make"), undefined);
    assert.deepEqual(
      fieldReviewsOf(rows, "asset", "a2", new Set()).map((r) => r.conflictId),
      ["c-other-record"],
    );
  });

  it("offers the Inbox only for a clash in the person's settleable queue, and a time only from details", () => {
    const detail = {
      ...marker("c-mine"),
      created_at: "2026-11-02T10:00:00.000Z",
    } as ConflictMarker;
    const reviews = fieldReviewsOf(
      [marker("c-theirs", { field: "make" }), detail],
      "asset",
      "a1",
      new Set(["c-mine", "c-elsewhere"]),
    );
    assert.deepEqual(reviews, [
      {
        conflictId: "c-mine",
        field: "name",
        createdAt: "2026-11-02T10:00:00.000Z",
        inboxItemId: "c-mine",
      },
      {
        conflictId: "c-theirs",
        field: "make",
        createdAt: null,
        inboxItemId: null,
      },
    ]);
  });

  it("targets the newest clash when one field has two", () => {
    const at = (id: string, created_at: string) =>
      ({ ...marker(id), created_at }) as ConflictMarker;
    const reviews = fieldReviewsOf(
      [at("old", "2026-11-01T00:00:00Z"), at("new", "2026-11-03T00:00:00Z")],
      "asset",
      "a1",
      new Set(),
    );
    assert.equal(fieldReviewFor(reviews, "name")?.conflictId, "new");
  });
});
