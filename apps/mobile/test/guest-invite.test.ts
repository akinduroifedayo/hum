import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
