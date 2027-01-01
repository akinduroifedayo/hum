import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, componentId, type FailedComponent } from "@hum/session";
import {
  type DatedBreakdown,
  findRepeats,
  REPEAT_LOOKBACK_DAYS,
} from "../src/repeat-breakdown-rules.ts";

// Invented sample: a seal leak, then a casing leak, on Pump P-204.

const SEAL: FailedComponent = { kind: "entry", key: "seal", text: "Seal" };
const CASING: FailedComponent = {
  kind: "asset",
  asset_id: "5b0f4c1e-0000-4000-8000-000000000001",
  text: "Pump casing",
};
const LEAK = { key: "leaking", text: "Leaking" };
const FRIDAY = "2026-08-07";
const MONDAY = "2026-08-10";

const job = (
  id: string,
  day: string,
  given: Partial<DatedBreakdown> = {},
): DatedBreakdown => ({
  id,
  code: `WO-${id}`,
  day,
  asset: { id: "pump", code: "P-204", name: "Pump P-204" },
  problem: LEAK,
  component: null,
  cause: null,
  timed: true,
  ...given,
});

const monday = { from: MONDAY, to: MONDAY };
const wide = { from: "2026-01-01", to: "2026-12-31" };

/** Each repeat with its earlier jobs, and the totals. */
const brief = (...ask: Parameters<typeof findRepeats>) => {
  const { totals, repeats } = findRepeats(...ask);
  return {
    ...totals,
    found: repeats.map((r) => [r.id, r.earlier.map((e) => e.id)]),
  };
};

describe("repeat breakdown rules (#1699)", () => {
  const friday = job("fri", FRIDAY, { component: SEAL });
  const casing = job("mon", MONDAY, { component: CASING });

  /** A job as it is answered. */
  const shown = ({ timed: _, ...job }: DatedBreakdown) => job;

  it("warns once for Monday alone, with both components and Friday out of the totals", () => {
    assert.deepEqual(findRepeats([friday, casing], monday, null), {
      totals: { breakdowns: 1, repeats: 1 },
      repeats: [
        {
          ...shown(casing),
          earlier: [
            {
              ...shown(friday),
              outside_period: true,
              outside_component: false,
            },
          ],
        },
      ],
    });
  });

  it("labels a match outside the component filter, the period, or both", () => {
    const labels = (period: typeof monday) =>
      findRepeats(
        [friday, casing],
        period,
        componentId(CASING),
      ).repeats[0]?.earlier.map((e) => [e.outside_period, e.outside_component]);
    assert.deepEqual(labels(monday), [[true, true]]);
    assert.deepEqual(labels(wide), [[false, true]]);
    assert.deepEqual(brief([friday, casing], wide, componentId(CASING)), {
      breakdowns: 1,
      repeats: 1,
      found: [["mon", ["fri"]]],
    });
    // The seal leak came first, so on its own it repeats nothing.
    assert.deepEqual(brief([friday, casing], wide, componentId(SEAL)), {
      breakdowns: 1,
      repeats: 0,
      found: [],
    });
  });

  it("filters by which component it is, never its name", () => {
    const renamed = job("mon", MONDAY, {
      component: { ...SEAL, text: "Shaft seal" },
    });
    const sameName = job("other", MONDAY, {
      component: { kind: "entry", key: "seal-2", text: "Seal" },
    });
    assert.deepEqual(
      brief([friday, renamed, sameName], monday, componentId(SEAL)),
      {
        breakdowns: 1,
        repeats: 1,
        found: [["mon", ["fri"]]],
      },
    );
  });

  it("keeps no component and an unknown cause apart", () => {
    const unknown = { key: "unknown", text: "Cause unknown" };
    const first = job("a", FRIDAY, { cause: unknown });
    const second = job("b", MONDAY, { component: SEAL });
    const [repeat] = findRepeats([first, second], monday, null).repeats;
    assert.deepEqual([repeat?.component, repeat?.cause], [SEAL, null]);
    assert.deepEqual(
      repeat?.earlier.map((e) => [e.component, e.cause]),
      [[null, unknown]],
    );
  });

  it("looks back 30 days, the 30th included", () => {
    assert.equal(REPEAT_LOOKBACK_DAYS, 30);
    for (const [days, repeats] of [
      [0, 1],
      [29, 1],
      [30, 1],
      [31, 0],
    ] as const)
      assert.equal(
        brief([job("a", addDays(MONDAY, -days)), casing], monday, null).repeats,
        repeats,
        `${days} days`,
      );
  });

  it("matches two on one day only when both have a time", () => {
    for (const [first, second, repeats] of [
      [true, true, 1],
      [false, true, 0],
      [true, false, 0],
      [false, false, 0],
    ] as const)
      assert.equal(
        brief(
          [
            job("a", MONDAY, { timed: first }),
            job("b", MONDAY, { timed: second }),
          ],
          monday,
          null,
        ).repeats,
        repeats,
      );
    const friday = job("a", FRIDAY, { timed: false });
    assert.equal(
      brief([friday, job("b", MONDAY, { timed: false })], monday, null).repeats,
      1,
    );
  });

  it("never matches Other, a missing problem, another problem or machine, or no machine", () => {
    const other = { key: "other", text: "Seal leak" };
    const elsewhere = { id: "twin", code: "P-205", name: "Pump P-205" };
    for (const [was, now] of [
      [{ problem: other }, { problem: other }],
      [{ problem: null }, { problem: null }],
      [{ problem: null }, {}],
      [{ problem: { key: "noise", text: "Leaking" } }, {}],
      [{ asset: elsewhere }, {}],
      [{ asset: null }, { asset: null }],
    ] satisfies [Partial<DatedBreakdown>, Partial<DatedBreakdown>][])
      assert.deepEqual(
        brief([job("a", FRIDAY, was), job("b", MONDAY, now)], wide, null),
        { breakdowns: 2, repeats: 0, found: [] },
      );
  });

  it("looks back from each of three in a row and counts each job once", () => {
    const row = [
      job("a", "2026-08-01"),
      job("b", "2026-08-20"),
      job("c", "2026-09-05"),
    ];
    assert.deepEqual(brief(row, wide, null), {
      breakdowns: 3,
      repeats: 2,
      found: [
        ["c", ["b"]],
        ["b", ["a"]],
      ],
    });
    const close = [job("a", "2026-08-01"), job("b", FRIDAY), job("c", MONDAY)];
    assert.deepEqual(brief(close, wide, null), {
      breakdowns: 3,
      repeats: 2,
      found: [
        ["c", ["b", "a"]],
        ["b", ["a"]],
      ],
    });
  });
});
