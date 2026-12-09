import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, readAuditTrail, withActor } from "@hum/db";
import {
  parsePeopleView,
  parsePersonWithLink,
  parseRoleChangeAnswer,
  parseSessionView,
  parseSitesView,
  type Role,
  type RoleChange,
} from "@hum/session";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Credentials = Record<string, string>;

describe("changing roles (#67, Roles rules 6 and 9, Sites rule 11, Foundation rule 10)", () => {
  let h: SyncHarness;
  let ada: Credentials;
  let home: string;
  let tulsa: string;

  function call(
    method: string,
    path: string,
    credentials: Credentials,
    body?: unknown,
  ) {
    return h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  const change = (who: Credentials, id: string, body: RoleChange) =>
    call("PATCH", `/api/people/${id}/roles`, who, body);

  async function changed(who: Credentials, id: string, body: RoleChange) {
    const res = await change(who, id, body);
    assert.equal(res.status, 200, await res.clone().text());
    return parseRoleChangeAnswer(await res.json()).person;
  }

  async function member(personId: string, siteId: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: personId,
        roles,
      }),
    );
  }

  async function signedIn(personId: string) {
    return h.bearer((await h.signIn(personId)).token);
  }

  async function session(who: Credentials) {
    const res = await call("GET", "/api/session", who);
    assert.equal(res.status, 200);
    return parseSessionView(await res.json());
  }

  const rolesBySite = async (who: Credentials) =>
    Object.fromEntries(
      (await session(who)).sites.map((s) => [s.id, s.roles]),
    ) as Record<string, Role[]>;

  const memberTrail = async (personId: string) => {
    const rows = await h.pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 ORDER BY created_at",
      [personId],
    );
    const trails = await Promise.all(
      rows.rows.map((r) => readAuditTrail(h.pool, "site_member", r.id)),
    );
    return trails.flat();
  };

  before(async () => {
    h = await startSyncHarness();
    ada = await signedIn(h.admin);
    home = (await session(ada)).sites[0]?.id ?? "";
    const created = await call("POST", "/api/sites", ada, {
      name: "Tulsa Plant 01",
      code: "T01",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(created.status, 201);
    tulsa = ((await created.json()) as { id: string }).id;
  });
  after(() => h.close());

  it("an Admin adds a role at a site; roles combine and the change is audited before and after", async () => {
    const ben = await h.person("Ben Okafor");
    await member(ben, home, ["Technician"]);
    const person = await changed(ada, ben, {
      scope: "site",
      site_id: home,
      roles: ["Technician", "Planner"],
      from: ["Technician"],
    });
    assert.deepEqual(
      person?.sites.map((s) => [s.id, s.roles, s.may_edit]),
      [[home, ["Technician", "Planner"], true]],
    );
    assert.deepEqual((await rolesBySite(await signedIn(ben)))[home], [
      "Technician",
      "Planner",
    ]);
    const trail = await memberTrail(ben);
    assert.deepEqual(
      trail.map((e) => [
        e.action,
        e.created_by,
        e.before_value?.roles ?? null,
        e.after_value.roles,
      ]),
      [
        ["create", h.admin, null, ["Technician"]],
        ["update", h.admin, ["Technician"], ["Technician", "Planner"]],
      ],
    );
  });

  it("a replay changes nothing, and a change made meanwhile is never overwritten", async () => {
    const cy = await h.person("Cy Marsh");
    await member(cy, home, ["Viewer"]);
    const body: RoleChange = {
      scope: "site",
      site_id: home,
      roles: ["Storekeeper"],
      from: ["Viewer"],
    };
    await changed(ada, cy, body);
    await changed(ada, cy, body);
    assert.equal((await memberTrail(cy)).length, 2, "the replay wrote nothing");

    const stale = await change(ada, cy, {
      scope: "site",
      site_id: home,
      roles: ["Viewer", "Technician"],
      from: ["Viewer"],
    });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { error: "roles_changed" });
    assert.deepEqual((await rolesBySite(await signedIn(cy)))[home], [
      "Storekeeper",
    ]);
  });

  it("gives a new site and takes it away, leaving other sites untouched; the phone follows on its next sync", async () => {
    const dia = await h.person("Dia Park");
    await member(dia, home, ["Technician"]);
    const phone = await h.device(dia, "dia-phone");
    await phone.engine.pull();
    assert.equal(phone.store.record("site", tulsa), undefined);

    await changed(ada, dia, {
      scope: "site",
      site_id: tulsa,
      roles: ["Viewer"],
      from: [],
    });
    await phone.engine.pull();
    assert.ok(phone.store.record("site", tulsa), "the phone now has Tulsa");

    const person = await changed(ada, dia, {
      scope: "site",
      site_id: tulsa,
      roles: [],
      from: ["Viewer"],
    });
    assert.deepEqual(
      person?.sites.map((s) => s.id),
      [home],
    );
    assert.ok(person?.addable_sites.some((s) => s.id === tulsa));
    await phone.engine.pull();
    assert.equal(phone.store.record("site", tulsa), undefined);
    assert.deepEqual(await rolesBySite(await signedIn(dia)), {
      [home]: ["Technician"],
    });
    const removal = (await memberTrail(dia)).at(-1);
    assert.equal(removal?.action, "remove");
    assert.deepEqual(removal?.before_value?.roles, ["Viewer"]);
    assert.deepEqual(removal?.after_value.roles, []);
  });

  it("a company role spans every site, and needs a company-level Admin", async () => {
    const eli = await h.person("Eli Novak");
    await member(eli, home, ["Viewer"]);
    const person = await changed(ada, eli, {
      scope: "company",
      role: "Manager",
      from: null,
    });
    assert.equal(person?.company_role, "Manager");
    const eliSession = await signedIn(eli);
    assert.deepEqual(await rolesBySite(eliSession), {
      [home]: ["Viewer", "Manager"],
      [tulsa]: ["Manager"],
    });
    const trail = await readAuditTrail(h.pool, "person", eli);
    assert.deepEqual(
      trail
        .filter((e) => e.action === "update")
        .map((e) => [e.before_value?.company_role, e.after_value.company_role]),
      [[null, "Manager"]],
    );

    const siteAdmin = await h.person("Fay Ortiz");
    await member(siteAdmin, tulsa, ["Admin"]);
    const fay = await signedIn(siteAdmin);
    const refused = await change(fay, eli, {
      scope: "company",
      role: null,
      from: "Manager",
    });
    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), { error: "not_allowed" });
    assert.equal((await session(eliSession)).company_role, "Manager");
  });

  it("keeps visible company-only sites on the person page after direct roles are removed", async () => {
    const kim = await h.person("Kim Ryan", "Manager");
    await member(kim, home, ["Planner"]);

    const cleared = await changed(ada, kim, {
      scope: "site",
      site_id: home,
      from: ["Planner"],
      roles: [],
    });
    assert.ok(cleared);
    assert.deepEqual(cleared.addable_sites, []);
    assert.deepEqual(
      Object.fromEntries(cleared.sites.map((site) => [site.id, site.roles])),
      { [home]: [], [tulsa]: [] },
    );
    assert.equal(cleared.company_role, "Manager");

    const siteAdmin = await h.person("Syd Lane");
    await member(siteAdmin, tulsa, ["Admin"]);
    const restored = await changed(await signedIn(siteAdmin), kim, {
      scope: "site",
      site_id: tulsa,
      from: [],
      roles: ["Viewer"],
    });
    assert.ok(restored);
    assert.deepEqual(
      restored.sites.map((site) => [site.id, site.roles]),
      [[tulsa, ["Viewer"]]],
    );
    assert.equal(restored.company_role, "Manager");
  });

  it("a site's Admin changes roles only at that site, and is told nothing about sites they can't see", async () => {
    const gus = await h.person("Gus Hale");
    await member(gus, home, ["Technician"]);
    await member(gus, tulsa, ["Technician"]);
    const siteAdmin = await h.person("Hana Ito");
    await member(siteAdmin, tulsa, ["Admin"]);
    const hana = await signedIn(siteAdmin);

    const atHome = await change(hana, gus, {
      scope: "site",
      site_id: home,
      roles: [],
      from: ["Technician"],
    });
    assert.equal(atHome.status, 404, "Hana can't see Home Plant");
    const nowhere = await change(hana, gus, {
      scope: "site",
      site_id: randomUUID(),
      roles: ["Viewer"],
      from: [],
    });
    assert.equal(nowhere.status, 404);

    const person = await changed(hana, gus, {
      scope: "site",
      site_id: tulsa,
      roles: ["Team lead"],
      from: ["Technician"],
    });
    assert.deepEqual(
      person?.sites.map((s) => [s.id, s.roles, s.may_edit]),
      [[tulsa, ["Team lead"], true]],
    );
    assert.equal(person?.may_edit_company_role, false);
    assert.deepEqual(await rolesBySite(await signedIn(gus)), {
      [home]: ["Technician"],
      [tulsa]: ["Team lead"],
    });
  });

  it("a Viewer reads the site's records and the server refuses every write, sync included", async () => {
    const viewer = await h.person("Ivy Shaw");
    await member(viewer, home, ["Viewer"]);
    const ivy = await signedIn(viewer);
    const other = await h.person("Jon Reed");
    await member(other, home, ["Technician"]);

    const read = await call("GET", `/api/sites/${home}/locations`, ivy);
    assert.equal(read.status, 200);
    const write = await call("POST", `/api/sites/${home}/locations`, ivy, {
      name: "Viewer's corner",
      parent_id: null,
    });
    assert.equal(write.status, 403);
    const site = await call("PATCH", `/api/sites/${home}`, ivy, {
      name: "Ivy's Plant",
    });
    assert.equal(site.status, 403);
    const roles = await change(ivy, other, {
      scope: "site",
      site_id: home,
      roles: ["Admin"],
      from: ["Technician"],
    });
    assert.equal(roles.status, 403);
    const list = await call("GET", `/api/people?site=${home}`, ivy);
    assert.equal(list.status, 403);

    const phone = await h.device(viewer, "ivy-phone");
    await phone.engine.pull();
    const id = phone.store.create("location", home, {
      name: "Offline corner",
      parent_id: null,
    }).record_id;
    await phone.engine.syncUntilDrained();
    assert.deepEqual(
      phone.store.refusedChanges("location", id).map((r) => r.reason),
      ["not_allowed"],
    );
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM location WHERE name = 'Offline corner'",
      ),
      0,
    );
  });

  it("losing a role takes effect at once: the next write is refused", async () => {
    const kim = await h.person("Kim Lowe");
    await member(kim, home, ["Planner"]);
    const kimWeb = await signedIn(kim);
    const first = await call("POST", `/api/sites/${home}/locations`, kimWeb, {
      name: "Kim's bay",
      parent_id: null,
    });
    assert.equal(first.status, 201);
    await changed(ada, kim, {
      scope: "site",
      site_id: home,
      roles: ["Viewer"],
      from: ["Planner"],
    });
    const second = await call("POST", `/api/sites/${home}/locations`, kimWeb, {
      name: "Kim's second bay",
      parent_id: null,
    });
    assert.equal(second.status, 403);
  });

  it("never leaves the organisation without a company-level Admin", async () => {
    const own = await change(ada, h.admin, {
      scope: "company",
      role: "Manager",
      from: "Admin",
    });
    assert.equal(own.status, 409);
    assert.deepEqual(await own.json(), { error: "last_admin" });
    assert.equal((await session(ada)).company_role, "Admin");

    const invited = await call("POST", "/api/people", ada, {
      name: "Iris Lane",
      email: "iris.lane@example.test",
      company_role: "Admin",
      sites: [],
    });
    assert.equal(invited.status, 201);
    const stillLast = await change(ada, h.admin, {
      scope: "company",
      role: null,
      from: "Admin",
    });
    assert.equal(stillLast.status, 409);
    assert.deepEqual(await stillLast.json(), { error: "last_admin" });

    const lia = await h.person("Lia Brandt");
    await member(lia, home, ["Viewer"]);
    await changed(ada, lia, { scope: "company", role: "Admin", from: null });
    const stepped = await changed(ada, h.admin, {
      scope: "company",
      role: "Manager",
      from: "Admin",
    });
    assert.equal(stepped?.company_role, "Manager");
    const liaWeb = await signedIn(lia);
    const back = await changed(liaWeb, h.admin, {
      scope: "company",
      role: "Admin",
      from: "Manager",
    });
    assert.equal(back?.company_role, "Admin");
  });

  it("an ended person's roles change only after a restore", async () => {
    const max = await h.person("Max Ueda");
    await member(max, home, ["Technician"]);
    assert.equal(
      (await call("POST", `/api/people/${max}/end-access`, ada, {})).status,
      200,
    );
    const res = await change(ada, max, {
      scope: "site",
      site_id: home,
      roles: ["Planner"],
      from: ["Technician"],
    });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "access_ended" });
  });

  it("refuses off-shape changes and a company-level Requester", async () => {
    const ned = await h.person("Ned Fox");
    for (const body of [
      { scope: "site", site_id: home, roles: ["Planner"] },
      { scope: "company", role: "Owner", from: null },
      { scope: "company", role: "Requester", from: null },
    ]) {
      const res = await call("PATCH", `/api/people/${ned}/roles`, ada, body);
      assert.equal(res.status, 400);
    }
  });

  it("adds a Requester only at a site that requires request sign-in", async () => {
    const created = await call("POST", "/api/sites", ada, {
      name: "Request Sign-in Plant",
      code: "R01",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(created.status, 201, await created.clone().text());
    const { id: site } = (await created.json()) as { id: string };
    const requester = await h.person("Jo Requester");
    const giveRequester: RoleChange = {
      scope: "site",
      site_id: site,
      roles: ["Requester"],
      from: [],
    };
    const refused = await change(ada, requester, giveRequester);
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), {
      error: "invalid",
      field: "roles",
      problem: "requester_no_sign_in",
    });
    assert.deepEqual(await memberTrail(requester), []);

    const enabled = await call("PATCH", `/api/sites/${site}`, ada, {
      request_sign_in_required: true,
    });
    assert.equal(enabled.status, 200, await enabled.clone().text());
    const person = await changed(ada, requester, giveRequester);
    assert.deepEqual(
      person?.sites.map((s) => [s.id, s.roles]),
      [[site, ["Requester"]]],
    );
    assert.equal(person?.sign_in_sites.includes(site), true);

    // Requester stands alone at a site: any member can already report.
    const mixed = await change(ada, requester, {
      scope: "site",
      site_id: site,
      roles: ["Requester", "Viewer"],
      from: ["Requester"],
    });
    assert.equal(mixed.status, 400);
    assert.deepEqual(await mixed.json(), {
      error: "invalid",
      field: "roles",
      problem: "requester_alone",
    });
    const mixedInvite = await call("POST", "/api/people", ada, {
      name: "Lee Mixed",
      email: "lee.mixed@example.test",
      company_role: null,
      sites: [{ site_id: site, roles: ["Requester", "Viewer"] }],
    });
    assert.equal(mixedInvite.status, 400);
    assert.deepEqual(await mixedInvite.json(), {
      error: "invalid",
      field: "roles",
      problem: "requester_alone",
    });

    const invited = await call("POST", "/api/people", ada, {
      name: "Kim Requester",
      email: "kim.requester@example.test",
      company_role: null,
      sites: [{ site_id: site, roles: ["Requester"] }],
    });
    assert.equal(invited.status, 201, await invited.clone().text());
    const added = parsePersonWithLink(await invited.json()).person;
    assert.equal(added.access, "invited");
    assert.deepEqual(
      added.sites.map((s) => [s.id, s.roles]),
      [[site, ["Requester"]]],
    );

    // A company-level role already makes them a member of every site, so the
    // two are never held together, either way round (#287).
    const companyWhileRequester = await change(ada, requester, {
      scope: "company",
      role: "Viewer",
      from: null,
    });
    assert.equal(companyWhileRequester.status, 400);
    assert.deepEqual(await companyWhileRequester.json(), {
      error: "invalid",
      field: "roles",
      problem: "company_role_requester",
    });
    const company = await h.person("Uma Company");
    await changed(ada, company, {
      scope: "company",
      role: "Viewer",
      from: null,
    });
    const requesterWhileCompany = await change(ada, company, giveRequester);
    assert.equal(requesterWhileCompany.status, 400);
    assert.deepEqual(await requesterWhileCompany.json(), {
      error: "invalid",
      field: "roles",
      problem: "requester_company_role",
    });
    const bothInvite = await call("POST", "/api/people", ada, {
      name: "Lee Both",
      email: "lee.both@example.test",
      company_role: "Viewer",
      sites: [{ site_id: site, roles: ["Requester"] }],
    });
    assert.equal(bothInvite.status, 400);
    assert.deepEqual(await bothInvite.json(), {
      error: "invalid",
      field: "roles",
      problem: "requester_company_role",
    });
    // Once Requester is removed, the company-level role is given.
    await changed(ada, requester, {
      scope: "site",
      site_id: site,
      roles: [],
      from: ["Requester"],
    });
    await changed(ada, requester, {
      scope: "company",
      role: "Viewer",
      from: null,
    });
  });

  it("turning request sign-in off ends the site's Requester roles, and access for those left with none (#287)", async () => {
    const created = await call("POST", "/api/sites", ada, {
      name: "Sign-in Off Plant",
      code: "R02",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(created.status, 201, await created.clone().text());
    const { id: site } = (await created.json()) as { id: string };
    const signIn = async (on: boolean, confirmed = false) => {
      const res = await call("PATCH", `/api/sites/${site}`, ada, {
        request_sign_in_required: on,
        ...(confirmed ? { confirm_requester_shutdown: true } : {}),
      });
      assert.equal(res.status, 200, await res.clone().text());
      return (await res.json()) as {
        requesters: number;
        requester_roles_ended?: number;
      };
    };
    const requesters = async () => {
      const res = await call("GET", "/api/sites", ada);
      const view = (await res.json()) as {
        sites: { id: string; requesters: number }[];
      };
      return view.sites.find((s) => s.id === site)?.requesters;
    };
    const asRequester: RoleChange = {
      scope: "site",
      site_id: site,
      roles: ["Requester"],
      from: [],
    };
    assert.equal((await signIn(true)).requester_roles_ended, undefined);
    // Jo only requests here; Kim also works at Home; Max's access already ended.
    const jo = await h.person("Jo Only Requester");
    const kim = await h.person("Kim Both Places");
    const max = await h.person("Max Ended Requester");
    await member(kim, home, ["Technician"]);
    for (const id of [jo, kim, max]) await changed(ada, id, asRequester);
    const joCredentials = await signedIn(jo);
    const kimCredentials = await signedIn(kim);
    const endMax = await call("POST", `/api/people/${max}/end-access`, ada);
    assert.equal(endMax.status, 200, await endMax.clone().text());
    assert.equal(await requesters(), 2);

    const off = await signIn(false, true);
    assert.equal(off.requester_roles_ended, 2);
    assert.equal(off.requesters, 0);
    assert.equal(
      await count(
        h.pool,
        `SELECT count(*) AS n FROM site_member WHERE site_id = $1
         AND deleted_at IS NULL AND 'Requester' = ANY(roles)`,
        [site],
      ),
      0,
    );
    // Jo has no role left anywhere: access ends as End access does.
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM person WHERE id = $1 AND access_ended_at IS NOT NULL AND access_ended_by = $2",
        [jo, h.admin],
      ),
      1,
    );
    assert.notEqual(
      (await call("GET", "/api/session", joCredentials)).status,
      200,
    );
    // Kim keeps access and Home; only the Requester role here ended.
    assert.deepEqual(await rolesBySite(kimCredentials), {
      [home]: ["Technician"],
    });

    // Back on restores nobody; off again with no Requesters ends none.
    await signIn(true);
    assert.equal(await requesters(), 0);
    assert.equal((await signIn(false)).requester_roles_ended, 0);
  });

  it("refuses a stale sign-in shutdown before writing, then accepts explicit confirmation", async () => {
    const created = await call("POST", "/api/sites", ada, {
      name: "Request Settings Plant",
      code: "R04",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(created.status, 201, await created.clone().text());
    const { id: site } = (await created.json()) as { id: string };
    const edit = (body: Record<string, unknown>) =>
      call("PATCH", `/api/sites/${site}`, ada, body);
    const read = async () => {
      const res = await call("GET", "/api/sites", ada);
      assert.equal(res.status, 200);
      const found = parseSitesView(await res.json()).sites.find(
        (record) => record.id === site,
      );
      assert.ok(found);
      return found;
    };
    assert.equal((await edit({ request_sign_in_required: true })).status, 200);
    const before = await read();
    assert.equal(before.requesters, 0);

    const otherAdmin = await signedIn(h.admin);
    const person = await h.person("Emery West");
    await changed(otherAdmin, person, {
      scope: "site",
      site_id: site,
      roles: ["Requester"],
      from: [],
    });
    const credentials = await signedIn(person);
    const shutdown = {
      request_sign_in_required: false,
      request_photo_limit: before.requests.request_photo_limit - 1,
      name: "Updated Request Settings Plant",
    };
    const refused = await edit(shutdown);
    assert.equal(refused.status, 409, await refused.clone().text());
    assert.deepEqual(await refused.json(), {
      error: "requester_confirmation_required",
      requesters: 1,
    });
    assert.equal(
      (await edit({ ...shutdown, confirm_requester_shutdown: "true" })).status,
      400,
    );
    const stillOn = await read();
    assert.equal(stillOn.name, before.name);
    assert.deepEqual(stillOn.requests, before.requests);
    assert.equal(stillOn.requesters, 1);
    assert.deepEqual(await rolesBySite(credentials), { [site]: ["Requester"] });

    // The confirmation can outlive another role grant and reports what ended.
    const another = await h.person("Ari Vale");
    await changed(otherAdmin, another, {
      scope: "site",
      site_id: site,
      roles: ["Requester"],
      from: [],
    });
    const confirmed = await edit({
      ...shutdown,
      confirm_requester_shutdown: true,
    });
    assert.equal(confirmed.status, 200, await confirmed.clone().text());
    const stopped = (await confirmed.json()) as {
      requester_roles_ended: number;
    };
    assert.equal(stopped.requester_roles_ended, 2);
    const after = await read();
    assert.equal(after.requests.request_sign_in_required, false);
    assert.equal(
      after.requests.request_photo_limit,
      shutdown.request_photo_limit,
    );
    assert.equal(after.name, shutdown.name);
    assert.equal(after.requesters, 0);
    assert.equal((await call("GET", "/api/session", credentials)).status, 401);
  });

  it("sign-in shutdown keeps a Technician role written while it waits for the person lock", async () => {
    const created = await call("POST", "/api/sites", ada, {
      name: "Role Change Plant",
      code: "R03",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(created.status, 201, await created.clone().text());
    const { id: site } = (await created.json()) as { id: string };
    const signIn = (on: boolean) =>
      call("PATCH", `/api/sites/${site}`, ada, {
        request_sign_in_required: on,
        ...(on ? {} : { confirm_requester_shutdown: true }),
      });
    assert.equal((await signIn(true)).status, 200);
    const person = await h.person("Sam Role Change");
    await changed(ada, person, {
      scope: "site",
      site_id: site,
      roles: ["Requester"],
      from: [],
    });
    const credentials = await signedIn(person);

    async function waitForBlockedBy(blockers: number[]) {
      const deadline = Date.now() + 5000;
      do {
        const { rows } = await h.pool.query<{ pid: number }>(
          `SELECT pid FROM pg_stat_activity WHERE datname = current_database()
             AND pg_blocking_pids(pid) && $1::int[]`,
          [blockers],
        );
        const waiter = rows.find(({ pid }) => !blockers.includes(pid));
        if (waiter) return waiter.pid;
        await delay(10);
      } while (Date.now() < deadline);
      assert.fail("expected the request to wait for the person lock");
    }

    const pending: ReturnType<typeof call>[] = [];
    const { edit, off } = await withActor(h.pool, h.admin, async (tx) => {
      const held = await tx.client.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid FROM person WHERE id = $1 FOR NO KEY UPDATE",
        [person],
      );
      const holder = held.rows[0]?.pid;
      assert.ok(holder);
      const edit = change(ada, person, {
        scope: "site",
        site_id: site,
        roles: ["Technician"],
        from: ["Requester"],
      });
      pending.push(edit);
      const editor = await waitForBlockedBy([holder]);
      const off = signIn(false);
      pending.push(off);
      await waitForBlockedBy([holder, editor]);
      return { edit, off };
    }).finally(async () => {
      // The transaction has committed or rolled back, releasing the lock.
      await Promise.allSettled(pending);
    });

    const edited = await edit;
    assert.equal(edited.status, 200, await edited.clone().text());
    const stopped = await off;
    assert.equal(stopped.status, 200, await stopped.clone().text());
    const result = (await stopped.json()) as { requester_roles_ended: number };
    assert.equal(result.requester_roles_ended, 0);
    assert.deepEqual(await rolesBySite(credentials), {
      [site]: ["Technician"],
    });
  });

  it("a membership with no role opens no records and lists no one", async () => {
    const oz = await h.person("Oz Grant");
    await member(oz, tulsa, []);
    const ozWeb = await signedIn(oz);
    const locations = await call("GET", `/api/sites/${tulsa}/locations`, ozWeb);
    assert.equal(locations.status, 404);
    const list = await call("GET", `/api/people?site=${tulsa}`, ada);
    const view = parsePeopleView(await list.json());
    assert.equal(
      view.people.some((p) => p.id === oz),
      false,
    );
    const person = await changed(ada, oz, {
      scope: "site",
      site_id: tulsa,
      roles: ["Viewer"],
      from: [],
    });
    assert.deepEqual(
      person?.sites.map((s) => [s.id, s.roles]),
      [[tulsa, ["Viewer"]]],
    );
    assert.equal(
      (await call("GET", `/api/sites/${tulsa}/locations`, ozWeb)).status,
      200,
    );
  });
});
