import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type HomeDefault,
  type HomeStartAnswer,
  openingPmComplianceView,
} from "@hum/session";
import { homeDefaultsApi } from "../src/home/defaults-api.ts";

const SERVER = "https://hum.example.test";
const ID = "30000000-0000-4000-8000-000000000001";
const whole: HomeDefault = {
  id: ID,
  revision: 2,
  name: "Weekday start",
  summary: "PM compliance first",
  audience: { level: "site" },
  widgets: [
    {
      kind: "pm_compliance",
      name: "PM compliance",
      size: "large",
      settings: openingPmComplianceView,
    },
  ],
};
const { widgets, ...card } = whole;
const answer: HomeStartAnswer = {
  start: { kind: "default", default: card },
  defaults: [card],
  has_own: true,
};

function api(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const home = homeDefaultsApi(SERVER, "token", "s 1", {
    fetch: async (url, init) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([
        init.method ?? "GET",
        url,
        init.body ? JSON.parse(String(init.body)) : null,
      ]);
      return new Response(JSON.stringify(body), { status });
    },
  });
  return { home, calls };
}

it("reads the start, previews and chooses", async () => {
  const starts = api(200, answer);
  const ok = { kind: "ok", value: answer };
  assert.deepEqual(await starts.home.start(), ok);
  assert.deepEqual(await starts.home.choose({ kind: "own" }), ok);
  const path = `${SERVER}/api/sites/s%201/home-start`;
  assert.deepEqual(starts.calls, [
    ["GET", path, null],
    ["PUT", path, { kind: "own" }],
  ]);
  const one = api(200, whole);
  assert.deepEqual(await one.home.preview(ID), { kind: "ok", value: whole });
  assert.deepEqual(one.calls, [
    ["GET", `${SERVER}/api/sites/s%201/home-defaults/${ID}`, null],
  ]);
});

it("tells lost access and a changed default from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [404, "not_found"],
    [409, "home_default_changed"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).home.choose({ kind: "own" }),
      { kind: "refused", error: { error } },
    );
  for (const [status, body] of [
    [500, null],
    [200, { ...answer, start: { kind: "tour" } }],
  ] as const)
    assert.deepEqual(await api(status, body).home.start(), {
      kind: "unreachable",
    });
});
