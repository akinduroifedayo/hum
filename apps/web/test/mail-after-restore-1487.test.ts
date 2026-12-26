import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MailServiceView } from "../src/mail-service-api.ts";
import {
  holdsUnsavedEdits,
  initialMailService,
  type MailServiceAction,
  type MailServiceState,
  mailServiceReducer,
  maySave,
  needsPassword,
  saveBody,
  statusLine,
} from "../src/mail-service-model.ts";

// Mail service after a restore (#1487, DESIGN.md "Mail comes back off"): off,
// with its settings kept. Invented servers and passwords.

const KEPT = {
  host: "mail.example.test",
  port: 587,
  security: "starttls",
  username: "mill",
  from_name: "Mill",
  from_address: "mill@example.test",
} as const;
const off: MailServiceView = { status: "off", recipient: "ada@example.test" };
const after = (...actions: MailServiceAction[]): MailServiceState =>
  actions.reduce(mailServiceReducer, initialMailService());
const loaded: MailServiceAction = { type: "loaded", view: off };
const kept: MailServiceAction = { type: "kept", kept: KEPT };
const typed = (
  field: Extract<MailServiceAction, { type: "edit" }>["field"],
  value: string,
): MailServiceAction => ({ type: "edit", field, value });

const FILLED = {
  host: "mail.example.test",
  port: "587",
  security: "starttls",
  username: "mill",
  password: "",
  replacing: false,
  fromName: "Mill",
  fromAddress: "mill@example.test",
};

describe("mail service after a restore", () => {
  it("fills every field except the password, whichever answer comes first", () => {
    assert.deepEqual(after(loaded, kept).draft, FILLED);
    assert.deepEqual(after(kept, loaded).draft, FILLED);
  });

  it("holds no unsaved change until something is typed", () => {
    const state = after(loaded, kept);
    assert.equal(holdsUnsavedEdits(state), false);
    assert.equal(
      holdsUnsavedEdits(mailServiceReducer(state, typed("password", "x"))),
      true,
    );
  });

  it("leaves a typed field alone when the answer comes late", () => {
    const { draft } = after(loaded, typed("host", "new.example.test"), kept);
    assert.deepEqual(draft, { ...FILLED, host: "new.example.test" });
  });

  it("leaves a typed password alone when the answer comes late", () => {
    const { draft } = after(loaded, typed("password", "synthetic"), kept);
    assert.deepEqual(draft, { ...FILLED, password: "synthetic" });
  });

  it("leaves a chosen security, and the port it sets, alone", () => {
    const { draft } = after(loaded, { type: "security", value: "tls" }, kept);
    assert.deepEqual(draft, { ...FILLED, security: "tls", port: "465" });
  });

  it("doesn't bring back a field cleared since", () => {
    const again = { type: "kept", kept: { ...KEPT } } as const;
    const { draft } = after(loaded, kept, typed("fromName", ""), again);
    assert.equal(draft.fromName, "");
  });

  it("can be saved once the password is typed", () => {
    const state = after(loaded, kept);
    assert.equal(maySave(state, true), false);
    assert.equal(needsPassword(state), true);
    const moved = mailServiceReducer(state, typed("host", "b.example.test"));
    assert.equal(maySave(moved, true), false);
    const ready = mailServiceReducer(state, typed("password", "synthetic"));
    assert.equal(maySave(ready, true), true);
    assert.equal(needsPassword(ready), false);
    assert.equal(saveBody(ready.draft).password, "synthetic");
  });

  it("asks for no password once the username is cleared", () => {
    const state = after(loaded, kept, typed("username", ""));
    assert.equal(needsPassword(state), false);
    assert.equal(maySave(state, true), true);
  });

  it("goes back to what was kept on Cancel", () => {
    const state = after(loaded, kept, typed("host", "x"), { type: "cancel" });
    assert.deepEqual(state.draft, FILLED);
  });

  it("takes the kept settings away, and leaves what was typed", () => {
    const gone = { type: "kept", kept: null } as const;
    const { draft } = after(loaded, kept, typed("host", "typed"), gone);
    assert.deepEqual(
      [draft.host, draft.username, draft.fromName],
      ["typed", "", ""],
    );
  });

  it("changes nothing where mail is on", () => {
    const on: MailServiceView = {
      status: "on",
      recipient: "ada@example.test",
      settings: { ...KEPT, host: "now.example.test" },
      password_saved: true,
      lastSentAt: null,
      lastFailure: null,
    };
    const state = after({ type: "loaded", view: on }, kept);
    assert.equal(state.draft.host, "now.example.test");
    assert.equal(needsPassword(state), false);
  });

  it("says so in the status line", () => {
    const line = (day: string | null) =>
      statusLine(off, "Mill", "Europe/London", new Date(), day).text;
    assert.equal(
      line("24 Dec"),
      "Off since the restore on 24 Dec · Type the password, then save. Invites and password resets use copied links until then.",
    );
    assert.match(line(null), /^Off · Nothing is emailed at Mill\./);
  });
});
