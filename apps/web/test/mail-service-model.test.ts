import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { leaveIntro } from "../src/leave-guard.ts";
import {
  createMailServiceApi,
  type MailServiceView,
  type MailSettings,
} from "../src/mail-service-api.ts";
import { mailServiceCopy as words } from "../src/mail-service-copy.ts";
import {
  checkDraft,
  confirmLines,
  failedLoad,
  holdsUnsavedEdits,
  initialMailService,
  isDirty,
  type MailServiceAction,
  type MailServiceState,
  mailServiceReducer,
  mailServiceTray,
  mayManageMail,
  maySave,
  mayTest,
  mayTurnOff,
  passwordLine,
  saveBody,
  showsCancel,
  statusLine,
  testLine,
} from "../src/mail-service-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

// Fake values only: nothing here is a real server or credential.
const FAKE_PASSWORD = "fake-password";
const SITE = "Sample Plant";
const ZONE = "Europe/London";
const NOW = new Date("2026-12-09T12:00:00Z");

const SETTINGS: MailSettings = {
  host: "smtp.example.test",
  port: 587,
  security: "starttls",
  username: "mailer",
  from_name: "Sample Maintenance",
  from_address: "maintenance@example.test",
};

const off: MailServiceView = { status: "off", recipient: "admin@example.test" };

function on(
  overrides: Partial<Extract<MailServiceView, { status: "on" }>> = {},
): MailServiceView {
  return {
    status: "on",
    recipient: "admin@example.test",
    settings: SETTINGS,
    password_saved: true,
    lastSentAt: null,
    lastFailure: null,
    ...overrides,
  };
}

function run(...actions: MailServiceAction[]): MailServiceState {
  return actions.reduce(mailServiceReducer, initialMailService());
}

const loaded = (view: MailServiceView, ...rest: MailServiceAction[]) =>
  run({ type: "loaded", view }, ...rest);
const edit = (
  field: "host" | "port" | "username" | "password" | "fromName" | "fromAddress",
  value: string,
): MailServiceAction => ({ type: "edit", field, value });

describe("mail service status line", () => {
  it("says Off with the copied-link fallback", () => {
    const line = statusLine(off, SITE, ZONE, NOW);
    assert.equal(line.kind, "off");
    assert.equal(
      line.text,
      "Off · Nothing is emailed at Sample Plant. Invites and password resets use copied links.",
    );
  });

  it("says On with the last send time in site time, in mono", () => {
    const line = statusLine(
      on({ lastSentAt: "2026-12-09T09:41:00Z" }),
      SITE,
      ZONE,
      NOW,
    );
    assert.equal(line.kind, "on");
    assert.equal(line.text, "On · last email sent 09:41");
    assert.deepEqual(line.mono, ["09:41"]);
    assert.equal(
      statusLine(on(), SITE, ZONE, NOW).text,
      "On · no email sent yet",
    );
  });

  it("shows Last send failed with the delivery log's reason and hint", () => {
    const line = statusLine(
      on({
        lastSentAt: "2026-12-09T08:00:00Z",
        lastFailure: {
          at: "2026-12-09T10:12:00Z",
          reason: "auth",
          code: "535",
          server: null,
        },
      }),
      SITE,
      ZONE,
      NOW,
    );
    assert.equal(line.kind, "failed");
    assert.equal(line.text, "Last send failed · 10:12 today");
    assert.equal(
      line.kind === "failed" ? line.reason : null,
      "The server refused the username or password (535). Check the sign-in, or replace the password.",
    );
    assert.deepEqual(line.mono, ["535"]);
  });

  it("names the day when the failure was not today", () => {
    const line = statusLine(
      on({
        lastFailure: {
          at: "2026-12-07T10:12:00Z",
          reason: "timeout",
          code: null,
          server: null,
        },
      }),
      SITE,
      ZONE,
      NOW,
    );
    assert.equal(line.text, "Last send failed · Mon 7 Dec, 10:12");
  });

  it("gives the tray meta Off, On or Failed", () => {
    assert.equal(mailServiceTray(off), "Off");
    assert.equal(mailServiceTray(on()), "On");
    assert.equal(
      mailServiceTray(
        on({
          lastFailure: {
            at: NOW.toISOString(),
            reason: "connect",
            code: null,
            server: null,
          },
        }),
      ),
      "Failed",
    );
    assert.equal(mailServiceTray(null), null);
  });
});

describe("mail service form", () => {
  it("fills the port from Security, and the Admin can still type another", () => {
    let state = loaded(off);
    assert.equal(state.draft.security, "starttls");
    state = mailServiceReducer(state, { type: "security", value: "tls" });
    assert.equal(state.draft.port, "465");
    state = mailServiceReducer(state, { type: "security", value: "none" });
    assert.equal(state.draft.port, "25");
    state = mailServiceReducer(state, edit("port", "2525"));
    assert.equal(state.draft.port, "2525");
    state = mailServiceReducer(state, { type: "security", value: "starttls" });
    assert.equal(state.draft.port, "587");
  });

  it("keeps Save enabled on the untouched Off form and shows every field error", () => {
    const state = loaded(off);
    assert.equal(maySave(state, true), true);
    assert.equal(showsCancel(state), false);
    const errors = checkDraft(state);
    assert.deepEqual(errors.sort(), [
      "from_address",
      "from_name",
      "host",
      "port",
    ]);
    const shown = mailServiceReducer(state, {
      type: "invalid",
      fields: errors,
    });
    assert.equal(shown.errors.length, 4);
    assert.equal(words.summary(4), "Check the 4 fields marked above.");
    assert.equal(words.summary(1), "Check the 1 field marked above.");
  });

  it("enables Save on a saved setup only while something changed", () => {
    let state = loaded(on());
    assert.equal(isDirty(state), false);
    assert.equal(maySave(state, true), false);
    assert.equal(showsCancel(state), false);
    state = mailServiceReducer(state, edit("fromName", "Sample Team"));
    assert.equal(maySave(state, true), true);
    assert.equal(showsCancel(state), true);
    state = mailServiceReducer(state, { type: "cancel" });
    assert.equal(state.draft.fromName, "Sample Maintenance");
    assert.equal(maySave(state, true), false);
  });

  it("opening Replace alone is not a change", () => {
    const state = loaded(on(), { type: "replace" });
    assert.equal(isDirty(state), false);
    assert.equal(passwordLine(state).kind, "replacing");
    assert.equal(
      passwordLine(state).help,
      "Leave it empty to keep the saved password.",
    );
  });

  it("enables Send test email only with Host, Port and From address filled", () => {
    let state = loaded(off);
    assert.equal(mayTest(state, true), false);
    state = mailServiceReducer(state, edit("host", "smtp.example.test"));
    state = mailServiceReducer(state, { type: "security", value: "starttls" });
    assert.equal(mayTest(state, true), false);
    state = mailServiceReducer(
      state,
      edit("fromAddress", "maintenance@example.test"),
    );
    assert.equal(mayTest(state, true), true);
    state = mailServiceReducer(state, edit("port", " "));
    assert.equal(mayTest(state, true), false);
  });

  it("checks the port range and the address shape like the server", () => {
    let state = loaded(
      on(),
      edit("port", "70000"),
      edit("fromAddress", "nope"),
    );
    assert.deepEqual(checkDraft(state).sort(), ["from_address", "port"]);
    state = mailServiceReducer(state, edit("port", "25"));
    state = mailServiceReducer(state, edit("fromAddress", "a@example.test"));
    assert.deepEqual(checkDraft(state), []);
  });
});

describe("mail service sign-in", () => {
  it("is optional together: one filled needs the other", () => {
    const user = loaded(off, edit("username", "mailer"));
    assert.ok(checkDraft(user).includes("password"));
    assert.equal(
      words.errors.password(),
      "Enter the password too, or clear the username.",
    );
    const pass = loaded(off, edit("password", FAKE_PASSWORD));
    assert.ok(checkDraft(pass).includes("username"));
    assert.equal(
      words.errors.username(),
      "Enter the username too, or clear the password.",
    );
    const both = loaded(
      off,
      edit("username", "mailer"),
      edit("password", FAKE_PASSWORD),
    );
    assert.ok(
      !checkDraft(both).some((f) => f === "username" || f === "password"),
    );
    const neither = loaded(off);
    assert.ok(
      !checkDraft(neither).some((f) => f === "username" || f === "password"),
    );
  });

  it("shows a saved password as a line with no characters", () => {
    const line = passwordLine(loaded(on()));
    assert.equal(line.kind, "saved");
    assert.equal(
      line.help,
      "Hum stores it encrypted and never shows it again.",
    );
  });

  it("clearing Username with nothing typed warns that Saving removes the saved password", () => {
    const state = loaded(on(), edit("username", ""));
    const line = passwordLine(state);
    assert.equal(line.kind, "removes");
    assert.equal(line.help, "Saving removes the saved password.");
    assert.deepEqual(checkDraft(state), []);
    assert.equal(maySave(state, true), true);
    const body = saveBody(state.draft);
    assert.equal("username" in body, false);
    assert.equal("password" in body, false);
  });

  it("a replacement typed with Username empty is a pair error, not a removal", () => {
    const state = loaded(
      on(),
      edit("username", ""),
      { type: "replace" },
      edit("password", FAKE_PASSWORD),
    );
    const line = passwordLine(state);
    assert.equal(line.kind, "pair");
    assert.equal(
      line.help,
      "Username is empty: clearing this and saving removes the saved password.",
    );
    assert.deepEqual(checkDraft(state), ["username"]);
    const cleared = mailServiceReducer(state, edit("password", ""));
    assert.equal(passwordLine(cleared).kind, "removes");
  });

  it("keeps the saved password when Replace is open but empty", () => {
    const state = loaded(on(), { type: "replace" });
    assert.deepEqual(checkDraft(state), []);
    const body = saveBody(state.draft);
    assert.equal(body.username, "mailer");
    assert.equal("password" in body, false);
    const back = mailServiceReducer(state, { type: "keepSaved" });
    assert.equal(passwordLine(back).kind, "saved");
  });

  it("sends a typed password only in the request, and forgets it after saving", () => {
    let state = loaded(
      off,
      edit("username", "mailer"),
      edit("password", FAKE_PASSWORD),
    );
    assert.equal(saveBody(state.draft).password, FAKE_PASSWORD);
    state = mailServiceReducer(state, { type: "saving" });
    state = mailServiceReducer(state, { type: "saved", view: on() });
    assert.equal(state.draft.password, "");
    assert.equal(JSON.stringify(state).includes(FAKE_PASSWORD), false);
    assert.equal(passwordLine(state).kind, "saved");
    assert.equal(maySave(state, true), false);
  });

  it("explains a setup saved without sign-in", () => {
    const state = loaded(
      on({
        password_saved: false,
        settings: { ...SETTINGS, username: null },
      }),
    );
    const line = passwordLine(state);
    assert.equal(line.kind, "input");
    assert.equal(
      line.help,
      "No sign-in saved. Fill both fields only if your server asks for one.",
    );
    assert.equal(state.draft.username, "");
  });
});

describe("mail service test email", () => {
  it("shows the sent line, then clears it on a field change", () => {
    let state = loaded(on(), { type: "testing" });
    assert.equal(mayTest(state, true), false);
    assert.equal(maySave(state, true), false);
    state = mailServiceReducer(state, {
      type: "tested",
      result: {
        outcome: "sent",
        recipient: "admin@example.test",
        sentAt: "2026-12-09T09:41:00Z",
      },
    });
    assert.equal(
      testLine(state, ZONE)?.text,
      "Test email sent to admin@example.test at 09:41. Check that inbox (and its spam folder).",
    );
    state = mailServiceReducer(state, edit("host", "smtp2.example.test"));
    assert.equal(testLine(state, ZONE), null);
  });

  it("names the typed server in a failed test", () => {
    const state = loaded(
      on(),
      { type: "testing" },
      {
        type: "tested",
        result: {
          outcome: "failed",
          failure: { reason: "connect", code: null, server: null },
        },
      },
    );
    const line = testLine(state, ZONE);
    assert.equal(line?.kind, "failed");
    assert.equal(
      line?.text,
      "Hum couldn’t send the test. Hum couldn’t reach smtp.example.test:587. Check the host and port. Nothing changed.",
    );
    assert.deepEqual(line?.mono, ["smtp.example.test:587"]);
  });
});

describe("mail service turn off", () => {
  it("is offered only while set up and online", () => {
    assert.equal(mayTurnOff(loaded(off), true), false);
    assert.equal(mayTurnOff(loaded(on()), true), true);
    assert.equal(mayTurnOff(loaded(on()), false), false);
  });

  it("warns that waiting mail is dropped, and leaves the sentence out with none", () => {
    assert.deepEqual(confirmLines(SITE, 3), [
      "Hum deletes the mail server settings and saved password, and stops emailing at Sample Plant. 3 emails waiting to send will be dropped and show as Not sent in the delivery log.",
      "Invites and password resets go back to copied links. Requesters follow their status page. Email choices hide until mail is set up again.",
    ]);
    assert.match(
      confirmLines(SITE, 1)[0] ?? "",
      / 1 email waiting to send will be dropped/,
    );
    assert.equal(
      confirmLines(SITE, 0)[0],
      "Hum deletes the mail server settings and saved password, and stops emailing at Sample Plant.",
    );
  });

  it("returns to the empty Off form and reports the dropped count", () => {
    const state = loaded(on(), edit("fromName", "x"), { type: "turnedOff" });
    assert.equal(state.saved?.status, "off");
    assert.equal(state.draft.host, "");
    assert.equal(isDirty(state), false);
    assert.equal(
      words.turnedOff(3),
      "Mail service turned off. 3 waiting emails weren’t sent.",
    );
    assert.equal(
      words.turnedOff(1),
      "Mail service turned off. 1 waiting email wasn’t sent.",
    );
    assert.equal(words.turnedOff(0), "Mail service turned off.");
  });
});

describe("mail service with no connection", () => {
  it("keeps typing but disables Save, Test and Turn off", () => {
    let state = loaded(on(), edit("fromName", "Sample Team"));
    assert.equal(maySave(state, false), false);
    assert.equal(mayTest(state, false), false);
    assert.equal(mayTurnOff(state, false), false);
    state = mailServiceReducer(state, { type: "replace" });
    state = mailServiceReducer(state, edit("password", FAKE_PASSWORD));
    assert.equal(state.draft.password, FAKE_PASSWORD);
    assert.equal(maySave(state, true), true);
    assert.equal(mayTest(state, true), true);
  });

  it("shows the load error, never an Off form, before the setup is known", () => {
    const state = run({ type: "loadFailed" });
    assert.equal(state.load, "failed");
    assert.equal(state.saved, null);
    assert.equal(maySave(state, true), false);
    assert.equal(mayTest(state, true), false);
    assert.equal(mayTurnOff(state, true), false);
    assert.equal(
      words.offline(),
      "No connection. Mail settings need a connection to save or test. What you type stays.",
    );
  });

  it("keeps the loaded form when a later read fails", () => {
    const state = loaded(on(), edit("host", "smtp2.example.test"), {
      type: "loadFailed",
    });
    assert.equal(state.load, "loaded");
    assert.equal(state.draft.host, "smtp2.example.test");
  });

  it("reports no_connection from the API when fetch fails", async () => {
    const api = createMailServiceApi(async () => {
      throw new TypeError("offline");
    });
    const result = await api.read("site-1");
    assert.deepEqual(result, { ok: false, error: { error: "no_connection" } });
  });
});

describe("mail service access", () => {
  it("is for Admins only", () => {
    assert.equal(mayManageMail(withRole(sampleSession, "Admin")), true);
    for (const role of [
      "Manager",
      "Supervisor",
      "Planner",
      "Technician",
    ] as const)
      assert.equal(mayManageMail(withRole(sampleSession, role)), false, role);
  });
});

describe("mail service API", () => {
  it("parses the delivery status and sends turn off as DELETE", async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const api = createMailServiceApi(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      const body =
        init?.method === "DELETE"
          ? { status: "off", recipient: "admin@example.test", dropped: 2 }
          : {
              status: "on",
              recipient: "admin@example.test",
              settings: SETTINGS,
              password_saved: true,
              delivery: {
                last_sent_at: null,
                last_failure: {
                  at: "2026-12-09T10:12:00Z",
                  reason: "sign_in",
                  code: 535,
                  server: null,
                },
              },
            };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const read = await api.read("site-1");
    assert.ok(read.ok && read.value.status === "on");
    assert.deepEqual(read.value.lastFailure, {
      at: "2026-12-09T10:12:00Z",
      reason: "auth",
      code: "535",
      server: null,
    });
    const dropped = await api.turnOff("site-1");
    assert.deepEqual(dropped, { ok: true, value: 2 });
    assert.equal(calls[1]?.method, "DELETE");
    assert.equal(calls[1]?.url, "/api/sites/site-1/mail-service");
  });

  it("maps server field errors to the same fields", async () => {
    const api = createMailServiceApi(
      async () =>
        new Response(
          JSON.stringify({
            error: "invalid_mail_settings",
            fields: { password: "required" },
          }),
          { status: 400 },
        ),
    );
    const result = await api.save("site-1", {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      username: "mailer",
      from_name: "Sample",
      from_address: "a@example.test",
    });
    assert.deepEqual(result, {
      ok: false,
      error: {
        error: "invalid_mail_settings",
        fields: { password: "required" },
      },
    });
  });
});

describe("mail service words", () => {
  it("use the glossary", () => {
    const all = Object.values(words)
      .filter((w): w is () => string => typeof w === "function")
      .map((w) => (w as (...a: unknown[]) => string)("Sample Plant", "09:41"))
      .concat([words.summary(2), words.confirmDropped(2), words.turnedOff(2)]);
    assertNoBannedTerms(all);
  });
});

describe("leaving Mail service with unsaved edits (#669)", () => {
  it("a typed password alone is an unsaved edit", () => {
    let state = loaded(on(), { type: "replace" });
    assert.equal(holdsUnsavedEdits(state), false);
    state = mailServiceReducer(state, edit("password", "fake-password"));
    assert.equal(holdsUnsavedEdits(state), true);
  });

  it("any typed field on a fresh setup is an unsaved edit", () => {
    let state = loaded(off);
    assert.equal(holdsUnsavedEdits(state), false);
    state = mailServiceReducer(state, edit("host", "smtp.example.test"));
    assert.equal(holdsUnsavedEdits(state), true);
  });

  it("is clean once saved or cancelled, and while nothing has loaded", () => {
    assert.equal(holdsUnsavedEdits(initialMailService()), false);
    assert.equal(holdsUnsavedEdits(run({ type: "loadFailed" })), false);
    const typed = loaded(on(), edit("fromName", "Sample Team"));
    assert.equal(holdsUnsavedEdits(typed), true);
    assert.equal(
      holdsUnsavedEdits(mailServiceReducer(typed, { type: "cancel" })),
      false,
    );
    const view = on({
      settings: { ...SETTINGS, from_name: "Sample Team" },
    });
    assert.equal(
      holdsUnsavedEdits(mailServiceReducer(typed, { type: "saved", view })),
      false,
    );
  });

  it("the leave prompt names the page and site, never the password", () => {
    const said = leaveIntro("mail-service", SITE);
    assert.equal(
      said,
      `Your changes to mail service at ${SITE} aren’t saved. Leaving discards them.`,
    );
    assert.ok(!said.includes("fake-password"));
    assertNoBannedTerms([said]);
  });
});

describe("a load that failed (DESIGN.md Mail service, #714)", () => {
  it("online: the Load failed pill, what failed, and Try again", () => {
    const view = failedLoad(true);
    assert.deepEqual(view, {
      kind: "error",
      title: "Couldn’t load mail service",
      body: "Hum couldn’t reach the server. Nothing was changed.",
      tryAgain: true,
    });
  });

  it("offline: the offline form, no Try again; it reloads on reconnect", () => {
    assert.deepEqual(failedLoad(false), {
      kind: "offline",
      title: "Couldn’t load mail service",
      body: "Connect to Hum to load mail service.",
      tryAgain: false,
    });
    const failed = run({ type: "loadFailed" });
    assert.equal(failed.load, "failed");
    assert.equal(
      mailServiceReducer(failed, { type: "reload" }).load,
      "loading",
    );
  });

  it("a reload never drops a loaded form", () => {
    const typed = loaded(on(), edit("fromName", "Sample Team"));
    assert.equal(mailServiceReducer(typed, { type: "reload" }), typed);
  });
});
