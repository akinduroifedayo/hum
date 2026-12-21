import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssetCostGroup } from "../src/asset-cost.ts";
import {
  type AssetRollupSnapshot,
  appendRollupPage,
  type CostRequest,
  type CostResponse,
  costLedger,
  createCostClient,
  DEFAULT_COST_PERIOD,
  parseAssetCostLines,
  parseOtherCosts,
  parsePeriodCost,
  parseWorkOrderCost,
  parseWorkOrderLabour,
  projectAssetRollup,
  projectCostReadout,
  projectWorkOrderCost,
  resolveCostPeriod,
  settleByScope,
  type WorkOrderCostSnapshot,
} from "../src/client-cost.ts";

// The client cost module (#416, #568; Labour and other cost rules 5 to 8).
// Sample: WO-1039 Realign conveyor drive on Line 2 Conveyor, Marco Vélez
// and Sam Kim.

const ORDER = "00000000-0000-4000-8000-000000000416";
const ASSET = "00000000-0000-4000-8000-0000000000e1";
const CHILD = "00000000-0000-4000-8000-0000000000e2";
const TZ = "America/Chicago";
const PERIOD = { from: "2026-01-01", to: "2026-12-08" };

const managerCost = {
  currency: "USD",
  labour: { ms: 9_000_000, lines: 2, amount: "112.50" },
  parts: { amount: "0.00", lines: 0 },
  services: { amount: "0.00", lines: 0 },
  other: { amount: "40.00", lines: 1 },
  total: "152.50",
  excludes_labour: false,
};

const viewerCost = {
  currency: "USD",
  labour: { ms: 9_000_000, lines: 2 },
  parts: { amount: "0.00", lines: 0 },
  services: { amount: "0.00", lines: 0 },
  other: { amount: "40.00", lines: 1 },
  total: "40.00",
  excludes_labour: true,
};

const labourLine = {
  person_id: "00000000-0000-4000-8000-000000000001",
  person_name: "Marco Vélez",
  started_at: "2026-12-07T14:00:00.000Z",
  ended_at: "2026-12-07T16:30:00.000Z",
  manual: false,
  ms: 9_000_000,
  time_id: "00000000-0000-4000-8000-0000000000a1",
  cost_id: "00000000-0000-4000-8000-0000000000b1",
  category: { key: "overtime", name: "Overtime", multiplier: "1.5" },
  corrections: [],
  rate: "30.00",
  cost: "112.50",
  no_rate: false,
};

const otherLine = {
  id: "00000000-0000-4000-8000-0000000000c1",
  cost_id: "00000000-0000-4000-8000-0000000000c1",
  work_order_id: ORDER,
  description: "Scissor lift, half day",
  amount: "40.00",
  category: { key: "equipment_hire", name: "Equipment hire" },
  receipt_media_id: null,
  recorded_at: "2026-12-07T15:00:00.000Z",
  made_offline: false,
  added_by: "00000000-0000-4000-8000-000000000002",
  added_by_name: "Sam Kim",
  corrections: [],
};

const labourBody = (shown: boolean) => ({
  currency: "USD",
  lines: [labourLine],
  total_ms: 9_000_000,
  ...(shown ? { total_cost: "112.50" } : {}),
  excludes_labour: !shown,
});
const otherBody = {
  currency: "USD",
  lines: [otherLine],
  categories: [],
  may: { add: true, correct: false },
};
const periodOf = (cost: object) => ({
  ...cost,
  from: PERIOD.from,
  to: PERIOD.to,
  direct: { amount: "0.00", lines: 0 },
  work_orders: 1,
});

/** An in-memory Hum: answers by path, and remembers what was asked. */
function memory(answers: Record<string, CostResponse>) {
  const sent: CostRequest[] = [];
  const client = createCostClient({
    request: async (request) => {
      sent.push(request);
      return (
        answers[request.path] ?? {
          kind: "refused",
          status: 404,
          body: { error: "not_found" },
        }
      );
    },
  });
  return { client, sent };
}
const ok = (body: unknown): CostResponse => ({ kind: "ok", status: 200, body });

describe("parsing", () => {
  it("reads a work order's cost with labour for a Manager", () => {
    assert.deepEqual(parseWorkOrderCost(managerCost), managerCost);
  });

  it("keeps labour money out when the server leaves labour out", () => {
    assert.deepEqual(parseWorkOrderCost(viewerCost), viewerCost);
    // A stray amount beside excludes_labour never reaches the screen (rule 7).
    const leaked = parseWorkOrderCost({
      ...viewerCost,
      labour: { ...viewerCost.labour, amount: "112.50" },
    });
    assert.equal(leaked?.labour.amount, undefined);
    assert.equal(leaked?.excludes_labour, true);
    // No amount at all means excluded even if the flag says otherwise.
    const missing = parseWorkOrderCost({
      ...viewerCost,
      excludes_labour: false,
    });
    assert.equal(missing?.excludes_labour, true);
  });

  it("refuses a cost answer that doesn't read", () => {
    for (const broken of [
      null,
      { ...managerCost, total: 152.5 },
      { ...managerCost, total: "1e3" },
      { ...managerCost, parts: null },
      { ...managerCost, excludes_labour: undefined },
    ])
      assert.equal(parseWorkOrderCost(broken), null, JSON.stringify(broken));
  });

  it("reads an asset's period cost, and refuses one without its period", () => {
    assert.deepEqual(
      parsePeriodCost(periodOf(managerCost)),
      periodOf(managerCost),
    );
    assert.equal(parsePeriodCost(managerCost), null);
    assert.equal(
      parsePeriodCost({ ...periodOf(managerCost), from: "1 January" }),
      null,
    );
    const viewer = parsePeriodCost(
      periodOf({
        ...viewerCost,
        labour: { ...viewerCost.labour, amount: "1.00" },
      }),
    );
    assert.equal(viewer?.labour.amount, undefined);
  });

  it("reads labour lines, with money only where labour is shown", () => {
    const shown = parseWorkOrderLabour(labourBody(true));
    assert.equal(shown?.lines[0]?.cost, "112.50");
    assert.equal(shown?.lines[0]?.rate, "30.00");
    assert.equal(shown?.total_cost, "112.50");
    const hidden = parseWorkOrderLabour(labourBody(false));
    assert.equal(hidden?.excludes_labour, true);
    assert.equal(hidden?.total_cost, undefined);
    assert.equal(hidden?.lines[0]?.cost, undefined);
    assert.equal(hidden?.lines[0]?.rate, undefined);
    assert.equal(hidden?.lines[0]?.ms, 9_000_000);
    // A total beside excludes_labour hides every line's money too.
    const stray = parseWorkOrderLabour({
      ...labourBody(true),
      excludes_labour: true,
    });
    assert.equal(stray?.lines[0]?.cost, undefined);
  });

  it("reads a correction's original multiplier and cost only when both read (rule 7)", () => {
    const correction = {
      id: "00000000-0000-4000-8000-0000000000c1",
      from_category: "Overtime",
      from_category_key: "overtime",
      to_category: "Normal",
      reason: "Booked wrong",
      by_name: "Sam Kim",
      at: "2026-12-07T17:00:00.000Z",
    };
    const read = (extra: Record<string, unknown>) =>
      parseWorkOrderLabour({
        ...labourBody(true),
        lines: [{ ...labourLine, corrections: [{ ...correction, ...extra }] }],
      })?.lines[0]?.corrections[0];
    const shown = read({ from_multiplier: "1.50", from_cost: "112.50" });
    assert.equal(shown?.from_multiplier, "1.50");
    assert.equal(shown?.from_cost, "112.50");
    const noRate = read({ from_multiplier: "1.50", from_cost: null });
    assert.equal(noRate?.from_cost, null);
    for (const extra of [{}, { from_multiplier: "lots", from_cost: "1.00" }]) {
      const hidden = read(extra);
      assert.equal(hidden?.from_category, "Overtime");
      assert.equal("from_multiplier" in (hidden ?? {}), false);
      assert.equal("from_cost" in (hidden ?? {}), false);
    }
  });

  it("reads the No rate flag and a running timer's uncategorised line", () => {
    const noRate = parseWorkOrderLabour({
      ...labourBody(true),
      lines: [{ ...labourLine, rate: undefined, cost: "0.00", no_rate: true }],
    });
    assert.equal(noRate?.lines[0]?.no_rate, true);
    const running = parseWorkOrderLabour({
      ...labourBody(true),
      lines: [
        {
          ...labourLine,
          ended_at: null,
          ms: 0,
          time_id: null,
          cost_id: null,
          category: null,
          cost: null,
        },
      ],
    });
    assert.equal(running?.lines[0]?.ended_at, null);
    assert.equal(running?.lines[0]?.category, null);
    assert.equal(running?.lines[0]?.cost, null);
  });

  it("reads other cost lines and what the reader may do", () => {
    assert.deepEqual(parseOtherCosts(otherBody), otherBody);
    assert.deepEqual(parseOtherCosts({ currency: "USD", lines: [] })?.may, {
      add: false,
      correct: false,
    });
    assert.equal(
      parseOtherCosts({ ...otherBody, lines: [{ ...otherLine, amount: 40 }] }),
      null,
    );
    assert.equal(
      parseOtherCosts({ ...otherBody, categories: [{ key: 1 }] }),
      null,
    );
  });
});

const groupBase = {
  at: labourLine.started_at,
  scope: CHILD,
  asset_id: CHILD,
  work_order: { id: ORDER, code: "WO-1039" },
};
// The client keeps `no_rate` only when it is true.
const { no_rate: _noRate, ...seenLine } = labourLine;
const labourGroup = {
  ...groupBase,
  key: `${ORDER}:labour`,
  kind: "labour" as const,
  amount: "112.50",
  hours_ms: 9_000_000,
  lines: [seenLine],
};
const otherGroup = {
  ...groupBase,
  key: `${ORDER}:other`,
  kind: "other" as const,
  at: otherLine.recorded_at,
  amount: "40.00",
  hours_ms: null,
  lines: [otherLine],
};
const stockLine = {
  id: "st-1",
  kind: "parts" as const,
  returned: true,
  name: "Seal Kit",
  quantity: 1.5,
  unit: "each",
  issuer: "Dana Reyes",
  amount: "-12.0000",
  recorded_at: "2026-11-03T15:00:00.000Z",
};
const directGroup = {
  key: `direct:${ASSET}:parts`,
  kind: "parts" as const,
  at: stockLine.recorded_at,
  scope: ASSET,
  asset_id: ASSET,
  work_order: null,
  amount: "-12.00",
  hours_ms: null,
  lines: [stockLine],
};
const page = {
  scopes: [
    { asset_id: ASSET, total: "-12.00" },
    { asset_id: CHILD, total: "152.50" },
  ],
  groups: [otherGroup, labourGroup, directGroup],
  lines: 3,
  more: 0,
  next_cursor: null,
};

describe("asset cost lines", () => {
  it("reads a page, direct charges and stock part lines included", () => {
    assert.deepEqual(parseAssetCostLines(page), page);
  });

  it("refuses lines that don't read", () => {
    for (const broken of [
      { ...page, next_cursor: 4 },
      { ...page, more: -1 },
      { ...page, scopes: [{ asset_id: ASSET, total: "lots" }] },
      { ...page, groups: [{ ...labourGroup, hours_ms: null }] },
      { ...page, groups: [{ ...otherGroup, hours_ms: 0 }] },
      { ...page, groups: [{ ...otherGroup, kind: "parts" }] },
      { ...page, groups: [{ ...otherGroup, work_order: { id: ORDER } }] },
      { ...page, groups: [{ ...otherGroup, lines: [labourLine] }] },
    ])
      assert.equal(parseAssetCostLines(broken), null, JSON.stringify(broken));
  });
});

describe("periods", () => {
  it("opens on this year on web and phone alike", () => {
    assert.equal(DEFAULT_COST_PERIOD, "year");
  });

  it("reads this year from 1 January at the site", () => {
    // 05:30 UTC on 1 January is still 31 December in Chicago.
    const now = new Date("2027-01-01T05:30:00Z");
    assert.deepEqual(resolveCostPeriod("year", TZ, now), {
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("reads 30 days ending today, across a month", () => {
    assert.deepEqual(
      resolveCostPeriod("30d", TZ, new Date("2026-12-12T18:00:00Z")),
      { from: "2026-11-13", to: "2026-12-12" },
    );
  });
});

describe("work order readout", () => {
  it("puts every kind in order with BigInt shares of the visible money", () => {
    const readout = projectCostReadout(managerCost);
    assert.equal(readout.total, "152.50");
    assert.equal(readout.excludesLabour, false);
    assert.deepEqual(
      readout.kinds.map((k) => [k.kind, k.amount, k.ms]),
      [
        ["labour", "112.50", 9_000_000],
        ["parts", "0.00", null],
        ["services", "0.00", null],
        ["other", "40.00", null],
      ],
    );
    // 11250 / 15250 and 4000 / 15250, to the millionth.
    assert.deepEqual(readout.shares, [
      { kind: "labour", share: 0.737704 },
      { kind: "other", share: 0.262295 },
    ]);
  });

  it("gives no share to a negative kind, and no bar while nothing costs", () => {
    const credit = projectCostReadout({
      ...managerCost,
      parts: { amount: "-12.00", lines: 1 },
    });
    assert.equal(
      credit.shares.some((s) => s.kind === "parts"),
      false,
    );
    const nothing = projectCostReadout({
      ...viewerCost,
      other: { amount: "0.00", lines: 0 },
      total: "0.00",
    });
    assert.deepEqual(nothing.shares, []);
  });

  it("hides a Viewer's labour money and keeps the server's visible total", () => {
    const readout = projectCostReadout(viewerCost);
    assert.equal(readout.excludesLabour, true);
    assert.equal(readout.total, "40.00");
    assert.deepEqual(readout.kinds[0], {
      kind: "labour",
      amount: null,
      lines: 2,
      ms: 9_000_000,
    });
    assert.deepEqual(readout.shares, [{ kind: "other", share: 1 }]);
  });

  it("fails closed when the labour read hides money the cost read sent", () => {
    const readout = projectCostReadout(managerCost, false);
    assert.equal(readout.excludesLabour, true);
    assert.equal(readout.kinds[0]?.amount, null);
    // The total that counted labour is worked out again without it.
    assert.equal(readout.total, "40.00");
    assert.deepEqual(readout.shares, [{ kind: "other", share: 1 }]);
  });
});

describe("work order projection", () => {
  const snap = (cost: object, shown: boolean): WorkOrderCostSnapshot => {
    const parsed = {
      cost: parseWorkOrderCost(cost),
      labour: parseWorkOrderLabour(labourBody(shown)),
      other: parseOtherCosts(otherBody),
    };
    assert.ok(parsed.cost && parsed.labour && parsed.other);
    return parsed as WorkOrderCostSnapshot;
  };

  it("lists every line oldest first under the site's days", () => {
    const view = projectWorkOrderCost(
      snap(
        {
          ...managerCost,
          part_lines: [{ ...stockLine, recorded_at: "2026-12-08T03:00:00Z" }],
        },
        true,
      ),
      { kind: null },
      TZ,
    );
    assert.deepEqual(
      view.ledger.map((l) => [l.kind, l.key]),
      [
        ["labour", labourLine.time_id],
        ["other", otherLine.id],
        ["parts", "st-1"],
      ],
    );
    // 03:00 UTC on 8 December is still 7 December in Chicago.
    assert.deepEqual(
      view.days.map((d) => [d.day, d.items.length]),
      [["2026-12-07", 3]],
    );
    assert.deepEqual(view.may, { add: true, correct: false });
  });

  it("filters by one kind, and counts what it keeps", () => {
    const view = projectWorkOrderCost(
      snap(managerCost, true),
      { kind: "other" },
      TZ,
    );
    assert.equal(view.kind, "other");
    assert.equal(view.shown, 1);
    assert.equal(view.ledger.length, 2);
  });

  it("leaves a Viewer's labour lines out and drops a labour filter", () => {
    for (const [cost, shown] of [
      [viewerCost, false],
      [viewerCost, true],
      [managerCost, false],
    ] as const) {
      const view = projectWorkOrderCost(
        snap(cost, shown),
        { kind: "labour" },
        TZ,
      );
      assert.equal(view.readout.excludesLabour, true);
      assert.equal(view.kind, null);
      assert.deepEqual(
        view.ledger.map((l) => l.kind),
        ["other"],
      );
    }
  });

  it("keys a running timer's line by person and start", () => {
    const [line] = costLedger({
      labour: [{ ...labourLine, time_id: null }],
      other: [],
    });
    assert.equal(line?.key, `${labourLine.person_id}@${labourLine.started_at}`);
  });
});

describe("asset roll-up projection", () => {
  const snapOf = (
    cost: object,
    lines: object = page,
    complete = true,
  ): AssetRollupSnapshot => {
    const parsed = {
      cost: parsePeriodCost(periodOf(cost)),
      lines: parseAssetCostLines(lines),
    };
    assert.ok(parsed.cost && parsed.lines);
    return {
      assetId: ASSET,
      period: PERIOD,
      cost: parsed.cost,
      lines: parsed.lines,
      complete,
    };
  };

  it("groups newest first under site months, the asset before its children", () => {
    const view = projectAssetRollup(
      snapOf(managerCost, { ...page, scopes: [...page.scopes].reverse() }),
      { scope: null, kind: null },
      TZ,
    );
    assert.deepEqual(
      view.scopes.map((s) => s.asset_id),
      [ASSET, CHILD],
    );
    assert.deepEqual(
      view.months.map((m) => [m.month, m.groups.map((g) => g.key)]),
      [
        ["2026-12", [otherGroup.key, labourGroup.key]],
        ["2026-11", [directGroup.key]],
      ],
    );
    assert.equal(view.empty, null);
  });

  it("filters by asset and kind together and pages in memory", () => {
    const snap = snapOf(managerCost);
    const child = projectAssetRollup(
      snap,
      { scope: CHILD, kind: null, shown: 1 },
      TZ,
    );
    assert.deepEqual(
      child.groups.map((g) => g.key),
      [otherGroup.key],
    );
    assert.equal(child.more, 1);
    assert.equal(child.lines, 2);
    const other = projectAssetRollup(
      snap,
      { scope: CHILD, kind: "other", shown: 10 },
      TZ,
    );
    assert.equal(other.more, 0);
    assert.equal(other.lines, 1);
  });

  it("says why the ledger is empty", () => {
    const empty = { ...page, groups: [], lines: 0 };
    const snap = snapOf(managerCost, empty);
    assert.equal(
      projectAssetRollup(snap, { scope: null, kind: "parts" }, TZ).empty,
      "kind",
    );
    assert.equal(
      projectAssetRollup(snap, { scope: CHILD, kind: null }, TZ).empty,
      "asset",
    );
    const none = snapOf(
      {
        ...managerCost,
        labour: { ms: 0, lines: 0, amount: "0.00" },
        other: { amount: "0.00", lines: 0 },
        total: "0.00",
      },
      empty,
    );
    assert.equal(
      projectAssetRollup(none, { scope: CHILD, kind: null }, TZ).empty,
      "none",
    );
  });

  it("keeps the server's counts and totals for a page Hum filtered", () => {
    const view = projectAssetRollup(
      snapOf(managerCost, { ...page, more: 10, lines: 40 }, false),
      { scope: null, kind: null },
      TZ,
    );
    assert.equal(view.more, 10);
    assert.equal(view.lines, 40);
    assert.deepEqual(
      view.scopes.map((s) => s.total),
      ["-12.00", "152.50"],
    );
  });

  it("never shows a Viewer labour groups or totals that counted them (rule 7)", () => {
    // The lines read raced a change of access and still carries labour.
    const complete = projectAssetRollup(
      snapOf(viewerCost),
      { scope: null, kind: "labour" },
      TZ,
    );
    assert.equal(complete.readout.excludesLabour, true);
    assert.equal(complete.kind, null);
    assert.equal(
      complete.groups.some((g) => g.kind === "labour"),
      false,
    );
    // Worked out again from what shows: other 40.00, and the direct credit.
    assert.deepEqual(complete.scopes, [
      { asset_id: ASSET, total: "-12.00" },
      { asset_id: CHILD, total: "40.00" },
    ]);
    // A partial read can't be worked out again, so its totals are withheld.
    const partial = projectAssetRollup(
      snapOf(viewerCost, { ...page, more: 5, lines: 20 }, false),
      { scope: null, kind: null },
      TZ,
    );
    assert.deepEqual(
      partial.scopes.map((s) => s.total),
      [null, null],
    );
    assert.equal(partial.lines, 19);
    assert.equal(partial.anyLines, true);
    // Even without a labour group on this page, a partial read with labour lines
    // in the period withholds scope totals rather than trusting them (rule 7).
    const clean = projectAssetRollup(
      snapOf(viewerCost, { ...page, groups: [otherGroup, directGroup] }, false),
      { scope: null, kind: null },
      TZ,
    );
    assert.deepEqual(
      clean.scopes.map((s) => s.total),
      [null, null],
    );
    // When the period has zero labour lines, server scope totals are provably labour-free.
    const noLabour = projectAssetRollup(
      snapOf(
        { ...viewerCost, labour: { ms: 0, lines: 0 } },
        {
          ...page,
          scopes: [
            { asset_id: ASSET, total: "-12.00" },
            { asset_id: CHILD, total: "40.00" },
          ],
          groups: [otherGroup, directGroup],
        },
        false,
      ),
      { scope: null, kind: null },
      TZ,
    );
    assert.deepEqual(
      noLabour.scopes.map((s) => s.total),
      ["-12.00", "40.00"],
    );
  });

  it("rounds parts once on a worked-out scope total", () => {
    // Two 0.0049 issues on separate orders: 0.0098 rounds to 0.01 once.
    const washer = (id: string) => ({
      ...directGroup,
      key: `checkpoint:${id}:${ASSET}:parts`,
      work_order: { id, code: id },
      amount: "0.00",
      lines: [{ ...stockLine, id, returned: false, amount: "0.0049" }],
    });
    const view = projectAssetRollup(
      snapOf(viewerCost, {
        ...page,
        groups: [labourGroup, washer("wo-a"), washer("wo-b")],
      }),
      { scope: null, kind: null },
      TZ,
    );
    assert.equal(view.scopes[0]?.total, "0.01");
  });

  it("adds the next page under the pages read so far", () => {
    const first = snapOf(
      managerCost,
      {
        ...page,
        groups: [otherGroup],
        more: 2,
        next_cursor: "c1",
      },
      false,
    );
    const next = snapOf(
      managerCost,
      {
        ...page,
        groups: [labourGroup, directGroup],
      },
      false,
    );
    const both = appendRollupPage(first, next);
    assert.deepEqual(
      both.lines.groups.map((g: AssetCostGroup) => g.key),
      [otherGroup.key, labourGroup.key, directGroup.key],
    );
    assert.equal(both.lines.next_cursor, null);
  });
});

describe("settleByScope", () => {
  it("takes an answer only for the scope still on screen", () => {
    const now = { key: "work_order:w@s/p", status: "loading" };
    const stale = { key: "work_order:w@s2/p", status: "ready" };
    const fresh = { key: now.key, status: "ready" };
    assert.equal(settleByScope(now, stale), now);
    assert.equal(settleByScope(now, fresh), fresh);
  });
});

describe("createCostClient", () => {
  const order = `/api/work-orders/${ORDER}`;

  it("reads a work order's three sources together", async () => {
    const { client, sent } = memory({
      [`${order}/cost`]: ok(managerCost),
      [`${order}/labour`]: ok(labourBody(true)),
      [`${order}/other-costs`]: ok(otherBody),
    });
    const result = await client.loadWorkOrder(ORDER);
    assert.ok(result.ok);
    assert.equal(result.value.cost.total, "152.50");
    assert.equal(result.value.labour.lines.length, 1);
    assert.equal(result.value.other.lines.length, 1);
    assert.deepEqual(
      sent.map((r) => [r.method, r.path]),
      [
        ["GET", `${order}/cost`],
        ["GET", `${order}/labour`],
        ["GET", `${order}/other-costs`],
      ],
    );
  });

  it("fails the whole read when any source fails", async () => {
    const { client } = memory({
      [`${order}/cost`]: ok(managerCost),
      [`${order}/other-costs`]: ok(otherBody),
    });
    assert.deepEqual(await client.loadWorkOrder(ORDER), {
      ok: false,
      error: { error: "not_found" },
    });
    const broken = memory({
      [`${order}/cost`]: ok({ nope: 1 }),
      [`${order}/labour`]: ok(labourBody(true)),
      [`${order}/other-costs`]: ok(otherBody),
    });
    assert.deepEqual(await broken.client.loadWorkOrder(ORDER), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    const offline = createCostClient({
      request: async () => ({ kind: "unreachable" }),
    });
    assert.deepEqual(await offline.loadWorkOrderLabour(ORDER), {
      ok: false,
      error: { error: "no_connection" },
    });
  });

  it("reads one asset page under Hum's filters, and the next from its cursor", async () => {
    const lines = `/api/assets/${ASSET}/cost/lines`;
    const cost = `/api/assets/${ASSET}/cost?from=2026-01-01&to=2026-12-08`;
    const first = `${lines}?from=2026-01-01&to=2026-12-08&scope=${CHILD}&kind=other`;
    const next = `${lines}?from=2026-01-01&to=2026-12-08&cursor=1796652000000%7E${ORDER}%3Aother`;
    const { client, sent } = memory({
      [cost]: ok(periodOf(managerCost)),
      [first]: ok({
        ...page,
        more: 10,
        next_cursor: `1796652000000~${ORDER}:other`,
      }),
      [next]: ok(page),
    });
    const read = await client.loadAssetRollup(ASSET, PERIOD, {
      scope: CHILD,
      kind: "other",
    });
    assert.ok(read.ok);
    assert.equal(read.value.complete, false);
    assert.equal(read.value.lines.more, 10);
    const more = await client.loadAssetRollup(ASSET, PERIOD, {
      cursor: read.value.lines.next_cursor,
    });
    assert.ok(more.ok);
    assert.equal(more.value.complete, false);
    assert.deepEqual(
      sent.map((r) => r.path),
      [cost, first, cost, next],
    );
  });

  it("drains every page for the phone, all or nothing", async () => {
    const lines = `/api/assets/${ASSET}/cost/lines?from=2026-01-01&to=2026-12-08`;
    const cost = `/api/assets/${ASSET}/cost?from=2026-01-01&to=2026-12-08`;
    const answers = {
      [cost]: ok(periodOf(managerCost)),
      [lines]: ok({
        ...page,
        groups: [otherGroup],
        more: 2,
        next_cursor: "c1",
      }),
      [`${lines}&cursor=c1`]: ok({
        ...page,
        groups: [labourGroup],
        more: 1,
        next_cursor: "c2",
      }),
      [`${lines}&cursor=c2`]: ok({ ...page, groups: [directGroup] }),
    };
    const { client } = memory(answers);
    const read = await client.loadAssetRollup(ASSET, PERIOD, { drain: true });
    assert.ok(read.ok);
    assert.equal(read.value.complete, true);
    assert.deepEqual(
      read.value.lines.groups.map((g) => g.key),
      [otherGroup.key, labourGroup.key, directGroup.key],
    );
    assert.equal(read.value.lines.next_cursor, null);
    const { [`${lines}&cursor=c2`]: _lost, ...gap } = answers;
    const failed = await memory(gap).client.loadAssetRollup(ASSET, PERIOD, {
      drain: true,
    });
    assert.deepEqual(failed, { ok: false, error: { error: "not_found" } });
  });

  it("posts writes once each and reads their refusals", async () => {
    const add = {
      id: otherLine.id,
      description: otherLine.description,
      amount: otherLine.amount,
      category_key: otherLine.category.key,
      receipt_media_id: null,
    };
    const fix = {
      replaces: otherLine.cost_id,
      description: "Scissor lift, full day",
      amount: "80.00",
      category_key: otherLine.category.key,
      receipt_media_id: null,
      reason: "The invoice was for the full day",
    };
    const time = {
      category: "normal",
      reason: "Booked wrong",
      replaces: labourLine.cost_id,
    };
    const refused = (error: string): CostResponse => ({
      kind: "refused",
      status: 409,
      body: { error },
    });
    const { client, sent } = memory({
      [`${order}/other-costs`]: ok(otherBody),
      [`/api/other-costs/${otherLine.id}/correct`]:
        refused("other_cost_changed"),
      [`/api/work-order-time/${labourLine.time_id}/category`]: refused(
        "time_category_changed",
      ),
    });
    const added = await client.addOtherCost(ORDER, add);
    assert.equal(added.ok && added.value.lines[0]?.id, add.id);
    assert.deepEqual(await client.correctOtherCost(otherLine.id, fix), {
      ok: false,
      error: { error: "other_cost_changed" },
    });
    assert.deepEqual(
      await client.correctTimeCategory(labourLine.time_id, time),
      {
        ok: false,
        error: { error: "time_category_changed" },
      },
    );
    assert.deepEqual(
      sent.map((r) => [r.method, r.path, r.body]),
      [
        ["POST", `${order}/other-costs`, add],
        ["POST", `/api/other-costs/${otherLine.id}/correct`, fix],
        ["POST", `/api/work-order-time/${labourLine.time_id}/category`, time],
      ],
    );
  });

  it("reads an unknown refusal as a server error", async () => {
    const { client } = memory({
      [`${order}/labour`]: {
        kind: "refused",
        status: 418,
        body: { error: "teapot" },
      },
    });
    assert.deepEqual(await client.loadWorkOrderLabour(ORDER), {
      ok: false,
      error: { error: "server_error", status: 418 },
    });
  });
});

describe("Viewer redaction fail-closed regressions", () => {
  it("recomputes total when cost excludes labour with an inconsistent total", () => {
    const inconsistent = {
      ...viewerCost,
      total: "152.50",
      excludes_labour: true,
      labour: { ms: 3_600_000, lines: 1 },
    };
    const readout = projectCostReadout(inconsistent);
    assert.equal(readout.excludesLabour, true);
    assert.equal(readout.total, "40.00");
    assert.equal(readout.kinds.find((k) => k.kind === "labour")?.amount, null);
  });

  it("withholds scope totals on partial/filtered page when labour is excluded and period has labour lines", () => {
    const period = resolveCostPeriod(
      "year",
      "UTC",
      new Date("2026-12-20T12:00:00Z"),
    );
    const view = projectAssetRollup(
      {
        assetId: "a1",
        period,
        cost: {
          ...viewerCost,
          from: period.from,
          to: period.to,
          direct: { amount: "0.00", lines: 0 },
          work_orders: 1,
          labour: { ms: 3_600_000, lines: 1 },
        },
        lines: {
          scopes: [{ asset_id: "a1", total: "152.50" }],
          groups: [
            {
              key: "wo1:other",
              kind: "other",
              at: "2026-12-10T10:00:00Z",
              scope: "a1",
              asset_id: "a1",
              work_order: { id: "wo1", code: "WO-1" },
              amount: "40.00",
              hours_ms: null,
              lines: [],
            },
          ],
          lines: 1,
          more: 1,
          next_cursor: "cursor-2",
        },
        complete: false,
      },
      { scope: null, kind: "other" },
      "UTC",
    );
    assert.equal(view.readout.excludesLabour, true);
    assert.deepEqual(view.scopes, [{ asset_id: "a1", total: null }]);
  });
});
