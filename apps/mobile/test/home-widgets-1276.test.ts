import assert from "node:assert/strict";
import { it } from "node:test";
import {
  newReportChart,
  openingPmComplianceView,
  type SaveHomeWidget,
} from "@hum/session";
import { homePinsApi } from "../src/home/pins-api.ts";
import { homeWidgetsApi } from "../src/home/widgets-api.ts";

const SERVER = "https://hum.example.test";
const AT = `${SERVER}/api/sites/s%201`;
const id = "30000000-0000-4000-8000-000000000001";
const location = "20000000-0000-4000-8000-000000000001";
const RUN = "40000000-0000-4000-8000-000000000001";
const body: SaveHomeWidget = {
  revision: 0,
  chart: { ...newReportChart(id, "cost_total"), title: "Line 3 cost" },
  home: ["location"],
};
const widget = { ...body, id, revision: 1 };
const run = {
  id: RUN,
  report_id: null,
  name: "Line 3 cost",
  state: "running",
  progress: { done: 0, total: 1 },
  started_at: "2026-12-22T08:00:00.000Z",
  finished_at: null,
  results: null,
};

function api(status: number, answer: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const options = {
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
  };
  return {
    widgets: homeWidgetsApi(SERVER, "token", "s 1", options),
    pins: homePinsApi(SERVER, "token", "s 1", options),
    calls,
  };
}

it("lists and saves a person's widgets at the open site", async () => {
  const list = api(200, { widgets: [widget] });
  assert.deepEqual(await list.widgets.list(), { kind: "ok", value: [widget] });
  const save = api(200, widget);
  assert.deepEqual(await save.widgets.save(id, body), {
    kind: "ok",
    value: widget,
  });
  assert.deepEqual(
    [...list.calls, ...save.calls],
    [
      ["GET", `${AT}/home-widgets`, null],
      ["PUT", `${AT}/home-widgets/${id}`, body],
    ],
  );
});

it("reads and changes Home's filters, and one pin's own", async () => {
  const home = api(200, { filters: { location } });
  const value = { location };
  assert.deepEqual(await home.widgets.filters(), { kind: "ok", value });
  const changes = { location, crew: null };
  assert.deepEqual(await home.widgets.setFilters(changes), {
    kind: "ok",
    value,
  });
  const rules = { location: { from: "home" } } as const;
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
  assert.deepEqual(await one.pins.setFilters(id, rules), {
    kind: "ok",
    value: pin,
  });
  assert.deepEqual(
    [...home.calls, ...one.calls],
    [
      ["GET", `${AT}/home-filters`, null],
      ["PATCH", `${AT}/home-filters`, { filters: changes }],
      ["PATCH", `${AT}/home-pins/${id}/filters`, { filters: rules }],
    ],
  );
});

it("prepares widgets, follows and stops the run, and reads the records behind one", async () => {
  const going = api(200, run);
  for (const answer of [
    await going.widgets.start(RUN, [id]),
    await going.widgets.run(RUN),
    await going.widgets.cancel(RUN),
  ])
    assert.partialDeepStrictEqual(answer, { kind: "ok", value: { id: RUN } });
  const records = api(200, {
    source: "maintenance_cost",
    rows: [],
    next: null,
  });
  for (const group of [undefined, { key: null }, { key: "a b+c" }])
    assert.partialDeepStrictEqual(
      await records.widgets.evidence(RUN, id, { group, from: 0, limit: 20 }),
      { kind: "ok" },
    );
  const evidence = `${AT}/report-runs/${RUN}/evidence?chart=${id}&from=0&limit=20`;
  assert.deepEqual(
    [...going.calls, ...records.calls],
    [
      [
        "POST",
        `${AT}/report-runs`,
        { id: RUN, source: { kind: "home", widgets: [id] } },
      ],
      ["GET", `${AT}/report-runs/${RUN}`, null],
      ["POST", `${AT}/report-runs/${RUN}/cancel`, {}],
      ["GET", evidence, null],
      ["GET", `${evidence}&group=`, null],
      ["GET", `${evidence}&group=a+b%2Bc`, null],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [404, "not_found"],
    [409, "changed"],
  ] as const)
    assert.deepEqual(await api(status, { error }).widgets.save(id, body), {
      kind: "refused",
      error: { error },
    });
  const untitled = { ...widget, chart: { ...widget.chart, title: null } };
  assert.deepEqual(await api(200, { widgets: [untitled] }).widgets.list(), {
    kind: "unreachable",
  });
});
