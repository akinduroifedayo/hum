import assert from "node:assert/strict";
import { it } from "node:test";
import { plainHomeDesign } from "@hum/session";
import { homeLayoutApi } from "../src/home/layout-api.ts";

const SERVER = "https://hum.example.test";
const ID = "60000000-0000-4000-8000-000000000001";
const input = { revision: 3, placements: [], design: plainHomeDesign };
const draft = { surface: "phone", layout_id: ID, ...input, to_add: [] };
const layout = { ...draft, inherited: true, has_draft: true };
const name = { id: ID, revision: 1, name: "Nights" };
const names = { layouts: [name], starting: ID, phone_starting: null };

function api(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const home = homeLayoutApi(SERVER, "token", "s 1", {
    fetch: async (url, init) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([
        init.method ?? "GET",
        url,
        init.body ? JSON.parse(String(init.body)) : null,
      ]);
      return new Response(status === 204 ? null : JSON.stringify(body), {
        status,
      });
    },
  });
  return { home, calls };
}

it("reads, drafts, discards and saves a named layout", async () => {
  const whole = api(200, layout);
  const part = api(200, draft);
  const ok = { kind: "ok", value: layout };
  assert.deepEqual(await whole.home.read(ID), ok);
  assert.deepEqual(await whole.home.discardDraft(3, ID), ok);
  assert.deepEqual(await whole.home.save(input, ID), ok);
  const okDraft = { kind: "ok", value: draft };
  assert.deepEqual(await part.home.draft(ID), okDraft);
  assert.deepEqual(await part.home.saveDraft(input, ID), okDraft);
  const path = `${SERVER}/api/sites/s%201/home-layouts/phone`;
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
  const ok = { kind: "ok", value: names };
  assert.deepEqual(await list.home.names(), ok);
  assert.deepEqual(await list.home.start(null), ok);
  const one = api(200, name);
  const change = { revision: 0, name: "Nights" };
  assert.deepEqual(await one.home.saveName(ID, change), {
    kind: "ok",
    value: name,
  });
  const gone = api(204, null);
  assert.equal((await gone.home.removeName(ID)).kind, "ok");
  const site = `${SERVER}/api/sites/s%201`;
  assert.deepEqual(
    [...list.calls, ...one.calls, ...gone.calls],
    [
      ["GET", `${site}/home-layout-names`, null],
      ["PUT", `${site}/home-starting-layout`, { layout_id: null }],
      ["PUT", `${site}/home-layout-names/${ID}`, change],
      ["DELETE", `${site}/home-layout-names/${ID}`, {}],
    ],
  );
});

it("tells lost access from names it can't read", async () => {
  assert.deepEqual(await api(404, { error: "not_found" }).home.names(), {
    kind: "refused",
    error: { error: "not_found" },
  });
  assert.deepEqual(await api(200, { ...names, layouts: [] }).home.names(), {
    kind: "unreachable",
  });
});
