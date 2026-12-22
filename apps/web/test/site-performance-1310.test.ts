import assert from "node:assert/strict";
import { it } from "node:test";
import { SITE_FIGURE_IDS } from "@hum/session/site-performance";
import { createSiteHomeReads } from "../src/site-performance-api.ts";

const scope = {
  site_id: "s 1",
  as_of: "2026-12-22T12:00:00.000Z",
  range: { from: "2026-11-23", to: "2026-12-22" },
  comparison: { from: "2026-10-24", to: "2026-11-22" },
};
const performance = {
  ...scope,
  figures: SITE_FIGURE_IDS.map((id) => ({ id, state: "failed" })),
};
const breakdown = {
  ...scope,
  measure: "backlog",
  figures: ["backlog_count", "backlog_hours"].map((id) => ({
    id,
    state: "read",
    value: 0,
    target: { state: "no_target_set" },
    change: { state: "no_data" },
    left_out: 0,
    definition: [],
    money: null,
  })),
  groups: [],
  jobs: [],
};

function reads(answer: (path: string) => [status: number, body: unknown]) {
  const calls: string[] = [];
  const api = createSiteHomeReads("s 1", async (path, init) => {
    calls.push(`${init?.method} ${path}`);
    const [status, body] = answer(String(path));
    return new Response(JSON.stringify(body), { status });
  });
  return { api, calls };
}

it("reads the figures, one breakdown and every page of approvals, only ever with GET", async () => {
  const { api, calls } = reads((path) =>
    path.includes("purchase-requests")
      ? [200, { requests: [], next: path.includes("before") ? null : "r/1" }]
      : [200, path.endsWith("/backlog") ? breakdown : performance],
  );
  assert.deepEqual(await api.performance(), { kind: "ok", value: performance });
  assert.deepEqual(await api.breakdown("backlog"), {
    kind: "ok",
    value: breakdown,
  });
  assert.deepEqual(await api.approvals(), {
    kind: "ok",
    value: { rows: [], complete: true },
  });
  assert.deepEqual(calls, [
    "GET /api/sites/s%201/performance",
    "GET /api/sites/s%201/performance/backlog",
    "GET /api/sites/s%201/purchase-requests",
    "GET /api/sites/s%201/purchase-requests?before=r%2F1",
  ]);
});

it("tells lost access from a failed read and an answer it can't read", async () => {
  for (const [status, body, kind] of [
    [404, { error: "not_found" }, "lost"],
    [401, { error: "session_ended" }, "lost"],
    [500, null, "failed"],
    [200, { ...performance, figures: [] }, "failed"],
  ] as const) {
    const { api } = reads(() => [status, body]);
    assert.deepEqual(await api.performance(), { kind });
  }
});

it("keeps no figures from another site's answer", async () => {
  const { api } = reads((path) => [
    200,
    {
      ...(path.endsWith("/backlog") ? breakdown : performance),
      site_id: "elsewhere",
    },
  ]);
  assert.deepEqual(await api.performance(), { kind: "failed" });
  assert.deepEqual(await api.breakdown("backlog"), { kind: "failed" });
});
