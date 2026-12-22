import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogView,
  backlogPinCard,
  backlogViewSettings,
  filterBacklog,
  type HomePin,
  measureBacklogBy,
  openingBacklogView,
  parseBacklog,
  parseHomePin,
  parseHomePins,
  parseSavedBacklogViews,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let site = "";
let otherSite = "";
let filler = "";
let phone = "";
let laptop = "";
let colleague = "";
let admin = "";

before(async () => {
  h = await startSyncHarness();
  const other = await h.person("Sample Colleague");
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
  owner = await h.person("Sample Owner");
  site = (await h.createSite("Example Bottling 1", [owner, other])).id;
  otherSite = (await h.createSite("Example Bottling 2", [owner])).id;
  phone = (await h.signIn(owner)).token;
  laptop = (await h.signIn(owner)).token;
  await withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = (name: string) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: line.id,
        name,
      });
    filler = (await asset("Filler F-1")).id;
    const capper = (await asset("Capper C-1")).id;
    await addOrder(tx, filler, 2);
    await addOrder(tx, capper, 5);
  });
});
after(() => h?.close());
beforeEach(async () => {
  for (const pin of await pins(phone))
    assert.equal((await call(phone, "DELETE", pinPath(pin.id))).status, 204);
});

function addOrder(
  tx: Parameters<typeof createRecord>[0],
  asset: string,
  hours: number,
) {
  return createRecord(tx, "work_order", {
    id: randomUUID(),
    site_id: site,
    asset_id: asset,
    title: `Work of ${hours} h`,
    work_type: "corrective",
    urgency: "normal",
    priority: 3,
    target_from: "2026-12-01T00:00:00Z",
    finish_by: "2026-12-31T00:00:00Z",
    labour_hours_override: hours,
  });
}

const pinPath = (id = "", at = site) =>
  `/api/sites/${at}/home-pins${id && `/${id}`}`;
const viewPath = (id: string) => `/api/sites/${site}/backlog-views/${id}`;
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
async function pins(token: string, at = site) {
  const res = await call(token, "GET", pinPath("", at));
  assert.equal(res.status, 200);
  assert.equal(res.cache, "no-store");
  return parseHomePins(res.body);
}

const atFiller = () => filterBacklog(openingBacklogView, "asset", filler);
async function saveView(
  view: BacklogView,
  over: { id?: string; name?: string; revision?: number } = {},
) {
  const { id = randomUUID(), revision = 0 } = over;
  const name = over.name ?? `View ${id}`;
  const settings = backlogViewSettings(view);
  const res = await call(phone, "PUT", viewPath(id), {
    name,
    revision,
    settings,
  });
  assert.equal(res.status, 200);
  return { id, name, settings };
}
const add = (
  view_id: string,
  {
    id = randomUUID(),
    token = phone,
    at = site,
  }: { id?: string; token?: string; at?: string } = {},
) => call(token, "PUT", pinPath(id, at), { kind: "backlog", view_id });
const addCopy = (view_id: string, id = randomUUID()) =>
  call(phone, "PUT", pinPath(id), { kind: "backlog", view_id, link: "copy" });
async function card(pin: HomePin | undefined, token = laptop) {
  assert.ok(pin);
  const res = await call(token, "GET", `/api/sites/${site}/backlog`);
  const shown = backlogPinCard(pin, parseBacklog(res.body));
  assert.ok(shown.state === "shown");
  return shown;
}

it("follows a source edit when linked, and keeps a copy as it was", async () => {
  const view = await saveView(atFiller(), { name: "Filler" });
  const linkResponse = await add(view.id);
  const copyResponse = await addCopy(view.id);
  assert.equal(linkResponse.status, 200);
  assert.equal(copyResponse.status, 200);
  const linked = parseHomePin(linkResponse.body);
  const copied = parseHomePin(copyResponse.body);
  assert.deepEqual([linked.link, copied.link], ["linked", "copy"]);

  const byHours = measureBacklogBy(openingBacklogView, "hours");
  const edited = await saveView(byHours, {
    id: view.id,
    name: "Everything",
    revision: 1,
  });
  const shared = { kind: "backlog", view_id: view.id, state: "available" };
  assert.deepEqual(await pins(laptop), [
    {
      ...shared,
      id: linked.id,
      link: "linked",
      name: "Everything",
      settings: edited.settings,
    },
    {
      ...shared,
      id: copied.id,
      link: "copy",
      name: "Filler",
      settings: view.settings,
    },
  ]);
});

it("refreshes the data of a linked pin and a copy alike", async () => {
  const view = await saveView(atFiller());
  await add(view.id);
  await addCopy(view.id);
  const counts = async () =>
    Promise.all(
      (await pins(laptop)).map(
        async (pin) => (await card(pin)).report.orders.length,
      ),
    );
  assert.deepEqual(await counts(), [1, 1]);
  await withActor(h.appPool, h.admin, (tx) => addOrder(tx, filler, 1));
  assert.deepEqual(await counts(), [2, 2]);
});

it("judges a whole-site pin on the site's limits now, and never a filtered one", async () => {
  await add((await saveView(openingBacklogView)).id);
  await add((await saveView(atFiller())).id);
  const [whole, filtered] = await pins(phone);
  assert.deepEqual(
    (await card(whole)).targets.map((line) => line.state),
    ["No target set", "No target set"],
  );
  const setLimit = (backlog_count_limit: number | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { backlog_count_limit }),
    );
  await setLimit(1);
  try {
    const judged = await card(whole);
    assert.equal(judged.targets[0]?.measure, "count");
    assert.equal(judged.targets[0]?.state, "Over target");
    const part = await card(filtered);
    assert.deepEqual(part.targets, []);
    assert.equal(part.targetNote, "Targets apply to the whole site");
  } finally {
    await setLimit(null);
  }
});

it("removes a pin and leaves its source and the other pins", async () => {
  const view = await saveView(atFiller());
  const first = parseHomePin((await add(view.id)).body);
  const second = parseHomePin((await addCopy(view.id)).body);
  const gone = pinPath(first.id);
  assert.equal((await call(phone, "DELETE", gone)).status, 204);
  assert.equal((await call(phone, "DELETE", gone)).status, 204);
  assert.equal((await add(view.id, { id: first.id })).status, 404);
  assert.deepEqual(
    (await pins(laptop)).map((pin) => pin.id),
    [second.id],
  );
  const res = await call(phone, "GET", `/api/sites/${site}/backlog-views`);
  const views = parseSavedBacklogViews(res.body);
  assert.ok(views.some((each) => each.id === view.id));
});

it("withholds a removed source's name and settings, and still unpins it", async () => {
  const view = await saveView(atFiller(), { name: "Soon gone" });
  const linked = parseHomePin((await add(view.id)).body);
  const copied = parseHomePin((await addCopy(view.id)).body);
  assert.equal((await call(phone, "DELETE", viewPath(view.id))).status, 204);

  const answer = await call(laptop, "GET", pinPath());
  const shared = { kind: "backlog", view_id: view.id };
  assert.deepEqual(answer.body, {
    pins: [
      { ...shared, id: linked.id, link: "linked", state: "source_removed" },
      {
        ...shared,
        id: copied.id,
        link: "copy",
        state: "available",
        name: "Soon gone",
        settings: view.settings,
      },
    ],
  });

  assert.equal((await add(view.id)).status, 404);
  assert.equal((await call(phone, "DELETE", pinPath(linked.id))).status, 204);
});

it("answers a repeated add with the pin, and refuses the id for anything else", async () => {
  const view = await saveView(atFiller());
  const other = await saveView(openingBacklogView);
  const id = randomUUID();
  const made = await addCopy(view.id, id);
  await saveView(openingBacklogView, { id: view.id, revision: 1 });
  const again = await addCopy(view.id, id);
  assert.deepEqual([again.status, again.body], [200, made.body]);

  for (const changed of [
    await add(view.id, { id }),
    await addCopy(other.id, id),
  ]) {
    assert.equal(changed.status, 409);
    assert.deepEqual(changed.body, { error: "home_pin_changed" });
  }
  assert.equal((await pins(phone)).length, 1);
});

it("keeps a pin private to its person and site", async () => {
  const view = await saveView(atFiller(), { name: "Only mine" });
  const { id } = parseHomePin((await add(view.id)).body);
  assert.deepEqual(await pins(colleague), []);
  assert.deepEqual(await pins(admin), []);
  assert.deepEqual(await pins(phone, otherSite), []);
  for (const [token, at] of [
    [colleague, site],
    [admin, site],
    [phone, otherSite],
  ] as const) {
    assert.equal((await add(view.id, { token, at })).status, 404);
    assert.equal((await add(view.id, { id, token, at })).status, 404);
    assert.equal((await call(token, "DELETE", pinPath(id, at))).status, 404);
  }
  assert.equal((await pins(phone)).length, 1);
  const trail = await call(admin, "GET", `/api/sites/${site}/audit`);
  assert.equal(trail.status, 200);
  assert.doesNotMatch(JSON.stringify(trail.body), /Only mine|home_pin/);
});

it("checks the person's roles on every call, and gives pins back with access", async () => {
  const view = await saveView(atFiller());
  const { id } = parseHomePin((await add(view.id)).body);
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  for (const res of [
    await call(phone, "GET", pinPath()),
    await add(view.id),
    await add(view.id, { id }),
    await call(phone, "DELETE", pinPath(id)),
  ]) {
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: "not_found" });
  }
  await setRoles(["Viewer"]);
  assert.deepEqual(
    (await pins(phone)).map((pin) => pin.id),
    [id],
  );
});

it("refuses an add it can't read", async () => {
  const view = await saveView(atFiller());
  const refused = await call(phone, "PUT", pinPath(randomUUID()), {
    kind: "backlog",
    view_id: view.id,
    link: "shared",
  });
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.body, { error: "bad_request", field: "link" });
  assert.equal((await add(view.id, { id: "not-an-id" })).status, 404);
  assert.equal((await add(randomUUID())).status, 404);
  assert.deepEqual(await pins(phone), []);
});

it("has the database hold a pin to its owner, site, source and copy", async () => {
  const view = await saveView(atFiller());
  const row = { site_id: site, person_id: owner, backlog_view_id: view.id };
  const insert = (actor: string, values: Record<string, unknown>) =>
    withActor(h.appPool, actor, (tx) => createRecord(tx, "home_pin", values));
  await assert.rejects(insert(h.admin, row), /home_pin_not_owner/);
  await assert.rejects(
    insert(owner, { ...row, site_id: otherSite }),
    /home_pin_source_not_owned/,
  );
  await assert.rejects(
    insert(h.admin, { ...row, person_id: h.admin }),
    /home_pin_source_not_owned/,
  );
  await assert.rejects(
    insert(owner, { ...row, copied_name: "No settings" }),
    /home_pin_copy_whole/,
  );
  const made = await insert(owner, row);
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "home_pin", made.id, {
        copied_name: "Changed",
        copied_settings: "{}",
      }),
    ),
    /home_pin_kept/,
  );
});
