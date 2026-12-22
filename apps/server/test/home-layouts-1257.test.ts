import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  backlogViewSettings,
  type HomePlacement,
  type HomeSurface,
  openingBacklogView,
  parseHomeLayout,
  parseHomeLayoutDraft,
  plainHomeDesign,
} from "@hum/session";
import { createHomeLayoutsService } from "../src/home-layouts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let device = "";
let otherDevice = "";
let colleagueToken = "";
let admin = "";
let site = "";
let otherSite = "";
let view = "";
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
  const colleague = await h.person(`Sample Colleague ${tag}`);
  site = (await h.createSite(`Example ${tag} A`, [owner, colleague])).id;
  otherSite = (await h.createSite(`Example ${tag} B`, [owner])).id;
  device = (await h.signIn(owner)).token;
  otherDevice = (await h.signIn(owner)).token;
  colleagueToken = (await h.signIn(colleague)).token;
  view = randomUUID();
  const saved = await call(
    device,
    "PUT",
    `/api/sites/${site}/backlog-views/${view}`,
    {
      name: "Shift start",
      revision: 0,
      settings: backlogViewSettings(openingBacklogView),
    },
  );
  assert.equal(saved.status, 200);
  first = await addPin();
  second = await addPin();
});

async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: res.status === 204 ? null : await res.json(),
  };
}

const pinPath = (id: string) => `/api/sites/${site}/home-pins/${id}`;
async function addPin() {
  const id = randomUUID();
  const res = await call(device, "PUT", pinPath(id), {
    kind: "backlog",
    view_id: view,
  });
  assert.equal(res.status, 200);
  return id;
}

const at = (surface: string, on = site) =>
  `/api/sites/${on}/home-layouts/${surface}`;
type Answer = Awaited<ReturnType<typeof call>>;
function layoutIn(res: Answer) {
  assert.equal(res.status, 200);
  assert.equal(res.cache, "no-store");
  return parseHomeLayout(res.body);
}
function draftIn(res: Answer) {
  assert.equal(res.status, 200);
  assert.equal(res.cache, "no-store");
  return parseHomeLayoutDraft(res.body);
}
const layout = async (surface: HomeSurface) =>
  layoutIn(await call(otherDevice, "GET", at(surface)));
const draft = async (surface: HomeSurface) =>
  draftIn(await call(otherDevice, "GET", `${at(surface)}/draft`));
const putDraft = (
  surface: HomeSurface,
  revision: number,
  placements: HomePlacement[],
) => call(device, "PUT", `${at(surface)}/draft`, { revision, placements });
const save = (
  surface: HomeSurface,
  revision: number,
  placements: HomePlacement[],
) => call(device, "PUT", at(surface), { revision, placements });
const discard = (surface: HomeSurface, revision: number) =>
  call(device, "DELETE", `${at(surface)}/draft?revision=${revision}`);

const opening = (): HomePlacement[] => [
  { pin_id: first, size: "medium" },
  { pin_id: second, size: "medium" },
];
const arranged = (): HomePlacement[] => [
  { pin_id: second, size: "large" },
  { pin_id: first, size: "small" },
];
const CHANGED = { error: "home_layout_changed" };

async function setRoles(roles: string[]) {
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
  );
}

it("opens with the pins as they were added, and nothing saved", async () => {
  assert.deepEqual(await layout("web"), {
    surface: "web",
    layout_id: null,
    revision: 0,
    inherited: false,
    has_draft: false,
    placements: opening(),
    design: plainHomeDesign,
    to_add: [],
  });
  const none = await call(device, "GET", `${at("web")}/draft`);
  assert.deepEqual([none.status, none.body], [409, CHANGED]);
});

it("keeps two resized and reordered pins after a reload", async () => {
  const saved = layoutIn(await save("web", 0, arranged()));
  assert.deepEqual(saved, await layout("web"));
  assert.deepEqual((await layout("web")).placements, arranged());
});

it("gives phones the web layout until they save their own, which leaves web alone", async () => {
  const web = layoutIn(await save("web", 0, arranged()));
  const inherited = await layout("phone");
  assert.deepEqual(inherited, {
    surface: "phone",
    layout_id: null,
    revision: 0,
    inherited: true,
    has_draft: false,
    placements: arranged(),
    design: plainHomeDesign,
    to_add: [],
  });

  const own: HomePlacement[] = [
    { pin_id: first, size: "large" },
    { pin_id: second, size: "small" },
  ];
  assert.equal((await putDraft("phone", 0, own)).status, 200);
  assert.equal((await layout("phone")).inherited, true);
  const changed = layoutIn(await save("web", web.revision, opening()));
  assert.deepEqual((await layout("phone")).placements, opening());

  const phone = layoutIn(await save("phone", 1, own));
  assert.equal(phone.inherited, false);
  assert.deepEqual((await layout("phone")).placements, own);
  assert.deepEqual(await layout("web"), changed);
});

it("keeps a draft apart from the saved Home until it is saved", async () => {
  const saved = layoutIn(await save("web", 0, opening()));
  const kept = draftIn(await putDraft("web", saved.revision, arranged()));

  const home = await layout("web");
  assert.deepEqual(home.placements, opening());
  assert.equal(home.has_draft, true);
  assert.deepEqual(await draft("web"), kept);
  assert.deepEqual((await draft("web")).placements, arranged());
  assert.equal((await layout("phone")).has_draft, false);

  const done = await save("web", kept.revision, arranged());
  assert.equal(done.status, 200);
  const after = await layout("web");
  assert.deepEqual(after.placements, arranged());
  assert.equal(after.has_draft, false);
});

it("discards a draft and leaves the saved Home", async () => {
  const saved = layoutIn(await save("web", 0, opening()));
  const kept = draftIn(await putDraft("web", saved.revision, arranged()));
  const dropped = layoutIn(await discard("web", kept.revision));
  assert.deepEqual(dropped, await layout("web"));
  const home = await layout("web");
  assert.deepEqual([home.placements, home.has_draft], [opening(), false]);
  assert.equal((await discard("web", kept.revision)).status, 200);
});

it("refuses a stale draft, save or discard, and changes nothing", async () => {
  const kept = draftIn(await putDraft("web", 0, arranged()));
  const newer: HomePlacement[] = [
    { pin_id: first, size: "large" },
    { pin_id: second, size: "large" },
  ];
  const later = await putDraft("web", kept.revision, newer);
  assert.equal(later.status, 200);
  for (const stale of [
    await putDraft("web", kept.revision, opening()),
    await save("web", kept.revision, arranged()),
    await discard("web", kept.revision),
  ])
    assert.deepEqual([stale.status, stale.body], [409, CHANGED]);
  assert.deepEqual((await layout("web")).placements, opening());
  assert.deepEqual((await draft("web")).placements, newer);
});

it("answers a repeat of a change that already landed", async () => {
  const kept = await putDraft("web", 0, arranged());
  assert.deepEqual(await putDraft("web", 0, arranged()), kept);
  const { revision } = draftIn(kept);
  const saved = await save("web", revision, arranged());
  assert.equal(saved.status, 200);
  assert.deepEqual(await save("web", revision, arranged()), saved);
});

it("lets one of two first saves win", async () => {
  const results = await Promise.all([
    save("web", 0, arranged()),
    save("web", 0, opening()),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
  const won = results.find(({ status }) => status === 200);
  assert.ok(won);
  assert.deepEqual(await layout("web"), layoutIn(won));
});

it("never leaves a current pin out, and lets go of a removed one", async () => {
  const saved = layoutIn(
    await save("web", 0, [{ pin_id: second, size: "small" }]),
  );
  assert.deepEqual(saved.placements, [
    { pin_id: second, size: "small" },
    { pin_id: first, size: "medium" },
  ]);
  const kept = draftIn(await putDraft("web", saved.revision, arranged()));
  const third = await addPin();
  assert.equal((await call(device, "DELETE", pinPath(second))).status, 204);
  const now: HomePlacement[] = [
    { pin_id: first, size: "small" },
    { pin_id: third, size: "medium" },
  ];
  assert.deepEqual((await draft("web")).placements, now);
  const stale = await save("web", kept.revision, arranged());
  assert.deepEqual(
    [stale.status, stale.body],
    [409, { error: "home_pins_changed" }],
  );
  assert.equal((await save("web", kept.revision, now)).status, 200);
});

it("checks access again before a preview, a resume, a discard and a save", async () => {
  const saved = layoutIn(await save("web", 0, opening()));
  const kept = draftIn(await putDraft("web", saved.revision, arranged()));
  const service = createHomeLayoutsService({ pool: h.appPool });
  const input = { revision: kept.revision, placements: arranged() };
  await setRoles(["Requester"]);
  for (const res of [
    await call(device, "GET", at("web")),
    await call(device, "GET", at("phone")),
    await call(device, "GET", `${at("web")}/draft`),
    await putDraft("web", input.revision, opening()),
    await discard("web", input.revision),
    await save("web", input.revision, arranged()),
  ]) {
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: "not_found" });
  }
  for (const result of [
    await service.read(owner, site, "web"),
    await service.draft(owner, site, "web"),
    await service.saveDraft(owner, site, "web", input),
    await service.discardDraft(owner, site, "web", input.revision),
    await service.save(owner, site, "web", input),
  ])
    assert.deepEqual(result, { error: "not_found" });

  await setRoles(["Viewer"]);
  const home = await layout("web");
  assert.deepEqual([home.placements, home.has_draft], [opening(), true]);
  assert.deepEqual(await draft("web"), kept);
  assert.equal((await save("web", input.revision, arranged())).status, 200);
});

it("keeps a layout private to its person and site", async () => {
  const kept = draftIn(await putDraft("web", 0, arranged()));
  for (const [token, on] of [
    [colleagueToken, site],
    [admin, site],
    [device, otherSite],
  ] as const) {
    const home = await call(token, "GET", at("web", on));
    assert.deepEqual(layoutIn(home), {
      surface: "web",
      layout_id: null,
      revision: 0,
      inherited: false,
      has_draft: false,
      placements: [],
      design: plainHomeDesign,
      to_add: [],
    });
    for (const placements of [
      arranged(),
      [{ pin_id: randomUUID(), size: "small" }],
    ]) {
      const res = await call(token, "PUT", at("web", on), {
        revision: 0,
        placements,
      });
      assert.deepEqual(
        [res.status, res.body],
        [409, { error: "home_pins_changed" }],
      );
    }
  }
  assert.deepEqual(await draft("web"), kept);
  const trail = await call(admin, "GET", `/api/sites/${site}/audit`);
  assert.equal(trail.status, 200);
  assert.doesNotMatch(JSON.stringify(trail.body), /home_layout/);
});

it("refuses a change it can't read", async () => {
  const hidden = await call(device, "PUT", at("web"), {
    revision: 0,
    placements: [{ pin_id: first, size: "small", hidden: true }],
  });
  assert.deepEqual(
    [hidden.status, hidden.body],
    [400, { error: "bad_request", field: "placements" }],
  );
  for (const query of ["", "?revision=", "?revision=-1", "?revision=x"]) {
    const res = await call(device, "DELETE", `${at("web")}/draft${query}`);
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request", field: "revision" }],
    );
  }
  assert.equal((await call(device, "GET", at("watch"))).status, 404);
  assert.equal((await layout("web")).revision, 0);
});

it("has the database hold a layout to its owner, site and surface", async () => {
  const row = { site_id: site, person_id: owner, surface: "web" };
  const insert = (actor: string, values: Record<string, unknown>) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, "home_layout", values),
    );
  await assert.rejects(insert(h.admin, row), /home_layout_not_owner/);
  await assert.rejects(insert(owner, { ...row, surface: "watch" }), /surface/);
  const made = await insert(owner, row);
  await assert.rejects(insert(owner, row), /home_layout_once/);
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "home_layout", made.id, { surface: "phone" }),
    ),
    /home_layout_scope_kept/,
  );
});
