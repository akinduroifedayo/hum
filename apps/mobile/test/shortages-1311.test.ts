import assert from "node:assert/strict";
import { it } from "node:test";
import { openingBacklogView } from "@hum/session";
import { shortagesRead } from "../src/home/monitor-api.ts";

const SERVER = "https://hum.example.test";
const SITE = "10000000-0000-4000-8000-000000000001";
const reading = {
  site_id: SITE,
  as_of: "2026-12-22T15:00:00.000Z",
  filters: openingBacklogView.filters,
  data: { today: "2026-12-22", shortages: [], kits: [], deliveries: null },
};

function read(status: number, body: unknown, calls: string[] = []) {
  const send = shortagesRead(SERVER, "token", SITE, {
    fetch: async (url, init) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push(`${init.method ?? "GET"} ${url}`);
      return new Response(JSON.stringify(body), { status });
    },
  });
  return send(new AbortController().signal);
}

it("reads this site's shortages", async () => {
  const calls: string[] = [];
  assert.deepEqual(await read(200, reading, calls), {
    kind: "ok",
    value: reading,
  });
  assert.deepEqual(calls, [
    `GET ${SERVER}/api/sites/${SITE}/monitor/shortages`,
  ]);
});

it("tells a lost session, a lost role, another site's answer and a failure apart", async () => {
  const cases: [status: number, body: unknown, answer: unknown][] = [
    [401, { error: "session_ended" }, { kind: "lost", loss: "session" }],
    [403, { error: "role_refused" }, { kind: "lost", loss: "access" }],
    [
      200,
      { ...reading, site_id: "elsewhere" },
      { kind: "failed", reason: "failed" },
    ],
    [500, null, { kind: "failed", reason: "failed" }],
  ];
  for (const [status, body, answer] of cases)
    assert.deepEqual(await read(status, body), answer);
});
