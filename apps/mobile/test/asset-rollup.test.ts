import assert from "node:assert/strict";
import { test } from "node:test";
import {
  costReadout,
  type LabourWireLine,
  scopeKey,
} from "../src/cost/model.ts";
import {
  branchOf,
  DEFAULT_ROLLUP_PERIOD,
  type RollupOrder,
  rollupGroups,
  rollupKindFilters,
  rollupPeriod,
  rollupView,
  scopeTotals,
} from "../src/cost/rollup.ts";

const TZ = "America/Chicago";
const period = { from: "2026-11-09", to: "2026-12-08" };

const labour = (
  started_at: string,
  cost: string | null,
  ended_at: string | null = started_at,
): LabourWireLine => ({
  person_name: "Lena Okafor",
  started_at,
  ended_at,
  category: null,
  ms: 3_600_000,
  cost,
  no_rate: false,
});

const other = (id: string, recorded_at: string, amount: string) => ({
  id,
  description: `Line ${id}`,
  amount,
  recorded_at,
  category: "Consumables",
  corrections: [],
});

const orders: RollupOrder[] = [
  {
    order: { id: "wo-a", code: "WO-1", asset_id: "pump" },
    labour: {
      excludes_labour: false,
      lines: [
        labour("2026-12-01T15:00:00Z", "80.00"),
        labour("2026-12-02T15:00:00Z", "40.00"),
        // Running timer: not counted.
        labour("2026-12-03T15:00:00Z", null, null),
        // Before the period: not counted.
        labour("2026-10-01T15:00:00Z", "999.00"),
      ],
    },
    other: [other("o1", "2026-12-04T15:00:00Z", "12.50")],
  },
  {
    order: { id: "wo-b", code: null, asset_id: "seal" },
    labour: { excludes_labour: false, lines: [] },
    other: [
      other("o2", "2026-12-05T15:00:00Z", "5.00"),
      other("o3", "2026-12-06T15:00:00Z", "7.00"),
    ],
  },
];

// pump is the asset; motor is its child; seal sits under motor.
const parents: Record<string, string[]> = {
  pump: [],
  motor: ["pump"],
  seal: ["pump", "motor"],
};
const scopeOf = (id: string) => branchOf("pump", id, parents[id] ?? []);

const groupsOf = (labourShown: boolean, list = orders) =>
  rollupGroups({
    orders: list,
    period,
    timeZone: TZ,
    labourShown,
    selfId: "pump",
    scopeOf,
  });

test("groups each work order's lines by kind, newest group first", () => {
  const groups = groupsOf(true);
  assert.deepEqual(
    groups.map((g) => [g.key, g.scope, g.assetId, g.amount, g.lines.length]),
    [
      ["wo-b:other", "motor", "seal", "12.00", 2],
      ["wo-a:other", "pump", "pump", "12.50", 1],
      ["wo-a:labour", "pump", "pump", "120.00", 2],
    ],
  );
  // Source lines inside a group run newest first.
  assert.deepEqual(
    groups[0]?.lines.map((l) => l.key),
    ["other:o3", "other:o2"],
  );
  assert.equal(groups[2]?.ms, 7_200_000);
  assert.equal(groups[0]?.workOrder?.code, null);
});

test("labour lines never show while the asset read hides labour (rule 7)", () => {
  const groups = groupsOf(false);
  assert.ok(groups.every((g) => g.kind === "other"));
  assert.ok(groups.flatMap((g) => g.lines).every((l) => l.kind === "other"));
});

test("labour lines never show while one order's labour read hides it", () => {
  const hidden: RollupOrder[] = orders.map((o) => ({
    ...o,
    labour: { ...o.labour, excludes_labour: true },
  }));
  assert.ok(groupsOf(true, hidden).every((g) => g.kind === "other"));
});

test("the labour filter is offered only while labour money is visible", () => {
  const base = {
    currency: "USD",
    total: "10.00",
    excludes_labour: false,
    labour: { ms: 0, lines: 0, amount: "0.00" },
    parts: { amount: "0.00", lines: 0 },
    services: { amount: "0.00", lines: 0 },
    other: { amount: "10.00", lines: 1 },
  };
  assert.equal(rollupKindFilters(costReadout(base), "labour"), true);
  const hidden = costReadout({
    ...base,
    excludes_labour: true,
    labour: { ms: 0, lines: 0 },
  });
  assert.equal(rollupKindFilters(hidden, "labour"), false);
  assert.equal(rollupKindFilters(hidden, "other"), true);
  assert.equal(rollupKindFilters(hidden, "parts"), false);
});

test("branchOf counts deeper assets under the child holding them", () => {
  assert.equal(branchOf("pump", "pump", []), "pump");
  assert.equal(branchOf("pump", "seal", ["pump", "motor"]), "motor");
  // Moved out of the branch: counts as the asset itself.
  assert.equal(branchOf("pump", "valve", ["skid"]), "pump");
});

test("chip totals ignore the filters and include empty chips", () => {
  const totals = scopeTotals(groupsOf(true), ["pump", "motor", "fan"]);
  assert.deepEqual(Object.fromEntries(totals), {
    pump: "132.50",
    motor: "12.00",
    fan: "0.00",
  });
});

test("asset and kind filters work together; Show more pages groups", () => {
  const groups = groupsOf(true);
  const page = rollupView(groups, { scope: null, kind: null }, 2);
  assert.equal(page.groups.length, 2);
  assert.equal(page.more, 1);
  assert.equal(page.lines, 5);
  const pumpOther = rollupView(groups, { scope: "pump", kind: "other" }, 10);
  assert.deepEqual(
    pumpOther.groups.map((g) => g.key),
    ["wo-a:other"],
  );
  assert.equal(
    rollupView(groups, { scope: "fan", kind: null }, 10).empty,
    "asset",
  );
  assert.equal(
    rollupView(groups, { scope: "motor", kind: "labour" }, 10).empty,
    "kind",
  );
  assert.equal(rollupView([], { scope: null, kind: null }, 10).empty, "none");
});

test("defaults to the last 30 site days, keyed by asset, site, person, period", () => {
  assert.equal(DEFAULT_ROLLUP_PERIOD, "30d");
  // 03:00 UTC on 9 Dec is still 8 Dec in Chicago.
  const now = Date.parse("2026-12-09T03:00:00Z");
  assert.deepEqual(rollupPeriod("30d", TZ, now), period);
  assert.deepEqual(rollupPeriod("year", TZ, now), {
    from: "2026-01-01",
    to: "2026-12-08",
  });
  const key = scopeKey({
    record: "asset",
    id: "pump",
    siteId: "d02",
    personId: "p1",
    ...period,
  });
  assert.notEqual(
    key,
    scopeKey({
      record: "asset",
      id: "pump",
      siteId: "fw1",
      personId: "p1",
      ...period,
    }),
  );
  assert.notEqual(
    key,
    scopeKey({
      record: "asset",
      id: "pump",
      siteId: "d02",
      personId: "p2",
      ...period,
    }),
  );
});

test("rollupGroups includes stock part lines and rounds once on the sum", () => {
  const withStock: RollupOrder[] = [
    {
      order: { id: "wo-stock", code: "WO-1109", asset_id: "pump" },
      labour: { excludes_labour: false, lines: [] },
      other: [],
      stockParts: [
        {
          id: "st-1",
          kind: "parts",
          returned: false,
          name: "Seal Kit",
          quantity: 1.5,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "16.0040",
          recorded_at: "2026-12-07T14:00:00.000Z",
        },
        {
          id: "st-2",
          kind: "parts",
          returned: false,
          name: "Washer",
          quantity: 0.5,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "0.0040",
          recorded_at: "2026-12-07T15:00:00.000Z",
        },
      ],
    },
  ];
  const groups = rollupGroups({
    orders: withStock,
    period,
    timeZone: TZ,
    labourShown: true,
    selfId: "pump",
    scopeOf: () => "pump",
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.kind, "parts");
  assert.equal(groups[0]?.amount, "16.01");
  assert.equal(groups[0]?.lines.length, 2);

  // Two $0.0049 issues on separate orders in the same scope round once on the scope total.
  const splitOrders: RollupOrder[] = [
    {
      order: { id: "wo-a", code: "WO-A", asset_id: "pump" },
      labour: { excludes_labour: false, lines: [] },
      other: [],
      stockParts: [
        {
          id: "st-a",
          kind: "parts",
          returned: false,
          name: "Washer",
          quantity: 1,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "0.0049",
          recorded_at: "2026-12-07T14:00:00.000Z",
        },
      ],
    },
    {
      order: { id: "wo-b", code: "WO-B", asset_id: "pump" },
      labour: { excludes_labour: false, lines: [] },
      other: [],
      stockParts: [
        {
          id: "st-b",
          kind: "parts",
          returned: false,
          name: "Washer",
          quantity: 1,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "0.0049",
          recorded_at: "2026-12-07T15:00:00.000Z",
        },
      ],
    },
  ];
  const splitGroups = rollupGroups({
    orders: splitOrders,
    period,
    timeZone: TZ,
    labourShown: true,
    selfId: "pump",
    scopeOf: () => "pump",
  });
  assert.equal(scopeTotals(splitGroups, ["pump"]).get("pump"), "0.01");
});
