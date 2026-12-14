import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionViewError } from "../src/auth.ts";
import {
  type AddPersonRequest,
  addPersonProblem,
  COMPANY_ROLES,
  inRoleOrder,
  LINK_TOKEN_BYTES,
  linkTokenFromBytes,
  type PersonDetail,
  type PersonRow,
  parseAddPersonRequest,
  parseLinkError,
  parseLinkInfo,
  parseLinkToken,
  parsePeopleError,
  parsePeopleView,
  parsePersonDetail,
  parsePersonRow,
  parsePersonWithLink,
  parseRoleChange,
  parseRoleChangeAnswer,
  personAccess,
  ROLE_SUMMARIES,
  requesterCombined,
  requesterSites,
  requesterWithoutSignIn,
  roleEditProblem,
  rolesOfferedAt,
  roleToggleNotice,
  sameRoles,
  signInLockedUntil,
  toggleSiteRole,
  withPerson,
} from "../src/people.ts";
import { roles } from "../src/roles.ts";

// Invented sample data only.
const SITE = "3f6c2a8e-4b1d-4e2f-9a7c-1d2e3f4a5b6c";
const OTHER_SITE = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const row: PersonRow = {
  id: "p-1",
  name: "Ben Okafor",
  email: "ben.okafor@example.test",
  initials: "BO",
  roles: ["Technician", "Team lead"],
  company_role: null,
  access: "invited",
  link: {
    kind: "invite",
    expires_at: "2026-12-10T09:00:00.000Z",
    expired: false,
  },
  locked_until: null,
  you: false,
  may_act: true,
};

const detail: PersonDetail = {
  id: "p-1",
  name: "Ben Okafor",
  email: "ben.okafor@example.test",
  initials: "BO",
  company_role: "Viewer",
  access: "ended",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  sites: [
    {
      id: SITE,
      code: "D02",
      name: "Dallas Plant 02",
      roles: [],
      may_edit: true,
    },
  ],
  ended: { at: "2026-12-03T10:00:00.000Z", by_name: "Dana Reyes" },
  may_end: true,
  may_edit_company_role: true,
  addable_sites: [],
  sign_in_sites: [OTHER_SITE],
};

const request: AddPersonRequest = {
  name: "Ben Okafor",
  email: "Ben.Okafor@Example.test",
  sites: [{ site_id: SITE, roles: ["Technician"] }],
  company_role: null,
};

describe("access state", () => {
  it("ended wins, then invited until a password is set", () => {
    assert.equal(
      personAccess({ access_ended: true, has_password: true }),
      "ended",
    );
    assert.equal(
      personAccess({ access_ended: true, has_password: false }),
      "ended",
    );
    assert.equal(
      personAccess({ access_ended: false, has_password: false }),
      "invited",
    );
    assert.equal(
      personAccess({ access_ended: false, has_password: true }),
      "active",
    );
  });
});

describe("roles on the add form", () => {
  it("offers every built-in role but Requester as a company role, in the spec's order", () => {
    assert.deepEqual(
      COMPANY_ROLES,
      roles.filter((r) => r !== "Requester"),
    );
    assert.equal(COMPANY_ROLES[0], "Viewer");
    assert.equal(COMPANY_ROLES.at(-1), "Admin");
  });

  it("offers Requester only at a site that requires sign-in (#287)", () => {
    assert.deepEqual(rolesOfferedAt([SITE], SITE), roles);
    assert.equal(rolesOfferedAt([SITE], SITE)[0], "Requester");
    assert.deepEqual(rolesOfferedAt([SITE], OTHER_SITE), COMPANY_ROLES);
    assert.deepEqual(rolesOfferedAt([], SITE), COMPANY_ROLES);
    // One they hold stays on offer, so it can be taken away.
    assert.deepEqual(rolesOfferedAt([], SITE, ["Requester"]), roles);
    assert.deepEqual(rolesOfferedAt([], SITE, ["Viewer"]), COMPANY_ROLES);
    // A company-level role already makes them a member here (#287).
    assert.deepEqual(rolesOfferedAt([SITE], SITE, [], "Viewer"), COMPANY_ROLES);
    assert.deepEqual(
      rolesOfferedAt([SITE], SITE, ["Requester"], "Viewer"),
      roles,
    );
  });

  it("names the sites given Requester without sign-in", () => {
    assert.deepEqual(
      requesterWithoutSignIn(
        [
          { site_id: SITE, roles: ["Requester"] },
          { site_id: OTHER_SITE.toUpperCase(), roles: ["Requester", "Viewer"] },
          { site_id: "a", roles: ["Viewer"] },
        ],
        [SITE],
      ),
      [OTHER_SITE],
    );
  });

  it("has the approved one-liner for each role", () => {
    assert.equal(ROLE_SUMMARIES.Admin, "Sets up sites, people and roles");
    assert.equal(
      ROLE_SUMMARIES.Storekeeper,
      "Runs the storeroom: keeps parts in stock and picks kits",
    );
    for (const role of roles) assert.ok(ROLE_SUMMARIES[role].length > 0);
  });
});

describe("link tokens", () => {
  it("are 80 bits as four groups of four Crockford characters", () => {
    const zeros = linkTokenFromBytes(new Uint8Array(LINK_TOKEN_BYTES));
    assert.equal(zeros, "0000-0000-0000-0000");
    const ones = linkTokenFromBytes(new Uint8Array(LINK_TOKEN_BYTES).fill(255));
    assert.equal(ones, "ZZZZ-ZZZZ-ZZZZ-ZZZZ");
    const token = linkTokenFromBytes(
      Uint8Array.from([
        0x3d, 0xc8, 0xa7, 0x4e, 0xa9, 0x08, 0x9b, 0x0e, 0xbf, 0xea,
      ]),
    );
    assert.match(token, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    assert.equal(parseLinkToken(token), token);
    assert.throws(() => linkTokenFromBytes(new Uint8Array(9)));
  });

  it("read leniently: any case, dashes or spaces, and I, L, O as 1, 1, 0", () => {
    const token = "7Q4M-XK2P-91RD-3FZA";
    for (const typed of [
      "7q4m-xk2p-91rd-3fza",
      "7Q4MXK2P91RD3FZA",
      " 7Q4M XK2P 91RD 3FZA ",
      "7Q4M-XK2P-9IRD-3FZA",
      "7Q4M-XK2P-9lRD-3FZA",
    ])
      assert.equal(parseLinkToken(typed), token, typed);
    assert.equal(parseLinkToken("0000-0000-0000-000O"), "0000-0000-0000-0000");
  });

  it("refuse anything that can't be a token", () => {
    for (const typed of [
      "",
      "7Q4M-XK2P-91RD-3FZ",
      "7Q4M-XK2P-91RD-3FZAB",
      "7Q4M-XK2P-91RD-3FZU",
      "7Q4M_XK2P_91RD_3FZA",
      "x".repeat(10_000),
    ])
      assert.equal(parseLinkToken(typed), null, typed);
  });
});

describe("add a person: the request", () => {
  it("reads a good body, site ids in lower case", () => {
    assert.deepEqual(
      parseAddPersonRequest({
        ...request,
        sites: [{ site_id: SITE.toUpperCase(), roles: ["Technician"] }],
      }),
      request,
    );
    assert.deepEqual(
      parseAddPersonRequest({ ...request, sites: [], company_role: "Manager" }),
      { ...request, sites: [], company_role: "Manager" },
    );
  });

  it("answers bad_request for a body off its shape", () => {
    for (const body of [
      undefined,
      [],
      { ...request, sites: undefined },
      { ...request, name: 7 },
      { ...request, email: "a\0@example.test" },
      { ...request, company_role: undefined },
      { ...request, company_role: 3 },
      { ...request, sites: [{ site_id: "D02", roles: [] }] },
      { ...request, sites: [{ site_id: SITE, roles: "Technician" }] },
      { ...request, sites: [{ site_id: SITE, roles: [1] }] },
    ])
      assert.deepEqual(
        parseAddPersonRequest(body),
        { error: "bad_request" },
        JSON.stringify(body),
      );
  });

  it("calls a role that isn't built in invalid", () => {
    const invalid = { error: "invalid", field: "roles", problem: "bad_role" };
    assert.deepEqual(
      parseAddPersonRequest({
        ...request,
        sites: [{ site_id: SITE, roles: ["Chief"] }],
      }),
      invalid,
    );
    assert.deepEqual(
      parseAddPersonRequest({ ...request, company_role: "Chief" }),
      invalid,
    );
  });

  it("names the first problem in form order", () => {
    const cases: Array<[Partial<AddPersonRequest>, string, string]> = [
      [{ name: " " }, "name", "blank"],
      [{ name: "x".repeat(201) }, "name", "too_long"],
      [{ name: " ", email: "" }, "name", "blank"],
      [{ email: " " }, "email", "blank"],
      [{ email: "ben at example" }, "email", "bad_email"],
      [{ sites: [] }, "roles", "no_role"],
      [{ sites: [{ site_id: SITE, roles: [] }] }, "roles", "no_role"],
      [
        { sites: [{ site_id: OTHER_SITE, roles: ["Requester"] }] },
        "roles",
        "requester_no_sign_in",
      ],
      [{ sites: [], company_role: "Requester" }, "roles", "bad_role"],
      [
        {
          sites: [
            { site_id: SITE, roles: ["Viewer"] },
            { site_id: SITE.toUpperCase(), roles: ["Planner"] },
          ],
        },
        "sites",
        "duplicate_site",
      ],
    ];
    for (const [change, field, problem] of cases)
      assert.deepEqual(
        addPersonProblem({ ...request, ...change }, [SITE]),
        { field, problem },
        JSON.stringify(change),
      );
    assert.equal(addPersonProblem(request, []), null);
    assert.equal(
      addPersonProblem({ ...request, sites: [], company_role: "Admin" }, []),
      null,
    );
    assert.equal(
      addPersonProblem(
        {
          ...request,
          sites: [
            { site_id: SITE, roles: ["Viewer"] },
            { site_id: OTHER_SITE, roles: [] },
          ],
        },
        [],
      ),
      null,
    );
  });
});

describe("people answers", () => {
  it("reads the list, a person and a new link", () => {
    const view = {
      people: [row],
      may_give_company_role: false,
      sign_in_sites: [SITE],
    };
    assert.deepEqual(parsePeopleView(JSON.parse(JSON.stringify(view))), view);
    assert.deepEqual(
      parsePersonDetail(JSON.parse(JSON.stringify(detail))),
      detail,
    );
    const added = {
      person: { ...detail, ended: null, access: "invited" },
      link: {
        kind: "invite",
        token: "7Q4M-XK2P-91RD-3FZA",
        expires_at: "2026-12-10T09:00:00.000Z",
      },
      emailing: { to: "ada@example.com" },
    };
    assert.deepEqual(parsePersonWithLink(added), added);
    // Not emailed, or a server from before #413: copy the link.
    assert.equal(
      parsePersonWithLink({ ...added, emailing: null }).emailing,
      null,
    );
    const { emailing: _, ...older } = added;
    assert.equal(parsePersonWithLink(older).emailing, null);
    assert.throws(
      () => parsePersonWithLink({ ...added, emailing: { to: 7 } }),
      SessionViewError,
    );
  });

  it("throws SessionViewError on a broken answer", () => {
    assert.throws(
      () => parsePeopleView({ people: [{ ...row, access: "gone" }] }),
      SessionViewError,
    );
    assert.throws(
      () => parsePersonDetail({ ...detail, sites: [{ id: SITE }] }),
      SessionViewError,
    );
    assert.throws(
      () => parsePeopleView({ people: [{ ...row, roles: ["Chief"] }] }),
      SessionViewError,
    );
  });

  it("reads a link's state, telling nothing for a used or unknown one", () => {
    const ok = {
      state: "ok",
      kind: "invite",
      organisation: { name: "Northfield Foods" },
      person: { name: "Ben Okafor", email: "ben.okafor@example.test" },
      added_by: "Ada Admin",
      first_site: { name: "Dallas Plant 02", roles: ["Technician"] },
    };
    assert.deepEqual(parseLinkInfo(ok), ok);
    const bare = { ...ok, added_by: null, first_site: null };
    assert.deepEqual(parseLinkInfo(bare), bare);
    assert.throws(
      () =>
        parseLinkInfo({ ...ok, first_site: { name: "D02", roles: ["Chief"] } }),
      SessionViewError,
    );
    const expired = {
      state: "expired",
      kind: "reset",
      organisation: { name: "Northfield Foods" },
    };
    assert.deepEqual(parseLinkInfo(expired), expired);
    assert.deepEqual(parseLinkInfo({ state: "used_or_unknown" }), {
      state: "used_or_unknown",
    });
    assert.throws(
      () => parseLinkInfo({ ...ok, state: "maybe" }),
      SessionViewError,
    );
  });

  it("reads people and link errors, and nothing else", () => {
    assert.deepEqual(parsePeopleError({ error: "not_allowed" }), {
      error: "not_allowed",
    });
    assert.deepEqual(
      parsePeopleError({
        error: "invalid",
        field: "email",
        problem: "bad_email",
      }),
      { error: "invalid", field: "email", problem: "bad_email" },
    );
    assert.deepEqual(parsePeopleError({ error: "email_taken" }), {
      error: "email_taken",
    });
    const person = {
      id: "p-1",
      name: "Ben Okafor",
      access: "ended",
      ended_at: "2026-12-03T10:00:00.000Z",
      company_role: null,
      sites: [
        {
          id: SITE,
          code: "D02",
          name: "Dallas Plant 02",
          roles: ["Technician"],
          may_edit: true,
        },
      ],
    };
    assert.deepEqual(parsePeopleError({ error: "email_taken", person }), {
      error: "email_taken",
      person,
    });
    assert.equal(parsePeopleError({ error: "invalid", field: "age" }), null);
    assert.equal(parsePeopleError({ error: "teapot" }), null);
    assert.deepEqual(parseLinkError({ error: "expired" }), {
      error: "expired",
    });
    assert.deepEqual(
      parseLinkError({
        error: "invalid",
        field: "password",
        problem: "password_leaked",
      }),
      { error: "invalid", field: "password", problem: "password_leaked" },
    );
    assert.deepEqual(
      parseLinkError({ error: "invalid", field: "name", problem: "blank" }),
      { error: "invalid", field: "name", problem: "blank" },
    );
    assert.equal(parseLinkError({ error: "not_allowed" }), null);
  });
});

describe("the agents that stop with a person (#1008)", () => {
  it("reads their names, and none from a server before #1008", () => {
    const agents = ["Parts Bot", "Shift helper"];
    assert.deepEqual(parsePersonDetail({ ...detail, agents }).agents, agents);
    assert.equal(parsePersonDetail(detail).agents, undefined);
    assert.throws(
      () => parsePersonDetail({ ...detail, agents: [3] }),
      SessionViewError,
    );
  });
});

describe("a locked sign-in (#191)", () => {
  const until = "2026-12-03T15:42:00.000Z";

  it("reads locked_until, and an answer from before #191 as not locked", () => {
    assert.equal(
      parsePersonRow({ ...row, locked_until: until }).locked_until,
      until,
    );
    const { locked_until: _, ...old } = detail;
    assert.equal(parsePersonDetail(old).locked_until, null);
    assert.throws(
      () => parsePersonRow({ ...row, locked_until: 42 }),
      SessionViewError,
    );
  });

  it("counts as locked only until its time", () => {
    const locked = { locked_until: until };
    assert.equal(
      signInLockedUntil(locked, new Date("2026-12-03T15:41:59Z")),
      until,
    );
    assert.equal(signInLockedUntil(locked, new Date(until)), null);
    assert.equal(signInLockedUntil(row, new Date(0)), null);
  });

  it("brings the changed person's row up to date and leaves the rest", () => {
    const other = { ...row, id: "p-2", locked_until: until };
    const view = {
      people: [{ ...row, locked_until: until }, other],
      may_give_company_role: false,
      sign_in_sites: [],
    };
    const next = withPerson(view, { ...detail, id: row.id, access: "active" });
    assert.deepEqual(next.people[0], {
      ...row,
      company_role: "Viewer",
      access: "active",
      link: null,
      locked_until: null,
    });
    assert.equal(next.people[1], other);
  });
});

describe("a role change (#67)", () => {
  it("reads a company role, and none to take it away", () => {
    assert.deepEqual(
      parseRoleChange({ scope: "company", role: "Manager", from: null }),
      { scope: "company", role: "Manager", from: null },
    );
    assert.deepEqual(
      parseRoleChange({ scope: "company", role: null, from: "Admin" }),
      { scope: "company", role: null, from: "Admin" },
    );
  });

  it("reads a site's roles once each in the spec's order, and [] takes the site away", () => {
    assert.deepEqual(
      parseRoleChange({
        scope: "site",
        site_id: SITE.toUpperCase(),
        roles: ["Storekeeper", "Planner", "Planner"],
        from: [],
      }),
      {
        scope: "site",
        site_id: SITE,
        roles: ["Planner", "Storekeeper"],
        from: [],
      },
    );
    assert.deepEqual(
      parseRoleChange({
        scope: "site",
        site_id: SITE,
        roles: [],
        from: ["Viewer"],
      }),
      { scope: "site", site_id: SITE, roles: [], from: ["Viewer"] },
    );
  });

  it("leaves Requester at a site to the server, which reads the site's sign-in switch (#287)", () => {
    assert.deepEqual(
      parseRoleChange({
        scope: "site",
        site_id: SITE,
        roles: ["Requester"],
        from: ["Viewer"],
      }),
      { scope: "site", site_id: SITE, roles: ["Requester"], from: ["Viewer"] },
    );
  });

  it("refuses Requester with another role at the same site (#287)", () => {
    assert.deepEqual(
      parseRoleChange({
        scope: "site",
        site_id: SITE,
        roles: ["Viewer", "Requester"],
        from: [],
      }),
      { error: "invalid", field: "roles", problem: "requester_alone" },
    );
    assert.deepEqual(
      addPersonProblem(
        {
          ...request,
          sites: [{ site_id: SITE, roles: ["Requester", "Viewer"] }],
        },
        [SITE],
      ),
      { field: "roles", problem: "requester_alone" },
    );
    assert.deepEqual(
      addPersonProblem(
        {
          ...request,
          company_role: "Viewer",
          sites: [{ site_id: SITE, roles: ["Requester"] }],
        },
        [SITE],
      ),
      { field: "roles", problem: "requester_company_role" },
    );
  });

  it("keeps Requester alone when a site's roles are tapped (#287)", () => {
    assert.deepEqual(toggleSiteRole(["Viewer", "Technician"], "Requester"), [
      "Requester",
    ]);
    assert.deepEqual(toggleSiteRole(["Requester"], "Technician"), [
      "Technician",
    ]);
    assert.deepEqual(toggleSiteRole(["Technician"], "Viewer"), [
      "Viewer",
      "Technician",
    ]);
    assert.deepEqual(toggleSiteRole(["Requester"], "Requester"), []);
    assert.equal(requesterCombined(["Requester", "Viewer"]), true);
    assert.equal(requesterCombined(["Requester"]), false);
  });

  it("says when a pick cleared roles at the site (#287)", () => {
    assert.equal(
      roleToggleNotice(["Viewer", "Technician"], "Requester"),
      "others_cleared",
    );
    assert.equal(
      roleToggleNotice(["Requester"], "Technician"),
      "requester_cleared",
    );
    assert.equal(roleToggleNotice([], "Requester"), null);
    assert.equal(roleToggleNotice(["Technician"], "Viewer"), null);
    assert.equal(roleToggleNotice(["Requester"], "Requester"), null);
    assert.equal(roleToggleNotice(["Viewer"], "Viewer"), null);
  });

  it("never holds Requester at a site with a company-level role (#287)", () => {
    const site = (roles: PersonDetail["sites"][number]["roles"]) => ({
      id: SITE,
      name: "Dallas Plant 02",
      code: "D02",
      roles,
      may_edit: true,
    });
    const requester = { company_role: null, sites: [site(["Requester"])] };
    const company = { company_role: "Viewer" as const, sites: [] };
    assert.deepEqual(
      requesterSites(requester).map((s) => s.code),
      ["D02"],
    );
    assert.deepEqual(requesterSites(company), []);
    const two = {
      company_role: null,
      sites: [
        site(["Requester"]),
        { ...site(["Technician"]), id: OTHER_SITE, code: "D03" },
        { ...site(["Requester"]), id: "s3", code: "D04" },
      ],
    };
    assert.deepEqual(
      requesterSites(two).map((s) => s.code),
      ["D02", "D04"],
    );
    assert.equal(
      roleEditProblem(requester, {
        scope: "company",
        role: "Viewer",
        from: null,
      }),
      "company_role_requester",
    );
    assert.equal(
      roleEditProblem(requester, { scope: "company", role: null, from: null }),
      null,
    );
    const give = {
      scope: "site",
      site_id: SITE,
      roles: ["Requester"],
      from: [],
    } as const;
    assert.equal(
      roleEditProblem(company, { ...give, roles: ["Requester"], from: [] }),
      "requester_company_role",
    );
    assert.equal(
      roleEditProblem(requester, { ...give, roles: ["Requester"], from: [] }),
      null,
    );
    assert.equal(
      roleEditProblem(company, {
        ...give,
        roles: ["Requester"],
        from: ["Requester"],
      }),
      null,
    );
  });

  it("refuses a company-level Requester and unknown roles as invalid, and off-shape bodies", () => {
    const badRole = { error: "invalid", field: "roles", problem: "bad_role" };
    assert.deepEqual(
      parseRoleChange({ scope: "company", role: "Requester", from: null }),
      badRole,
    );
    assert.deepEqual(
      parseRoleChange({
        scope: "site",
        site_id: SITE,
        roles: ["Owner"],
        from: [],
      }),
      badRole,
    );
    for (const body of [
      null,
      { scope: "company", role: "Admin" },
      { scope: "site", site_id: "D02", roles: [], from: [] },
      { scope: "site", site_id: SITE, roles: "Admin", from: [] },
      { scope: "site", site_id: SITE, roles: [], from: [], person_id: SITE },
      { scope: "everywhere", role: "Admin", from: null },
    ])
      assert.deepEqual(parseRoleChange(body), { error: "bad_request" });
  });

  it("compares role lists as sets", () => {
    assert.equal(sameRoles(["Planner", "Viewer"], ["Viewer", "Planner"]), true);
    assert.equal(sameRoles(["Planner"], ["Planner", "Viewer"]), false);
    assert.deepEqual(inRoleOrder(["Admin", "Viewer", "Admin"]), [
      "Viewer",
      "Admin",
    ]);
  });

  it("reads the answer, and a person now out of sight as null", () => {
    assert.deepEqual(
      parseRoleChangeAnswer(JSON.parse(JSON.stringify({ person: detail }))),
      { person: detail },
    );
    assert.deepEqual(parseRoleChangeAnswer({ person: null }), {
      person: null,
    });
    assert.deepEqual(parsePeopleError({ error: "roles_changed" }), {
      error: "roles_changed",
    });
    assert.deepEqual(parsePeopleError({ error: "last_admin" }), {
      error: "last_admin",
    });
  });

  it("reads a person page from before #67 as not editable", () => {
    const old = JSON.parse(JSON.stringify(detail));
    delete old.may_edit_company_role;
    delete old.addable_sites;
    delete old.sign_in_sites;
    delete old.sites[0].may_edit;
    const read = parsePersonDetail(old);
    assert.equal(read.may_edit_company_role, false);
    assert.deepEqual(read.addable_sites, []);
    assert.deepEqual(read.sign_in_sites, []);
    assert.equal(read.sites[0]?.may_edit, false);
  });
});
