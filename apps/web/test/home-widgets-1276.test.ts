import assert from "node:assert/strict";
import { it } from "node:test";
import {
  newReportChart,
  openingPmComplianceView,
  type SaveHomeWidget,
} from "@hum/session";
import { createHomePinsApi } from "../src/home-pins-api.ts";
import { createHomeWidgetsApi } from "../src/home-widgets-api.ts";

const id = "30000000-0000-4000-8000-000000000001";
const location = "20000000-0000-4000-8000-000000000001";
const body: SaveHomeWidget = {
  revision: 0,
  chart: { ...newReportChart(id, "cost_total"), title: "Line 3 cost" },
  home: ["location"],
};
const widget = { ...body, id, revision: 1 };

function api(status: number, answer: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const send = async (path: unknown, init?: RequestInit) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(answer), { status });
  };
  return {
    widgets: createHomeWidgetsApi(send),
    pins: createHomePinsApi(send),
    calls,
  };
}

it("lists and saves a person's widgets at the open site", async () => {
  const list = api(200, { widgets: [widget] });
  assert.deepEqual(await list.widgets.list("s 1"), {
    ok: true,
    value: [widget],
  });
  const save = api(200, widget);
  assert.deepEqual(await save.widgets.save("s 1", id, body), {
    ok: true,
    value: widget,
  });
  assert.deepEqual(
    [...list.calls, ...save.calls],
    [
      ["GET", "/api/sites/s%201/home-widgets", null],
      ["PUT", `/api/sites/s%201/home-widgets/${id}`, body],
    ],
  );
});

it("reads and changes Home's filters, and one pin's own", async () => {
  const home = api(200, { filters: { location } });
  const value = { location };
  assert.deepEqual(await home.widgets.filters("s1"), { ok: true, value });
  const changes = { location, crew: null };
  assert.deepEqual(await home.widgets.setFilters("s1", changes), {
    ok: true,
    value,
  });

  const rules = { location: { from: "own", value: location } } as const;
  const pin = {
    id,
    kind: "pm_compliance",
    view_id: location,
    link: "linked",
    state: "available",
    name: "PMs",
    settings: openingPmComplianceView,
    filters: rules,
  };
  const one = api(200, pin);
  assert.deepEqual(await one.pins.setFilters("s1", id, rules), {
    ok: true,
    value: pin,
  });
  assert.deepEqual(
    [...home.calls, ...one.calls],
    [
      ["GET", "/api/sites/s1/home-filters", null],
      ["PATCH", "/api/sites/s1/home-filters", { filters: changes }],
      ["PATCH", `/api/sites/s1/home-pins/${id}/filters`, { filters: rules }],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "changed"],
    [409, "record_not_here"],
  ] as const)
    assert.partialDeepStrictEqual(
      await api(status, { error }).widgets.save("s1", id, body),
      { ok: false, error: { error } },
    );
  const untitled = { ...widget, chart: { ...widget.chart, title: null } };
  assert.partialDeepStrictEqual(
    await api(200, { widgets: [untitled] }).widgets.list("s1"),
    { ok: false, error: { error: "server_error" } },
  );
});
