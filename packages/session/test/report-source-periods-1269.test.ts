import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  completeReportResult,
  connectReportCharts,
  firstReportPage,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  newReportChart,
  parseReportEvidencePage,
  parseReportRun,
  pmDay,
  previousReportResult,
  projectReportChart,
  type ReportPick,
  type ReportResult,
  reportCostResult,
  reportCostResultBefore,
  reportEvidence,
  reportEvidencePage,
  reportPartsResult,
  reportPartsResultBefore,
  reportReliabilityResult,
  reportReliabilityResultBefore,
  sharedReportResults,
} from "../src/index.ts";
import type { MaintenanceCost } from "../src/report-cost.ts";
import type { PartUsageReportAnswer } from "../src/report-parts.ts";
import { resolveReportDates } from "../src/report-period.ts";
import {
  type ReliabilityAnswer,
  reliabilityPeriods,
} from "../src/report-reliability.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = new Date("2026-12-15T09:00:00.000Z");
const AS_OF = NOW.toISOString();
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const SEAL = { id: id(41), code: "PRT-1", name: "Seal", stock_unit: "each" };

const dates = resolveReportDates(
  {
    period: { kind: "to_date", unit: "month" },
    comparison: { kind: "matched_elapsed" },
  },
  { time_zone: "UTC", now: NOW },
);
assert.ok(dates.state === "dated" && dates.previous);
const { end } = dates.previous;

interface Days {
  from: string;
  to: string;
  /** When its records are; the last one of November is after `end`. */
  at: string[];
}
const DECEMBER: Days = {
  from: "2026-12-01",
  to: "2026-12-15",
  at: ["2026-12-02T08", "2026-12-03T08"],
};
const NOVEMBER: Days = {
  from: "2026-11-01",
  to: "2026-11-15",
  at: ["2026-11-02T08", "2026-11-15T08", "2026-11-15T10"],
};

const costOver = ({ from, to, at }: Days): MaintenanceCost => ({
  site_id: id(1),
  as_of: AS_OF,
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "UTC",
  range: { from, to, today: "2026-12-15" },
  excludes_labour: false,
  monthly_target: "100.00",
  postings: at.map((hour, n) => ({
    id: id(300 + n),
    source: "stock",
    kind: "parts",
    at: `${hour}:00:00.000Z`,
    amount: "10.0000",
    no_cost: false,
    name: "Sample seal",
    work_order: null,
    assets: [FILLER],
    locations: [],
    cost_centre: null,
  })),
});

const usageOver = ({ from, to, at }: Days): PartUsageReportAnswer => ({
  as_of: AS_OF,
  range: { from, to, today: "2026-12-15" },
  movements: at.map((hour, n) => ({
    id: id(400 + n),
    kind: "issue",
    made_at: `${hour}:00:00.000000Z`,
    quantity: "1.000",
    part: SEAL,
    storeroom: { id: id(51), name: "Main store" },
    bin: { id: id(61), name: "A1" },
    original_issue: null,
    work_order: null,
    asset: null,
    cost_centre: "Sample outage",
    pending: false,
  })),
});

/** Each stop lasts from its hour to half past the next one. */
const stopsOver = ({ from, to, at }: Days): ReliabilityAnswer => ({
  site_id: id(1),
  as_of: AS_OF,
  recorded_from: "2026-01-01T00:00:00.000Z",
  ...reliabilityPeriods({ from: pmDay(from), to: pmDay(to) }, NOW, "UTC"),
  targets: { downtime: 10, time_to_repair: null, time_between_stops: null },
  definition: {
    downtime: { metric: "Hours stopped", target: null },
    time_to_repair: { metric: "Average stop", target: null },
    time_between_stops: { metric: "Average gap", target: null },
  },
  assets: [
    { ...FILLER, recorded_from: "2026-01-01T00:00:00.000Z", retired: [] },
  ],
  stops: at.map((hour, n) => {
    const stopped_at = `${hour}:00:00.000Z`;
    return {
      id: id(100 + n),
      asset_id: FILLER.id,
      work_order: { id: id(200 + n), code: `WO-${n}` },
      stopped_at,
      restarted_at: new Date(Date.parse(stopped_at) + 5_400_000).toISOString(),
    };
  }),
});

interface Case {
  whole: ReportResult;
  /** The earlier period's figure up to `end`. */
  before: number;
  pick: ReportPick;
}

function cases(): Case[] {
  const stops = newReportChart(id(9), "downtime");
  const cost = newReportChart(id(9), "cost_total");
  const parts = newReportChart(id(9), "parts_issued");
  assert.ok(isReportReliabilityChart(stops));
  assert.ok(isReportCostChart(cost));
  assert.ok(isReportPartsChart(parts));
  return [
    {
      whole: {
        ...reportReliabilityResult(stops, stopsOver(DECEMBER)),
        period: {
          dates,
          previous: reportReliabilityResultBefore(
            stops,
            stopsOver(NOVEMBER),
            end,
          ),
        },
      },
      before: 2.5,
      pick: { field: "asset", key: FILLER.id },
    },
    {
      whole: {
        ...reportCostResult(cost, costOver(DECEMBER)),
        period: {
          dates,
          previous: reportCostResultBefore(cost, costOver(NOVEMBER), end),
        },
      },
      before: 20,
      pick: { field: "asset", key: FILLER.id },
    },
    {
      whole: {
        ...reportPartsResult(parts, usageOver(DECEMBER)),
        period: {
          dates,
          previous: reportPartsResultBefore(parts, usageOver(NOVEMBER), end),
        },
      },
      before: 2,
      pick: { field: "part", key: SEAL.id },
    },
  ];
}

const wired = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
function received(result: object): ReportResult {
  const [sent] =
    parseReportRun(
      wired({
        id: id(2),
        report_id: null,
        name: "Sample",
        state: "ready",
        progress: { done: 1, total: 1 },
        started_at: AS_OF,
        finished_at: AS_OF,
        results: [result],
      }),
    ).results ?? [];
  assert.ok(sent);
  return sent;
}
function earlierOf(result: ReportResult): ReportResult {
  const previous = previousReportResult(result);
  assert.ok(previous);
  return previous;
}

describe("stops, cost and parts beside an earlier period", () => {
  it("counts a matched period only up to its own instant, with no target", () => {
    assert.equal(end, "2026-11-15T09:00:00.000Z");
    for (const { whole, before } of cases()) {
      const previous = earlierOf(whole);
      const shown = projectReportChart(previous);
      assert.equal(shown.total.value, before, whole.source);
      assert.equal(shown.total.records, 2, whole.source);
      assert.ok(!("target" in shown), whole.source);
      assert.ok(!("comparison" in previous), whole.source);
    }
  });

  it("cuts both to a first page, keeps whole figures and reads back", async () => {
    for (const { whole } of cases()) {
      const first = firstReportPage(whole, 1);
      const sent = received(first);
      assert.deepEqual(sent, first);
      for (const [cut, full] of [
        [sent, whole],
        [earlierOf(sent), earlierOf(whole)],
      ] as const) {
        assert.equal(reportEvidence(cut).length, 1);
        assert.deepEqual(projectReportChart(cut), projectReportChart(full));
      }
      const pages = await completeReportResult<never>(
        earlierOf(sent),
        async (ask) =>
          parseReportEvidencePage(
            wired(reportEvidencePage(earlierOf(whole), { ...ask, limit: 1 })),
          ),
      );
      assert.deepEqual(pages, earlierOf(whole));
    }
  });

  it("reads a result kept before it compared anything", () => {
    for (const { whole } of cases()) {
      const { period: _, ...kept } = whole;
      const read = received(kept);
      assert.ok(!("period" in read));
      assert.equal(previousReportResult(read), null);
    }
  });

  it("reads an earlier period with no figure, and refuses another source's", () => {
    const all = cases();
    for (const [n, { whole }] of all.entries()) {
      const unavailable = {
        source: "unavailable",
        chart: whole.chart,
        as_of: AS_OF,
        reason: "before_history",
      };
      const read = received({
        ...whole,
        period: { dates, previous: unavailable },
      });
      assert.deepEqual(previousReportResult(read), unavailable);

      const other = all[(n + 1) % all.length];
      assert.ok(other);
      for (const previous of [earlierOf(other.whole), whole])
        assert.throws(() =>
          received({ ...whole, period: { dates, previous } }),
        );
    }
  });

  it("doesn't set a selection beside the whole chart's earlier period", () => {
    for (const { whole, pick } of cases()) {
      const [seen] = connectReportCharts({ connections: [] }, [whole], pick);
      assert.equal(seen?.effect, "filter");
      assert.deepEqual(seen?.result.period, { dates, previous: null });
    }
  });

  it("shares no earlier period with a report's recipients", () => {
    for (const { whole } of cases()) {
      const { period: _, ...current } = whole;
      const unavailable: ReportResult = {
        source: "unavailable",
        chart: whole.chart,
        as_of: AS_OF,
        reason: "before_history",
      };
      const withoutHistory: ReportResult = {
        ...whole,
        period: { dates, previous: unavailable },
      };
      const expected = sharedReportResults([current], [current]);
      assert.equal(expected.length, 1, whole.source);
      for (const [mine, theirs] of [
        [whole, whole],
        [whole, current],
        [current, whole],
        [whole, withoutHistory],
        [withoutHistory, whole],
      ] as const) {
        const shared = sharedReportResults([mine], [theirs]);
        assert.deepEqual(shared, expected, whole.source);
        assert.doesNotMatch(JSON.stringify(shared), /2026-11/, whole.source);
        for (const result of shared) {
          assert.equal(reportEvidence(result).length, 2, whole.source);
          for (const key of ["period", "comparison", "target"])
            assert.ok(!(key in result), `${whole.source} ${key}`);
          assert.ok(!("target" in projectReportChart(result)), whole.source);
        }
      }
    }
  });
});
