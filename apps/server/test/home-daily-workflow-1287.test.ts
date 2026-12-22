import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  addHomePin,
  backlogViewSettings,
  can,
  type HomeDefault,
  type HomeLayoutDraft,
  type HomeSurface,
  homeLayoutQuery,
  monitorPinPath,
  openHome,
  openingBacklogView,
  parseHomeDefault,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutName,
  parseHomeLayoutNames,
  parseHomePin,
  parseHomeStart,
  parseMonitorPinAnswer,
  parseSessionView,
  type Role,
  roles,
  SESSION_ACCESS_PATH,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const NOT_FOUND = { status: 404, body: { error: "not_found" } };
const SIGNED_OUT = { status: 401, body: { error: "signed_out" } };
const settings = backlogViewSettings(openingBacklogView);

let h: SyncHarness;
let admin = "";
let tech = "";
let desktop = "";
let phone = "";
let site = "";
let days = "";
let team: HomeDefault;
let queue = "";
let copy = "";
let walk = "";

before(async () => {
  h = await startSyncHarness();
  admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  tech = await h.person(`Sample Technician ${tag}`);
  site = (await h.createSite(`Example ${tag}`, [tech], ["Technician"])).id;
  desktop = (await h.signIn(tech)).token;
  phone = (await h.signIn(tech)).token;
  const crew = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_crew", {
      site_id: site,
      name: "Days",
      member_ids: JSON.stringify([tech]),
    }),
  );
  days = crew.id;
});

async function request(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json(),
  };
}
const call = (token: string, method: string, path: string, body?: unknown) =>
  request(token, method, `/api/sites/${site}/${path}`, body);
const ok = <T>(
  res: Awaited<ReturnType<typeof request>>,
  parse: (body: unknown) => T,
): T => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parse(res.body);
};

const publish = async (id: string, revision: number, name: string) =>
  ok(
    await call(admin, "PUT", `home-defaults/${id}`, {
      revision,
      name,
      summary: "Backlog first",
      audience: { level: "team", crew_id: days },
      widgets: [{ kind: "backlog", name: "Backlog", size: "small", settings }],
    }),
    parseHomeDefault,
  );

async function opens(surface: HomeSurface, token: string) {
  const { start } = ok(await call(token, "GET", "home-start"), parseHomeStart);
  const names = ok(
    await call(token, "GET", "home-layout-names"),
    parseHomeLayoutNames,
  );
  const opening = openHome(start, names, null, surface);
  if (opening.kind === "own") return opening.view.layout_id;
  return opening.kind === "default" ? opening.default.id : opening.kind;
}

const walkAt = (surface: HomeSurface) =>
  `home-layouts/${surface}${homeLayoutQuery(walk)}`;
const draftPath = () => `home-layouts/phone/draft${homeLayoutQuery(walk)}`;
const walkOn = async (surface: HomeSurface, token: string) =>
  ok(await call(token, "GET", walkAt(surface)), parseHomeLayout);
const resume = async (token: string) =>
  ok(await call(token, "GET", draftPath()), parseHomeLayoutDraft);
const save = async (token: string, draft: HomeLayoutDraft) =>
  ok(
    await call(token, "PUT", walkAt("phone"), {
      revision: draft.revision,
      placements: draft.placements,
      design: draft.design,
    }),
    parseHomeLayout,
  );

async function pin(view_id: string, link: "linked" | "copy") {
  const id = randomUUID();
  const body = { kind: "backlog", view_id, link };
  ok(await call(desktop, "PUT", `home-pins/${id}`, body), parseHomePin);
  return id;
}

async function draftOnPhone(): Promise<HomeLayoutDraft> {
  team = await publish(randomUUID(), 0, "Weekday start");
  const view = randomUUID();
  const saved = await call(desktop, "PUT", `backlog-views/${view}`, {
    name: "My queue",
    revision: 0,
    settings,
  });
  assert.equal(saved.status, 200);
  queue = await pin(view, "linked");
  const adopted = { kind: "default", id: team.id, revision: team.revision };
  ok(await call(desktop, "PUT", "home-start", adopted), parseHomeStart);

  walk = randomUUID();
  ok(
    await call(phone, "PUT", `home-layout-names/${walk}`, {
      name: "Walkround",
      revision: 0,
    }),
    parseHomeLayoutName,
  );
  ok(
    await call(phone, "PUT", "home-starting-layout/phone", {
      phone_starting: { layout_id: walk },
    }),
    parseHomeLayoutNames,
  );
  ok(
    await call(phone, "PUT", walkAt("phone"), {
      revision: 0,
      placements: [{ pin_id: queue, size: "large" }],
    }),
    parseHomeLayout,
  );

  copy = await pin(view, "copy");
  const home = await walkOn("phone", phone);
  const { revision, placements, design } = addHomePin(home, copy, {
    section_id: null,
    position: 1,
  });
  const input = { revision, placements, design };
  return ok(await call(phone, "PUT", draftPath(), input), parseHomeLayoutDraft);
}

const setRoles = async (held: Role[]) => {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, tech],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles: held }),
  );
};

it("opens the built-in start for every role and combined duties, and none for a Requester", async () => {
  const combined: Role[][] = [
    ["Supervisor", "Manager"],
    ["Technician", "Requester"],
  ];
  for (const held of [...roles.map((role) => [role]), ...combined]) {
    await setRoles(held);
    if (!held.some((role) => can(role, "readSiteRecords"))) {
      assert.deepEqual(held, ["Requester"]);
      assert.deepEqual(await call(phone, "GET", "home-start"), NOT_FOUND);
      continue;
    }
    assert.deepEqual(
      [await opens("web", desktop), await opens("phone", phone)],
      ["role", "role"],
      held.join(" and "),
    );
  }
});

it("tells an open Home which roles are left as an Admin removes them", async () => {
  const held = async () =>
    ok(
      await request(desktop, "GET", SESSION_ACCESS_PATH),
      parseSessionView,
    ).sites.find(({ id }) => id === site)?.roles;
  for (const roles of [
    ["Manager", "Supervisor", "Technician"],
    ["Supervisor", "Technician"],
    ["Technician"],
  ] satisfies Role[][]) {
    await setRoles(roles);
    assert.deepEqual([...((await held()) ?? [])].sort(), roles);
  }
  const out = await request(desktop, "POST", "/api/auth/sign-out");
  assert.equal(out.status, 204);
  assert.deepEqual(
    await request(desktop, "GET", SESSION_ACCESS_PATH),
    SIGNED_OUT,
  );
});

it("carries a phone draft from the team default through sign-out to a fresh session", async () => {
  const draft = await draftOnPhone();
  const placed = [
    { pin_id: copy, size: "medium" },
    { pin_id: queue, size: "large" },
  ];
  assert.deepEqual([draft.placements, draft.to_add], [placed, []]);
  const web = await walkOn("web", desktop);

  const out = await request(phone, "POST", "/api/auth/sign-out");
  assert.equal(out.status, 204);
  for (const res of [
    await request(phone, "GET", "/api/session"),
    await call(phone, "GET", "home-start"),
    await call(phone, "GET", draftPath()),
    await call(phone, "PUT", walkAt("phone"), {
      revision: draft.revision,
      placements: draft.placements,
    }),
    await request(phone, "GET", monitorPinPath(site, copy)),
  ])
    assert.deepEqual(res, SIGNED_OUT);

  const next = (await h.signIn(tech)).token;
  assert.equal(await opens("phone", next), walk);
  assert.equal(await opens("web", desktop), team.id);
  const home = await walkOn("phone", next);
  assert.equal(home.has_draft, true);
  assert.deepEqual(home.placements, [{ pin_id: queue, size: "large" }]);
  assert.deepEqual(
    home.to_add.map(({ pin_id }) => pin_id),
    [copy],
  );
  assert.deepEqual(await resume(next), draft);

  const saved = await save(next, draft);
  assert.deepEqual([saved.placements, saved.has_draft], [placed, false]);
  assert.deepEqual(await walkOn("phone", next), saved);
  assert.deepEqual(await walkOn("web", desktop), web);
  assert.equal(await opens("web", desktop), team.id);
});

it("keeps a phone draft while its team default is published again and withdrawn", async () => {
  const draft = await draftOnPhone();
  const again = await publish(team.id, team.revision, "Weekday start 2");
  assert.equal(await opens("web", desktop), team.id);
  assert.deepEqual(await resume(phone), draft);

  const path = `home-defaults/${team.id}?revision=${again.revision}`;
  assert.equal((await call(admin, "DELETE", path)).status, 204);
  assert.equal(await opens("web", desktop), null);
  assert.equal(await opens("phone", phone), walk);
  assert.deepEqual(await resume(phone), draft);
  assert.deepEqual((await save(phone, draft)).placements, draft.placements);
});

it("refuses an open widget and draft once access goes, and gives back only what is still permitted", async () => {
  const draft = await draftOnPhone();
  const widget = () => request(phone, "GET", monitorPinPath(site, copy));
  const shown = async () =>
    ok(await widget(), (body) =>
      parseMonitorPinAnswer(body, { site, id: copy }),
    );
  await shown();

  await setRoles(["Requester"]);
  const input = {
    revision: draft.revision,
    placements: draft.placements,
    design: draft.design,
  };
  for (const res of [
    await widget(),
    await call(phone, "GET", "home-start"),
    await call(phone, "GET", "home-layout-names"),
    await call(phone, "GET", "home-pins"),
    await call(phone, "GET", walkAt("phone")),
    await call(phone, "GET", draftPath()),
    await call(phone, "PUT", draftPath(), input),
    await call(phone, "PUT", walkAt("phone"), input),
  ])
    assert.deepEqual(res, NOT_FOUND);
  assert.equal((await request(phone, "GET", "/api/session")).status, 200);

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_crew", days, { member_ids: JSON.stringify([]) }),
  );
  await setRoles(["Viewer"]);
  const start = await call(desktop, "GET", "home-start");
  assert.deepEqual(ok(start, parseHomeStart), {
    start: { kind: "own" },
    defaults: [],
    has_own: true,
  });
  assert.equal(await opens("web", desktop), null);
  assert.equal(await opens("phone", phone), walk);
  await shown();
  assert.deepEqual(await resume(phone), draft);
  assert.deepEqual((await save(phone, draft)).placements, draft.placements);
});
