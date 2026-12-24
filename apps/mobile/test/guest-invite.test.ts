import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import {
  guestFormProblem,
  guestInviteOutcome,
  inviteGuestApi,
} from "../src/work-orders/guest-invite.ts";

// Inviting a contractor guest from Assign people on the phone (#152, #176).
// Sample: Priya Nair invites Kai Brandt of Northside Mechanical.

const SERVER = "https://hum.example";
const KAI = {
  id: "00000000-0000-4000-8000-00000000ca10",
  name: "Kai Brandt",
  access: "invited" as const,
  ends_on: "2026-12-31",
  ended: null,
};

describe("inviting a guest from the phone", () => {
  it("checks the form before anything is sent", () => {
    const ok = {
      name: "Kai Brandt",
      email: "kai@northside.example",
      ends_on: "2026-12-31",
    };
    assert.equal(guestFormProblem(ok, "2026-12-07"), null);
    assert.equal(
      guestFormProblem({ ...ok, name: "" }, "2026-12-07"),
      "Type their name.",
    );
    assert.match(
      guestFormProblem({ ...ok, ends_on: "31/12" }, "2026-12-07") ?? "",
      /YYYY-MM-DD/,
    );
    assert.equal(
      guestFormProblem({ ...ok, ends_on: "2026-12-06" }, "2026-12-07"),
      "Choose today or a later day.",
    );
  });

  it("ticks the new guest and offers the link, or picks the site's guest the email belongs to", () => {
    const invited = guestInviteOutcome(SERVER, {
      kind: "ok",
      value: {
        guest: KAI,
        link: {
          kind: "invite",
          token: "7Q4M-XK2P-91RD-3FZA",
          expires_at: "2026-12-14T00:00:00Z",
        },
        emailing: null,
      },
    });
    assert.deepEqual(
      invited.kind === "invited" && [invited.guest.id, invited.url],
      [KAI.id, `${SERVER}/invite/7Q4M-XK2P-91RD-3FZA`],
    );
    const existing = guestInviteOutcome(SERVER, {
      kind: "refused",
      error: { error: "email_taken", guest: KAI },
    });
    assert.equal(existing.kind, "existing");
    const staff = guestInviteOutcome(SERVER, {
      kind: "refused",
      error: { error: "email_taken" },
    });
    assert.equal(staff.kind, "problem");
    assert.match(
      guestInviteOutcome(SERVER, { kind: "unreachable" }).note,
      /connection/,
    );
  });

  it("posts the invite to the site's guests with the person's token", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const invite = inviteGuestApi(SERVER, "secret-token", {
      fetch: async (url, init) => {
        sent = { url: String(url), init: init ?? {} };
        return new Response(JSON.stringify({ error: "not_allowed" }), {
          status: 403,
        });
      },
    });
    const answer = await invite("site-1", {
      name: "Kai Brandt",
      email: "kai@northside.example",
      ends_on: "2026-12-31",
    });
    assert.deepEqual(answer, {
      kind: "refused",
      error: { error: "not_allowed" },
    });
    const call = sent as { url: string; init: RequestInit } | null;
    assert.equal(call?.url, `${SERVER}/api/sites/site-1/guests`);
    assert.equal(call?.init.method, "POST");
  });
});

// #759 (#413 follow-up): with the site's mail on, the phone guest invite
// shows `Hum is emailing the invite to <email>.` under the form, above the
// share button, like the web (DESIGN.md, Contractors as guests). The note
// stops asking the Planner to send the link. Mail off is unchanged.
describe("a guest invite with the site's mail on (#759)", () => {
  const screen = readFileSync(
    new URL("../src/work-orders/WorkOrdersScreen.tsx", import.meta.url),
    "utf8",
  );
  const start = screen.indexOf("function GuestInvitePanel(");
  const panel = screen.slice(start, screen.indexOf("\nexport function", start));
  const answer = (emailing: { to: string } | null) =>
    guestInviteOutcome(SERVER, {
      kind: "ok",
      value: {
        guest: KAI,
        link: {
          kind: "invite",
          token: "FAKE-INVITE-TOKEN",
          expires_at: "2026-12-14T00:00:00Z",
        },
        emailing,
      },
    });

  it("says Hum is emailing the invite, and the note asks for no sharing", () => {
    const on = answer({ to: "kai@northside.example" });
    assert.equal(on.kind, "invited");
    if (on.kind !== "invited") return;
    assert.equal(
      on.emailing,
      "Hum is emailing the invite to kai@northside.example.",
    );
    assert.equal(on.note, "Kai Brandt is invited and ticked.");
  });

  it("with mail off, keeps the share note and no emailing line", () => {
    const off = answer(null);
    assert.equal(off.kind, "invited");
    if (off.kind !== "invited") return;
    assert.equal(off.emailing, null);
    assert.equal(
      off.note,
      "Kai Brandt is invited and ticked. Share the link so they can set a password.",
    );
  });

  it("the screen shows the emailing line above the share button", () => {
    const line = panel.indexOf("{emailing ? (");
    const share = panel.indexOf("words.copyGuestInvite");
    assert.ok(line > 0, "the panel renders the emailing line");
    assert.ok(line < share, "the line sits above the share button");
  });

  // Ink on #763: with mail on Hum sends the invite, so the link is a backup:
  // outline, full width. Mail off keeps the filled primary. Label is
  // `Copy invite link` in both (DESIGN.md L470); it opens the Share sheet.
  it("with mail on the button is the outline, with mail off the filled primary, both Copy invite link", () => {
    assert.equal(workOrderCopy.copyGuestInvite, "Copy invite link");
    assert.equal(workOrderCopy.guestInviteShared, "Invite link shared");
    assert.ok(
      !("shareGuestInvite" in workOrderCopy),
      "no Share invite link label",
    );
    assert.match(panel, /emailing \? \(\s*<ActionButton\s+tone="secondary"/);
    assert.match(
      panel,
      /\) : \(\s*<PrimaryButton[\s\S]*?words\.copyGuestInvite/,
    );
  });
});
