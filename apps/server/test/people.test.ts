import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, readAuditTrail, withActor } from "@hum/db";
import {
  type AddPersonRequest,
  parseLinkInfo,
  parsePeopleError,
  parsePeopleView,
  parsePersonDetail,
  parsePersonWithLink,
  parsePhoneSignIn,
  parseSessionView,
  type Role,
} from "@hum/session";
import { TransportError } from "@hum/sync/device";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Invented sample data only.
const PASSWORD = "brass valve tag forty";
const NEW_PASSWORD = "copper gasket ring nine";
const UNKNOWN_TOKEN = "7Q4M-XK2P-91RD-3FZA";

type Credentials = Record<string, string>;

describe("people and access (#66, Foundation rules 1, 8 and 10)", () => {
  let h: SyncHarness;
  let ada: Credentials;
  let home: string;
  let tulsa: string;

  function call(
    method: string,
    path: string,
    credentials: Credentials = {},
    body: unknown = {},
  ) {
    return h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...credentials },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
  }

  function person(
    name: string,
    sites: Array<[string, Role[]]>,
    company_role: Role | null = null,
  ): AddPersonRequest {
    return {
      name,
      email: `${name.toLowerCase().replace(/\W+/g, ".")}@example.test`,
      sites: sites.map(([site_id, roles]) => ({ site_id, roles })),
      company_role,
    };
  }

  async function add(credentials: Credentials, request: AddPersonRequest) {
    const res = await call("POST", "/api/people", credentials, request);
    assert.equal(res.status, 201, await res.clone().text());
    return parsePersonWithLink(await res.json());
  }

  function useLink(
    token: string,
    password = PASSWORD,
    client: "web" | "phone" = "phone",
  ) {
    return call(
      "POST",
      `/api/links/${token}`,
      {},
      {
        password,
        client,
        device_id: randomUUID(),
      },
    );
  }

  async function linkState(token: string) {
    const res = await call("GET", `/api/links/${token}`);
    assert.equal(res.status, 200);
    return parseLinkInfo(await res.json());
  }

  function signIn(
    email: string,
    password = PASSWORD,
    client: "web" | "phone" = "phone",
  ) {
    return call(
      "POST",
      "/api/auth/sign-in",
      {},
      {
        email,
        password,
        client,
        device_id: randomUUID(),
      },
    );
  }

  async function phoneSignIn(email: string, password = PASSWORD) {
    const res = await signIn(email, password);
    assert.equal(res.status, 200, await res.clone().text());
    return h.bearer(parsePhoneSignIn(await res.json()).token);
  }

  /** Adds a person as Ada and has them set their password on a phone. */
  async function join(request: AddPersonRequest) {
    const { person: added, link } = await add(ada, request);
    const res = await useLink(link.token);
    assert.equal(res.status, 200, await res.clone().text());
    const { token, session } = parsePhoneSignIn(await res.json());
    return { id: added.id, email: request.email, me: h.bearer(token), session };
  }

  async function detail(credentials: Credentials, id: string) {
    const res = await call("GET", `/api/people/${id}`, credentials);
    assert.equal(res.status, 200, await res.clone().text());
    return parsePersonDetail(await res.json());
  }

  async function listAt(credentials: Credentials, site: string) {
    const res = await call("GET", `/api/people?site=${site}`, credentials);
    assert.equal(res.status, 200, await res.clone().text());
    return parsePeopleView(await res.json());
  }

  async function act(
    credentials: Credentials,
    id: string,
    action: "link" | "end-access" | "restore" | "unlock",
  ) {
    return call("POST", `/api/people/${id}/${action}`, credentials);
  }

  async function expireLink(personId: string) {
    await withActor(h.pool, "system:test", (tx) =>
      tx.client.query(
        "UPDATE login SET link_expires_at = clock_timestamp() - interval '1 minute' WHERE person_id = $1",
        [personId],
      ),
    );
  }

  const people = () => count(h.pool, "SELECT count(*) AS n FROM person");

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
    const session = parseSessionView(
      await (await call("GET", "/api/session", ada)).json(),
    );
    home = session.sites[0]?.id ?? "";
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

  it("an Admin adds a person, who sets a password from the invite and is signed in with their roles", async () => {
    const before = Date.now();
    const { person: ben, link } = await add(
      ada,
      person("Ben Okafor", [[home, ["Technician", "Team lead"]]]),
    );
    assert.equal(ben.access, "invited");
    assert.equal(ben.initials, "BO");
    assert.deepEqual(ben.sites, [
      {
        id: home,
        code: "HOME",
        name: "Home Plant",
        roles: ["Technician", "Team lead"],
        may_edit: true,
      },
    ]);
    assert.equal(link.kind, "invite");
    assert.match(
      link.token,
      /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/,
    );
    const lifetime = Date.parse(link.expires_at) - before;
    assert.ok(Math.abs(lifetime - 7 * 24 * 3600_000) < 60_000, `${lifetime}`);
    assert.deepEqual(ben.link, {
      kind: "invite",
      expires_at: link.expires_at,
      expired: false,
    });

    assert.deepEqual(await linkState(link.token.toLowerCase()), {
      state: "ok",
      kind: "invite",
      organisation: { name: "Example Foods Ltd" },
      person: { name: "Ben Okafor", email: "ben.okafor@example.test" },
      added_by: "Ada Admin",
      first_site: { name: "Home Plant", roles: ["Technician", "Team lead"] },
    });
    assert.equal(
      (await signIn("ben.okafor@example.test", "")).status,
      401,
      "no password, no sign-in",
    );

    const short = await useLink(link.token, "too short");
    assert.equal(short.status, 400);
    assert.deepEqual(await short.json(), {
      error: "invalid",
      field: "password",
      problem: "password_too_short",
    });
    const leaked = await useLink(link.token, "QwertyUIOP123");
    assert.deepEqual(await leaked.json(), {
      error: "invalid",
      field: "password",
      problem: "password_leaked",
    });

    const used = await useLink(link.token, PASSWORD, "web");
    assert.equal(used.status, 200);
    assert.match(used.headers.get("set-cookie") ?? "", /hum_session=/);
    const session = parseSessionView(await used.json());
    assert.equal(session.person.id, ben.id);
    assert.deepEqual(
      session.sites.map((s) => [s.code, s.roles]),
      [["HOME", ["Technician", "Team lead"]]],
    );
    await phoneSignIn("ben.okafor@example.test");

    const row = (await listAt(ada, home)).people.find((p) => p.id === ben.id);
    assert.equal(row?.access, "active");
    assert.equal(row?.link, null);
  });

  it("one login covers every site the person belongs to", async () => {
    const cara = await join(
      person("Cara Lindqvist", [
        [home, ["Planner"]],
        [tulsa, ["Storekeeper", "Viewer"]],
      ]),
    );
    assert.deepEqual(
      cara.session.sites.map((s) => [s.code, s.roles]),
      [
        ["HOME", ["Planner"]],
        ["T01", ["Storekeeper", "Viewer"]],
      ],
    );
    const tulsaPeople = await listAt(ada, tulsa);
    assert.deepEqual(
      tulsaPeople.people.map((p) => [p.name, p.roles, p.company_role, p.you]),
      [
        ["Ada Admin", ["Admin"], "Admin", true],
        ["Cara Lindqvist", ["Storekeeper", "Viewer"], null, false],
      ],
    );
    assert.equal(tulsaPeople.may_give_company_role, true);
  });

  it("an expired invite says so, and a new link works where the old one doesn't", async () => {
    const { person: dev, link } = await add(
      ada,
      person("Dev Patel", [[home, ["Viewer"]]]),
    );
    await expireLink(dev.id);
    assert.deepEqual(await linkState(link.token), {
      state: "expired",
      kind: "invite",
      organisation: { name: "Example Foods Ltd" },
    });
    const late = await useLink(link.token);
    assert.equal(late.status, 410);
    assert.deepEqual(await late.json(), { error: "expired" });
    const row = (await listAt(ada, home)).people.find((p) => p.id === dev.id);
    assert.equal(row?.access, "invited");
    assert.equal(row?.link?.expired, true);

    const copied = await act(ada, dev.id, "link");
    assert.equal(copied.status, 200);
    const fresh = parsePersonWithLink(await copied.json());
    assert.equal(fresh.link.kind, "invite");
    assert.equal(fresh.person.link?.expired, false);
    assert.equal((await useLink(link.token)).status, 404);
    assert.equal((await useLink(fresh.link.token)).status, 200);
  });

  it("an invite names who added them and their first site by code", async () => {
    const both = await add(
      ada,
      person("Hal Sato", [
        [tulsa, ["Viewer"]],
        [home, ["Planner", "Storekeeper"]],
      ]),
    );
    const hal = await linkState(both.link.token);
    assert.equal(hal.state, "ok");
    assert.equal(hal.state === "ok" && hal.added_by, "Ada Admin");
    assert.deepEqual(hal.state === "ok" && hal.first_site, {
      name: "Home Plant",
      roles: ["Planner", "Storekeeper"],
    });

    const company = await add(ada, person("Ivy Chen", [], "Manager"));
    const ivy = await linkState(company.link.token);
    assert.equal(ivy.state === "ok" && ivy.first_site, null);

    const token = "4F7K-2M9Q-8RXT-3HJW";
    await withActor(h.pool, "system:test", async (tx) => {
      const organisation = (
        await tx.client.query<{ organisation_id: string }>(
          "SELECT organisation_id FROM person WHERE id = $1",
          [h.admin],
        )
      ).rows[0]?.organisation_id;
      const jo = await createRecord(tx, "person", {
        organisation_id: organisation,
        name: "Jo Brandt",
      });
      await createRecord(tx, "login", {
        organisation_id: organisation,
        person_id: jo.id,
        email: "jo.brandt@example.test",
        link_hash: createHash("sha256").update(token).digest("hex"),
        link_kind: "invite",
        link_expires_at: new Date(Date.now() + 3600_000),
      });
    });
    const jo = await linkState(token);
    assert.equal(jo.state === "ok" && jo.added_by, null, "no person added Jo");
  });

  it("a name sent with the password renames them, by them, in the same step", async () => {
    const { person: kai, link } = await add(
      ada,
      person("Kai Lund", [[home, ["Viewer"]]]),
    );
    const send = (name: unknown) =>
      call(
        "POST",
        `/api/links/${link.token}`,
        {},
        { name, password: PASSWORD, client: "phone", device_id: randomUUID() },
      );
    for (const [name, problem] of [
      ["   ", "blank"],
      [42, "blank"],
      ["K".repeat(201), "too_long"],
    ] as const) {
      const res = await send(name);
      assert.equal(res.status, 400, String(name));
      assert.deepEqual(await res.json(), {
        error: "invalid",
        field: "name",
        problem,
      });
    }
    assert.equal((await linkState(link.token)).state, "ok", "still unused");

    const used = await send("  Kai Lundqvist ");
    assert.equal(used.status, 200, await used.clone().text());
    assert.equal(
      parsePhoneSignIn(await used.json()).session.person.name,
      "Kai Lundqvist",
    );
    const trail = await readAuditTrail(h.pool, "person", kai.id);
    assert.deepEqual(
      trail.map((e) => [e.action, e.created_by, e.after_value.name]),
      [
        ["create", h.admin, "Kai Lund"],
        ["update", kai.id, "Kai Lundqvist"],
      ],
    );

    const { person: lea, link: same } = await add(
      ada,
      person("Lea Haas", [[home, ["Viewer"]]]),
    );
    const kept = await call(
      "POST",
      `/api/links/${same.token}`,
      {},
      {
        name: "Lea Haas",
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      },
    );
    assert.equal(kept.status, 200);
    assert.equal(
      (await readAuditTrail(h.pool, "person", lea.id)).length,
      1,
      "the same name writes no change",
    );
  });

  it("a used link looks exactly like an unknown one", async () => {
    const { link } = await add(ada, person("Eve Moreau", [[home, ["Viewer"]]]));
    assert.equal((await useLink(link.token)).status, 200);
    const unknown = { state: "used_or_unknown" };
    assert.deepEqual(await linkState(link.token), unknown);
    assert.deepEqual(await linkState(UNKNOWN_TOKEN), unknown);
    assert.deepEqual(await linkState("not-a-token"), unknown);
    for (const token of [link.token, UNKNOWN_TOKEN, "not-a-token"]) {
      const res = await useLink(token, NEW_PASSWORD);
      assert.equal(res.status, 404, token);
      assert.deepEqual(await res.json(), { error: "link_unusable" });
    }
  });

  it("copying a new link cancels the old one", async () => {
    const { person: finn, link: first } = await add(
      ada,
      person("Finn Byrne", [[home, ["Technician"]]]),
    );
    const second = parsePersonWithLink(
      await (await act(ada, finn.id, "link")).json(),
    ).link;
    assert.notEqual(second.token, first.token);
    assert.deepEqual(await linkState(first.token), {
      state: "used_or_unknown",
    });
    assert.equal((await useLink(first.token)).status, 404);
    assert.equal((await linkState(second.token)).state, "ok");
  });

  it("a reset link for an active person ends their other sessions and replaces the password", async () => {
    const gia = await join(person("Gia Romano", [[home, ["Supervisor"]]]));
    const copied = parsePersonWithLink(
      await (await act(ada, gia.id, "link")).json(),
    );
    assert.equal(copied.link.kind, "reset");
    assert.equal(copied.person.access, "active");
    const lifetime = Date.parse(copied.link.expires_at) - Date.now();
    assert.ok(Math.abs(lifetime - 24 * 3600_000) < 60_000, `${lifetime}`);
    assert.deepEqual(await linkState(copied.link.token), {
      state: "ok",
      kind: "reset",
      organisation: { name: "Example Foods Ltd" },
      person: { name: "Gia Romano", email: gia.email },
      added_by: "Ada Admin",
      first_site: { name: "Home Plant", roles: ["Supervisor"] },
    });
    assert.equal((await useLink(copied.link.token, NEW_PASSWORD)).status, 200);
    const old = await call("GET", "/api/session/status", gia.me);
    assert.deepEqual(await old.json(), { error: "signed_out" });
    assert.equal((await signIn(gia.email, PASSWORD)).status, 401);
    await phoneSignIn(gia.email, NEW_PASSWORD);
  });

  it("an email already in the organisation offers its person, never a second one", async () => {
    const before = await people();
    const taken = await call("POST", "/api/people", ada, {
      ...person("Benjamin Okafor", [[tulsa, ["Viewer"]]]),
      email: " Ben.Okafor@Example.test ",
    });
    assert.equal(taken.status, 409);
    const body = parsePeopleError(await taken.json());
    assert.equal(body?.error, "email_taken");
    assert.ok(body?.error === "email_taken" && body.person);
    assert.equal(body.person.name, "Ben Okafor");
    assert.equal(body.person.access, "active");
    assert.equal(body.person.ended_at, null);
    assert.deepEqual(
      body.person.sites.map((s) => [s.code, s.roles]),
      [["HOME", ["Technician", "Team lead"]]],
    );
    assert.equal(await people(), before);
  });

  it("two Admins adding one email at once make one person", async () => {
    const before = await people();
    const request = person("Hana Sato", [[home, ["Viewer"]]]);
    const answers = await Promise.all(
      Array.from({ length: 4 }, () =>
        call("POST", "/api/people", ada, request),
      ),
    );
    assert.deepEqual(answers.map((r) => r.status).sort(), [201, 409, 409, 409]);
    assert.equal(await people(), before + 1);
  });

  it("refuses a form with a problem and adds nobody", async () => {
    const before = await people();
    const cases: Array<[unknown, number, unknown]> = [
      [
        person(" ", [[home, ["Viewer"]]]),
        400,
        { error: "invalid", field: "name", problem: "blank" },
      ],
      [
        { ...person("Ivo", [[home, ["Viewer"]]]), email: "ivo" },
        400,
        { error: "invalid", field: "email", problem: "bad_email" },
      ],
      [
        person("Ivo", [[home, []]]),
        400,
        { error: "invalid", field: "roles", problem: "no_role" },
      ],
      [
        person("Ivo", [[home, ["Requester"]]]),
        400,
        { error: "invalid", field: "roles", problem: "requester_no_sign_in" },
      ],
      [
        person("Ivo", [[home, ["Chief" as Role]]]),
        400,
        { error: "invalid", field: "roles", problem: "bad_role" },
      ],
      [
        person("Ivo", [
          [home, ["Viewer"]],
          [home, ["Planner"]],
        ]),
        400,
        { error: "invalid", field: "sites", problem: "duplicate_site" },
      ],
      [{ name: "Ivo" }, 400, { error: "bad_request" }],
      [
        person("Ivo", [[randomUUID(), ["Viewer"]]]),
        403,
        { error: "not_allowed" },
      ],
    ];
    for (const [body, status, answer] of cases) {
      const res = await call("POST", "/api/people", ada, body);
      assert.equal(res.status, status, JSON.stringify(body));
      assert.deepEqual(await res.json(), answer);
    }
    assert.equal(await people(), before);
  });

  describe("a site Admin", () => {
    let sam: Awaited<ReturnType<typeof join>>;
    before(async () => {
      sam = await join(person("Sam Adeyemi", [[home, ["Admin"]]]));
    });

    it("adds and acts on people at their site", async () => {
      const { person: jo } = await add(
        sam.me,
        person("Jo Kowalski", [[home, ["Technician"]]]),
      );
      assert.equal((await detail(sam.me, jo.id)).may_act, true);
      assert.equal((await act(sam.me, jo.id, "link")).status, 200);
      const view = await listAt(sam.me, home);
      assert.equal(view.may_give_company_role, false);
      const ada_ = view.people.find((p) => p.name === "Ada Admin");
      assert.equal(ada_?.may_act, false);
      assert.equal(view.people.find((p) => p.id === jo.id)?.may_act, true);
    });

    it("can't add at a site they don't admin or give a company role", async () => {
      const before = await people();
      for (const request of [
        person("Kai Nakamura", [[tulsa, ["Viewer"]]]),
        person("Kai Nakamura", [
          [home, ["Viewer"]],
          [tulsa, ["Viewer"]],
        ]),
        person("Kai Nakamura", [[home, ["Viewer"]]], "Viewer"),
      ]) {
        const res = await call("POST", "/api/people", sam.me, request);
        assert.equal(res.status, 403, JSON.stringify(request));
        assert.deepEqual(await res.json(), { error: "not_allowed" });
      }
      assert.equal(
        (await call("GET", `/api/people?site=${tulsa}`, sam.me)).status,
        404,
        "Tulsa is not one of Sam's sites",
      );
      assert.equal(await people(), before);
    });

    it("opens people at the administered site with read-only account access", async () => {
      const cara = (await listAt(ada, tulsa)).people.find(
        (p) => p.name === "Cara Lindqvist",
      );
      assert.ok(cara);
      const webSignIn = await signIn(sam.email, PASSWORD, "web");
      assert.equal(webSignIn.status, 200);
      const cookie = webSignIn.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      for (const credentials of [sam.me, { cookie }]) {
        const view = await listAt(credentials, home);
        for (const id of [h.admin, cara.id]) {
          assert.equal(view.people.find((p) => p.id === id)?.may_act, false);
          const shown = await detail(credentials, id);
          assert.deepEqual(
            shown.sites.map((site) => site.id),
            [home],
          );
          assert.equal(shown.may_act, false);
          assert.equal(shown.may_end, false);
          for (const action of ["link", "end-access", "restore"] as const)
            assert.equal(
              (await act(credentials, id, action)).status,
              403,
              action,
            );
        }
      }
      assert.equal((await act(ada, cara.id, "end-access")).status, 200);
      const ended = await detail(sam.me, cara.id);
      assert.equal(ended.access, "ended");
      assert.equal(ended.may_act, false);
      assert.deepEqual(
        ended.sites.map((site) => site.id),
        [home],
      );
      assert.equal((await act(sam.me, cara.id, "restore")).status, 403);
    });

    it("limits read-only details to people at a site they administer", async () => {
      const { person: other } = await add(
        ada,
        person("Tali Brooks", [[tulsa, ["Viewer"]]]),
      );
      assert.equal(
        (await listAt(sam.me, home)).people.some((p) => p.id === other.id),
        false,
      );
      assert.equal(
        (await call("GET", `/api/people/${other.id}`, sam.me)).status,
        403,
      );
    });

    it("is told an email is taken, without who holds it, when they can't act on its holder", async () => {
      const res = await call("POST", "/api/people", sam.me, {
        ...person("Ada Again", [[home, ["Viewer"]]]),
        email: "ada@example.test",
      });
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "email_taken" });
    });
  });

  it("someone who isn't an Admin gets 403 from every people route", async () => {
    const lee = await join(person("Lee Mwangi", [[home, ["Manager"]]]));
    const target = (await listAt(ada, home)).people.find(
      (p) => p.name === "Ben Okafor",
    );
    assert.ok(target);
    const routes: Array<[string, string, unknown?]> = [
      ["GET", `/api/people?site=${home}`],
      ["GET", `/api/people/${target.id}`],
      ["GET", `/api/people/${lee.id}`],
      ["GET", `/api/people/${randomUUID()}`],
      ["POST", "/api/people", person("Mo Haddad", [[home, ["Viewer"]]])],
      ["POST", `/api/people/${target.id}/link`],
      ["POST", `/api/people/${target.id}/end-access`],
      ["POST", `/api/people/${target.id}/restore`],
      ["POST", `/api/people/${lee.id}/link`],
    ];
    for (const [method, path, body] of routes) {
      const res = await call(method, path, lee.me, body);
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.deepEqual(await res.json(), { error: "not_allowed" });
    }
    assert.equal(
      (await call("GET", `/api/people?site=${home}`)).status,
      401,
      "no session",
    );
  });

  it("nobody ends their own access", async () => {
    const me = await detail(ada, h.admin);
    assert.equal(me.you, true);
    assert.equal(me.may_end, false);
    assert.equal((await act(ada, h.admin, "end-access")).status, 403);
    assert.equal((await call("GET", "/api/session", ada)).status, 200);
  });

  describe("ending and restoring access", () => {
    let nia: Awaited<ReturnType<typeof join>>;
    let web: Credentials;
    let row: Record<string, unknown>;

    const personRow = async (id: string) =>
      (await h.pool.query("SELECT * FROM person WHERE id = $1", [id]))
        .rows[0] as Record<string, unknown>;

    before(async () => {
      nia = await join(person("Nia Holm", [[home, ["Technician"]]]));
      const res = await signIn(nia.email, PASSWORD, "web");
      const cookie = /hum_session=([^;]*)/.exec(
        res.headers.get("set-cookie") ?? "",
      )?.[1];
      web = { cookie: `hum_session=${cookie}` };
      row = await personRow(nia.id);
    });

    it("signs the person out everywhere, blocks sign-in and keeps their record", async () => {
      assert.equal((await call("GET", "/api/session", web)).status, 200);
      const res = await act(ada, nia.id, "end-access");
      assert.equal(res.status, 200);
      const ended = parsePersonDetail(await res.json());
      assert.equal(ended.access, "ended");
      assert.equal(ended.ended?.by_name, "Ada Admin");
      assert.deepEqual(
        ended.sites.map((s) => s.roles),
        [["Technician"]],
      );

      for (const credentials of [web, nia.me]) {
        for (const path of ["/api/session", "/api/session/status"]) {
          const answer = await call("GET", path, credentials);
          assert.equal(answer.status, 401);
          assert.deepEqual(await answer.json(), { error: "signed_out" });
        }
      }
      const refused = await signIn(nia.email);
      assert.equal(refused.status, 401);
      assert.deepEqual(await refused.json(), { error: "wrong_details" });

      const after = await personRow(nia.id);
      const kept = (r: Record<string, unknown>) => ({
        id: r.id,
        name: r.name,
        organisation_id: r.organisation_id,
        company_role: r.company_role,
        deleted_at: r.deleted_at,
        created_at: r.created_at,
        created_by: r.created_by,
      });
      assert.deepEqual(kept(after), kept(row));
      assert.ok(after.access_ended_at);
      assert.equal(after.access_ended_by, h.admin);

      const listed = (await listAt(ada, home)).people.find(
        (p) => p.id === nia.id,
      );
      assert.equal(listed?.access, "ended");
      assert.deepEqual(listed?.roles, ["Technician"]);
    });

    it("a session that a racing sign-in opened after the end is refused too", async () => {
      const token = randomBytes(32).toString("base64url");
      await withActor(h.pool, nia.id, (tx) =>
        createRecord(tx, "auth_session", {
          organisation_id: row.organisation_id,
          person_id: nia.id,
          device_id: randomUUID(),
          client: "phone",
          token_hash: createHash("sha256").update(token).digest("hex"),
        }),
      );
      const res = await call("GET", "/api/session", h.bearer(token));
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: "signed_out" });
    });

    it("ending it again changes nothing, and no link can be copied until restored", async () => {
      const before = await detail(ada, nia.id);
      const again = await act(ada, nia.id, "end-access");
      assert.equal(again.status, 200);
      assert.deepEqual(parsePersonDetail(await again.json()), before);
      const link = await act(ada, nia.id, "link");
      assert.equal(link.status, 409);
      assert.deepEqual(await link.json(), { error: "access_ended" });
    });

    it("the same email offers to restore them", async () => {
      const res = await call(
        "POST",
        "/api/people",
        ada,
        person("Nia Holm", [[tulsa, ["Viewer"]]]),
      );
      assert.equal(res.status, 409);
      const body = parsePeopleError(await res.json());
      assert.ok(body?.error === "email_taken" && body.person);
      assert.equal(body.person.id, nia.id);
      assert.equal(body.person.access, "ended");
      assert.ok(body.person.ended_at);
      assert.deepEqual(
        body.person.sites.map((s) => [s.code, s.roles]),
        [["HOME", ["Technician"]]],
      );
    });

    it("restoring gives back their roles and a reset link; the old password is gone", async () => {
      const res = await act(ada, nia.id, "restore");
      assert.equal(res.status, 200);
      const restored = parsePersonWithLink(await res.json());
      assert.equal(restored.person.access, "invited");
      assert.equal(restored.person.ended, null);
      assert.equal(restored.link.kind, "reset");
      assert.equal((await signIn(nia.email, PASSWORD)).status, 401);

      const copied = parsePersonWithLink(
        await (await act(ada, nia.id, "link")).json(),
      );
      assert.equal(copied.link.kind, "reset", "still a reset after a restore");
      assert.equal((await useLink(restored.link.token)).status, 404);

      const used = await useLink(copied.link.token, NEW_PASSWORD);
      assert.equal(used.status, 200);
      const { session } = parsePhoneSignIn(await used.json());
      assert.deepEqual(
        session.sites.map((s) => [s.code, s.roles]),
        [["HOME", ["Technician"]]],
      );
      assert.equal((await signIn(nia.email, PASSWORD)).status, 401);
      await phoneSignIn(nia.email, NEW_PASSWORD);
      assert.equal(
        (await call("GET", "/api/session", nia.me)).status,
        401,
        "a session ended with access stays ended",
      );

      const again = await act(ada, nia.id, "restore");
      assert.equal(again.status, 409);
      assert.deepEqual(await again.json(), { error: "not_ended" });
    });
  });

  it("a phone's sync is refused at once when access ends, and works again after a restore and a new sign-in", async () => {
    const otto = await join(person("Otto Lind", [[home, ["Technician"]]]));
    const phone = h.httpTransport(otto.me.authorization?.slice(7) ?? "");
    const pulled = await phone.pull({ cursors: {} });
    assert.deepEqual(
      pulled.pages.map((p) => p.site_id),
      [home],
    );
    assert.deepEqual(await phone.push({ changes: [] }), { receipts: [] });

    assert.equal((await act(ada, otto.id, "end-access")).status, 200);
    for (const attempt of [
      () => phone.pull({ cursors: {} }),
      () => phone.push({ changes: [] }),
    ])
      await assert.rejects(
        attempt(),
        (err: unknown) =>
          err instanceof TransportError &&
          err.status === 401 &&
          err.error === "signed_out",
      );

    const { link } = parsePersonWithLink(
      await (await act(ada, otto.id, "restore")).json(),
    );
    assert.equal((await useLink(link.token, NEW_PASSWORD)).status, 200);
    const again = await phoneSignIn(otto.email, NEW_PASSWORD);
    const restored = h.httpTransport(again.authorization?.slice(7) ?? "");
    assert.equal((await restored.pull({ cursors: {} })).pages.length, 1);
    assert.deepEqual(await restored.push({ changes: [] }), { receipts: [] });
    await assert.rejects(phone.pull({ cursors: {} }), TransportError);
  });

  describe("unlocking a locked sign-in (#191, Foundation rules 8 and 10)", () => {
    const WRONG = "not the right password";

    async function lockOut(email: string) {
      for (let i = 0; i < 10; i++)
        assert.equal((await signIn(email, WRONG)).status, 401);
      assert.equal((await signIn(email)).status, 429);
    }

    async function backdatedTries(email: string, minutesAgo: number[]) {
      await withActor(h.pool, "system:sign-in", async (tx) => {
        for (const m of minutesAgo)
          await tx.client.query(
            `INSERT INTO sign_in_failure (organisation_id, email, reason, created_at)
             SELECT organisation_id, $1, 'wrong_details', now() - make_interval(mins => $2)
             FROM person WHERE id = $3`,
            [email, m, h.admin],
          );
      });
    }

    function lockClearAuditEntries(personId: string) {
      return h.pool
        .query<{ created_by: string; reason: string }>(
          `SELECT a.created_by, a.after_value ->> 'failures_cleared_reason' AS reason
           FROM audit_entry a JOIN login l ON l.id = a.record_id
           WHERE a.table_name = 'login' AND a.action = 'update' AND l.person_id = $1
             AND a.after_value -> 'failures_cleared_at'
                 IS DISTINCT FROM a.before_value -> 'failures_cleared_at'
           ORDER BY a.id`,
          [personId],
        )
        .then((r) => r.rows);
    }

    function locks(email: string) {
      return count(
        h.pool,
        `SELECT count(*) AS n FROM audit_entry a
         JOIN sign_in_failure f ON a.table_name = 'sign_in_failure' AND a.record_id = f.id
         WHERE f.email = $1 AND (a.after_value ->> 'starts_lock')::boolean
           AND a.created_by = 'system:sign-in'`,
        [email],
      );
    }

    it("an Admin unlocks it from the list or the page, and the person signs in at once", async () => {
      const kim = await join(person("Kim Osei", [[home, ["Technician"]]]));
      await lockOut(kim.email);
      const locked = await detail(ada, kim.id);
      assert.ok(locked.locked_until);
      const started = await h.pool.query<{ created_at: Date }>(
        "SELECT created_at FROM sign_in_failure WHERE email = $1 AND starts_lock",
        [kim.email],
      );
      assert.equal(started.rowCount, 1);
      const lockStartedAt = started.rows[0]?.created_at;
      assert.ok(lockStartedAt);
      assert.equal(
        Date.parse(locked.locked_until),
        lockStartedAt.getTime() + 15 * 60_000,
      );
      const row = (await listAt(ada, home)).people.find((p) => p.id === kim.id);
      assert.equal(row?.locked_until, locked.locked_until);

      const res = await act(ada, kim.id, "unlock");
      assert.equal(res.status, 200);
      const unlocked = parsePersonDetail(await res.json());
      assert.equal(unlocked.locked_until, null);
      assert.equal(unlocked.access, "active");
      assert.equal(
        (await listAt(ada, home)).people.find((p) => p.id === kim.id)
          ?.locked_until,
        null,
      );
      assert.equal((await signIn(kim.email)).status, 200);
      assert.deepEqual(await lockClearAuditEntries(kim.id), [
        { created_by: h.admin, reason: "unlock" },
      ]);
    });

    it("unlocking again, or many at once, changes nothing more", async () => {
      const lu = await join(person("Lu Mbeki", [[home, ["Planner"]]]));
      await lockOut(lu.email);
      const answers = await Promise.all(
        Array.from({ length: 6 }, () => act(ada, lu.id, "unlock")),
      );
      assert.deepEqual(
        answers.map((r) => r.status),
        Array(6).fill(200),
      );
      assert.equal((await act(ada, lu.id, "unlock")).status, 200);
      assert.equal((await lockClearAuditEntries(lu.id)).length, 1);
      assert.equal((await signIn(lu.email)).status, 200);
    });

    it("tries before the unlock stop counting: it takes ten new ones to lock again", async () => {
      const ola = await join(person("Ola Berg", [[home, ["Viewer"]]]));
      await lockOut(ola.email);
      assert.equal((await act(ada, ola.id, "unlock")).status, 200);
      for (let i = 0; i < 9; i++)
        assert.equal((await signIn(ola.email, WRONG)).status, 401);
      assert.equal((await detail(ada, ola.id)).locked_until, null);
      assert.equal((await signIn(ola.email)).status, 200);
      assert.equal((await signIn(ola.email, WRONG)).status, 401);
      assert.ok((await detail(ada, ola.id)).locked_until);
      assert.equal((await signIn(ola.email)).status, 429);
      assert.equal(await locks(ola.email), 2);
      const history = await count(
        h.pool,
        "SELECT count(*) AS n FROM sign_in_failure WHERE email = $1",
        [ola.email],
      );
      assert.equal(history, 22, "every try stays in the history");
    });

    it("a pause from before the unlock existed still shows, and runs out by itself", async () => {
      const pat = await join(person("Pat Quinn", [[home, ["Viewer"]]]));
      await backdatedTries(pat.email, [30, 29, 28, 27, 26, 25, 24, 23, 22, 21]);
      assert.equal((await detail(ada, pat.id)).locked_until, null);
      await backdatedTries(pat.email, [9, 8, 7, 6, 5, 4, 3, 2, 1, 1]);
      const { locked_until } = await detail(ada, pat.id);
      assert.ok(locked_until);
      const left = Date.parse(locked_until) - Date.now();
      assert.ok(left > 13 * 60_000 && left < 14 * 60_000 + 5_000, `${left}`);
      assert.equal((await signIn(pat.email)).status, 429);
      assert.equal((await act(ada, pat.id, "unlock")).status, 200);
      assert.equal((await signIn(pat.email)).status, 200);
    });

    it("needs Admin at every site the person has roles, like a reset link, and never says more", async () => {
      const sid = await join(person("Sid Varga", [[home, ["Admin"]]]));
      const both = await join(
        person("Ama Duah", [
          [home, ["Technician"]],
          [tulsa, ["Technician"]],
        ]),
      );
      const company = await join(
        person("Ivo Petrov", [[home, ["Viewer"]]], "Viewer"),
      );
      const here = await join(person("Rae Lim", [[home, ["Storekeeper"]]]));
      const manager = await join(person("Gus Ward", [[home, ["Manager"]]]));
      for (const target of [both, company, here]) await lockOut(target.email);

      for (const target of [both, company]) {
        const shown = await detail(sid.me, target.id);
        assert.equal(shown.may_act, false);
        assert.ok(shown.locked_until, "the lock shows to every Admin");
        const res = await act(sid.me, target.id, "unlock");
        assert.equal(res.status, 403);
        assert.deepEqual(await res.json(), { error: "not_allowed" });
        assert.equal((await act(manager.me, target.id, "unlock")).status, 403);
        assert.equal((await signIn(target.email)).status, 429);
      }
      assert.equal((await act(manager.me, here.id, "unlock")).status, 403);
      assert.equal(
        (await call("POST", `/api/people/${here.id}/unlock`)).status,
        401,
      );
      assert.equal((await act(sid.me, here.id, "unlock")).status, 200);
      assert.equal((await signIn(here.email)).status, 200);
      assert.deepEqual(await lockClearAuditEntries(here.id), [
        { created_by: sid.id, reason: "unlock" },
      ]);

      for (const target of [both, company])
        assert.equal((await act(ada, target.id, "unlock")).status, 200);
      assert.equal((await signIn(both.email)).status, 200);
      assert.equal((await signIn(company.email)).status, 200);
      assert.equal(
        (await act(ada, randomUUID(), "unlock")).status,
        404,
        "nobody by that id",
      );
    });

    it("can't reach a person in another organisation", async () => {
      const outsider = await withActor(h.pool, "system:test", async (tx) => {
        const org = await createRecord(tx, "organisation", {
          name: "Harbour Mills",
        });
        const them = await createRecord(tx, "person", {
          organisation_id: org.id,
          name: "Noor Haddad",
        });
        await createRecord(tx, "login", {
          organisation_id: org.id,
          person_id: them.id,
          email: "noor@harbour.example",
        });
        return them.id;
      });
      const res = await act(ada, outsider, "unlock");
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: "not_found" });
      assert.equal(
        await count(
          h.pool,
          `SELECT count(*) AS n FROM login
           WHERE person_id = $1 AND failures_cleared_at IS NOT NULL`,
          [outsider],
        ),
        0,
      );
    });

    it("a new password from a reset link ends the lock; copying the link alone doesn't", async () => {
      const mia = await join(person("Mia Santos", [[home, ["Technician"]]]));
      await lockOut(mia.email);
      const copied = parsePersonWithLink(
        await (await act(ada, mia.id, "link")).json(),
      );
      assert.ok(copied.person.locked_until, "still locked after copying");
      assert.equal((await signIn(mia.email)).status, 429);
      assert.deepEqual(await lockClearAuditEntries(mia.id), []);

      const used = await useLink(copied.link.token, NEW_PASSWORD);
      assert.equal(used.status, 200);
      assert.equal((await call("GET", "/api/session", mia.me)).status, 401);
      assert.equal(
        (await useLink(copied.link.token, NEW_PASSWORD)).status,
        404,
      );
      assert.equal((await detail(ada, mia.id)).locked_until, null);
      assert.equal((await signIn(mia.email)).status, 401, "old password");
      assert.equal((await signIn(mia.email, NEW_PASSWORD)).status, 200);
      assert.deepEqual(await lockClearAuditEntries(mia.id), [
        { created_by: mia.id, reason: "new_password" },
      ]);
    });

    it("a reset when sign-in isn't locked writes no unlock", async () => {
      const noa = await join(person("Noa Fischer", [[home, ["Viewer"]]]));
      const { link } = parsePersonWithLink(
        await (await act(ada, noa.id, "link")).json(),
      );
      assert.equal((await useLink(link.token, NEW_PASSWORD)).status, 200);
      assert.deepEqual(await lockClearAuditEntries(noa.id), []);
    });

    it("an email with no login answers exactly like a locked one", async () => {
      const zed = await join(person("Zed Okoro", [[home, ["Viewer"]]]));
      const nobody = "nobody.here@example.test";
      const answers = async (email: string) => {
        const out: Array<[number, unknown]> = [];
        for (let i = 0; i < 11; i++) {
          const res = await signIn(email, WRONG);
          out.push([res.status, await res.json()]);
        }
        return out;
      };
      assert.deepEqual(await answers(nobody), await answers(zed.email));
    });

    it("wrong tries, unlocks and a reset can race without dropping any request", async () => {
      const una = await join(person("Una Reyes", [[home, ["Technician"]]]));
      await lockOut(una.email);
      const { link } = parsePersonWithLink(
        await (await act(ada, una.id, "link")).json(),
      );
      const answers = await Promise.all([
        ...Array.from({ length: 12 }, () => signIn(una.email, WRONG)),
        ...Array.from({ length: 4 }, () => act(ada, una.id, "unlock")),
        useLink(link.token, NEW_PASSWORD),
      ]);
      for (const res of answers.slice(0, 12))
        assert.ok(res.status === 401 || res.status === 429);
      for (const res of answers.slice(12))
        assert.equal(res.status, 200, await res.clone().text());
      assert.ok((await lockClearAuditEntries(una.id)).length >= 1);
    });

    it("an ended person shows no sign-in lock", async () => {
      const vera = await join(person("Vera Ramos", [[home, ["Technician"]]]));
      await lockOut(vera.email);
      assert.equal((await act(ada, vera.id, "end-access")).status, 200);
      assert.equal((await detail(ada, vera.id)).locked_until, null);
    });
  });

  it("adding, copying links, ending and restoring are in the audit trail, with no secret in it", async () => {
    const { person: pia, link: invite } = await add(
      ada,
      person("Pia Novak", [[home, ["Planner", "Viewer"]]]),
    );
    const accepted = await useLink(invite.token);
    const phoneToken = parsePhoneSignIn(await accepted.json()).token;
    const copied = parsePersonWithLink(
      await (await act(ada, pia.id, "link")).json(),
    ).link;
    await act(ada, pia.id, "end-access");
    const restored = parsePersonWithLink(
      await (await act(ada, pia.id, "restore")).json(),
    ).link;

    const personTrail = await readAuditTrail(h.pool, "person", pia.id);
    assert.deepEqual(
      personTrail.map((e) => [
        e.action,
        e.created_by,
        e.after_value.name,
        e.after_value.access_ended_at === null,
      ]),
      [
        ["create", h.admin, "Pia Novak", true],
        ["update", h.admin, "Pia Novak", false],
        ["update", h.admin, "Pia Novak", true],
      ],
    );
    assert.equal(personTrail[1]?.after_value.access_ended_by, h.admin);

    const loginId = (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM login WHERE person_id = $1",
        [pia.id],
      )
    ).rows[0]?.id;
    const loginTrail = await readAuditTrail(h.pool, "login", loginId ?? "");
    assert.deepEqual(
      loginTrail.map((e) => [
        e.created_by,
        e.after_value.link_kind,
        e.after_value.password_hash,
        e.after_value.link_hash,
      ]),
      [
        [h.admin, "invite", "[redacted]", "[redacted]"],
        [pia.id, null, "[redacted]", "[redacted]"],
        [h.admin, "reset", "[redacted]", "[redacted]"],
        [h.admin, null, "[redacted]", "[redacted]"],
        [h.admin, "reset", "[redacted]", "[redacted]"],
      ],
      "invite, used, reset copied, cleared on end, reset on restore",
    );

    const member = await h.pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1",
      [pia.id],
    );
    const [memberEntry] = await readAuditTrail(
      h.pool,
      "site_member",
      member.rows[0]?.id ?? "",
    );
    assert.equal(memberEntry?.action, "create");
    assert.equal(memberEntry?.created_by, h.admin);
    assert.deepEqual(memberEntry?.after_value.roles, ["Planner", "Viewer"]);

    const sessions = await h.pool.query<{ id: string }>(
      "SELECT id FROM auth_session WHERE person_id = $1",
      [pia.id],
    );
    assert.equal(sessions.rowCount, 1);
    const sessionTrail = await readAuditTrail(
      h.pool,
      "auth_session",
      sessions.rows[0]?.id ?? "",
    );
    assert.deepEqual(
      sessionTrail.map((e) => [
        e.action,
        e.created_by,
        e.after_value.ended_reason,
      ]),
      [
        ["create", pia.id, null],
        ["remove", h.admin, "access_ended"],
      ],
    );

    const sha = (text: string) =>
      createHash("sha256").update(text).digest("hex");
    const secrets = [invite.token, copied.token, restored.token, phoneToken];
    for (const secret of [
      ...secrets,
      ...secrets.map(sha),
      "scrypt$",
      PASSWORD,
    ]) {
      const leaks = await count(
        h.pool,
        `SELECT count(*) AS n FROM audit_entry
         WHERE strpos(coalesce(before_value::text, '') || after_value::text, $1) > 0`,
        [secret],
      );
      assert.equal(leaks, 0, `audit trail holds ${secret}`);
    }
  });
});
