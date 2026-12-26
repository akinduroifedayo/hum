import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  parseImportedPeople,
  parsePeopleView,
  parseScheduleError,
} from "@hum/session";
import { previewPeople } from "../src/import-people.ts";
import {
  addImportedEmail,
  storeImportedPerson,
} from "../src/import-person-store.ts";
import { createPeopleService } from "../src/people.ts";
import { peopleOf } from "../src/schedule.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

describe("Not invited people (#1483)", () => {
  let h: SyncHarness, site: string, other: string, admin: string;
  const batch = randomUUID();
  before(async () => {
    h = await startSyncHarness();
    admin = await h.person("Tern", "Admin");
    site = (await h.createSite("Forge", [])).id;
    other = (await h.createSite("Bay", [])).id;
    await withActor(h.appPool, admin, (tx) =>
      createRecord(tx, "import_batch", {
        id: batch,
        site_id: site,
        number: 1,
        kind: "asset",
        file_name: "history.csv",
        headers: '["Asset"]',
        columns: '["name"]',
        digest: "a".repeat(64),
      }),
    );
  });
  after(() => h.close());

  function save(
    name: string,
    email: string | null,
    rate: string | null = null,
    actor = admin,
  ) {
    const [match] = previewPeople(
      [
        {
          source: "history.csv",
          row: 2,
          source_id: "001",
          field: "completed_by",
          name,
          email,
        },
      ],
      [],
    );
    assert.ok(match);
    return withActor(h.appPool, actor, (tx) =>
      storeImportedPerson(tx, batch, match, rate),
    );
  }

  it("stores a history identity without access or an assignment", async () => {
    const saved = await save("Finch", null, "37.25");
    assert.ok("id" in saved);
    const { rows } = await h.pool.query(
      `SELECT p.name, p.company_role, hum_site_worker($2, p.id::text) AS worker,
         (SELECT count(*)::int FROM login WHERE person_id = p.id) AS logins,
         (SELECT count(*)::int FROM auth_session WHERE person_id = p.id) AS sessions,
         (SELECT count(*)::int FROM site_member WHERE person_id = p.id::text) AS memberships,
         (SELECT count(*)::int FROM site_guest WHERE person_id = p.id) AS guests
       FROM person p WHERE p.id = $1`,
      [saved.id, site],
    );
    assert.deepEqual(rows, [
      {
        name: "Finch",
        company_role: null,
        worker: false,
        logins: 0,
        sessions: 0,
        memberships: 0,
        guests: 0,
      },
    ]);
    assert.ok(
      !(await peopleOf(h.appPool, site)).some((p) => p.id === saved.id),
    );
    const crew = await h.app.request(
      `http://hum.test/api/sites/${site}/crews`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...h.bearer((await h.signIn(admin)).token),
        },
        body: JSON.stringify({ name: "Green", member_ids: [saved.id] }),
      },
    );
    assert.equal(crew.status, 400);
    assert.equal(
      parseScheduleError(await crew.json())?.error,
      "site_crew_member_invalid",
    );
    const pending = parseImportedPeople(await people().list(admin, site, true));
    assert.equal(pending.find((p) => p.id === saved.id)?.email, null);
    assert.deepEqual(await save("", "only@example.invalid"), {
      error: "name_required",
    });
  });
  function people() {
    return createPeopleService({ pool: h.appPool, auth: h.auth });
  }
  function request(email: string, siteId = site) {
    return {
      name: "Pine",
      email,
      sites: [{ site_id: siteId, roles: ["Technician" as const] }],
      company_role: null,
    };
  }
  async function httpList(query = "") {
    const response = await h.app.request(
      `http://hum.test/api/people?site=${site}${query}`,
      { headers: h.bearer((await h.signIn(admin)).token) },
    );
    assert.equal(response.status, 200);
    return response.json();
  }

  it("rejects an address embedded in a new history name", async () => {
    const name = "Birch <silver.birch@example.invalid>";
    assert.deepEqual(await save(name, "silver.birch@example.invalid"), {
      error: "name_required",
    });
    assert.deepEqual(await save(name, null), { error: "name_required" });
    assert.equal(
      (await h.pool.query("SELECT 1 FROM person WHERE name = $1", [name]))
        .rowCount,
      0,
    );
  });

  it("keeps HTTP unchanged even with an unknown parameter and limits opt-in reads to the service", async () => {
    const email = "linnet@example.invalid";
    const baseline = await httpList();
    const saved = await save("Linnet", email, "42.57");
    assert.ok("id" in saved);
    const legacy = await httpList();
    assert.deepEqual(legacy, baseline);
    assert.deepEqual(await httpList("&not_invited=1"), legacy);
    assert.deepEqual(parseImportedPeople(legacy), []);
    const extended = await people().list(admin, site, true);
    assert.deepEqual(parsePeopleView(extended), parsePeopleView(legacy));
    const row = parseImportedPeople(extended).find((p) => p.id === saved.id);
    const { rows } = await h.pool.query(
      "SELECT created_at FROM import_batch WHERE id=$1",
      [batch],
    );
    assert.deepEqual(row, {
      id: saved.id,
      name: "Linnet",
      initials: "L",
      email,
      access: "not_invited",
      import_number: 1,
      imported_at: rows[0].created_at.toISOString(),
    });
    assert.doesNotMatch(
      JSON.stringify(extended),
      /42\.57|labour_rate|link_hash/,
    );
    assert.deepEqual(
      parseImportedPeople(await people().list(admin, other, true)),
      [],
    );
    const manager = await h.person("Reed", "Manager");
    assert.deepEqual(await people().list(manager, site, true), {
      error: "not_allowed",
    });
    assert.deepEqual(await save("Elm", null, null, manager), {
      error: "role_refused",
    });
    const local = await h.person("Fir");
    const outside = await h.createSite("Lake", [local], ["Admin"]);
    assert.deepEqual(await people().list(local, site, true), {
      error: "not_found",
    });
    assert.deepEqual(
      parseImportedPeople(await people().list(local, outside.id, true)),
      [],
    );
    assert.deepEqual(await save("Elm", null, null, local), {
      error: "not_found",
    });
    const audit = await h.pool.query(
      "SELECT after_value FROM audit_entry WHERE record_id=$1 AND table_name='import_person'",
      [saved.id],
    );
    assert.equal(audit.rows[0].after_value.rate, "[redacted]");
    assert.equal(audit.rows[0].after_value.email, "[redacted]");
    assert.throws(() =>
      parseImportedPeople({ not_invited: [{ ...row, access: "invited" }] }),
    );
  });

  it("keeps existing, invited, ended and guest accounts exactly as they were", async () => {
    const service = people();
    const added = await service.add(admin, request("pine@example.invalid"));
    const ended = await service.add(admin, request("yew@example.invalid"));
    const guest = await service.inviteGuest(admin, site, {
      name: "Ash",
      email: "ash@example.invalid",
      ends_on: "2099-12-31",
    });
    assert.ok(
      "person" in added &&
        added.person &&
        "person" in ended &&
        ended.person &&
        "guest" in guest &&
        guest.guest,
    );
    const endedDetail = await service.endAccess(admin, ended.person.id);
    assert.ok("access" in endedDetail && endedDetail.access === "ended");
    const accounts = () =>
      h.pool.query(
        "SELECT p.id, p.version, l.version AS login_version FROM person p JOIN login l ON l.person_id = p.id ORDER BY p.id",
      );
    const before = await accounts();
    for (const [id, email] of [
      [admin, "TERN@example.test"],
      [added.person.id, "pine@example.invalid"],
      [ended.person.id, "yew@example.invalid"],
      [guest.guest.id, "ash@example.invalid"],
    ] as const) {
      assert.deepEqual(await save("Different", email, "11.22"), {
        id,
        action: "no_change",
      });
    }
    assert.deepEqual(
      await save("Pine <pine@example.invalid>", "pine@example.invalid"),
      {
        id: added.person.id,
        action: "no_change",
      },
    );
    assert.deepEqual(await save("", "pine@example.invalid"), {
      id: added.person.id,
      action: "no_change",
    });
    assert.deepEqual((await accounts()).rows, before.rows);
    const outside = await service.add(
      admin,
      request("outside@example.invalid", other),
    );
    assert.ok("link" in outside);
    assert.deepEqual(await save("Outside", "outside@example.invalid"), {
      error: "unavailable",
    });
  });

  it("serializes repeated claims and prevents implicit invitations, links, sign-in and role changes", async () => {
    const email = "rush@example.invalid";
    const claims = await Promise.all([
      save("Rush", email),
      save("Bush", email.toUpperCase()),
    ]);
    const ids = new Set(claims.map((c) => c.id));
    assert.equal(ids.size, 1);
    assert.deepEqual(claims.map((c) => c.action).sort(), ["new", "no_change"]);
    const id = claims[0]?.id;
    assert.ok(id);
    const service = people();
    assert.deepEqual(await service.add(admin, request(email)), {
      error: "email_taken",
    });
    assert.deepEqual(
      await service.inviteGuest(admin, other, {
        name: "Rush",
        email,
        ends_on: "2099-12-31",
      }),
      { error: "email_taken" },
    );
    assert.deepEqual(await service.issueLink(admin, id), {
      error: "not_found",
    });
    assert.deepEqual(await service.restore(admin, id), { error: "not_found" });
    assert.deepEqual(
      await service.changeRoles(admin, id, {
        scope: "site",
        site_id: site,
        from: [],
        roles: ["Technician"],
      }),
      { error: "not_found" },
    );
    assert.deepEqual(
      await h.auth.signIn({
        email,
        password: "long invented example",
        client: "phone",
        device_id: randomUUID(),
      }),
      { ok: false, error: "wrong_details" },
    );
  });

  it("attaches a unique email once, then uses Add Person once on the same history identity", async () => {
    const saved = await save("Birch", null, "34.56");
    assert.ok(saved.id);
    const id = saved.id;
    const email = "birch@example.invalid";
    const service = people();
    const invite = () => service.add(admin, request(email), site, id);
    assert.deepEqual(await invite(), { error: "not_found" });
    const attach = (typed: string, siteId = site) =>
      withActor(h.appPool, admin, (tx) =>
        addImportedEmail(tx, siteId, id, typed),
      );
    assert.equal(await attach("bad"), "invalid");
    assert.equal(await attach(" TERN@example.test "), "email_taken");
    assert.equal(await attach(email, other), "not_found");
    assert.deepEqual(
      await Promise.all([attach(email), attach(email.toUpperCase())]),
      ["saved", "saved"],
    );
    assert.equal(await attach("replacement@example.invalid"), "email_taken");
    assert.deepEqual(await service.issueLink(admin, id), {
      error: "not_found",
    });
    const attempts = await Promise.all([invite(), invite()]);
    const success = attempts.find((a) => "link" in a);
    assert.ok(success && "link" in success);
    assert.equal(attempts.filter((a) => "link" in a).length, 1);
    assert.equal(success.person.id, id);
    assert.equal(await attach("another@example.invalid"), "not_found");
    assert.equal(success.person.name, "Birch");
    assert.equal(success.person.access, "invited");
    assert.equal(success.link.kind, "invite");
    const result = await service.useLink(
      success.link.token,
      "golden valve cover sample",
      "phone",
      randomUUID(),
    );
    assert.ok(result.ok);
    assert.equal(result.view.person.id, id);
    assert.ok(
      !parseImportedPeople(await people().list(admin, site, true)).some(
        (p) => p.id === id,
      ),
    );
    const path = `http://hum.test/api/sites/${site}/labour`;
    const technician = await h.app.request(path, {
      headers: h.bearer(result.token),
    });
    assert.equal(technician.status, 403);
    assert.doesNotMatch(await technician.text(), /34\.56/);
    const manager = await h.person("Holly", "Manager");
    const costs = await h.app.request(path, {
      headers: h.bearer((await h.signIn(manager)).token),
    });
    assert.equal(costs.status, 200);
    assert.match(await costs.text(), /34\.56/);
    const rate = await h.pool.query(
      "SELECT rate FROM labour_rate WHERE site_id=$1 AND person_id=$2",
      [site, id],
    );
    assert.deepEqual(rate.rows, [{ rate: "34.56" }]);
  });

  it("reserves one address across concurrent name-only people and rolls back both records together", async () => {
    const first = await save("Wren", null);
    const second = await save("Wrenn", null);
    assert.ok(first.id && second.id);
    assert.deepEqual(await save("Wren", null), {
      id: first.id,
      action: "no_change",
    });
    const claim = (id: string) =>
      withActor(h.appPool, admin, (tx) =>
        addImportedEmail(tx, site, id, "share@example.invalid"),
      );
    assert.deepEqual(
      (await Promise.all([claim(first.id), claim(second.id)])).sort(),
      ["email_taken", "saved"],
    );
    const [match] = previewPeople(
      [
        {
          source: "logs.csv",
          row: 4,
          field: "assigned_to",
          source_id: "003",
          name: "Maple",
          email: "maple@example.invalid",
        },
      ],
      [],
    );
    assert.ok(match);
    await assert.rejects(
      withActor(h.appPool, admin, async (tx) => {
        const result = await storeImportedPerson(tx, batch, match);
        assert.equal(result.action, "new");
        throw new Error("batch cancelled");
      }),
      /batch cancelled/,
    );
    assert.equal(
      (await h.pool.query("SELECT 1 FROM person WHERE name='Maple'")).rowCount,
      0,
    );
    assert.equal((await save("Maple", match.email)).action, "new");
  });

  it("refuses a stale existing match, ambiguous names and attempts to invite from another site", async () => {
    const a = await save("Thorn", "thorn@example.invalid");
    const b = await save("Thorn", "thorn2@example.invalid");
    assert.ok(a.id && b.id && a.id !== b.id);
    assert.deepEqual(await save("Thorn", null), { error: "preview_changed" });
    const [stale] = previewPeople(
      [
        {
          name: "Thorn",
          email: "thorn@example.invalid",
          source: "field.csv",
          row: 1,
          source_id: null,
          field: "person",
        },
      ],
      [{ id: b.id, name: "Thorn", email: "thorn@example.invalid" }],
    );
    assert.ok(stale);
    assert.deepEqual(
      await withActor(h.appPool, admin, (tx) =>
        storeImportedPerson(tx, batch, stale),
      ),
      { error: "preview_changed" },
    );
    assert.deepEqual(
      await people().add(
        admin,
        request("thorn@example.invalid", other),
        other,
        a.id,
      ),
      { error: "not_found" },
    );
    assert.deepEqual(await people().issueLink(admin, a.id), {
      error: "not_found",
    });
  });
});
