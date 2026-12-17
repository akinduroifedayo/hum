import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  currentSite,
  DEFAULT_SITE_MEDIA,
  DEFAULT_SITE_REQUESTS,
  type SessionView,
  type SiteDetails,
  type SitesView,
  sessionFromView,
} from "@hum/session";
import { authApi } from "../src/auth/api.ts";
import { type AppState, reduce } from "../src/auth/machine.ts";
import { newProfile } from "../src/auth/profile.ts";
import { sitesApi } from "../src/sites/api.ts";
import {
  discard,
  loadError,
  noConnection,
  notOnDevice,
  refused,
  siteForm,
  sitesScreen,
} from "../src/sites/copy.ts";
import {
  closeAction,
  editSiteForm,
  newSiteForm,
  reduceSiteForm,
  type SiteFormEvent,
  type SiteFormState,
  saveRequest,
} from "../src/sites/form.ts";
import { sitesList, sitesStatus } from "../src/sites/list.ts";
import { mayOpenSite, withSavedSite } from "../src/sites/open.ts";

const SERVER = "http://127.0.0.1:4000";
const designMd = fs.readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
  company_role: null,
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Admin"],
    },
    {
      id: "s-2",
      code: "T01",
      name: "Tulsa Plant 01",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Planner"],
    },
  ],
};

const tulsa: SiteDetails = {
  id: "s-2",
  code: "T01",
  name: "Tulsa Plant 01",
  time_zone: "America/Chicago",
  currency: "USD",
  people: 4,
  created_at: "2026-12-02T15:00:00.000Z",
  created_by: "Dana Reyes",
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 0,
};

describe("a signed-in Planner's last site", () => {
  it("stays signed in through site loss and reopens the restored site", async () => {
    const planner = { ...view, sites: view.sites.slice(1) };
    let state: AppState = {
      kind: "signed-in",
      profile: { ...newProfile(SERVER, planner), siteCode: "T01" },
      token: "t-1",
      via: "boot",
    };
    async function refresh(next: SessionView) {
      assert.equal(state.kind, "signed-in");
      const api = authApi(SERVER, { fetch: async () => Response.json(next) });
      const answer = await api.session(state.token);
      assert.equal(answer.kind, "ok");
      state = reduce(state, {
        type: "profile-changed",
        change: (p) => ({ ...p, view: answer.value }),
      });
      assert.equal(state.kind, "signed-in");
      assert.equal(state.token, "t-1");
      const { view, siteCode } = state.profile;
      assert.equal(siteCode, "T01");
      return sessionFromView(view, siteCode);
    }

    const before = await refresh(planner);
    assert.ok(before);
    assert.equal(currentSite(before).id, "s-2");
    assert.equal(await refresh({ ...planner, sites: [] }), null);
    assert.deepEqual(await refresh(planner), before);
  });

  it("keeps SignedIn hooks above the no-site return on both transitions", () => {
    const source = fs.readFileSync(
      new URL("../src/SignedIn.tsx", import.meta.url),
      "utf8",
    );
    const guard = source.indexOf("if (!session) {");
    const end = source.indexOf("\n}", guard);
    assert.ok(guard >= 0 && end > guard);
    const tail = source.slice(guard, end);
    assert.match(tail, /<NoSite\b/);
    assert.doesNotMatch(tail, /\buse[A-Z]\w*\s*(?:<[^;]*?>)?\s*\(/);
  });
});

describe("opening a site (50-12)", () => {
  it("opens a site this phone has pulled, with or without a connection", () => {
    assert.equal(mayOpenSite({ onDevice: true }, "offline"), true);
    assert.equal(mayOpenSite({ onDevice: true }, "online"), true);
  });

  it("opens a site it never pulled only with a connection", () => {
    assert.equal(mayOpenSite({ onDevice: false }, "online"), true);
    assert.equal(mayOpenSite({ onDevice: false }, "offline"), false);
  });

  it("says why in DESIGN.md's words", () => {
    assert.equal(
      notOnDevice.title("Calgary Distribution Centre"),
      "Calgary Distribution Centre isn’t on this device yet",
    );
    assert.equal(
      notOnDevice.body("Dallas Plant 02"),
      "Connect to the internet once to open it. You can keep working at Dallas Plant 02.",
    );
    assert.equal(notOnDevice.ok, "OK");
  });
});

describe("saving a site keeps the open one", () => {
  const openAfter = (openCode: string, saved: SiteDetails) => {
    const next = withSavedSite(view, openCode, saved);
    const session = sessionFromView(next.view, next.openCode);
    assert.ok(session);
    return currentSite(session);
  };

  it("keeps the open site open when its code changes", () => {
    const site = openAfter("T01", { ...tulsa, code: "T09" });
    assert.deepEqual([site.id, site.code], ["s-2", "T09"]);
  });

  it("keeps another open site when a different site's code changes", () => {
    const site = openAfter("D02", { ...tulsa, code: "T09" });
    assert.deepEqual([site.id, site.code], ["s-1", "D02"]);
  });

  it("shows the saved name, time zone and currency before the session answers", () => {
    const saved = {
      ...tulsa,
      name: "Tulsa Plant 1",
      time_zone: "America/Denver",
      currency: "CAD",
    };
    const site = openAfter("T01", saved);
    assert.deepEqual(
      [site.name, site.time_zone, site.currency],
      ["Tulsa Plant 1", "America/Denver", "CAD"],
    );
  });

  it("leaves the session alone for a new site it doesn't hold yet", () => {
    const created = { ...tulsa, id: "s-9", code: "N01" };
    assert.deepEqual(withSavedSite(view, "D02", created), {
      view,
      openCode: "D02",
    });
  });
});

describe("Manage › Sites list", () => {
  it("reads the saved session with no connection: own sites, current marked, Admin sites editable", () => {
    const list = sitesList(view, "D02", null, false);
    assert.deepEqual(
      list.rows.map((r) => [r.code, r.current, r.mayEdit]),
      [
        ["D02", true, true],
        ["T01", false, false],
      ],
    );
    assert.equal(list.mayCreate, false);
    assert.equal(list.createEnabled, false);
  });

  it("leaves out sites where the person holds no role", () => {
    const none = {
      ...view,
      sites: [...view.sites, { ...tulsa, id: "s-3", code: "X01", roles: [] }],
    };
    assert.equal(sitesList(none, "D02", null, false).rows.length, 2);
  });

  it("shows New site to a company-level Admin offline, but takes no press until online", () => {
    const admin = { ...view, company_role: "Admin" as const };
    const offline = sitesList(admin, "D02", null, false);
    assert.deepEqual([offline.mayCreate, offline.createEnabled], [true, false]);
  });

  it("follows the server once it answers: its sites, may_edit and may_create", () => {
    const online: SitesView = { sites: [tulsa], may_create: true };
    const list = sitesList(view, "D02", online, true);
    assert.deepEqual(
      list.rows.map((r) => [r.code, r.current, r.mayEdit]),
      [["T01", false, true]],
    );
    assert.deepEqual([list.mayCreate, list.createEnabled], [true, true]);
    assert.equal(
      sitesList(view, "D02", { ...online, may_create: false }, true).mayCreate,
      false,
    );
    assert.equal(sitesList(view, "D02", online, false).createEnabled, false);
  });

  it("trusts the shell's connection until the server first answers", () => {
    assert.deepEqual(sitesStatus("asking", "online"), {
      connected: true,
      notice: null,
    });
    assert.deepEqual(sitesStatus("asking", "offline"), {
      connected: false,
      notice: "no-connection",
    });
  });

  it("disables Save on connection loss even after a successful load", () => {
    assert.deepEqual(sitesStatus("unreachable", "online"), {
      connected: false,
      notice: "no-connection",
    });
    assert.deepEqual(sitesStatus("answered", "offline"), {
      connected: false,
      notice: "no-connection",
    });
    assert.deepEqual(sitesStatus("answered", "online"), {
      connected: true,
      notice: null,
    });
  });

  it("says when an error answer left the saved list, with Try again, as DESIGN.md words it", () => {
    assert.deepEqual(sitesStatus("failed", "online"), {
      connected: true,
      notice: "load-error",
    });
    const design = designMd.replaceAll("’", "'");
    const snackbar = `${loadError.title} ${loadError.body}`;
    assert.ok(
      design.includes(
        `Snackbar \`${snackbar.replaceAll("’", "'")}\` + \`${loadError.action}\``,
      ),
      snackbar,
    );
  });

  it("puts the time zone in plain words, then the currency", () => {
    assert.equal(
      sitesScreen.line("Central Time (Chicago)", "USD"),
      "Central Time (Chicago) · USD",
    );
    assert.equal(
      sitesScreen.line("Central Time (Chicago)", ""),
      "Central Time (Chicago)",
    );
  });
});

describe("site form", () => {
  const run = (state: SiteFormState, ...events: SiteFormEvent[]) =>
    events.reduce(reduceSiteForm, state);
  const fresh = newSiteForm({ timeZone: "America/Chicago", currency: "USD" });
  const typed = run(
    fresh,
    { type: "typed", field: "name", value: " Calgary Distribution Centre " },
    { type: "typed", field: "code", value: "c01" },
  );

  it("starts a new site from the phone's time zone and currency", () => {
    assert.deepEqual(fresh.values, {
      name: "",
      code: "",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    assert.equal(fresh.id, null);
  });

  it("checks fields before sending, in first run's words, and clears a message on edit", () => {
    const blank = run(fresh, { type: "save" });
    assert.deepEqual(blank.problem, {
      field: "name",
      text: "Enter the site name.",
    });
    assert.equal(blank.status.kind, "editing");
    const badCode = run(
      fresh,
      { type: "typed", field: "name", value: "Calgary" },
      { type: "typed", field: "code", value: "C" },
      { type: "save" },
    );
    assert.deepEqual(badCode.problem, {
      field: "code",
      text: "Use 2–4 letters, numbers or hyphens.",
    });
    assert.equal(
      run(badCode, { type: "typed", field: "code", value: "C0" }).problem,
      null,
    );
    assert.notEqual(
      run(badCode, { type: "typed", field: "name", value: "C" }).problem,
      null,
    );
  });

  it("sends every field of a new site, as stored", () => {
    const saving = run(typed, { type: "save" });
    assert.equal(saving.status.kind, "saving");
    assert.deepEqual(saveRequest(saving), {
      kind: "create",
      site: {
        name: "Calgary Distribution Centre",
        code: "C01",
        time_zone: "America/Chicago",
        currency: "USD",
      },
    });
  });

  it("sends only what changed on an edit, and closes with nothing to send", () => {
    const edit = editSiteForm(tulsa);
    assert.equal(run(edit, { type: "save" }).status.kind, "done");
    const renamed = run(
      edit,
      { type: "typed", field: "name", value: "Tulsa Plant 1" },
      { type: "save" },
    );
    assert.deepEqual(saveRequest(renamed), {
      kind: "update",
      id: "s-2",
      changes: { name: "Tulsa Plant 1" },
    });
    const sameCode = run(edit, {
      type: "typed",
      field: "code",
      value: "t01 ",
    });
    assert.deepEqual(saveRequest(sameCode), {
      kind: "update",
      id: "s-2",
      changes: {},
    });
  });

  it("closes with the saved site", () => {
    const saved = run(
      typed,
      { type: "save" },
      { type: "answered", answer: { kind: "ok", value: tulsa } },
    );
    assert.deepEqual(saved.status, { kind: "done", site: tulsa });
  });

  it("puts a taken code under the field, naming the site that holds it", () => {
    const taken = run(
      typed,
      { type: "save" },
      {
        type: "answered",
        answer: {
          kind: "refused",
          error: { error: "code_taken", taken_by: "Tulsa Plant 01" },
        },
      },
    );
    assert.deepEqual(taken.problem, {
      field: "code",
      text: "C01 is already used by Tulsa Plant 01. Choose another code.",
    });
    assert.equal(taken.status.kind, "editing");
    assert.equal(
      siteForm.codeTaken("T01", "Tulsa Plant 01"),
      "T01 is already used by Tulsa Plant 01. Choose another code.",
    );
    assert.equal(
      siteForm.codeTaken("T01", null),
      "T01 is already used by another site. Choose another code.",
    );
  });

  it("puts the server's field check under its field", () => {
    const invalid = run(
      typed,
      { type: "save" },
      {
        type: "answered",
        answer: {
          kind: "refused",
          error: {
            error: "invalid",
            field: "time_zone",
            problem: "bad_time_zone",
          },
        },
      },
    );
    assert.deepEqual(invalid.problem, {
      field: "time_zone",
      text: "Choose a time zone from the list.",
    });
  });

  it("closes on a refusal, signs out on an ended session, keeps the form with no answer", () => {
    const after = (
      answer: Extract<SiteFormEvent, { type: "answered" }>["answer"],
    ) => run(typed, { type: "save" }, { type: "answered", answer }).status;
    assert.deepEqual(
      after({ kind: "refused", error: { error: "not_allowed" } }),
      { kind: "refused" },
    );
    assert.deepEqual(
      after({ kind: "refused", error: { error: "not_found" } }),
      {
        kind: "refused",
      },
    );
    assert.deepEqual(
      after({ kind: "refused", error: { error: "session_ended" } }),
      { kind: "ended", error: "session_ended" },
    );
    assert.deepEqual(after({ kind: "unreachable" }), { kind: "unreachable" });
    assert.deepEqual(
      after({ kind: "refused", error: { error: "bad_request" } }),
      {
        kind: "failed",
      },
    );
  });

  it("keeps typed edits when a save finds no connection, and saves them once it returns", () => {
    const edit = editSiteForm(tulsa);
    const offline = run(
      edit,
      { type: "typed", field: "name", value: "Tulsa Plant 1" },
      { type: "save" },
      { type: "answered", answer: { kind: "unreachable" } },
    );
    assert.equal(offline.values.name, "Tulsa Plant 1");
    const again = run(offline, { type: "save" });
    assert.deepEqual(again.status, { kind: "saving" });
    assert.deepEqual(saveRequest(again), {
      kind: "update",
      id: "s-2",
      changes: { name: "Tulsa Plant 1" },
    });
  });

  it("takes no typing or second save while saving, and ignores a late answer", () => {
    const saving = run(typed, { type: "save" });
    assert.equal(
      run(saving, { type: "typed", field: "name", value: "x" }),
      saving,
    );
    assert.equal(run(saving, { type: "save" }), saving);
    assert.equal(
      run(typed, { type: "answered", answer: { kind: "unreachable" } }),
      typed,
    );
  });

  it("uses DESIGN.md's words for the admin note, no connection and a refusal", () => {
    const design = designMd.replaceAll("’", "'");
    for (const text of [
      siteForm.adminNote,
      // The note stacks its title, so DESIGN.md's run-in full stop is gone.
      `${noConnection.title}. ${noConnection.body}`,
      refused.title,
    ])
      assert.ok(design.includes(text.replaceAll("’", "'")), text);
    assert.ok(
      designMd.includes(`Short code help on phones: \`${siteForm.codeHelp}\``),
    );
    assert.equal(
      refused.body("Dallas Plant 02", refused.editSite),
      "Your roles at Dallas Plant 02 no longer let you edit this site. Nothing was changed. This screen now shows what you can do.",
    );
    assert.equal(refused.addSites, "add sites");
  });

  it("closes an untouched form, and one whose every field went back", () => {
    assert.equal(closeAction(fresh), "close");
    assert.equal(closeAction(editSiteForm(tulsa)), "close");
    const reverted = run(
      editSiteForm(tulsa),
      { type: "typed", field: "name", value: "Tulsa Plant 1" },
      { type: "typed", field: "currency", value: "CAD" },
      { type: "typed", field: "name", value: "Tulsa Plant 01" },
      { type: "typed", field: "currency", value: "USD" },
    );
    assert.equal(closeAction(reverted), "close");
  });

  it("asks before dropping any changed field, picked ones included", () => {
    assert.equal(closeAction(typed), "ask");
    for (const [field, value] of [
      ["name", "Tulsa Plant 1"],
      ["code", "T02"],
      ["time_zone", "America/Denver"],
      ["currency", "CAD"],
    ] as const)
      assert.equal(
        closeAction(run(editSiteForm(tulsa), { type: "typed", field, value })),
        "ask",
        field,
      );
  });

  it("keeps the form open while a save is in flight, and asks again after it fails", () => {
    const saving = run(typed, { type: "save" });
    assert.equal(closeAction(saving), "wait");
    assert.equal(
      closeAction(
        run(saving, { type: "answered", answer: { kind: "unreachable" } }),
      ),
      "ask",
    );
  });

  it("names the site in Discard your changes?", () => {
    assert.equal(discard.title, "Discard your changes?");
    assert.equal(
      discard.body(tulsa.name),
      "Your edits to Tulsa Plant 01 aren’t saved.",
    );
    assert.equal(discard.body(null), "This site isn’t saved yet.");
    assert.equal(discard.keep, "Keep editing");
    assert.equal(discard.discard, "Discard");
  });
});

describe("sites API client", () => {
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

  it("lists the person's sites with the phone's token", async () => {
    calls.length = 0;
    const listed = await sitesApi(
      SERVER,
      "t-1",
      answer(200, {
        sites: [tulsa],
        may_create: false,
      }),
    ).list();
    assert.deepEqual(listed, {
      kind: "ok",
      value: { sites: [tulsa], may_create: false },
    });
    assert.equal(calls[0]?.url, `${SERVER}/api/sites`);
    assert.equal(calls[0]?.init.method, "GET");
    assert.deepEqual(calls[0]?.init.headers, { authorization: "Bearer t-1" });
  });

  it("creates with POST and edits with PATCH, sending only the changes", async () => {
    calls.length = 0;
    const input = {
      name: "Tulsa Plant 01",
      code: "T01",
      time_zone: "America/Chicago",
      currency: "USD",
    };
    assert.deepEqual(
      await sitesApi(SERVER, "t-1", answer(201, tulsa)).create(input),
      {
        kind: "ok",
        value: tulsa,
      },
    );
    await sitesApi(SERVER, "t-1", answer(200, tulsa)).update("s-2", {
      name: "Tulsa",
    });
    assert.deepEqual(
      calls.map((c) => [c.init.method, c.url, c.init.body]),
      [
        ["POST", `${SERVER}/api/sites`, JSON.stringify(input)],
        ["PATCH", `${SERVER}/api/sites/s-2`, JSON.stringify({ name: "Tulsa" })],
      ],
    );
  });

  it("reads the sites API's refusals, and calls anything else unreachable", async () => {
    assert.deepEqual(
      await sitesApi(
        SERVER,
        "t",
        answer(409, { error: "code_taken", taken_by: null }),
      ).create({ name: "a", code: "AB", time_zone: "UTC", currency: "USD" }),
      { kind: "refused", error: { error: "code_taken", taken_by: null } },
    );
    assert.deepEqual(
      await sitesApi(SERVER, "t", answer(403, { error: "not_allowed" })).update(
        "s",
        {},
      ),
      { kind: "refused", error: { error: "not_allowed" } },
    );
    assert.deepEqual(await sitesApi(SERVER, "t", answer(502, {})).list(), {
      kind: "unreachable",
    });
    assert.deepEqual(
      await sitesApi(SERVER, "t", {
        fetch: async () => {
          throw new TypeError("Network request failed");
        },
      }).list(),
      { kind: "unreachable" },
    );
  });
});
