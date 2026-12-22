import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  addHomePin,
  backlogViewSettings,
  type HomeDesign,
  type HomeSurface,
  homeLayoutQuery,
  openingBacklogView,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutName,
  parseHomeLayoutNames,
  plainHomeDesign,
  type SaveHomeLayout,
  type StartingHomeLayout,
} from "@hum/session";
import { createHomeLayoutsService } from "../src/home-layouts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let colleague = "";
let phone = "";
let desktop = "";
let colleagueToken = "";
let site = "";
let otherSite = "";
let view = "";
let first = "";
let second = "";

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  owner = await h.person(`Sample Owner ${tag}`);
  colleague = await h.person(`Sample Colleague ${tag}`);
  site = (await h.createSite(`Example ${tag} A`, [owner, colleague])).id;
  otherSite = (await h.createSite(`Example ${tag} B`, [owner])).id;
  phone = (await h.signIn(owner)).token;
  desktop = (await h.signIn(owner)).token;
  colleagueToken = (await h.signIn(colleague)).token;
  view = randomUUID();
  const saved = await call(desktop, "PUT", `backlog-views/${view}`, {
    name: "Shift start",
    revision: 0,
    settings: backlogViewSettings(openingBacklogView),
  });
  assert.equal(saved.status, 200);
  first = await addPin();
  second = await addPin();
});

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  on = site,
) {
  const res = await h.app.request(`/api/sites/${on}/${path}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json(),
  };
}
type Answer = Awaited<ReturnType<typeof call>>;
const ok = <T>(res: Answer, parse: (body: unknown) => T): T => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parse(res.body);
};
const NOT_FOUND = { status: 404, body: { error: "not_found" } };

async function addPin() {
  const id = randomUUID();
  const pin = { kind: "backlog", view_id: view };
  const res = await call(desktop, "PUT", `home-pins/${id}`, pin);
  assert.equal(res.status, 200);
  return id;
}
async function named(name: string) {
  const id = randomUUID();
  const path = `home-layout-names/${id}`;
  ok(
    await call(desktop, "PUT", path, { name, revision: 0 }),
    parseHomeLayoutName,
  );
  return id;
}
const starts = async (token = desktop) => {
  const { starting, phone_starting } = ok(
    await call(token, "GET", "home-layout-names"),
    parseHomeLayoutNames,
  );
  return { starting, phone_starting };
};
const start = (layout_id: string | null) =>
  call(desktop, "PUT", "home-starting-layout", { layout_id });
const startPhone = (phone_starting: StartingHomeLayout | null) =>
  call(phone, "PUT", "home-starting-layout/phone", { phone_starting });

const at = (surface: HomeSurface, id: string | null = null) =>
  `home-layouts/${surface}${homeLayoutQuery(id)}`;
const read = async (surface: HomeSurface) =>
  ok(await call(phone, "GET", at(surface)), parseHomeLayout);
const save = async (surface: HomeSurface, input: SaveHomeLayout) =>
  ok(await call(phone, "PUT", at(surface), input), parseHomeLayout);
const reversed = (): SaveHomeLayout["placements"] => [
  { pin_id: second, size: "large" },
  { pin_id: first, size: "small" },
];

async function setRoles(roles: string[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

it("adapts web's layout, new widgets included, until the phone is arranged", async () => {
  await save("web", { revision: 0, placements: reversed() });
  const third = await addPin();
  const home = await read("phone");
  assert.equal(home.inherited, true);
  assert.deepEqual(home.placements, [
    ...reversed(),
    { pin_id: third, size: "medium" },
  ]);
  assert.deepEqual(home.to_add, []);
});

it("offers a new widget under Add to mobile, looking as it does on web", async () => {
  const mine = await save("phone", { revision: 0, placements: reversed() });
  const third = await addPin();
  const design: HomeDesign = {
    ...plainHomeDesign,
    widgets: [
      { pin_id: third, title: "Line 3", color: "teal", section_id: null },
    ],
  };
  const web = await save("web", {
    revision: 0,
    placements: [{ pin_id: third, size: "large" }, ...reversed()],
    design,
  });
  const offered = [
    { pin_id: third, size: "large", title: "Line 3", color: "teal" },
  ];
  const home = await read("phone");
  assert.deepEqual(home, { ...mine, to_add: offered });
  assert.deepEqual(web.to_add, []);

  const again = await save("phone", {
    revision: home.revision,
    placements: home.placements,
  });
  assert.deepEqual(again.to_add, offered);

  const { placements, design: placedDesign } = addHomePin(home, third, {
    section_id: null,
    position: 2,
  });
  const input = {
    revision: home.revision,
    placements,
    design: placedDesign,
  };
  const draftPath = "home-layouts/phone/draft";
  const drafted = ok(
    await call(phone, "PUT", draftPath, input),
    parseHomeLayoutDraft,
  );
  assert.deepEqual([drafted.placements, drafted.to_add], [placements, []]);
  assert.deepEqual((await read("phone")).to_add, offered);

  const done = await save("phone", { ...input, revision: drafted.revision });
  assert.deepEqual(
    done.placements.map(({ pin_id }) => pin_id),
    [second, third, first],
  );
  assert.deepEqual(done.to_add, []);
  assert.deepEqual(await read("web"), web);
});

it("offers a widget added while the phone draft was open", async () => {
  const path = "home-layouts/phone/draft";
  const input = { revision: 0, placements: reversed() };
  ok(await call(phone, "PUT", path, input), parseHomeLayoutDraft);
  const third = await addPin();
  const resumed = ok(await call(phone, "GET", path), parseHomeLayoutDraft);
  assert.deepEqual(resumed.placements, reversed());
  assert.deepEqual(
    resumed.to_add.map(({ pin_id }) => pin_id),
    [third],
  );
  const saved = await save("phone", { ...input, revision: resumed.revision });
  assert.deepEqual(saved.to_add, resumed.to_add);
  const gone = await call(desktop, "DELETE", `home-pins/${third}`);
  assert.equal(gone.status, 204);
  assert.deepEqual((await read("phone")).to_add, []);
});

it("keeps each device's arrangement when the other changes", async () => {
  const web = await save("web", { revision: 0, placements: reversed() });
  const mine = await save("phone", {
    revision: 0,
    placements: reversed().reverse(),
  });
  assert.deepEqual(await read("web"), web);
  await save("web", {
    revision: web.revision,
    placements: [
      { pin_id: first, size: "large" },
      { pin_id: second, size: "medium" },
    ],
  });
  assert.deepEqual(await read("phone"), mine);
});

it("shares one starting layout until the phone gets its own", async () => {
  const [nights, days] = [await named("Nights"), await named("Days")];
  assert.deepEqual(await starts(), { starting: null, phone_starting: null });
  ok(await start(nights), parseHomeLayoutNames);
  assert.deepEqual(await starts(phone), {
    starting: nights,
    phone_starting: null,
  });

  const own = { starting: nights, phone_starting: { layout_id: days } };
  const res = await startPhone({ layout_id: days });
  const { starting, phone_starting } = ok(res, parseHomeLayoutNames);
  assert.deepEqual({ starting, phone_starting }, own);
  assert.deepEqual(await startPhone({ layout_id: days }), res);
  await save("web", { revision: 0, placements: reversed() });
  await save("phone", { revision: 0, placements: reversed() });
  assert.deepEqual(await starts(), own);

  ok(await start(null), parseHomeLayoutNames);
  assert.deepEqual(await starts(), { ...own, starting: null });
  ok(await start(nights), parseHomeLayoutNames);
  ok(await startPhone({ layout_id: null }), parseHomeLayoutNames);
  assert.deepEqual(await starts(), {
    starting: nights,
    phone_starting: { layout_id: null },
  });
  ok(await startPhone(null), parseHomeLayoutNames);
  assert.deepEqual(await starts(), { starting: nights, phone_starting: null });
});

it("keeps both choices when web and the phone first choose at once", async () => {
  const [nights, days] = [await named("Nights"), await named("Days")];
  for (const res of await Promise.all([
    start(nights),
    startPhone({ layout_id: days }),
  ]))
    assert.equal(res.status, 200);
  assert.deepEqual(await starts(), {
    starting: nights,
    phone_starting: { layout_id: days },
  });
});

it("goes back to the shared start when the phone's own layout is removed", async () => {
  const [nights, days] = [await named("Nights"), await named("Days")];
  await start(nights);
  await startPhone({ layout_id: days });
  const gone = await call(desktop, "DELETE", `home-layout-names/${days}`);
  assert.equal(gone.status, 204);
  assert.deepEqual(await starts(), { starting: nights, phone_starting: null });
  assert.deepEqual(await startPhone({ layout_id: days }), NOT_FOUND);
});

it("checks access and ownership before the phone start changes", async () => {
  const id = await named("Nights");
  const body = { phone_starting: { layout_id: id } };
  for (const [token, on] of [
    [colleagueToken, site],
    [phone, otherSite],
  ] as const)
    assert.deepEqual(
      await call(token, "PUT", "home-starting-layout/phone", body, on),
      NOT_FOUND,
    );
  assert.deepEqual(
    await call(phone, "PUT", "home-starting-layout/phone", { layout_id: id }),
    { status: 400, body: { error: "bad_request", field: "phone_starting" } },
  );
  await setRoles(["Requester"]);
  assert.deepEqual(await startPhone(null), NOT_FOUND);
  const service = createHomeLayoutsService({ pool: h.appPool });
  assert.deepEqual(await service.startPhone(owner, site, { layout_id: id }), {
    error: "not_found",
  });
  await setRoles(["Viewer"]);
  assert.deepEqual(await starts(), { starting: null, phone_starting: null });
});

it("has the database hold the phone start to its owner's layouts", async () => {
  const id = await named("Nights");
  const insert = (person: string, values: Record<string, unknown>) =>
    withActor(h.appPool, person, (tx) =>
      createRecord(tx, "home_starting_layout", {
        site_id: site,
        person_id: person,
        ...values,
      }),
    );
  await assert.rejects(
    insert(colleague, { phone_separate: true, phone_name_id: id }),
    /home_layout_name_not_owned/,
  );
  await assert.rejects(
    insert(owner, { phone_name_id: id }),
    /home_starting_layout_phone/,
  );
});
