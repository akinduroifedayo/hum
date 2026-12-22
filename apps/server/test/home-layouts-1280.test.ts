import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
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
} from "@hum/session";
import { createHomeLayoutsService } from "../src/home-layouts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let colleague = "";
let device = "";
let otherDevice = "";
let colleagueToken = "";
let admin = "";
let site = "";
let otherSite = "";
let first = "";
let second = "";

before(async () => {
  h = await startSyncHarness();
  admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  owner = await h.person(`Sample Owner ${tag}`);
  colleague = await h.person(`Sample Colleague ${tag}`);
  site = (await h.createSite(`Example ${tag} A`, [owner, colleague])).id;
  otherSite = (await h.createSite(`Example ${tag} B`, [owner])).id;
  device = (await h.signIn(owner)).token;
  otherDevice = (await h.signIn(owner)).token;
  colleagueToken = (await h.signIn(colleague)).token;
  const view = randomUUID();
  const saved = await call(device, "PUT", `backlog-views/${view}`, {
    name: "Shift start",
    revision: 0,
    settings: backlogViewSettings(openingBacklogView),
  });
  assert.equal(saved.status, 200);
  const addPin = async () => {
    const id = randomUUID();
    const pin = { kind: "backlog", view_id: view };
    const res = await call(device, "PUT", `home-pins/${id}`, pin);
    assert.equal(res.status, 200);
    return id;
  };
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
const CHANGED = { status: 409, body: { error: "home_layout_changed" } };

const putName = (id: string, name: string, revision = 0, token = device) =>
  call(token, "PUT", `home-layout-names/${id}`, { name, revision });
async function named(name: string) {
  const id = randomUUID();
  ok(await putName(id, name), parseHomeLayoutName);
  return id;
}
const removeName = (id: string) =>
  call(device, "DELETE", `home-layout-names/${id}`);
const names = async () =>
  ok(await call(otherDevice, "GET", "home-layout-names"), parseHomeLayoutNames);
const start = (layout_id: string | null) =>
  call(device, "PUT", "home-starting-layout", { layout_id });

const at = (surface: HomeSurface, id: string | null) =>
  `home-layouts/${surface}${homeLayoutQuery(id)}`;
const draftAt = (surface: HomeSurface, id: string | null, revision?: number) =>
  `home-layouts/${surface}/draft${homeLayoutQuery(id, revision)}`;
const layout = async (surface: HomeSurface, id: string | null) =>
  ok(await call(otherDevice, "GET", at(surface, id)), parseHomeLayout);
const save = (surface: HomeSurface, id: string | null, input: SaveHomeLayout) =>
  call(device, "PUT", at(surface, id), input);
const putDraft = (id: string | null, input: SaveHomeLayout) =>
  call(device, "PUT", draftAt("web", id), input);

const arranged = (): SaveHomeLayout["placements"] => [
  { pin_id: second, size: "large" },
  { pin_id: first, size: "small" },
];
const tab = randomUUID();
const section = randomUUID();
const designed = (): HomeDesign => ({
  spacing: "compact",
  density: "compact",
  tabs: [{ id: tab, name: "Today" }],
  sections: [{ id: section, tab_id: tab, heading: "Crew", fold: "closed" }],
  widgets: [
    { pin_id: first, title: "Line 3", color: "teal", section_id: section },
  ],
});

async function setRoles(roles: string[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

it("starts with the original Home alone", async () => {
  assert.deepEqual(await names(), {
    layouts: [],
    starting: null,
    phone_starting: null,
  });
  const home = await layout("web", null);
  assert.equal(home.layout_id, null);
  assert.deepEqual(home.design, plainHomeDesign);
});

it("creates, lists and renames layouts", async () => {
  const nights = await named("Nights");
  const days = await named("Days");
  assert.deepEqual((await names()).layouts, [
    { id: days, revision: 1, name: "Days" },
    { id: nights, revision: 1, name: "Nights" },
  ]);
  const renamed = ok(await putName(nights, "Back", 1), parseHomeLayoutName);
  assert.deepEqual(renamed, { id: nights, revision: 2, name: "Back" });
  const repeat = await putName(nights, "Back", 1);
  assert.deepEqual(ok(repeat, parseHomeLayoutName), renamed);
  assert.deepEqual(await putName(nights, "Late", 1), {
    status: 409,
    body: { error: "home_layout_name_changed" },
  });
  assert.deepEqual(await putName(randomUUID(), "days"), {
    status: 409,
    body: { error: "home_layout_name_taken" },
  });
});

it("keeps each layout's arrangement and design apart, on each surface", async () => {
  const id = await named("Nights");
  const design = designed();
  const input = { revision: 0, placements: arranged(), design };
  const saved = ok(await save("web", id, input), parseHomeLayout);
  assert.deepEqual(saved, {
    surface: "web",
    layout_id: id,
    revision: 1,
    placements: arranged(),
    design,
    to_add: [],
    inherited: false,
    has_draft: false,
  });
  assert.deepEqual(await layout("web", id), saved);
  const original = await layout("web", null);
  assert.deepEqual([original.revision, original.design], [0, plainHomeDesign]);

  const phone = await layout("phone", id);
  assert.deepEqual(
    [phone.inherited, phone.placements, phone.design],
    [true, arranged(), design],
  );
  const plain = { ...input, design: plainHomeDesign };
  ok(await save("phone", id, plain), parseHomeLayout);
  assert.deepEqual((await layout("phone", id)).design, plainHomeDesign);
  assert.deepEqual(await layout("web", id), saved);
});

it("keeps the design when a save leaves it out", async () => {
  const input = { revision: 0, placements: arranged(), design: designed() };
  ok(await save("web", null, input), parseHomeLayout);
  const placements = arranged().reverse();
  const moved = await save("web", null, { revision: 1, placements });
  const home = ok(moved, parseHomeLayout);
  assert.deepEqual([home.placements, home.design], [placements, designed()]);
});

it("drafts, resumes, discards and saves a named layout by itself", async () => {
  const id = await named("Nights");
  const input = { revision: 0, placements: arranged(), design: designed() };
  const kept = ok(await putDraft(id, input), parseHomeLayoutDraft);
  const resumed = await call(otherDevice, "GET", draftAt("web", id));
  assert.deepEqual(ok(resumed, parseHomeLayoutDraft), kept);
  assert.deepEqual([kept.layout_id, kept.design], [id, designed()]);
  const home = await layout("web", id);
  assert.deepEqual([home.has_draft, home.design], [true, plainHomeDesign]);
  assert.equal((await layout("web", null)).has_draft, false);
  const stale = await putDraft(id, { ...input, design: plainHomeDesign });
  assert.deepEqual(stale, CHANGED);

  const dropped = await call(device, "DELETE", draftAt("web", id, 1));
  assert.equal(ok(dropped, parseHomeLayout).has_draft, false);
  const { revision } = await layout("web", id);
  const again = ok(
    await putDraft(id, { ...input, revision }),
    parseHomeLayoutDraft,
  );
  const saved = await save("web", id, { ...input, revision: again.revision });
  assert.equal(ok(saved, parseHomeLayout).has_draft, false);
  assert.deepEqual(
    await save("web", id, { ...input, revision: again.revision }),
    saved,
  );
  assert.deepEqual((await layout("web", id)).design, designed());
});

it("lets go of a removed pin's title and refuses a pin that isn't there", async () => {
  const input = { revision: 0, placements: arranged(), design: designed() };
  ok(await save("web", null, input), parseHomeLayout);
  const gone = await call(device, "DELETE", `home-pins/${first}`);
  assert.equal(gone.status, 204);
  assert.deepEqual((await layout("web", null)).design, {
    ...designed(),
    widgets: [],
  });
  const left = arranged().filter(({ pin_id }) => pin_id === second);
  assert.deepEqual(
    await save("web", null, { ...input, revision: 1, placements: left }),
    { status: 409, body: { error: "home_pins_changed" } },
  );
});

it("changes the starting layout only when asked", async () => {
  const id = await named("Nights");
  await layout("web", id);
  assert.equal((await names()).starting, null);
  assert.equal(ok(await start(id), parseHomeLayoutNames).starting, id);
  const input = { revision: 0, placements: arranged() };
  ok(await save("web", null, input), parseHomeLayout);
  ok(await save("phone", id, input), parseHomeLayout);
  assert.equal((await names()).starting, id);
  assert.equal(ok(await start(null), parseHomeLayoutNames).starting, null);
});

it("settles two first choices of a starting layout at once", async () => {
  const [nights, days] = [await named("Nights"), await named("Days")];
  const both = await Promise.all([start(nights), start(days)]);
  for (const res of both) assert.equal(res.status, 200);
  const { starting } = await names();
  assert.ok(starting === nights || starting === days);
});

it("removes a layout, its starting choice and its name's hold, and keeps the original", async () => {
  const id = await named("Nights");
  ok(await start(id), parseHomeLayoutNames);
  assert.equal((await removeName(id)).status, 204);
  assert.equal((await removeName(id)).status, 204);
  assert.deepEqual(await names(), {
    layouts: [],
    starting: null,
    phone_starting: null,
  });
  const input = { revision: 0, placements: arranged() };
  for (const res of [
    await call(device, "GET", at("web", id)),
    await save("web", id, input),
    await putDraft(id, input),
    await putName(id, "Nights", 1),
    await start(id),
  ])
    assert.deepEqual(res, NOT_FOUND);
  await named("Nights");
  assert.equal((await layout("web", null)).placements.length, 2);
});

it("keeps layouts private to their person and site", async () => {
  const id = await named("Nights");
  const input = { revision: 0, placements: [] };
  for (const [token, on] of [
    [colleagueToken, site],
    [admin, site],
    [device, otherSite],
  ] as const) {
    const list = await call(token, "GET", "home-layout-names", undefined, on);
    assert.deepEqual(ok(list, parseHomeLayoutNames).layouts, []);
    for (const res of [
      await call(token, "GET", at("web", id), undefined, on),
      await call(token, "PUT", at("web", id), input, on),
      await call(token, "GET", draftAt("web", id), undefined, on),
      await call(token, "PUT", "home-starting-layout", { layout_id: id }, on),
      await call(token, "DELETE", `home-layout-names/${id}`, undefined, on),
      await call(
        token,
        "PUT",
        `home-layout-names/${id}`,
        { name: "Mine", revision: 1 },
        on,
      ),
    ])
      assert.deepEqual(res, NOT_FOUND);
  }
  const trail = await call(admin, "GET", "audit");
  assert.equal(trail.status, 200);
  assert.doesNotMatch(
    JSON.stringify(trail.body),
    /home_layout|home_starting_layout|Nights/,
  );
});

it("checks access again before each read and change", async () => {
  const id = await named("Nights");
  ok(await start(id), parseHomeLayoutNames);
  const service = createHomeLayoutsService({ pool: h.appPool });
  const input = { revision: 0, placements: arranged() };
  await setRoles(["Requester"]);
  for (const res of [
    await call(device, "GET", "home-layout-names"),
    await call(device, "GET", at("web", id)),
    await putName(id, "Days", 1),
    await start(null),
    await removeName(id),
  ])
    assert.deepEqual(res, NOT_FOUND);
  for (const result of [
    await service.names(owner, site),
    await service.saveName(owner, site, id, { revision: 1, name: "Days" }),
    await service.start(owner, site, null),
    await service.removeName(owner, site, id),
    await service.read(owner, site, "web", id),
    await service.save(owner, site, "web", input, id),
  ])
    assert.deepEqual(result, { error: "not_found" });

  await setRoles(["Viewer"]);
  assert.deepEqual(await names(), {
    layouts: [{ id, revision: 1, name: "Nights" }],
    starting: id,
    phone_starting: null,
  });
});

it("refuses what it can't read", async () => {
  const id = await named("Nights");
  assert.deepEqual(
    await call(device, "GET", "home-layouts/web?layout=nights"),
    NOT_FOUND,
  );
  assert.deepEqual(
    await call(device, "PUT", "home-layout-names/x", {}),
    NOT_FOUND,
  );
  for (const [res, field] of [
    [await putName(id, " ", 1), "name"],
    [await call(device, "PUT", "home-starting-layout", {}), "layout_id"],
    [
      await call(device, "PUT", at("web", id), {
        revision: 0,
        placements: arranged(),
        design: { ...designed(), hidden: [first] },
      }),
      "design",
    ],
  ] as const)
    assert.deepEqual(res, {
      status: 400,
      body: { error: "bad_request", field },
    });
});

it("has the database hold a layout to its owner and name", async () => {
  const id = await named("Nights");
  const insert = (
    actor: string,
    table: string,
    values: Record<string, unknown>,
  ) => withActor(h.appPool, actor, (tx) => createRecord(tx, table, values));
  const mine = { site_id: site, person_id: owner };
  const theirs = { site_id: site, person_id: colleague };
  await assert.rejects(
    insert(h.admin, "home_layout_name", { ...mine, name: "Days" }),
    /home_layout_name_not_owner/,
  );
  await assert.rejects(
    insert(h.admin, "home_starting_layout", mine),
    /home_starting_layout_not_owner/,
  );
  for (const [table, values] of [
    ["home_layout", { ...theirs, surface: "web", name_id: id }],
    ["home_starting_layout", { ...theirs, name_id: id }],
  ] as const)
    await assert.rejects(
      insert(colleague, table, values),
      /home_layout_name_not_owned/,
    );
  const row = { ...mine, surface: "web", name_id: id };
  const made = await insert(owner, "home_layout", row);
  await assert.rejects(insert(owner, "home_layout", row), /home_layout_once/);
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "home_layout", made.id, { name_id: null }),
    ),
    /home_layout_scope_kept/,
  );
});
