import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createCostApi,
  loadWorkOrderCost,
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
