import assert from "node:assert/strict";
import { it } from "node:test";
import { createReportExportApi } from "../src/report-export-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const request = {
  format: "pdf",
  handoff: "preview",
  charts: [id],
} as const;

it("asks for a file and hands it back as it came", async () => {
  const calls: unknown[] = [];
  const make = createReportExportApi(async (path, init) => {
    calls.push([init?.method, String(path), JSON.parse(String(init?.body))]);
    return new Response("%PDF-sample", {
      headers: { "content-type": "application/pdf" },
    });
  });
  const made = await make("s 1", id, request);
  assert.ok(made.ok);
  assert.equal(made.value.type, "application/pdf");
  assert.equal(await made.value.text(), "%PDF-sample");
  assert.deepEqual(calls, [
    ["POST", `/api/sites/s%201/report-runs/${id}/exports`, request],
  ]);
});

it("passes on why the server refused", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "run_not_ready"],
    [409, "changed"],
  ] as const) {
    const make = createReportExportApi(async () =>
      Response.json({ error }, { status }),
    );
    assert.deepEqual(await make("s1", id, request), {
      ok: false,
      error: { error },
    });
  }
});

it("tells a cancelled export from a lost connection", async () => {
  const make = createReportExportApi(async (_, init) => {
    init?.signal?.throwIfAborted();
    throw new TypeError("offline");
  });
  const stop = new AbortController();
  stop.abort();
  assert.deepEqual(await make("s1", id, request, stop.signal), {
    ok: false,
    error: { error: "cancelled" },
  });
  assert.deepEqual(await make("s1", id, request), {
    ok: false,
    error: { error: "no_connection" },
  });
});
