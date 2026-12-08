import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LabourLine, OtherCostLine, WorkOrderLabour } from "@hum/session";
import {
  branchOf,
  costPeriod,
  groupDetail,
  groupTitle,
  ROLLUP_PAGE,
  type RollupGroup,
  rollupGroups,
  rollupMonthLabel,
  rollupView,
  scopeTotals,
} from "../src/asset-cost-model.ts";
import type { AssetCostOrder } from "../src/cost-api.ts";

const ZONE = "America/Chicago";
const PERIOD = { from: "2026-01-01", to: "2026-12-08" };
const PRESS = "press";
const ROLLER = "roller";
const BEARING = "bearing";
const ANCESTORS: Record<string, string[]> = {
  [PRESS]: [],
  [ROLLER]: [PRESS],
  [BEARING]: [PRESS, ROLLER],
};
const scopeOf = (id: string) => branchOf(PRESS, id, ANCESTORS[id] ?? []);

function labourLine(over: Partial<LabourLine>): LabourLine {
  return {
    person_id: "p1",
    person_name: "Marco Vélez",
    started_at: "2026-12-07T14:00:00.000Z",
    ended_at: "2026-12-07T16:30:00.000Z",
    manual: false,
    ms: 9_000_000,
    time_id: "t1",
    cost_id: "c1",
    category: null,
    corrections: [],
    rate: "30.00",
    cost: "75.00",
    no_rate: false,
    ...over,
  };
}

function otherLine(over: Partial<OtherCostLine>): OtherCostLine {
  return {
    id: "o1",
    cost_id: "o1",
    work_order_id: "w1",
    description: "Scissor lift, half day",
    amount: "40.00",
    category: { key: "equipment_hire", name: "Equipment hire" },
    receipt_media_id: null,
    recorded_at: "2026-12-07T15:00:00.000Z",
    made_offline: false,
    added_by: "p2",
    added_by_name: "Sam Kim",
    corrections: [],
    ...over,
  };
}

function labour(lines: LabourLine[], excludes_labour = false): WorkOrderLabour {
  return { currency: "USD", lines, total_ms: 0, excludes_labour };
}

function order(
  id: string,
  code: string,
  asset_id: string,
  lines: { labour?: LabourLine[]; other?: OtherCostLine[]; hidden?: boolean },
): AssetCostOrder {
  return {
    order: { id, code, asset_id },
    labour: labour(lines.labour ?? [], lines.hidden),
    other: lines.other ?? [],
  };
}

const ORDERS: AssetCostOrder[] = [
  order("w1", "WO-1", PRESS, {
    labour: [
      labourLine({ time_id: "t1" }),
      labourLine({
        time_id: "t2",
        started_at: "2026-11-03T14:00:00.000Z",
        ended_at: "2026-11-03T15:00:00.000Z",
        ms: 3_600_000,
        cost: "30.00",
      }),
      // Running timers aren't costed yet; the server leaves them out too.
      labourLine({ time_id: null, ended_at: null }),
    ],
    other: [otherLine({ id: "o1", recorded_at: "2026-12-01T15:00:00.000Z" })],
  }),
  order("w2", "WO-2", BEARING, {
    other: [
      otherLine({
        id: "o2",
        description: "Bearing 6205",
        amount: "12.345",
        recorded_at: "2026-12-05T15:00:00.000Z",
      }),
      otherLine({
        id: "o3",
        description: "Grease",
        amount: "8.00",
        recorded_at: "2026-12-06T15:00:00.000Z",
      }),
      // Before the period: 31 December at the site.
      otherLine({
        id: "o4",
        amount: "999.00",
        recorded_at: "2026-01-01T03:00:00.000Z",
      }),
    ],
  }),
];

function groups(labourShown = true, orders = ORDERS) {
  return rollupGroups({
    orders,
    period: PERIOD,
    timeZone: ZONE,
    labourShown,
    scopeOf,
    selfId: PRESS,
  });
}

describe("asset cost period", () => {
  it("reads this year from 1 January at the site", () => {
    // 05:00 UTC on 1 January is still 31 December in Chicago.
    assert.deepEqual(
      costPeriod("year", ZONE, new Date("2026-01-01T05:00:00Z")),
      { from: "2025-01-01", to: "2025-12-31" },
    );
    assert.deepEqual(
      costPeriod("year", ZONE, new Date("2026-12-08T18:00:00Z")),
      PERIOD,
    );
  });

  it("reads 30 days ending today, across a month", () => {
    assert.deepEqual(
      costPeriod("30d", ZONE, new Date("2026-03-10T18:00:00Z")),
      {
        from: "2026-02-09",
        to: "2026-03-10",
      },
    );
  });
});

describe("asset cost branch", () => {
  it("counts a grandchild under its child, and the asset under itself", () => {
    assert.equal(scopeOf(PRESS), PRESS);
    assert.equal(scopeOf(ROLLER), ROLLER);
    assert.equal(scopeOf(BEARING), ROLLER);
    assert.equal(branchOf(PRESS, "elsewhere", ["other"]), PRESS);
  });
});

describe("asset cost roll-up", () => {
  it("groups a work order's lines by kind, newest group first", () => {
    const all = groups();
    assert.deepEqual(
      all.map((g) => [g.key, g.scope, g.assetId, g.amount, g.lines.length]),
      [
        ["w1:labour", PRESS, PRESS, "105.00", 2],
        ["w2:other", ROLLER, BEARING, "20.34", 2],
        ["w1:other", PRESS, PRESS, "40.00", 1],
      ],
    );
    const [first] = all;
    assert.ok(first);
    assert.equal(first.hours, "3 h 30 min");
    assert.deepEqual(
      first.lines.map((l) => l.at),
      ["2026-12-07T14:00:00.000Z", "2026-11-03T14:00:00.000Z"],
    );
    assert.deepEqual(first.workOrder, { id: "w1", code: "WO-1" });
  });

  it("leaves labour out entirely while it is hidden", () => {
    const hidden = groups(false);
    assert.deepEqual(
      hidden.map((g) => g.key),
      ["w2:other", "w1:other"],
    );
    const excluded = groups(true, [
      order("w1", "WO-1", PRESS, { labour: [labourLine({})], hidden: true }),
    ]);
    assert.deepEqual(excluded, []);
  });

  it("totals each selector over every kind", () => {
    const totals = scopeTotals(groups(), [PRESS, ROLLER]);
    assert.equal(totals.get(PRESS), "145.00");
    assert.equal(totals.get(ROLLER), "20.34");
    const hidden = scopeTotals(groups(false), [PRESS, ROLLER, "idle"]);
    assert.equal(hidden.get(PRESS), "40.00");
    assert.equal(hidden.get("idle"), "0.00");
  });

  it("titles a group and gives its detail", () => {
    const [labourGroup, partsGroup, single] = groups();
    assert.ok(labourGroup && partsGroup && single);
    assert.equal(groupTitle(labourGroup, "WO-1"), "Labour on WO-1 · 2 lines");
    assert.equal(groupDetail(labourGroup), "3 h 30 min");
    assert.equal(groupDetail(partsGroup), "Grease and 1 more");
    assert.equal(groupDetail(single), "Scissor lift, half day");
  });
});

describe("asset cost filters", () => {
  const view = (
    filter: { scope: string | null; kind: "labour" | "other" | null },
    from: readonly RollupGroup[] = groups(),
  ) =>
    rollupView({
      groups: from,
      filter,
      shown: ROLLUP_PAGE,
      timeZone: ZONE,
      period: PERIOD,
      scopeName: filter.scope === ROLLER ? "Roller R-2" : "Press P-1",
    });
  const keys = (v: ReturnType<typeof view>) =>
    v.months.flatMap((m) => m.groups.map((g) => g.key));

  it("shows every group under month headers", () => {
    const all = view({ scope: null, kind: null });
    assert.deepEqual(
      all.months.map((m) => [m.label, m.groups.length]),
      [["December", 3]],
    );
    assert.equal(all.chip, null);
    assert.equal(all.empty, null);
    assert.equal(all.more, 0);
  });

  it("combines the asset and kind filters", () => {
    assert.deepEqual(keys(view({ scope: PRESS, kind: null })), [
      "w1:labour",
      "w1:other",
    ]);
    assert.deepEqual(keys(view({ scope: PRESS, kind: "other" })), ["w1:other"]);
    assert.deepEqual(keys(view({ scope: ROLLER, kind: "other" })), [
      "w2:other",
    ]);
    const other = view({ scope: null, kind: "other" });
    assert.deepEqual(keys(other), ["w2:other", "w1:other"]);
    assert.equal(other.chip, "Other · 3 lines");
    assert.equal(other.lines, 3);
    assert.equal(view({ scope: null, kind: null }).lines, 5);
  });

  it("says why the ledger is empty", () => {
    assert.equal(
      view({ scope: ROLLER, kind: "labour" }).empty,
      "No labour lines",
    );
    const pressOnly = groups().filter((g) => g.scope === PRESS);
    assert.equal(
      view({ scope: ROLLER, kind: null }, pressOnly).empty,
      "No cost lines for Roller R-2",
    );
    assert.equal(view({ scope: null, kind: null }, []).empty, "No cost yet");
  });

  it("clears the kind with All and keeps the asset", () => {
    const filtered = view({ scope: ROLLER, kind: "labour" });
    assert.equal(filtered.chip, "Labour · 0 lines");
    assert.equal(filtered.empty, "No labour lines");
    const cleared = view({ scope: ROLLER, kind: null });
    assert.equal(cleared.chip, null);
    assert.equal(cleared.empty, null);
    assert.deepEqual(keys(cleared), ["w2:other"]);
  });
});

describe("asset cost paging", () => {
  const many = groups(true, [
    order("w9", "WO-9", ROLLER, {
      other: Array.from({ length: 23 }, (_, n) =>
        otherLine({
          id: `x${n}`,
          recorded_at: new Date(
            Date.UTC(2026, 11, 7) - n * 86_400_000 * 3,
          ).toISOString(),
        }),
      ),
    }),
    ...Array.from({ length: 22 }, (_, n) =>
      order(`p${String(n).padStart(2, "0")}`, `WO-${100 + n}`, PRESS, {
        other: [
          otherLine({
            id: `y${n}`,
            recorded_at: new Date(
              Date.UTC(2026, 10, 28) - n * 86_400_000 * 5,
            ).toISOString(),
          }),
        ],
      }),
    ),
  ]);
  const page = (shown: number) =>
    rollupView({
      groups: many,
      filter: { scope: null, kind: null },
      shown,
      timeZone: ZONE,
      period: PERIOD,
      scopeName: null,
    });

  it("shows a page at a time and counts what remains", () => {
    assert.equal(many.length, 23);
    const first = page(ROLLUP_PAGE);
    assert.equal(first.months.flatMap((m) => m.groups).length, 10);
    assert.equal(first.more, 13);
    const last = page(ROLLUP_PAGE * 3);
    assert.equal(last.months.flatMap((m) => m.groups).length, 23);
    assert.equal(last.more, 0);
  });

  it("never splits a month header across groups in order", () => {
    const months = page(ROLLUP_PAGE * 3).months.map((m) => m.month);
    assert.deepEqual(months, [...new Set(months)]);
    assert.deepEqual(months, [...months].sort().reverse());
  });

  it("adds the year to a month outside the period's last year", () => {
    assert.equal(
      rollupMonthLabel("2026-12-07T15:00:00Z", ZONE, "2026"),
      "December",
    );
    assert.equal(
      rollupMonthLabel("2026-01-01T03:00:00Z", ZONE, "2026"),
      "December 2025",
    );
  });
});
