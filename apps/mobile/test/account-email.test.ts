import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  Emailing,
  IssuedLink,
  PersonDetail,
  PersonWithLink,
} from "@hum/session";
import { designMd } from "../../web/test/glossary.ts";
import { peopleApi } from "../src/people/api.ts";
import * as copy from "../src/people/copy.ts";
import * as model from "../src/people/model.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { guestInviteOutcome } from "../src/work-orders/guest-invite.ts";

// Account emails, mail-on variant on the phone (#413, DESIGN.md "People &
// roles"): the same copy, order and buttons as the web, stacked with Done
// on top; the copy button opens the share sheet. Invented sample data only;
// the link tokens are obvious fakes.

const SERVER = "https://hum.northfieldfoods.example";
const SITE = "3f6c2a8e-4b1d-4e2f-9a7c-1d2e3f4a5b6c";
const EMAIL = "grace.mensah@northfieldfoods.example";

const invite: IssuedLink = {
  kind: "invite",
  token: "FAKE-INVITE-TOKEN",
  expires_at: "2026-12-16T09:00:00.000Z",
};
const reset: IssuedLink = { ...invite, kind: "reset" };
const emailing: Emailing = { to: EMAIL };

const grace: PersonDetail = {
  id: "p-3",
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

describe("the site the Admin is acting in, from the phone (#413)", () => {
  it("goes with adding a person, a new link and a restore", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const answer: PersonWithLink = { person: grace, link: invite, emailing };
    const api = peopleApi(SERVER, "t", {
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, body: init.body });
        return new Response(JSON.stringify(answer), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    const request = {
      name: "Grace Mensah",
      email: EMAIL,
      sites: [{ site_id: SITE, roles: ["Technician" as const] }],
      company_role: null,
    };
    await api.add(request, SITE);
    await api.issueLink("p-3", SITE);
    await api.restore("p-4", SITE);
    await api.restore("p-5", SITE, "2026-12-31");
    assert.deepEqual(
      calls.map((c) => [c.url.slice(SERVER.length), c.body]),
      [
        [`/api/people?site=${SITE}`, JSON.stringify(request)],
        [`/api/people/p-3/link?site=${SITE}`, "{}"],
        [`/api/people/p-4/restore?site=${SITE}`, "{}"],
        [
          `/api/people/p-5/restore?site=${SITE}`,
          JSON.stringify({ ends_on: "2026-12-31" }),
        ],
      ],
    );
  });
});

describe("the phone's link step, mail on and off (#413)", () => {
  it("with mail on, says Hum is emailing the invite, Done on top and Copy invite link second", () => {
    assert.deepEqual(model.linkStepOf(invite, emailing, "Grace"), {
      card: null,
      body: null,
      emailing: `Hum is emailing the invite to ${EMAIL}.`,
      help: "The link works once, for 7 days.",
      share: "Copy invite link",
      primary: "done",
    });
  });

  it("with mail on, says Hum is emailing a reset link, with Copy password reset link second", () => {
    assert.deepEqual(model.linkStepOf(reset, emailing, "Grace"), {
      card: null,
      body: null,
      emailing: `Hum is emailing a reset link to ${EMAIL}.`,
      help: "The link works once, for 24 hours.",
      share: "Copy password reset link",
      primary: "done",
    });
  });

  it("with mail off, keeps the share-only step as it was", () => {
    assert.deepEqual(model.linkStepOf(invite, null, "Grace"), {
      card: copy.linkStep.invite.card("Grace"),
      body: copy.linkStep.invite.body("Grace"),
      emailing: null,
      help: copy.linkStep.invite.help,
      share: copy.linkStep.invite.share,
      primary: "share",
    });
    assert.equal(model.linkStepOf(reset, null, "Grace").primary, "share");
  });

  it("uses DESIGN.md's words for the mail-on step", () => {
    const step = (link: IssuedLink) =>
      model.linkStepOf(link, { to: "<email>" }, "Grace");
    for (const text of [
      step(invite).emailing,
      step(invite).help,
      step(invite).share,
      step(reset).emailing,
      step(reset).help,
      step(reset).share,
    ])
      assert.ok(
        text && designMd.includes(text),
        `"${text}" is not in DESIGN.md`,
      );
  });
});

describe("a contractor guest's invite from the phone with mail on (#413)", () => {
  const answer = (mail: Emailing | null) =>
    guestInviteOutcome(SERVER, {
      kind: "ok",
      value: {
        guest: {
          id: "00000000-0000-4000-8000-00000000ca10",
          name: "Kai Brandt",
          access: "invited",
          ends_on: "2026-12-31",
          ended: null,
        },
        link: invite,
        emailing: mail,
      },
    });

  it("carries the line saying Hum is emailing the invite, and none with mail off", () => {
    const on = answer({ to: "kai@northside.example" });
    assert.equal(
      on.kind === "invited" && on.emailing,
      "Hum is emailing the invite to kai@northside.example.",
    );
    const off = answer(null);
    assert.equal(off.kind === "invited" && off.emailing, null);
    assert.ok(
      designMd.includes(workOrderCopy.guestEmailing("<email>")),
      "the guest line is DESIGN.md's",
    );
  });
});

describe("the phone's helpers read the site's mail service before the add (#413)", () => {
  const reading = (status: number, body: unknown) => {
    const urls: string[] = [];
    const api = peopleApi(SERVER, "t", {
      fetch: async (url: string, init: RequestInit) => {
        urls.push(`${init.method ?? "GET"} ${url.slice(SERVER.length)}`);
        return new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    });
    return { urls, api };
  };

  it("asks the selected site's mail-service endpoint, and nothing else", async () => {
    const { urls, api } = reading(200, {
      status: "on",
      recipient: "ada.admin@northfieldfoods.example",
    });
    assert.equal(await api.mailOn(SITE), true);
    assert.deepEqual(urls, [`GET /api/sites/${SITE}/mail-service`]);
  });

  it("counts Off, a refused read and no connection as mail off", async () => {
    const off = reading(200, {
      status: "off",
      recipient: "ada.admin@northfieldfoods.example",
    });
    assert.equal(await off.api.mailOn(SITE), false);
    const refused = reading(403, { error: "not_allowed" });
    assert.equal(await refused.api.mailOn(SITE), false);
    const down = peopleApi(SERVER, "t", {
      fetch: async () => {
        throw new TypeError("offline");
      },
    });
    assert.equal(await down.mailOn(SITE), false);
  });

  it("says Hum emails the link next with mail on, and you share it with mail off", () => {
    assert.equal(
      copy.addPerson.helper("Grace", true),
      "Hum emails Grace an invite link next",
    );
    assert.equal(
      copy.addPerson.helper("Grace", false),
      "You share an invite link with Grace next",
    );
    assert.equal(
      copy.personScreen.ended.restoreHelp("Ruth", true),
      "Ruth sets a new password from a reset link Hum emails next",
    );
    assert.equal(
      copy.personScreen.ended.restoreHelp("Ruth", false),
      "Ruth sets a new password from a reset link you share next",
    );
    for (const text of [
      copy.addPerson.helper("<first name>", true),
      copy.personScreen.ended.restoreHelp("<First name>", true),
    ])
      assert.ok(designMd.includes(text), `"${text}" is not in DESIGN.md`);
  });
});

describe("the phone Add person sheet says who sends the invite (#413, Ink call 2, verifier r2)", () => {
  const sheet = readFileSync(
    new URL("../src/people/AddPersonSheet.tsx", import.meta.url),
    "utf8",
  );

  it("with mail on, the intro says Hum emails them an invite link", () => {
    assert.equal(
      copy.addPerson.intro(true),
      "Hum emails them an invite link. They set their own password.",
    );
  });

  it("with mail off, the intro keeps the web's copy-and-send line", () => {
    assert.equal(
      copy.addPerson.intro(false),
      "You’ll get an invite link to copy and send. They set their own password.",
    );
  });

  it("renders the intro from the selected site's mail state, the same as the footer helper", () => {
    assert.match(sheet, /addPerson\.intro\(mailOn\)/);
    assert.match(sheet, /addPerson\.helper\(first, mailOn\)/);
  });
});
