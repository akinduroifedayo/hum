import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type HomeLayout,
  type HomeLayoutDraft,
  plainHomeDesign,
  type SaveHomeLayout,
} from "@hum/session";
import { createHomeLayoutApi } from "../src/home-layout-api.ts";

const input: SaveHomeLayout = {
  revision: 3,
  placements: [
    { pin_id: "30000000-0000-4000-8000-000000000001", size: "large" },
  ],
};
const draft = {
  surface: "web",
  layout_id: null,
  ...input,
  design: plainHomeDesign,
  to_add: [],
} satisfies HomeLayoutDraft;
const layout: HomeLayout = { ...draft, inherited: false, has_draft: true };

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const home = createHomeLayoutApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { home, calls };
}

it("reads, drafts, discards and saves the web layout only", async () => {
  const whole = api(200, layout);
  const part = api(200, draft);
  const ok = { ok: true, value: layout };
  assert.deepEqual(await whole.home.read("s 1"), ok);
  assert.deepEqual(await whole.home.discardDraft("s 1", 3), ok);
  assert.deepEqual(await whole.home.save("s 1", input), ok);
  const okDraft = { ok: true, value: draft };
  assert.deepEqual(await part.home.draft("s 1"), okDraft);
  assert.deepEqual(await part.home.saveDraft("s 1", input), okDraft);
  const path = "/api/sites/s%201/home-layouts/web";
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

it("tells lost access and a stale save from a failed read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "home_layout_changed"],
    [409, "home_pins_changed"],
  ] as const)
    assert.deepEqual(await api(status, { error }).home.save("s1", input), {
      ok: false,
      error: { error },
    });
  for (const [status, body] of [
    [500, null],
    [200, { ...layout, placements: null }],
  ] as const)
    assert.deepEqual(await api(status, body).home.read("s1"), {
      ok: false,
      error: { error: "server_error", status },
    });
});
