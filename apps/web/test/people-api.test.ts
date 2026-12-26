import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonDetail, PersonRow } from "@hum/session";
import { createLinksApi, emailLink, linkRoute, linkUrl } from "../src/links.ts";
import { createPeopleApi } from "../src/people-api.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const OWEN = "00000000-0000-4000-8000-0000000000c1";

const owenRow: PersonRow = {
  id: OWEN,
  name: "Owen Clarke",
  email: "owen.clarke@northfieldfoods.example",
  initials: "OC",
  roles: ["Technician"],
  company_role: null,
  access: "invited",
  link: {
    kind: "invite",
    expires_at: "2026-11-26T09:12:00.000Z",
    expired: true,
  },
  locked_until: null,
  you: false,
  may_act: true,
};

const owen: PersonDetail = {
  id: OWEN,
  name: "Owen Clarke",
  email: "owen.clarke@northfieldfoods.example",
  initials: "OC",
  company_role: null,
  access: "invited",
  link: owenRow.link,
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

const link = {
  kind: "invite",
  token: "7Q4M-XK2P-91RD-3FZA",
  expires_at: "2026-12-10T09:12:00.000Z",
} as const;

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

function server(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return body === undefined
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { sent, fetchImpl };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

describe("people API client", () => {
  it("lists the open site's people", async () => {
    const { sent, fetchImpl } = server(200, {
      people: [owenRow],
      may_give_company_role: false,
    });
    const answer = await createPeopleApi(fetchImpl).list(SITE);
    assert.deepEqual(answer, {
      ok: true,
      value: {
        people: [owenRow],
        may_give_company_role: false,
        sign_in_sites: [],
        // A server before #571 sends no agents, and one before #1483 no
        // imported people.
        agents: [],
        not_invited: [],
      },
    });
    assert.deepEqual(sent, [
      {
        url: `/api/people?site=${SITE}&include=not_invited`,
        method: "GET",
        body: undefined,
      },
    ]);
  });

  it("adds a person and reads the invite link it answers", async () => {
    const { sent, fetchImpl } = server(201, { person: owen, link });
    const request = {
      name: "Owen Clarke",
      email: "owen.clarke@northfieldfoods.example",
      sites: [{ site_id: SITE, roles: ["Technician" as const] }],
      company_role: null,
    };
    // A server from before #413 sends no `emailing`; it reads as null.
    assert.deepEqual(await createPeopleApi(fetchImpl).add(request, SITE), {
      ok: true,
      value: { person: owen, link, emailing: null },
    });
    assert.deepEqual(sent, [
      { url: `/api/people?site=${SITE}`, method: "POST", body: request },
    ]);
    const mailed = server(201, {
      person: owen,
      link,
      emailing: { to: "owen.clarke@northfieldfoods.example" },
    });
    assert.deepEqual(
      await createPeopleApi(mailed.fetchImpl).add(request, SITE),
      {
        ok: true,
        value: {
          person: owen,
          link,
          emailing: { to: "owen.clarke@northfieldfoods.example" },
        },
      },
    );
  });

  it("posts each person action to its own path", async () => {
    const { sent, fetchImpl } = server(200, { person: owen, link });
    const api = createPeopleApi(fetchImpl);
    await api.issueLink(OWEN, SITE);
    await api.restore(OWEN, SITE);
    assert.deepEqual(
      sent.map((s) => `${s.method} ${s.url}`),
      [
        `POST /api/people/${OWEN}/link?site=${SITE}`,
        `POST /api/people/${OWEN}/restore?site=${SITE}`,
      ],
    );
    const ended = server(200, owen);
    assert.deepEqual(await createPeopleApi(ended.fetchImpl).endAccess(OWEN), {
      ok: true,
      value: owen,
    });
    assert.equal(ended.sent[0]?.url, `/api/people/${OWEN}/end-access`);
    const unlocked = server(200, owen);
    assert.deepEqual(await createPeopleApi(unlocked.fetchImpl).unlock(OWEN), {
      ok: true,
      value: owen,
    });
    assert.deepEqual(
      unlocked.sent.map((s) => `${s.method} ${s.url}`),
      [`POST /api/people/${OWEN}/unlock`],
    );
  });

  it("reads a role change as not_allowed and a taken email with its holder", async () => {
    const refused = server(403, { error: "not_allowed" });
    assert.deepEqual(await createPeopleApi(refused.fetchImpl).detail(OWEN), {
      ok: false,
      error: { error: "not_allowed" },
    });
    const holder = {
      id: OWEN,
      name: "Owen Clarke",
      access: "ended",
      ended_at: "2026-11-14T10:00:00.000Z",
      company_role: null,
      sites: owen.sites,
    };
    const taken = server(409, { error: "email_taken", person: holder });
    const answer = await createPeopleApi(taken.fetchImpl).add(
      {
        name: "Owen Clarke",
        email: "owen.clarke@northfieldfoods.example",
        sites: [],
        company_role: "Viewer",
      },
      SITE,
    );
    assert.deepEqual(answer, {
      ok: false,
      error: { error: "email_taken", person: holder },
    });
  });

  it("answers no_connection when the network fails, and server_error for a body it can't read", async () => {
    assert.deepEqual(await createPeopleApi(offline).list(SITE), {
      ok: false,
      error: { error: "no_connection" },
    });
    const garbled = server(200, { people: "nope" });
    assert.deepEqual(await createPeopleApi(garbled.fetchImpl).list(SITE), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });
});

describe("links", () => {
  it("builds the copied address from the page's origin", () => {
    assert.equal(
      linkUrl("https://hum.northfieldfoods.example", link),
      "https://hum.northfieldfoods.example/invite/7Q4M-XK2P-91RD-3FZA",
    );
    assert.equal(
      linkUrl("http://127.0.0.1:5173", { ...link, kind: "reset" }),
      "http://127.0.0.1:5173/reset/7Q4M-XK2P-91RD-3FZA",
    );
  });

  it("reads an opened link's kind and token, leniently", () => {
    assert.deepEqual(linkRoute("/invite/7Q4M-XK2P-91RD-3FZA"), {
      kind: "invite",
      token: "7Q4M-XK2P-91RD-3FZA",
    });
    assert.deepEqual(linkRoute("/reset/7q4mxk2p91rd3fza/"), {
      kind: "reset",
      token: "7Q4M-XK2P-91RD-3FZA",
    });
    assert.deepEqual(linkRoute("/invite/not-a-token"), {
      kind: "invite",
      token: null,
    });
    assert.deepEqual(linkRoute("/invite/%E0%A4%A"), {
      kind: "invite",
      token: null,
    });
    assert.equal(linkRoute("/"), null);
    assert.equal(linkRoute("/tokens"), null);
    assert.equal(linkRoute("/invite/"), null);
  });

  it("reads where an email's link asks to go, and nothing else", () => {
    const id = "00000000-0000-4000-8000-0000000000a7";
    assert.deepEqual(emailLink(`?notification=${id}`), {
      kind: "notification",
      id,
    });
    assert.deepEqual(emailLink("?page=notification-settings"), {
      kind: "notification-settings",
    });
    assert.equal(emailLink("?notification=../api/people"), null);
    assert.equal(emailLink("?page=people"), null);
    assert.equal(emailLink("?role=Admin"), null);
    assert.equal(emailLink(""), null);
  });

  it("reads a link's state and sets the password as the web client", async () => {
    const ok = {
      state: "ok",
      kind: "invite",
      organisation: { name: "Northfield Foods" },
      person: {
        name: "Owen Clarke",
        email: "owen.clarke@northfieldfoods.example",
      },
      added_by: "Dana Reyes",
      first_site: { name: "Dallas Plant 02", roles: ["Technician"] },
    };
    const info = server(200, ok);
    assert.deepEqual(await createLinksApi(info.fetchImpl).info(link.token), {
      ok: true,
      value: ok,
    });
    assert.equal(info.sent[0]?.url, `/api/links/${link.token}`);

    const leaked = server(400, {
      error: "invalid",
      field: "password",
      problem: "password_leaked",
    });
    const answer = await createLinksApi(leaked.fetchImpl).use(link.token, {
      password: "correct horse battery",
      name: "Owen Clarke",
      device_id: "00000000-0000-4000-8000-00000000d001",
    });
    assert.deepEqual(answer, {
      ok: false,
      error: {
        error: "invalid",
        field: "password",
        problem: "password_leaked",
      },
    });
    assert.deepEqual(leaked.sent[0]?.body, {
      password: "correct horse battery",
      name: "Owen Clarke",
      device_id: "00000000-0000-4000-8000-00000000d001",
      client: "web",
    });

    const expired = server(410, { error: "expired" });
    assert.deepEqual(
      await createLinksApi(expired.fetchImpl).use(link.token, {
        password: "x",
        device_id: "d",
      }),
      { ok: false, error: { error: "expired" } },
    );
  });
});
