import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  backlogViewSettings,
  type HomeAudience,
  type HomeWidget,
  openingBacklogView,
  openingPmComplianceView,
  parseHomeDefault,
  parseHomeDefaults,
  parseHomeLayout,
  parseHomePins,
  parseHomeStart,
  parseNotificationPage,
  type Role,
  type SaveHomeDefault,
} from "@hum/session";
import { createHomeDefaultsService } from "../src/home-defaults.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let admin = "";
let adminToken = "";
let tech = "";
let techToken = "";
let planner = "";
let plannerToken = "";
let site = "";
let otherSite = "";
let days = "";
let nights = "";

before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());
beforeEach(async () => {
  const tag = randomUUID().slice(0, 8);
  admin = await h.person(`Sample Admin ${tag}`);
  tech = await h.person(`Sample Technician ${tag}`);
  planner = await h.person(`Sample Planner ${tag}`);
  site = (await h.createSite(`Example ${tag} A`, [admin], ["Admin"])).id;
  otherSite = (await h.createSite(`Example ${tag} B`, [admin], ["Admin"])).id;
  await join(tech, ["Technician"]);
  await join(planner, ["Planner"]);
  days = await crew("Days", [tech]);
  nights = await crew("Nights", []);
  adminToken = (await h.signIn(admin)).token;
  techToken = (await h.signIn(tech)).token;
  plannerToken = (await h.signIn(planner)).token;
});

const join = (person: string, roles: Role[]) =>
  withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", { site_id: site, person_id: person, roles }),
  );

async function crew(name: string, members: string[], at = site) {
  const made = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_crew", {
      site_id: at,
      name,
      member_ids: JSON.stringify(members),
    }),
  );
  return made.id;
}
const setCrew = (id: string, members: string[]) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_crew", id, { member_ids: JSON.stringify(members) }),
  );
async function setRoles(person: string, roles: Role[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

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
type Answer = Awaited<ReturnType<typeof call>>;
const ok = (res: Answer): unknown => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.cache, "no-store");
  return res.body;
};
const refused = (res: Answer, status: number, error: string) =>
  assert.deepEqual([res.status, res.body], [status, { error }]);

const defaults = (on = site) => `/api/sites/${on}/home-defaults`;
const startPath = (on = site) => `/api/sites/${on}/home-start`;

const backlog: HomeWidget = {
  kind: "backlog",
  name: "Backlog",
  size: "small",
  settings: backlogViewSettings(openingBacklogView),
};
const compliance: HomeWidget = {
  kind: "pm_compliance",
  name: "PM compliance",
  size: "large",
  settings: openingPmComplianceView,
};
const SITE: HomeAudience = { level: "site" };
const layout = (
  audience: HomeAudience,
  name = "Weekday start",
): SaveHomeDefault => ({
  revision: 0,
  name,
  summary: "PM compliance beside the Backlog",
  audience,
  widgets: [compliance, backlog],
});
const put = (id: string, input: SaveHomeDefault, token = adminToken) =>
  call(token, "PUT", `${defaults()}/${id}`, input);
async function publish(audience: HomeAudience, name?: string) {
  return parseHomeDefault(ok(await put(randomUUID(), layout(audience, name))));
}
const withdraw = (id: string, revision: number, token = adminToken) =>
  call(token, "DELETE", `${defaults()}/${id}?revision=${revision}`);
const start = async (token = techToken) =>
  parseHomeStart(ok(await call(token, "GET", startPath())));
const preview = (id: string, token = techToken) =>
  call(token, "GET", `${defaults()}/${id}`);
const choose = (choice: unknown, token = techToken) =>
  call(token, "PUT", startPath(), choice);
const adopt = ({ id, revision }: { id: string; revision: number }) => ({
  kind: "default",
  id,
  revision,
});
/** The one default a person opens with, or how Home starts instead. */
async function opens(token = techToken) {
  const { start: at } = await start(token);
  return at.kind === "default" ? at.default.id : at.kind;
}

async function pinOwn(token = techToken) {
  const view = randomUUID();
  ok(
    await call(token, "PUT", `/api/sites/${site}/backlog-views/${view}`, {
      name: "My private queue",
      revision: 0,
      settings: backlogViewSettings(openingBacklogView),
    }),
  );
  const pin = randomUUID();
  ok(
    await call(token, "PUT", `/api/sites/${site}/home-pins/${pin}`, {
      kind: "backlog",
      view_id: view,
    }),
  );
  return pin;
}

it("falls back from team to role to site to the built-in role layout", async () => {
  assert.equal(await opens(), "role");
  const forSite = await publish(SITE);
  assert.equal(await opens(), forSite.id);
  const forRole = await publish({ level: "role", role: "Technician" });
  assert.equal(await opens(), forRole.id);
  const forTeam = await publish({ level: "team", crew_id: days });
  assert.equal(await opens(), forTeam.id);
  assert.equal(await opens(plannerToken), forSite.id);

  for (const [gone, next] of [
    [forTeam, forRole.id],
    [forRole, forSite.id],
    [forSite, "role"],
  ] as const) {
    assert.equal((await withdraw(gone.id, gone.revision)).status, 204);
    assert.equal(await opens(), next);
  }
});

it("offers only a tie at the highest level, and keeps the other layouts available", async () => {
  await setCrew(nights, [tech]);
  const a = await publish({ level: "team", crew_id: days }, "A days");
  const b = await publish({ level: "team", crew_id: nights }, "B nights");
  const c = await publish(SITE, "C site");
  const d = await publish(SITE, "D site");
  await publish({ level: "role", role: "Planner" }, "Planner only");
  const tied = await start();
  assert.equal(tied.start.kind, "choose");
  assert.deepEqual(
    tied.start.kind === "choose" && tied.start.options.map(({ id }) => id),
    [a.id, b.id],
  );
  assert.deepEqual(
    tied.defaults.map(({ id }) => id),
    [a.id, b.id, c.id, d.id],
  );
  assert.doesNotMatch(JSON.stringify(tied), /Planner only|widgets/);

  await setCrew(nights, []);
  assert.equal(await opens(), a.id);
});

it("previews and adopts a default without touching the person's own Home", async () => {
  const pin = await pinOwn();
  const saved = parseHomeLayout(
    ok(
      await call(techToken, "PUT", `/api/sites/${site}/home-layouts/web`, {
        revision: 0,
        placements: [{ pin_id: pin, size: "large" }],
      }),
    ),
  );
  const mine = async () => [
    parseHomePins(
      ok(await call(techToken, "GET", `/api/sites/${site}/home-pins`)),
    ).map(({ id }) => id),
    parseHomeLayout(
      ok(await call(techToken, "GET", `/api/sites/${site}/home-layouts/web`)),
    ),
  ];
  const team = await publish({ level: "team", crew_id: days });
  assert.equal(await opens(), "own");
  const shown = parseHomeDefault(ok(await preview(team.id)));
  assert.deepEqual(shown.widgets, [compliance, backlog]);
  assert.equal(await opens(), "own");

  ok(await choose(adopt(team)));
  assert.equal(await opens(), team.id);
  assert.deepEqual(await mine(), [[pin], saved]);
  const changed = parseHomeDefault(
    ok(
      await put(team.id, {
        ...layout(team.audience, "Weekday start 2"),
        revision: team.revision,
      }),
    ),
  );
  assert.deepEqual(await mine(), [[pin], saved]);

  ok(await choose({ kind: "own" }));
  assert.equal(await opens(), "own");
  ok(await choose(adopt(changed)));
  assert.equal(await opens(), team.id);
  assert.deepEqual(await mine(), [[pin], saved]);
});

it("checks access again before a preview and a choice", async () => {
  const team = await publish({ level: "team", crew_id: days });
  const forPlanner = await publish({ level: "role", role: "Planner" });
  refused(await preview(forPlanner.id), 404, "not_found");
  refused(await choose(adopt(forPlanner)), 404, "not_found");
  refused(await preview(randomUUID()), 404, "not_found");

  ok(await choose(adopt(team)));
  await setCrew(days, []);
  assert.equal(await opens(), "role");
  assert.deepEqual((await start()).defaults, []);
  refused(await preview(team.id), 404, "not_found");
  refused(await choose(adopt(team)), 404, "not_found");

  await setCrew(days, [tech]);
  assert.equal(await opens(), team.id);
  const service = createHomeDefaultsService({ pool: h.appPool });
  await setRoles(tech, ["Requester"]);
  for (const res of [
    await call(techToken, "GET", startPath()),
    await preview(team.id),
    await choose(adopt(team)),
  ])
    refused(res, 404, "not_found");
  for (const result of [
    await service.start(tech, site),
    await service.preview(tech, site, team.id),
    await service.choose(tech, site, { kind: "own" }),
  ])
    assert.deepEqual(result, { error: "not_found" });
});

it("refuses to adopt a default that changed after its preview", async () => {
  const seen = await publish(SITE);
  const now = parseHomeDefault(
    ok(await put(seen.id, { ...layout(SITE, "Newer"), revision: 1 })),
  );
  refused(await choose(adopt(seen)), 409, "home_default_changed");
  const chosen = await choose(adopt(now));
  ok(chosen);
  assert.deepEqual(await choose(adopt(now)), chosen);
  const both = await Promise.all([
    choose({ kind: "own" }, plannerToken),
    choose(adopt(now), plannerToken),
  ]);
  assert.deepEqual(
    both.map(({ status }) => status),
    [200, 200],
  );
});

it("lets only an Admin publish, change, list and withdraw", async () => {
  const made = await publish(SITE);
  const next = { ...layout(SITE, "Taken over"), revision: made.revision };
  for (const res of [
    await put(made.id, next, plannerToken),
    await put(randomUUID(), layout(SITE), plannerToken),
    await withdraw(made.id, made.revision, plannerToken),
    await call(plannerToken, "GET", defaults()),
  ])
    refused(res, 403, "role_refused");
  const service = createHomeDefaultsService({ pool: h.appPool });
  assert.deepEqual(await service.publish(planner, site, made.id, next), {
    error: "role_refused",
  });
  assert.deepEqual(
    parseHomeDefaults(ok(await call(adminToken, "GET", defaults()))),
    [made],
  );
  const forTeam = await publish({ level: "team", crew_id: days });
  assert.deepEqual(
    parseHomeDefault(ok(await preview(forTeam.id, adminToken))),
    forTeam,
  );
});

it("answers a repeat, and refuses a stale change or withdrawal", async () => {
  const id = randomUUID();
  const first = await put(id, layout(SITE));
  assert.deepEqual(await put(id, layout(SITE)), first);
  refused(
    await put(id, layout(SITE, "Stale")),
    409,
    "home_default_changed",
  );
  refused(
    await put(randomUUID(), { ...layout(SITE), revision: 3 }),
    404,
    "not_found",
  );
  refused(
    await put(id, {
      ...layout({ level: "role", role: "Planner" }),
      revision: 1,
    }),
    409,
    "home_default_audience_kept",
  );
  refused(await withdraw(id, 7), 409, "home_default_changed");
  assert.equal((await withdraw(id, 1)).status, 204);
  assert.equal((await withdraw(id, 1)).status, 204);
  refused(await put(id, layout(SITE, "Back again")), 404, "not_found");
});

it("never carries the publisher's pins, views or another site's records", async () => {
  const pin = await pinOwn(adminToken);
  const made = await publish(SITE);
  const seen = JSON.stringify([
    ok(await preview(made.id)),
    ok(await call(techToken, "GET", startPath())),
  ]);
  for (const secret of [pin, admin, "My private queue"])
    assert.ok(!seen.includes(secret), secret);
  const smuggled = await call(
    adminToken,
    "PUT",
    `${defaults()}/${randomUUID()}`,
    { ...layout(SITE), widgets: [{ ...backlog, pin_id: pin }] },
  );
  assert.deepEqual(
    [smuggled.status, smuggled.body],
    [400, { error: "bad_request", field: "widgets" }],
  );

  const elsewhere = await crew("Elsewhere", [], otherSite);
  refused(
    await put(randomUUID(), layout({ level: "team", crew_id: elsewhere })),
    409,
    "home_default_not_at_site",
  );
  for (const widget of [
    {
      ...compliance,
      settings: {
        ...openingPmComplianceView,
        filters: { ...openingPmComplianceView.filters, crew: elsewhere },
      },
    },
    {
      ...backlog,
      settings: {
        ...backlogViewSettings(openingBacklogView),
        filters: { ...openingBacklogView.filters, asset: randomUUID() },
      },
    },
  ] as HomeWidget[])
    refused(
      await put(randomUUID(), { ...layout(SITE), widgets: [widget] }),
      409,
      "home_default_not_at_site",
    );
  refused(
    await call(adminToken, "GET", `${defaults(otherSite)}/${made.id}`),
    404,
    "not_found",
  );
  const own = await publish({ level: "team", crew_id: days });
  const filtered = await put(randomUUID(), {
    ...layout(SITE, "Days only"),
    widgets: [
      {
        kind: "pm_compliance",
        name: "Days",
        size: "medium",
        settings: {
          ...openingPmComplianceView,
          filters: {
            ...openingPmComplianceView.filters,
            crew: days,
            location: "none",
          },
        },
      },
    ],
  });
  ok(filtered);
  assert.equal(await opens(), own.id);
});

const notices = async (token: string) =>
  parseNotificationPage(
    (await call(token, "GET", `/api/notifications?site=${site}`)).body,
  ).notifications.filter(({ kind }) => kind === "home_default_changed");

it("tells the people a default is for, at its site, inbox only", async () => {
  const outsider = await h.person(`Sample Outsider ${randomUUID()}`);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: otherSite,
      person_id: outsider,
      roles: ["Technician"],
    }),
  );
  const outsiderToken = (await h.signIn(outsider)).token;
  const made = await publish({ level: "team", crew_id: days });
  assert.deepEqual(await dispatchEvents(h.appPool), []);
  const [notice, ...others] = await notices(techToken);
  assert.ok(notice);
  assert.deepEqual(others, []);
  assert.deepEqual(
    [notice.site_id, notice.record_table, notice.record_id, notice.title],
    [site, "home_default", made.id, "Weekday start"],
  );
  assert.equal(notice.update_count, 1);
  for (const token of [adminToken, plannerToken, outsiderToken])
    assert.deepEqual(await notices(token), []);

  ok(await put(made.id, { ...layout(made.audience, "Changed"), revision: 1 }));
  await dispatchEvents(h.appPool);
  assert.deepEqual(
    (await notices(techToken)).map((n) => [n.title, n.update_count]),
    [["Changed", 2]],
  );
  assert.equal((await withdraw(made.id, 2)).status, 204);
  await dispatchEvents(h.appPool);
  assert.deepEqual(
    (await notices(techToken)).map((n) => n.update_count),
    [3],
  );

  await setCrew(days, []);
  assert.deepEqual(await notices(techToken), []);
});

it("raises nothing for a repeat or a refused change", async () => {
  const made = await publish(SITE);
  ok(await put(made.id, layout(SITE)));
  await put(made.id, layout(SITE, "Stale"));
  await withdraw(made.id, 9);
  const { rows } = await h.pool.query(
    "SELECT 1 FROM hum_event WHERE kind = 'home_default_changed' AND record_id = $1",
    [made.id],
  );
  assert.equal(rows.length, 1);
});

it("has the database hold a default to its audience and a choice to its person", async () => {
  const made = await publish({ level: "team", crew_id: days });
  const elsewhere = await crew("Elsewhere", [], otherSite);
  await assert.rejects(
    withActor(h.appPool, admin, (tx) =>
      updateRecord(tx, "home_default", made.id, { crew_id: nights }),
    ),
    /home_default_audience_kept/,
  );
  await assert.rejects(
    withActor(h.appPool, admin, (tx) =>
      createRecord(tx, "home_default", {
        site_id: site,
        crew_id: elsewhere,
        name: "Wrong team",
        summary: "Not here",
        widgets: JSON.stringify([backlog]),
      }),
    ),
    /home_default_crew_not_at_site/,
  );
  const pick = (actor: string, values: Record<string, unknown>) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, "home_start_choice", {
        site_id: site,
        person_id: tech,
        ...values,
      }),
    );
  await assert.rejects(pick(admin, {}), /home_start_choice_not_owner/);
  await assert.rejects(
    pick(tech, { site_id: otherSite, home_default_id: made.id }),
    /home_start_choice_not_at_site/,
  );
  await pick(tech, {});
  await assert.rejects(pick(tech, {}), /home_start_choice_once/);
});
