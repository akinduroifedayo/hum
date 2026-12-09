import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  Emailing,
  GuestInvited,
  IssuedLink,
  PersonDetail,
  PersonWithLink,
} from "@hum/session";
import * as guestModel from "../src/guest-model.ts";
import { createPeopleApi } from "../src/people-api.ts";
import { peopleCopy } from "../src/people-copy.ts";
import * as model from "../src/people-model.ts";
import { workOrdersCopy } from "../src/work-orders-copy.ts";
import { designMd } from "./glossary.ts";

// Account emails, mail-on variant (#413, DESIGN.md "People & roles"):
// once the selected site has a mail service, Hum emails invite and reset
// links itself, and the step says so. Invented sample data only; the link
// tokens are obvious fakes.

const SITE = "00000000-0000-4000-8000-000000000d02";
const GRACE = "00000000-0000-4000-8000-0000000000a7";
const EMAIL = "grace.mensah@northfieldfoods.example";

const grace: PersonDetail = {
  id: GRACE,
  name: "Grace Mensah",
  email: EMAIL,
  initials: "GM",
  company_role: null,
  access: "invited",
  link: null,
  locked_until: null,
  you: false,
  may_act: true,
  sites: [
    {
      id: SITE,
      code: "D02",
      name: "Dallas Plant 02",
      roles: ["Technician"],
      may_edit: true,
    },
  ],
  ended: null,
  may_end: true,
  may_edit_company_role: true,
  addable_sites: [],
  sign_in_sites: [],
};

const invite: IssuedLink = {
  kind: "invite",
  token: "FAKE-INVITE-TOKEN",
  expires_at: "2026-12-16T09:00:00.000Z",
};
const reset: IssuedLink = { ...invite, kind: "reset" };
const emailing: Emailing = { to: EMAIL };

function server(status: number, body: unknown) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return Response.json(body, { status });
  };
  return { sent, fetchImpl };
}

describe("the site the Admin is acting in (#413)", () => {
  it("goes with adding a person, a new link and a restore, so its mail service emails the link", async () => {
    const answer: PersonWithLink = { person: grace, link: invite, emailing };
    const { sent, fetchImpl } = server(201, answer);
    const api = createPeopleApi(fetchImpl);
    const request = {
      name: "Grace Mensah",
      email: EMAIL,
      sites: [{ site_id: SITE, roles: ["Technician" as const] }],
      company_role: null,
    };
    assert.deepEqual(await api.add(request, SITE), { ok: true, value: answer });
    await api.issueLink(GRACE, SITE);
    await api.restore(GRACE, SITE);
    await api.restore(GRACE, SITE, "2026-12-31");
    assert.deepEqual(sent, [
      { url: `/api/people?site=${SITE}`, method: "POST", body: request },
      {
        url: `/api/people/${GRACE}/link?site=${SITE}`,
        method: "POST",
        body: {},
      },
      {
        url: `/api/people/${GRACE}/restore?site=${SITE}`,
        method: "POST",
        body: {},
      },
      {
        url: `/api/people/${GRACE}/restore?site=${SITE}`,
        method: "POST",
        body: { ends_on: "2026-12-31" },
      },
    ]);
  });
});

describe("the link step, mail on and off (#413)", () => {
  it("with mail on, says Hum is emailing the invite, with Done first and copying second", () => {
    assert.deepEqual(model.linkStep(invite, emailing, "Grace"), {
      title: null,
      body: null,
      emailing: `Hum is emailing the invite to ${EMAIL}.`,
      copy: "Copy invite link",
      help: "The link works once, for 7 days.",
      primary: "done",
    });
  });

  it("with mail on, says Hum is emailing a reset link, copied as a password reset link", () => {
    assert.deepEqual(model.linkStep(reset, emailing, "Grace"), {
      title: null,
      body: null,
      emailing: `Hum is emailing a reset link to ${EMAIL}.`,
      copy: "Copy password reset link",
      help: "The link works once, for 24 hours.",
      primary: "done",
    });
  });

  it("with mail off, keeps the copy-only step as it was", () => {
    assert.deepEqual(model.linkStep(invite, null, "Grace"), {
      title: peopleCopy.sendInvite("Grace"),
      body: peopleCopy.sendInviteBody("Grace"),
      emailing: null,
      copy: peopleCopy.copyInviteLink,
      help: peopleCopy.inviteHelp,
      primary: "copy",
    });
    assert.deepEqual(model.linkStep(reset, null, "Grace"), {
      title: peopleCopy.sendReset("Grace"),
      body: peopleCopy.sendResetBody("Grace"),
      emailing: null,
      copy: peopleCopy.copyResetLink,
      help: peopleCopy.resetHelp,
      primary: "copy",
    });
  });

  it("uses DESIGN.md's words for the mail-on step", () => {
    const step = (link: IssuedLink) =>
      model.linkStep(link, { to: "<email>" }, "Grace");
    for (const text of [
      step(invite).emailing,
      step(invite).copy,
      step(invite).help,
      step(reset).emailing,
      step(reset).copy,
      step(reset).help,
      `\`${peopleCopy.done}\``,
    ])
      assert.ok(
        text && designMd.includes(text),
        `"${text}" is not in DESIGN.md`,
      );
  });

  it("keeps a link Hum is emailing on the person page after it is copied", () => {
    assert.equal(model.showsLinkStep(true, emailing), true);
    assert.equal(model.showsLinkStep(false, emailing), true);
    // Mail off: a copied link goes, as before; one that didn't copy shows.
    assert.equal(model.showsLinkStep(true, null), false);
    assert.equal(model.showsLinkStep(false, null), true);
  });
});

describe("the person page remembers whether Hum is emailing the link (#413)", () => {
  it("opens with the add form's answer, emailing included", () => {
    const page = model.openPersonPage(GRACE, {
      person: grace,
      link: invite,
      emailing,
    });
    assert.deepEqual(page.kind === "ready" && page.emailing, emailing);
  });

  it("takes it from a new link or a restore, and drops it with the link", () => {
    const ready = model.openPersonPage(GRACE, {
      person: grace,
      link: invite,
      emailing: null,
    });
    const busy = model.personPageReducer(ready, {
      type: "started",
      action: "link",
    });
    const emailed = model.personPageReducer(busy, {
      type: "answered",
      result: { ok: true, value: { person: grace, link: reset, emailing } },
    });
    assert.deepEqual(
      emailed.kind === "ready" && [emailed.link, emailed.emailing],
      [reset, emailing],
    );
    const again = model.personPageReducer(
      model.personPageReducer(emailed, { type: "started", action: "link" }),
      {
        type: "answered",
        result: {
          ok: true,
          value: { person: grace, link: reset, emailing: null },
        },
      },
    );
    assert.equal(again.kind === "ready" && again.emailing, null);
    const ended = model.personPageReducer(
      model.personPageReducer(emailed, { type: "started", action: "end" }),
      { type: "answered", result: { ok: true, value: grace } },
    );
    assert.deepEqual(ended.kind === "ready" && [ended.link, ended.emailing], [
      null,
      null,
    ]);
  });
});

describe("a contractor guest's invite with mail on (#413)", () => {
  const invited = (mail: Emailing | null): GuestInvited => ({
    guest: {
      id: "00000000-0000-4000-8000-00000000ca10",
      name: "Kai Brandt",
      access: "invited",
      ends_on: "2026-12-31",
      ended: null,
    },
    link: invite,
    emailing: mail,
  });

  it("says Hum is emailing the invite above the link, and nothing with mail off", () => {
    assert.equal(
      guestModel.guestEmailingLine(invited({ to: "kai@northside.example" })),
      "Hum is emailing the invite to kai@northside.example.",
    );
    assert.equal(guestModel.guestEmailingLine(invited(null)), null);
    assert.ok(
      designMd.includes(workOrdersCopy.guestEmailing("<email>")),
      "the guest line is DESIGN.md's",
    );
  });
});

describe("the helpers read the site's mail service before the add (#413)", () => {
  it("asks the selected site's mail-service endpoint, and nothing else, before anything is sent", async () => {
    const { sent, fetchImpl } = server(200, {
      status: "on",
      recipient: "ada.admin@northfieldfoods.example",
    });
    assert.equal(await createPeopleApi(fetchImpl).mailOn(SITE), true);
    assert.deepEqual(sent, [
      {
        url: `/api/sites/${SITE}/mail-service`,
        method: "GET",
        body: undefined,
      },
    ]);
  });

  it("counts Off, a refused read and no connection as mail off", async () => {
    const off = server(200, {
      status: "off",
      recipient: "ada.admin@northfieldfoods.example",
    });
    assert.equal(await createPeopleApi(off.fetchImpl).mailOn(SITE), false);
    const refused = server(403, { error: "not_allowed" });
    assert.equal(await createPeopleApi(refused.fetchImpl).mailOn(SITE), false);
    const down: typeof fetch = async () => {
      throw new TypeError("offline");
    };
    assert.equal(await createPeopleApi(down).mailOn(SITE), false);
  });

  it("says Hum emails the link next with mail on, and you copy it with mail off", () => {
    assert.equal(
      peopleCopy.addHelper("Grace", true),
      "Hum emails Grace an invite link next",
    );
    assert.equal(
      peopleCopy.addHelper("Grace", false),
      "You copy an invite link for Grace next",
    );
    assert.equal(
      peopleCopy.restoreHelp("Ruth", true),
      "Ruth sets a new password from a reset link Hum emails next",
    );
    assert.equal(
      peopleCopy.restoreHelp("Ruth", false),
      "Ruth sets a new password from a reset link you copy next",
    );
    for (const text of [
      peopleCopy.addHelper("<first name>", true),
      peopleCopy.addHelper("<first name>", false),
      peopleCopy.restoreHelp("<First name>", true),
      peopleCopy.restoreHelp("<First name>", false),
    ])
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
  });
});

describe("the Add person intro says who sends the invite (#413, Ink round 2)", () => {
  it("with mail on, says Hum emails them an invite link", () => {
    assert.equal(
      peopleCopy.addIntro(true),
      "Hum emails them an invite link. They set their own password.",
    );
  });

  it("with mail off, keeps the copy-and-send line", () => {
    assert.equal(
      peopleCopy.addIntro(false),
      "You’ll get an invite link to copy and send. They set their own password.",
    );
  });
});

describe("the guest success note with mail on doesn't ask the admin to send the link (#413, verifier r1)", () => {
  const invited = (mail: Emailing | null): GuestInvited => ({
    guest: {
      id: "00000000-0000-4000-8000-00000000ca10",
      name: "Kai Brandt",
      access: "invited",
      ends_on: "2026-12-31",
      ended: null,
    },
    link: invite,
    emailing: mail,
  });

  it("with mail on, says only that the guest is invited and ticked", () => {
    assert.equal(
      guestModel.guestInvitedNote(invited({ to: "kai@northside.example" })),
      "Kai Brandt is invited and ticked below.",
    );
  });

  it("with mail off, keeps asking the admin to send the link", () => {
    assert.equal(
      guestModel.guestInvitedNote(invited(null)),
      "Kai Brandt is invited and ticked below. Send them the link to set a password.",
    );
  });
});

describe("the mail-off reset link button uses DESIGN.md's label (#413, verifier r1)", () => {
  it("reads Copy password reset link, as DESIGN.md's Restore access says", () => {
    assert.equal(peopleCopy.copyResetLink, "Copy password reset link");
    assert.ok(designMd.includes("`Copy password reset link`"));
  });
});
