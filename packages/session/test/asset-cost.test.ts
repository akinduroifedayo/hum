import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetCostLinesQuery,
  assetCostLines,
  costShareText,
  parseCostLinesQuery,
  ROLLUP_PAGE,
} from "../src/asset-cost.ts";
import type { LabourLine, WorkOrderLabour } from "../src/labour-cost.ts";
import type { OtherCostLine } from "../src/other-cost.ts";

// An asset's cost lines (#568; rule 6). Sample: Press P-1, its child Roller
// R-2, and the roller's Bearing B-3.

const ZONE = "America/Chicago";
const PERIOD = { from: "2026-01-01", to: "2026-12-08" };
const PRESS = "00000000-0000-4000-8000-0000000000a1";
const ROLLER = "00000000-0000-4000-8000-0000000000a2";
const BEARING = "00000000-0000-4000-8000-0000000000a3";
const W1 = "00000000-0000-4000-8000-0000000000f1";
const W2 = "00000000-0000-4000-8000-0000000000f2";
const ALL: AssetCostLinesQuery = { scope: null, kind: null, cursor: null };

function labourLine(over: Partial<LabourLine>): LabourLine {
  return {
    person_id: "p1",
    person_name: "Marco Velez",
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
    work_order_id: W1,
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

const ORDERS = [
  {
    id: W1,
    code: "WO-1",
    asset_id: PRESS,
    scope: PRESS,
    labour: labour([
      labourLine({ time_id: "t1" }),
      labourLine({
        time_id: "t2",
        started_at: "2026-11-03T14:00:00.000Z",
        ended_at: "2026-11-03T15:00:00.000Z",
        ms: 3_600_000,
        cost: "30.00",
      }),
      // A running timer isn't costed yet, so it isn't a line.
      labourLine({ time_id: null, ended_at: null }),
    ]),
    other: [otherLine({ id: "o1", recorded_at: "2026-12-01T15:00:00.000Z" })],
  },
  {
    id: W2,
    code: "WO-2",
    asset_id: BEARING,
    scope: ROLLER,
    labour: labour([]),
    other: [
      otherLine({
        id: "o2",
        work_order_id: W2,
        description: "Bearing 6205",
        amount: "12.345",
        recorded_at: "2026-12-05T15:00:00.000Z",
      }),
      otherLine({
        id: "o3",
        work_order_id: W2,
        description: "Grease",
        amount: "8.00",
        recorded_at: "2026-12-06T15:00:00.000Z",
      }),
      // 31 December at the site: before the period.
      otherLine({
        id: "o4",
        work_order_id: W2,
        amount: "999.00",
        recorded_at: "2026-01-01T03:00:00.000Z",
      }),
    ],
  },
];

function read(
  query: Partial<AssetCostLinesQuery> = {},
  cost = true,
  workOrders = ORDERS,
) {
  return assetCostLines({
    timeZone: ZONE,
    ...PERIOD,
    access: { cost },
    scopes: [PRESS, ROLLER],
    workOrders,
    query: { ...ALL, ...query },
  });
}

describe("asset cost lines", () => {
  it("groups a work order's lines by kind, newest group first", () => {
    const { groups, lines, more, next_cursor } = read();
    assert.deepEqual(
      groups.map((g) => [g.key, g.scope, g.asset_id, g.amount, g.lines.length]),
      [
        [`${W1}:labour`, PRESS, PRESS, "105.00", 2],
        [`${W2}:other`, ROLLER, BEARING, "20.34", 2],
        [`${W1}:other`, PRESS, PRESS, "40.00", 1],
      ],
    );
    const [first, second] = groups;
    assert.ok(first?.kind === "labour" && second?.kind === "other");
    assert.equal(first.hours_ms, 12_600_000);
    assert.equal(second.hours_ms, null);
    assert.deepEqual(
      first.lines.map((l) => l.started_at),
      ["2026-12-07T14:00:00.000Z", "2026-11-03T14:00:00.000Z"],
    );
    assert.deepEqual(first.work_order, { id: W1, code: "WO-1" });
    assert.equal(lines, 5);
    assert.equal(more, 0);
    assert.equal(next_cursor, null);
  });

  it("totals each asset in scope over every kind, whatever the filters", () => {
    const totals = [
      ["145.00", "20.34"],
      ["145.00", "20.34"],
      ["145.00", "20.34"],
    ];
    assert.deepEqual(
      [
        read(),
        read({ kind: "other" }),
        read({ scope: ROLLER, kind: "labour" }),
      ].map((r) => r.scopes.map((s) => s.total)),
      totals,
    );
    assert.deepEqual(
      read().scopes.map((s) => s.asset_id),
      [PRESS, ROLLER],
    );
  });

  it("leaves labour lines and money out without labour access", () => {
    const hidden = read({}, false);
    assert.deepEqual(
      hidden.groups.map((g) => g.key),
      [`${W2}:other`, `${W1}:other`],
    );
    assert.equal(hidden.scopes[0]?.total, "40.00");
    assert.equal(read({ kind: "labour" }, false).groups.length, 0);
    const excluded = read({}, true, [
      { ...ORDERS[0], labour: labour([labourLine({})], true), other: [] },
    ] as typeof ORDERS);
    assert.deepEqual(excluded.groups, []);
  });

  it("combines the asset and kind filters", () => {
    const keys = (q: Partial<AssetCostLinesQuery>) =>
      read(q).groups.map((g) => g.key);
    assert.deepEqual(keys({ scope: PRESS }), [`${W1}:labour`, `${W1}:other`]);
    assert.deepEqual(keys({ scope: PRESS, kind: "other" }), [`${W1}:other`]);
    assert.deepEqual(keys({ scope: ROLLER, kind: "other" }), [`${W2}:other`]);
    assert.equal(read({ kind: "other" }).lines, 3);
    assert.deepEqual(keys({ kind: "parts" }), []);
  });
});

describe("asset cost lines paging", () => {
  const id = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  // 25 groups on one day: the cursor holds the place where instants tie.
  const many = Array.from({ length: 13 }, (_, n) => ({
    id: id(n),
    code: `WO-${100 + n}`,
    asset_id: n % 2 ? ROLLER : PRESS,
    scope: n % 2 ? ROLLER : PRESS,
    labour: labour(
      n === 12
        ? []
        : [labourLine({ started_at: `2026-06-0${1 + (n % 3)}T15:00:00.000Z` })],
    ),
    other: [
      otherLine({ id: `x${n}`, recorded_at: "2026-06-01T15:00:00.000Z" }),
    ],
  }));

  function pages(query: Partial<AssetCostLinesQuery>) {
    const seen: string[][] = [];
    const left: number[] = [];
    let cursor: string | null = null;
    do {
      const page = read({ ...query, cursor }, true, many);
      seen.push(page.groups.map((g) => g.key));
      left.push(page.more);
      cursor = page.next_cursor;
    } while (cursor !== null && seen.length < 10);
    return { seen, left };
  }

  it("pages ten at a time to the end, in the order of the whole", () => {
    const { seen, left } = pages({});
    assert.deepEqual(
      seen.map((p) => p.length),
      [ROLLUP_PAGE, ROLLUP_PAGE, 5],
    );
    assert.deepEqual(left, [15, 5, 0]);
    const whole = assetCostLines({
      timeZone: ZONE,
      ...PERIOD,
      access: { cost: true },
      scopes: [PRESS, ROLLER],
      workOrders: many,
      query: ALL,
    });
    assert.equal(whole.lines, 25);
    const flat = seen.flat();
    assert.equal(new Set(flat).size, 25);
    const instants = flat.map((key) => {
      const group = many.find((o) => key.startsWith(o.id));
      assert.ok(group);
      return key.endsWith(":labour")
        ? group.labour.lines[0]?.started_at
        : group.other[0]?.recorded_at;
    });
    assert.deepEqual(instants, [...instants].sort().reverse());
  });

  it("pages within the filtered set", () => {
    assert.deepEqual(
      pages({ kind: "labour" }).seen.map((p) => p.length),
      [10, 2],
    );
    assert.deepEqual(
      pages({ scope: PRESS }).seen.map((p) => p.length),
      [10, 3],
    );
    assert.deepEqual(pages({ scope: ROLLER, kind: "other" }).left, [0]);
  });
});

describe("asset cost lines query", () => {
  it("reads a scope, a kind and a cursor, or refuses", () => {
    assert.deepEqual(parseCostLinesQuery({}), ALL);
    assert.deepEqual(
      parseCostLinesQuery({
        scope: PRESS.toUpperCase(),
        kind: "other",
        cursor: `1780326000000~${W1}:labour`,
      }),
      {
        scope: PRESS,
        kind: "other",
        cursor: `1780326000000~${W1}:labour`,
      },
    );
    assert.equal(parseCostLinesQuery({ scope: "press" }), null);
    assert.equal(parseCostLinesQuery({ kind: "fuel" }), null);
    assert.equal(parseCostLinesQuery({ cursor: "10" }), null);
    assert.equal(parseCostLinesQuery({ cursor: `x~${W1}:parts` }), null);
    assert.deepEqual(
      parseCostLinesQuery({ cursor: `1780326000000~direct:${PRESS}:parts` }),
      {
        scope: null,
        kind: null,
        cursor: `1780326000000~direct:${PRESS}:parts`,
      },
    );
    assert.deepEqual(
      parseCostLinesQuery({
        cursor: `1780326000000~checkpoint:${W1}:${ROLLER}:parts`,
      }),
      {
        scope: null,
        kind: null,
        cursor: `1780326000000~checkpoint:${W1}:${ROLLER}:parts`,
      },
    );
  });

  it("includes stock parts, checkpoint parts and direct charges in scope totals", () => {
    const result = assetCostLines({
      timeZone: ZONE,
      ...PERIOD,
      access: { cost: true },
      scopes: [PRESS, ROLLER],
      workOrders: [
        {
          id: W1,
          code: "WO-1",
          asset_id: PRESS,
          scope: PRESS,
          labour: {
            currency: "USD",
            lines: [],
            total_ms: 0,
            total_cost: "0.00",
            excludes_labour: false,
          },
          other: [],
          stockParts: [
            {
              id: "st-1",
              kind: "parts",
              returned: false,
              name: "Seal Kit",
              quantity: 2,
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
        {
          id: W2,
          code: "WO-ROUTE",
          asset_id: BEARING,
          scope: ROLLER,
          checkpoint: true,
          labour: {
            currency: "USD",
            lines: [],
            total_ms: 0,
            total_cost: "0.00",
            excludes_labour: false,
          },
          other: [],
          stockParts: [
            {
              id: "cp-1",
              kind: "parts",
              returned: false,
              name: "Grease",
              quantity: 1.5,
              unit: "kg",
              issuer: "Dana Reyes",
              amount: "12.0000",
              recorded_at: "2026-12-07T16:00:00.000Z",
            },
          ],
        },
      ],
      directParts: [
        {
          asset_id: PRESS,
          scope: PRESS,
          lines: [
            {
              id: "dir-1",
              kind: "parts",
              returned: true,
              name: "Seal Kit",
              quantity: 1,
              unit: "each",
              issuer: "Dana Reyes",
              amount: "-8.0000",
              recorded_at: "2026-12-07T17:00:00.000Z",
            },
          ],
        },
      ],
      query: ALL,
    });
    assert.deepEqual(result.scopes, [
      { asset_id: PRESS, total: "8.01" },
      { asset_id: ROLLER, total: "12.00" },
    ]);
    assert.deepEqual(
      result.groups.map((g) => [g.key, g.work_order, g.amount]),
      [
        [`direct:${PRESS}:parts`, null, "-8.00"],
        [
          `checkpoint:${W2}:${ROLLER}:parts`,
          { id: W2, code: "WO-ROUTE" },
          "12.00",
        ],
        [`${W1}:parts`, { id: W1, code: "WO-1" }, "16.01"],
      ],
    );
  });

  it("rounds parts once before adding other kinds so half-cent returns match costInPeriod", () => {
    const result = assetCostLines({
      timeZone: ZONE,
      ...PERIOD,
      access: { cost: true },
      scopes: [PRESS],
      workOrders: [
        {
          id: W1,
          code: "WO-1",
          asset_id: PRESS,
          scope: PRESS,
          labour: {
            currency: "USD",
            lines: [],
            total_ms: 0,
            total_cost: "0.00",
            excludes_labour: false,
          },
          other: [
            otherLine({
              id: "o-half",
              work_order_id: W1,
              amount: "0.01",
              recorded_at: "2026-12-07T14:00:00.000Z",
            }),
          ],
          stockParts: [
            {
              id: "st-half",
              kind: "parts",
              returned: true,
              name: "Washer",
              quantity: 1,
              unit: "each",
              issuer: "Dana Reyes",
              amount: "-0.0050",
              recorded_at: "2026-12-07T15:00:00.000Z",
            },
          ],
        },
      ],
      query: ALL,
    });
    assert.deepEqual(result.scopes, [{ asset_id: PRESS, total: "0.00" }]);
  });
});

describe("visible cost contributions", () => {
  it("labels mixed spending, omitting zero, absent and lone categories", () => {
    const mixed = [
      { kind: "parts", share: 0.875 },
      { kind: "labour", share: 0.125 },
      { kind: "other", share: 0 },
    ] as const;
    assert.equal(
      costShareText(mixed, "labour"),
      (0.125).toLocaleString(undefined, {
        style: "percent",
        maximumFractionDigits: 1,
      }),
    );
    assert.equal(costShareText(mixed, "other"), null);
    assert.equal(costShareText(mixed, "services"), null);
    assert.equal(costShareText([{ kind: "parts", share: 1 }], "parts"), null);
    assert.equal(costShareText([], "labour"), null);
  });
  it("doesn't round a small nonzero share to zero", () => {
    const mixed = [
      { kind: "parts", share: 0.0003 },
      { kind: "other", share: 0.9997 },
    ] as const;
    assert.equal(costShareText(mixed, "parts"), "<0.1%");
    assert.equal(costShareText(mixed, "other"), ">99.9%");
  });
});
