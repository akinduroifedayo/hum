import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionView, SetupRequest } from "@hum/session";
import { createAuthApi } from "../src/auth-api.ts";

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

interface Sent {
  url: string;
  method: string;
  contentType: string | null;
  body: unknown;
}

function server(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      contentType: headers.get("content-type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return body === undefined
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { api: createAuthApi(fetchImpl), sent };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

const deviceId = "6f1c8f4e-2b7a-4c1e-9d3a-1f2e3d4c5b6a";

describe("auth API client", () => {
  it("reads whether the server is new", async () => {
    const { api, sent } = server(200, { state: "new" });
    assert.deepEqual(await api.setupState(), { ok: true, value: "new" });
    assert.deepEqual(sent[0], {
      url: "/api/setup",
      method: "GET",
      contentType: null,
      body: undefined,
    });
  });

  it("reads the signed-in session, or why there is none", async () => {
    assert.deepEqual(await server(200, view).api.session(), {
      ok: true,
      value: view,
    });
    assert.deepEqual(
      await server(401, { error: "session_ended" }).api.session(),
      { ok: false, error: { error: "session_ended" } },
    );
    assert.deepEqual(await server(401, { error: "signed_out" }).api.session(), {
      ok: false,
      error: { error: "signed_out" },
    });
  });

  it("signs in as web with JSON, and maps wrong details and a pause", async () => {
    const { api, sent } = server(200, view);
    const result = await api.signIn({
      email: "dana@northfieldfoods.example",
      password: "correct horse battery",
      device_id: deviceId,
    });
    assert.deepEqual(result, { ok: true, value: view });
    assert.deepEqual(sent[0], {
      url: "/api/auth/sign-in",
      method: "POST",
      contentType: "application/json",
      body: {
        email: "dana@northfieldfoods.example",
        password: "correct horse battery",
        device_id: deviceId,
        client: "web",
      },
    });

    const request = { email: "x", password: "y", device_id: deviceId };
    assert.deepEqual(
      await server(401, { error: "wrong_details" }).api.signIn(request),
      { ok: false, error: { error: "wrong_details" } },
    );
    assert.deepEqual(
      await server(429, { error: "paused" }).api.signIn(request),
      { ok: false, error: { error: "paused" } },
    );
  });

  it("sends first run as JSON and maps a field problem and already set up", async () => {
    const request: SetupRequest = {
      organisation: { name: "Northfield Foods", units: "us" },
      admin: {
        name: "Dana Reyes",
        email: "dana@northfieldfoods.example",
        password: "correct horse battery",
      },
      site: {
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "America/Chicago",
        currency: "USD",
      },
      client: "web",
      device_id: deviceId,
    };
    const { api, sent } = server(200, view);
    assert.deepEqual(await api.setup(request), { ok: true, value: view });
    assert.equal(sent[0]?.method, "POST");
    assert.equal(sent[0]?.contentType, "application/json");
    assert.deepEqual(sent[0]?.body, request);

    assert.deepEqual(
      await server(400, {
        error: "invalid",
        field: "admin.password",
        problem: "password_leaked",
      }).api.setup(request),
      {
        ok: false,
        error: {
          error: "invalid",
          field: "admin.password",
          problem: "password_leaked",
        },
      },
    );
    assert.deepEqual(
      await server(409, { error: "already_set_up" }).api.setup(request),
      { ok: false, error: { error: "already_set_up" } },
    );
  });

  it("signs out with a JSON POST and reads the empty 204", async () => {
    const { api, sent } = server(204);
    assert.deepEqual(await api.signOut(), { ok: true, value: null });
    assert.equal(sent[0]?.url, "/api/auth/sign-out");
    assert.equal(sent[0]?.contentType, "application/json");
  });

  it("answers no connection when fetch throws", async () => {
    const api = createAuthApi(offline);
    for (const answer of [
      await api.setupState(),
      await api.session(),
      await api.signOut(),
      await api.signIn({ email: "a", password: "b", device_id: deviceId }),
    ]) {
      assert.deepEqual(answer, {
        ok: false,
        error: { error: "no_connection" },
      });
    }
  });

  it("answers a server error for a proxy page or a body it can't read", async () => {
    const proxy: typeof fetch = async () =>
      new Response("Bad gateway", { status: 502 });
    assert.deepEqual(await createAuthApi(proxy).session(), {
      ok: false,
      error: { error: "server_error", status: 502 },
    });
    assert.deepEqual(await server(200, { state: "maybe" }).api.setupState(), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    assert.deepEqual(await server(200, { person: null }).api.session(), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });
});
