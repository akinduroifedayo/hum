import assert from "node:assert/strict";
import { it } from "node:test";
import { backlogViewSettings, openingBacklogView } from "@hum/session";
import { homePinsApi } from "../src/home/pins-api.ts";

const SERVER = "https://hum.example.test";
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
  const calls: [method: string, url: string, body: unknown][] = [];
  const pins = homePinsApi(SERVER, "token", "s 1", {
    fetch: async (url, init) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([
        init.method ?? "GET",
        url,
        init.body ? JSON.parse(String(init.body)) : null,
      ]);
      return new Response(body === null ? null : JSON.stringify(body), {
        status,
      });
    },
  });
  return { pins, calls };
}

it("lists, adds and removes a person's pins at the open site", async () => {
  const list = api(200, { pins: [pin] });
  assert.deepEqual(await list.pins.list(), { kind: "ok", value: [pin] });
  const add = api(200, pin);
  assert.deepEqual(await add.pins.add(id, asked), { kind: "ok", value: pin });
  const remove = api(204, null);
  assert.partialDeepStrictEqual(await remove.pins.remove(id), { kind: "ok" });
  const path = `${SERVER}/api/sites/s%201/home-pins`;
  assert.deepEqual(
    [...list.calls, ...add.calls, ...remove.calls],
    [
      ["GET", path, null],
      ["PUT", `${path}/${id}`, asked],
      ["DELETE", `${path}/${id}`, {}],
    ],
  );
});

it("tells lost access from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [404, "not_found"],
    [409, "home_pin_changed"],
  ] as const)
    assert.deepEqual(await api(status, { error }).pins.add(id, asked), {
      kind: "refused",
      error: { error },
    });
  assert.deepEqual(
    await api(200, { pins: [{ ...pin, settings: {} }] }).pins.list(),
    { kind: "unreachable" },
  );
});
