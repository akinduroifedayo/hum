import assert from "node:assert/strict";
import { it } from "node:test";
import { type HomeReportPin, newReportChart } from "@hum/session";
import { createHomePinsApi } from "../src/home-pins-api.ts";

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
  const calls: [method: string, path: string, body: unknown][] = [];
  const pins = createHomePinsApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(answer), { status });
  });
  return { pins, calls };
}

it("lists, adds and overrides pins linked to a report", async () => {
  const list = api(200, { pins: [pin] });
  assert.deepEqual(await list.pins.reportPins("s 1"), {
    ok: true,
    value: [pin],
  });
  const one = api(200, pin);
  for (const answer of [
    await one.pins.addReportPin("s 1", id, source),
    await one.pins.setReportPinFilters("s 1", id, rules),
  ])
    assert.deepEqual(answer, { ok: true, value: pin });
  const at = "/api/sites/s%201/home-report-pins";
  assert.deepEqual(
    [...list.calls, ...one.calls],
    [
      ["GET", at, null],
      ["PUT", `${at}/${id}`, source],
      ["PATCH", `${at}/${id}/filters`, { filters: rules }],
    ],
  );
});

it("keeps nothing of a report that isn't open, and tells a refusal apart", async () => {
  const stale = { ...pin, state: "unavailable" };
  assert.deepEqual(await api(200, { pins: [stale] }).pins.reportPins("s1"), {
    ok: true,
    value: [unavailable],
  });
  assert.partialDeepStrictEqual(
    await api(404, { error: "not_found" }).pins.addReportPin("s1", id, source),
    { ok: false, error: { error: "not_found" } },
  );
  assert.partialDeepStrictEqual(
    await api(200, { ...pin, chart: null }).pins.addReportPin("s1", id, source),
    { ok: false, error: { error: "server_error" } },
  );
});
