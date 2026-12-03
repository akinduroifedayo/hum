import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseAuthError,
  parsePhoneSignIn,
  parseSessionView,
  type SessionView,
  SessionViewError,
  sessionFromView,
  setupProblem,
} from "../src/auth.ts";
import { currentRole, currentSite } from "../src/sample-session.ts";

const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods" },
  company_role: null,
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      roles: ["Technician", "Supervisor"],
    },
    {
      id: "s-2",
      code: "T01",
      name: "Tulsa Plant 01",
      time_zone: "America/Chicago",
      roles: ["Viewer"],
    },
  ],
};

const form = {
  organisation: { name: "Northfield Foods" },
  admin: {
    name: "Dana Reyes",
    email: "Dana@Example.test ",
    password: "correct horse battery",
  },
  site: {
    name: "Dallas Plant 02",
    code: "d02",
    time_zone: "America/Chicago",
    currency: "usd",
  },
};

describe("session view", () => {
  it("round-trips through JSON", () => {
    assert.deepEqual(parseSessionView(JSON.parse(JSON.stringify(view))), view);
  });

  it("refuses a view with an unknown role or a missing person", () => {
    assert.throws(
      () =>
        parseSessionView({
          ...view,
          sites: [{ ...view.sites[0], roles: ["Owner"] }],
        }),
      SessionViewError,
    );
    assert.throws(
      () => parseSessionView({ ...view, person: undefined }),
      SessionViewError,
    );
  });

  it("a phone answer carries a token; without one it is refused", () => {
    assert.equal(parsePhoneSignIn({ ...view, token: "t0k" }).token, "t0k");
    assert.throws(() => parsePhoneSignIn(view), SessionViewError);
  });

  it("builds the shells' session on the remembered site, else the first", () => {
    const session = sessionFromView(view, "T01");
    assert.equal(session.person.initials, "DR");
    assert.deepEqual(currentSite(session), {
      code: "T01",
      name: "Tulsa Plant 01",
    });
    assert.equal(currentRole(session), "Viewer");
    assert.equal(sessionFromView(view, "GONE").currentSiteCode, "D02");
  });

  it("shows the person's strongest-listed role at a site", () => {
    assert.equal(currentRole(sessionFromView(view)), "Supervisor");
  });

  it("a person with no site has no shell session yet (#65, #66)", () => {
    assert.throws(() => sessionFromView({ ...view, sites: [] }));
  });
});

describe("first-run form", () => {
  it("accepts a good form, with case and spaces normalised later", () => {
    assert.equal(setupProblem(form), null);
  });

  it("names the first problem in step order", () => {
    const cases: Array<[typeof form, string, string]> = [
      [{ ...form, organisation: { name: "  " } }, "organisation.name", "blank"],
      [
        { ...form, admin: { ...form.admin, email: "dana" } },
        "admin.email",
        "bad_email",
      ],
      [
        { ...form, admin: { ...form.admin, password: "elevenchars" } },
        "admin.password",
        "password_too_short",
      ],
      [
        { ...form, site: { ...form.site, code: "D 2" } },
        "site.code",
        "bad_code",
      ],
      [
        { ...form, site: { ...form.site, code: "D0234" } },
        "site.code",
        "bad_code",
      ],
      [
        { ...form, site: { ...form.site, currency: "dollars" } },
        "site.currency",
        "bad_currency",
      ],
    ];
    for (const [input, field, problem] of cases)
      assert.deepEqual(setupProblem(input), { field, problem });
  });

  it("twelve characters of any kind are enough (Foundation rule 1)", () => {
    assert.equal(
      setupProblem({
        ...form,
        admin: { ...form.admin, password: "aaaaaaaaaaaa" },
      }),
      null,
    );
  });
});

describe("auth errors", () => {
  it("reads the codes the API answers and nothing else", () => {
    assert.deepEqual(parseAuthError({ error: "paused" }), { error: "paused" });
    assert.deepEqual(
      parseAuthError({
        error: "invalid",
        field: "admin.password",
        problem: "password_leaked",
      }),
      { error: "invalid", field: "admin.password", problem: "password_leaked" },
    );
    assert.equal(parseAuthError({ error: "teapot" }), null);
    assert.equal(parseAuthError("nope"), null);
  });
});
