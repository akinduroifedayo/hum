import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditCopy } from "../src/audit-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: unknown[]) => string;
    if (value === auditCopy.sourceChip)
      return [fn([]), fn(["Import"]), fn(["Import", "Agent", "Person"])];
    if (value === auditCopy.rowFields) return [fn(true), fn(false)];
    const out: string[] = [];
    for (const args of [
      ["Field edits", "Dallas Plant 02"],
      [1284, "Serial number"],
    ])
      try {
        out.push(fn(...args));
      } catch {
        // Words that take a name only; the first call covered them.
      }
    return out;
  }
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

const all = strings(auditCopy).filter((s) => typeof s === "string");

describe("audit trail copy", () => {
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
  });

  it("keeps the approved #56 lines", () => {
    const w = auditCopy;
    assert.equal(
      w.subtitle("Dallas Plant 02"),
      "Every change at Dallas Plant 02: who, when, and the value before and after. Entries are kept for good and can’t be edited.",
    );
    assert.equal(w.entries(1284), "1,284 entries");
    assert.equal(w.showing(50, 12480), "Showing 50 of 12,480 · newest first");
    assert.equal(w.exportNow(1284), "Export 1,284 entries");
    assert.equal(w.prepare(12480), "Prepare 12,480 entries");
    assert.equal(w.sourceChip([]), "Source: All");
    assert.equal(
      w.sourceChip(["Import", "Sensor feed"]),
      "Source: Import, Sensor feed",
    );
    assert.equal(
      w.sourceChip(["Import", "Sensor feed", "Agent"]),
      "Source: 3 sources",
    );
    assert.equal(
      w.moreFields(1, "Serial number"),
      "+1 more field · Serial number",
    );
    assert.equal(
      w.locked,
      "Entries can’t be edited or deleted. Every entry is in the export.",
    );
    assert.equal(
      w.offlineBody("11:52"),
      "Showing entries loaded before 11:52. New entries and Export come back when you’re online.",
    );
    assert.equal(w.search, "Find by code or name");
  });

  it("keeps the email column for Admin exports only", () => {
    assert.match(auditCopy.rowFields(true), /Email/);
    assert.doesNotMatch(auditCopy.rowFields(false), /Email/);
  });
});
