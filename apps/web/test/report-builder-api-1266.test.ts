import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart, reportTemplateOf } from "@hum/session";
import { createReportBuilderApi } from "../src/report-builder-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const chart = newReportChart(id, "backlog_count");
const asked = { name: "Backlog", revision: 0, definition: { charts: [chart] } };
const saved = { ...asked, id, revision: 1, access: "owner" };
const running = {
  id,
  report_id: null,
  name: "Backlog",
  state: "running",
  progress: { done: 0, total: 1 },
  started_at: "2026-12-22T08:00:00.000Z",
  finished_at: null,
  results: null,
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const reports = createReportBuilderApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { reports, calls };
}

it("reaches each report route and reads its answer", async () => {
  const list = api(200, { reports: [saved] });
  assert.deepEqual(await list.reports.list("s 1"), {
    ok: true,
    value: [saved],
  });
  const one = api(200, saved);
  assert.deepEqual(await one.reports.open("s 1", id), {
    ok: true,
    value: saved,
  });
  await one.reports.save("s 1", id, asked);
  const definition = reportTemplateOf(asked.definition, () => id);
  const template = { ...asked, id, revision: 1, definition };
  const templates = api(200, { templates: [template] });
  assert.deepEqual(await templates.reports.templates("s 1"), {
    ok: true,
    value: [template],
  });
  const run = api(202, running);
  const source = { kind: "report", report_id: id, view_id: null } as const;
  assert.deepEqual(await run.reports.start("s 1", id, source), {
    ok: true,
    value: running,
  });
  await run.reports.run("s 1", id);
  await run.reports.cancel("s 1", id);
  assert.deepEqual(
    [...list.calls, ...one.calls, ...templates.calls, ...run.calls],
    [
      ["GET", "/api/sites/s%201/reports", null],
      ["GET", `/api/sites/s%201/reports/${id}`, null],
      ["PUT", `/api/sites/s%201/reports/${id}`, asked],
      ["GET", "/api/sites/s%201/report-templates", null],
      ["POST", "/api/sites/s%201/report-runs", { id, source }],
      ["GET", `/api/sites/s%201/report-runs/${id}`, null],
      ["POST", `/api/sites/s%201/report-runs/${id}/cancel`, {}],
    ],
  );
});

it("asks for one page of a chart's records, or of one group's", async () => {
  const page = { source: "backlog", rows: [], next: 40 };
  const { reports, calls } = api(200, page);
  assert.deepEqual(
    await reports.evidence("s 1", id, id, { from: 0, limit: 20 }),
    { ok: true, value: page },
  );
  for (const key of ["in_progress", null])
    await reports.evidence("s1", id, id, {
      group: { key },
      from: 20,
      limit: 20,
    });
  await reports.evidence("s1", id, id, {
    period: "previous",
    group: { key: "3" },
    from: 0,
    limit: 20,
  });
  const at = `report-runs/${id}/evidence?chart=${id}`;
  assert.deepEqual(
    calls.map(([, path]) => path),
    [
      `/api/sites/s%201/${at}&from=0&limit=20`,
      `/api/sites/s1/${at}&from=20&limit=20&group=in_progress`,
      `/api/sites/s1/${at}&from=20&limit=20&group=`,
      `/api/sites/s1/${at}&from=0&limit=20&period=previous&group=3`,
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "changed"],
    [409, "name_taken"],
    [409, "record_not_here"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).reports.save("s1", id, asked),
      {
        ok: false,
        error: { error },
      },
    );
  const broken = api(200, {
    ...saved,
    definition: { charts: [{ ...chart, measure: "unknown" }] },
  });
  assert.partialDeepStrictEqual(await broken.reports.open("s1", id), {
    ok: false,
    error: { error: "server_error" },
  });
});
