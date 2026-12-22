import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart, type TrashReport } from "@hum/session";
import { createReportBuilderApi } from "../src/report-builder-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const linking = "20000000-0000-4000-8000-000000000002";
const trashed = {
  id,
  name: "Backlog",
  deleted_at: "2026-12-01T08:00:00.000Z",
  expires_at: "2026-12-31T08:00:00.000Z",
};
const report = {
  id,
  revision: 3,
  name: "Backlog",
  definition: { charts: [newReportChart(linking, "backlog_count")] },
  access: "owner",
};
const deletion = {
  revision: 1,
  dependents: [
    {
      kind: "link",
      id: linking,
      name: "Line repairs",
      actions: ["leave", "remove"],
    },
  ],
};
const asked: TrashReport = {
  revision: 1,
  choices: [{ kind: "link", id: linking, action: "remove" }],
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

it("previews a deletion, trashes, lists and restores", async () => {
  const previewing = api(200, deletion);
  assert.deepEqual(await previewing.reports.dependents("s 1", id), {
    ok: true,
    value: deletion,
  });
  const trashing = api(200, trashed);
  assert.deepEqual(await trashing.reports.trash("s 1", id, asked), {
    ok: true,
    value: trashed,
  });
  const listing = api(200, { trashed: [trashed] });
  assert.deepEqual(await listing.reports.trashed("s 1"), {
    ok: true,
    value: [trashed],
  });
  const restoring = api(200, report);
  assert.deepEqual(await restoring.reports.restoreTrashed("s 1", id), {
    ok: true,
    value: report,
  });
  assert.deepEqual(
    [
      ...previewing.calls,
      ...trashing.calls,
      ...listing.calls,
      ...restoring.calls,
    ],
    [
      ["GET", `/api/sites/s%201/reports/${id}/dependents`, null],
      ["POST", `/api/sites/s%201/reports/${id}/trash`, asked],
      ["GET", "/api/sites/s%201/report-trash", null],
      ["POST", `/api/sites/s%201/report-trash/${id}/restore`, {}],
    ],
  );
});

it("passes on why a deletion or restore was refused", async () => {
  for (const error of ["changed", "replacement_refused"])
    assert.deepEqual(await api(409, { error }).reports.trash("s1", id, asked), {
      ok: false,
      error: { error },
    });
  assert.deepEqual(
    await api(409, { error: "name_taken" }).reports.restoreTrashed("s1", id),
    { ok: false, error: { error: "name_taken" } },
  );
});
