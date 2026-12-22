import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type HomeLayout,
  type HomeLayoutDraft,
  plainHomeDesign,
  type SaveHomeLayout,
} from "@hum/session";
import { homeLayoutApi } from "../src/home/layout-api.ts";

const SERVER = "https://hum.example.test";
const input: SaveHomeLayout = {
  revision: 3,
  placements: [
    { pin_id: "30000000-0000-4000-8000-000000000001", size: "large" },
  ],
};
const draft = {
  surface: "phone",
  layout_id: null,
  ...input,
  design: plainHomeDesign,
  to_add: [],
} satisfies HomeLayoutDraft;
const layout: HomeLayout = { ...draft, inherited: true, has_draft: true };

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
      return new Response(JSON.stringify(body), { status });
    },
  });
  return { home, calls };
}

it("reads, drafts, discards and saves the phone layout only", async () => {
  const whole = api(200, layout);
  const part = api(200, draft);
  const ok = { kind: "ok", value: layout };
  assert.deepEqual(await whole.home.read(), ok);
  assert.deepEqual(await whole.home.discardDraft(3), ok);
  assert.deepEqual(await whole.home.save(input), ok);
  const okDraft = { kind: "ok", value: draft };
  assert.deepEqual(await part.home.draft(), okDraft);
  assert.deepEqual(await part.home.saveDraft(input), okDraft);
  const path = `${SERVER}/api/sites/s%201/home-layouts/phone`;
  assert.deepEqual(whole.calls, [
    ["GET", path, null],
    ["DELETE", `${path}/draft?revision=3`, {}],
    ["PUT", path, input],
  ]);
  assert.deepEqual(part.calls, [
    ["GET", `${path}/draft`, null],
    ["PUT", `${path}/draft`, input],
  ]);
});

it("tells lost access and a stale save from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [404, "not_found"],
    [409, "home_layout_changed"],
    [409, "home_pins_changed"],
  ] as const)
    assert.deepEqual(await api(status, { error }).home.save(input), {
      kind: "refused",
      error: { error },
    });
  for (const [status, body] of [
    [500, null],
    [200, { ...layout, placements: null }],
  ] as const)
    assert.deepEqual(await api(status, body).home.read(), {
      kind: "unreachable",
    });
});
