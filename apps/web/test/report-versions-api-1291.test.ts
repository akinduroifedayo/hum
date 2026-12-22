import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart } from "@hum/session";
import { createReportBuilderApi } from "../src/report-builder-api.ts";

const report = "20000000-0000-4000-8000-000000000002";
const draftId = "20000000-0000-4000-8000-000000000003";
const chart = newReportChart(
  "20000000-0000-4000-8000-000000000001",
  "backlog_count",
);
const summary = {
  revision: 1,
  name: "Backlog",
  at: "2026-12-22T08:00:00.000Z",
  by: "Sample Owner",
  changes: null,
};
const version = { ...summary, definition: { charts: [chart] } };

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

it("lists, opens and restores a report's versions", async () => {
  const all = `/api/sites/s%201/reports/${report}/versions`;
  const page = { versions: [summary], next: 1 };
  const listing = api(200, page);
  assert.deepEqual(await listing.reports.versions("s 1", report), {
    ok: true,
    value: page,
  });
  await listing.reports.versions("s 1", report, 51);
  const opening = api(200, version);
  assert.deepEqual(await opening.reports.version("s 1", report, 1), {
    ok: true,
    value: version,
  });
  const restore = { draft_id: draftId, base: 2, revision: 0 };
  const draft = {
    id: draftId,
    report_id: report,
    base: 2,
    revision: 1,
    name: "Backlog",
    definition: version.definition,
  };
  const restoring = api(200, draft);
  assert.deepEqual(await restoring.reports.restore("s 1", report, 1, restore), {
    ok: true,
    value: draft,
  });
  assert.deepEqual(
    [...listing.calls, ...opening.calls, ...restoring.calls],
    [
      ["GET", all, null],
      ["GET", `${all}?before=51`, null],
      ["GET", `${all}/1`, null],
      ["POST", `${all}/1/restore`, restore],
    ],
  );
});

it("passes on why a version was refused", async () => {
  for (const [status, error] of [
    [403, "access_refused"],
    [404, "not_found"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).reports.versions("s1", report),
      {
        ok: false,
        error: { error },
      },
    );
});
