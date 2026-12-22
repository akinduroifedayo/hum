import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmComplianceCycle,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
  pmComplianceBreakdown,
  pmComplianceCycleLine,
  pmComplianceGroupTotals,
  pmCompliancePeriods,
  pmComplianceQuery,
  pmComplianceScopeCycles,
  pmComplianceScopeKey,
} from "../src/index.ts";

const sealer = { id: "a-1", name: "Case Sealer CS-3", code: "CS-3" };
const conveyor = { id: "a-2", name: "Conveyor CV-31", code: null };

function cycle(over: Partial<PmComplianceCycle> = {}): PmComplianceCycle {
  return {
    pm: {
      id: "pm-1",
      number: "PM-0121",
      name: "Case sealer weekly belt check",
      kind: "asset",
      mode: "fixed",
    },
    asset: sealer,
    crew: { id: "c-1", name: "Packaging crew" },
    cycle: 3,
    due_on: "2026-11-20",
    due_reading: null,
    on: "2026-11-20",
    outcome: "late",
    still_open: false,
    work_order: { id: "wo-1", number: "WO-2418" },
    done_on: "2026-11-24",
    window_closed_on: "2026-11-21",
    days_after_window: 3,
    reason: null,
    by: null,
    at: null,
    ...over,
  };
}

const totals = {
  due: 120,
  left_out: 8,
  rate: 91,
  counts: {
    on_time: 109,
    early: 3,
    late: 4,
    overdue: 2,
    skipped: 2,
    paused: 5,
    switched_off: 3,
  },
  shares: { on_time: 91, early: 3, late: 3, overdue: 2, skipped: 2 },
};

const answer = {
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  site: {
    ...totals,
    target: 95,
    state: "below_target",
    more_on_time_needed: 5,
  },
  crews: [{ ...totals, crew: null }],
  assets: [{ ...totals, asset: sealer }],
  switched_off: {
    pms: 1,
    cycles: 1,
    list: [
      {
        pm: cycle().pm,
        asset: null,
        cycles: 1,
        periods: [
          {
            from: "2026-11-30",
            to: null,
            at: "2026-11-30T14:10:00.000Z",
            by: null,
            reason: null,
            imported: true,
            cycles: [cycle({ outcome: "switched_off", done_on: null })],
          },
        ],
      },
    ],
  },
  assets_with_cycles: 31,
  definition: {
    metric: "PM compliance is the share…",
    target: null,
    route: "A route checkpoint counts…",
  },
};

describe("parsing the PM compliance answers", () => {
  it("keeps the report as the API gave it, a null crew and asset included", () => {
    const parsed = parsePmComplianceAnswer(answer);
    assert.equal(parsed.site.rate, 91);
    assert.equal(parsed.site.state, "below_target");
    assert.equal(parsed.site.more_on_time_needed, 5);
    assert.equal(parsed.crews[0]?.crew, null);
    assert.equal(parsed.switched_off.list[0]?.asset, null);
    assert.equal(parsed.switched_off.list[0]?.periods[0]?.imported, true);
    assert.equal(parsed.definition.target, null);
    assert.equal(parsed.assets_with_cycles, 31);
  });

  it("keeps a null rate and null shares when nothing fell due", () => {
    const parsed = parsePmComplianceAnswer({
      ...answer,
      site: {
        ...answer.site,
        rate: null,
        shares: {
          on_time: null,
          early: null,
          late: null,
          overdue: null,
          skipped: null,
        },
        state: "no_data",
        more_on_time_needed: null,
      },
    });
    assert.equal(parsed.site.rate, null);
    assert.equal(parsed.site.shares.on_time, null);
  });

  it("refuses an answer of another shape", () => {
    assert.throws(() => parsePmComplianceAnswer({ ...answer, site: null }));
    assert.throws(() =>
      parsePmComplianceAnswer({
        ...answer,
        site: { ...answer.site, state: "fine" },
      }),
    );
    assert.throws(() =>
      parsePmComplianceCyclesAnswer({
        ...answer,
        cycles: [{ ...cycle(), outcome: "lost" }],
      }),
    );
  });

  it("reads the cycles answer with a meter due point", () => {
    const parsed = parsePmComplianceCyclesAnswer({
      range: answer.range,
      definition: answer.definition,
      cycles: [cycle({ due_on: null, due_reading: 1200 })],
    });
    assert.equal(parsed.cycles[0]?.due_reading, 1200);
    assert.deepEqual(
      pmComplianceCycleLine(parsed.cycles[0] as PmComplianceCycle).due,
      {
        reading: 1200,
      },
    );
  });
});

describe("location and PM breakdowns", () => {
  const bay = { id: "l-1", name: "Filler bay", code: "LOC-0002" };
  const plan = cycle().pm;
  const traced = {
    ...answer,
    locations: [
      { ...totals, location: bay },
      { ...totals, due: 1, location: null },
    ],
    plans: [{ ...totals, due: 2, plan }],
  };

  it("keeps every row's identity and gives it no target or state", () => {
    const parsed = parsePmComplianceAnswer(traced);
    assert.deepEqual(
      pmComplianceBreakdown(parsed, "location").map((r) => [r.id, r.code]),
      [
        ["l-1", "LOC-0002"],
        ["none", null],
      ],
    );
    assert.deepEqual(
      pmComplianceBreakdown(parsed, "plan").map((r) => [r.id, r.code]),
      [["pm-1", "PM-0121"]],
    );
    for (const row of [...(parsed.locations ?? []), ...(parsed.plans ?? [])]) {
      assert.equal("target" in row, false);
      assert.equal("state" in row, false);
    }
    for (const [group, due] of [
      [{ kind: "location", location: bay }, 120],
      [{ kind: "location", location: null }, 1],
      [{ kind: "plan", plan }, 2],
    ] as const)
      assert.equal(pmComplianceGroupTotals(parsed, group)?.due, due);
  });

  it("reads a report saved before these breakdowns and refuses a malformed one", () => {
    const saved = parsePmComplianceAnswer(answer);
    assert.equal(saved.locations, undefined);
    assert.equal(saved.plans, undefined);
    assert.deepEqual(pmComplianceBreakdown(saved, "location"), []);
    assert.deepEqual(pmComplianceBreakdown(saved, "plan"), []);
    assert.throws(() =>
      parsePmComplianceAnswer({
        ...answer,
        locations: [{ ...totals, location: { id: 7, name: "Filler bay" } }],
      }),
    );
    assert.throws(() =>
      parsePmComplianceAnswer({ ...answer, plans: [{ ...totals }] }),
    );
  });

  it("keeps an asset's location on its cycles, and tells none from not sent", () => {
    const read = (asset: PmComplianceCycle["asset"]) =>
      parsePmComplianceCyclesAnswer({
        range: answer.range,
        definition: answer.definition,
        cycles: [cycle({ asset })],
      }).cycles[0]?.asset;
    assert.deepEqual(read({ ...sealer, location: bay })?.location, bay);
    assert.equal(read({ ...sealer, location: null })?.location, null);
    assert.equal(read(sealer)?.location, undefined);
  });

  it("asks for and caches each location and PM apart", () => {
    const days = { kind: "days", days: 30 } as const;
    const scopes = [
      { number: "late", group: { kind: "location", location: bay } },
      { number: "late", group: { kind: "location", location: null } },
      { number: "late", group: { kind: "plan", plan } },
      { number: "late", group: { kind: "crew", crew: null } },
    ] as const;
    assert.deepEqual(
      scopes.map((scope) => pmComplianceQuery(days, scope)),
      [
        "days=30&outcome=late&location=l-1",
        "days=30&outcome=late&location=none",
        "days=30&outcome=late&plan=pm-1",
        "days=30&outcome=late&crew=none",
      ],
    );
    assert.equal(new Set(scopes.map(pmComplianceScopeKey)).size, scopes.length);
  });
});

describe("the comparison with the period before", () => {
  const step = { from: "2026-10-14", to: "2026-10-16", due: 4, on_time: 3 };
  const comparison = {
    previous: {
      from: "2026-10-14",
      to: "2026-11-12",
      due: 4,
      on_time: 3,
      left_out: 1,
    },
    recorded_from: "2025-01-01",
    trend: {
      current: [{ ...step, from: "2026-11-13", to: "2026-11-15" }],
      previous: [step],
    },
  };

  it("keeps the comparison as sent, with no records as null", () => {
    for (const recorded_from of ["2025-01-01", null]) {
      const sent = { ...comparison, recorded_from };
      assert.deepEqual(
        parsePmComplianceAnswer({ ...answer, comparison: sent }).comparison,
        sent,
      );
    }
  });

  it("reads a report saved before it, and refuses a malformed one", () => {
    assert.equal("comparison" in parsePmComplianceAnswer(answer), false);
    for (const wrong of [
      null,
      { ...comparison, previous: { ...comparison.previous, due: "4" } },
      { ...comparison, recorded_from: 7 },
      { ...comparison, trend: { current: [step] } },
    ])
      assert.throws(() =>
        parsePmComplianceAnswer({ ...answer, comparison: wrong }),
      );
  });

  it("asks for the earlier period's cycles by its own dates", () => {
    assert.equal(
      pmComplianceQuery(
        { kind: "days", days: 30 },
        {
          number: "due",
          group: { kind: "site" },
          period: comparison.previous,
        },
      ),
      "from=2026-10-14&to=2026-11-12",
    );
  });
});

describe("what a cycle's row says", () => {
  it("reads a late cycle with a done date as done, even with its order open", () => {
    for (const still_open of [false, true])
      assert.deepEqual(pmComplianceCycleLine(cycle({ still_open })).status, {
        kind: "late_done",
        done_on: "2026-11-24",
        window_closed_on: "2026-11-21",
        days_after_window: 3,
      });
  });

  it("reads a late open cycle, and says a floating PM floats", () => {
    const open = { done_on: null, still_open: true } as const;
    assert.deepEqual(pmComplianceCycleLine(cycle(open)).status, {
      kind: "late_open",
      window_closed_on: "2026-11-21",
      floats: false,
    });
    const floating = cycle({
      ...open,
      pm: { ...cycle().pm, mode: "floating" },
    });
    assert.equal(
      (pmComplianceCycleLine(floating).status as { floats: boolean }).floats,
      true,
    );
  });

  it("names a route checkpoint's asset, and no asset on an asset PM", () => {
    const route = cycle({
      pm: { ...cycle().pm, kind: "route" },
      asset: conveyor,
    });
    assert.equal(pmComplianceCycleLine(route).checkpoint, conveyor);
    assert.equal(pmComplianceCycleLine(cycle()).checkpoint, null);
  });

  it("gives who, when and why for skipped, paused and switched-off cycles", () => {
    const by = { name: "Sam Kim", role: "Supervisor" };
    for (const outcome of ["skipped", "paused", "switched_off"] as const)
      assert.deepEqual(
        pmComplianceCycleLine(
          cycle({ outcome, done_on: null, by, at: "x", reason: "Down" }),
        ).status,
        { kind: "act", outcome, by, at: "x", reason: "Down" },
      );
  });

  it("gives the done day for on time and early, and nothing more for overdue", () => {
    assert.deepEqual(
      pmComplianceCycleLine(cycle({ outcome: "early" })).status,
      { kind: "done", outcome: "early", done_on: "2026-11-24" },
    );
    assert.deepEqual(
      pmComplianceCycleLine(cycle({ outcome: "overdue", done_on: null }))
        .status,
      { kind: "plain", outcome: "overdue" },
    );
  });
});

describe("the cycles a number counts", () => {
  const all = (
    [
      "on_time",
      "paused",
      "late",
      "switched_off",
      "skipped",
      "early",
      "overdue",
    ] as const
  ).map((outcome, i) => cycle({ outcome, cycle: i }));

  it("keeps only due cycles for Due and PM compliance, in the API's order", () => {
    assert.deepEqual(
      pmComplianceScopeCycles(all, "due").map((c) => c.cycle),
      [0, 2, 4, 5, 6],
    );
  });

  it("keeps one outcome's cycles for that outcome", () => {
    assert.deepEqual(
      pmComplianceScopeCycles(all, "paused").map((c) => c.outcome),
      ["paused"],
    );
  });
});

describe("PM compliance history", () => {
  it("uses the placement day, keeps two checkpoints distinct and drops exclusions from the denominator", () => {
    const range = { from: "2026-12-20", to: "2026-12-22" };
    const periods = pmCompliancePeriods(range, [
      cycle({ on: range.from, outcome: "on_time" }),
      cycle({ on: range.from, outcome: "early" }),
      cycle({ on: range.to, outcome: "late" }),
      cycle({ on: range.to, outcome: "skipped" }),
      cycle({ on: range.to, outcome: "overdue" }),
      cycle({ on: range.to, outcome: "paused" }),
      cycle({ on: "2026-12-21", outcome: "switched_off" }),
      cycle({ on: "2026-12-23", outcome: "late" }),
    ]);
    assert.deepEqual(
      periods.map((p) => [p.from, p.to, p.due, p.on_time]),
      [
        [range.from, range.from, 2, 1],
        ["2026-12-21", "2026-12-21", 0, 0],
        [range.to, range.to, 3, 0],
      ],
    );
    assert.deepEqual(
      parsePmComplianceAnswer({ ...answer, periods }).periods,
      periods,
    );
    assert.equal(parsePmComplianceAnswer(answer).periods, undefined);
    assert.throws(() =>
      parsePmComplianceAnswer({
        ...answer,
        periods: [{ ...periods[0], due: "3" }],
      }),
    );
  });
  it("clips weeks at both ends and bounds very long custom ranges", () => {
    const range = { from: "2026-12-20", to: "2027-01-20" };
    const bars = pmCompliancePeriods(range, [
      cycle({ on: range.from, outcome: "on_time" }),
      cycle({ on: range.to, outcome: "early" }),
    ]);
    assert.deepEqual(bars[0], {
      from: range.from,
      to: range.from,
      due: 1,
      on_time: 1,
    });
    assert.equal(bars[1]?.from, "2026-12-21");
    assert.deepEqual(bars.at(-1), {
      from: "2027-01-18",
      to: range.to,
      due: 1,
      on_time: 0,
    });
    const long = pmCompliancePeriods(
      { from: "2001-01-01", to: "2026-12-21" },
      [],
    );
    assert.ok(long.length <= 31);
    assert.equal(long.at(-1)?.to, "2026-12-21");
  });
});
