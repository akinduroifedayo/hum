import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LinkInfo, SessionView } from "@hum/session";
import type { Result, SetupState } from "../src/auth-api.ts";
import {
  type AuthEvent,
  type AuthState,
  authReducer,
  canSignIn,
  type FirstRunScreen,
  firstRunNote,
  initialAuthState,
  type LinkScreen,
  linkKind,
  linkRequest,
  type SignInScreen,
  setupRequest,
  setupWaitsForConnection,
  signedOutStatus,
  signInText,
} from "../src/auth-model.ts";
import type { Remembered } from "../src/device.ts";

const view: SessionView = {
  person: {
    id: "p1",
    name: "Dana Reyes",
    email: "dana@northfieldfoods.example",
  },
  organisation: { id: "o1", name: "Northfield Foods", units: "us" },
  company_role: "Admin",
  sites: [
    {
      id: "s1",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
      roles: ["Admin"],
    },
  ],
};

const remembered: Remembered = {
  organisation: "Northfield Foods",
  email: "dana@northfieldfoods.example",
  name: "Dana Reyes",
};

const defaults = { timeZone: "America/Chicago", currency: "USD" };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const noConnection = { ok: false, error: { error: "no_connection" } } as const;

function run(state: AuthState, ...events: AuthEvent[]): AuthState {
  return events.reduce(authReducer, state);
}

function booted(
  setup: Result<SetupState>,
  session: Result<SessionView> | null,
  from: Remembered | null = null,
): AuthState {
  return run(initialAuthState(from), {
    type: "booted",
    setup,
    session,
    defaults,
  });
}

/** Past the choice, on the first step of Start fresh. */
const freshStart = (): AuthState =>
  run(booted(ok("new"), null), { type: "setup_choice_made" });

function signIn(state: AuthState): SignInScreen {
  assert.equal(state.screen.kind, "sign_in");
  return state.screen as SignInScreen;
}

function firstRun(state: AuthState): FirstRunScreen {
  assert.equal(state.screen.kind, "first_run");
  return state.screen as FirstRunScreen;
}

const edit = (field: "email" | "password", value: string): AuthEvent => ({
  type: "sign_in_edited",
  field,
  value,
});

const reread = (
  { signInId }: AuthState,
  result: Result<SessionView>,
): AuthEvent => ({ type: "session_reread", signInId, result });

describe("restoring from an export (#1487)", () => {
  it("opens from the choice, and Back keeps what was chosen", () => {
    const restoring = run(
      booted(ok("new"), null),
      { type: "setup_choice_picked", choice: "restore" },
      { type: "setup_choice_made" },
    );
    assert.equal(restoring.screen.kind, "restore");
    const { screen } = run(restoring, { type: "restore_back" });
    assert.equal(screen.kind === "setup_choice" && screen.choice, "restore");
  });

  it("opens straight away in a browser that has one, then opens Hum afresh", () => {
    const event = { type: "booted", session: null, restore: true, defaults };
    const refused = { ok: false, error: { error: "signed_out" } } as const;
    for (const [setup, session] of [
      ["new", null],
      ["ready", refused],
    ] as const) {
      const state = run(initialAuthState(null), {
        ...event,
        setup: ok(setup),
        session,
      } as AuthEvent);
      assert.equal(state.screen.kind, "restore", setup);
      const over = run(state, { type: "restore_over" });
      assert.deepEqual([over.booted, over.screen.kind], [false, "loading"]);
      const back = run(over, {
        type: "booted",
        setup: ok("ready"),
        session: ok(view),
        defaults,
      });
      assert.equal(back.screen.kind, "signed_in");
    }
  });
});

describe("opening Hum", () => {
  it("starts on first run when the server is new, with the browser's zone and currency", () => {
    const opened = booted(ok("new"), null);
    assert.equal(
      opened.screen.kind === "setup_choice" && opened.screen.choice,
      "fresh",
    );
    const screen = firstRun(run(opened, { type: "setup_choice_made" }));
    assert.equal(screen.step, 1);
    assert.equal(screen.form.timeZone, "America/Chicago");
    assert.equal(screen.form.currency, "USD");
  });

  it("goes straight to the shell with a live session, without the signed-in moment", () => {
    const state = booted(ok("ready"), ok(view));
    assert.equal(state.screen.kind, "signed_in");
    assert.equal(
      state.screen.kind === "signed_in" && state.screen.leaving,
      null,
    );
    assert.deepEqual(state.remembered, remembered);
  });

  it("shows sign in when nobody is signed in, titled for Hum on a new browser", () => {
    const state = booted(ok("ready"), {
      ok: false,
      error: { error: "signed_out" },
    });
    const text = signInText(signIn(state), state.remembered);
    assert.equal(text.title, "Sign in to Hum");
    assert.equal(text.help, "Use the email your admin added you with.");
    assert.deepEqual(text.foot, {
      text: "New to Hum? Ask your admin for an invite link.",
      action: null,
    });
  });

  it("names the organisation only when this browser signed in before", () => {
    const state = booted(
      ok("ready"),
      { ok: false, error: { error: "signed_out" } },
      remembered,
    );
    assert.equal(
      signInText(signIn(state), state.remembered).title,
      "Sign in to Northfield Foods",
    );
    assert.equal(signIn(state).email, "", "a fresh sign-in is never prefilled");
  });

  it("an ended session prefills the email and offers a different one", () => {
    const state = booted(
      ok("ready"),
      { ok: false, error: { error: "session_ended" } },
      remembered,
    );
    const screen = signIn(state);
    assert.equal(screen.arrival, "session_ended");
    assert.equal(screen.email, "dana@northfieldfoods.example");
    assert.deepEqual(signInText(screen, state.remembered), {
      title: "Your session ended",
      help: "This device hasn’t connected to Hum for 30 days. Sign in to Northfield Foods again to carry on.",
      foot: {
        text: "Not Dana?",
        action: "Sign in with a different email.",
      },
    });

    const other = signIn(run(state, { type: "different_email" }));
    assert.equal(other.arrival, "fresh");
    assert.equal(other.email, "");
  });

  it("with no connection shows sign in with the note, and tries again later", () => {
    const state = booted(noConnection, null);
    assert.equal(state.booted, false);
    assert.deepEqual(signIn(state).note, { kind: "no_connection" });
    assert.equal(signedOutStatus(state, true), "No connection");

    const typed = run(state, edit("email", "dana@northfieldfoods.example"));
    const retried = run(typed, {
      type: "booted",
      setup: ok("ready"),
      session: { ok: false, error: { error: "signed_out" } },
      defaults,
    });
    assert.equal(retried.booted, true);
    assert.equal(signIn(retried).email, "dana@northfieldfoods.example");
    assert.equal(signIn(retried).note, null);
    assert.equal(signedOutStatus(retried, true), null);
    assert.equal(signedOutStatus(retried, false), "No connection");
  });
});

describe("signing in", () => {
  const start = () =>
    run(
      booted(ok("ready"), { ok: false, error: { error: "signed_out" } }),
      edit("email", "Dana@NorthfieldFoods.example"),
      edit("password", "wrong password!"),
    );

  it("is busy while the answer is out, then lands signed in with the sheet leaving", () => {
    const sent = run(start(), { type: "sign_in_sent" });
    assert.equal(signIn(sent).busy, true);
    assert.equal(canSignIn(signIn(sent)), false);

    const done = run(sent, { type: "sign_in_answered", result: ok(view) });
    assert.equal(done.screen.kind, "signed_in");
    if (done.screen.kind !== "signed_in") return;
    assert.equal(done.screen.leaving?.kind, "sign_in");
    assert.equal(done.screen.toast, null);
    assert.deepEqual(done.remembered, remembered);

    const after = run(done, { type: "entered" });
    assert.equal(
      after.screen.kind === "signed_in" && after.screen.leaving,
      null,
    );
  });

  it("wrong details keep both fields and clear on the next edit", () => {
    const wrong = run(
      start(),
      { type: "sign_in_sent" },
      {
        type: "sign_in_answered",
        result: { ok: false, error: { error: "wrong_details" } },
      },
    );
    assert.deepEqual(signIn(wrong).note, { kind: "wrong_details" });
    assert.equal(signIn(wrong).password, "wrong password!");
    assert.equal(canSignIn(signIn(wrong)), true);
    assert.equal(signIn(run(wrong, edit("password", "x"))).note, null);
  });

  it("a pause clears the password and holds the primary until the email changes", () => {
    const paused = run(
      start(),
      { type: "sign_in_sent" },
      {
        type: "sign_in_answered",
        result: { ok: false, error: { error: "paused" } },
      },
    );
    const screen = signIn(paused);
    assert.deepEqual(screen.note, {
      kind: "paused",
      email: "dana@northfieldfoods.example",
    });
    assert.equal(screen.password, "");
    assert.equal(canSignIn(screen), false);
    assert.equal(signIn(run(paused, { type: "sign_in_sent" })).busy, false);

    const typedPassword = run(paused, edit("password", "another try"));
    assert.equal(canSignIn(signIn(typedPassword)), false);
    const sameEmail = run(
      paused,
      edit("email", " dana@northfieldfoods.example "),
    );
    assert.equal(canSignIn(signIn(sameEmail)), false);
    const otherEmail = run(
      paused,
      edit("email", "marcus@northfieldfoods.example"),
    );
    assert.equal(canSignIn(signIn(otherEmail)), true);
  });

  it("dismissing the pause lets the same email retry without retaining the password", () => {
    const paused = run(
      start(),
      { type: "sign_in_sent" },
      {
        type: "sign_in_answered",
        result: { ok: false, error: { error: "paused" } },
      },
    );
    const retry = run(paused, edit("password", "another try"), {
      type: "paused_sign_in_retried",
    });
    assert.equal(signIn(retry).email, signIn(paused).email);
    assert.equal(signIn(retry).password, "");
    assert.equal(canSignIn(signIn(retry)), true);
  });

  it("no connection shows the neutral note and keeps what was typed", () => {
    const state = run(
      start(),
      { type: "sign_in_sent" },
      {
        type: "sign_in_answered",
        result: noConnection,
      },
    );
    assert.deepEqual(signIn(state).note, { kind: "no_connection" });
    assert.equal(signIn(state).password, "wrong password!");
    assert.equal(signedOutStatus(state, true), "No connection");
  });

  it("forgot password goes there and back with the email kept", () => {
    const forgot = run(start(), { type: "forgot_opened" });
    assert.equal(forgot.screen.kind, "forgot");
    const back = signIn(run(forgot, { type: "forgot_closed" }));
    assert.equal(back.email, "Dana@NorthfieldFoods.example");
  });
});

describe("first run", () => {
  const filled = {
    organisation: "Northfield Foods",
    name: "Dana Reyes",
    email: "dana@northfieldfoods.example",
    password: "a long enough passphrase",
    siteName: "Dallas Plant 02",
    siteCode: "d02",
  };

  function fill(state: AuthState, fields: Partial<typeof filled>): AuthState {
    return run(
      state,
      ...Object.entries(fields).map(
        ([field, value]): AuthEvent => ({
          type: "setup_edited",
          field: field as keyof typeof filled,
          value,
        }),
      ),
    );
  }

  const onStep3 = () =>
    run(
      fill(freshStart(), filled),
      { type: "setup_next" },
      { type: "setup_next" },
    );

  it("checks each step before moving on, and an edit clears the problem", () => {
    const empty = run(freshStart(), { type: "setup_next" });
    assert.equal(firstRun(empty).step, 1);
    assert.deepEqual(firstRun(empty).problem, {
      field: "organisation.name",
      problem: "blank",
    });
    const named = fill(empty, { organisation: "Northfield Foods" });
    assert.equal(firstRun(named).problem, null);

    const step2 = run(named, { type: "setup_next" });
    assert.equal(firstRun(step2).step, 2);
    const short = run(fill(step2, { ...filled, password: "short" }), {
      type: "setup_next",
    });
    assert.equal(firstRun(short).step, 2);
    assert.deepEqual(firstRun(short).problem, {
      field: "admin.password",
      problem: "password_too_short",
    });
  });

  it("goes back a step without losing what was typed", () => {
    const back = run(onStep3(), { type: "setup_back" });
    assert.equal(firstRun(back).step, 2);
    assert.equal(firstRun(back).form.organisation, "Northfield Foods");
    const first = run(back, { type: "setup_back" }, { type: "setup_back" });
    assert.equal(firstRun(first).step, 1);
  });

  it("refuses a short code outside 2–4 characters and a zone that names nothing", () => {
    const longCode = run(fill(onStep3(), { siteCode: "DALLAS" }), {
      type: "setup_next",
    });
    assert.deepEqual(firstRun(longCode).problem, {
      field: "site.code",
      problem: "bad_code",
    });
    assert.equal(firstRun(longCode).busy, false);

    const noZone = run(
      onStep3(),
      { type: "setup_edited", field: "timeZone", value: "" },
      { type: "setup_next" },
    );
    assert.deepEqual(firstRun(noZone).problem, {
      field: "site.time_zone",
      problem: "blank",
    });
  });

  it("sends the whole form as web and lands on the shell with the set-up toast", () => {
    const sending = run(onStep3(), { type: "setup_next" });
    assert.equal(firstRun(sending).busy, true);
    assert.deepEqual(setupRequest(firstRun(sending).form, "d1"), {
      organisation: { name: "Northfield Foods", units: "us" },
      admin: {
        name: "Dana Reyes",
        email: "dana@northfieldfoods.example",
        password: "a long enough passphrase",
      },
      site: {
        name: "Dallas Plant 02",
        code: "d02",
        time_zone: "America/Chicago",
        currency: "USD",
      },
      client: "web",
      device_id: "d1",
    });

    const done = run(sending, { type: "setup_answered", result: ok(view) });
    assert.equal(done.screen.kind, "signed_in");
    if (done.screen.kind !== "signed_in") return;
    assert.deepEqual(done.screen.toast, {
      id: 1,
      text: "Northfield Foods and Dallas Plant 02 are set up.",
      done: true,
    });
    assert.equal(done.screen.leaving?.kind, "first_run");
    assert.deepEqual(done.remembered, remembered);
  });

  it("starts on US units and sends the units picked (Foundation rule 12)", () => {
    const fresh = freshStart();
    assert.equal(firstRun(fresh).form.units, "us");
    const sending = run(
      fill(fresh, filled),
      { type: "units_picked", units: "metric" },
      { type: "setup_next" },
      { type: "setup_next" },
      { type: "setup_next" },
    );
    assert.deepEqual(setupRequest(firstRun(sending).form, "d1").organisation, {
      name: "Northfield Foods",
      units: "metric",
    });
    const refused = run(sending, {
      type: "setup_answered",
      result: {
        ok: false,
        error: {
          error: "invalid",
          field: "organisation.units",
          problem: "bad_units",
        },
      },
    });
    assert.equal(firstRun(refused).step, 1);
  });

  it("takes the person back to the step whose field the server refused", () => {
    const refused = run(
      onStep3(),
      { type: "setup_next" },
      {
        type: "setup_answered",
        result: {
          ok: false,
          error: {
            error: "invalid",
            field: "admin.password",
            problem: "password_leaked",
          },
        },
      },
    );
    const screen = firstRun(refused);
    assert.equal(screen.step, 2);
    assert.equal(screen.busy, false);
    assert.deepEqual(screen.problem, {
      field: "admin.password",
      problem: "password_leaked",
    });
  });

  it("keeps the form on no connection, and goes to sign in when someone else set up first", () => {
    const offline = run(
      onStep3(),
      { type: "setup_next" },
      {
        type: "setup_answered",
        result: noConnection,
      },
    );
    assert.deepEqual(firstRun(offline).note, { kind: "no_connection" });
    assert.equal(firstRun(offline).step, 3);
    assert.equal(signedOutStatus(offline, true), "No connection");

    const taken = run(
      onStep3(),
      { type: "setup_next" },
      {
        type: "setup_answered",
        result: { ok: false, error: { error: "already_set_up" } },
      },
    );
    assert.equal(signIn(taken).arrival, "fresh");
  });

  it("holds Create with the no-connection note while offline, and only on the last step", () => {
    const step3 = firstRun(onStep3());
    assert.equal(setupWaitsForConnection(step3, false), true);
    assert.deepEqual(firstRunNote(step3, false), { kind: "no_connection" });
    assert.equal(setupWaitsForConnection(step3, true), false);
    assert.equal(firstRunNote(step3, true), null);

    const step2 = firstRun(run(onStep3(), { type: "setup_back" }));
    assert.equal(setupWaitsForConnection(step2, false), false);
    assert.equal(firstRunNote(step2, false), null);
  });

  it("clears a missed request's no-connection note on reconnect, keeping the form and sending nothing", () => {
    const missed = run(
      onStep3(),
      { type: "setup_next" },
      { type: "setup_answered", result: noConnection },
    );
    const back = firstRun(run(missed, { type: "reconnected" }));
    assert.equal(back.note, null);
    assert.equal(back.busy, false);
    assert.equal(back.step, 3);
    assert.deepEqual(back.form, firstRun(missed).form);

    const failed = run(
      onStep3(),
      { type: "setup_next" },
      {
        type: "setup_answered",
        result: { ok: false, error: { error: "server_error", status: 503 } },
      },
    );
    assert.deepEqual(firstRunNote(firstRun(failed), false), {
      kind: "no_connection",
    });
    const still = firstRun(run(failed, { type: "reconnected" }));
    assert.deepEqual(firstRunNote(still, true), { kind: "server_error" });
    assert.equal(setupWaitsForConnection(still, true), false);
  });
});

describe("signing out", () => {
  const signedIn = () => booted(ok("ready"), ok(view));

  it("lands on sign in with the signed-out line, still naming the organisation", () => {
    const out = run(signedIn(), {
      type: "sign_out_answered",
      result: ok(null),
    });
    const screen = signIn(out);
    assert.equal(screen.arrival, "signed_out");
    assert.deepEqual(signInText(screen, out.remembered), {
      title: "Sign in to Northfield Foods",
      help: "You signed out. Sign in again when you’re ready.",
      foot: {
        text: "New to Hum? Ask your admin for an invite link.",
        action: null,
      },
    });
  });

  it("stays signed in with a toast when the server can't be reached", () => {
    const state = run(signedIn(), {
      type: "sign_out_answered",
      result: noConnection,
    });
    assert.equal(state.screen.kind, "signed_in");
    assert.deepEqual(state.screen.kind === "signed_in" && state.screen.toast, {
      id: 1,
      text: "Signing out needs a connection. Check Wi-Fi or the network, then try again.",
      done: false,
    });
  });
});

describe("the open site", () => {
  const site = (id: string, code: string, name: string) => ({
    id,
    code,
    name,
    time_zone: "America/Chicago",
    currency: "USD",
    roles: ["Admin" as const],
  });
  const dallas = site("s1", "D02", "Dallas Plant 02");
  const tulsa = site("s2", "T01", "Tulsa Plant 01");
  const twoSites: SessionView = { ...view, sites: [dallas, tulsa] };

  const signInWith = (session: SessionView, lastSite: string | null) =>
    run(
      initialAuthState(remembered, lastSite),
      {
        type: "booted",
        setup: ok("ready"),
        session: { ok: false, error: { error: "signed_out" } },
        defaults,
      },
      edit("email", "dana@northfieldfoods.example"),
      edit("password", "a long enough password"),
      { type: "sign_in_sent" },
      { type: "sign_in_answered", result: ok(session) },
    );
  const screenOf = (state: AuthState) => {
    assert.equal(state.screen.kind, "signed_in");
    return state.screen as Extract<AuthState["screen"], { kind: "signed_in" }>;
  };

  it("asks which site after a sign-in with more than one, the sheet not leaving yet", () => {
    const state = signInWith(twoSites, "s2");
    assert.equal(screenOf(state).site, null);
    assert.equal(screenOf(state).leaving, null);
    assert.equal(state.lastSite, "s2");
  });

  it("goes straight in after a sign-in with one site", () => {
    const state = signInWith(view, "gone");
    assert.equal(screenOf(state).site, "s1");
    assert.equal(screenOf(state).leaving?.kind, "sign_in");
    assert.equal(state.lastSite, "s1");
  });

  it("opens the chosen site and plays the signed-in moment from the chooser", () => {
    const state = run(signInWith(twoSites, null), {
      type: "site_opened",
      site: "s2",
    });
    assert.equal(screenOf(state).site, "s2");
    assert.deepEqual(screenOf(state).leaving, { kind: "choose_site" });
    assert.equal(state.lastSite, "s2");
  });

  it("ignores a site the person can't open", () => {
    const state = signInWith(twoSites, null);
    assert.equal(run(state, { type: "site_opened", site: "nope" }), state);
  });

  it("reopens the last site on a reload with a session, with no chooser", () => {
    const state = run(initialAuthState(remembered, "s2"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    assert.equal(screenOf(state).site, "s2");
    assert.equal(screenOf(state).leaving, null);
  });

  it("falls back to the first site when the last one is no longer the person's", () => {
    const state = run(initialAuthState(remembered, "s9"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    assert.equal(screenOf(state).site, "s1");
    assert.equal(state.lastSite, "s1");
  });

  it("switches between sites and remembers the switch", () => {
    const open = run(initialAuthState(remembered, "s1"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    const switched = run(open, { type: "site_opened", site: "s2" });
    assert.equal(screenOf(switched).site, "s2");
    assert.equal(screenOf(switched).leaving, null);
    assert.equal(switched.lastSite, "s2");
  });

  it("keeps the open site through a reread that edits its code", () => {
    const open = run(initialAuthState(remembered, "s2"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    const renamed: SessionView = {
      ...twoSites,
      sites: [dallas, { ...tulsa, code: "T1" }],
    };
    const state = run(open, reread(open, ok(renamed)));
    assert.equal(screenOf(state).site, "s2");
    assert.equal(screenOf(state).view, renamed);
  });

  it("adds a new site from a reread and stays on the open one", () => {
    const open = run(initialAuthState(remembered, "s1"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(view),
      defaults,
    });
    const state = run(open, reread(open, ok(twoSites)));
    assert.equal(screenOf(state).site, "s1");
    assert.equal(screenOf(state).view.sites.length, 2);
  });

  it("signs out on a reread the server refuses, and keeps going without a connection", () => {
    const open = run(initialAuthState(remembered, "s1"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    assert.equal(run(open, reread(open, noConnection)), open);
    const ended = run(
      open,
      reread(open, { ok: false, error: { error: "session_ended" } }),
    );
    assert.equal(signIn(ended).arrival, "session_ended");
  });

  it("shows a guest whose access ended why, with no work in the signed-out view (#176)", () => {
    const open = run(initialAuthState(remembered, "s1"), {
      type: "booted",
      setup: ok("ready"),
      session: ok(twoSites),
      defaults,
    });
    const ended = run(
      open,
      reread(open, {
        ok: false,
        error: { error: "guest_access_ended", reason: "last_work_closed" },
      }),
    );
    const screen = signIn(ended);
    assert.equal(screen.arrival, "guest_ended");
    const text = signInText(screen, remembered);
    assert.equal(text.title, "Your guest access ended");
    assert.match(text.help, /last assigned work order was closed/);
  });
});

describe("invite and reset links", () => {
  const linkOk = <T>(value: T) => ({ ok: true, value }) as const;
  const route = { kind: "invite", token: "7Q4M-XK2P-91RD-3FZA" } as const;
  const info: Extract<LinkInfo, { state: "ok" }> = {
    state: "ok",
    kind: "invite",
    organisation: { name: "Northfield Foods" },
    person: {
      name: "Marcus Bell",
      email: "marcus.bell@northfieldfoods.example",
    },
    added_by: "Dana Reyes",
    first_site: { name: "Dallas Plant 02", roles: ["Technician"] },
  };
  const opened = () => initialAuthState(null, null, route);
  const linkOf = (state: AuthState): LinkScreen => {
    assert.equal(state.screen.kind, "link");
    return state.screen as LinkScreen;
  };
  const form = run(opened(), { type: "link_read", result: linkOk(info) });
  const typed = run(form, {
    type: "link_edited",
    field: "password",
    value: "a long new password",
  });

  it("reads the link before anything boots, and ignores the boot answer", () => {
    assert.deepEqual(linkOf(opened()).step, { kind: "reading", note: null });
    const booted = run(opened(), {
      type: "booted",
      setup: ok("ready"),
      session: ok(view),
      defaults,
    });
    assert.equal(booted.screen.kind, "link");
    assert.equal(linkKind(linkOf(form)), "invite");
  });

  it("goes straight to the broken link screen for a path with no token", () => {
    const state = initialAuthState(null, null, { kind: "reset", token: null });
    assert.deepEqual(linkOf(state).step, { kind: "broken" });
    assert.equal(linkKind(linkOf(state)), "reset");
  });

  it("shows one broken screen for an expired, used or unknown link", () => {
    for (const read of [
      {
        state: "expired",
        kind: "invite",
        organisation: { name: "N" },
      } as const,
      { state: "used_or_unknown" } as const,
    ]) {
      const state = run(opened(), { type: "link_read", result: linkOk(read) });
      assert.deepEqual(linkOf(state).step, { kind: "broken" });
    }
  });

  it("keeps reading with a note when there is no connection", () => {
    const state = run(opened(), { type: "link_read", result: noConnection });
    assert.deepEqual(linkOf(state).step, {
      kind: "reading",
      note: { kind: "no_connection" },
    });
    assert.equal(signedOutStatus(state, true), "No connection");
    assert.equal(
      linkOf(run(state, { type: "link_read", result: linkOk(info) })).step.kind,
      "form",
    );
  });

  it("checks the new-password rule before sending", () => {
    const blank = run(form, { type: "link_sent" });
    const step = linkOf(blank).step;
    assert.deepEqual(step.kind === "form" && step.problem, {
      field: "password",
      problem: "blank",
    });
    const short = run(
      form,
      { type: "link_edited", field: "password", value: "short" },
      {
        type: "link_sent",
      },
    );
    const shortStep = linkOf(short).step;
    assert.deepEqual(shortStep.kind === "form" && shortStep.problem, {
      field: "password",
      problem: "password_too_short",
    });
    const sent = linkOf(run(typed, { type: "link_sent" })).step;
    assert.equal(sent.kind === "form" && sent.busy, true);
  });

  it("shows the leaked-password problem under the field", () => {
    const state = run(
      typed,
      { type: "link_sent" },
      {
        type: "link_answered",
        result: {
          ok: false,
          error: {
            error: "invalid",
            field: "password",
            problem: "password_leaked",
          },
        },
      },
    );
    const step = linkOf(state).step;
    assert.deepEqual(step.kind === "form" && step.problem, {
      field: "password",
      problem: "password_leaked",
    });
    assert.equal(step.kind === "form" && step.busy, false);
    const edited = linkOf(
      run(state, { type: "link_edited", field: "password", value: "x" }),
    ).step;
    assert.equal(edited.kind === "form" && edited.problem, null);
  });

  it("starts the invitee's name from the link and sends it as edited", () => {
    const step = linkOf(typed).step;
    assert.equal(step.kind === "form" && step.name, "Marcus Bell");
    const renamed = run(typed, {
      type: "link_edited",
      field: "name",
      value: "Marcus Bell-Okafor",
    });
    const renamedStep = linkOf(renamed).step;
    assert.ok(renamedStep.kind === "form");
    assert.deepEqual(linkRequest(renamedStep), {
      password: "a long new password",
      name: "Marcus Bell-Okafor",
    });
  });

  it("asks for a name before the password, and shows the server's name problem", () => {
    const blank = run(
      typed,
      { type: "link_edited", field: "name", value: "  " },
      { type: "link_sent" },
    );
    const step = linkOf(blank).step;
    assert.deepEqual(step.kind === "form" && step.problem, {
      field: "name",
      problem: "blank",
    });
    assert.equal(step.kind === "form" && step.busy, false);
    const refused = run(
      typed,
      { type: "link_sent" },
      {
        type: "link_answered",
        result: {
          ok: false,
          error: { error: "invalid", field: "name", problem: "too_long" },
        },
      },
    );
    const refusedStep = linkOf(refused).step;
    assert.deepEqual(refusedStep.kind === "form" && refusedStep.problem, {
      field: "name",
      problem: "too_long",
    });
  });

  it("sends no name from a reset link", () => {
    const reset = run(
      initialAuthState(null, null, { ...route, kind: "reset" }),
      { type: "link_read", result: linkOk({ ...info, kind: "reset" }) },
      { type: "link_edited", field: "name", value: "" },
      { type: "link_edited", field: "password", value: "a long new password" },
      { type: "link_sent" },
    );
    const step = linkOf(reset).step;
    assert.ok(step.kind === "form" && step.busy, "a blank name is no problem");
    assert.deepEqual(linkRequest(step), { password: "a long new password" });
  });

  it("turns a link that stopped working while open into the broken screen", () => {
    const state = run(
      typed,
      { type: "link_sent" },
      {
        type: "link_answered",
        result: { ok: false, error: { error: "expired" } },
      },
    );
    assert.deepEqual(linkOf(state).step, { kind: "broken" });
  });

  it("signs in like sign-in once the password is set", () => {
    const state = run(
      typed,
      { type: "link_sent" },
      {
        type: "link_answered",
        result: linkOk(view),
      },
    );
    assert.equal(state.booted, true);
    assert.equal(state.screen.kind, "signed_in");
    assert.equal(state.remembered?.organisation, "Northfield Foods");
  });

  it("leaves for sign-in and boots again from there", () => {
    const broken = initialAuthState(null, null, {
      kind: "invite",
      token: null,
    });
    const left = run(broken, { type: "link_left" });
    assert.equal(signIn(left).arrival, "fresh");
    const booted = run(left, {
      type: "booted",
      setup: ok("ready"),
      session: { ok: false, error: { error: "signed_out" } },
      defaults,
    });
    assert.equal(booted.booted, true);
    assert.equal(booted.screen.kind, "sign_in");
  });
});
