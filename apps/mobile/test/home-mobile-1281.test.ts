import assert from "node:assert/strict";
import { it } from "node:test";
import { type HomeLayoutNames, returnToHome } from "@hum/session";
import { homeLayoutApi } from "../src/home/layout-api.ts";

const NIGHTS = "60000000-0000-4000-8000-000000000001";
const DAYS = "60000000-0000-4000-8000-000000000002";
const names: HomeLayoutNames = {
  layouts: [
    { id: DAYS, revision: 1, name: "Days" },
    { id: NIGHTS, revision: 1, name: "Nights" },
  ],
  starting: NIGHTS,
  phone_starting: { layout_id: DAYS },
};

function api(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const home = homeLayoutApi("https://hum.example.test", "token", "s 1", {
    fetch: async (url, init) => {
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

it("sets the phone's own start, and goes back to the shared one", async () => {
  const { home, calls } = api(200, names);
  const own = await home.startPhone({ layout_id: DAYS });
  assert.deepEqual(own, { kind: "ok", value: names });
  await home.startPhone(null);
  const path =
    "https://hum.example.test/api/sites/s%201/home-starting-layout/phone";
  assert.deepEqual(calls, [
    ["PUT", path, { phone_starting: { layout_id: DAYS } }],
    ["PUT", path, { phone_starting: null }],
  ]);
  assert.equal(returnToHome(names, null, "phone").layout_id, DAYS);
});

it("tells lost access from an answer it can't read", async () => {
  assert.deepEqual(
    await api(404, { error: "not_found" }).home.startPhone(null),
    { kind: "refused", error: { error: "not_found" } },
  );
  const { phone_starting: _, ...partial } = names;
  assert.deepEqual(await api(200, partial).home.startPhone(null), {
    kind: "unreachable",
  });
});

it("reads the widgets waiting under Add to mobile", async () => {
  const layout = {
    surface: "phone",
    layout_id: null,
    revision: 1,
    placements: [],
    design: {
      spacing: "standard",
      density: "standard",
      tabs: [],
      sections: [],
      widgets: [],
    },
    to_add: [
      {
        pin_id: "30000000-0000-4000-8000-000000000001",
        size: "large",
        title: "Line 3",
        color: "teal",
      },
    ],
    inherited: false,
    has_draft: false,
  };
  assert.deepEqual(await api(200, layout).home.read(), {
    kind: "ok",
    value: layout,
  });
});
