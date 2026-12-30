import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  openingReportOverviewSettings,
  parseSavedReportOverviewView,
  parseSavedReportOverviewViews,
  REPORT_OVERVIEW_LAYOUT,
  type ReportOverviewSettings,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let site = "";
let otherSite = "";
let phone = "";
let laptop = "";
let colleague = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  site = (await h.createSite("Example Bottling 1", [owner, other])).id;
  otherSite = (await h.createSite("Example Bottling 2", [owner])).id;
  phone = (await h.signIn(owner)).token;
  laptop = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
});
after(() => h?.close());

const settings = (
  over: Partial<ReportOverviewSettings> = {},
): ReportOverviewSettings => ({
  title: "Line 3 backlog",
  style: "bars",
  height: "tall",
  compare: false,
  limit: true,
  by: "age",
  period: { kind: "to_date", unit: "month" },
  ...over,
});
const path = (id = "", at = site) =>
  `/api/sites/${at}/report-overview-views${id && `/${id}`}`;
async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    // biome-ignore lint/suspicious/noExplicitAny: the helper reads several response shapes
    body: (res.status === 204 ? null : await res.json()) as any,
  };
}
const save = (
  id: string,
  over: Record<string, unknown> = {},
  token = phone,
  at = site,
) => {
  const { settings: asked = settings(), ...rest } = over;
  const { period, ...layout } = asked as Record<string, unknown>;
  const sent = new URLSearchParams({ period: JSON.stringify(period) });
  return call(token, "PUT", `${path(id, at)}?${sent}`, {
    name: REPORT_OVERVIEW_LAYOUT,
    revision: 0,
    settings: layout,
    ...rest,
  });
};
const layouts = async (token: string, at = site) => {
  const res = await call(token, "GET", `${path("", at)}?with=period`);
  assert.equal(res.status, 200);
  return parseSavedReportOverviewViews(res.body);
};

it("keeps one layout for its person and site, and saves over the last one read", async () => {
  const id = randomUUID();
  const made = await save(id);
  assert.equal(made.status, 200);
  assert.deepEqual(parseSavedReportOverviewView(made.body), {
    id,
    revision: 1,
    name: REPORT_OVERVIEW_LAYOUT,
    settings: settings(),
  });
  assert.deepEqual((await layouts(laptop))[0]?.settings, settings());
  assert.deepEqual(await layouts(colleague), []);
  assert.deepEqual(await layouts(phone, otherSite), []);
  assert.equal((await save(id, { revision: 1 }, colleague)).status, 404);

  const second = await save(randomUUID(), {}, laptop);
  assert.equal(second.status, 409);
  assert.deepEqual(second.body, { error: "report_overview_view_name_taken" });

  const next = { revision: 1, settings: openingReportOverviewSettings };
  const updated = await save(id, next, laptop);
  assert.equal(parseSavedReportOverviewView(updated.body).revision, 2);
  const stale = await save(id, { revision: 1 });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: "report_overview_view_changed" });
  assert.deepEqual(
    (await layouts(phone))[0]?.settings,
    openingReportOverviewSettings,
  );
});

it("refuses a layout it can't keep whole", async () => {
  for (const broken of [
    settings({ title: "x".repeat(49) }),
    { ...settings(), style: "pie" },
    { ...settings(), compare: "yes" },
    { ...settings(), extra: true },
    { ...settings(), period: { kind: "rolling", days: 0 } },
  ]) {
    const res = await save(
      randomUUID(),
      { settings: broken },
      phone,
      otherSite,
    );
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: "bad_request", field: "settings" });
  }
  assert.deepEqual(await layouts(phone, otherSite), []);
});

it("opens a layout saved before the overview kept dates, and keeps the dates chosen next", async () => {
  const person = await h.person("Sample Earlier Owner");
  const { id: at } = await h.createSite("Example Bottling 3", [person]);
  const { token } = await h.signIn(person);
  const { period, ...before } = settings();
  assert.ok(period);
  const { id } = await withActor(h.appPool, person, (tx) =>
    createRecord(tx, "report_overview_view", {
      site_id: at,
      person_id: person,
      name: REPORT_OVERVIEW_LAYOUT,
      settings: JSON.stringify(before),
    }),
  );
  const [found] = await layouts(token, at);
  assert.deepEqual(found?.settings, {
    ...before,
    period: { kind: "rolling", days: 30 },
  });
  const fixed = settings({
    period: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
  });
  const saved = await save(
    id,
    { revision: found?.revision, settings: fixed },
    token,
    at,
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual((await layouts(token, at))[0]?.settings, fixed);
});

it("has the database hold a layout to its owner and site", async () => {
  const row = {
    site_id: otherSite,
    person_id: owner,
    name: "Direct",
    settings: JSON.stringify(settings()),
  };
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "report_overview_view", row),
    ),
    /report_overview_view_not_owner/,
  );
  const made = await withActor(h.appPool, owner, (tx) =>
    createRecord(tx, "report_overview_view", row),
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "report_overview_view", made.id, { site_id: site }),
    ),
    /report_overview_view_scope_kept/,
  );
});

/** The settings a Hum from before the period reads, and nothing else. */
const OLDER = ["title", "style", "height", "compare", "limit", "by"];
const older = () => {
  const { period: _, ...rest } = settings();
  return rest;
};
const stored = async (id: string) =>
  (
    await h.pool.query(
      "SELECT settings, period FROM report_overview_view WHERE id = $1",
      [id],
    )
  ).rows[0];

const ownSite = async () =>
  (await h.createSite("Example Bottling 4", [owner])).id;

it("#1731: keeps the period where an older Hum still reads and saves the row", async () => {
  const at = await ownSite();
  const id = randomUUID();
  const made = await save(id, {}, phone, at);
  assert.equal(made.status, 200);
  const row = await stored(id);
  assert.deepEqual(Object.keys(row.settings).sort(), [...OLDER].sort());
  assert.deepEqual(row.period, settings().period);

  // What the older Hum runs when it saves the layout again.
  await withActor(h.appPool, owner, (tx) =>
    updateRecord(tx, "report_overview_view", id, {
      name: REPORT_OVERVIEW_LAYOUT,
      settings: JSON.stringify({ ...older(), title: "Saved by the older Hum" }),
    }),
  );
  const [read] = await layouts(phone, at);
  assert.equal(read?.settings.title, "Saved by the older Hum");
  assert.deepEqual(read?.settings.period, settings().period);
});

it("#1731: answers a tab from before the period in its own shape, and keeps the period it can't send", async () => {
  const at = await ownSite();
  await save(randomUUID(), {}, phone, at);
  const [mine] = await layouts(phone, at);
  assert.ok(mine);
  const listed = await call(phone, "GET", path("", at));
  assert.deepEqual(Object.keys(listed.body.views[0]).sort(), [
    "id",
    "name",
    "revision",
    "settings",
  ]);
  assert.deepEqual(
    Object.keys(listed.body.views[0].settings).sort(),
    [...OLDER].sort(),
  );
  const body = {
    name: REPORT_OVERVIEW_LAYOUT,
    revision: mine.revision,
    settings: { ...older(), title: "Saved by an older tab" },
  };
  const put = await call(phone, "PUT", path(mine.id, at), body);
  assert.equal(put.status, 200);
  assert.equal("period" in put.body, false);
  const [after] = await layouts(phone, at);
  assert.equal(after?.settings.title, "Saved by an older tab");
  assert.deepEqual(after?.settings.period, settings().period);
});

it("#1731: refuses a period it can't read", async () => {
  for (const period of ["{", '{"kind":"rolling","days":0}']) {
    const res = await call(
      phone,
      "PUT",
      `${path(randomUUID())}?period=${encodeURIComponent(period)}`,
      { name: "x", revision: 0, settings: older() },
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.field, "settings");
  }
});
