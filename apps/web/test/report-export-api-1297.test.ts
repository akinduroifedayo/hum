import assert from "node:assert/strict";
import { it } from "node:test";
import { createReportExportApi } from "../src/report-export-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const run = "20000000-0000-4000-8000-000000000002";
const asked = {
  id,
  format: "pdf",
  handoff: "preview",
  charts: [id],
} as const;
const going = {
  id,
  run_id: run,
  format: "pdf",
  handoff: "preview",
  state: "preparing",
  record_count: 2,
  started_at: "2026-12-22T08:00:00.000Z",
  finished_at: null,
} as const;

it("starts, follows and cancels one export", async () => {
  const calls: unknown[] = [];
  const api = createReportExportApi(async (path, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push([init?.method, String(path), body]);
    return Response.json(going);
  });
  const answer = { ok: true, value: going };
  assert.deepEqual(await api.start("s 1", run, asked), answer);
  assert.deepEqual(await api.read("s 1", run, id), answer);
  assert.deepEqual(await api.cancel("s 1", run, id), answer);
  const at = `/api/sites/s%201/report-runs/${run}/exports`;
  assert.deepEqual(calls, [
    ["POST", at, asked],
    ["GET", `${at}/${id}`, null],
    ["POST", `${at}/${id}/cancel`, {}],
  ]);
});

it("lists the files of one run", async () => {
  const entry = {
    id,
    format: "pdf",
    handoff: "preview",
    handover: null,
    left_out: [run],
  };
  const calls: unknown[] = [];
  const api = createReportExportApi(async (path, init) => {
    calls.push([init?.method, String(path)]);
    return Response.json({ exports: [entry] });
  });
  assert.deepEqual(await api.list("s 1", run), { ok: true, value: [entry] });
  assert.deepEqual(calls, [
    ["GET", `/api/sites/s%201/report-runs/${run}/exports`],
  ]);
});

it("hands back a finished file as it came", async () => {
  const paths: string[] = [];
  const api = createReportExportApi(async (path) => {
    paths.push(String(path));
    return new Response("%PDF-sample", {
      headers: { "content-type": "application/pdf" },
    });
  });
  const made = await api.file("s1", run, id);
  assert.ok(made.ok);
  assert.equal(made.value.type, "application/pdf");
  assert.equal(await made.value.text(), "%PDF-sample");
  assert.deepEqual(paths, [
    `/api/sites/s1/report-runs/${run}/exports/${id}/file`,
  ]);
});

it("passes on why the server refused, and tells it from a lost connection", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "run_not_ready"],
    [409, "export_active"],
    [409, "export_not_ready"],
  ] as const) {
    const api = createReportExportApi(async () =>
      Response.json({ error }, { status }),
    );
    const refused = { ok: false, error: { error } };
    assert.deepEqual(await api.start("s1", run, asked), refused);
    assert.deepEqual(await api.file("s1", run, id), refused);
  }
  const offline = createReportExportApi(async () => {
    throw new TypeError("offline");
  });
  assert.deepEqual(await offline.file("s1", run, id), {
    ok: false,
    error: { error: "no_connection" },
  });
});
