import assert from "node:assert/strict";
import { it } from "node:test";
import { backlogViewSettings, openingBacklogView } from "@hum/session";
import { createHomePinsApi } from "../src/home-pins-api.ts";

const id = "30000000-0000-4000-8000-000000000001";
const asked = {
  kind: "backlog",
  view_id: "20000000-0000-4000-8000-000000000001",
  link: "linked",
} as const;
const pin = {
  id,
  ...asked,
  state: "available",
  name: "Shift start",
  settings: backlogViewSettings(openingBacklogView),
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const pins = createHomePinsApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  });
  return { pins, calls };
}

it("lists, adds and removes a person's pins at the open site", async () => {
  const list = api(200, { pins: [pin] });
  assert.deepEqual(await list.pins.list("s 1"), { ok: true, value: [pin] });
  const add = api(200, pin);
  assert.deepEqual(await add.pins.add("s 1", id, asked), {
    ok: true,
    value: pin,
  });
  const remove = api(204, null);
  assert.partialDeepStrictEqual(await remove.pins.remove("s 1", id), {
    ok: true,
  });
  assert.deepEqual(
    [...list.calls, ...add.calls, ...remove.calls],
    [
      ["GET", "/api/sites/s%201/home-pins", null],
      ["PUT", `/api/sites/s%201/home-pins/${id}`, asked],
      ["DELETE", `/api/sites/s%201/home-pins/${id}`, {}],
    ],
  );
});

it("tells lost access from a failed read and an answer it can't read", async () => {
  assert.deepEqual(await api(404, { error: "not_found" }).pins.list("s1"), {
    ok: false,
    error: { error: "not_found" },
  });
  assert.deepEqual(
    await api(409, { error: "home_pin_changed" }).pins.add("s1", id, asked),
    { ok: false, error: { error: "home_pin_changed" } },
  );
  for (const [status, body] of [
    [500, null],
    [200, { pins: [{ ...pin, settings: {} }] }],
  ] as const)
    assert.partialDeepStrictEqual(await api(status, body).pins.list("s1"), {
      ok: false,
      error: { error: "server_error" },
    });
});
