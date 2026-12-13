import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AssetTypeDetail, parseAssetTypeError } from "@hum/session";
import { createAssetTypesApi } from "../src/asset-types-api.ts";

const conveyor: AssetTypeDetail = {
  type: {
    id: "00000000-0000-4000-8000-000000000004",
    version: 4,
    name: "Conveyor",
    starter: true,
    drawing: "04",
    archivedAt: null,
    updatedAt: "2026-11-14T15:00:00.000Z",
    siteCount: 142,
    totalCount: 318,
    fields: [],
    removedFields: [],
    defaults: null,
    defaultPms: [],
    frequentCheck: false,
  },
  activity: [],
  mayEdit: true,
  defaultPmsChanged: null,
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
  return { api: createAssetTypesApi(fetchImpl), sent };
}

describe("asset types API client", () => {
  it("lists a site's types with archived ones for the archived list", async () => {
    const { api, sent } = server(200, {
      types: [conveyor.type],
      mayEdit: false,
    });
    const answer = await api.list("site/d02");
    assert.deepEqual(answer, {
      ok: true,
      value: { types: [conveyor.type], mayEdit: false },
    });
    assert.deepEqual(sent, [
      {
        url: "/api/sites/site%2Fd02/asset-types?archived=include",
        method: "GET",
        body: undefined,
      },
    ]);
  });

  it("sends a change as the version it saw and one command", async () => {
    const { api, sent } = server(200, conveyor);
    const answer = await api.change("d02", conveyor.type.id, 4, {
      kind: "move-field",
      fieldId: "f1",
      direction: "up",
    });
    assert.equal(answer.ok, true);
    assert.deepEqual(sent[0], {
      url: `/api/sites/d02/asset-types/${conveyor.type.id}`,
      method: "PATCH",
      body: {
        version: 4,
        command: { kind: "move-field", fieldId: "f1", direction: "up" },
      },
    });
  });

  it("creates a type at the open site", async () => {
    const { api, sent } = server(201, conveyor);
    await api.create("d02", { name: "CIP skid", drawing: null });
    assert.deepEqual(sent[0], {
      url: "/api/sites/d02/asset-types",
      method: "POST",
      body: { name: "CIP skid", drawing: null },
    });
  });

  it("reads a version conflict with the server's current type", async () => {
    const { api } = server(409, {
      error: "version_conflict",
      current: conveyor,
    });
    const answer = await api.change("d02", conveyor.type.id, 3, {
      kind: "archive",
    });
    assert.deepEqual(answer, {
      ok: false,
      error: { error: "version_conflict", current: conveyor },
    });
  });

  it("knows the refusals a page acts on, and nothing else", () => {
    assert.deepEqual(
      parseAssetTypeError({ error: "type_in_use", assets: 16 }),
      {
        error: "type_in_use",
        assets: 16,
      },
    );
    assert.deepEqual(
      parseAssetTypeError({
        error: "invalid",
        field: "field.name",
        problem: "field_taken",
      }),
      { error: "invalid", field: "field.name", problem: "field_taken" },
    );
    assert.deepEqual(parseAssetTypeError({ error: "role_refused" }), {
      error: "role_refused",
    });
    assert.equal(
      parseAssetTypeError({ error: "invalid", field: "secret", problem: "x" }),
      null,
    );
    assert.equal(
      parseAssetTypeError({ error: "version_conflict", current: {} }),
      null,
    );
    assert.equal(parseAssetTypeError({ error: "teapot" }), null);
  });

  it("says no connection when the request never reaches Hum, and server error for a bad answer", async () => {
    const offline = createAssetTypesApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await offline.list("d02"), {
      ok: false,
      error: { error: "no_connection" },
    });
    const { api } = server(200, { types: "nope" });
    assert.deepEqual(await api.list("d02"), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });
});
