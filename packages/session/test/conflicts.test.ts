import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  correctedValue,
  parseConflictCommand,
  parseConflictRow,
} from "../src/conflicts.ts";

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
