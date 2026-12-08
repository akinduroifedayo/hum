import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Session, SiteDetails } from "@hum/session";
import { DEFAULT_SITE_MEDIA, DEFAULT_SITE_REQUESTS } from "@hum/session";
import {
  filterSites,
  managesSites,
  openSiteForm,
  type SiteFormEvent,
  type SiteFormState,
  type SitesList,
  saveStarted,
  shownRole,
  showsNewSite,
  siteFormReducer,
  siteRequest,
  siteSubtitle,
  siteTag,
  stepRow,
  switcherHeading,
} from "../src/sites-model.ts";

const site = (id: string, code: string, name: string) => ({
  id,
  code,
  name,
  time_zone: "America/Chicago",
  currency: "USD",
});

const session: Session = {
  person: { name: "Dana Reyes", initials: "DR" },
  sites: [
    site("s1", "D02", "Dallas Plant 02"),
    site("s2", "M04", "Monterrey Assembly Plant 4 — North Extension"),
    site("s3", "T01", "Tulsa Plant 01"),
  ],
  rolesAt: { D02: ["Admin"], M04: ["Technician", "Admin"], T01: ["Admin"] },
  currentSiteCode: "D02",
  companyRole: "Admin",
};

const tulsa: SiteDetails = {
  ...site("s3", "T01", "Tulsa Plant 01"),
  people: 1,
  created_at: "2026-12-03T05:30:00.000Z",
  created_by: "Dana Reyes",
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 0,
};

describe("who manages sites", () => {
  it("is a company Admin or an Admin at any of their sites", () => {
    assert.equal(managesSites(session), true);
    assert.equal(
      managesSites({
        ...session,
        companyRole: null,
        rolesAt: { D02: ["Technician"], T01: ["Viewer", "Admin"] },
      }),
      true,
    );
    assert.equal(
      managesSites({
        ...session,
        companyRole: null,
        rolesAt: { D02: ["Technician"], M04: ["Planner", "Viewer"] },
      }),
      false,
    );
  });
});

describe("the site switcher", () => {
  it("finds sites by code or name, in any case", () => {
    const codes = (q: string) =>
      filterSites(session.sites, q).map((s) => s.code);
    assert.deepEqual(codes(""), ["D02", "M04", "T01"]);
    assert.deepEqual(codes("  t01 "), ["T01"]);
    assert.deepEqual(codes("plant"), ["D02", "M04", "T01"]);
    assert.deepEqual(codes("north ext"), ["M04"]);
    assert.deepEqual(codes("calgary"), []);
  });

  it("moves through the rows with the arrow keys, wrapping round", () => {
    assert.equal(stepRow(0, 3, 1), 1);
    assert.equal(stepRow(2, 3, 1), 0);
    assert.equal(stepRow(0, 3, -1), 2);
    assert.equal(stepRow(0, 0, 1), 0);
  });

  it("heads the list with the organisation for a company Admin, else the person's own sites", () => {
    assert.equal(
      switcherHeading(session, "Northfield Foods"),
      "Northfield Foods · 3 sites",
    );
    assert.equal(
      switcherHeading({ ...session, companyRole: null }, "Northfield Foods"),
      "Your sites · 3",
    );
  });
});

describe("the Sites list", () => {
  const lateEvening = new Date("2026-12-03T05:45:00.000Z");
  const nextMorning = new Date("2026-12-03T15:00:00.000Z");

  it("tags the current site, and a site created today in its own time zone", () => {
    assert.equal(siteTag(tulsa, "s3", nextMorning), "current");
    assert.equal(siteTag(tulsa, "s1", lateEvening), "created_today");
    assert.equal(
      siteTag(
        { ...tulsa, created_at: "2026-12-01T18:00:00.000Z" },
        "s1",
        nextMorning,
      ),
      null,
    );
  });

  it("days follow the site's time zone, not the viewer's", () => {
    const berlin = { ...tulsa, time_zone: "Europe/Berlin" };
    assert.equal(siteTag(berlin, "s1", nextMorning), "created_today");
    assert.equal(siteTag(tulsa, "s1", nextMorning), null);
  });

  it("says who created a site and when, or that it is the current site", () => {
    assert.equal(siteSubtitle(tulsa, "s3", nextMorning), "Current site");
    assert.equal(
      siteSubtitle(tulsa, "s1", lateEvening),
      "Created today by Dana Reyes",
    );
    assert.equal(
      siteSubtitle({ ...tulsa, created_by: null }, "s1", nextMorning),
      "Created 2 Dec 2026",
    );
  });

  it("shows New site to a company-level Admin while the list loads, then as the server says", () => {
    const loading = { kind: "loading" } as const;
    assert.equal(showsNewSite(session, loading), true);
    assert.equal(
      showsNewSite({ ...session, companyRole: null }, loading),
      false,
    );
    const loaded = (may_create: boolean): SitesList => ({
      kind: "loaded",
      view: { sites: [tulsa], may_create },
    });
    assert.equal(showsNewSite(session, loaded(false)), false);
    assert.equal(
      showsNewSite({ ...session, companyRole: null }, loaded(true)),
      true,
    );
    assert.equal(
      showsNewSite(session, {
        kind: "failed",
        failure: { error: "no_connection" },
      }),
      false,
    );
  });

  it("shows the role the shell shows at that site", () => {
    assert.equal(shownRole(tulsa, session), "Admin");
    assert.equal(
      shownRole({ ...tulsa, code: "Z09", roles: ["Viewer"] }, session),
      "Viewer",
    );
  });
});

describe("the site form", () => {
  const defaults = { timeZone: "America/Chicago", currency: "USD" };
  const run = (state: SiteFormState, ...events: SiteFormEvent[]) =>
    events.reduce(siteFormReducer, state);
  const type = (
    field: "name" | "code" | "time_zone" | "currency",
    value: string,
  ): SiteFormEvent => ({ type: "edited", field, value });
  const newForm = () => openSiteForm({ kind: "new" }, defaults);
  const filled = () =>
    run(newForm(), type("name", " Baton Rouge Terminal "), type("code", "b01"));

  it("starts a new site from the browser's zone and currency", () => {
    assert.deepEqual(newForm().values, {
      name: "",
      code: "",
      time_zone: "America/Chicago",
      currency: "USD",
    });
  });

  it("starts an edit from the site", () => {
    const form = openSiteForm({ kind: "edit", site: tulsa }, defaults);
    assert.equal(form.values.name, "Tulsa Plant 01");
    assert.equal(form.values.code, "T01");
  });

  it("shows the first problem under its field and sends nothing", () => {
    const state = run(newForm(), type("name", "Baton Rouge Terminal"), {
      type: "submitted",
      online: true,
    });
    assert.deepEqual(state.status, {
      kind: "editing",
      problem: { field: "code", problem: "blank" },
      note: null,
    });
  });

  it("clears the problem on the next edit", () => {
    const state = run(
      newForm(),
      { type: "submitted", online: true },
      type("name", "B"),
    );
    assert.deepEqual(state.status, {
      kind: "editing",
      problem: null,
      note: null,
    });
  });

  it("sends every field for a new site, stored the way the server keeps them", () => {
    const state = run(filled(), { type: "submitted", online: true });
    assert.equal(state.status.kind, "saving");
    assert.deepEqual(siteRequest(state), {
      name: "Baton Rouge Terminal",
      code: "B01",
      time_zone: "America/Chicago",
      currency: "USD",
    });
  });

  it("sends only what changed for an edit, and closes with nothing changed", () => {
    const form = openSiteForm({ kind: "edit", site: tulsa }, defaults);
    assert.deepEqual(siteRequest(run(form, type("currency", "mxn"))), {
      currency: "MXN",
    });
    assert.deepEqual(run(form, { type: "submitted", online: true }).status, {
      kind: "saved",
      site: null,
    });
  });

  it("doesn't send while offline", () => {
    const state = run(filled(), { type: "submitted", online: false });
    assert.deepEqual(state.status, {
      kind: "editing",
      problem: null,
      note: "no_connection",
    });
  });

  it("ignores edits and a second save while one is out", () => {
    const saving = run(filled(), { type: "submitted", online: true });
    assert.equal(run(saving, type("name", "X")), saving);
    assert.equal(run(saving, { type: "submitted", online: true }), saving);
  });

  it("starts one save, however many times Save is pressed", () => {
    const form = filled();
    const saving = run(form, { type: "submitted", online: true });
    assert.equal(saveStarted(form, saving), true);
    assert.equal(
      saveStarted(saving, run(saving, { type: "submitted", online: true })),
      false,
    );
  });

  it("drops the no connection note when the connection returns, keeping the edits", () => {
    const offline = run(filled(), { type: "submitted", online: false });
    const back = run(offline, { type: "reconnected" });
    assert.deepEqual(back.status, {
      kind: "editing",
      problem: null,
      note: null,
    });
    assert.deepEqual(back.values, offline.values);
    assert.equal(
      run(back, { type: "submitted", online: true }).status.kind,
      "saving",
    );
  });

  it("drops the note from a save that couldn't reach the server once the connection returns", () => {
    const answered = run(
      filled(),
      { type: "submitted", online: true },
      {
        type: "answered",
        result: { ok: false, error: { error: "no_connection" } },
      },
    );
    assert.deepEqual(run(answered, { type: "reconnected" }).status, {
      kind: "editing",
      problem: null,
      note: null,
    });
  });

  it("keeps a field problem and a server error note when the connection returns", () => {
    const problem = run(newForm(), { type: "submitted", online: true });
    assert.equal(run(problem, { type: "reconnected" }), problem);
    const serverError = run(
      filled(),
      { type: "submitted", online: true },
      {
        type: "answered",
        result: { ok: false, error: { error: "server_error", status: 500 } },
      },
    );
    assert.equal(run(serverError, { type: "reconnected" }), serverError);
  });

  it("closes with the saved site", () => {
    const state = run(
      filled(),
      { type: "submitted", online: true },
      { type: "answered", result: { ok: true, value: tulsa } },
    );
    assert.deepEqual(state.status, { kind: "saved", site: tulsa });
  });

  it("puts a taken code under the short code, naming the site that has it", () => {
    const state = run(
      filled(),
      { type: "submitted", online: true },
      {
        type: "answered",
        result: {
          ok: false,
          error: { error: "code_taken", taken_by: "Tulsa Plant 01" },
        },
      },
    );
    assert.deepEqual(state.status, {
      kind: "editing",
      problem: { field: "code", taken: { code: "B01", by: "Tulsa Plant 01" } },
      note: null,
    });
  });

  it("puts the server's field problem under its field", () => {
    const state = run(
      filled(),
      { type: "submitted", online: true },
      {
        type: "answered",
        result: {
          ok: false,
          error: {
            error: "invalid",
            field: "time_zone",
            problem: "bad_time_zone",
          },
        },
      },
    );
    assert.deepEqual(state.status, {
      kind: "editing",
      problem: { field: "time_zone", problem: "bad_time_zone" },
      note: null,
    });
  });

  it("is refused when the person's roles no longer allow it", () => {
    for (const error of ["not_allowed", "not_found"] as const) {
      const state = run(
        filled(),
        { type: "submitted", online: true },
        { type: "answered", result: { ok: false, error: { error } } },
      );
      assert.deepEqual(state.status, { kind: "refused", reason: error });
    }
  });

  it("signs out when the session is gone", () => {
    const state = run(
      filled(),
      { type: "submitted", online: true },
      {
        type: "answered",
        result: { ok: false, error: { error: "session_ended" } },
      },
    );
    assert.deepEqual(state.status, {
      kind: "signed_out",
      reason: "session_ended",
    });
  });

  it("keeps the edits with a note when the save can't reach the server", () => {
    for (const [error, note] of [
      [{ error: "no_connection" }, "no_connection"],
      [{ error: "server_error", status: 500 }, "server_error"],
    ] as const) {
      const state = run(
        filled(),
        { type: "submitted", online: true },
        { type: "answered", result: { ok: false, error } },
      );
      assert.deepEqual(state.status, { kind: "editing", problem: null, note });
      assert.equal(state.values.name, " Baton Rouge Terminal ");
    }
  });
});
