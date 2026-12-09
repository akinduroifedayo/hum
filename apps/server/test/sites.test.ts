import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { readAuditTrail } from "@hum/db";
import {
  DEFAULT_SITE_MEDIA,
  DEFAULT_SITE_REQUESTS,
  parseSessionView,
  parseSiteDetails,
  parseSitesView,
  type SiteDetails,
} from "@hum/session";
import type { Change, PushResponse } from "@hum/sync";
import {
  count,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const TULSA = {
  name: " Tulsa Plant 01 ",
  code: "t01",
  time_zone: "America/Chicago",
  currency: "usd",
};

describe("sites API (Sites rule 10, Foundation rules 6 and 7)", () => {
  let h: SyncHarness;
  let ada: Record<string, string>;
  let home: SiteDetails;

  function call(
    method: string,
    path: string,
    credentials: Record<string, string> = {},
    body?: unknown,
  ) {
    return h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body:
        body === undefined || method === "GET"
          ? undefined
          : JSON.stringify(body),
    });
  }

  async function listed(credentials: Record<string, string>) {
    const res = await call("GET", "/api/sites", credentials);
    assert.equal(res.status, 200);
    return parseSitesView(await res.json());
  }

  async function sessionCodes(credentials: Record<string, string>) {
    const res = await call("GET", "/api/session", credentials);
    return parseSessionView(await res.json()).sites.map((s) => s.code);
  }

  async function create(body: unknown) {
    const res = await call("POST", "/api/sites", ada, body);
    assert.equal(res.status, 201, await res.clone().text());
    return parseSiteDetails(await res.json());
  }

  const siteCount = () =>
    count(h.pool, "SELECT count(*) AS n FROM site WHERE deleted_at IS NULL");

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
    const view = await listed(ada);
    const first = view.sites[0];
    assert.ok(first);
    home = first;
  });
  after(() => h.close());

  it("the first-run Admin sees their site and may create more", async () => {
    const view = await listed(ada);
    assert.equal(view.may_create, true);
    assert.equal(view.sites.length, 1);
    assert.deepEqual(
      { ...home, id: "-", created_at: "-" },
      {
        id: "-",
        code: "HOME",
        name: "Home Plant",
        time_zone: "Europe/Berlin",
        currency: "EUR",
        people: 1,
        created_at: "-",
        created_by: "Ada Admin",
        roles: ["Admin"],
        may_edit: true,
        media: DEFAULT_SITE_MEDIA,
        requests: DEFAULT_SITE_REQUESTS,
        requesters: 0,
      },
    );
    assert.ok(Date.now() - Date.parse(home.created_at) < 60_000);
  });

  it("creates a site with its own time zone and currency, its creator a member who syncs it", async () => {
    const tulsa = await create(TULSA);
    assert.deepEqual(
      { ...tulsa, id: "-", created_at: "-" },
      {
        id: "-",
        code: "T01",
        name: "Tulsa Plant 01",
        time_zone: "America/Chicago",
        currency: "USD",
        people: 1,
        created_at: "-",
        created_by: "Ada Admin",
        roles: ["Admin"],
        may_edit: true,
        media: DEFAULT_SITE_MEDIA,
        requests: DEFAULT_SITE_REQUESTS,
        requesters: 0,
      },
    );
    assert.deepEqual(await sessionCodes(ada), ["HOME", "T01"]);
    const session = parseSessionView(
      await (await call("GET", "/api/session", ada)).json(),
    );
    assert.equal(session.sites[1]?.currency, "USD");
    assert.equal(session.sites[1]?.time_zone, "America/Chicago");
    assert.deepEqual(
      (await listed(ada)).sites.find((s) => s.id === tulsa.id),
      tulsa,
    );

    const member = await h.pool.query<{ id: string; created_by: string }>(
      "SELECT id, created_by FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
      [tulsa.id, h.admin],
    );
    assert.equal(member.rows[0]?.created_by, h.admin);
    const memberAudit = await readAuditTrail(
      h.pool,
      "site_member",
      member.rows[0]?.id ?? "",
    );
    assert.equal(memberAudit[0]?.site_id, tulsa.id);

    const audit = await readAuditTrail(h.pool, "site", tulsa.id);
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.action, "create");
    assert.equal(audit[0]?.before_value, null);
    assert.equal(audit[0]?.after_value.code, "T01");
    assert.equal(audit[0]?.created_by, h.admin);

    const phone = await h.device(h.admin, "ada-phone");
    await phone.engine.pull();
    assert.equal(phone.store.record("site", tulsa.id)?.data.code, "T01");
  });

  it("edits name, code, time zone and currency in one audit entry with before and after", async () => {
    const site = await create({ ...TULSA, name: "Edit Plant", code: "ED1" });
    const res = await call("PATCH", `/api/sites/${site.id}`, ada, {
      name: "Edmonton Plant",
      code: "ed2",
      time_zone: "America/Edmonton",
      currency: "cad",
    });
    assert.equal(res.status, 200);
    const edited = parseSiteDetails(await res.json());
    assert.deepEqual(edited, {
      ...site,
      name: "Edmonton Plant",
      code: "ED2",
      time_zone: "America/Edmonton",
      currency: "CAD",
    });

    const audit = await readAuditTrail(h.pool, "site", site.id);
    assert.deepEqual(
      audit.map((e) => e.action),
      ["create", "update"],
    );
    const update = audit[1];
    assert.equal(update?.created_by, h.admin);
    const pick = (v: Record<string, unknown> | null | undefined) => ({
      name: v?.name,
      code: v?.code,
      time_zone: v?.time_zone,
      currency: v?.currency,
    });
    assert.deepEqual(pick(update?.before_value), {
      name: "Edit Plant",
      code: "ED1",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.deepEqual(pick(update?.after_value), {
      name: "Edmonton Plant",
      code: "ED2",
      time_zone: "America/Edmonton",
      currency: "CAD",
    });
  });

  it("changes only the fields sent, and sending what is already there writes nothing", async () => {
    const site = await create({ ...TULSA, name: "Part Plant", code: "PT1" });
    const one = await call("PATCH", `/api/sites/${site.id}`, ada, {
      currency: "eur",
    });
    assert.equal(one.status, 200);
    assert.deepEqual(parseSiteDetails(await one.json()), {
      ...site,
      currency: "EUR",
    });
    for (const body of [{ code: " pt1 ", name: "Part Plant" }, {}]) {
      const same = await call("PATCH", `/api/sites/${site.id}`, ada, body);
      assert.equal(same.status, 200);
      assert.equal(parseSiteDetails(await same.json()).currency, "EUR");
    }
    const audit = await readAuditTrail(h.pool, "site", site.id);
    assert.deepEqual(
      audit.map((e) => e.action),
      ["create", "update"],
    );
  });

  it("a code already used in the organisation is refused with its holder's name", async () => {
    const site = await create({ ...TULSA, name: "Code Plant", code: "CD1" });
    const before = await siteCount();
    const created = await call("POST", "/api/sites", ada, {
      ...TULSA,
      code: " home ",
    });
    assert.equal(created.status, 409);
    assert.deepEqual(await created.json(), {
      error: "code_taken",
      taken_by: "Home Plant",
    });
    assert.equal(await siteCount(), before);

    const edited = await call("PATCH", `/api/sites/${site.id}`, ada, {
      code: "HOME",
      name: "Renamed",
    });
    assert.equal(edited.status, 409);
    assert.deepEqual(await edited.json(), {
      error: "code_taken",
      taken_by: "Home Plant",
    });
    const audit = await readAuditTrail(h.pool, "site", site.id);
    assert.equal(audit.length, 1, "a refused edit changes nothing");
  });

  it("two creates racing for one code: one is created, the other told the code is taken", async () => {
    const answers = await Promise.all(
      ["Race Plant A", "Race Plant B"].map((name) =>
        call("POST", "/api/sites", ada, { ...TULSA, name, code: "RC1" }),
      ),
    );
    const statuses = answers.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409]);
    const lost = answers.find((r) => r.status === 409);
    const won = answers.find((r) => r.status === 201);
    assert.ok(lost && won);
    const winner = parseSiteDetails(await won.json());
    assert.deepEqual(await lost.json(), {
      error: "code_taken",
      taken_by: winner.name,
    });
  });

  it("refuses a site with a problem, field by field, and creates nothing", async () => {
    const before = await siteCount();
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ ...TULSA, name: " " }, "name", "blank"],
      [{ ...TULSA, name: "x".repeat(201) }, "name", "too_long"],
      [{ ...TULSA, name: 7 }, "name", "too_long"],
      [{ ...TULSA, name: "Pump\u0000Room" }, "name", "too_long"],
      [{ ...TULSA, code: "" }, "code", "blank"],
      [{ ...TULSA, code: "T" }, "code", "bad_code"],
      [{ ...TULSA, code: "T0123" }, "code", "bad_code"],
      [{ ...TULSA, code: "T 1" }, "code", "bad_code"],
      [{ ...TULSA, code: "T\u00001" }, "code", "bad_code"],
      [{ ...TULSA, time_zone: "" }, "time_zone", "blank"],
      [{ ...TULSA, time_zone: "Mars/Olympus" }, "time_zone", "bad_time_zone"],
      [{ ...TULSA, time_zone: ["UTC"] }, "time_zone", "bad_time_zone"],
      [{ ...TULSA, currency: "dollars" }, "currency", "bad_currency"],
      [{ ...TULSA, currency: null }, "currency", "bad_currency"],
      [
        { name: "No Currency", code: "NC1", time_zone: "UTC" },
        "currency",
        "blank",
      ],
    ];
    for (const [body, field, problem] of cases) {
      const res = await call("POST", "/api/sites", ada, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.deepEqual(
        await res.json(),
        { error: "invalid", field, problem },
        JSON.stringify(body),
      );
    }
    for (const body of [
      [TULSA],
      "T01",
      null,
      { ...TULSA, organisation_id: randomUUID() },
    ]) {
      const res = await call("POST", "/api/sites", ada, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.deepEqual(await res.json(), { error: "bad_request" });
    }
    const notJson = await h.app.request("http://hum.test/api/sites", {
      method: "POST",
      headers: { "content-type": "application/json", ...ada },
      body: "{",
    });
    assert.equal(notJson.status, 400);
    assert.equal(await siteCount(), before);
  });

  it("refuses an edit with a problem and leaves the site as it was", async () => {
    const res = await call("PATCH", `/api/sites/${home.id}`, ada, {
      time_zone: "Mars/Olympus",
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      error: "invalid",
      field: "time_zone",
      problem: "bad_time_zone",
    });
    const blank = await call("PATCH", `/api/sites/${home.id}`, ada, {
      name: "",
    });
    assert.deepEqual(await blank.json(), {
      error: "invalid",
      field: "name",
      problem: "blank",
    });
    const junk = await call("PATCH", `/api/sites/${home.id}`, ada, {
      deleted_at: "2026-12-03T00:00:00Z",
    });
    assert.equal(junk.status, 400);
    assert.deepEqual(await junk.json(), { error: "bad_request" });
    assert.equal((await readAuditTrail(h.pool, "site", home.id)).length, 1);
  });

  it("an Admin sets the language close-out drafts fill in, audited; anything off the list is refused (#165)", async () => {
    const site = await create({
      ...TULSA,
      name: "Language Plant",
      code: "LG1",
    });
    assert.equal(site.media.language, "en");
    const bad = await call("PATCH", `/api/sites/${site.id}`, ada, {
      language: "klingon",
    });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), {
      error: "invalid_setting",
      field: "language",
      problem: "bad_language",
    });
    const res = await call("PATCH", `/api/sites/${site.id}`, ada, {
      language: "es",
    });
    assert.equal(res.status, 200);
    assert.equal(parseSiteDetails(await res.json()).media.language, "es");
    const audit = await readAuditTrail(h.pool, "site", site.id);
    assert.deepEqual(
      audit.map((e) => [e.action, e.after_value.language, e.created_by]),
      [
        ["create", "en", h.admin],
        ["update", "es", h.admin],
      ],
    );
  });

  describe("a person with no company role", () => {
    let ben: Record<string, string>;
    let benSiteId: string;

    before(async () => {
      const person = await h.person("Ben Tech");
      benSiteId = (await h.createSite("Bee Plant", [person], [])).id;
      ben = h.bearer((await h.signIn(person)).token);
    });

    it("sees only their own site, and may neither create nor edit", async () => {
      const view = await listed(ben);
      assert.equal(view.may_create, false);
      assert.deepEqual(
        view.sites.map((s) => [s.id, s.people, s.roles, s.may_edit]),
        [[benSiteId, 1, [], false]],
      );
      assert.deepEqual(
        await sessionCodes(ben),
        view.sites.map((s) => s.code),
      );
    });

    it("may not create a site, even a good one", async () => {
      const before = await siteCount();
      const res = await call("POST", "/api/sites", ben, {
        ...TULSA,
        code: "BN1",
      });
      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), { error: "not_allowed" });
      assert.equal(await siteCount(), before);
    });

    it("may not edit their own site, and is told nothing about others", async () => {
      const own = await call("PATCH", `/api/sites/${benSiteId}`, ben, {
        name: "Ben's Plant",
      });
      assert.equal(own.status, 403);
      assert.deepEqual(await own.json(), { error: "not_allowed" });
      const language = await call("PATCH", `/api/sites/${benSiteId}`, ben, {
        language: "es",
      });
      assert.equal(language.status, 403);
      for (const id of [home.id, randomUUID(), "not-a-site"]) {
        const res = await call("PATCH", `/api/sites/${id}`, ben, {
          time_zone: "Mars/Olympus",
        });
        assert.equal(res.status, 404, id);
        assert.deepEqual(await res.json(), { error: "not_found" });
      }
      assert.equal((await readAuditTrail(h.pool, "site", home.id)).length, 1);
    });
  });

  it("answers 401 without a session, and re-issues the web cookie with one", async () => {
    for (const credentials of [{}, h.bearer("not-a-token")]) {
      for (const [method, path] of [
        ["GET", "/api/sites"],
        ["POST", "/api/sites"],
        ["PATCH", `/api/sites/${home.id}`],
      ] as const) {
        const res = await call(method, path, credentials, TULSA);
        assert.equal(res.status, 401, `${method} ${path}`);
        assert.deepEqual(await res.json(), { error: "signed_out" });
      }
    }
    const signIn = await call(
      "POST",
      "/api/auth/sign-in",
      {},
      {
        email: "ada@example.test",
        password: PASSWORD,
        client: "web",
        device_id: randomUUID(),
      },
    );
    const cookie = /hum_session=[^;]+/.exec(
      signIn.headers.get("set-cookie") ?? "",
    )?.[0];
    assert.ok(cookie);
    const res = await call("GET", "/api/sites", { cookie });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie") ?? "", /hum_session=.*Max-Age/);
  });

  it("a device's site edit is refused: sites change online only", async () => {
    const { token } = await h.signIn(h.admin);
    const change: Change = {
      change_id: randomUUID(),
      table: "site",
      record_id: home.id,
      site_id: home.id,
      op: "update",
      fields: { name: "Phone Name" },
      base: {},
      made_at: new Date().toISOString(),
    };
    const res = await call("POST", "/api/sync/push", h.bearer(token), {
      changes: [change],
    });
    assert.equal(res.status, 200);
    const [receipt] = ((await res.json()) as PushResponse).receipts;
    assert.equal(
      receipt?.outcome === "refused" && receipt.reason,
      "op_not_allowed",
    );
    const after = (await listed(ada)).sites.find((s) => s.id === home.id);
    assert.equal(after?.name, "Home Plant");
  });
});
