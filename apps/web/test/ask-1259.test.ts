import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type AskRequest,
  firstWeekQuestions,
  openingBacklogView,
} from "@hum/session";
import { createAskApi } from "../src/ask-api.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const request: AskRequest = {
  scope: { source: "asset", id: "00000000-0000-4000-8000-0000000000a1" },
  access: "stamp",
  questions: ["show jobs"],
};

const answering = (status: number, body: unknown) =>
  createAskApi(async () => Response.json(body, { status })).ask(SITE, request);

it("sends the whole thread to its own site", async () => {
  const sent: unknown[] = [];
  const api = createAskApi(async (path, init) => {
    sent.push([path, init?.method, JSON.parse(String(init?.body))]);
    return Response.json({ state: "changed" });
  });
  assert.deepEqual(await api.ask(SITE, request), { state: "changed" });
  assert.deepEqual(sent, [[`/api/sites/${SITE}/ask`, "POST", request]]);
});

it("tells lost access and a lost session from no answer", async () => {
  assert.deepEqual(await answering(404, { error: "not_found" }), {
    state: "no_access",
  });
  assert.deepEqual(await answering(401, { error: "session_ended" }), {
    state: "signed_out",
    error: "session_ended",
  });
  for (const [status, body] of [
    [500, {}],
    [400, { error: "bad_request" }],
    [200, { state: "ready", names: ["Filler F-1"] }],
  ] as const)
    assert.deepEqual(await answering(status, body), { state: "unverified" });
  const offline = createAskApi(async () => {
    throw new TypeError("Failed to fetch");
  });
  assert.deepEqual(await offline.ask(SITE, request), { state: "unverified" });
});

it("sends fixed intents to Hum for both first-week starters", async () => {
  const scope = {
    source: "first_week",
    filters: openingBacklogView.filters,
    from: null,
  } as const;
  const api = createAskApi(async (_, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)), {
      scope,
      access: null,
      questions: ["pms_off", "no_pm"],
    });
    return Response.json({ state: "changed" });
  });
  assert.deepEqual(
    await api.ask(SITE, {
      scope,
      access: null,
      questions: Object.values(firstWeekQuestions),
    }),
    { state: "changed" },
  );
});
