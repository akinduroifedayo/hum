import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogAnswer,
  type BacklogOrder,
  type PmComplianceAnswer,
  type PmComplianceTotals,
  pmDay,
} from "../src/index.ts";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
} from "../src/report-cost.ts";
import {
  type ReliabilityAnswer,
  type ReliabilityStop,
  type ReliabilityTargets,
  reliabilityPeriods,
} from "../src/report-reliability.ts";
import {
  backlogSiteReading,
  costSiteReading,
  parseSiteBreakdown,
  parseSitePerformance,
  pmSiteReading,
  type ReadSiteFigure,
  reliabilitySiteReading,
  SITE_FIGURE_IDS,
  SITE_FIGURES,
  type SiteFigure,
  type SiteFigureId,
  type SitePerformance,
  siteExceptions,
} from "../src/site-performance.ts";

const NOW = "2026-12-22T12:00:00.000Z";
const BEFORE_ALL = "2026-01-01T00:00:00.000Z";
const periods = reliabilityPeriods(
  { from: pmDay("2026-11-23"), to: pmDay("2026-12-22") },
  new Date(NOW),
  "UTC",
);
const FILLER = { id: "filler", code: "AST-1", name: "Filler" };

const figure = (
  id: SiteFigureId,
  value: number | null,
  applied: number | null,
  over: Partial<ReadSiteFigure> = {},
): ReadSiteFigure => {
  const least = SITE_FIGURES[id].direction === "at_least";
  return {
    id,
    state: "read",
    value,
    target:
      applied === null
        ? { state: "no_target_set" }
        : {
            state:
              value === null
                ? "no_data"
                : (least ? value < applied : value > applied)
                  ? "off_target"
                  : "on_target",
            applied,
            entered: applied,
          },
    change: { state: "no_data" },
    left_out: 0,
    definition: ["How it is counted."],
    money:
      SITE_FIGURES[id].unit === "money"
        ? { currency: "EUR", excludes_labour: false }
        : null,
    ...over,
  };
};
const ranked = (...figures: SiteFigure[]) =>
  siteExceptions(figures).map(({ id }) => id);

describe("ranking the site's misses", () => {
  it("ranks each displayed gap as a share of its own target", () => {
    assert.deepEqual(
      ranked(
        figure("pm_compliance", 60, 90),
        figure("time_to_repair", 3, 2),
        figure("time_between_stops", 90, 100),
        figure("backlog_count", 40, 50),
        figure("cost", 1300.5, 1000),
      ),
      ["time_to_repair", "pm_compliance", "cost", "time_between_stops"],
    );
  });

  it("breaks an exact tie in the measures' order, the backlog count before hours", () => {
    const tied = [
      figure("cost", 1200, 1000),
      figure("downtime", 1.2, 1),
      figure("backlog_hours", 12, 10),
      figure("backlog_count", 12, 10),
      figure("time_between_stops", 80, 100),
      figure("time_to_repair", 0.6, 0.5),
      figure("pm_compliance", 80, 100),
    ];
    assert.deepEqual(ranked(...tied), [...SITE_FIGURE_IDS]);
    assert.deepEqual(ranked(...tied.reverse()), [...SITE_FIGURE_IDS]);
  });

  it("puts a miss against a target scaled to zero first", () => {
    assert.deepEqual(
      ranked(
        figure("time_to_repair", 900, 1),
        figure("downtime", 0.1, 0),
        figure("cost", 0.01, 0),
      ),
      ["downtime", "cost", "time_to_repair"],
    );
  });

  it("never ranks a figure with no target, no data, no miss, a withheld target or a failed read", () => {
    assert.deepEqual(
      ranked(
        figure("pm_compliance", 0, null),
        figure("time_to_repair", null, 1),
        figure("downtime", 1, 1),
        figure("cost", 900, null, {
          target: null,
          money: { currency: "EUR", excludes_labour: true },
        }),
        { id: "backlog_count", state: "failed" },
      ),
      [],
    );
  });
});

const totals = (rate: number | null, due: number): PmComplianceTotals => ({
  due,
  left_out: 2,
  rate,
  counts: {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 2,
    switched_off: 0,
  },
  shares: { on_time: rate, early: 0, late: 0, overdue: 0, skipped: 0 },
});
const compliance = (
  rate: number | null,
  target: number | null,
  over: Partial<PmComplianceAnswer> = {},
): PmComplianceAnswer => ({
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  site: {
    ...totals(rate, rate === null ? 0 : 10),
    target,
    state:
      target === null
        ? "no_target_set"
        : rate === null
          ? "no_data"
          : rate < target
            ? "below_target"
            : "on_target",
    more_on_time_needed: null,
  },
  crews: [],
  assets: [{ ...totals(rate, 10), asset: FILLER }],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 1,
  comparison: {
    previous: {
      from: "2026-10-24",
      to: "2026-11-22",
      due: 10,
      on_time: 9,
      left_out: 1,
    },
    recorded_from: "2026-01-01",
    trend: { current: [], previous: [] },
  },
  definition: { metric: "On time over due.", target: null, route: "Routes." },
  ...over,
});
const only = ({ figures }: { figures: ReadSiteFigure[] }) => {
  const [found] = figures;
  assert.ok(found && figures.length === 1);
  return found;
};

describe("PM compliance", () => {
  it("keeps the report's rate, target, state and change", () => {
    const read = pmSiteReading(compliance(70, 95));
    assert.partialDeepStrictEqual(only(read), {
      value: 70,
      target: { state: "off_target", applied: 95 },
      change: {
        state: "changed",
        before: 90,
        amount: -20,
        before_left_out: 1,
      },
      left_out: 2,
    });
    assert.deepEqual(read.groups, [
      { key: "filler", label: "AST-1 Filler", values: { pm_compliance: 70 } },
    ]);
  });

  it("tells no change from missing history and from nothing due", () => {
    assert.partialDeepStrictEqual(only(pmSiteReading(compliance(90, null))), {
      target: { state: "no_target_set" },
      change: { state: "changed", amount: 0 },
    });
    const { comparison } = compliance(90, null);
    assert.ok(comparison);
    for (const recorded_from of ["2026-11-01", "2026-12-01"])
      assert.deepEqual(
        only(
          pmSiteReading(
            compliance(90, null, {
              comparison: { ...comparison, recorded_from },
            }),
          ),
        ).change,
        { state: "missing_history", recorded_from },
      );
    assert.partialDeepStrictEqual(only(pmSiteReading(compliance(null, 95))), {
      value: null,
      target: { state: "no_data", applied: 95 },
      change: { state: "no_data" },
    });
  });
});

const order = (
  id: string,
  priority: BacklogOrder["priority"],
  labour_hours_override: number | null,
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Work ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override,
  asset: null,
  locations: [],
  assigned: [],
});
const backlog = (
  orders: BacklogOrder[],
  limits: Backlog["limits"] = { count: null, hours: null },
): Backlog => ({
  state: "available",
  site_id: "site",
  as_of: NOW,
  definition: "Open work with no day.",
  orders,
  limits,
});

describe("Backlog", () => {
  it("shows the count and the hours, each with its own target and change", () => {
    const read = backlogSiteReading(
      backlog([order("1", 1, 3), order("2", 2, 4), order("3", 2, null)], {
        count: 2,
        hours: 20,
      }),
      backlog([order("1", 1, 3), order("0", 3, null)]),
    );
    assert.partialDeepStrictEqual(read.figures, [
      {
        id: "backlog_count",
        value: 3,
        target: { state: "off_target", applied: 2 },
        change: { state: "changed", before: 2, amount: 1 },
        left_out: 0,
      },
      {
        id: "backlog_hours",
        value: 7,
        // The unestimated job could still put it over.
        target: { state: "no_data", applied: 20 },
        change: {
          state: "changed",
          before: 3,
          amount: 4,
          before_left_out: 1,
        },
        left_out: 1,
      },
    ]);
    assert.deepEqual(
      read.groups.map(({ key, values }) => [key, values]),
      [
        ["1", { backlog_count: 1, backlog_hours: 3 }],
        ["2", { backlog_count: 2, backlog_hours: 4 }],
      ],
    );
    assert.deepEqual(read.orders, ["1", "2", "3"]);
  });

  it("never shows unknown hours as zero, and shows an empty Backlog as zero", () => {
    const values = (orders: BacklogOrder[]) =>
      backlogSiteReading(backlog(orders), null).figures.map((f) => f.value);
    assert.deepEqual(values([order("1", 1, null)]), [1, null]);
    assert.deepEqual(values([]), [0, 0]);
  });

  it("says when the earlier Backlog wasn't recorded, and refuses a current one it can't read", () => {
    const missing: BacklogAnswer = {
      state: "unavailable",
      site_id: "site",
      as_of: NOW,
      definition: "",
      reason: "before_history",
      recorded_from: "2026-12-01T00:00:00.000Z",
    };
    for (const { change } of backlogSiteReading(backlog([]), missing).figures)
      assert.deepEqual(change, {
        state: "missing_history",
        recorded_from: missing.recorded_from,
      });
    assert.throws(() => backlogSiteReading(missing, null));
  });
});

const stop = (
  id: string,
  stopped: string,
  restarted: string,
): ReliabilityStop => ({
  id,
  asset_id: "filler",
  work_order: { id: `order-${id}`, code: null },
  stopped_at: `2026-${stopped}:00.000Z`,
  restarted_at: `2026-${restarted}:00.000Z`,
});
const NO_TARGETS: ReliabilityTargets = {
  downtime: null,
  time_to_repair: null,
  time_between_stops: null,
};
const reliability = (
  targets: Partial<ReliabilityTargets> = {},
  recorded_from = BEFORE_ALL,
): ReliabilityAnswer => ({
  site_id: "site",
  as_of: NOW,
  recorded_from,
  ...periods,
  targets: { ...NO_TARGETS, ...targets },
  definition: {
    downtime: { metric: "Hours stopped.", target: null },
    time_to_repair: { metric: "Average stop.", target: null },
    time_between_stops: { metric: "Average gap.", target: null },
  },
  assets: [{ ...FILLER, recorded_from: BEFORE_ALL, retired: [] }],
  stops: [
    stop("0", "11-10T08:00", "11-10T09:00"),
    stop("1", "12-10T08:00", "12-10T10:00"),
    stop("2", "12-10T16:00", "12-10T17:00"),
  ],
});

describe("the three reliability measures", () => {
  it("shows value, scaled target and matched change", () => {
    const answer = reliability({ downtime: 0.5, time_to_repair: 1 });
    const downtime = reliabilitySiteReading(answer, "downtime");
    assert.partialDeepStrictEqual(only(downtime), {
      value: 3,
      target: { state: "off_target", applied: 2.1, entered: 0.5 },
      change: { state: "changed", before: 1, amount: 2 },
    });
    assert.deepEqual(downtime.orders, ["order-2", "order-1"]);
    const repair = only(reliabilitySiteReading(answer, "time_to_repair"));
    assert.partialDeepStrictEqual(repair, {
      value: 1.5,
      change: { amount: 0.5 },
    });
    assert.partialDeepStrictEqual(
      only(reliabilitySiteReading(answer, "time_between_stops")),
      { target: { state: "no_target_set" }, change: { state: "no_data" } },
    );
    assert.deepEqual(ranked(only(downtime), repair), [
      "time_to_repair",
      "downtime",
    ]);
  });

  it("claims no change over days the site has no records for", () => {
    const recorded_from = "2026-11-01T00:00:00.000Z";
    assert.deepEqual(
      only(reliabilitySiteReading(reliability({}, recorded_from), "downtime"))
        .change,
      { state: "missing_history", recorded_from },
    );
  });
});

const posting = (
  id: string,
  day: string,
  amount: string,
  kind: "labour" | "parts",
): MaintenanceCostPosting => ({
  id,
  source: kind === "labour" ? "time" : "stock",
  kind,
  at: `2026-${day}T09:00:00.000Z`,
  amount,
  no_cost: false,
  name: "Sample charge",
  work_order: { id: `order-${id}`, code: `WO-${id}` },
  assets: [FILLER],
  locations: [],
  cost_centre: null,
});
const cost: MaintenanceCost = {
  site_id: "site",
  as_of: NOW,
  definition: "How cost is counted.",
  currency: "EUR",
  time_zone: "UTC",
  range: { from: "2026-10-24", to: "2026-12-22", today: "2026-12-22" },
  excludes_labour: false,
  postings: [
    posting("labour", "12-10", "100.00", "labour"),
    posting("parts", "12-11", "50.00", "parts"),
    posting("earlier", "11-10", "40.00", "parts"),
    // After the same time of day in the period before: not matched.
    {
      ...posting("late", "11-22", "7.00", "parts"),
      at: "2026-11-22T13:00:00.000Z",
    },
  ],
};
const costOf = (of: MaintenanceCost, recorded_from = BEFORE_ALL) =>
  costSiteReading({ cost: of, periods, recorded_from, monthlyTarget: "100" });

describe("Cost", () => {
  it("compares matched periods and scales the monthly target", () => {
    const read = costOf(cost);
    assert.partialDeepStrictEqual(only(read), {
      value: 150,
      target: { state: "off_target", applied: 97.63, entered: 100 },
      change: { state: "changed", before: 40, amount: 110 },
      money: { currency: "EUR", excludes_labour: false },
    });
    assert.deepEqual(
      read.groups.map(({ key, values }) => [key, values.cost]),
      [
        ["labour", 100],
        ["parts", 50],
      ],
    );
  });

  it("withholds the labour, target, state and rank from someone who may not see labour", () => {
    const read = costOf(withoutLabourCost(cost));
    const shown = only(read);
    assert.partialDeepStrictEqual(shown, {
      value: 50,
      target: null,
      change: { before: 40, amount: 10 },
      money: { currency: "EUR", excludes_labour: true },
    });
    assert.deepEqual(ranked(shown), []);
    assert.deepEqual(read.orders, ["order-parts"]);
    assert.deepEqual(
      read.groups.map(({ key }) => key),
      ["parts"],
    );
    assert.ok(!JSON.stringify(read).includes("97.63"));
  });

  it("claims no change before the site's own records", () => {
    const recorded_from = "2026-11-01T00:00:00.000Z";
    assert.deepEqual(only(costOf(cost, recorded_from)).change, {
      state: "missing_history",
      recorded_from,
    });
  });
});

const answer: SitePerformance = {
  site_id: "site",
  as_of: NOW,
  range: { from: "2026-11-23", to: "2026-12-22" },
  comparison: { from: "2026-10-24", to: "2026-11-22" },
  figures: SITE_FIGURE_IDS.map((id) =>
    id === "downtime" ? { id, state: "failed" } : figure(id, 5, null),
  ),
};
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("reading the answers", () => {
  it("keeps a whole answer, a failed figure included", () => {
    assert.deepEqual(parseSitePerformance(wire(answer)), answer);
    const breakdown = {
      ...answer,
      measure: "backlog" as const,
      figures: [
        figure("backlog_count", 5, null),
        figure("backlog_hours", 5, null),
      ],
      groups: [
        {
          key: "1",
          label: "P1",
          values: { backlog_count: 5, backlog_hours: null },
        },
      ],
      jobs: [{ id: "1", code: "WO-1", title: "Change seal" }],
    };
    assert.deepEqual(parseSiteBreakdown(wire(breakdown)), breakdown);
    for (const bad of [
      { measure: "stock" },
      { figures: breakdown.figures.slice(1) },
      { groups: [{ key: "1", label: "P1", values: { backlog_count: 5 } }] },
      { jobs: [...breakdown.jobs, ...breakdown.jobs] },
    ])
      assert.throws(() => parseSiteBreakdown(wire({ ...breakdown, ...bad })));
  });

  it("refuses a missing figure, a false miss, or a target beside hidden labour", () => {
    const withFigure = (changed: ReadSiteFigure) => ({
      ...answer,
      figures: answer.figures.map((f) => (f.id === changed.id ? changed : f)),
    });
    for (const bad of [
      { ...answer, figures: answer.figures.slice(1) },
      { ...answer, figures: [...answer.figures].reverse() },
      withFigure(
        figure("pm_compliance", 99, 90, {
          target: { state: "off_target", applied: 90, entered: 90 },
        }),
      ),
      withFigure(
        figure("cost", 5, 4, {
          money: { currency: "EUR", excludes_labour: true },
        }),
      ),
      withFigure(figure("cost", 5, 4, { money: null })),
    ])
      assert.throws(() => parseSitePerformance(wire(bad)));
  });
});
