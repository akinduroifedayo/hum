import assert from "node:assert/strict";
import { it } from "node:test";
import { plainHomeDesign } from "@hum/session";
import { createHomeLayoutApi } from "../src/home-layout-api.ts";

const ID = "60000000-0000-4000-8000-000000000001";
const input = { revision: 3, placements: [], design: plainHomeDesign };
const draft = { surface: "web", layout_id: ID, ...input, to_add: [] };
const layout = { ...draft, inherited: false, has_draft: true };
const name = { id: ID, revision: 1, name: "Nights" };
const names = { layouts: [name], starting: ID, phone_starting: null };

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const home = createHomeLayoutApi(async (path, init) => {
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

it("reads, drafts, discards and saves a named layout", async () => {
  const whole = api(200, layout);
  const part = api(200, draft);
  const ok = { ok: true, value: layout };
  assert.deepEqual(await whole.home.read("s 1", ID), ok);
  assert.deepEqual(await whole.home.discardDraft("s 1", 3, ID), ok);
  assert.deepEqual(await whole.home.save("s 1", input, ID), ok);
  const okDraft = { ok: true, value: draft };
  assert.deepEqual(await part.home.draft("s 1", ID), okDraft);
  assert.deepEqual(await part.home.saveDraft("s 1", input, ID), okDraft);
  const path = "/api/sites/s%201/home-layouts/web";
  assert.deepEqual(whole.calls, [
    ["GET", `${path}?layout=${ID}`, null],
    ["DELETE", `${path}/draft?revision=3&layout=${ID}`, {}],
    ["PUT", `${path}?layout=${ID}`, input],
  ]);
  assert.deepEqual(part.calls, [
    ["GET", `${path}/draft?layout=${ID}`, null],
    ["PUT", `${path}/draft?layout=${ID}`, input],
  ]);
});

it("lists, names, removes and starts with a layout", async () => {
  const list = api(200, names);
  assert.deepEqual(await list.home.names("s 1"), { ok: true, value: names });
  assert.deepEqual(await list.home.start("s 1", ID), {
    ok: true,
    value: names,
  });
  const one = api(200, name);
  const change = { revision: 0, name: "Nights" };
  assert.deepEqual(await one.home.saveName("s 1", ID, change), {
    ok: true,
    value: name,
  });
  const gone = api(204, null);
  assert.equal((await gone.home.removeName("s 1", ID)).ok, true);
  const site = "/api/sites/s%201";
  assert.deepEqual(
    [...list.calls, ...one.calls, ...gone.calls],
    [
      ["GET", `${site}/home-layout-names`, null],
      ["PUT", `${site}/home-starting-layout`, { layout_id: ID }],
      ["PUT", `${site}/home-layout-names/${ID}`, change],
      ["DELETE", `${site}/home-layout-names/${ID}`, {}],
    ],
  );
});

it("tells lost access from a failed read of the names", async () => {
  assert.deepEqual(await api(404, { error: "not_found" }).home.names("s1"), {
    ok: false,
    error: { error: "not_found" },
  });
  for (const [status, body] of [
    [500, null],
    [200, { ...names, layouts: [] }],
  ] as const)
    assert.deepEqual(await api(status, body).home.names("s1"), {
      ok: false,
      error: { error: "server_error", status },
    });
});
