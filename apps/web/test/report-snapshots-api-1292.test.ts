import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart, type ReportSnapshot } from "@hum/session";
import { createReportSnapshotsApi } from "../src/report-snapshots-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const report = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const run = "20000000-0000-4000-8000-000000000004";
const chart = newReportChart(id, "backlog_count");
const snapshot: ReportSnapshot = {
  id,
  report_id: report,
  name: "Before the shutdown",
  prepared_at: "2026-12-22T08:00:00.000Z",
  captured_at: "2026-12-22T08:05:00.000Z",
  captured_by: { person_id: person, name: "Sample Owner" },
  mine: true,
  content: {
    definition: { charts: [chart] },
    results: [
      {
        source: "unavailable",
        chart,
        as_of: "2026-12-22T08:00:00.000Z",
        reason: "incomplete_history",
      },
    ],
  },
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const snapshots = createReportSnapshotsApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { snapshots, calls };
}

it("captures a run, lists a report's snapshots and opens one", async () => {
  const asked = { name: snapshot.name, run_id: run };
  const one = api(200, snapshot);
  const whole = { ok: true, value: snapshot };
  assert.deepEqual(await one.snapshots.capture("s 1", id, asked), whole);
  assert.deepEqual(await one.snapshots.open("s 1", id), whole);
  const { content: _, ...head } = snapshot;
  const all = api(200, { snapshots: [head] });
  assert.deepEqual(await all.snapshots.list("s 1", report), {
    ok: true,
    value: [head],
  });
  assert.deepEqual(
    [...one.calls, ...all.calls],
    [
      ["PUT", `/api/sites/s%201/report-snapshots/${id}`, asked],
      ["GET", `/api/sites/s%201/report-snapshots/${id}`, null],
      ["GET", `/api/sites/s%201/reports/${report}/snapshots`, null],
    ],
  );
});

it("pages through the records behind a chart", async () => {
  const page = { source: "backlog", rows: [], next: null };
  const { snapshots, calls } = api(200, page);
  assert.deepEqual(
    await snapshots.evidence("s1", id, chart.id, {
      group: { key: null },
      from: 100,
      limit: 50,
    }),
    { ok: true, value: page },
  );
  assert.deepEqual(calls, [
    [
      "GET",
      `/api/sites/s1/report-snapshots/${id}/evidence?chart=${chart.id}&from=100&limit=50&group=`,
      null,
    ],
  ]);
});

it("lists, names and takes away one reader", async () => {
  const reader = { person_id: person, name: "Sample Reader" };
  const { snapshots, calls } = api(200, { readers: [reader] });
  const listed = { ok: true, value: [reader] };
  assert.deepEqual(await snapshots.readers("s1", id), listed);
  assert.deepEqual(await snapshots.addReader("s1", id, person), listed);
  assert.deepEqual(await snapshots.removeReader("s1", id, person), listed);
  const all = `/api/sites/s1/report-snapshots/${id}/readers`;
  assert.deepEqual(
    calls.map(([method, path]) => [method, path]),
    [
      ["GET", all],
      ["PUT", `${all}/${person}`],
      ["DELETE", `${all}/${person}`],
    ],
  );
});

it("passes on why a capture was refused", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "nothing_to_capture"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).snapshots.capture("s1", id, {
        name: "Late",
        run_id: run,
      }),
      { ok: false, error: { error } },
    );
});
