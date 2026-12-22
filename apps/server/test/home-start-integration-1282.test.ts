import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import {
  backlogViewSettings,
  type HomeDefault,
  type HomeSurface,
  homeLayoutQuery,
  openHome,
  openingBacklogView,
  parseHomeDefault,
  parseHomeLayout,
  parseHomeLayoutName,
  parseHomeLayoutNames,
  parseHomeStart,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let admin = "";
let desktop = "";
let phone = "";
let site = "";
let published: HomeDefault;

before(async () => {
  h = await startSyncHarness();
  admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  const owner = await h.person(`Sample Owner ${tag}`);
  site = (await h.createSite(`Example ${tag}`, [owner])).id;
  desktop = (await h.signIn(owner)).token;
  phone = (await h.signIn(owner)).token;
  published = ok(
    await call(admin, "PUT", `home-defaults/${randomUUID()}`, {
      revision: 0,
      name: "Weekday start",
      summary: "Backlog first",
      audience: { level: "site" },
      widgets: [
        {
          kind: "backlog",
          name: "Backlog",
          size: "small",
          settings: backlogViewSettings(openingBacklogView),
        },
      ],
    }),
    parseHomeDefault,
  );
});

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`/api/sites/${site}/${path}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json(),
  };
}
const ok = <T>(
  res: Awaited<ReturnType<typeof call>>,
  parse: (body: unknown) => T,
): T => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parse(res.body);
};

async function named(name: string) {
  const id = randomUUID();
  ok(
    await call(desktop, "PUT", `home-layout-names/${id}`, {
      name,
      revision: 0,
    }),
    parseHomeLayoutName,
  );
  return id;
}
async function removeName(id: string) {
  const res = await call(desktop, "DELETE", `home-layout-names/${id}`);
  assert.equal(res.status, 204);
}
async function addPin(name: string) {
  const view = randomUUID();
  const saved = await call(desktop, "PUT", `backlog-views/${view}`, {
    name,
    revision: 0,
    settings: backlogViewSettings(openingBacklogView),
  });
  assert.equal(saved.status, 200);
  const id = randomUUID();
  const pinned = await call(desktop, "PUT", `home-pins/${id}`, {
    kind: "backlog",
    view_id: view,
  });
  assert.equal(pinned.status, 200);
  return id;
}

const names = async () =>
  ok(await call(phone, "GET", "home-layout-names"), parseHomeLayoutNames);
const homeStart = async () =>
  ok(await call(phone, "GET", "home-start"), parseHomeStart);
const start = async (layout_id: string | null) =>
  ok(
    await call(desktop, "PUT", "home-starting-layout", { layout_id }),
    parseHomeLayoutNames,
  );
const startPhone = async (layout_id: string | null) =>
  ok(
    await call(phone, "PUT", "home-starting-layout/phone", {
      phone_starting: { layout_id },
    }),
    parseHomeLayoutNames,
  );
const adoption = () => ({
  kind: "default",
  id: published.id,
  revision: published.revision,
});
const choose = async (choice: unknown) =>
  ok(await call(desktop, "PUT", "home-start", choice), parseHomeStart);
const layoutAt = (surface: HomeSurface, id: string | null) =>
  `home-layouts/${surface}${homeLayoutQuery(id)}`;
const read = async (surface: HomeSurface, id: string | null) =>
  ok(await call(desktop, "GET", layoutAt(surface, id)), parseHomeLayout);

/** What a fresh session opens on web, then on a phone. */
async function opens() {
  const [{ start: shared }, own] = [await homeStart(), await names()];
  return (["web", "phone"] as const).map((surface) => {
    const opening = openHome(shared, own, null, surface);
    if (opening.kind === "own") return opening.view.layout_id;
    return opening.kind === "default" ? opening.default.id : opening.kind;
  });
}

it("lets the latest shared choice win, and keeps the other to go back to", async () => {
  const nights = await named("Nights");
  assert.deepEqual(await opens(), [published.id, published.id]);

  await start(nights);
  assert.deepEqual(await opens(), [nights, nights]);
  await choose(adoption());
  assert.deepEqual(await opens(), [published.id, published.id]);
  assert.equal((await names()).starting, nights);

  await choose({ kind: "own" });
  assert.deepEqual(await opens(), [nights, nights]);
  await choose(adoption());
  await start(nights);
  assert.deepEqual(await opens(), [nights, nights]);
});

it("keeps the original Home as a choice, even with nothing on it", async () => {
  await start(null);
  assert.deepEqual(await opens(), [null, null]);
  assert.equal((await homeStart()).has_own, false);
});

it("keeps a phone's separate start through every shared change", async () => {
  const [nights, days] = [await named("Nights"), await named("Days")];
  await startPhone(days);
  assert.deepEqual(await opens(), [published.id, days]);
  await start(nights);
  assert.deepEqual(await opens(), [nights, days]);
  await choose(adoption());
  assert.deepEqual(await opens(), [published.id, days]);

  await removeName(days);
  assert.deepEqual(await opens(), [published.id, published.id]);
});

it("leaves each device's arrangement alone when the start changes", async () => {
  const [first, second] = [
    await addPin("Day shift"),
    await addPin("Night shift"),
  ];
  const nights = await named("Nights");
  const placements = [
    { pin_id: second, size: "large" },
    { pin_id: first, size: "small" },
  ];
  for (const [surface, placed] of [
    ["web", placements],
    ["phone", [...placements].reverse()],
  ] as const)
    ok(
      await call(desktop, "PUT", layoutAt(surface, nights), {
        revision: 0,
        placements: placed,
      }),
      parseHomeLayout,
    );
  const arranged = async () => [
    await read("web", nights),
    await read("phone", nights),
    await read("web", null),
    await read("phone", null),
  ];
  const kept = await arranged();
  await choose(adoption());
  await start(nights);
  await startPhone(null);
  await choose({ kind: "own" });
  assert.deepEqual(await arranged(), kept);
});

it("counts a named layout as the person's own only until it is removed", async () => {
  const nights = await named("Nights");
  assert.equal((await homeStart()).has_own, false);
  ok(
    await call(desktop, "PUT", layoutAt("web", nights), {
      revision: 0,
      placements: [],
    }),
    parseHomeLayout,
  );
  assert.equal((await homeStart()).has_own, true);
  await removeName(nights);
  assert.equal((await homeStart()).has_own, false);
  assert.deepEqual(await opens(), [published.id, published.id]);
});

it("settles a layout and a default chosen at once on one of them", async () => {
  const nights = await named("Nights");
  await Promise.all([start(nights), choose(adoption())]);
  const [web, onPhone] = await opens();
  assert.ok(web === nights || web === published.id);
  assert.equal(onPhone, web);
  assert.equal((await names()).starting, nights);
});
