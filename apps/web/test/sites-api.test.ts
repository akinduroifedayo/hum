import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SiteDetails } from "@hum/session";
import { DEFAULT_SITE_MEDIA, DEFAULT_SITE_REQUESTS } from "@hum/session";
import { createSitesApi } from "../src/sites-api.ts";

const tulsa: SiteDetails = {
  id: "00000000-0000-4000-8000-000000000701",
  code: "T01",
  name: "Tulsa Plant 01",
  time_zone: "America/Chicago",
  currency: "USD",
  people: 1,
  created_at: "2026-12-03T15:00:00.000Z",
  created_by: "Dana Reyes",
  roles: ["Admin"],
  may_edit: true,
  media: DEFAULT_SITE_MEDIA,
  requests: DEFAULT_SITE_REQUESTS,
  requesters: 0,
};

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
  return { api: createSitesApi(fetchImpl), sent };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

describe("sites API client", () => {
  it("lists the person's sites", async () => {
    const { api, sent } = server(200, { sites: [tulsa], may_create: true });
    assert.deepEqual(await api.list(), {
      ok: true,
      value: { sites: [tulsa], may_create: true },
    });
    assert.deepEqual(sent, [
      { url: "/api/sites", method: "GET", body: undefined },
    ]);
  });

  it("creates a site and reads the answer", async () => {
    const { api, sent } = server(201, tulsa);
    const input = {
      name: "Tulsa Plant 01",
      code: "T01",
      time_zone: "America/Chicago",
      currency: "USD",
    };
    assert.deepEqual(await api.create(input), { ok: true, value: tulsa });
    assert.deepEqual(sent, [
      { url: "/api/sites", method: "POST", body: input },
    ]);
  });

  it("sends only the edited fields", async () => {
    const { api, sent } = server(200, { ...tulsa, name: "Tulsa Plant 1" });
    const result = await api.edit(tulsa.id, { name: "Tulsa Plant 1" });
    assert.equal(result.ok && result.value.name, "Tulsa Plant 1");
    assert.deepEqual(sent, [
      {
        url: `/api/sites/${tulsa.id}`,
        method: "PATCH",
        body: { name: "Tulsa Plant 1" },
      },
    ]);
  });

  it("answers the server's site errors as typed failures", async () => {
    assert.deepEqual(
      await server(409, {
        error: "code_taken",
        taken_by: "Tulsa Plant 01",
      }).api.create({
        name: "Baton Rouge Terminal",
        code: "T01",
        time_zone: "UTC",
        currency: "USD",
      }),
      { ok: false, error: { error: "code_taken", taken_by: "Tulsa Plant 01" } },
    );
    assert.deepEqual(
      await server(400, {
        error: "invalid",
        field: "code",
        problem: "bad_code",
      }).api.edit(tulsa.id, { code: "T" }),
      {
        ok: false,
        error: { error: "invalid", field: "code", problem: "bad_code" },
      },
    );
    assert.deepEqual(
      await server(403, { error: "not_allowed" }).api.edit(tulsa.id, {}),
      {
        ok: false,
        error: { error: "not_allowed" },
      },
    );
    assert.deepEqual(await server(401, { error: "session_ended" }).api.list(), {
      ok: false,
      error: { error: "session_ended" },
    });
  });

  it("answers no connection when the server can't be reached", async () => {
    assert.deepEqual(await createSitesApi(offline).list(), {
      ok: false,
      error: { error: "no_connection" },
    });
  });

  it("reads the live count and carries an explicit confirmation on retry", async () => {
    const error = { error: "requester_confirmation_required", requesters: 2 };
    const changes = {
      request_sign_in_required: false,
      request_photo_limit: 4,
    };
    const refused = server(409, error);
    assert.deepEqual(await refused.api.edit(tulsa.id, changes), {
      ok: false,
      error,
    });
    const saved = server(200, { ...tulsa, requester_roles_ended: 3 });
    const confirmed = { ...changes, confirm_requester_shutdown: true };
    const result = await saved.api.edit(tulsa.id, confirmed);
    assert.equal(result.ok && result.value.requester_roles_ended, 3);
    assert.deepEqual(
      [...refused.sent, ...saved.sent],
      [
        { url: `/api/sites/${tulsa.id}`, method: "PATCH", body: changes },
        { url: `/api/sites/${tulsa.id}`, method: "PATCH", body: confirmed },
      ],
    );
  });

  it("answers a server error for a body it can't read", async () => {
    assert.deepEqual(await server(200, { sites: "nope" }).api.list(), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    assert.deepEqual(await server(500).api.list(), {
      ok: false,
      error: { error: "server_error", status: 500 },
    });
  });
});
