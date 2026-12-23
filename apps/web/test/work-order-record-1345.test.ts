import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  firstToMark,
  lastOrderOn,
  type RecordSection,
  recordSectionsOf,
} from "../src/record-page-model.ts";

const all: readonly RecordSection[] = [
  "bin",
  "checklist",
  "checks",
  "closeOut",
  "cost",
  "details",
  "documents",
  "machine",
  "media",
  "parts",
  "plan",
  "problem",
  "time",
];
const order = (
  status: Parameters<typeof recordSectionsOf>[0]["status"],
  unmet = 0,
  checks = 3,
) => recordSectionsOf({ status, closing: false, checks, unmet });

describe("The new record's order", () => {
  it("starts a job that isn't started with the problem and its checks", () => {
    for (const status of ["approved", "planned", "scheduled"] as const)
      assert.deepEqual(order(status, 2).slice(0, 5), [
        "problem",
        "checks",
        "machine",
        "checklist",
        "parts",
      ]);
  });

  it("shows the next step when no checks were chosen", () => {
    assert.deepEqual(order("scheduled", 0, 0).slice(0, 3), [
      "problem",
      "nextStep",
      "checks",
    ]);
  });

  it("keeps an unmet check at the top once work has started", () => {
    assert.deepEqual(order("in_progress", 1).slice(0, 3), [
      "problem",
      "checks",
      "nextStep",
    ]);
    const met = order("in_progress");
    assert.equal(met[1], "nextStep");
    assert.ok(met.indexOf("checks") > met.indexOf("parts"));
  });

  it("puts the close-out and its cost first on finished work", () => {
    for (const status of ["complete", "closed"] as const)
      assert.deepEqual(order(status).slice(0, 4), [
        "nextStep",
        "closeOut",
        "cost",
        "problem",
      ]);
  });

  it("gives cancelled work no next step", () => {
    assert.ok(!order("cancelled").includes("nextStep"));
  });

  it("drops no panel and repeats none, whatever the status", () => {
    for (const status of [
      "requested",
      "approved",
      "planned",
      "scheduled",
      "in_progress",
      "on_hold",
      "complete",
      "closed",
      "cancelled",
    ] as const)
      for (const unmet of [0, 1])
        assert.deepEqual(
          order(status, unmet)
            .filter((section) => section !== "nextStep")
            .sort(),
          all,
          status,
        );
  });

  it("leads with the form while closing", () => {
    const closing = recordSectionsOf({
      status: "in_progress",
      closing: true,
      checks: 3,
      unmet: 0,
    });
    assert.equal(closing[0], "closeOut");
    assert.ok(closing.includes("checklist"));
    assert.ok(!closing.includes("problem"));
  });
});

describe("The machine's last work order", () => {
  const job = (
    id: string,
    asset_id: string | null,
    status: "complete" | "closed" | "cancelled" | "in_progress",
    status_since: string,
  ) => ({ id, asset_id, status, status_since });
  const here = { id: "now", asset_id: "pump" };

  it("is the latest finished one on the same machine", () => {
    const orders = [
      job("old", "pump", "closed", "2026-11-02T08:00:00Z"),
      job("latest", "pump", "complete", "2026-12-01T08:00:00Z"),
      job("running", "pump", "in_progress", "2026-12-09T08:00:00Z"),
      job("dropped", "pump", "cancelled", "2026-12-09T08:00:00Z"),
      job("other", "fan", "closed", "2026-12-10T08:00:00Z"),
      job("now", "pump", "complete", "2026-12-11T08:00:00Z"),
    ];
    assert.equal(lastOrderOn(orders, here)?.id, "latest");
  });

  it("is nothing without a machine or a finished order", () => {
    const orders = [job("a", null, "closed", "2026-12-01T08:00:00Z")];
    assert.equal(lastOrderOn(orders, { id: "now", asset_id: null }), null);
    assert.equal(lastOrderOn(orders, here), null);
  });
});

describe("One filled button", () => {
  const rows = [
    { check: "a", action: "unmark" as const },
    { check: "b", action: "mark" as const },
    { check: "c", action: "mark" as const },
  ];
  it("is the first check a person can mark, unless Start is filled", () => {
    assert.equal(firstToMark(rows, false)?.check, "b");
    assert.equal(firstToMark(rows, true), null);
    assert.equal(firstToMark([{ action: null }], false), null);
  });
});
