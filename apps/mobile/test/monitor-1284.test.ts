import assert from "node:assert/strict";
import { it } from "node:test";
import { openingBacklogView } from "@hum/session";
import { monitorApi } from "../src/home/monitor-api.ts";

const SERVER = "https://hum.example.test";
const SITE = "10000000-0000-4000-8000-000000000001";
const ASSET = "20000000-0000-4000-8000-000000000001";
const PIN = "40000000-0000-4000-8000-000000000001";
const filters = { ...openingBacklogView.filters, asset: ASSET };
const reading = (data: unknown, applied: unknown) => ({
  site_id: SITE,
  as_of: "2026-12-22T15:00:00.000Z",
  filters: applied,
  data,
});
const maintenance = reading({ today: "2026-12-22", rows: [] }, filters);
const signal = () => new AbortController().signal;

function api(status: number, body: unknown) {
  const calls: [method: string, url: string][] = [];
  const reads = monitorApi(SERVER, "token", SITE, {
    fetch: async (url, init) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([init.method ?? "GET", url]);
      return new Response(JSON.stringify(body), { status });
    },
  });
  return { reads, calls };
}

it("reads one widget with its filters, and one pin", async () => {
  const one = api(200, maintenance);
  assert.deepEqual(await one.reads.widget("maintenance", filters, signal()), {
    kind: "ok",
    value: maintenance,
  });
  const pin = {
    id: PIN,
    kind: "backlog",
    view_id: ASSET,
    link: "linked",
    state: "source_removed",
  };
  const body = reading(
    { pin, home: { asset: ASSET }, backlog: null, compliance: null },
    openingBacklogView.filters,
  );
  const pinned = api(200, body);
  assert.deepEqual(await pinned.reads.pin(PIN, signal()), {
    kind: "ok",
    value: body,
  });
  assert.deepEqual(
    [...one.calls, ...pinned.calls],
    [
      ["GET", `${SERVER}/api/sites/${SITE}/monitor/maintenance?asset=${ASSET}`],
      ["GET", `${SERVER}/api/sites/${SITE}/monitor/pins/${PIN}`],
    ],
  );
});

it("tells a lost session, lost access, a failure and no connection apart", async () => {
  const read = (status: number, body: unknown) =>
    api(status, body).reads.widget("maintenance", filters, signal());
  assert.deepEqual(await read(401, { error: "session_ended" }), {
    kind: "lost",
    loss: "session",
  });
  assert.deepEqual(await read(404, { error: "not_found" }), {
    kind: "lost",
    loss: "access",
  });
  for (const [status, body] of [
    [500, null],
    [200, { ...maintenance, filters: openingBacklogView.filters }],
  ] as const)
    assert.deepEqual(await read(status, body), {
      kind: "failed",
      reason: "failed",
    });
  const offline = monitorApi(SERVER, "token", SITE, {
    fetch: async () => {
      throw new TypeError("offline");
    },
  });
  assert.deepEqual(await offline.widget("maintenance", filters, signal()), {
    kind: "failed",
    reason: "no_connection",
  });
});
