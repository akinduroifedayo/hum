import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogViewSettings,
  backlogReport,
  backlogViewSettings,
  labourTotal,
  openingBacklogView,
  openSavedBacklogView,
  parseBacklog,
  parseSavedBacklogView,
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
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  site = (await h.createSite("Example Bottling 1", [owner, other])).id;
  otherSite = (await h.createSite("Example Bottling 2", [owner])).id;
  phone = (await h.signIn(owner)).token;
  laptop = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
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
    await addOrder(tx, filler, 2);
    await addOrder(tx, (await asset("Capper C-1")).id, 5);
  });
});
after(() => h?.close());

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

const settings = (
  over: Partial<BacklogViewSettings> = {},
): BacklogViewSettings => ({
  measure: "hours",
  presentation: "bars",
  filters: { asset: filler, location: null, priority: null, assignee: null },
  sort: { field: "labour", direction: "desc" },
  columns: ["labour", "status"],
  ...over,
});

const path = (id = "", at = site) =>
  `/api/sites/${at}/backlog-views${id && `/${id}`}`;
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
const save = (id: string, name: string, over = {}, token = phone, at = site) =>
  call(token, "PUT", path(id, at), {
    name,
    revision: 0,
    settings: settings(),
    ...over,
  });
async function views(token: string, at = site) {
  const res = await call(token, "GET", path("", at));
  assert.equal(res.status, 200);
  assert.equal(res.cache, "no-store");
  return parseSavedBacklogViews(res.body);
}

it("reopens on another device with the settings saved and today's values", async () => {
  const id = randomUUID();
  const made = await save(id, "Filler hours");
  assert.equal(made.status, 200);
  assert.deepEqual(parseSavedBacklogView(made.body), {
    id,
    revision: 1,
    name: "Filler hours",
    settings: settings(),
  });

  const found = (await views(laptop)).find((view) => view.id === id);
  assert.ok(found);
  const view = openSavedBacklogView(found);
  assert.deepEqual(backlogViewSettings(view), settings());
  const total = async () => {
    const res = await call(laptop, "GET", `/api/sites/${site}/backlog`);
    const report = backlogReport(parseBacklog(res.body).orders, view);
    return { count: report.orders.length, ...labourTotal(report.orders) };
  };
  assert.deepEqual(await total(), { count: 1, hours: 2, missing: 0 });
  await withActor(h.appPool, h.admin, (tx) => addOrder(tx, filler, 1.5));
  assert.deepEqual(await total(), { count: 2, hours: 3.5, missing: 0 });
});

it("keeps a view private to its person and site", async () => {
  const id = randomUUID();
  await save(id, "Only mine");
  assert.deepEqual(await views(colleague), []);
  assert.deepEqual(await views(admin), []);
  assert.deepEqual(await views(phone, otherSite), []);
  for (const [token, at] of [
    [colleague, site],
    [admin, site],
    [phone, otherSite],
  ] as const) {
    for (const revision of [0, 1])
      assert.equal(
        (await save(id, "Taken", { revision }, token, at)).status,
        404,
      );
    assert.equal((await call(token, "DELETE", path(id, at))).status, 404);
  }
  assert.ok((await views(phone)).some((view) => view.name === "Only mine"));

  const trail = await call(admin, "GET", `/api/sites/${site}/audit`);
  assert.equal(trail.status, 200);
  assert.doesNotMatch(JSON.stringify(trail.body), /Only mine|backlog_view/);
});

it("saves over the revision last read, and a repeated save changes nothing", async () => {
  const id = randomUUID();
  await save(id, "Shift start");
  assert.equal(
    parseSavedBacklogView((await save(id, "Shift start")).body).revision,
    1,
  );

  const next = { revision: 1, settings: settings({ measure: "count" }) };
  const updated = parseSavedBacklogView(
    (await save(id, "Shift start", next)).body,
  );
  assert.equal(updated.revision, 2);
  assert.equal(updated.settings.measure, "count");
  assert.equal(
    parseSavedBacklogView((await save(id, "Shift start", next)).body).revision,
    2,
  );

  const stale = await save(id, "Old copy", { revision: 1 }, laptop);
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: "backlog_view_changed" });
  assert.equal(
    (await save(randomUUID(), "Never made", { revision: 1 })).status,
    404,
  );
});

it("refuses a second view of the same name, and frees the name on removal", async () => {
  const id = randomUUID();
  await save(id, "Line 3");
  const twin = await save(randomUUID(), "LINE 3");
  assert.equal(twin.status, 409);
  assert.deepEqual(twin.body, { error: "backlog_view_name_taken" });

  assert.equal((await call(phone, "DELETE", path(id))).status, 204);
  assert.equal((await call(phone, "DELETE", path(id))).status, 204);
  assert.equal((await save(id, "Line 3")).status, 404);
  assert.equal((await save(randomUUID(), "Line 3")).status, 200);
});

it("refuses settings it can't keep whole", async () => {
  const id = randomUUID();
  const { filters } = settings();
  const refused = await save(id, "Broken", {
    settings: settings({ filters: { ...filters, asset: "not-an-asset" } }),
  });
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.body, { error: "bad_request", field: "filters" });
  assert.equal((await save("not-an-id", "Broken")).status, 404);
  assert.ok(!(await views(phone)).some((view) => view.name === "Broken"));
});

it("keeps a filter on something no longer in Backlog, and lists nothing", async () => {
  const id = randomUUID();
  const { filters } = settings();
  const gone = randomUUID();
  await save(id, "Gone", {
    settings: settings({ filters: { ...filters, asset: gone } }),
  });
  const found = (await views(laptop)).find((view) => view.id === id);
  assert.ok(found);
  assert.equal(found.settings.filters.asset, gone);
  const res = await call(laptop, "GET", `/api/sites/${site}/backlog`);
  const { orders } = parseBacklog(res.body);
  assert.ok(orders.length > 0);
  assert.equal(
    backlogReport(orders, openSavedBacklogView(found)).orders.length,
    0,
  );
});

it("checks the person's roles on every call, and gives views back with access", async () => {
  const id = randomUUID();
  await save(id, "Before the change");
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
    await call(phone, "GET", path()),
    await save(id, "After the change", { revision: 1 }),
    await call(phone, "DELETE", path(id)),
  ]) {
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: "not_found" });
  }
  await setRoles(["Viewer"]);
  const back = (await views(phone)).find((view) => view.id === id);
  assert.equal(back?.name, "Before the change");
});

it("has the database hold a view to its owner and site", async () => {
  const row = {
    site_id: site,
    person_id: owner,
    name: "Direct",
    settings: JSON.stringify(backlogViewSettings(openingBacklogView)),
  };
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "backlog_view", row),
    ),
    /backlog_view_not_owner/,
  );
  const made = await withActor(h.appPool, owner, (tx) =>
    createRecord(tx, "backlog_view", row),
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "backlog_view", made.id, { site_id: otherSite }),
    ),
    /backlog_view_scope_kept/,
  );
});
