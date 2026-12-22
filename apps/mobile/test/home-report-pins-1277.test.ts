import assert from "node:assert/strict";
import { it } from "node:test";
import { type HomeReportPin, newReportChart } from "@hum/session";
import { homePinsApi } from "../src/home/pins-api.ts";

const SERVER = "https://hum.example.test";
const AT = `${SERVER}/api/sites/s%201/home-report-pins`;
const id = "30000000-0000-4000-8000-000000000001";
const location = "20000000-0000-4000-8000-000000000001";
const source = {
  report_id: "40000000-0000-4000-8000-000000000001",
  chart_id: "50000000-0000-4000-8000-000000000001",
};
const rules = { location: { from: "own", value: location } } as const;
const pin: HomeReportPin = {
  id,
  ...source,
  state: "available",
  report_name: "Shift report",
  chart: newReportChart(source.chart_id, "cost_total"),
  filters: rules,
};
const unavailable = { id, ...source, state: "unavailable" };

function api(status: number, answer: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const pins = homePinsApi(SERVER, "token", "s 1", {
    fetch: async (url: string, init: RequestInit) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([
        init.method ?? "GET",
        url,
        init.body ? JSON.parse(String(init.body)) : null,
      ]);
      return new Response(JSON.stringify(answer), { status });
    },
  });
  return { pins, calls };
}

it("lists, adds and overrides pins linked to a report", async () => {
  const list = api(200, { pins: [pin] });
  assert.deepEqual(await list.pins.reportPins(), { kind: "ok", value: [pin] });
  const one = api(200, pin);
  for (const answer of [
    await one.pins.addReportPin(id, source),
    await one.pins.setReportPinFilters(id, rules),
  ])
    assert.deepEqual(answer, { kind: "ok", value: pin });
  assert.deepEqual(
    [...list.calls, ...one.calls],
    [
      ["GET", AT, null],
      ["PUT", `${AT}/${id}`, source],
      ["PATCH", `${AT}/${id}/filters`, { filters: rules }],
    ],
  );
});

it("keeps nothing of a report that isn't open, and tells a refusal apart", async () => {
  const stale = { ...pin, state: "unavailable" };
  assert.deepEqual(await api(200, { pins: [stale] }).pins.reportPins(), {
    kind: "ok",
    value: [unavailable],
  });
  assert.deepEqual(
    await api(404, { error: "not_found" }).pins.addReportPin(id, source),
    { kind: "refused", error: { error: "not_found" } },
  );
  assert.deepEqual(
    await api(200, { ...pin, chart: null }).pins.addReportPin(id, source),
    { kind: "unreachable" },
  );
});
