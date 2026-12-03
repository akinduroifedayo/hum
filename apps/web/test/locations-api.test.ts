import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LocationRow } from "@hum/session";
import { createLocationsApi } from "../src/locations-api.ts";

const site = "00000000-0000-4000-8000-000000000d02";

const line3: LocationRow = {
  id: "00000000-0000-4000-8000-0000000000a3",
  site_id: site,
  parent_id: null,
  name: "Line 3",
  code: "LOC-0213",
  version: 1,
  updated_at: "2026-12-03T15:00:00.000Z",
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
  return { api: createLocationsApi(fetchImpl), sent };
}

describe("locations API client", () => {
  it("lists a site's locations and whether the person may edit them", async () => {
    const { api, sent } = server(200, { locations: [line3], may_edit: false });
    assert.deepEqual(await api.list(site), {
      ok: true,
      value: { locations: [line3], may_edit: false },
    });
    assert.deepEqual(sent, [
      { url: `/api/sites/${site}/locations`, method: "GET", body: undefined },
    ]);
  });

  it("creates with the client's id and takes both 201 and a retry's 200 as the new row", async () => {
    for (const status of [201, 200]) {
      const { api, sent } = server(status, { location: line3 });
      const input = { id: line3.id, name: "Line 3", parent_id: null };
      assert.deepEqual(await api.create(site, input), {
        ok: true,
        value: line3,
      });
      assert.deepEqual(sent[0], {
        url: `/api/sites/${site}/locations`,
        method: "POST",
        body: input,
      });
    }
  });

  it("renames and moves with PATCH and never sends a code", async () => {
    const { api, sent } = server(200, { location: line3 });
    await api.edit(line3.id, { parent_id: null });
    assert.deepEqual(sent[0], {
      url: `/api/locations/${line3.id}`,
      method: "PATCH",
      body: { parent_id: null },
    });
  });

  it("reads each refusal the server sends", async () => {
    const cases: [number, unknown][] = [
      [400, { error: "invalid", field: "name", problem: "too_long" }],
      [403, { error: "role_refused" }],
      [409, { error: "location_cycle" }],
      [404, { error: "not_found" }],
      [401, { error: "session_ended" }],
    ];
    for (const [status, body] of cases) {
      const { api } = server(status, body);
      assert.deepEqual(await api.edit(line3.id, { name: "x" }), {
        ok: false,
        error: body,
      });
    }
  });

  it("answers no connection when the request never leaves", async () => {
    const api = createLocationsApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await api.list(site), {
      ok: false,
      error: { error: "no_connection" },
    });
  });

  it("treats an answer it can't read as a server error", async () => {
    const { api } = server(201, { location: { id: 1 } });
    assert.deepEqual(
      await api.create(site, { name: "Line 3", parent_id: null }),
      { ok: false, error: { error: "server_error", status: 201 } },
    );
    const bad = server(500, { nope: true });
    assert.deepEqual(await bad.api.list(site), {
      ok: false,
      error: { error: "server_error", status: 500 },
    });
  });
});
