import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AssetCostGroup,
  type AssetRollupSnapshot,
  DEFAULT_COST_PERIOD,
  resolveCostPeriod,
} from "@hum/session";
import { costReadout, scopeKey } from "../src/cost/model.ts";
import {
  rollupGroupOf,
  rollupKindFilters,
  rollupView,
} from "../src/cost/rollup.ts";

const TZ = "America/Chicago";
const period = { from: "2026-01-01", to: "2026-12-08" };

const labourLine = (started_at: string, cost: string) => ({
  person_id: "p1",
  person_name: "Lena Okafor",
  started_at,
  ended_at: started_at,
  manual: false,
  ms: 3_600_000,
  time_id: `t-${started_at}`,
  cost_id: `c-${started_at}`,
  category: null,
  corrections: [],
  cost,
});

const otherLine = (id: string, recorded_at: string, amount: string) => ({
  id,
  cost_id: id,
  work_order_id: "wo-b",
  description: `Line ${id}`,
  amount,
  category: { key: "consumables", name: "Consumables" },
  receipt_media_id: null,
  recorded_at,
  made_offline: false,
  added_by: "p2",
  added_by_name: "Sam Kim",
  corrections: [],
});

// pump is the asset; motor is its child; seal sits under motor. As Hum
// sends them: newest group first, each group's lines newest first.
const groups: AssetCostGroup[] = [
  {
    key: "wo-b:other",
    kind: "other",
    at: "2026-12-06T15:00:00Z",
    scope: "motor",
    asset_id: "seal",
    work_order: { id: "wo-b", code: "WO-2" },
    amount: "12.00",
    hours_ms: null,
    lines: [
      otherLine("o3", "2026-12-06T15:00:00Z", "7.00"),
      otherLine("o2", "2026-12-05T15:00:00Z", "5.00"),
    ],
  },
  {
    key: "wo-a:other",
    kind: "other",
    at: "2026-12-04T15:00:00Z",
    scope: "pump",
    asset_id: "pump",
    work_order: { id: "wo-a", code: "WO-1" },
    amount: "12.50",
    hours_ms: null,
    lines: [otherLine("o1", "2026-12-04T15:00:00Z", "12.50")],
  },
  {
    key: "wo-a:labour",
    kind: "labour",
    at: "2026-12-02T15:00:00Z",
    scope: "pump",
    asset_id: "pump",
    work_order: { id: "wo-a", code: "WO-1" },
    amount: "120.00",
    hours_ms: 7_200_000,
    lines: [
      labourLine("2026-12-02T15:00:00Z", "40.00"),
      labourLine("2026-12-01T15:00:00Z", "80.00"),
    ],
  },
];

const kind = (amount: string, lines: number) => ({ amount, lines });
const snap = (labourShown = true): AssetRollupSnapshot => ({
  assetId: "pump",
  period,
  cost: {
    currency: "USD",
    ...period,
    labour: labourShown
      ? { ms: 7_200_000, lines: 2, amount: "120.00" }
      : { ms: 7_200_000, lines: 2 },
    parts: kind("0.00", 0),
    services: kind("0.00", 0),
    other: kind("24.50", 3),
    direct: kind("0.00", 0),
    total: labourShown ? "144.50" : "24.50",
    excludes_labour: !labourShown,
    work_orders: 2,
  },
  lines: {
    scopes: [
      { asset_id: "pump", total: "132.50" },
      { asset_id: "motor", total: "12.00" },
    ],
    groups,
    lines: 5,
    more: 0,
    next_cursor: null,
  },
  complete: true,
});

test("shows each group Hum sent with its lines newest first", () => {
  const [seal, , labour] = groups.map(rollupGroupOf);
  assert.deepEqual(
    [seal?.key, seal?.scope, seal?.assetId, seal?.amount, seal?.ms],
    ["wo-b:other", "motor", "seal", "12.00", null],
  );
  assert.deepEqual(
    seal?.lines.map((l) => [l.key, l.amount]),
    [
      ["o3", "7.00"],
      ["o2", "5.00"],
    ],
  );
  assert.equal(labour?.ms, 7_200_000);
  assert.deepEqual(
    labour?.lines.map((l) => l.amount),
    ["40.00", "80.00"],
  );
});

test("asset and kind filters work together; Show more pages groups", () => {
  const page = rollupView(snap(), { scope: null, kind: null }, 2, TZ);
  assert.equal(page.groups.length, 2);
  assert.equal(page.more, 1);
  assert.equal(page.lines, 5);
  const pumpOther = rollupView(
    snap(),
    { scope: "pump", kind: "other" },
    10,
    TZ,
  );
  assert.deepEqual(
    pumpOther.groups.map((g) => g.key),
    ["wo-a:other"],
  );
  assert.equal(
    rollupView(snap(), { scope: "fan", kind: null }, 10, TZ).empty,
    "asset",
  );
  assert.equal(
    rollupView(snap(), { scope: "motor", kind: "labour" }, 10, TZ).empty,
    "kind",
  );
});

test("chip totals ignore the filters, the asset first", () => {
  const view = rollupView(snap(), { scope: "motor", kind: "other" }, 10, TZ);
  assert.deepEqual(
    [...view.totals],
    [
      ["pump", "132.50"],
      ["motor", "12.00"],
    ],
  );
});

test("labour groups and the totals that counted them never show while the period hides labour (rule 7)", () => {
  const view = rollupView(snap(false), { scope: null, kind: null }, 10, TZ);
  assert.ok(view.groups.every((g) => g.kind === "other"));
  assert.deepEqual(
    [...view.totals],
    [
      ["pump", "12.50"],
      ["motor", "12.00"],
    ],
  );
});

test("the labour filter is offered only while labour money is visible", () => {
  const base = {
    currency: "USD",
    total: "10.00",
    excludes_labour: false,
    labour: { ms: 0, lines: 0, amount: "0.00" },
    parts: kind("0.00", 0),
    services: kind("0.00", 0),
    other: kind("10.00", 1),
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

test("opens on this year, as the web does, keyed by asset, site, person, period", () => {
  assert.equal(DEFAULT_COST_PERIOD, "year");
  // 03:00 UTC on 9 Dec is still 8 Dec in Chicago.
  const now = new Date("2026-12-09T03:00:00Z");
  assert.deepEqual(resolveCostPeriod(DEFAULT_COST_PERIOD, TZ, now), period);
  const key = scopeKey({
    record: "asset",
    id: "pump",
    siteId: "d02",
    personId: "p1",
    ...period,
  });
  for (const other of [
    { siteId: "fw1", personId: "p1" },
    { siteId: "d02", personId: "p2" },
  ])
    assert.notEqual(
      key,
      scopeKey({ record: "asset", id: "pump", ...other, ...period }),
    );
});
