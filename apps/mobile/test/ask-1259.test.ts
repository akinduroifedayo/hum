import assert from "node:assert/strict";
import { it } from "node:test";
import type { AskRequest } from "@hum/session";
import { askApi } from "../src/ask/api.ts";

const SERVER = "https://hum.example.test";
const SITE = "00000000-0000-4000-8000-000000000d02";
const request: AskRequest = {
  scope: { source: "asset", id: "00000000-0000-4000-8000-0000000000a1" },
  access: "stamp",
  questions: ["show jobs"],
};

const answering = (status: number, body: unknown) =>
  askApi(SERVER, "sample-token", {
    fetch: async () => Response.json(body, { status }),
  }).ask(SITE, request);

it("sends the whole thread to its own site with the person's session", async () => {
  const sent: unknown[] = [];
  const api = askApi(SERVER, "sample-token", {
    fetch: async (url, init) => {
      sent.push([
        url,
        init.method,
        new Headers(init.headers).get("authorization"),
        JSON.parse(String(init.body)),
      ]);
      return Response.json({ state: "ai_off" });
    },
  });
  assert.deepEqual(await api.ask(SITE, request), { state: "ai_off" });
  assert.deepEqual(sent, [
    [`${SERVER}/api/sites/${SITE}/ask`, "POST", "Bearer sample-token", request],
  ]);
});

it("tells lost access and a lost session from no answer", async () => {
  assert.deepEqual(await answering(404, { error: "not_found" }), {
    state: "no_access",
  });
  assert.deepEqual(await answering(401, { error: "signed_out" }), {
    state: "signed_out",
    error: "signed_out",
  });
  for (const [status, body] of [
    [503, {}],
    [400, { error: "bad_request" }],
    [200, { state: "ready", names: ["Filler F-1"] }],
  ] as const)
    assert.deepEqual(await answering(status, body), { state: "unverified" });
  const offline = askApi(SERVER, "sample-token", {
    fetch: async () => {
      throw new TypeError("Network request failed");
    },
  });
  assert.deepEqual(await offline.ask(SITE, request), { state: "unverified" });
});
