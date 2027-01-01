import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ReportsInFront,
  reportInFront,
} from "../src/first-week/report.ts";
import {
  PM_COMPLIANCE_START,
  type PmComplianceRange,
  summaryKey,
  wholeSiteFilters,
} from "../src/pm-compliance/model.ts";
import type { ComplianceStore, Slot } from "../src/pm-compliance/store.ts";
import type { ReaderState } from "../src/reports/custom-report-store.ts";

type Status = Slot<unknown>["status"];
const slot = <T>(status: Status, saved = false) =>
  ({ status, saved: saved ? { value: {}, savedAt: 1 } : null }) as Slot<T>;
const loaded = slot<never>("ok", true);

/** PM compliance that holds only the summaries asked for. */
const holding = (
  ...held: { range: PmComplianceRange; filters?: typeof wholeSiteFilters }[]
): Pick<ComplianceStore, "summary"> => ({
  summary: (range, filters) =>
    held.some(
      (each) =>
        summaryKey(each.range, each.filters) === summaryKey(range, filters),
    )
      ? loaded
      : slot("loading"),
});
const start = { range: PM_COMPLIANCE_START, filters: wholeSiteFilters };
const others = [
  {
    ...start,
    range: { kind: "dates", from: "2026-12-01", to: "2026-12-14" } as const,
  },
  { ...start, filters: { ...wholeSiteFilters, asset: "asset-1" } },
];

const custom = (change: object): ReaderState =>
  ({
    kind: "open",
    report: { id: "report-1" },
    results: [],
    running: false,
    unchecked: false,
    ...change,
  }) as unknown as ReaderState;

const everything: ReportsInFront = {
  page: "overview",
  covered: false,
  gone: false,
  backlog: loaded,
  compliance: { store: holding(start), ...start },
  custom: custom({}),
};
const told = (change: Partial<ReportsInFront>) =>
  reportInFront({ ...everything, ...change });

describe("the report a person has in front of them (#1517)", () => {
  for (const page of ["overview", "backlog"] as const)
    it(`counts ${page} once its figures are on the screen`, () => {
      const own = { key: page, report: null };
      assert.equal(told({ page, backlog: slot("idle") }), null);
      assert.equal(told({ page, backlog: slot("loading") }), null);
      assert.equal(told({ page, backlog: slot("failed") }), null);
      assert.equal(told({ page, backlog: slot("gone", true) }), null);
      assert.equal(told({ page, backlog: null }), null);
      assert.deepEqual(told({ page }), own);
      // With no signal, or while it reads again, the saved figures are up.
      assert.deepEqual(told({ page, backlog: slot("idle", true) }), own);
      assert.deepEqual(told({ page, backlog: slot("failed", true) }), own);
    });

  it("counts Cost once its figures are on the screen", () => {
    const cost = (shown: object | null) =>
      ({ state: () => ({ shown }) }) as unknown as ReportsInFront["cost"];
    assert.equal(told({ page: "cost" }), null);
    assert.equal(told({ page: "cost", cost: cost(null) }), null);
    assert.deepEqual(told({ page: "cost", cost: cost({}) }), {
      key: "cost",
      report: null,
    });
  });

  it("counts nothing under another page, nor off Reports", () => {
    for (const page of ["overview", "backlog", "compliance", "custom"] as const)
      assert.equal(told({ page, covered: true }), null, page);
    // Home, a preload, Ask Hum and an export hold figures with none in front.
    assert.equal(told({ page: null }), null);
  });

  it("doesn't count an overview that Hum no longer lets them read", () => {
    assert.equal(told({ gone: true }), null);
  });

  it("counts PM compliance only with figures for the range and filters on show", () => {
    const page = "compliance";
    const own = { key: page, report: null };
    const nothing = (status: Status) => ({
      ...start,
      store: { summary: () => slot<never>(status) },
    });
    for (const status of ["idle", "loading", "failed", "gone"] as const)
      assert.equal(told({ page, compliance: nothing(status) }), null, status);
    assert.equal(told({ page, compliance: null }), null);
    assert.deepEqual(told({ page }), own);
    for (const other of others) {
      // The start's figures don't stand for what is on show, nor the reverse.
      const only = (held: typeof start) => holding(held);
      assert.equal(
        told({ page, compliance: { ...other, store: only(start) } }),
        null,
      );
      assert.equal(
        told({ page, compliance: { ...start, store: only(other) } }),
        null,
      );
      assert.deepEqual(
        told({ page, compliance: { ...other, store: only(other) } }),
        own,
      );
    }
    // Until the report has said what it shows, nothing is known of it.
    assert.equal(
      told({
        page,
        compliance: { ...start, range: null, store: holding(start) },
      }),
      null,
    );
    const saved = { summary: () => slot<never>("failed", true) };
    assert.deepEqual(
      told({ page, compliance: { ...start, store: saved } }),
      own,
    );
  });

  it("counts a custom report by its id, once Hum let them read it and it is ready", () => {
    const page = "custom";
    const states: ReaderState[] = [
      { kind: "closed" },
      { kind: "opening" },
      { kind: "failed", offline: false },
      { kind: "gone" },
      custom({ results: null }),
      custom({ running: true }),
      custom({ unchecked: true }),
    ];
    for (const state of states)
      assert.equal(told({ page, custom: state }), null, JSON.stringify(state));
    assert.equal(told({ page, custom: undefined }), null);
    assert.deepEqual(told({ page }), {
      key: "custom:report-1",
      report: "report-1",
    });
  });
});
