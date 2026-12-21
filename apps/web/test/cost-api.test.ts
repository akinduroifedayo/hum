import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCostApi } from "../src/cost-api.ts";

// The web's cost transport: what it sends Hum over `fetch` and how it hands
// the answers to `@hum/session`'s cost client, which parses them.

const ORDER = "00000000-0000-4000-8000-000000000416";
const ASSET = "00000000-0000-4000-8000-0000000000e1";
const CHILD = "00000000-0000-4000-8000-0000000000e2";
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

const labourBody = {
  currency: "USD",
  lines: [labourLine],
  total_ms: 9_000_000,
  total_cost: "112.50",
  excludes_labour: false,
};
const otherBody = {
  currency: "USD",
  lines: [otherLine],
  categories: [],
  may: { add: true, correct: false },
};

function server(routes: Record<string, { status: number; body?: unknown }>) {
  const sent: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    sent.push({ url, init });
    const answer = routes[url] ?? { status: 404, body: { error: "not_found" } };
    return answer.body === undefined
      ? new Response(null, { status: answer.status })
      : Response.json(answer.body, { status: answer.status });
  };
  return { api: createCostApi(fetchImpl), sent };
}

describe("cost transport", () => {
  const order = `/api/work-orders/${ORDER}`;

  it("reads a work order's three sources same-origin, uncached", async () => {
    const { api, sent } = server({
      [`${order}/cost`]: { status: 200, body: managerCost },
      [`${order}/labour`]: { status: 200, body: labourBody },
      [`${order}/other-costs`]: { status: 200, body: otherBody },
    });
    const result = await api.loadWorkOrder(ORDER);
    assert.ok(result.ok);
    assert.deepEqual(result.value.cost, managerCost);
    assert.equal(result.value.labour.lines[0]?.cost, "112.50");
    assert.deepEqual(result.value.other, otherBody);
    assert.deepEqual(
      sent.map((r) => r.url),
      [`${order}/cost`, `${order}/labour`, `${order}/other-costs`],
    );
    for (const { init } of sent) {
      assert.equal(init?.method, "GET");
      assert.equal(init?.credentials, "same-origin");
      assert.equal(init?.cache, "no-store");
      assert.equal(init?.body, undefined);
    }
  });

  it("fails the section when any read fails", async () => {
    const { api } = server({
      [`${order}/cost`]: { status: 200, body: managerCost },
      [`${order}/other-costs`]: { status: 200, body: otherBody },
    });
    assert.deepEqual(await api.loadWorkOrder(ORDER), {
      ok: false,
      error: { error: "not_found" },
    });
  });

  it("reports a broken answer as a server error and no connection as such", async () => {
    const { api } = server({
      [`${order}/labour`]: { status: 200, body: { nope: 1 } },
    });
    assert.deepEqual(await api.loadWorkOrderLabour(ORDER), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    const crashed = server({ [`${order}/labour`]: { status: 500 } });
    assert.deepEqual(await crashed.api.loadWorkOrderLabour(ORDER), {
      ok: false,
      error: { error: "server_error", status: 500 },
    });
    const offline = createCostApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await offline.loadWorkOrderLabour(ORDER), {
      ok: false,
      error: { error: "no_connection" },
    });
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
        type: new Headers(init?.headers).get("content-type"),
        body: JSON.parse(String(init?.body)),
      });
      if (seen.length === 1) throw new TypeError("Response lost");
      return Response.json(otherBody, { status: 201 });
    });
    assert.deepEqual(await api.addOtherCost(ORDER, input), {
      ok: false,
      error: { error: "no_connection" },
    });
    const retried = await api.addOtherCost(ORDER, input);
    assert.equal(retried.ok && retried.value.lines[0]?.id, input.id);
    const request = {
      url: `${order}/other-costs`,
      method: "POST",
      type: "application/json",
      body: input,
    };
    assert.deepEqual(seen, [request, request]);
  });

  it("corrects the original line ID with the newest row as replaces", async () => {
    const input = {
      replaces: "00000000-0000-4000-8000-0000000000c2",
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

  it("reads an asset's period and first page under the filters, then the next", async () => {
    const cost = `/api/assets/${ASSET}/cost?from=2026-01-01&to=2026-12-08`;
    const lines = `/api/assets/${ASSET}/cost/lines?from=2026-01-01&to=2026-12-08`;
    const cursor = `1796652000000~${ORDER}:other`;
    const page = {
      scopes: [
        { asset_id: ASSET, total: "0.00" },
        { asset_id: CHILD, total: "40.00" },
      ],
      groups: [],
      lines: 12,
      more: 10,
      next_cursor: cursor,
    };
    const first = `${lines}&scope=${CHILD}&kind=other`;
    const next = `${first}&cursor=1796652000000%7E${ORDER}%3Aother`;
    const { api, sent } = server({
      [cost]: {
        status: 200,
        body: {
          ...managerCost,
          ...PERIOD,
          direct: { amount: "0.00", lines: 0 },
          work_orders: 1,
        },
      },
      [first]: { status: 200, body: page },
      [next]: { status: 200, body: { ...page, more: 0, next_cursor: null } },
    });
    const signal = new AbortController().signal;
    const read = await api.loadAssetRollup(ASSET, PERIOD, {
      scope: CHILD,
      kind: "other",
      signal,
    });
    assert.ok(read.ok);
    assert.deepEqual(read.value.lines, page);
    const more = await api.loadAssetRollup(ASSET, PERIOD, {
      scope: CHILD,
      kind: "other",
      cursor,
      signal,
    });
    assert.equal(more.ok && more.value.lines.next_cursor, null);
    assert.deepEqual(
      sent.map((r) => r.url),
      [cost, first, cost, next],
    );
    assert.ok(sent.every((r) => r.init?.signal === signal));
  });
});
