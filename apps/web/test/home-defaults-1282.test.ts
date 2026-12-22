import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type HomeDefault,
  type HomeStartAnswer,
  openingPmComplianceView,
} from "@hum/session";
import { createHomeDefaultsApi } from "../src/home-defaults-api.ts";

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
  has_own: false,
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const home = createHomeDefaultsApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
    });
  });
  return { home, calls };
}

it("reads the start, previews and chooses", async () => {
  const starts = api(200, answer);
  const choice = { kind: "default", id: ID, revision: 2 } as const;
  assert.deepEqual(await starts.home.start("s 1"), { ok: true, value: answer });
  assert.deepEqual(await starts.home.choose("s 1", choice), {
    ok: true,
    value: answer,
  });
  assert.deepEqual(starts.calls, [
    ["GET", "/api/sites/s%201/home-start", null],
    ["PUT", "/api/sites/s%201/home-start", choice],
  ]);
  const one = api(200, whole);
  assert.deepEqual(await one.home.preview("s 1", ID), {
    ok: true,
    value: whole,
  });
  assert.deepEqual(one.calls, [
    ["GET", `/api/sites/s%201/home-defaults/${ID}`, null],
  ]);
});

it("lists, publishes and withdraws", async () => {
  const path = "/api/sites/s1/home-defaults";
  const list = api(200, { defaults: [whole] });
  assert.deepEqual(await list.home.list("s1"), { ok: true, value: [whole] });
  assert.deepEqual(list.calls, [["GET", path, null]]);
  const { id, ...input } = whole;
  const one = api(200, whole);
  assert.deepEqual(await one.home.publish("s1", id, input), {
    ok: true,
    value: whole,
  });
  assert.deepEqual(one.calls, [["PUT", `${path}/${ID}`, input]]);
  const gone = api(204, null);
  assert.equal((await gone.home.withdraw("s1", ID, 2)).ok, true);
  assert.deepEqual(
    gone.calls.map(([method, to]) => [method, to]),
    [["DELETE", `${path}/${ID}?revision=2`]],
  );
});

it("tells lost access and a changed default from a failed read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "home_default_changed"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).home.choose("s1", { kind: "own" }),
      { ok: false, error: { error } },
    );
  for (const [status, body] of [
    [500, null],
    [200, { ...answer, start: { kind: "tour" } }],
  ] as const)
    assert.deepEqual(await api(status, body).home.start("s1"), {
      ok: false,
      error: { error: "server_error", status },
    });
});
