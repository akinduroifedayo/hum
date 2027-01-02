import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PersonDetail,
  PersonRow,
  PersonWithLink,
  SessionView,
  TakenPerson,
} from "@hum/session";
import { assertNoBannedTerms, designMd } from "../../web/test/glossary.ts";
import {
  type AddFormEvent,
  type AddFormState,
  addRequest,
  newAddForm,
  offeredAtSite,
  reduceAddForm,
  requesterGrants,
} from "../src/people/add-form.ts";
import { peopleApi } from "../src/people/api.ts";
import * as copy from "../src/people/copy.ts";
import {
  clock,
  companyRequesterNote,
  companyRequesterText,
  endAccessBody,
  endingRoles,
  expiredInvite,
  filterPeople,
  firstName,
  importedNote,
  linkStepOf,
  linkUrl,
  manageableSites,
  mayEndAccess,
  mayOpenPerson,
  newPeopleMemory,
  outcome,
  placeLine,
  requesterRefused,
  rowMeta,
  shareableLink,
  shortDate,
  signInLock,
  siteChips,
} from "../src/people/model.ts";

// Invented sample data only.
const SERVER = "https://hum.northfieldfoods.example";
const D02 = "3f6c2a8e-4b1d-4e2f-9a7c-1d2e3f4a5b6c";
const T01 = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const row = (over: Partial<PersonRow>): PersonRow => ({
  id: "p-1",
  name: "Lena Okafor",
  email: "lena.okafor@northfieldfoods.example",
  initials: "LO",
  roles: ["Planner", "Storekeeper"],
  company_role: null,
  access: "active",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  ...over,
});

const sam: PersonDetail = {
  id: "p-2",
  name: "Sam Whitaker",
  email: "sam.whitaker@northfieldfoods.example",
  initials: "SW",
  company_role: "Manager",
  access: "active",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  sites: [
    {
      id: D02,
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Planner"],
      may_edit: true,
    },
    { id: T01, code: "T01", name: "Tulsa Plant 01", roles: [], may_edit: true },
  ],
  ended: null,
  may_end: true,
  may_edit_company_role: true,
  addable_sites: [],
  sign_in_sites: [],
};

const grace: PersonWithLink = {
  person: {
    ...sam,
    id: "p-3",
    name: "Grace Mensah",
    company_role: null,
    access: "invited",
    sites: [
      {
        id: D02,
        code: "D02",
        name: "Dallas Plant 02",
        roles: ["Technician"],
        may_edit: true,
      },
    ],
  },
  link: {
    kind: "invite",
    token: "7Q4M-XK2P-91RD-3FZA",
    expires_at: "2026-12-10T09:00:00.000Z",
  },
  emailing: null,
};

const ruth: TakenPerson = {
  id: "p-4",
  name: "Ruth Adeyemi",
  access: "ended",
  ended_at: "2026-11-14T15:00:00.000Z",
  company_role: null,
  sites: [
    {
      id: D02,
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Technician"],
      may_edit: true,
    },
  ],
};

it("withdraws End access, including its confirmation, when offline or permission ends", () => {
  const active = { ...sam, access: "active", may_end: true } as const;
  assert.equal(mayEndAccess(active, true), true);
  assert.equal(mayEndAccess(active, false), false);
  assert.equal(mayEndAccess({ ...active, may_end: false }, true), false);
  assert.equal(mayEndAccess({ ...active, access: "ended" }, true), false);
});

describe("role sheet words (#67)", () => {
  it("names the action a refusal stops, and keeps glossary words", () => {
    assert.equal(copy.refusedAction.roles, "change this person’s roles");
    assertNoBannedTerms([
      copy.roleSheet.changeAt("Dallas Plant 02"),
      copy.roleSheet.giveAt("Tulsa Plant 01"),
      copy.roleSheet.removeSiteRoles,
      copy.roleSheet.companyRoleStillApplies,
      copy.roleSheet.changeCompany,
      copy.roleSheet.lastAdmin,
    ]);
  });
});

describe("Requester and a company role in the sheets (#287)", () => {
  const site = (
    id: string,
    code: string,
    roles: PersonDetail["sites"][number]["roles"],
  ) => ({
    id,
    code,
    name: code === "D02" ? "Dallas Plant 02" : "Tulsa Plant 01",
    roles,
    may_edit: true,
  });
  it("notes why Requester isn't offered to someone with a company role", () => {
    const uma = { ...sam, name: "Uma Brooks", sign_in_sites: [D02] };
    assert.equal(
      companyRequesterNote(uma, { scope: "site", site_id: D02, from: [] }),
      "Uma is already a member here through their company role. Members can report problems without the Requester role.",
    );
    assert.equal(
      companyRequesterNote(uma, { scope: "site", site_id: T01, from: [] }),
      null,
    );
    // Someone who held both before the rule keeps Requester, so no note.
    assert.equal(
      companyRequesterNote(uma, {
        scope: "site",
        site_id: D02,
        from: ["Requester"],
      }),
      null,
    );
    assert.equal(companyRequesterNote(uma, { scope: "company" }), null);
  });

  it("opens the company sheet saying which Requester roles go first", () => {
    const jo = {
      ...sam,
      name: "Jo Mensah",
      company_role: null,
      sites: [site(D02, "D02", ["Requester"]), site(T01, "T01", [])],
    };
    assert.equal(
      companyRequesterNote(jo, { scope: "company" }),
      "Remove Jo’s Requester role at Dallas Plant 02 first.",
    );
    const two = {
      ...jo,
      sites: [site(D02, "D02", ["Requester"]), site(T01, "T01", ["Requester"])],
    };
    assert.equal(
      companyRequesterText(two, "company_role_requester"),
      "Remove Jo’s Requester roles at Dallas Plant 02 and 1 other site first.",
    );
    const three = {
      ...two,
      sites: [
        ...two.sites,
        { ...site("s3", "H03", ["Requester"]), name: "Houston 03" },
      ],
    };
    assert.equal(
      companyRequesterText(three, "company_role_requester"),
      "Remove Jo’s Requester roles at Dallas Plant 02 and 2 other sites first.",
    );
  });
});

describe("people API client", () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = (status: number, body: unknown) => ({
    fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
  });

  it("lists a site's people with the phone's token", async () => {
    calls.length = 0;
    const view = { people: [row({})], may_give_company_role: false };
    assert.deepEqual(
      await peopleApi(SERVER, "t-1", answer(200, view)).list(D02),
      {
        kind: "ok",
        value: { ...view, sign_in_sites: [], agents: [], not_invited: [] },
      },
    );
    assert.equal(
      calls[0]?.url,
      `${SERVER}/api/people?site=${D02}&include=not_invited`,
    );
    assert.equal(calls[0]?.init.method, "GET");
    assert.deepEqual(calls[0]?.init.headers, {
      authorization: "Bearer t-1",
      "x-hum-agent-writes":
        "meter_reading,comment,comment_edit,comment_withdraw,status_move,request_create",
    });
  });

  it("keeps imported rows out of accounts and searches them by status, name or email", async () => {
    const imported = {
      id: "import-1",
      name: "Nia Reed",
      initials: "NR",
      email: "nia@example.test",
      access: "not_invited",
      import_number: 7,
      imported_at: "2026-12-25T01:00:00Z",
    } as const;
    const missing = {
      ...imported,
      id: "import-2",
      name: "Kai Moss",
      initials: "KM",
      email: null,
    };
    const invited = row({ access: "invited" });
    const view = {
      people: [invited],
      may_give_company_role: false,
      not_invited: [imported, missing],
    };
    const result = await peopleApi(SERVER, "t", answer(200, view)).list(D02);
    assert.equal(result.kind, "ok");
    assert.deepEqual(result.value.people, [invited]);
    assert.deepEqual(result.value.not_invited, [imported, missing]);
    const rows = [...result.value.people, ...result.value.not_invited];
    assert.deepEqual(filterPeople(rows, "", "invited"), [invited]);
    assert.deepEqual(filterPeople(rows, "", "not_invited"), [
      imported,
      missing,
    ]);
    assert.deepEqual(filterPeople(rows, " MOSS ", "not_invited"), [missing]);
    assert.deepEqual(filterPeople(rows, "NIA@"), [imported]);
    assert.equal(rowMeta(imported), "No role · from Import 7");
    assert.equal(rowMeta(missing), "No role · no email");
    assert.equal(
      importedNote(missing, "America/Chicago"),
      "Came in with Import 7 on 24 Dec. Kai can't sign in and isn't offered for work. You can invite them on a computer.",
    );
  });

  it("posts each change to its own route", async () => {
    calls.length = 0;
    const request = {
      name: "Grace Mensah",
      email: "grace.mensah@northfieldfoods.example",
      sites: [{ site_id: D02, roles: ["Technician" as const] }],
      company_role: null,
    };
    const api = (status: number, body: unknown) =>
      peopleApi(SERVER, "t", answer(status, body));
    assert.deepEqual(await api(201, grace).add(request, D02), {
      kind: "ok",
      value: grace,
    });
    assert.deepEqual(await api(200, grace).issueLink("p-3", D02), {
      kind: "ok",
      value: grace,
    });
    assert.deepEqual(await api(200, sam).endAccess("p-2"), {
      kind: "ok",
      value: sam,
    });
    assert.deepEqual(await api(200, grace).restore("p-4", D02), {
      kind: "ok",
      value: grace,
    });
    await api(200, sam).detail("p-2");
    for (const { init } of calls.filter(({ init }) => init.method === "POST"))
      assert.equal(
        new Headers(init.headers).get("content-type"),
        "application/json",
      );
    assert.deepEqual(
      calls.map((c) => [
        c.init.method,
        c.url.slice(SERVER.length),
        c.init.body,
      ]),
      [
        ["POST", `/api/people?site=${D02}`, JSON.stringify(request)],
        ["POST", `/api/people/p-3/link?site=${D02}`, "{}"],
        ["POST", "/api/people/p-2/end-access", "{}"],
        ["POST", `/api/people/p-4/restore?site=${D02}`, "{}"],
        ["GET", "/api/people/p-2", undefined],
      ],
    );
  });

  it("reads the people API's refusals, and calls anything else unreachable", async () => {
    assert.deepEqual(
      await peopleApi(
        SERVER,
        "t",
        answer(409, { error: "email_taken", person: ruth }),
      ).add(addRequest(newAddForm("Northfield Foods", D02)), D02),
      { kind: "refused", error: { error: "email_taken", person: ruth } },
    );
    assert.deepEqual(
      await peopleApi(SERVER, "t", answer(403, { error: "not_allowed" })).list(
        D02,
      ),
      { kind: "refused", error: { error: "not_allowed" } },
    );
    assert.deepEqual(await peopleApi(SERVER, "t", answer(502, {})).list(D02), {
      kind: "unreachable",
    });
  });
});

describe("what a people answer means", () => {
  const refused = (error: string) =>
    outcome({ kind: "refused", error: { error } as never });

  it("reads not_allowed as a role change, and a changed person as stale", () => {
    assert.deepEqual(refused("not_allowed"), { kind: "refused" });
    for (const error of [
      "not_found",
      "not_ended",
      "access_ended",
      "roles_changed",
    ])
      assert.deepEqual(refused(error), { kind: "stale" });
  });

  it("knows the server refusing Requester at a site without sign-in (#287)", () => {
    const answer = (problem: string) =>
      ({
        kind: "refused",
        error: { error: "invalid", field: "roles", problem },
      }) as never;
    assert.equal(requesterRefused(answer("requester_no_sign_in")), true);
    assert.equal(requesterRefused(answer("bad_role")), false);
    assert.equal(requesterRefused({ kind: "unreachable" }), false);
  });

  it("explains a change that would leave no company-level Admin (#67)", () => {
    assert.deepEqual(refused("last_admin"), { kind: "last_admin" });
  });

  it("signs out on an ended session, and passes the rest through", () => {
    assert.deepEqual(refused("session_ended"), {
      kind: "lost",
      error: "session_ended",
    });
    assert.deepEqual(refused("bad_request"), { kind: "failed" });
    assert.deepEqual(outcome({ kind: "unreachable" }), { kind: "unreachable" });
    assert.deepEqual(outcome({ kind: "ok", value: 1 }), {
      kind: "ok",
      value: 1,
    });
  });
});

describe("people list (51-15, 51-25)", () => {
  it("opens a read-only person online and keeps the saved detail available offline", () => {
    const person = { ...sam, may_act: false, may_end: false };
    const memory = newPeopleMemory().site("A").details;
    assert.equal(mayOpenPerson(person.id, true, memory), true);
    assert.equal(mayOpenPerson(person.id, false, memory), false);
    memory.people.set(person.id, person);
    assert.equal(mayOpenPerson(person.id, false, memory), true);
    assert.equal(shareableLink(person), null);
  });

  it("shows site roles, a company role as every site, and access in the meta line", () => {
    assert.equal(rowMeta(row({})), "Planner · Storekeeper");
    assert.equal(
      rowMeta(row({ roles: ["Planner"], company_role: "Manager" })),
      "Manager · Every site",
    );
    assert.equal(
      rowMeta(row({ roles: ["Technician"], access: "ended" })),
      "Technician · Access ended",
    );
    const expired = {
      kind: "invite" as const,
      expires_at: "2026-11-26T09:12:00.000Z",
      expired: true,
    };
    assert.equal(
      rowMeta(row({ roles: ["Technician"], access: "invited", link: expired })),
      "Technician · Link expired",
    );
    assert.equal(
      rowMeta(
        row({
          roles: ["Technician"],
          access: "invited",
          link: { ...expired, expired: false },
        }),
      ),
      "Technician",
    );
  });

  it("filters by name or email, ignoring case and spaces", () => {
    const rows = [
      row({}),
      row({
        id: "p-5",
        name: "Dana Reyes",
        email: "dana@northfieldfoods.example",
      }),
    ];
    assert.deepEqual(
      filterPeople(rows, " okaf ").map((r) => r.name),
      ["Lena Okafor"],
    );
    assert.deepEqual(
      filterPeople(rows, "DANA@").map((r) => r.name),
      ["Dana Reyes"],
    );
    assert.equal(filterPeople(rows, "").length, 2);
  });

  it("writes times and dates the way the artboards do", () => {
    assert.equal(clock(new Date(2026, 11, 3, 9, 42).getTime()), "09:42");
    assert.equal(shortDate(new Date(2026, 10, 14, 12).toISOString()), "Nov 14");
    assert.equal(firstName("  Ruth Adeyemi "), "Ruth");
  });
});

describe("person page (51-16, 51-26, 51-34)", () => {
  it("puts the company role on every site row as an inherited chip", () => {
    assert.deepEqual(siteChips(sam, ["Planner"]), [
      { label: "Planner", inherited: false },
      { label: "Manager · company", inherited: true },
    ]);
    assert.deepEqual(siteChips({ company_role: null }, ["Planner"]), [
      { label: "Planner", inherited: false },
    ]);
  });

  it("lists the roles that end, company role first (51-32)", () => {
    assert.deepEqual(endingRoles(sam), [
      "Manager · Every site",
      "Planner · Dallas Plant 02",
    ]);
  });

  it("names the agents that stop when access ends: none, 1, 2 and 3 or more (#1008)", () => {
    const body =
      "Sam is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. Sam’s work and history stay.";
    assert.equal(endAccessBody(sam), body);
    assert.equal(endAccessBody({ ...sam, agents: [] }), body);
    assert.equal(
      endAccessBody({ ...sam, agents: ["Sam’s assistant"] }),
      `${body} Sam’s assistant stops working too, until access is restored.`,
    );
    assert.equal(
      endAccessBody({ ...sam, agents: ["Parts Bot", "Shift helper"] }),
      `${body} Parts Bot and Shift helper stop working too, until access is restored.`,
    );
    assert.equal(
      endAccessBody({ ...sam, agents: ["A bot", "B bot", "C bot"] }),
      `${body} 3 agents and integrations that act for Sam stop working too, until access is restored.`,
    );
  });

  it("offers a reset link to an active person and the invite again to an invited one", () => {
    assert.equal(shareableLink(sam), "reset");
    const invited = {
      ...grace.person,
      link: { kind: "invite" as const, expires_at: "x", expired: false },
    };
    assert.equal(shareableLink(invited), "invite");
    assert.equal(
      shareableLink({
        ...invited,
        link: { kind: "reset", expires_at: "x", expired: false },
      }),
      "reset",
    );
  });

  it("offers no link to someone they may not act on, or whose access ended", () => {
    assert.equal(shareableLink({ ...sam, may_act: false }), null);
    assert.equal(shareableLink({ ...sam, access: "ended" }), null);
  });

  it("says when an invite link expired", () => {
    const link = {
      kind: "invite" as const,
      expires_at: "2026-11-26T09:12:00.000Z",
      expired: true,
    };
    assert.equal(
      expiredInvite({ ...grace.person, link }),
      "2026-11-26T09:12:00.000Z",
    );
    assert.equal(
      expiredInvite({ ...grace.person, link: { ...link, expired: false } }),
      null,
    );
    assert.equal(expiredInvite({ ...sam, link }), null);
  });

  it("builds the link on the phone's server, for the web to open", () => {
    assert.equal(
      linkUrl(SERVER, grace.link),
      "https://hum.northfieldfoods.example/invite/7Q4M-XK2P-91RD-3FZA",
    );
    assert.equal(
      linkUrl(SERVER, { ...grace.link, kind: "reset" }),
      "https://hum.northfieldfoods.example/reset/7Q4M-XK2P-91RD-3FZA",
    );
  });

  it("says where a new person works (51-18)", () => {
    assert.equal(placeLine(grace.person), "Technician at Dallas Plant 02");
    assert.equal(
      placeLine(sam),
      "Manager at every site, Planner at Dallas Plant 02",
    );
  });
});

describe("sites a person may add people at", () => {
  const view = (over: Partial<SessionView>): SessionView => ({
    person: { id: "p-0", name: "Priya Natarajan", email: "priya@x.example" },
    organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
    company_role: null,
    sites: [
      {
        id: D02,
        code: "D02",
        name: "Dallas Plant 02",
        time_zone: "America/Chicago",
        currency: "USD",
        roles: ["Planner", "Admin"],
      },
      {
        id: T01,
        code: "T01",
        name: "Tulsa Plant 01",
        time_zone: "America/Chicago",
        currency: "USD",
        roles: ["Supervisor"],
      },
    ],
    ...over,
  });

  it("is the sites where they hold Admin, or every site with company-level Admin", () => {
    assert.deepEqual(
      manageableSites(view({})).map((s) => s.code),
      ["D02"],
    );
    assert.deepEqual(
      manageableSites(view({ company_role: "Admin" })).map((s) => s.code),
      ["D02", "T01"],
    );
    assert.deepEqual(
      manageableSites(view({ company_role: "Manager" })).map((s) => s.code),
      ["D02"],
    );
  });
});

describe("add person form (51-17, 51-27, 51-35)", () => {
  const run = (
    events: AddFormEvent[],
    start = newAddForm("Northfield Foods", D02),
  ) => events.reduce(reduceAddForm, start);
  const filled = run([
    { type: "typed", field: "name", value: " Grace Mensah " },
    {
      type: "typed",
      field: "email",
      value: "grace.mensah@northfieldfoods.example",
    },
    { type: "role", index: 0, role: "Technician" },
  ]);

  it("checks name, email, then roles before sending", () => {
    const blank = run([{ type: "save" }]);
    assert.deepEqual(blank.problem, {
      field: "name",
      text: "Enter their full name.",
    });
    assert.equal(blank.status.kind, "editing");
    const badEmail = run([
      { type: "typed", field: "name", value: "Grace Mensah" },
      { type: "typed", field: "email", value: "grace" },
      { type: "save" },
    ]);
    assert.equal(badEmail.problem?.field, "email");
    const noRole = run([
      { type: "role", index: 0, role: "Technician" },
      { type: "role", index: 0, role: "Technician" },
      { type: "typed", field: "name", value: "Grace Mensah" },
      { type: "typed", field: "email", value: "grace@x.example" },
      { type: "save" },
    ]);
    assert.deepEqual(noRole.problem, {
      field: "roles",
      text: "Pick at least one role.",
    });
  });

  it("offers Requester only at a site that requires sign-in (#287)", () => {
    const form = run(
      [
        { type: "typed", field: "name", value: "Grace Mensah" },
        {
          type: "typed",
          field: "email",
          value: "grace.mensah@northfieldfoods.example",
        },
        { type: "role", index: 0, role: "Viewer" },
        { type: "role", index: 0, role: "Requester" },
      ],
      newAddForm("Northfield Foods", D02, [D02]),
    );
    // Requester stands alone at a site: picking it clears Viewer.
    assert.deepEqual(addRequest(form).sites, [
      { site_id: D02, roles: ["Requester"] },
    ]);
    assert.equal(run([{ type: "save" }], form).status.kind, "saving");
    const moved = run([{ type: "site", index: 0, siteId: T01 }], form);
    assert.deepEqual(addRequest(moved).sites, []);
    const stale = run([{ type: "save" }], { ...form, signInSites: [] });
    assert.deepEqual(stale.problem, {
      field: "roles",
      text: "Requester is only for sites that require sign-in to make a request.",
    });
  });

  it("takes Requester away everywhere once a company role is picked (#287)", () => {
    const form = run(
      [
        { type: "role", index: 0, role: "Requester" },
        { type: "add-site", siteId: T01 },
        { type: "role", index: 1, role: "Viewer" },
      ],
      newAddForm("Northfield Foods", D02, [D02, T01]),
    );
    assert.deepEqual(requesterGrants(form), [0]);
    assert.equal(offeredAtSite(form, D02)[0], "Requester");
    const company = run(
      [
        { type: "company", open: true },
        { type: "company-role", role: "Viewer" },
      ],
      form,
    );
    assert.deepEqual(company.grants, [
      { siteId: D02, roles: [] },
      { siteId: T01, roles: ["Viewer"] },
    ]);
    assert.equal(offeredAtSite(company, D02).includes("Requester"), false);
    // Closing the company role offers Requester again.
    const closed = run([{ type: "company", open: false }], company);
    assert.equal(offeredAtSite(closed, D02)[0], "Requester");
  });

  it("clears a field's message when that field changes", () => {
    const blank = run([{ type: "save" }]);
    assert.equal(
      reduceAddForm(blank, { type: "typed", field: "name", value: "G" })
        .problem,
      null,
    );
    assert.equal(
      reduceAddForm(blank, { type: "typed", field: "email", value: "g" })
        .problem?.field,
      "name",
    );
  });

  it("sends trimmed fields and only the sites given a role", () => {
    const more = run(
      [
        { type: "add-site", siteId: T01 },
        { type: "company", open: true },
        { type: "company-role", role: "Manager" },
      ],
      filled,
    );
    assert.deepEqual(addRequest(more), {
      name: "Grace Mensah",
      email: "grace.mensah@northfieldfoods.example",
      sites: [{ site_id: D02, roles: ["Technician"] }],
      company_role: "Manager",
    });
    const closed = run([{ type: "company", open: false }], more);
    assert.equal(addRequest(closed).company_role, null);
    const removed = run(
      [
        { type: "role", index: 1, role: "Viewer" },
        { type: "remove-site", index: 1 },
      ],
      more,
    );
    assert.deepEqual(addRequest(removed).sites, [
      { site_id: D02, roles: ["Technician"] },
    ]);
  });

  it("adds a person with only a company-level role", () => {
    const state = run([
      { type: "typed", field: "name", value: "Sam Whitaker" },
      { type: "typed", field: "email", value: "sam@x.example" },
      { type: "company", open: true },
      { type: "company-role", role: "Manager" },
      { type: "save" },
    ]);
    assert.equal(state.status.kind, "saving");
    assert.deepEqual(addRequest(state).sites, []);
  });

  it("finishes with the new person and their invite link", () => {
    const done = run(
      [
        { type: "save" },
        { type: "answered", answer: { kind: "ok", value: grace } },
      ],
      filled,
    );
    assert.deepEqual(done.status, {
      kind: "done",
      result: grace,
      via: "added",
    });
  });

  it("offers to restore the person who holds the email, never a second one", () => {
    const taken = run(
      [
        { type: "save" },
        {
          type: "answered",
          answer: {
            kind: "refused",
            error: { error: "email_taken", person: ruth },
          },
        },
      ],
      filled,
    );
    assert.deepEqual(taken.status, { kind: "taken", person: ruth });
    assert.equal(reduceAddForm(taken, { type: "save" }), taken);
    const restoring = reduceAddForm(taken, { type: "restore" });
    assert.deepEqual(restoring.status, { kind: "restoring", person: ruth });
    const restored = reduceAddForm(restoring, {
      type: "answered",
      answer: { kind: "ok", value: grace },
    });
    assert.deepEqual(restored.status, {
      kind: "done",
      result: grace,
      via: "restored",
    });
  });

  it("restores only a person whose access ended", () => {
    const active = { ...ruth, access: "active" as const, ended_at: null };
    const taken: AddFormState = {
      ...filled,
      status: { kind: "taken", person: active },
    };
    assert.equal(reduceAddForm(taken, { type: "restore" }), taken);
  });

  it("drops the restore offer once the email changes", () => {
    const taken: AddFormState = {
      ...filled,
      status: { kind: "taken", person: ruth },
    };
    assert.equal(
      reduceAddForm(taken, {
        type: "typed",
        field: "email",
        value: "r@x.example",
      }).status.kind,
      "editing",
    );
    assert.equal(
      reduceAddForm(taken, { type: "typed", field: "name", value: "Ruth" })
        .status.kind,
      "taken",
    );
  });

  it("puts a taken email it may not show under the field, naming the organisation", () => {
    const state = run(
      [
        { type: "save" },
        {
          type: "answered",
          answer: { kind: "refused", error: { error: "email_taken" } },
        },
      ],
      filled,
    );
    assert.deepEqual(state.problem, {
      field: "email",
      text: "This email belongs to someone in Northfield Foods.",
    });
    assert.equal(state.status.kind, "editing");
  });

  it("puts the server's field check under its field", () => {
    const state = run(
      [
        { type: "save" },
        {
          type: "answered",
          answer: {
            kind: "refused",
            error: { error: "invalid", field: "email", problem: "bad_email" },
          },
        },
      ],
      filled,
    );
    assert.deepEqual(state.problem, {
      field: "email",
      text: "Enter a full email address, with an @.",
    });
  });

  it("closes on a refusal, signs out on an ended session, keeps the form with no answer", () => {
    const after = (answer: Parameters<typeof reduceAddForm>[1]) =>
      run([{ type: "save" }, answer], filled);
    assert.equal(
      after({
        type: "answered",
        answer: { kind: "refused", error: { error: "not_allowed" } },
      }).status.kind,
      "refused",
    );
    assert.deepEqual(
      after({
        type: "answered",
        answer: { kind: "refused", error: { error: "signed_out" } },
      }).status,
      { kind: "ended", error: "signed_out" },
    );
    const offline = after({
      type: "answered",
      answer: { kind: "unreachable" },
    });
    assert.equal(offline.status.kind, "editing");
    assert.equal(offline.name, " Grace Mensah ");
    const taken: AddFormState = {
      ...filled,
      status: { kind: "restoring", person: ruth },
    };
    assert.deepEqual(
      reduceAddForm(taken, {
        type: "answered",
        answer: { kind: "unreachable" },
      }).status,
      { kind: "taken", person: ruth },
    );
  });

  it("takes no edits or second save while saving, and ignores a late answer", () => {
    const saving = run([{ type: "save" }], filled);
    assert.equal(
      reduceAddForm(saving, { type: "typed", field: "name", value: "x" }),
      saving,
    );
    assert.equal(reduceAddForm(saving, { type: "save" }), saving);
    const late = reduceAddForm(filled, {
      type: "answered",
      answer: { kind: "ok", value: grace },
    });
    assert.equal(late, filled);
  });
});

describe("people copy", () => {
  const words = (value: unknown, first = "Grace"): string[] => {
    if (typeof value === "string") return [value];
    if (typeof value === "function")
      return [String(value(first, "Nov 14", "Northfield Foods"))];
    return Object.values(value as object).flatMap((v) => words(v, first));
  };

  it("keeps the glossary's banned words out", () => {
    assertNoBannedTerms(words(copy));
  });

  it("uses DESIGN.md's words where it sets them", () => {
    const design = designMd.replaceAll("’", "'");
    const plain = (s: string) => s.replaceAll("’", "'");
    for (const text of [
      copy.peopleScreen.addPerson,
      copy.personScreen.companyRole,
      copy.personScreen.rolesBySite,
      copy.personScreen.signIn,
      copy.personScreen.inherited("Manager"),
      copy.endAccess.confirm,
      copy.endAccess.keep,
      copy.linkStep.addAnother,
      copy.loadError.title,
      copy.personScreen.ended.restore,
      copy.personScreen.ended.restoredWith,
      copy.personScreen.inviteExpired.help,
      copy.addPerson.taken
        .restoreHelp("<first name>")
        .replace("<first name>", "<First name>"),
    ])
      assert.ok(design.includes(plain(text)), `"${text}" is not in DESIGN.md`);
    assert.equal(
      copy.endAccess.body("Sam"),
      "Sam is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. Sam’s work and history stay.",
    );
  });

  // #765: the button label stays Copy invite link / Copy password reset
  // link and opens the Share sheet (DESIGN.md, Phones copy through the
  // system Share sheet); only the helper and the Shared swap say share.
  it("labels the link buttons Copy, mail off too; they open the Share sheet (#765)", () => {
    assert.equal(copy.linkStep.invite.share, "Copy invite link");
    assert.equal(copy.linkStep.reset.share, "Copy password reset link");
    assert.equal(copy.personScreen.shareInvite, "Copy invite link");
    assert.equal(copy.personScreen.shareReset, "Copy password reset link");
    for (const label of [
      copy.linkStep.invite.share,
      copy.linkStep.reset.share,
      copy.personScreen.shareInvite,
      copy.personScreen.shareReset,
    ])
      assert.ok(
        designMd.includes(`\`${label}\``),
        `"${label}" is not in DESIGN.md`,
      );
    assert.equal(
      linkStepOf({ kind: "invite" }, null, "Grace").share,
      "Copy invite link",
    );
    assert.equal(
      linkStepOf({ kind: "reset" }, null, "Grace").share,
      "Copy password reset link",
    );
    assert.equal(copy.linkStep.shared, "Shared");
    assert.equal(
      copy.addPerson.helper("Grace", false),
      "You share an invite link with Grace next",
    );
  });
});

describe("a locked sign-in (#191)", () => {
  const until = "2026-12-03T15:42:00.000Z";
  const before = new Date("2026-12-03T15:30:00Z");

  it("offers Unlock now only online, to an Admin who may act on the account", () => {
    const locked = { ...sam, locked_until: until };
    assert.deepEqual(signInLock(locked, true, before), {
      until,
      mayUnlock: true,
    });
    assert.deepEqual(signInLock(locked, false, before), {
      until,
      mayUnlock: false,
    });
    assert.deepEqual(signInLock({ ...locked, may_act: false }, true, before), {
      until,
      mayUnlock: false,
    });
  });

  it("goes by itself once its time passes", () => {
    const locked = { ...sam, locked_until: until };
    assert.equal(signInLock(locked, true, new Date(until)), null);
    assert.equal(signInLock(sam, true, before), null);
  });

  it("unlocks through its own path", async () => {
    const calls: string[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      return Response.json(sam);
    };
    const answer = await peopleApi(SERVER, "token", { fetch }).unlock(sam.id);
    assert.equal(answer.kind, "ok");
    assert.deepEqual(calls, [`POST ${SERVER}/api/people/${sam.id}/unlock`]);
  });
});
