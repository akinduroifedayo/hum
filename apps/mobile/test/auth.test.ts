import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { SessionView } from "@hum/session";
import { DeviceStore, SyncEngine, TransportError } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { authApi } from "../src/auth/api.ts";
import { siteChoices } from "../src/auth/choose-site.ts";
import * as copy from "../src/auth/copy.ts";
import {
  chooseSite,
  firstRun,
  sessionEnded,
  signIn,
  signOut,
} from "../src/auth/copy.ts";
import { newDeviceId } from "../src/auth/device-id.ts";
import {
  emptyForm,
  type FirstRunForm,
  phoneDefaults,
  problemText,
  setupRequest,
  stepOf,
  stepProblem,
  timeZoneLabel,
} from "../src/auth/first-run.ts";
import {
  type AppEvent,
  type AppState,
  initialState,
  reduce,
} from "../src/auth/machine.ts";
import {
  firstName,
  newProfile,
  type Profile,
  parseProfile,
} from "../src/auth/profile.ts";
import type { Saved } from "../src/auth/saved.ts";
import { displayServer, normaliseServer } from "../src/auth/server.ts";
import { liveStatus, shownSyncError } from "../src/shell/sync.ts";
import { storeFileName, watchSession } from "../src/sync/person-store.ts";

const HUM_CLOUD = "http://127.0.0.1:4000";

const view: SessionView = {
  person: { id: "p-1", name: "Dana Reyes", email: "dana@example.test" },
  organisation: { id: "o-1", name: "Northfield Foods", units: "us" },
  company_role: "Admin",
  sites: [
    {
      id: "s-1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Admin"],
    },
  ],
};
const profile: Profile = newProfile(HUM_CLOUD, view);

const run = (events: AppEvent[], from: AppState = initialState) =>
  events.reduce(reduce, from);
const boot = (saved: Saved) =>
  run([{ type: "booted", ...saved, humCloud: HUM_CLOUD }]);
const signedIn = boot({
  profile,
  token: { token: "t-1", personId: "p-1", server: HUM_CLOUD },
});

describe("opening the app", () => {
  it("opens straight to the shell when signed in, with no network call first", () => {
    assert.deepEqual(signedIn, {
      kind: "signed-in",
      profile,
      token: "t-1",
      via: "boot",
    });
  });

  it("asks Hum Cloud whether it is set up on a phone that never signed in", () => {
    assert.deepEqual(boot({ profile: null, token: null }), {
      kind: "checking",
      server: { address: HUM_CLOUD, custom: false },
    });
  });

  it("says Sign in to <Organisation>, with no server row, on a phone used before", () => {
    const state = boot({ profile, token: null });
    assert.equal(state.kind, "sign-in");
    assert.equal(state.kind === "sign-in" && state.server, null);
    assert.equal(
      signIn.title(
        state.kind === "sign-in"
          ? (state.profile?.view.organisation.name ?? null)
          : null,
      ),
      "Sign in to Northfield Foods",
    );
    assert.equal(signIn.title(null), "Sign in to Hum");
  });

  it("reopens on the session-ended screen after the server ended the session", () => {
    const ended = { ...profile, ended: "session_ended" as const };
    assert.deepEqual(boot({ profile: ended, token: null }), {
      kind: "session-ended",
      profile: ended,
    });
  });

  it("ignores a second boot", () => {
    assert.equal(
      reduce(signedIn, {
        type: "booted",
        profile: null,
        token: null,
        humCloud: HUM_CLOUD,
      }),
      signedIn,
    );
  });
});

describe("setup check", () => {
  const checking = boot({ profile: null, token: null });
  const server = { address: HUM_CLOUD, custom: false };

  it("opens first run on a server with no organisation", () => {
    assert.deepEqual(
      run([{ type: "setup-checked", server, answer: "new" }], checking),
      { kind: "first-run", server, step: 0 },
    );
  });

  it("opens sign in with the server row on a server that is set up", () => {
    assert.deepEqual(
      run([{ type: "setup-checked", server, answer: "ready" }], checking),
      { kind: "sign-in", server, profile: null, email: "", notice: null },
    );
  });

  it("opens sign in with the no-connection note when nothing answers", () => {
    const state = run(
      [{ type: "setup-checked", server, answer: "unreachable" }],
      checking,
    );
    assert.equal(state.kind === "sign-in" && state.notice, "no-connection");
  });
});

describe("first run", () => {
  const server = { address: HUM_CLOUD, custom: false };
  const step0: AppState = { kind: "first-run", server, step: 0 };

  it("moves between its three steps and Back on step 1 returns to sign in", () => {
    const step2 = run([{ type: "first-run-step", step: 2 }], step0);
    assert.equal(step2.kind === "first-run" && step2.step, 2);
    assert.deepEqual(run([{ type: "first-run-cancel" }], step0), {
      kind: "sign-in",
      server,
      profile: null,
      email: "",
      notice: null,
    });
  });

  it("sends a server that is already set up to sign in", () => {
    const state = run([{ type: "already-set-up" }], step0);
    assert.equal(state.kind === "sign-in" && state.notice, "already-set-up");
  });

  it("lands on the shell for the new site, marked for the done toast", () => {
    const state = run(
      [
        {
          type: "signed-in",
          profile: { ...profile, siteCode: "D02" },
          token: "t-2",
          via: "setup",
        },
      ],
      step0,
    );
    assert.equal(state.kind === "signed-in" && state.via, "setup");
    assert.equal(
      firstRun.done("Northfield Foods", "Dallas Plant 02"),
      "Northfield Foods and Dallas Plant 02 are set up.",
    );
  });
});

describe("choose a site", () => {
  const twoSites: Profile = {
    ...profile,
    siteCode: "T01",
    view: {
      ...view,
      sites: [
        ...view.sites,
        {
          id: "s-2",
          code: "T01",
          name: "Tulsa Plant 01",
          time_zone: "America/Chicago",
          currency: "USD",
          roles: ["Planner"],
        },
        {
          id: "s-3",
          code: "X01",
          name: "Not a member",
          time_zone: "UTC",
          currency: "USD",
          roles: [],
        },
      ],
    },
  };
  const afterSignIn = (p: Profile, via: "sign-in" | "setup" = "sign-in") =>
    run([{ type: "signed-in", profile: p, token: "t-2", via }], {
      kind: "session-ended",
      profile: p,
    });

  it("asks which site after signing in to more than one", () => {
    assert.deepEqual(afterSignIn(twoSites), {
      kind: "choose-site",
      profile: twoSites,
      token: "t-2",
    });
  });

  it("goes straight in with one site, after first run, and on boot", () => {
    assert.equal(afterSignIn(profile).kind, "signed-in");
    assert.equal(afterSignIn(twoSites, "setup").kind, "signed-in");
    const booted = boot({
      profile: twoSites,
      token: { token: "t-1", personId: "p-1", server: HUM_CLOUD },
    });
    assert.equal(booted.kind, "signed-in");
  });

  it("opens the site tapped", () => {
    assert.deepEqual(
      run([{ type: "site-chosen", siteCode: "D02" }], afterSignIn(twoSites)),
      {
        kind: "signed-in",
        profile: { ...twoSites, siteCode: "D02" },
        token: "t-2",
        via: "sign-in",
      },
    );
  });

  it("leaves the site list when the session is revoked", () => {
    const state = run(
      [{ type: "session-lost", error: "signed_out" }],
      afterSignIn(twoSites),
    );
    assert.equal(state.kind, "sign-in");
    assert.deepEqual(
      state.kind === "sign-in" && state.profile?.view,
      twoSites.view,
    );
  });

  it("signs out from the list", () => {
    const state = run([{ type: "signed-out" }], afterSignIn(twoSites));
    assert.equal(state.kind === "sign-in" && state.notice, "signed-out");
  });

  it("lists only the person's own sites, with their role, the last opened marked", () => {
    assert.deepEqual(siteChoices(twoSites), [
      {
        code: "D02",
        name: "Dallas Plant 02",
        role: "Admin",
        lastOpened: false,
      },
      {
        code: "T01",
        name: "Tulsa Plant 01",
        role: "Planner",
        lastOpened: true,
      },
    ]);
    assert.equal(
      chooseSite.help(5, "Northfield Foods"),
      "You belong to 5 sites at Northfield Foods. You can switch later by tapping the site code at the top.",
    );
    assert.equal(
      chooseSite.signedInAs("dana@example.test"),
      "Signed in as dana@example.test",
    );
  });
});

describe("leaving a session", () => {
  it("keeps the restore reason across restart with the waiting-changes note (#1487)", async () => {
    const identity = `${"a".repeat(64)}.${"b".repeat(64)}`;
    const api = authApi(HUM_CLOUD, {
      fetch: async (_url, init) => {
        assert.equal(
          new Headers(init.headers).get("x-hum-sync-identity"),
          identity,
        );
        return Response.json(
          { error: "session_ended", restored: true },
          { status: 401 },
        );
      },
    });
    assert.deepEqual(await api.session("old", identity), {
      kind: "refused",
      error: { error: "session_ended", restored: true },
    });
    const ended = run([{ type: "session-lost", error: "restored" }], signedIn);
    assert.ok(ended.kind === "session-ended");
    assert.equal(ended.profile.ended, "restored");
    assert.deepEqual(
      boot({
        profile: parseProfile(JSON.stringify(ended.profile)),
        token: null,
      }),
      ended,
    );
    assert.equal(
      sessionEnded.restored("Orchard"),
      "Hum was restored from an export. Sign in to Orchard again to carry on.",
    );
    assert.match(firstRun.steps[0].footer, /Bringing back an export/);
  });

  it("shows the session-ended screen when the server says session_ended", () => {
    assert.deepEqual(
      run([{ type: "session-lost", error: "session_ended" }], signedIn),
      {
        kind: "session-ended",
        profile: { ...profile, ended: "session_ended" },
      },
    );
  });

  it("shows a guest's ended access with Hum's reason, keeping only the profile (#176)", () => {
    assert.deepEqual(
      run(
        [{ type: "session-lost", error: { guest_access_ended: "end_date" } }],
        signedIn,
      ),
      {
        kind: "session-ended",
        profile: { ...profile, ended: null },
        guest: "end_date",
      },
    );
  });

  it("goes to sign in when the server says signed_out", () => {
    const state = run(
      [{ type: "session-lost", error: "signed_out" }],
      signedIn,
    );
    assert.equal(state.kind, "sign-in");
    assert.equal(state.kind === "sign-in" && state.notice, null);
  });

  it("keeps the profile after sign-out so the next screen names the organisation", () => {
    const state = run([{ type: "signed-out" }], signedIn);
    assert.deepEqual(state, {
      kind: "sign-in",
      server: null,
      profile: { ...profile, ended: "signed_out" },
      email: "dana@example.test",
      notice: "signed-out",
    });
    assert.equal(
      signIn.signedOut,
      "You signed out. Sign in again when you’re ready.",
    );
    const relaunched = boot({
      profile: { ...profile, ended: "signed_out" },
      token: null,
    });
    assert.equal(
      relaunched.kind === "sign-in" && relaunched.notice,
      "signed-out",
    );
  });

  it("handles both 401s arriving together (session check and sync) once", () => {
    const once = run(
      [{ type: "session-lost", error: "session_ended" }],
      signedIn,
    );
    assert.equal(
      reduce(once, { type: "session-lost", error: "signed_out" }),
      once,
    );
  });

  it("offers a different email from the session-ended screen", () => {
    const ended = run(
      [{ type: "session-lost", error: "session_ended" }],
      signedIn,
    );
    const state = reduce(ended, { type: "different-email" });
    assert.equal(state.kind === "sign-in" && state.email, "");
    assert.equal(
      `${sessionEnded.notYou(firstName(profile))} ${sessionEnded.differentEmail}`,
      "Not Dana? Sign in with a different email.",
    );
  });

  it("updates the signed-in profile through a change function", () => {
    const state = run(
      [{ type: "profile-changed", change: (p) => ({ ...p, siteCode: "T01" }) }],
      signedIn,
    );
    assert.equal(state.kind === "signed-in" && state.profile.siteCode, "T01");
  });
});

describe("profile", () => {
  it("round-trips through its saved text", () => {
    const saved = { ...profile, siteCode: "D02", syncedAt: 1000 };
    assert.deepEqual(parseProfile(JSON.stringify(saved)), saved);
  });

  it("keeps a profile saved before sites had a currency, with none until the session fills it", () => {
    const { currency: _, ...site } = view.sites[0] ?? assert.fail();
    const old = { ...profile, view: { ...view, sites: [site] } };
    const read = parseProfile(JSON.stringify(old));
    assert.equal(read?.view.person.id, "p-1");
    assert.deepEqual(read?.view.sites[0], { ...site, currency: "" });
    assert.equal(
      parseProfile(
        JSON.stringify({
          ...old,
          view: { ...view, sites: [{ ...site, currency: 3 }] },
        }),
      ),
      null,
    );
  });

  it("reads nothing from missing or broken text", () => {
    assert.equal(parseProfile(null), null);
    assert.equal(parseProfile("{"), null);
    assert.equal(parseProfile(JSON.stringify({ server: HUM_CLOUD })), null);
  });
});

describe("copy", () => {
  it("uses the product lead's phone wording for a session that ended", () => {
    assert.equal(
      sessionEnded.body("Northfield Foods"),
      "This phone hasn’t connected to Hum for 30 days. Sign in to Northfield Foods again to carry on.",
    );
    assert.equal(sessionEnded.queuedChip(2), "Queued · 2");
    assert.equal(
      sessionEnded.queuedBody(2),
      "2 changes are safe on this phone. They upload as soon as you sign in.",
    );
    assert.equal(
      sessionEnded.queuedBody(1),
      "1 change is safe on this phone. They upload as soon as you sign in.",
    );
  });

  it("tells the person what happens to queued changes on sign-out", () => {
    assert.equal(signOut.title(2), "2 changes haven’t uploaded yet");
    assert.equal(signOut.title(1), "1 change hasn’t uploaded yet");
    assert.equal(
      signOut.body,
      "They stay on this phone and upload when you sign in here again. Nobody else who signs in on this phone sees them.",
    );
  });

  it("uses typographic apostrophes in every line", () => {
    const lines = (value: unknown): string[] =>
      typeof value === "string"
        ? [value]
        : typeof value === "function"
          ? lines(value("Northfield Foods"))
          : value && typeof value === "object"
            ? Object.values(value).flatMap(lines)
            : [];
    for (const line of lines(copy)) assert.doesNotMatch(line, /'/, line);
  });
});

type Call = { url: string; init: RequestInit };
function fakeFetch(answer: (call: Call) => Response | Error) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    const call = { url, init };
    calls.push(call);
    const result = answer(call);
    if (result instanceof Error) throw result;
    return result;
  };
  return { calls, fetch };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("sign-in API client", () => {
  it("signs in with the phone's device id and reads the token", async () => {
    const { calls, fetch } = fakeFetch(() => json({ ...view, token: "t-9" }));
    const answer = await authApi(HUM_CLOUD, { fetch }).signIn({
      email: "dana@example.test",
      password: "correct horse battery",
      client: "phone",
      device_id: "8f14e45f-ceea-467a-9575-6a8a7c5e5b3e",
    });
    assert.deepEqual(answer, {
      kind: "ok",
      value: { session: view, token: "t-9" },
    });
    assert.equal(calls[0]?.url, `${HUM_CLOUD}/api/auth/sign-in`);
    assert.equal(calls[0]?.init.method, "POST");
    assert.deepEqual(calls[0]?.init.headers, {
      "content-type": "application/json",
    });
  });

  it("reads wrong details and paused as refusals", async () => {
    for (const [status, error] of [
      [401, "wrong_details"],
      [429, "paused"],
    ] as const) {
      const { fetch } = fakeFetch(() => json({ error }, status));
      const answer = await authApi(HUM_CLOUD, { fetch }).signIn({
        email: "a@b.c",
        password: "x",
        client: "phone",
        device_id: "x",
      });
      assert.deepEqual(answer, { kind: "refused", error: { error } });
    }
  });

  it("calls a dropped connection, a timeout or a non-Hum answer unreachable", async () => {
    const dropped = fakeFetch(() => new TypeError("Network request failed"));
    assert.deepEqual(await authApi(HUM_CLOUD, dropped).setupState(), {
      kind: "unreachable",
    });
    const notHum = fakeFetch(() => new Response("<html>", { status: 200 }));
    assert.deepEqual(await authApi(HUM_CLOUD, notHum).setupState(), {
      kind: "unreachable",
    });
    const broken = fakeFetch(() => json({ error: "boom" }, 502));
    assert.deepEqual(await authApi(HUM_CLOUD, broken).setupState(), {
      kind: "unreachable",
    });
    const slow = {
      fetch: (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          ),
        ),
      timeoutMs: 5,
    };
    assert.deepEqual(await authApi(HUM_CLOUD, slow).setupState(), {
      kind: "unreachable",
    });
  });

  it("asks for the session with the bearer token and reads both 401s", async () => {
    const { calls, fetch } = fakeFetch(() =>
      json({ error: "session_ended" }, 401),
    );
    const answer = await authApi(HUM_CLOUD, { fetch }).session("t-1");
    assert.deepEqual(answer, {
      kind: "refused",
      error: { error: "session_ended" },
    });
    assert.equal(calls[0]?.init.method, "GET");
    assert.deepEqual(calls[0]?.init.headers, { authorization: "Bearer t-1" });
  });

  it("reads the setup state and a first-run field problem", async () => {
    const state = fakeFetch(() => json({ state: "new" }));
    assert.deepEqual(await authApi(HUM_CLOUD, state).setupState(), {
      kind: "ok",
      value: "new",
    });
    const invalid = fakeFetch(() =>
      json(
        {
          error: "invalid",
          field: "admin.password",
          problem: "password_leaked",
        },
        400,
      ),
    );
    const form = filledForm();
    const answer = await authApi(HUM_CLOUD, invalid).setup(
      setupRequest(form, "8f14e45f-ceea-467a-9575-6a8a7c5e5b3e"),
    );
    assert.deepEqual(answer, {
      kind: "refused",
      error: {
        error: "invalid",
        field: "admin.password",
        problem: "password_leaked",
      },
    });
    assert.equal(stepOf("admin.password"), 1);
  });

  it("tells setup a missed connection from a server that answered with an error", async () => {
    const request = setupRequest(
      filledForm(),
      "8f14e45f-ceea-467a-9575-6a8a7c5e5b3e",
    );
    const dropped = fakeFetch(() => new TypeError("Network request failed"));
    assert.deepEqual(await authApi(HUM_CLOUD, dropped).setup(request), {
      kind: "unreachable",
    });
    for (const answer of [
      new Response("Service Unavailable", { status: 503 }),
      json({ error: "boom" }, 500),
      new Response("<html>Forbidden</html>", { status: 403 }),
    ]) {
      const { fetch } = fakeFetch(() => answer);
      assert.deepEqual(await authApi(HUM_CLOUD, { fetch }).setup(request), {
        kind: "refused",
        error: { error: "setup_failed" },
      });
    }
    const signInDown = fakeFetch(
      () => new Response("Service Unavailable", { status: 503 }),
    );
    assert.deepEqual(
      await authApi(HUM_CLOUD, signInDown).signIn({
        email: "a@b.c",
        password: "x",
        client: "phone",
        device_id: "x",
      }),
      { kind: "unreachable" },
    );
  });

  it("signs out with the bearer token and ignores a dropped connection", async () => {
    const { calls, fetch } = fakeFetch(() => new TypeError("offline"));
    await authApi(HUM_CLOUD, { fetch }).signOut("t-1");
    assert.equal(calls[0]?.url, `${HUM_CLOUD}/api/auth/sign-out`);
    assert.deepEqual(calls[0]?.init.headers, {
      "content-type": "application/json",
      authorization: "Bearer t-1",
    });
  });
});

function filledForm(): FirstRunForm {
  return {
    organisation: "Northfield Foods",
    units: "metric",
    name: "Dana Reyes",
    email: " Dana@Example.test ",
    password: "a long enough passphrase",
    siteName: "Dallas Plant 02",
    siteCode: "d02",
    timeZone: "America/Chicago",
    currency: "usd",
  };
}

describe("first-run steps", () => {
  it("checks only the fields up to the current step", () => {
    const blank: FirstRunForm = {
      ...filledForm(),
      name: "",
      siteName: "",
    };
    assert.equal(stepProblem(blank, 0), null);
    assert.deepEqual(stepProblem(blank, 1), {
      field: "admin.name",
      text: "Enter your name.",
    });
    assert.deepEqual(stepProblem({ ...blank, organisation: " " }, 1), {
      field: "organisation.name",
      text: "Enter the organisation name.",
    });
  });

  it("asks for a 2 to 4 character short code and a 12 character password", () => {
    const form = filledForm();
    assert.equal(
      stepProblem({ ...form, siteCode: "D" }, 2)?.field,
      "site.code",
    );
    assert.equal(stepProblem({ ...form, siteCode: "D02X" }, 2), null);
    assert.equal(
      stepProblem({ ...form, password: "short" }, 1)?.text,
      "Use at least 12 characters.",
    );
  });

  it("starts on US units (Foundation rule 12)", () => {
    assert.equal(emptyForm().units, "us");
  });

  it("puts a refused units choice on the first step, with words for it", () => {
    assert.equal(stepOf("organisation.units"), 0);
    assert.equal(
      problemText("organisation.units", "bad_units"),
      "Choose US or metric.",
    );
  });

  it("sends what the person typed and picked, tidied, as a phone", () => {
    assert.deepEqual(setupRequest(filledForm(), "dev-1"), {
      organisation: { name: "Northfield Foods", units: "metric" },
      admin: {
        name: "Dana Reyes",
        email: "dana@example.test",
        password: "a long enough passphrase",
      },
      site: {
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "America/Chicago",
        currency: "USD",
      },
      client: "phone",
      device_id: "dev-1",
    });
  });

  it("starts time zone and currency from the phone's settings", () => {
    assert.deepEqual(
      phoneDefaults({ timeZone: "America/Chicago", locale: "en-US" }),
      { timeZone: "America/Chicago", currency: "USD" },
    );
    assert.deepEqual(
      phoneDefaults({ timeZone: "Europe/Berlin", locale: "de" }),
      {
        timeZone: "Europe/Berlin",
        currency: "",
      },
    );
    assert.equal(
      firstRun.fromPhone,
      "Filled in from this phone. Change them if the site is somewhere else.",
    );
  });

  it("keeps the Chicago label when the native formatter shortens Central Time", (t) => {
    t.mock.method(Intl.DateTimeFormat.prototype, "formatToParts", () => [
      { type: "timeZoneName", value: "Central" },
    ]);
    assert.equal(timeZoneLabel("America/Chicago"), "Central Time (Chicago)");
  });

  it("names time zones in plain words first", () => {
    assert.equal(timeZoneLabel("America/Chicago"), "Central Time (Chicago)");
    assert.equal(timeZoneLabel("America/Edmonton"), "Mountain Time (Edmonton)");
    assert.equal(timeZoneLabel("Not/A_Zone"), "Not/A_Zone");
  });
});

describe("server address", () => {
  it("adds https and drops trailing slashes", () => {
    assert.equal(
      normaliseServer("hum.example.test/"),
      "https://hum.example.test",
    );
    assert.equal(
      normaliseServer(" HTTP://10.0.0.5:4000 "),
      "http://10.0.0.5:4000",
    );
    assert.equal(normaliseServer(""), null);
    assert.equal(normaliseServer("not a server"), null);
    assert.equal(normaliseServer("ftp://hum.example.test"), null);
  });

  it("reads back without the https scheme", () => {
    assert.equal(displayServer("https://hum.example.test"), "hum.example.test");
    assert.equal(displayServer("http://10.0.0.5:4000"), "http://10.0.0.5:4000");
  });
});

describe("device id", () => {
  const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it("uses randomUUID, then getRandomValues, then Math.random", () => {
    assert.equal(
      newDeviceId({ randomUUID: () => "from-crypto" }),
      "from-crypto",
    );
    const filled = newDeviceId({
      getRandomValues: (a) => a.fill(0xff),
    });
    assert.equal(filled, "ffffffff-ffff-4fff-bfff-ffffffffffff");
    assert.match(newDeviceId({}), UUID);
  });
});

describe("one sync store per person and server (Foundation rule 8)", () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it("names a store by a short hash of the server and the person id", () => {
    const name = storeFileName(HUM_CLOUD, "6f1c-p-1");
    assert.match(name, /^hum-sync-[0-9a-f]{8}-6f1c-p-1\.db$/);
    assert.equal(storeFileName(HUM_CLOUD, "6f1c-p-1"), name);
    assert.notEqual(
      storeFileName("https://hum.example.test", "6f1c-p-1"),
      name,
    );
    assert.notEqual(storeFileName(HUM_CLOUD, "6f1c-p-2"), name);
    assert.equal(
      storeFileName(HUM_CLOUD, "../x"),
      storeFileName(HUM_CLOUD, "x"),
    );
  });

  it("preserves a refused change across a lost session and restart, only for its owner", async () => {
    dir = mkdtempSync(join(tmpdir(), "hum-mobile-"));
    const open = (personId: string) =>
      DeviceStore.open(
        nodeSqliteDriver(
          join(dir as string, storeFileName(HUM_CLOUD, personId)),
        ),
      );
    const dana = open(profile.view.person.id);
    dana.create("site", "s-1", { name: "Queued while offline" });
    const [saved] = dana.outbox();
    assert.ok(saved);
    let state: AppState = signedIn;
    const refused = () =>
      Promise.reject(new TransportError("Access ended", 401, "session_ended"));
    const transport = watchSession(
      { push: refused, pull: refused },
      (error) => {
        state = reduce(state, { type: "session-lost", error });
      },
    );
    assert.equal(await new SyncEngine(dana, transport).push(), false);
    assert.equal(state.kind, "session-ended");
    dana.close();

    const marcus = open("p-marcus");
    assert.equal(marcus.pendingCount(), 0);
    assert.deepEqual(marcus.outbox(), []);
    marcus.close();

    const danaAgain = open(profile.view.person.id);
    assert.deepEqual(danaAgain.oldestQueuedPerRecord(10), [saved.change]);
    danaAgain.close();
  });
});

describe("watching sync for a lost session", () => {
  const failing = (err: Error) => ({
    push: () => Promise.reject(err),
    pull: () => Promise.reject(err),
  });

  it("reports session_ended and signed_out from a 401, and rethrows", async () => {
    const seen: string[] = [];
    const ended = watchSession(
      failing(new TransportError("401", 401, "session_ended")),
      (e) => seen.push(e),
    );
    await assert.rejects(ended.push({ changes: [] }), TransportError);
    const out = watchSession(
      failing(new TransportError("401", 401, "signed_out")),
      (e) => seen.push(e),
    );
    await assert.rejects(out.pull({ cursors: {} }), TransportError);
    assert.deepEqual(seen, ["session_ended", "signed_out"]);
  });

  it("changes nothing for a dropped connection", async () => {
    const seen: string[] = [];
    const t = watchSession(failing(new TransportError("no answer")), (e) =>
      seen.push(e),
    );
    await assert.rejects(t.push({ changes: [] }), TransportError);
    assert.deepEqual(seen, []);
  });
});

describe("live shell status", () => {
  it("shows No connection when opened with pending changes and no signal", () => {
    assert.deepEqual(
      liveStatus({
        pending: 3,
        connection: "offline",
        syncedAt: 0,
        uploading: null,
        failureId: null,
        now: 99_000,
      }),
      {
        sync: { kind: "no-connection" },
        connection: "offline",
        syncError: null,
      },
    );
  });

  it("shows when it last synced when nothing waits", () => {
    assert.deepEqual(
      liveStatus({
        pending: 0,
        connection: "online",
        syncedAt: 0,
        uploading: null,
        failureId: null,
        now: 120_000,
      }).sync,
      { kind: "synced", ago: { seconds: 120 } },
    );
    assert.deepEqual(
      liveStatus({
        pending: 0,
        connection: "online",
        syncedAt: null,
        uploading: null,
        failureId: null,
        now: 1,
      }).sync,
      { kind: "saved-on-device" },
    );
  });

  it("shows the sync error, with what waits, when the last sync failed", () => {
    const status = (failureId: number | null) =>
      liveStatus({
        pending: 2,
        uploading: null,
        connection: "online",
        syncedAt: 0,
        failureId,
        now: 1,
      });
    assert.deepEqual(status(4), {
      sync: { kind: "queued", count: 2 },
      connection: "online",
      syncError: { failureId: 4, queued: 2 },
    });
    assert.equal(status(null).syncError, null);
  });

  it("shows Uploading while connected and No connection when the lane is offline", () => {
    const status = (connection: "online" | "offline") =>
      liveStatus({
        pending: 2,
        uploading: { done: 1, total: 3 },
        connection,
        syncedAt: 0,
        failureId: null,
        now: 1,
      });
    assert.deepEqual(status("online"), {
      sync: { kind: "uploading", done: 1, total: 3 },
      connection: "online",
      syncError: null,
    });
    assert.deepEqual(status("offline"), {
      sync: { kind: "no-connection" },
      connection: "offline",
      syncError: null,
    });
  });

  it("shows the highest-priority state when several apply", () => {
    const sync = (input: Partial<Parameters<typeof liveStatus>[0]>) =>
      liveStatus({
        pending: 0,
        uploading: null,
        connection: "online",
        syncedAt: 0,
        failureId: null,
        now: 1,
        ...input,
      }).sync;
    const uploading = { done: 0, total: 3 };
    assert.deepEqual(
      sync({
        pending: 3,
        saved: 1,
        uploading,
        connection: "offline",
        needsReview: 2,
      }),
      { kind: "needs-review", count: 2 },
    );
    assert.deepEqual(
      sync({ pending: 3, saved: 1, uploading, connection: "offline" }),
      { kind: "no-connection" },
    );
    assert.deepEqual(sync({ pending: 3, saved: 1, uploading }), {
      kind: "uploading",
      ...uploading,
    });
    assert.deepEqual(sync({ pending: 3, saved: 1 }), {
      kind: "queued",
      count: 2,
    });
    assert.deepEqual(sync({ pending: 1, saved: 1 }), {
      kind: "saved-on-device",
    });
    assert.deepEqual(sync({}), {
      kind: "synced",
      ago: "just-now",
    });
  });

  it("keeps a dismissed sync error hidden when a re-render builds a fresh status", () => {
    const render = (failureId: number) =>
      liveStatus({
        pending: 1,
        uploading: null,
        connection: "online",
        syncedAt: 0,
        failureId,
        now: 1,
      });
    const shown = shownSyncError(render(7), null);
    assert.deepEqual(shown, { failureId: 7, queued: 1 });
    assert.equal(shownSyncError(render(7), 7), null);
    assert.deepEqual(shownSyncError(render(8), 7), { failureId: 8, queued: 1 });
  });
});
