import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectReportCharts,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  type PmComplianceCycle,
  parsePmComplianceCyclesAnswer,
  parseReportSnapshot,
  parseReportSnapshotReaders,
  parseReportSnapshots,
  parseSaveReportSnapshot,
  type ReportComplianceChart,
  ReportProblem,
  type ReportSnapshot,
  reportBacklogResult,
  reportComplianceResult,
  reportResultTarget,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = id(31);

const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: id(200 + n),
    number: `PM-${n}`,
    name: `Sample plan ${n}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: { id: FILLER, name: "Filler", code: "AST-1" },
  crew: null,
  cycle: 1,
  due_on: "2026-12-10",
  due_reading: null,
  on: "2026-12-10",
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
});

function pmChart(
  over: Partial<ReportComplianceChart> = {},
): ReportComplianceChart {
  const chart = newReportChart(id(9), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return { ...chart, ...over };
}
const threeOfFour = [
  cycle(1, "on_time"),
  cycle(2, "on_time"),
  cycle(3, "on_time"),
  cycle(4, "late"),
];
const answer = (target?: number | null, cycles = threeOfFour) => ({
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  definition: { metric: "On time over due", target: null, route: "Per stop" },
  ...(target !== undefined && { target }),
  cycles,
});
const pm = (
  target?: number | null,
  chart = pmChart(),
  cycles: PmComplianceCycle[] = threeOfFour,
) => reportComplianceResult(chart, AT, answer(target, cycles));

const backlogChart = newReportChart(id(8), "backlog_count");
assert.ok(isReportBacklogChart(backlogChart));
const backlog = reportBacklogResult(backlogChart, {
  state: "available",
  site_id: id(1),
  as_of: AT,
  definition: "How Backlog is counted",
  orders: [],
  limits: { count: null, hours: null },
});

describe("the target a result was prepared with", () => {
  it("judges the whole site's number, no target before no data", () => {
    assert.deepEqual(reportResultTarget(pm(75)), {
      percent: 75,
      state: "on_target",
    });
    assert.deepEqual(reportResultTarget(pm(76)), {
      percent: 76,
      state: "below_target",
    });
    assert.deepEqual(reportResultTarget(pm(76, pmChart(), [])), {
      percent: 76,
      state: "no_data",
    });
    assert.deepEqual(reportResultTarget(pm(null, pmChart(), [])), {
      percent: null,
      state: "no_target_set",
    });
  });

  it("stays the same when only the first rows are sent", () => {
    const grouped = groupReportChart(pmChart(), "asset");
    assert.ok(grouped.measure === "pm_compliance");
    const whole = pm(76, grouped);
    const cut = firstReportPage(whole, 1);
    assert.deepEqual(reportResultTarget(cut), reportResultTarget(whole));
  });

  it("judges no part of the site and no measure without a target", () => {
    const part = pmChart({ filters: { asset: FILLER, crew: null } });
    assert.equal(reportResultTarget(pm(75, part)), null);
    assert.equal(reportResultTarget(backlog), null);
  });

  it("leaves the site's target out of any part of the site", () => {
    const sentence = "Target: at least 75%.";
    const site = answer(75);
    const stated = {
      ...site,
      definition: { ...site.definition, target: sentence },
    };
    const whole = reportComplianceResult(pmChart(), AT, stated);
    assert.equal(whole.compliance.target, 75);
    assert.equal(whole.compliance.definition.target, sentence);

    const byAsset = connectReportCharts({ connections: [] }, [whole], {
      field: "asset",
      key: FILLER,
    })[0];
    assert.ok(byAsset);
    assert.equal(byAsset.effect, "filter");
    for (const part of [
      reportComplianceResult(
        pmChart({ filters: { asset: FILLER, crew: null } }),
        AT,
        stated,
      ),
      reportComplianceResult(
        pmChart({ filters: { asset: null, crew: "none" } }),
        AT,
        stated,
      ),
      byAsset.result,
    ]) {
      assert.ok(part.source === "pm_compliance");
      assert.equal(part.compliance.cycles.length, 4);
      assert.ok(!("target" in part.compliance));
      assert.deepEqual(part.compliance.definition, site.definition);
      assert.equal(reportResultTarget(part), null);
    }
  });

  it("is unknown, not unset, on an answer made before Hum sent it", () => {
    assert.equal(reportResultTarget(pm()), null);
    assert.equal(parsePmComplianceCyclesAnswer(answer()).target, undefined);
    assert.equal(parsePmComplianceCyclesAnswer(answer(null)).target, null);
    assert.equal(parsePmComplianceCyclesAnswer(answer(75)).target, 75);
  });
});

const snapshot: ReportSnapshot = {
  id: id(1),
  report_id: id(2),
  name: "Before the shutdown",
  prepared_at: AT,
  captured_at: "2026-12-22T08:05:00.000Z",
  captured_by: { person_id: id(3), name: "Sample Owner" },
  mine: true,
  content: {
    definition: { charts: [backlogChart, pmChart()] },
    results: [backlog, pm(75)],
  },
};
const { content: _, ...head } = snapshot;

describe("reading a snapshot", () => {
  const sent = (value: object) => JSON.parse(JSON.stringify(value));

  it("keeps its filters, dates, formulas, values and target whole", () => {
    assert.deepEqual(parseReportSnapshot(sent(snapshot)), snapshot);
    assert.deepEqual(parseReportSnapshots({ snapshots: [head] }), [head]);
  });

  it("tells a withheld one from an empty one", () => {
    const withheld = { ...snapshot, content: null };
    assert.deepEqual(parseReportSnapshot(withheld), withheld);
    assert.throws(() => parseReportSnapshot(head));
    assert.throws(() => parseReportSnapshot({ ...snapshot, mine: "yes" }));
  });

  it("asks for a name and a run, and nothing else", () => {
    const asked = { name: " Before the shutdown ", run_id: id(5) };
    assert.deepEqual(parseSaveReportSnapshot(asked), {
      name: "Before the shutdown",
      run_id: id(5),
    });
    for (const [body, field] of [
      [{ ...asked, name: " " }, "name"],
      [{ ...asked, run_id: "latest" }, "source"],
      [{ ...asked, results: [] }, "source"],
    ] as const)
      assert.throws(
        () => parseSaveReportSnapshot(body),
        (err) => err instanceof ReportProblem && err.field === field,
      );
  });

  it("lists each named reader once", () => {
    const reader = { person_id: id(4), name: "Sample Reader" };
    assert.deepEqual(parseReportSnapshotReaders({ readers: [reader] }), [
      reader,
    ]);
    assert.throws(() =>
      parseReportSnapshotReaders({ readers: [reader, reader] }),
    );
  });
});
