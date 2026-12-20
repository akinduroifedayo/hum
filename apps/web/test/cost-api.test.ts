import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createCostApi,
  loadWorkOrderCost,
  parseAssetCost,
  parseAssetCostLines,
  parseOtherCosts,
  parseWorkOrderCost,
  parseWorkOrderLabour,
} from "../src/cost-api.ts";

const ORDER = "00000000-0000-4000-8000-000000000416";

const managerCost = {
  currency: "USD",
  labour: { ms: 9_000_000, lines: 2, amount: "112.50" },
  parts: { amount: "0.00", lines: 0 },
  services: { amount: "0.00", lines: 0 },
  other: { amount: "40.00", lines: 1 },
  total: "152.50",
  excludes_labour: false,
};

const supervisorCost = {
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

function server(routes: Record<string, { status: number; body?: unknown }>) {
  const sent: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    sent.push(url);
    const answer = routes[url] ?? { status: 404, body: { error: "not_found" } };
    return answer.body === undefined
      ? new Response(null, { status: answer.status })
      : Response.json(answer.body, { status: answer.status });
  };
  return { api: createCostApi(fetchImpl), sent };
}

describe("cost API client", () => {
  it("reads a work order's cost with labour for a Manager", async () => {
    const { api, sent } = server({
      [`/api/work-orders/${ORDER}/cost`]: { status: 200, body: managerCost },
    });
    assert.deepEqual(await api.workOrderCost(ORDER), {
      ok: true,
      value: managerCost,
    });
    assert.deepEqual(sent, [`/api/work-orders/${ORDER}/cost`]);
  });

  it("keeps labour money out when the server leaves labour out", () => {
    assert.deepEqual(parseWorkOrderCost(supervisorCost), supervisorCost);
    // A stray amount beside excludes_labour never reaches the screen (rule 7).
    const leaked = parseWorkOrderCost({
      ...supervisorCost,
      labour: { ...supervisorCost.labour, amount: "112.50" },
    });
    assert.equal(leaked?.labour.amount, undefined);
    assert.equal(leaked?.excludes_labour, true);
    // No amount at all means excluded even if the flag says otherwise.
    const missing = parseWorkOrderCost({
      ...supervisorCost,
      excludes_labour: false,
    });
    assert.equal(missing?.excludes_labour, true);
  });

  it("refuses a cost answer that doesn't read", () => {
    assert.equal(parseWorkOrderCost({ ...managerCost, total: 152.5 }), null);
    assert.equal(parseWorkOrderCost({ ...managerCost, parts: null }), null);
    assert.equal(
      parseWorkOrderCost({ ...managerCost, excludes_labour: undefined }),
      null,
    );
  });

  it("reads labour lines, with money only where labour is shown", () => {
    const shown = parseWorkOrderLabour({
      currency: "USD",
      lines: [labourLine],
      total_ms: 9_000_000,
      total_cost: "112.50",
      excludes_labour: false,
    });
    assert.equal(shown?.lines[0]?.cost, "112.50");
    assert.equal(shown?.lines[0]?.rate, "30.00");
    assert.equal(shown?.lines[0]?.category?.name, "Overtime");
    assert.equal(shown?.total_cost, "112.50");

    const hidden = parseWorkOrderLabour({
      currency: "USD",
      lines: [labourLine],
      total_ms: 9_000_000,
      excludes_labour: true,
    });
    assert.equal(hidden?.excludes_labour, true);
    assert.equal(hidden?.total_cost, undefined);
    assert.equal(hidden?.lines[0]?.cost, undefined);
    assert.equal(hidden?.lines[0]?.rate, undefined);
    assert.equal(hidden?.lines[0]?.ms, 9_000_000);
  });

  it("reads a correction's original multiplier and cost only when both read (rule 7)", () => {
    const correction = {
      id: "00000000-0000-4000-8000-0000000000c1",
      from_category: "Overtime",
      from_category_key: "overtime",
      to_category: "Normal",
      reason: "Booked wrong",
      by_name: "Sam Okafor",
      at: "2026-12-07T17:00:00.000Z",
    };
    const read = (extra: Record<string, unknown>) =>
      parseWorkOrderLabour({
        currency: "USD",
        lines: [{ ...labourLine, corrections: [{ ...correction, ...extra }] }],
        total_ms: 9_000_000,
        total_cost: "112.50",
        excludes_labour: false,
      })?.lines[0]?.corrections[0];
    const shown = read({ from_multiplier: "1.50", from_cost: "112.50" });
    assert.equal(shown?.from_multiplier, "1.50");
    assert.equal(shown?.from_cost, "112.50");
    const noRate = read({ from_multiplier: "1.50", from_cost: null });
    assert.equal(noRate?.from_multiplier, "1.50");
    assert.equal(noRate?.from_cost, null);
    for (const extra of [{}, { from_multiplier: "lots", from_cost: "1.00" }]) {
      const hidden = read(extra);
      assert.equal(hidden?.from_category, "Overtime");
      assert.equal("from_multiplier" in (hidden ?? {}), false);
      assert.equal("from_cost" in (hidden ?? {}), false);
    }
  });

  it("reads the Admin-only No rate flag", () => {
    const view = parseWorkOrderLabour({
      currency: "USD",
      lines: [{ ...labourLine, rate: undefined, cost: "0.00", no_rate: true }],
      total_ms: 9_000_000,
      total_cost: "0.00",
      excludes_labour: false,
    });
    assert.equal(view?.lines[0]?.no_rate, true);
  });

  it("reads a running timer's line with no category", () => {
    const view = parseWorkOrderLabour({
      currency: "USD",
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
      total_ms: 0,
      total_cost: "0.00",
      excludes_labour: false,
    });
    assert.equal(view?.lines[0]?.ended_at, null);
    assert.equal(view?.lines[0]?.category, null);
    assert.equal(view?.lines[0]?.cost, null);
  });

  it("reads other cost lines and what the reader may do", () => {
    assert.deepEqual(
      parseOtherCosts({
        currency: "USD",
        lines: [otherLine],
        categories: [],
        may: { add: true, correct: false },
      }),
      {
        currency: "USD",
        lines: [otherLine],
        categories: [],
        may: { add: true, correct: false },
      },
    );
    assert.equal(
      parseOtherCosts({
        currency: "USD",
        lines: [{ ...otherLine, amount: 40 }],
      }),
      null,
    );
  });

  it("posts the same add ID after a lost response", async () => {
    const input = {
      id: otherLine.id,
      description: otherLine.description,
      amount: otherLine.amount,
      category_key: otherLine.category.key,
      receipt_media_id: null,
    };
    const seen: unknown[] = [];
    const api = createCostApi(async (url, init) => {
      seen.push({
        url,
        method: init?.method,
        body: JSON.parse(String(init?.body)),
      });
      if (seen.length === 1) throw new TypeError("Response lost");
      return Response.json(
        {
          currency: "USD",
          lines: [otherLine],
          categories: [],
          may: { add: true, correct: false },
        },
        { status: 201 },
      );
    });
    assert.deepEqual(await api.addOtherCost(ORDER, input), {
      ok: false,
      error: { error: "no_connection" },
    });
    const retried = await api.addOtherCost(ORDER, input);
    assert.equal(retried.ok && retried.value.lines[0]?.id, input.id);
    const request = {
      url: `/api/work-orders/${ORDER}/other-costs`,
      method: "POST",
      body: input,
    };
    assert.deepEqual(seen, [request, request]);
  });

  it("corrects the original line ID with the newest row as replaces", async () => {
    const currentId = "00000000-0000-4000-8000-0000000000c2";
    const input = {
      replaces: currentId,
      description: "Scissor lift, full day",
      amount: "80.00",
      category_key: otherLine.category.key,
      receipt_media_id: null,
      reason: "The invoice was for the full day",
    };
    const api = createCostApi(async (url, init) => {
      assert.equal(url, `/api/other-costs/${otherLine.id}/correct`);
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init?.body)), input);
      return Response.json({ error: "other_cost_changed" }, { status: 409 });
    });
    assert.deepEqual(await api.correctOtherCost(otherLine.id, input), {
      ok: false,
      error: { error: "other_cost_changed" },
    });
  });

  it("loads the section's three reads together", async () => {
    const { api } = server({
      [`/api/work-orders/${ORDER}/cost`]: { status: 200, body: managerCost },
      [`/api/work-orders/${ORDER}/labour`]: {
        status: 200,
        body: {
          currency: "USD",
          lines: [labourLine],
          total_ms: 9_000_000,
          total_cost: "112.50",
          excludes_labour: false,
        },
      },
      [`/api/work-orders/${ORDER}/other-costs`]: {
        status: 200,
        body: { currency: "USD", lines: [otherLine], may: {} },
      },
    });
    const result = await loadWorkOrderCost(api, ORDER);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.value.cost.total, "152.50");
      assert.equal(result.value.labour.lines.length, 1);
      assert.equal(result.value.other.lines.length, 1);
    }
  });

  it("fails the section when any read fails", async () => {
    const { api } = server({
      [`/api/work-orders/${ORDER}/cost`]: { status: 200, body: managerCost },
      [`/api/work-orders/${ORDER}/other-costs`]: {
        status: 200,
        body: { currency: "USD", lines: [], may: {} },
      },
    });
    assert.deepEqual(await loadWorkOrderCost(api, ORDER), {
      ok: false,
      error: { error: "not_found" },
    });
  });

  it("reports a broken answer as a server error and no connection as such", async () => {
    const { api } = server({
      [`/api/work-orders/${ORDER}/cost`]: { status: 200, body: { nope: 1 } },
    });
    assert.deepEqual(await api.workOrderCost(ORDER), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    const offline = createCostApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await offline.otherCosts(ORDER), {
      ok: false,
      error: { error: "no_connection" },
    });
  });
});

const ASSET = "00000000-0000-4000-8000-0000000000e1";
const PERIOD = { from: "2026-01-01", to: "2026-12-08" };
const assetPath = `/api/assets/${ASSET}/cost?from=2026-01-01&to=2026-12-08`;

const managerAsset = {
  ...managerCost,
  from: "2026-01-01",
  to: "2026-12-08",
  direct: { amount: "0.00", lines: 0 },
  work_orders: 1,
};
const supervisorAsset = {
  ...supervisorCost,
  from: "2026-01-01",
  to: "2026-12-08",
  direct: { amount: "0.00", lines: 0 },
  work_orders: 1,
};

describe("asset cost", () => {
  it("reads an asset's period cost for a Manager", async () => {
    const { api, sent } = server({
      [assetPath]: { status: 200, body: managerAsset },
    });
    assert.deepEqual(await api.assetCost(ASSET, PERIOD), {
      ok: true,
      value: managerAsset,
    });
    assert.deepEqual(sent, [assetPath]);
  });

  it("keeps labour money out of an asset's cost when labour is left out", () => {
    assert.deepEqual(parseAssetCost(supervisorAsset), supervisorAsset);
    const leaked = parseAssetCost({
      ...supervisorAsset,
      labour: { ...supervisorAsset.labour, amount: "112.50" },
    });
    assert.equal(leaked?.labour.amount, undefined);
    assert.equal(leaked?.excludes_labour, true);
    assert.equal(leaked?.labour.ms, 9_000_000);
    const missing = parseAssetCost({
      ...supervisorAsset,
      excludes_labour: false,
    });
    assert.equal(missing?.excludes_labour, true);
  });

  it("refuses an asset cost that doesn't read", () => {
    assert.equal(parseAssetCost(managerCost), null);
    assert.equal(parseAssetCost({ ...managerAsset, from: "1 Jan" }), null);
    assert.equal(parseAssetCost({ ...managerAsset, direct: null }), null);
    assert.equal(parseAssetCost({ ...managerAsset, work_orders: -1 }), null);
  });
});

describe("asset cost lines", () => {
  const CHILD = "00000000-0000-4000-8000-0000000000e2";
  const linesPath = `/api/assets/${ASSET}/cost/lines`;
  const base = {
    at: labourLine.started_at,
    scope: CHILD,
    asset_id: CHILD,
    work_order: { id: ORDER, code: "WO-1039" },
  };
  // The client keeps `no_rate` only when it is true.
  const { no_rate, ...seenLine } = labourLine;
  const page = {
    scopes: [
      { asset_id: ASSET, total: "0.00" },
      { asset_id: CHILD, total: "152.50" },
    ],
    groups: [
      {
        ...base,
        key: `${ORDER}:labour`,
        kind: "labour",
        amount: "112.50",
        hours_ms: 9_000_000,
        lines: [seenLine],
      },
      {
        ...base,
        key: `${ORDER}:other`,
        kind: "other",
        at: otherLine.recorded_at,
        amount: "40.00",
        hours_ms: null,
        lines: [otherLine],
      },
    ],
    lines: 12,
    more: 10,
    next_cursor: `1796652000000~${ORDER}:other`,
  };
  const signal = new AbortController().signal;

  it("reads a page under the filters, and the next from its cursor", async () => {
    const first = `${linesPath}?from=2026-01-01&to=2026-12-08&scope=${CHILD}&kind=other`;
    const next = `${linesPath}?from=2026-01-01&to=2026-12-08&cursor=1796652000000%7E${ORDER}%3Aother`;
    const { api, sent } = server({
      [first]: { status: 200, body: page },
      [next]: { status: 200, body: { ...page, more: 0, next_cursor: null } },
    });
    assert.deepEqual(
      await api.assetCostLines(
        ASSET,
        PERIOD,
        { scope: CHILD, kind: "other", cursor: null },
        signal,
      ),
      { ok: true, value: page },
    );
    const last = await api.assetCostLines(
      ASSET,
      PERIOD,
      { scope: null, kind: null, cursor: page.next_cursor },
      signal,
    );
    assert.equal(last.ok && last.value.next_cursor, null);
    assert.deepEqual(sent, [first, next]);
  });

  it("refuses lines that don't read", () => {
    assert.deepEqual(parseAssetCostLines(page), page);
    const [labour, other] = page.groups;
    for (const broken of [
      { ...page, next_cursor: 4 },
      { ...page, more: -1 },
      { ...page, scopes: [{ asset_id: ASSET, total: "lots" }] },
      { ...page, groups: [{ ...labour, hours_ms: null }] },
      { ...page, groups: [{ ...other, hours_ms: 0 }] },
      { ...page, groups: [{ ...other, kind: "parts" }] },
      { ...page, groups: [{ ...other, work_order: { id: ORDER } }] },
      { ...page, groups: [{ ...other, lines: [labourLine] }] },
    ])
      assert.equal(parseAssetCostLines(broken), null, JSON.stringify(broken));
  });

  it("reads stock part lines and direct-charge groups with null work_order", () => {
    const stockLine = {
      id: "st-1",
      kind: "parts" as const,
      returned: true,
      name: "Seal Kit",
      quantity: 1.5,
      unit: "each",
      issuer: "Dana Reyes",
      amount: "-12.0000",
      recorded_at: "2026-12-07T15:00:00.000Z",
    };
    const directPage = {
      scopes: [
        { asset_id: ASSET, total: "-12.00" },
        { asset_id: CHILD, total: "0.00" },
      ],
      groups: [
        {
          key: `direct:${ASSET}:parts`,
          kind: "parts" as const,
          at: stockLine.recorded_at,
          scope: ASSET,
          asset_id: ASSET,
          work_order: null,
          amount: "-12.00",
          hours_ms: null,
          lines: [stockLine],
        },
      ],
      lines: 1,
      more: 0,
      next_cursor: null,
    };
    assert.deepEqual(parseAssetCostLines(directPage), directPage);
    const woCost = parseWorkOrderCost({
      currency: "USD",
      labour: { ms: 0, lines: 0, amount: "0.00" },
      parts: { amount: "-12.00", lines: 1 },
      services: { amount: "0.00", lines: 0 },
      other: { amount: "0.00", lines: 0 },
      total: "-12.00",
      excludes_labour: false,
      part_lines: [stockLine],
    });
    assert.ok(woCost);
    assert.deepEqual(woCost.part_lines, [stockLine]);
  });
});
