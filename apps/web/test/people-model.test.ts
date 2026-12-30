import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mayMakeRoleEdit as mayEdit,
  openRoleEdit as openEdit,
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  permissionMatches,
  roleEditChange,
  type TakenPerson,
} from "@hum/session";
import {
  type AddEvent,
  type AddForm,
  abilities,
  addFormReducer,
  addRequest,
  clockTime,
  editAtSite,
  endAccessIntro,
  failureEffect,
  filterPeople,
  filterRoles,
  filtersSet,
  mayManagePeople,
  mayStart,
  NO_FILTER,
  offeredHere,
  onlyYou,
  openAddForm,
  openPersonPage,
  type PersonPage,
  personPageReducer,
  requesterClearedBy,
  rolesSummary,
  rolesThatEnd,
  rowMeta,
  shortDay,
  sitesLeft,
  started,
} from "../src/people-model.ts";

const D02 = "00000000-0000-4000-8000-000000000d02";
const T01 = "00000000-0000-4000-8000-000000000701";

function row(over: Partial<PersonRow>): PersonRow {
  return {
    id: "p",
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
  };
}

const lena = row({ id: "lena" });
const owen = row({
  id: "owen",
  name: "Owen Clarke",
  email: "owen.clarke@northfieldfoods.example",
  roles: ["Technician"],
  access: "invited",
  link: { kind: "invite", expires_at: "2026-11-26T09:12:00Z", expired: true },
});
const ruth = row({
  id: "ruth",
  name: "Ruth Adeyemi",
  email: "ruth@northfieldfoods.example",
  roles: ["Technician"],
  access: "ended",
});
const priya = row({
  id: "priya",
  name: "Priya Natarajan",
  email: "priya@northfieldfoods.example",
  roles: [],
  company_role: "Admin",
  you: true,
});

const lenaPage: PersonDetail = {
  ...lena,
  sites: [
    {
      id: D02,
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Planner", "Storekeeper"],
      may_edit: true,
    },
    {
      id: T01,
      code: "T01",
      name: "Tulsa Plant 01",
      roles: ["Viewer"],
      may_edit: true,
    },
  ],
  ended: null,
  may_end: true,
  may_edit_company_role: true,
  addable_sites: [],
  sign_in_sites: [],
};

const link = {
  kind: "reset",
  token: "7Q4M-XK2P-91RD-3FZA",
  expires_at: "2026-12-04T09:12:00Z",
} as const;

describe("who opens People & roles", () => {
  it("is anyone holding Admin at the site, among other roles", () => {
    assert.equal(mayManagePeople(["Technician", "Admin"]), true);
    assert.equal(mayManagePeople(["Manager", "Supervisor"]), false);
    assert.equal(mayManagePeople([]), false);
  });
});

describe("people list", () => {
  const people = [lena, owen, priya, ruth];

  it("offers Clear filters only when a role or access filter is set (#822)", () => {
    assert.equal(filtersSet(NO_FILTER), false);
    assert.equal(filtersSet({ ...NO_FILTER, query: "lena" }), false);
    assert.equal(filtersSet({ ...NO_FILTER, role: "Planner" }), true);
    assert.equal(filtersSet({ ...NO_FILTER, access: "invited" }), true);
  });

  it("filters by name or email, ignoring case and spaces", () => {
    assert.deepEqual(
      filterPeople(people, { ...NO_FILTER, query: "  OKAFOR " }).map(
        (p) => p.id,
      ),
      ["lena"],
    );
    assert.deepEqual(
      filterPeople(people, { ...NO_FILTER, query: "priya@" }).map((p) => p.id),
      ["priya"],
    );
  });

  it("filters by a role held at the site or company-wide, and by access", () => {
    assert.deepEqual(
      filterPeople(people, { ...NO_FILTER, role: "Technician" }).map(
        (p) => p.id,
      ),
      ["owen", "ruth"],
    );
    assert.deepEqual(
      filterPeople(people, { ...NO_FILTER, role: "Admin" }).map((p) => p.id),
      ["priya"],
    );
    assert.deepEqual(
      filterPeople(people, { ...NO_FILTER, access: "ended" }).map((p) => p.id),
      ["ruth"],
    );
  });

  it("finds contractor guests with the Guests filter, their role text empty (#152)", () => {
    const kai = row({
      id: "kai",
      name: "Kai Brandt",
      roles: [],
      login: "guest",
    });
    assert.deepEqual(
      filterPeople([...people, kai], { ...NO_FILTER, role: "guest" }).map(
        (p) => p.id,
      ),
      ["kai"],
    );
    assert.ok(
      !filterPeople([...people, kai], {
        ...NO_FILTER,
        role: "Technician",
      }).some((p) => p.id === "kai"),
    );
    assert.equal(rowMeta(kai), "");
  });

  it("writes each row's roles, company role and state the way 51-01 shows", () => {
    assert.equal(rowMeta(lena), "Planner · Storekeeper");
    assert.equal(rowMeta(priya), "Admin · Every site");
    assert.equal(
      rowMeta({ ...priya, roles: ["Admin", "Planner"] }),
      "Planner · Admin · Every site",
    );
    assert.equal(rowMeta(ruth), "Technician · Access ended");
    assert.equal(rowMeta(owen), "Technician · Link expired");
    assert.equal(rowMeta({ ...owen, link: null }), "Technician");
  });

  it("shows the first-admin empty state only when nobody else is here", () => {
    assert.equal(
      onlyYou({
        people: [priya],
        not_invited: [],
      }),
      true,
    );
    assert.equal(
      onlyYou({
        people: [priya, lena],
        not_invited: [],
      }),
      false,
    );
  });
});

describe("Requester in the pickers (#287)", () => {
  it("filters the list by Requester only once someone holds it", () => {
    assert.equal(
      filterRoles({ people: [lena, owen] }).includes("Requester"),
      false,
    );
    const rhea = row({ id: "rhea", roles: ["Requester"] });
    assert.equal(filterRoles({ people: [lena, rhea] })[0], "Requester");
  });

  it("keeps only roles a site offers when the site changes", () => {
    assert.deepEqual(offeredHere([D02], D02, ["Requester", "Viewer"]), [
      "Requester",
      "Viewer",
    ]);
    assert.deepEqual(offeredHere([D02], T01, ["Requester", "Viewer"]), [
      "Viewer",
    ]);
    // Never Requester beside a company-level role (#287).
    assert.deepEqual(
      offeredHere([D02], D02, ["Requester", "Viewer"], "Viewer"),
      ["Viewer"],
    );
    assert.deepEqual(
      editAtSite(
        {
          scope: "site",
          site_id: D02,
          roles: ["Requester"],
          from: [],
          adding: true,
        },
        T01,
        [D02],
      ),
      { scope: "site", site_id: T01, roles: [], from: [], adding: true },
    );
  });
});

describe("person page words", () => {
  it("finds a permission by words or group without moving a denial to the allowed list", () => {
    const { may, mayNot } = abilities(["Planner", "Storekeeper"], null);
    const match = (label: string) =>
      permissionMatches("  RETIRE    asset  ", label);
    assert.deepEqual(may.filter(match), []);
    assert.deepEqual(mayNot.filter(match), ["Retire an asset"]);
    assert.equal(permissionMatches("order's", "A work order’s priority"), true);
    assert.equal(permissionMatches("parts move", "Parts", "Move a bin"), true);
    assert.ok(may.every((label) => permissionMatches("", label)));
  });

  it("counts the permission to record downtime without a work order (#1734)", () => {
    const label = "Record downtime without a work order";
    assert.ok(abilities(["Viewer"], null).mayNot.includes(label));
    assert.ok(abilities(["Viewer"], null, true).may.includes(label));
    assert.ok(abilities([], "Manager", true).may.includes(label));
    // A grant left behind does nothing for a Requester.
    assert.ok(abilities(["Requester"], null, true).mayNot.includes(label));
  });

  it("lists what roles combine to allow, in the role table's words", () => {
    const { may, mayNot } = abilities(["Planner", "Storekeeper"], null);
    assert.ok(may.includes("Add and edit assets and locations"));
    assert.ok(may.includes("Settle a conflict on their own edit"));
    assert.ok(mayNot.includes("Retire an asset"));
    assert.ok(
      mayNot.includes("Settle anyone’s conflict; work the review queue"),
    );
    assert.ok(mayNot.includes("Add people and give roles"));
    assert.ok(may.includes("Override a work order’s priority with a reason"));
    assert.ok(
      mayNot.includes("Record an asset stop and restart on assigned work"),
    );
    assert.ok(mayNot.includes("Correct downtime with a reason"));
    assert.ok(may.includes("Lock or unlock the week, with a reason to unlock"));
    assert.ok(mayNot.includes("Set the site’s notification defaults"));
    assert.ok(
      abilities(["Admin"], null).may.includes(
        "Set the site’s notification defaults",
      ),
    );
    assert.ok(![...may, ...mayNot].some((l) => l.includes("document")));
  });

  it("counts a company-level-only row for a company role, never a site role", () => {
    assert.ok(
      abilities(["Manager"], null).mayNot.includes(
        "Create and change asset types",
      ),
    );
    assert.ok(
      abilities([], "Manager").may.includes("Create and change asset types"),
    );
  });

  it("lists the roles that end, site by site", () => {
    assert.deepEqual(rolesThatEnd(lenaPage), [
      "Planner, Storekeeper · Dallas Plant 02",
      "Viewer · Tulsa Plant 01",
    ]);
    assert.deepEqual(
      rolesThatEnd({ ...lenaPage, sites: [], company_role: "Manager" }),
      ["Manager · Every site"],
    );
  });

  it("sums up a new person's roles for the Person added header", () => {
    assert.equal(
      rolesSummary({ sites: lenaPage.sites.slice(0, 1), company_role: null }),
      "Planner, Storekeeper at Dallas Plant 02",
    );
    assert.equal(
      rolesSummary({ sites: [], company_role: "Viewer" }),
      "Viewer at every site",
    );
  });

  it("writes days and times short", () => {
    const now = new Date(2026, 11, 3, 12);
    assert.equal(
      shortDay(new Date(2026, 10, 26, 9).toISOString(), now),
      "Nov 26",
    );
    assert.equal(
      shortDay(new Date(2025, 10, 26, 9).toISOString(), now),
      "Nov 26, 2025",
    );
    assert.equal(clockTime(new Date(2026, 11, 3, 9, 42)), "09:42");
  });
});

describe("failed people calls", () => {
  it("treats a refused call as a role change and an ended session as signed out", () => {
    assert.equal(failureEffect({ error: "not_allowed" }), "refused");
    assert.equal(failureEffect({ error: "session_ended" }), "signed_out");
    assert.equal(failureEffect({ error: "access_ended" }), "stale");
    assert.equal(failureEffect({ error: "no_connection" }), "no_connection");
    assert.equal(
      failureEffect({ error: "server_error", status: 500 }),
      "server_error",
    );
  });
});

describe("person page", () => {
  const ready = personPageReducer(openPersonPage("lena"), {
    type: "loaded",
    result: { ok: true, value: lenaPage },
  });

  it("loads the person, and keeps them when a reload fails", () => {
    assert.equal(ready.kind, "ready");
    const failed = personPageReducer(openPersonPage("lena"), {
      type: "loaded",
      result: { ok: false, error: { error: "no_connection" } },
    });
    assert.deepEqual(failed, {
      kind: "failed",
      id: "lena",
      failure: { error: "no_connection" },
    });
    assert.equal(
      personPageReducer(ready, {
        type: "loaded",
        result: { ok: false, error: { error: "no_connection" } },
      }),
      ready,
    );
  });

  it("opens with a link just issued elsewhere, so it shows once", () => {
    const issued: PersonWithLink = { person: lenaPage, link, emailing: null };
    const page = openPersonPage("lena", issued);
    assert.equal(page.kind === "ready" && page.link, link);
    assert.equal(openPersonPage("owen", issued).kind, "loading");
  });

  it("keeps a read-only person open without actions or a previously issued link", () => {
    const issued = openPersonPage("lena", {
      person: lenaPage,
      link,
      emailing: null,
    });
    const person = { ...lenaPage, may_act: false, may_end: false };
    const page = personPageReducer(issued, {
      type: "loaded",
      result: { ok: true, value: person },
    });
    assert.deepEqual(page, {
      kind: "ready",
      person,
      link: null,
      emailing: null,
      busy: null,
      confirming: false,
      editing: null,
    });
    assert.equal(mayStart(person, "link"), false);
    assert.equal(mayStart(person, "end"), false);
    assert.equal(mayStart({ ...person, access: "ended" }, "restore"), false);
  });

  it("copies a link: one call at a time, then shows the new link", () => {
    const busy = personPageReducer(ready, { type: "started", action: "link" });
    assert.equal(busy.kind === "ready" && busy.busy, "link");
    assert.equal(
      personPageReducer(busy, { type: "started", action: "end" }),
      busy,
    );
    const done = personPageReducer(busy, {
      type: "answered",
      result: { ok: true, value: { person: lenaPage, link, emailing: null } },
    });
    assert.deepEqual(done, {
      kind: "ready",
      person: lenaPage,
      link,
      emailing: null,
      busy: null,
      confirming: false,
      editing: null,
    });
  });

  it("ends access only after the confirm, and never for yourself", () => {
    const confirming = personPageReducer(ready, { type: "confirm_opened" });
    assert.equal(confirming.kind === "ready" && confirming.confirming, true);
    const ended: PersonDetail = {
      ...lenaPage,
      access: "ended",
      ended: { at: "2026-12-03T10:00:00Z", by_name: "Priya Natarajan" },
    };
    const busy = personPageReducer(confirming, {
      type: "started",
      action: "end",
    });
    const done = personPageReducer(busy, {
      type: "answered",
      result: { ok: true, value: ended },
    });
    assert.equal(done.kind === "ready" && done.person.access, "ended");
    assert.equal(done.kind === "ready" && done.confirming, false);

    const self = personPageReducer(openPersonPage("lena"), {
      type: "loaded",
      result: { ok: true, value: { ...lenaPage, you: true, may_end: false } },
    });
    assert.equal(personPageReducer(self, { type: "confirm_opened" }), self);
    assert.equal(
      personPageReducer(self, { type: "started", action: "end" }),
      self,
    );
  });

  it("restores only an ended person, and offers no link to copy for one", () => {
    const ended = personPageReducer(openPersonPage("ruth"), {
      type: "loaded",
      result: {
        ok: true,
        value: {
          ...lenaPage,
          id: "ruth",
          access: "ended",
          ended: { at: "2026-11-14T10:00:00Z", by_name: null },
        },
      },
    });
    assert.equal(
      personPageReducer(ended, { type: "started", action: "link" }),
      ended,
    );
    assert.equal(
      personPageReducer(ready, { type: "started", action: "restore" }),
      ready,
    );
    const restoring = personPageReducer(ended, {
      type: "started",
      action: "restore",
    });
    assert.equal(restoring.kind === "ready" && restoring.busy, "restore");
  });

  it("drops the busy state on a failed action and keeps the person", () => {
    const busy = personPageReducer(ready, { type: "started", action: "link" });
    const page = personPageReducer(busy, {
      type: "answered",
      result: { ok: false, error: { error: "not_allowed" } },
    }) as Extract<PersonPage, { kind: "ready" }>;
    assert.equal(page.busy, null);
    assert.equal(page.person, lenaPage);
  });

  it("unlocks only a locked person it may act on, and keeps a copied link", () => {
    assert.equal(
      personPageReducer(ready, { type: "started", action: "unlock" }),
      ready,
      "not locked",
    );
    const locked = { ...lenaPage, locked_until: "2026-12-03T15:42:00Z" };
    assert.equal(mayStart({ ...locked, may_act: false }, "unlock"), false);
    const withLink = openPersonPage("lena", {
      person: locked,
      link,
      emailing: null,
    });
    const busy = personPageReducer(withLink, {
      type: "started",
      action: "unlock",
    });
    assert.equal(busy.kind === "ready" && busy.busy, "unlock");
    const done = personPageReducer(busy, {
      type: "answered",
      result: { ok: true, value: lenaPage },
    });
    assert.deepEqual(done, {
      kind: "ready",
      person: lenaPage,
      link,
      emailing: null,
      busy: null,
      confirming: false,
      editing: null,
    });
  });
});

describe("add person form", () => {
  const run = (form: AddForm, ...events: AddEvent[]) =>
    events.reduce(addFormReducer, form);
  const filled = run(
    openAddForm(D02),
    { type: "edited", field: "name", value: " Grace Mensah " },
    {
      type: "edited",
      field: "email",
      value: "grace.mensah@northfieldfoods.example",
    },
    { type: "role_toggled", index: 0, role: "Technician" },
  );

  it("starts on the open site with no roles picked", () => {
    assert.deepEqual(openAddForm(D02).values, {
      name: "",
      email: "",
      sites: [{ site_id: D02, roles: [] }],
      companyRole: undefined,
    });
  });

  it("sends trimmed values, sites with roles and the company role", () => {
    const form = run(
      filled,
      { type: "site_added", siteId: T01 },
      { type: "company_opened" },
      { type: "company_picked", role: "Viewer" },
    );
    assert.deepEqual(addRequest(form.values), {
      name: "Grace Mensah",
      email: "grace.mensah@northfieldfoods.example",
      sites: [{ site_id: D02, roles: ["Technician"] }],
      company_role: "Viewer",
    });
    const removed = run(
      form,
      { type: "company_removed" },
      { type: "site_removed", index: 1 },
    );
    assert.equal(removed.values.companyRole, undefined);
    assert.equal(removed.values.sites.length, 1);
    assert.equal(run(form, { type: "site_removed", index: 0 }), form);
  });

  it("toggles a role off again and offers each site once", () => {
    const off = run(filled, {
      type: "role_toggled",
      index: 0,
      role: "Technician",
    });
    assert.deepEqual(off.values.sites[0]?.roles, []);
    const sites = [{ id: D02 }, { id: T01 }];
    assert.deepEqual(sitesLeft(sites, filled.values), [{ id: T01 }]);
    assert.equal(run(filled, { type: "site_added", siteId: D02 }), filled);
  });

  it("offers Requester only at a site that requires sign-in (#287)", () => {
    const form = run(
      openAddForm(D02, [D02]),
      { type: "edited", field: "name", value: "Grace Mensah" },
      {
        type: "edited",
        field: "email",
        value: "grace.mensah@northfieldfoods.example",
      },
      { type: "role_toggled", index: 0, role: "Viewer" },
      { type: "role_toggled", index: 0, role: "Requester" },
    );
    // Requester stands alone at a site: picking it clears Viewer.
    assert.deepEqual(form.values.sites[0]?.roles, ["Requester"]);
    const moved = run(form, { type: "site_picked", index: 0, siteId: T01 });
    assert.deepEqual(moved.values.sites[0], { site_id: T01, roles: [] });
    const sent = run(form, { type: "submitted", online: true });
    assert.equal(sent.status.kind, "adding");
    // A form that lost track of the switch is stopped before it sends.
    const stale = run(
      { ...form, signInSites: [] },
      { type: "submitted", online: true },
    );
    assert.deepEqual(
      stale.status.kind === "editing" ? stale.status.problem : null,
      { field: "roles", problem: "requester_no_sign_in" },
    );
  });

  it("takes Requester away everywhere once a company role is picked (#287)", () => {
    const form = run(
      openAddForm(D02, [D02, T01]),
      { type: "role_toggled", index: 0, role: "Requester" },
      { type: "site_added", siteId: T01 },
      { type: "role_toggled", index: 1, role: "Viewer" },
    );
    assert.deepEqual(requesterClearedBy(form.values), [0]);
    const company = run(
      form,
      { type: "company_opened" },
      { type: "company_picked", role: "Viewer" },
    );
    assert.deepEqual(company.values.sites, [
      { site_id: D02, roles: [] },
      { site_id: T01, roles: ["Viewer"] },
    ]);
    assert.deepEqual(requesterClearedBy(company.values), []);
  });

  it("shows the server's Requester refusal on the roles (#287)", () => {
    const adding = run(filled, { type: "submitted", online: true });
    const refused = run(adding, {
      type: "answered",
      result: {
        ok: false,
        error: {
          error: "invalid",
          field: "roles",
          problem: "requester_no_sign_in",
        },
      },
    });
    assert.deepEqual(
      refused.status.kind === "editing" ? refused.status.problem : null,
      { field: "roles", problem: "requester_no_sign_in" },
    );
  });

  it("checks the form before it sends, in form order", () => {
    const blank = run(openAddForm(D02), { type: "submitted", online: true });
    assert.deepEqual(blank.status, {
      kind: "editing",
      problem: { field: "name", problem: "blank" },
      taken: null,
      note: null,
    });
    const noRole = run(
      filled,
      { type: "role_toggled", index: 0, role: "Technician" },
      { type: "submitted", online: true },
    );
    assert.deepEqual(
      noRole.status.kind === "editing" && noRole.status.problem,
      { field: "roles", problem: "no_role" },
    );
  });

  it("says no connection instead of sending offline", () => {
    const form = run(filled, { type: "submitted", online: false });
    assert.equal(
      form.status.kind === "editing" && form.status.note,
      "no_connection",
    );
  });

  it("adds once, then holds the answer", () => {
    const adding = run(filled, { type: "submitted", online: true });
    assert.equal(started(filled, adding), "add");
    assert.equal(
      started(adding, run(adding, { type: "submitted", online: true })),
      null,
    );
    const answer: PersonWithLink = { person: lenaPage, link, emailing: null };
    const added = run(adding, {
      type: "answered",
      result: { ok: true, value: answer },
    });
    assert.deepEqual(added.status, { kind: "added", answer });
  });

  const ruthTaken: TakenPerson = {
    id: "ruth",
    name: "Ruth Adeyemi",
    access: "ended",
    ended_at: "2026-11-14T10:00:00Z",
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

  it("offers to restore the person who already holds the email", () => {
    const adding = run(filled, { type: "submitted", online: true });
    const taken = run(adding, {
      type: "answered",
      result: { ok: false, error: { error: "email_taken", person: ruthTaken } },
    });
    assert.deepEqual(taken.status.kind === "editing" && taken.status.taken, {
      person: ruthTaken,
    });
    assert.equal(run(taken, { type: "submitted", online: true }), taken);
    const restoring = run(taken, { type: "restore_started", online: true });
    assert.equal(started(taken, restoring), "restore");
    const answer: PersonWithLink = { person: lenaPage, link, emailing: null };
    const restored = run(restoring, {
      type: "restore_answered",
      result: { ok: true, value: answer },
    });
    assert.deepEqual(restored.status, { kind: "restored", answer });
  });

  it("drops the restore offer once the email changes", () => {
    const taken = run(run(filled, { type: "submitted", online: true }), {
      type: "answered",
      result: { ok: false, error: { error: "email_taken", person: ruthTaken } },
    });
    const name = run(taken, {
      type: "edited",
      field: "name",
      value: "Ruth A.",
    });
    assert.notEqual(name.status.kind === "editing" && name.status.taken, null);
    const email = run(taken, {
      type: "edited",
      field: "email",
      value: "ruth.a@x.example",
    });
    assert.equal(email.status.kind === "editing" && email.status.taken, null);
  });

  it("restores only a person whose access ended", () => {
    const taken = run(run(filled, { type: "submitted", online: true }), {
      type: "answered",
      result: {
        ok: false,
        error: {
          error: "email_taken",
          person: { ...ruthTaken, access: "active" },
        },
      },
    });
    assert.equal(run(taken, { type: "restore_started", online: true }), taken);
  });

  it("keeps a taken email with no holder as a plain email problem", () => {
    const taken = run(run(filled, { type: "submitted", online: true }), {
      type: "answered",
      result: { ok: false, error: { error: "email_taken" } },
    });
    assert.deepEqual(taken.status.kind === "editing" && taken.status.taken, {
      person: null,
    });
  });

  it("hands a role change or an ended session back to the page", () => {
    const adding = run(filled, { type: "submitted", online: true });
    assert.deepEqual(
      run(adding, {
        type: "answered",
        result: { ok: false, error: { error: "not_allowed" } },
      }).status,
      { kind: "failed", effect: "refused" },
    );
    assert.deepEqual(
      run(adding, {
        type: "answered",
        result: { ok: false, error: { error: "signed_out" } },
      }).status,
      { kind: "failed", effect: "signed_out" },
    );
  });
});

describe("changing roles on the person page (#67)", () => {
  const page = (person: PersonDetail): PersonPage =>
    personPageReducer(openPersonPage(person.id), {
      type: "loaded",
      result: { ok: true, value: person },
    });
  const editable: PersonDetail = {
    ...lenaPage,
    sites: lenaPage.sites.map((s) => ({ ...s, may_edit: s.id === D02 })),
    addable_sites: [{ id: "m04", code: "M04", name: "Monterrey Plant 04" }],
    may_edit_company_role: false,
  };

  it("offers only the rows the Admin may change, and nothing once access ended", () => {
    assert.equal(
      mayEdit(editable, openEdit(editable, { scope: "site", site_id: D02 })),
      true,
    );
    assert.equal(
      mayEdit(editable, openEdit(editable, { scope: "site", site_id: T01 })),
      false,
    );
    assert.equal(
      mayEdit(editable, openEdit(editable, { scope: "company" })),
      false,
    );
    assert.deepEqual(openEdit(editable, { scope: "site", site_id: "m04" }), {
      scope: "site",
      site_id: "m04",
      roles: [],
      from: [],
      may_record_stops: false,
      recorded_stops: false,
      adding: true,
    });
    const ended = { ...editable, access: "ended" } as const;
    assert.equal(mayStart(ended, "roles"), false);
    assert.equal(
      mayEdit(ended, openEdit(ended, { scope: "site", site_id: D02 })),
      false,
    );
  });

  it("picks, saves and closes the editor with the answered person", () => {
    const edit = openEdit(editable, { scope: "site", site_id: D02 });
    assert.equal(edit.scope, "site");
    if (edit.scope !== "site") return;
    const open = personPageReducer(page(editable), {
      type: "edit_opened",
      edit,
    });
    assert.deepEqual(open.kind === "ready" && open.editing, edit);
    const picked = personPageReducer(open, {
      type: "edit_changed",
      edit: { ...edit, roles: ["Planner"] },
    });
    const busy = personPageReducer(picked, {
      type: "started",
      action: "roles",
    });
    assert.equal(busy.kind === "ready" && busy.busy, "roles");
    assert.equal(personPageReducer(busy, { type: "edit_closed" }), busy);
    const saved = {
      ...editable,
      sites: editable.sites.map((s) =>
        s.id === D02 ? { ...s, roles: ["Planner" as const] } : s,
      ),
    };
    const done = personPageReducer(busy, {
      type: "answered",
      result: { ok: true, value: { person: saved } },
    });
    assert.equal(done.kind === "ready" && done.editing, null);
    assert.deepEqual(done.kind === "ready" && done.person, saved);
  });

  it("saves against the assignment that was open before a detail refresh", () => {
    const edit = openEdit(editable, { scope: "site", site_id: D02 });
    if (edit.scope !== "site") throw new Error("Expected a site role edit");
    const open = personPageReducer(page(editable), {
      type: "edit_opened",
      edit: { ...edit, roles: ["Planner"] },
    });
    const reloaded = personPageReducer(open, {
      type: "loaded",
      result: {
        ok: true,
        value: {
          ...editable,
          sites: editable.sites.map((site) =>
            site.id === D02 ? { ...site, roles: ["Supervisor"] } : site,
          ),
        },
      },
    });
    assert.equal(reloaded.kind, "ready");
    assert.ok(reloaded.editing);
    assert.deepEqual(roleEditChange(reloaded.editing), {
      scope: "site",
      site_id: D02,
      roles: ["Planner"],
      from: edit.from,
    });
  });

  it("closes the editor on a refusal but keeps the pick with no connection", () => {
    const edit = openEdit(editable, { scope: "site", site_id: D02 });
    const busy = personPageReducer(
      personPageReducer(page(editable), { type: "edit_opened", edit }),
      { type: "started", action: "roles" },
    );
    const offline = personPageReducer(busy, {
      type: "answered",
      result: { ok: false, error: { error: "no_connection" } },
    });
    assert.deepEqual(offline.kind === "ready" && offline.editing, edit);
    const refused = personPageReducer(busy, {
      type: "answered",
      result: { ok: false, error: { error: "not_allowed" } },
    });
    assert.equal(refused.kind === "ready" && refused.editing, null);
  });

  it("drops an open edit the reloaded person no longer allows", () => {
    const edit = openEdit(editable, { scope: "site", site_id: D02 });
    const open = personPageReducer(page(editable), {
      type: "edit_opened",
      edit,
    });
    const reloaded = personPageReducer(open, {
      type: "loaded",
      result: {
        ok: true,
        value: {
          ...editable,
          sites: editable.sites.map((s) => ({ ...s, may_edit: false })),
        },
      },
    });
    assert.equal(reloaded.kind === "ready" && reloaded.editing, null);
  });

  it("reloads on a change made meanwhile and explains the last company Admin", () => {
    assert.equal(failureEffect({ error: "roles_changed" }), "stale");
    assert.equal(failureEffect({ error: "last_admin" }), "last_admin");
  });
});

describe("End access names the agents that stop (#1008)", () => {
  const body =
    "Lena is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. Lena’s work and history stay.";

  it("adds one sentence for 1, 2 and 3 or more agents, and none for none", () => {
    assert.equal(endAccessIntro(lenaPage), body);
    assert.equal(endAccessIntro({ ...lenaPage, agents: [] }), body);
    assert.equal(
      endAccessIntro({ ...lenaPage, agents: ["Lena’s assistant"] }),
      `${body} Lena’s assistant stops working too, until access is restored.`,
    );
    assert.equal(
      endAccessIntro({ ...lenaPage, agents: ["Parts Bot", "Shift helper"] }),
      `${body} Parts Bot and Shift helper stop working too, until access is restored.`,
    );
    assert.equal(
      endAccessIntro({ ...lenaPage, agents: ["A bot", "B bot", "C bot"] }),
      `${body} 3 agents and integrations that act for Lena stop working too, until access is restored.`,
    );
  });
});
