import assert from "node:assert/strict";
import { it } from "node:test";
import { backlogViewSettings, openingBacklogView } from "@hum/session";
import { backlogViewsApi } from "../src/backlog/views-api.ts";

const SERVER = "https://hum.example.test";
const saved = {
  id: "20000000-0000-4000-8000-000000000001",
  revision: 1,
  name: "Shift start",
  settings: backlogViewSettings(openingBacklogView),
};
const { id, ...asked } = saved;

function api(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const views = backlogViewsApi(SERVER, "token", "s 1", {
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
  return { views, calls };
}

it("lists, saves and removes a person's views at the open site", async () => {
  const list = api(200, { views: [saved] });
  assert.deepEqual(await list.views.list(), { kind: "ok", value: [saved] });
  const save = api(200, saved);
  assert.deepEqual(await save.views.save(id, asked), {
    kind: "ok",
    value: saved,
  });
  const remove = api(204, null);
  assert.partialDeepStrictEqual(await remove.views.remove(id), { kind: "ok" });
  const path = `${SERVER}/api/sites/s%201/backlog-views`;
  assert.deepEqual(
    [...list.calls, ...save.calls, ...remove.calls],
    [
      ["GET", path, null],
      ["PUT", `${path}/${id}`, asked],
      ["DELETE", `${path}/${id}`, {}],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [404, "not_found"],
    [409, "backlog_view_changed"],
    [409, "backlog_view_name_taken"],
  ] as const)
    assert.deepEqual(await api(status, { error }).views.save(id, asked), {
      kind: "refused",
      error: { error },
    });
  assert.deepEqual(
    await api(200, { views: [{ ...saved, settings: {} }] }).views.list(),
    { kind: "unreachable" },
  );
});
