import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseAuthError,
  parsePhoneSignIn,
  parseSessionView,
  passwordProblem,
  type SessionView,
  SessionViewError,
  sessionFromView,
  setupProblem,
} from "../src/auth.ts";
import { currentRole, currentSite } from "../src/sample-session.ts";

const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "metric" },
  company_role: null,
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Technician", "Supervisor"],
    },
    {
      id: "s-2",
      code: "T01",
      name: "Tulsa Plant 01",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Viewer"],
    },
  ],
};

const form = {
  organisation: { name: "Northfield Foods", units: "us" as const },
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

  it("refuses a view whose site has no currency", () => {
    const [d02] = view.sites;
    assert.throws(
      () => parseSessionView({ ...view, sites: [{ ...d02, currency: 840 }] }),
      SessionViewError,
    );
  });

  it("carries the company-level role to the shells' session", () => {
    assert.equal(
      sessionFromView({ ...view, company_role: "Admin" })?.companyRole,
      "Admin",
    );
  });

  it("opens a guest's one site with no roles, and their end date (#176)", () => {
    const guest = sessionFromView({
      ...view,
      sites: view.sites.map((s) => ({ ...s, roles: [] })),
      guest: { site_id: "s-2", ends_on: "2026-12-31" },
    });
    assert.deepEqual(
      guest && [
        guest.sites.map((s) => s.id),
        guest.currentSiteCode,
        guest.guest,
      ],
      [["s-2"], "T01", { ends_on: "2026-12-31" }],
    );
    assert.deepEqual(guest?.rolesAt, { T01: [] });
    assert.equal(sessionFromView(view)?.guest, undefined);
  });

  it("refuses a view with units other than US or metric", () => {
    for (const units of ["imperial", undefined])
      assert.throws(
        () =>
          parseSessionView({
            ...view,
            organisation: { ...view.organisation, units },
          }),
        SessionViewError,
      );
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
    assert.ok(session);
    assert.equal(session.person.initials, "DR");
    assert.deepEqual(currentSite(session), {
      id: "s-2",
      code: "T01",
      name: "Tulsa Plant 01",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(session.companyRole, null);
    assert.equal(currentRole(session), "Viewer");
    assert.equal(sessionFromView(view, "GONE")?.currentSiteCode, "D02");
  });

  it("shows the person's strongest-listed role at a site", () => {
    const session = sessionFromView(view);
    assert.ok(session);
    assert.equal(currentRole(session), "Supervisor");
  });

  it("a person with no site has no shell session yet (#65, #66)", () => {
    assert.equal(sessionFromView({ ...view, sites: [] }), null);
  });

  it("a person with no role at any of their sites has no shell session", () => {
    const sites = view.sites.map((s) => ({ ...s, roles: [] }));
    assert.equal(sessionFromView({ ...view, sites }), null);
  });

  it("leaves out a site where the person holds no role, remembered or not", () => {
    const [d02, t01] = view.sites;
    assert.ok(d02 && t01);
    const session = sessionFromView(
      { ...view, sites: [{ ...d02, roles: [] }, t01] },
      "D02",
    );
    assert.deepEqual(
      session?.sites.map((s) => s.code),
      ["T01"],
    );
    assert.equal(session?.currentSiteCode, "T01");
  });
});

describe("first-run form", () => {
  it("accepts a good form, with case and spaces normalised later", () => {
    assert.equal(setupProblem(form), null);
  });

  it("names the first problem in step order", () => {
    const cases: Array<[typeof form, string, string]> = [
      [
        { ...form, organisation: { ...form.organisation, name: "  " } },
        "organisation.name",
        "blank",
      ],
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
      [{ ...form, site: { ...form.site, name: " " } }, "site.name", "blank"],
      [
        { ...form, site: { ...form.site, time_zone: "" } },
        "site.time_zone",
        "blank",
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

  it("counts a password's characters after NFKC, not its UTF-16 units", () => {
    const sixEmoji = "\u{1f332}\u{1f343}\u{1f6b2}\u{1f327}\u{1f526}\u{1f319}";
    const tooShort = [
      sixEmoji,
      "e\u{301}a\u{301}i\u{301}o\u{301}u\u{301}y\u{301}",
      "a\u{302}\u{323}".repeat(4),
    ];
    for (const password of tooShort)
      assert.equal(passwordProblem(password), "password_too_short", password);
    assert.equal(passwordProblem(sixEmoji.repeat(2)), null);
    assert.equal(passwordProblem("\u{fb03}".repeat(4)), null);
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
