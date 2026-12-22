import assert from "node:assert/strict";
import { it } from "node:test";
import type { SavedReportHandover, SaveReportHandover } from "@hum/session";
import { createReportHandoverApi } from "../src/report-handover-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const run = "20000000-0000-4000-8000-000000000002";
const line = "20000000-0000-4000-8000-000000000003";
const saved: SavedReportHandover = {
  id,
  revision: 1,
  report_id: null,
  summary: [
    {
      id: line,
      chart: id,
      group: null,
      run,
      evidence: {
        measure: "backlog_count",
        grouping: null,
        filters: { asset: null },
        range: null,
        figure: { value: 3, records: 3, counted: 3 },
      },
      decision: "drafted",
      note: null,
    },
  ],
  withheld: [],
  commentary: "Two people short.",
};
const asked: SaveReportHandover = {
  report_id: null,
  run,
  revision: 1,
  commentary: "Two people short.",
  decisions: [{ line, decision: "confirmed", note: null }],
};

function api(status: number, body: unknown) {
  const calls: [string | undefined, string, unknown][] = [];
  const handovers = createReportHandoverApi(async (path, init) => {
    calls.push([
      init?.method,
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  });
  return { handovers, calls };
}

it("saves, opens, drafts, lists and discards a handover", async () => {
  const one = `/api/sites/s%201/report-handovers/${id}`;
  const ok = { ok: true, value: saved };
  const { handovers, calls } = api(200, saved);
  assert.deepEqual(await handovers.save("s 1", id, asked), ok);
  assert.deepEqual(await handovers.open("s 1", id, run), ok);
  assert.deepEqual(await handovers.open("s 1", id, null), ok);
  assert.deepEqual(calls, [
    ["PUT", one, asked],
    ["GET", `${one}?run=${run}`, null],
    ["GET", one, null],
  ]);

  const drafting = api(200, { handover: saved });
  assert.deepEqual(await drafting.handovers.draft("s 1", id, run), {
    ok: true,
    value: { handover: saved },
  });
  assert.deepEqual(drafting.calls, [["POST", `${one}/summary`, { run }]]);

  const entry = {
    id,
    report_id: null,
    updated_at: "2026-12-22T08:00:00.000Z",
  };
  const listing = api(200, { handovers: [entry] });
  assert.deepEqual(await listing.handovers.list("s 1"), {
    ok: true,
    value: [entry],
  });
  const discarding = api(204, null);
  assert.deepEqual(await discarding.handovers.discard("s 1", id), {
    ok: true,
    value: undefined,
  });
  assert.deepEqual(
    [...listing.calls, ...discarding.calls],
    [
      ["GET", "/api/sites/s%201/report-handovers", null],
      ["DELETE", one, {}],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  const refused = api(409, { error: "unsupported_figure" });
  assert.deepEqual(await refused.handovers.save("s1", id, asked), {
    ok: false,
    error: { error: "unsupported_figure" },
  });
  const wordy = api(200, { ...saved, text: "Backlog fell to 7" });
  assert.deepEqual(await wordy.handovers.open("s1", id, run), {
    ok: false,
    error: { error: "server_error", status: 200 },
  });
});
