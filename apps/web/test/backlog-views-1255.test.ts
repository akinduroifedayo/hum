import assert from "node:assert/strict";
import { it } from "node:test";
import { backlogViewSettings, openingBacklogView } from "@hum/session";
import { createBacklogViewsApi } from "../src/backlog-views-api.ts";

const saved = {
  id: "20000000-0000-4000-8000-000000000001",
  revision: 1,
  name: "Shift start",
  settings: backlogViewSettings(openingBacklogView),
};
const { id, ...asked } = saved;

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const views = createBacklogViewsApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  });
  return { views, calls };
}

it("lists, saves and removes a person's views at the open site", async () => {
  const list = api(200, { views: [saved] });
  assert.deepEqual(await list.views.list("s 1"), { ok: true, value: [saved] });
  const save = api(200, saved);
  assert.deepEqual(await save.views.save("s 1", id, asked), {
    ok: true,
    value: saved,
  });
  const remove = api(204, null);
  assert.partialDeepStrictEqual(await remove.views.remove("s 1", id), {
    ok: true,
  });
  assert.deepEqual(
    [...list.calls, ...save.calls, ...remove.calls],
    [
      ["GET", "/api/sites/s%201/backlog-views", null],
      ["PUT", `/api/sites/s%201/backlog-views/${id}`, asked],
      ["DELETE", `/api/sites/s%201/backlog-views/${id}`, {}],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "backlog_view_changed"],
    [409, "backlog_view_name_taken"],
  ] as const)
    assert.deepEqual(await api(status, { error }).views.save("s1", id, asked), {
      ok: false,
      error: { error },
    });
  const { sort: _, ...unsorted } = saved.settings;
  const broken = api(200, { views: [{ ...saved, settings: unsorted }] });
  assert.partialDeepStrictEqual(await broken.views.list("s1"), {
    ok: false,
    error: { error: "server_error" },
  });
});
