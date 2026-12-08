import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { headerOnly, isCsvType, timeSheetQuery } from "../src/labour/api.ts";

const person = "0b8f8e2a-6c1d-4f7e-9a3b-2d4c5e6f7a8b";

describe("time sheet scope (#416)", () => {
  it("asks for everyone over an inclusive range", () => {
    assert.equal(
      timeSheetQuery({ from: "2026-12-01", to: "2026-12-01", person: null }),
      "?from=2026-12-01&to=2026-12-01",
    );
  });

  it("asks for one person", () => {
    assert.equal(
      timeSheetQuery({ from: "2026-11-01", to: "2026-11-30", person }),
      `?from=2026-11-01&to=2026-11-30&person=${person}`,
    );
  });

  it("allows 366 days and refuses 367", () => {
    assert.ok(timeSheetQuery({ from: "2025-12-01", to: "2026-12-02", person }));
    assert.equal(
      timeSheetQuery({ from: "2025-12-01", to: "2026-12-03", person }),
      null,
    );
  });

  it("refuses what the server answers bad_request", () => {
    for (const scope of [
      { from: "2026-12-02", to: "2026-12-01", person: null },
      { from: "2026-02-30", to: "2026-03-01", person: null },
      { from: "2026-12-1", to: "2026-12-02", person: null },
      { from: "2026-12-01", to: "2026-12-02", person: "someone" },
      { from: "2026-12-01", to: "2026-12-02", person: `${person}&x=1` },
    ])
      assert.equal(timeSheetQuery(scope), null, JSON.stringify(scope));
  });
});

describe("time sheet response (#416)", () => {
  it("accepts text/csv only", () => {
    assert.ok(isCsvType("text/csv"));
    assert.ok(isCsvType("text/csv; charset=utf-8"));
    assert.ok(isCsvType("TEXT/CSV;charset=utf-8"));
    assert.ok(!isCsvType("application/json"));
    assert.ok(!isCsvType("text/csvx"));
    assert.ok(!isCsvType("text/html; text/csv"));
    assert.ok(!isCsvType(null));
  });

  it("knows a header-only file is empty", () => {
    assert.ok(headerOnly("person,date\r\n"));
    assert.ok(!headerOnly("person,date\r\nAda,2026-12-01\r\n"));
    assert.ok(!headerOnly("person,date"));
  });
});
