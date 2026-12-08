import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssetCostGroup, LabourLine, OtherCostLine } from "@hum/session";
import {
  anyCostLines,
  costPeriod,
  groupDetail,
  groupTitle,
  type RollupGroup,
  rollupGroupOf,
  rollupMonthLabel,
  rollupView,
} from "../src/asset-cost-model.ts";

// Hum groups, filters and pages an asset's lines (#568); these cover what the
// web makes of the groups it sends.

const ZONE = "America/Chicago";
const PERIOD = { from: "2026-01-01", to: "2026-12-08" };
const PRESS = "press";
const ROLLER = "roller";
const BEARING = "bearing";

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

// As Hum sends them: newest group first, each group's lines newest first.
const SENT: AssetCostGroup[] = [
  {
    key: "w1:labour",
    kind: "labour",
    at: "2026-12-07T14:00:00.000Z",
    scope: PRESS,
    asset_id: PRESS,
    work_order: { id: "w1", code: "WO-1" },
    amount: "105.00",
    hours_ms: 12_600_000,
    lines: [
      labourLine({ time_id: "t1" }),
      labourLine({
        time_id: "t2",
        started_at: "2026-11-03T14:00:00.000Z",
        ended_at: "2026-11-03T15:00:00.000Z",
        ms: 3_600_000,
        cost: "30.00",
      }),
    ],
  },
  {
    key: "w2:other",
    kind: "other",
    at: "2026-12-06T15:00:00.000Z",
    scope: ROLLER,
    asset_id: BEARING,
    work_order: { id: "w2", code: "WO-2" },
    amount: "20.34",
    hours_ms: null,
    lines: [
      otherLine({
        id: "o3",
        description: "Grease",
        amount: "8.00",
        recorded_at: "2026-12-06T15:00:00.000Z",
      }),
      otherLine({
        id: "o2",
        description: "Bearing 6205",
        amount: "12.345",
        recorded_at: "2026-12-05T15:00:00.000Z",
      }),
    ],
  },
  {
    key: "w1:other",
    kind: "other",
    at: "2026-12-01T15:00:00.000Z",
    scope: PRESS,
    asset_id: PRESS,
    work_order: { id: "w1", code: "WO-1" },
    amount: "40.00",
    hours_ms: null,
    lines: [otherLine({ id: "o1", recorded_at: "2026-12-01T15:00:00.000Z" })],
  },
];

const GROUPS = SENT.map(rollupGroupOf);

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

describe("asset cost groups", () => {
  it("shows each group Hum sent with its amount, hours and lines newest first", () => {
    assert.deepEqual(
      GROUPS.map((g) => [g.key, g.assetId, g.amount, g.hours, g.lines.length]),
      [
        ["w1:labour", PRESS, "105.00", "3 h 30 min", 2],
        ["w2:other", BEARING, "20.34", null, 2],
        ["w1:other", PRESS, "40.00", null, 1],
      ],
    );
    const [first, second] = GROUPS;
    assert.ok(first && second);
    assert.deepEqual(
      first.lines.map((l) => [l.kind, l.at, l.amount]),
      [
        ["labour", "2026-12-07T14:00:00.000Z", "75.00"],
        ["labour", "2026-11-03T14:00:00.000Z", "30.00"],
      ],
    );
    assert.deepEqual(
      second.lines.map((l) => (l.kind === "other" ? l.description : "")),
      ["Grease", "Bearing 6205"],
    );
    assert.deepEqual(first.workOrder, { id: "w1", code: "WO-1" });
  });

  it("titles a group and gives its detail", () => {
    const [labourGroup, partsGroup, single] = GROUPS;
    assert.ok(labourGroup && partsGroup && single);
    assert.equal(groupTitle(labourGroup, "WO-1"), "Labour on WO-1 · 2 lines");
    assert.equal(groupDetail(labourGroup), "3 h 30 min");
    assert.equal(groupDetail(partsGroup), "Grease and 1 more");
    assert.equal(groupDetail(single), "Scissor lift, half day");
  });
});

describe("asset cost ledger", () => {
  const view = (
    filter: { scope: string | null; kind: "labour" | "other" | null },
    groups: readonly RollupGroup[],
    more = { more: 0, lines: 5, anyLines: true },
  ) =>
    rollupView({
      groups,
      ...more,
      filter,
      timeZone: ZONE,
      period: PERIOD,
      scopeName: filter.scope === ROLLER ? "Roller R-2" : "Press P-1",
    });

  it("shows the pages read under month headers, with Hum's counts", () => {
    const all = view({ scope: null, kind: null }, GROUPS, {
      more: 13,
      lines: 31,
      anyLines: true,
    });
    assert.deepEqual(
      all.months.map((m) => [m.label, m.groups.length]),
      [["December", 3]],
    );
    assert.equal(all.chip, null);
    assert.equal(all.empty, null);
    assert.equal(all.more, 13);
    assert.equal(all.lines, 31);
  });

  it("names the kind and its line count on the chip", () => {
    const other = view({ scope: null, kind: "other" }, GROUPS.slice(1), {
      more: 0,
      lines: 3,
      anyLines: true,
    });
    assert.equal(other.chip, "Other · 3 lines");
  });

  it("says why the ledger is empty", () => {
    const none = { more: 0, lines: 0, anyLines: true };
    assert.equal(
      view({ scope: ROLLER, kind: "labour" }, [], none).empty,
      "No labour lines",
    );
    assert.equal(
      view({ scope: ROLLER, kind: null }, [], none).empty,
      "No cost lines for Roller R-2",
    );
    assert.equal(
      view({ scope: ROLLER, kind: null }, [], { ...none, anyLines: false })
        .empty,
      "No cost yet",
    );
    assert.equal(
      view({ scope: null, kind: null }, [], none).empty,
      "No cost yet",
    );
  });

  it("never splits a month header across groups in order", () => {
    const spread = Array.from({ length: 23 }, (_, n) => {
      const at = new Date(Date.UTC(2026, 11, 7) - n * 86_400_000 * 9);
      return { ...GROUPS[2], key: `w${n}:other`, at: at.toISOString() };
    }) as RollupGroup[];
    const months = view({ scope: null, kind: null }, spread).months.map(
      (m) => m.month,
    );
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

describe("asset cost lines in the period", () => {
  const summary = (
    labourLines: number,
    otherLines: number,
    hidden: boolean,
  ) => ({
    currency: "USD",
    labour: {
      ms: labourLines * 3_600_000,
      lines: labourLines,
      ...(hidden ? {} : { amount: "30.00" }),
    },
    parts: { amount: "0.00", lines: 0 },
    services: { amount: "0.00", lines: 0 },
    other: { amount: "0.00", lines: otherLines },
    total: "0.00",
    excludes_labour: hidden,
  });

  it("counts labour lines only where the reader sees them (rule 7)", () => {
    assert.equal(anyCostLines(summary(2, 0, false)), true);
    assert.equal(anyCostLines(summary(2, 0, true)), false);
    assert.equal(anyCostLines(summary(0, 1, true)), true);
    assert.equal(anyCostLines(summary(0, 0, false)), false);
  });
});
