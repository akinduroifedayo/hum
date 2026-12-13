import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/web";
import { MAX_REQUEST_EMAIL } from "@hum/session";
import {
  asksForAddress,
  emailLine,
  saysNothingSent,
} from "../src/request-view-model.ts";
import { requesterReach } from "../src/requester-reach.ts";
import { createRequestsApi, sendDraft } from "../src/requests-api.ts";
import {
  emailProblem,
  type FormState,
  formReducer,
  initialForm,
  maySend,
  requestBody,
  STOP_EMAILS_HASH,
  sentEmail,
  stopCard,
} from "../src/requests-model.ts";
import { createTriageApi } from "../src/triage-api.ts";

// #288: a public requester's email for updates. The rules live in plain
// modules; the wiring checks read the screens' source, since tests can't
// import .tsx.

const LABEL = "a0000000000000000000000";
const TOKEN = "7Kq2Hx9PzzzzzzzzzzzzzA";
const SITE = "00000000-0000-4000-8000-0000000000a1";
const REQUEST = "00000000-0000-4000-8000-0000000000b1";
const ADDRESS = "ana.reyes@example.com";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

/** The text from `start` up to the next top-level function. */
function fn(source: string, start: string): string {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const end = source.indexOf("\nfunction ", at + start.length);
  return source.slice(at, end > 0 ? end : undefined);
}

function filled(text: string, email: string): FormState {
  const typed = formReducer(initialForm("request-1"), {
    type: "text_changed",
    text,
  });
  return formReducer(typed, { type: "email_changed", email });
}

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

describe("Email for updates on the public form (acceptance 1)", () => {
  it("leaves the body unchanged when the field is blank", () => {
    const state = filled("Belt squeals at start-up", "   ");
    assert.equal(maySend(state, 0), true);
    assert.deepEqual(requestBody(state.draft, LABEL), {
      id: "request-1",
      label: LABEL,
      description: "Belt squeals at start-up",
      photos: [],
    });
    assert.equal(sentEmail(state.draft), null);
  });

  it("holds Send on an address Hum would refuse, and sends a good one trimmed", () => {
    assert.equal(emailProblem("ana.reyes"), true);
    assert.equal(
      emailProblem(`${"a".repeat(MAX_REQUEST_EMAIL)}@example.com`),
      true,
    );
    assert.equal(emailProblem(""), false);
    assert.equal(maySend(filled("Belt squeals", "ana.reyes"), 0), false);
    const state = filled("Belt squeals", `  ${ADDRESS} `);
    assert.equal(maySend(state, 0), true);
    assert.equal(requestBody(state.draft, LABEL).email, ADDRESS);
    assert.equal(sentEmail(state.draft), ADDRESS);
  });

  it("gives the request a new id when the email changes after a send, so Hum keeps the new one", () => {
    const newId = ids();
    const first = formReducer(filled("Belt squeals", ADDRESS), {
      type: "send_started",
      newId,
      now: 0,
    });
    const failed = formReducer(first, {
      type: "send_failed",
      problem: { kind: "no_connection" },
    });
    const again = formReducer(
      formReducer(failed, {
        type: "email_changed",
        email: "ana@example.com",
      }),
      { type: "send_started", newId, now: 0 },
    );
    assert.notEqual(again.draft.id, first.draft.id);
  });

  it("never sends an email through the signed-in app route", async () => {
    const sent: unknown[] = [];
    const api = createRequestsApi(async (input, init) => {
      sent.push(JSON.parse(String(init?.body)));
      assert.equal(String(input), "/api/requester/requests");
      return Response.json({ token: TOKEN, photos: [] }, { status: 201 });
    });
    const draft = { ...filled("Belt squeals", ADDRESS).draft };
    await sendDraft(api, draft, LABEL, () => {}, "app");
    assert.equal(sent.length, 1);
    assert.equal("email" in (sent[0] as object), false);
  });

  it("shows the field to any sender of the public form where the site has mail, after Photos and before Send", () => {
    const source = read("requests/RequestForm.tsx");
    assert.match(source, /const emails = via === "link" && info\.emails;/);
    const form = fn(source, "function DraftForm(");
    const field = form.indexOf("{emails ? (");
    assert.ok(field > form.indexOf("</fieldset>"));
    assert.ok(field < form.indexOf('<div className="req-send">'));
    assert.match(form, /\{emails \? \(\s*<EmailField/);
    assert.doesNotMatch(form, /signedIn|session|as\b/);
  });

  it("puts the typed address on Request sent, and only for the public form", () => {
    const form = read("requests/RequestForm.tsx");
    assert.match(form, /email=\{emails \? sentEmail\(form\.draft\) : null\}/);
    const card = fn(form, "function SentCard(");
    assert.match(card, /<Icon id="mail"/);
    assert.match(card, /words\.updatesAlsoGoTo/);
  });
});

describe("Stop emails on the status page", () => {
  it("shows the card only on an email's link, and never for a request with no email", () => {
    assert.equal(STOP_EMAILS_HASH, "#stop-emails");
    assert.equal(stopCard("#stop-emails", "on"), "ask");
    assert.equal(stopCard("#stop-emails", "stopped"), "stopped");
    assert.equal(stopCard("#stop-emails", "none"), null);
    assert.equal(stopCard("", "on"), null);
    assert.equal(stopCard("#other", "on"), null);
  });

  it("stops only on the button's POST, never on opening the page", async () => {
    const calls: string[] = [];
    const api = createRequestsApi(async (input, init) => {
      calls.push(`${init?.method} ${String(input)}`);
      return Response.json({ email_updates: "stopped" });
    });
    assert.deepEqual(await api.stopEmails(TOKEN), {
      ok: true,
      value: "stopped",
    });
    assert.deepEqual(calls, [`POST /api/public/requests/${TOKEN}/stop-emails`]);
    const page = read("requests/StatusPage.tsx");
    const status = fn(page, "function Status(");
    assert.doesNotMatch(status, /stopEmails\(/);
    const card = fn(page, "function StopEmails(");
    assert.match(card, /onClick=\{\(\) => void stop\(\)\}/);
    assert.match(card, /words\.actionFailed/);
  });

  it("says no connection and keeps the button when Hum can't be reached", async () => {
    const api = createRequestsApi(async () => {
      throw new TypeError("network");
    });
    const result = await api.stopEmails(TOKEN);
    assert.equal(result.ok, false);
    const card = fn(read("requests/StatusPage.tsx"), "function StopEmails(");
    const ask = card.slice(card.lastIndexOf("return ("));
    assert.match(ask, /\{failed \?[\s\S]*words\.stopEmails/);
  });
});

describe("who sees the address (acceptance 5, 6)", () => {
  it("reads the email line on, stopped or none, and nothing where the site has no mail", () => {
    assert.equal(
      emailLine("on"),
      "Email updates on · the requester sees the request’s state on their link",
    );
    assert.equal(
      emailLine("stopped"),
      "Email updates off: the requester stopped them. · the requester sees the request’s state on their link",
    );
    assert.equal(emailLine("none"), "No email: the requester didn’t give one.");
    assert.equal(emailLine(undefined), null);
  });

  it("asks for the address only in an Admin's triage, and only when one was given", () => {
    assert.equal(asksForAddress(true, "on"), true);
    assert.equal(asksForAddress(true, "stopped"), true);
    assert.equal(asksForAddress(true, "none"), false);
    assert.equal(asksForAddress(true, undefined), false);
    assert.equal(asksForAddress(false, "on"), false);
  });

  it("reads the address through its own route", async () => {
    const calls: string[] = [];
    const api = createTriageApi(async (input, init) => {
      calls.push(`${init?.method} ${String(input)}`);
      return Response.json({ address: ADDRESS });
    });
    assert.deepEqual(await api.email?.(SITE, REQUEST), {
      ok: true,
      value: ADDRESS,
    });
    assert.deepEqual(calls, [
      `GET /api/sites/${SITE}/requests/${REQUEST}/email`,
    ]);
  });

  it("only Request triage calls it, and only for someone who may edit the site", () => {
    const triage = read("requests/TriagePage.tsx");
    assert.match(triage, /seesAddress && email/);
    assert.match(
      fn(triage, "function RequestSheet("),
      /if \(!readAddress \|\| !asksForAddress\(true, emailUpdates\)\) return;/,
    );
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /seesAddress=\{seesRequesterAddress\(session\)\}/,
    );
    assert.match(
      read("request-view-model.ts"),
      /return mayHere\(session, "editSites"\);/,
    );
    for (const path of [
      "requests/RequestViewPage.tsx",
      "requests/StatusPage.tsx",
      "requests/RequestForm.tsx",
      "comments/Thread.tsx",
    ])
      assert.doesNotMatch(read(path), /\/email\b|api\.email|readAddress/, path);
  });

  it("puts the line above the photos in triage and after the asset row in the read-only view", () => {
    const sheet = fn(read("requests/TriagePage.tsx"), "function RequestSheet(");
    assert.ok(
      sheet.indexOf("{email ? (") < sheet.indexOf('className="wo-photos"'),
    );
    assert.ok(sheet.indexOf("{email ? (") > sheet.indexOf("wo-problem-text"));
    const view = read("requests/RequestViewPage.tsx");
    const line = view.indexOf("{email ? <p");
    assert.ok(line > view.indexOf("triage-asset-meta rv-asset-meta"));
    assert.ok(line < view.indexOf('className="rv-photos"'));
  });
});

describe("triage's closing line about the requester (#288)", () => {
  it("says nothing is sent only where there is no email line or no email was given", () => {
    assert.equal(saysNothingSent(undefined), true);
    assert.equal(saysNothingSent("none"), true);
    assert.equal(saysNothingSent("on"), false);
    assert.equal(saysNothingSent("stopped"), false);
  });

  it("never shows Nothing is sent beside Email updates on, nor the link sentence twice", () => {
    const sheet = fn(read("requests/TriagePage.tsx"), "function RequestSheet(");
    assert.match(
      sheet,
      /\{saysNothingSent\(emailUpdates\) \? \(\s*<p className="at-help">\{words\.requesterSees\}<\/p>/,
    );
    assert.equal(sheet.match(/words\.requesterSees/g)?.length, 1);
    const sees = t("web.triage-copy.triageCopy.requesterSees");
    assert.match(sees, /Nothing is sent to them/);
    for (const updates of ["on", "stopped"] as const) {
      const shown = [emailLine(updates), saysNothingSent(updates) ? sees : null]
        .filter(Boolean)
        .join("\n");
      assert.doesNotMatch(shown, /Nothing is sent/, updates);
      assert.equal(shown.match(/on their link/g)?.length, 1, updates);
    }
  });
});

describe("the To requester line in the composer", () => {
  it("promises an email only while updates are on", () => {
    assert.equal(
      requesterReach("on"),
      "The requester sees this on their status page and by email.",
    );
    assert.equal(requesterReach("none"), t("web.comments.reachWithoutEmail"));
    assert.equal(requesterReach("stopped"), "Shown on the status page only.");
    assert.equal(requesterReach(undefined), "Shown on the status page only.");
  });
});
