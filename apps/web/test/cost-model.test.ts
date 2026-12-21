import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CostKindId,
  type CostSummary,
  costLedger,
  type LabourLine,
  type OtherCostLine,
  projectCostReadout,
  projectWorkOrderCost,
  type WorkOrderCostSnapshot,
  type WorkOrderDetail,
  type WorkOrderLabour,
} from "@hum/session";
import {
  correctedFrom,
  formatMoney,
  costReadout as formatReadout,
  heldRefreshKey,
  ledgerLine,
  ledgerView,
  timeCategoryText,
  toggledKind,
} from "../src/cost-model.ts";
import type { WorkOrdersFailure } from "../src/work-orders-api.ts";
import { costRefreshKey, type DetailState } from "../src/work-orders-model.ts";

const ZONE = "America/Chicago";

const manager: CostSummary = {
  currency: "USD",
  labour: { ms: 9_000_000, lines: 2, amount: "600.00" },
  parts: { amount: "0.00", lines: 0 },
  services: { amount: "0.00", lines: 0 },
  other: { amount: "200.00", lines: 1 },
  total: "800.00",
  excludes_labour: false,
};

const supervisor: CostSummary = {
  ...manager,
  labour: { ms: 9_000_000, lines: 2 },
  total: "200.00",
  excludes_labour: true,
};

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
    category: { key: "normal", name: "Normal", multiplier: "1" },
    corrections: [],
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
    amount: "200",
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

function labour(lines: LabourLine[]): WorkOrderLabour {
  return {
    currency: "USD",
    lines,
    total_ms: lines.reduce((sum, l) => sum + l.ms, 0),
    excludes_labour: false,
  };
}

function snapshot(
  labourLines: LabourLine[],
  other: OtherCostLine[],
  cost: CostSummary = manager,
): WorkOrderCostSnapshot {
  return {
    cost,
    labour: labour(labourLines),
    other: {
      currency: "USD",
      lines: other,
      categories: [],
      may: { add: false, correct: false },
    },
  };
}

const costReadout = (summary: CostSummary) =>
  formatReadout(projectCostReadout(summary));
const viewOf = (snap: WorkOrderCostSnapshot, kind: CostKindId | null) =>
  ledgerView(projectWorkOrderCost(snap, { kind }, ZONE), ZONE);
const ledgerLines = (labourLines: LabourLine[], other: OtherCostLine[]) =>
  costLedger({ labour: labourLines, other }).map(ledgerLine);

describe("formatMoney", () => {
  it("groups thousands and keeps two places", () => {
    assert.equal(formatMoney("1284.5"), "1,284.50");
    assert.equal(formatMoney("0"), "0.00");
    assert.equal(formatMoney("1234567.891"), "1,234,567.89");
    assert.equal(formatMoney("-40.00"), "-40.00");
    assert.equal(formatMoney("007.10"), "7.10");
  });

  it("rounds a third place half up on the decimal text", () => {
    assert.equal(formatMoney("12.345"), "12.35");
    assert.equal(formatMoney("12.344"), "12.34");
    assert.equal(formatMoney("12.3449"), "12.34");
    assert.equal(formatMoney("0.005"), "0.01");
    assert.equal(formatMoney("999.995"), "1,000.00");
    assert.equal(
      formatMoney("9007199254740993.995"),
      "9,007,199,254,740,994.00",
    );
  });

  it("rounds a negative away from zero and never shows minus zero", () => {
    assert.equal(formatMoney("-12.345"), "-12.35");
    assert.equal(formatMoney("-0.004"), "0.00");
    assert.equal(formatMoney("-0.00"), "0.00");
  });
});

describe("cost readout", () => {
  it("puts the total first and gives every kind a tile", () => {
    const readout = costReadout(manager);
    assert.equal(readout.currency, "USD");
    assert.equal(readout.total, "800.00");
    assert.equal(readout.excludesLabour, false);
    assert.deepEqual(
      readout.tiles.map((t) => [t.kind, t.name, t.amount, t.detail, t.filters]),
      [
        ["labour", "Labour", "600.00", "2 h 30 min", true],
        ["parts", "Parts", "0.00", "0 lines", true],
        ["services", "Services", "0.00", "0 lines", true],
        ["other", "Other", "200.00", "1 line", true],
      ],
    );
  });

  it("shares the bar among the kinds with money, in order", () => {
    assert.deepEqual(costReadout(manager).bar, [
      { kind: "labour", share: 0.75 },
      { kind: "other", share: 0.25 },
    ]);
  });

  it("draws no bar while nothing has cost anything", () => {
    const empty: CostSummary = {
      ...manager,
      labour: { ms: 0, lines: 0, amount: "0.00" },
      other: { amount: "0.00", lines: 0 },
      total: "0.00",
    };
    assert.deepEqual(costReadout(empty).bar, []);
  });

  it("leaves labour out without labour access (rule 7)", () => {
    const readout = costReadout(supervisor);
    assert.equal(readout.excludesLabour, true);
    assert.equal(readout.total, "200.00");
    const tile = readout.tiles[0];
    assert.equal(tile?.kind, "labour");
    assert.equal(tile?.amount, null);
    assert.equal(tile?.detail, "2 h 30 min");
    assert.equal(tile?.filters, false);
    assert.deepEqual(readout.bar, [{ kind: "other", share: 1 }]);
  });

  it("treats a missing labour amount as hidden whatever the flag says", () => {
    const readout = costReadout({ ...supervisor, excludes_labour: false });
    assert.equal(readout.excludesLabour, true);
    assert.equal(readout.tiles[0]?.amount, null);
  });
});

describe("cost ledger", () => {
  it("lists every line oldest first under day headers in the site's zone", () => {
    const { days } = viewOf(
      snapshot(
        [
          labourLine({ time_id: "t2", started_at: "2026-12-08T15:00:00.000Z" }),
          labourLine({}),
        ],
        [
          otherLine({}),
          // 03:00Z on the 8th is still the 7th in Chicago.
          otherLine({ id: "o2", recorded_at: "2026-12-08T03:00:00.000Z" }),
        ],
      ),
      null,
    );
    assert.deepEqual(
      days.map((d) => [d.day, d.label, d.lines.map((l) => l.key)]),
      [
        ["2026-12-07", "Mon 7 Dec", ["t1", "o1", "o2"]],
        ["2026-12-08", "Tue 8 Dec", ["t2"]],
      ],
    );
  });

  it("shows labour's person, category and hours, and other cost's category and receipt", () => {
    const [time, spend] = ledgerLines(
      [
        labourLine({
          category: { key: "overtime", name: "Overtime", multiplier: "1.5" },
          cost: "112.5",
        }),
      ],
      [otherLine({ receipt_media_id: "m1" })],
    );
    assert.deepEqual(time, {
      kind: "labour",
      key: "t1",
      at: "2026-12-07T14:00:00.000Z",
      person: "Marco Vélez",
      category: "Overtime × 1.5",
      categoryKey: "overtime",
      hours: "2 h 30 min",
      running: false,
      amount: "112.50",
      noRate: false,
      corrections: [],
    });
    assert.deepEqual(spend, {
      kind: "other",
      key: "o1",
      at: "2026-12-07T15:00:00.000Z",
      description: "Scissor lift, half day",
      category: "Equipment hire",
      receipt: true,
      amount: "200.00",
    });
  });

  it("carries the Admin's No rate flag and leaves a running timer uncosted", () => {
    const [noRate, running] = ledgerLines(
      [
        labourLine({ cost: "0.00", no_rate: true }),
        labourLine({
          time_id: null,
          started_at: "2026-12-07T17:00:00.000Z",
          ended_at: null,
          ms: 0,
          category: null,
          cost: null,
        }),
      ],
      [],
    );
    assert.equal(noRate?.kind === "labour" && noRate.noRate, true);
    assert.equal(running?.kind === "labour" && running.running, true);
    assert.equal(running?.kind === "labour" ? running.amount : "", null);
    assert.equal(
      running?.kind === "labour" ? running.hours : "",
      "Timer running",
    );
    assert.equal(running?.key, "p1@2026-12-07T17:00:00.000Z");
  });
});

describe("cost filter", () => {
  const snap = snapshot(
    [
      labourLine({}),
      labourLine({ time_id: "t2", started_at: "2026-12-08T15:00:00.000Z" }),
    ],
    [otherLine({})],
  );

  it("selects one kind at a time and clears on the same tile", () => {
    assert.equal(toggledKind(null, "labour"), "labour");
    assert.equal(toggledKind("labour", "other"), "other");
    assert.equal(toggledKind("other", "other"), null);
  });

  it("filters the lines and names the chip with the count", () => {
    const view = viewOf(snap, "labour");
    assert.equal(view.chip, "Labour · 2 lines");
    assert.equal(view.empty, null);
    assert.deepEqual(
      view.days.flatMap((d) => d.lines.map((l) => l.key)),
      ["t1", "t2"],
    );
    assert.equal(viewOf(snap, "other").chip, "Other · 1 line");
  });

  it("keeps an empty filter and says which kind has no lines", () => {
    const view = viewOf(snap, "parts");
    assert.deepEqual(view.days, []);
    assert.equal(view.chip, "Parts · 0 lines");
    assert.equal(view.empty, "No parts lines");
  });

  it("says No cost yet when there is nothing at all", () => {
    const view = viewOf(snapshot([], []), null);
    assert.equal(view.chip, null);
    assert.equal(view.empty, "No cost yet");
  });

  it("drops a labour filter once labour is hidden, never showing its lines", () => {
    assert.equal(viewOf(snap, "labour").chip, "Labour · 2 lines");
    const hidden = viewOf({ ...snap, cost: supervisor }, "labour");
    assert.equal(hidden.chip, null);
    assert.deepEqual(
      hidden.days.flatMap((d) => d.lines.map((l) => l.kind)),
      ["other"],
    );
  });
});

describe("cost refresh", () => {
  const loaded = (version: number, time: number): DetailState => ({
    kind: "loaded",
    at: "2026-12-07T15:00:00.000Z",
    detail: {
      work_order: { version },
      time: Array.from({ length: time }, () => ({})),
    } as unknown as WorkOrderDetail,
  });
  /** The keys a Cost section reads with, given the detail states in order. */
  const reads = (states: (DetailState | undefined)[]) => {
    let held: string | null = null;
    const out: string[] = [];
    for (const state of states) {
      const next = heldRefreshKey(held, costRefreshKey(state));
      if (next !== held && next !== null) out.push(next);
      held = next;
    }
    return out;
  };

  it("reads once while a work order's detail loads", () => {
    assert.deepEqual(reads([undefined, { kind: "loading" }, loaded(4, 2)]), [
      "4:2",
    ]);
  });

  it("skips a reload that changes nothing and reads a real change", () => {
    const stale: DetailState = {
      ...(loaded(4, 2) as Extract<DetailState, { kind: "loaded" }>),
      kind: "stale",
      failure: { error: "offline" } as unknown as WorkOrdersFailure,
    };
    assert.deepEqual(
      reads([
        { kind: "loading" },
        loaded(4, 2),
        stale,
        { kind: "loading" },
        loaded(4, 2),
        loaded(4, 3),
        loaded(5, 3),
      ]),
      ["4:2", "4:3", "5:3"],
    );
  });
});

describe("time category text", () => {
  it("writes the multiplier the way Time does, only when it isn't ×1", () => {
    assert.equal(
      timeCategoryText({ name: "Overtime", multiplier: "1.50" }),
      "Overtime × 1.5",
    );
    assert.equal(
      timeCategoryText({ name: "Calibration", multiplier: "1.25" }),
      "Calibration × 1.25",
    );
    assert.equal(
      timeCategoryText({ name: "Travel", multiplier: "1" }),
      "Travel",
    );
    assert.equal(
      timeCategoryText({ name: "Normal", multiplier: "1.00" }),
      "Normal",
    );
  });
});

describe("corrected from", () => {
  const change = {
    id: "c1",
    from_category: "Overtime",
    to_category: "Normal",
    reason: "Booked wrong",
    by_name: "Sam Okafor",
    at: "2026-12-07T17:00:00.000Z",
  };

  it("names the original with its multiplier and cost for a labour reader", () => {
    assert.deepEqual(
      correctedFrom({
        ...change,
        from_multiplier: "1.50",
        from_cost: "1234.5",
      }),
      { category: "Overtime × 1.5", amount: "1,234.50" },
    );
  });

  it("keeps the multiplier but no amount when the original had no rate", () => {
    assert.deepEqual(
      correctedFrom({ ...change, from_multiplier: "1.50", from_cost: null }),
      { category: "Overtime × 1.5", amount: null },
    );
  });

  it("shows only the original's name without labour access", () => {
    assert.deepEqual(correctedFrom(change), {
      category: "Overtime",
      amount: null,
    });
    assert.deepEqual(correctedFrom({ ...change, from_category: null }), {
      category: null,
      amount: null,
    });
  });
});
