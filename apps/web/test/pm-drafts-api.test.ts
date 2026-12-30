import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPmDraftsApi } from "../src/pms/pm-drafts/pm-drafts-api.ts";

const SITE = "site 1";

interface Seen {
  url: string;
  method: string | undefined;
  body: unknown;
  signal: AbortSignal | null | undefined;
}

function server(reply: (url: string) => Response) {
  const seen: Seen[] = [];
  const api = createPmDraftsApi(async (url, init) => {
    seen.push({
      url: String(url),
      method: init?.method,
      body:
        init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      signal: init?.signal,
    });
    return reply(String(url));
  });
  return { api, seen };
}

describe("PM drafts API client", () => {
  it("asks for a draft with its source and passes the abort signal", async () => {
    const { api, seen } = server(() =>
      Response.json({ error: "bad_request", field: "source" }, { status: 400 }),
    );
    const stop = new AbortController();
    const result = await api.create(
      SITE,
      { asset_id: "a1", description: "belt check" },
      stop.signal,
    );
    assert.deepEqual(result, {
      ok: false,
      error: {
        error: "bad_request",
        field: "source",
        problem: null,
        index: null,
      },
    });
    assert.deepEqual(
      seen.map(({ url, method, body }) => ({ url, method, body })),
      [
        {
          url: "/api/sites/site%201/pm-drafts",
          method: "POST",
          body: { asset_id: "a1", description: "belt check" },
        },
      ],
    );
    assert.equal(seen[0]?.signal, stop.signal);
  });

  it("reaches each draft route with its method", async () => {
    const { api, seen } = server(() =>
      Response.json({ error: "pm_draft_changed" }, { status: 409 }),
    );
    await api.get(SITE, "d/1");
    await api.decide(SITE, "d/1", {
      key: "title",
      action: "confirm",
      revision: 2,
    });
    await api.approve(SITE, "d/1", { revision: 2 });
    await api.reject(SITE, "d/1", 2, "Wrong manual");
    await api.unlink(SITE, "pm1", "doc 9");
    assert.deepEqual(
      seen.map(({ url, method, body }) => [method, url, body]),
      [
        ["GET", "/api/sites/site%201/pm-drafts/d%2F1", undefined],
        [
          "POST",
          "/api/sites/site%201/pm-drafts/d%2F1/fields",
          { key: "title", action: "confirm", revision: 2 },
        ],
        [
          "POST",
          "/api/sites/site%201/pm-drafts/d%2F1/approve",
          { revision: 2 },
        ],
        [
          "POST",
          "/api/sites/site%201/pm-drafts/d%2F1/reject",
          { revision: 2, reason: "Wrong manual" },
        ],
        ["DELETE", "/api/sites/site%201/pms/pm1/procedures/doc%209", {}],
      ],
    );
  });

  it("reads how often drafts were kept from the route a Manager may call", async () => {
    const { api, seen } = server(() =>
      Response.json({
        features: [
          {
            feature: "pm_drafts",
            on: true,
            kept: {
              days: 90,
              drafted: 10,
              confirmed: 7,
              edited: 2,
              cleared: 1,
            },
          },
        ],
      }),
    );
    const result = await api.acceptance(SITE);
    assert.equal(result.ok, true);
    assert.equal(result.ok && result.value.features[0]?.kept?.confirmed, 7);
    assert.deepEqual(
      seen.map((s) => [s.method, s.url]),
      [
        [
          "GET",
          "/api/sites/site%201/ai-acceptance?features=import_matching,rule_drafts,first_week_suggestions,approver_brief",
        ],
      ],
    );
  });

  it("answers offline and a server failure without a body", async () => {
    const offline = createPmDraftsApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await offline.list(SITE), {
      ok: false,
      error: { error: "no_connection" },
    });
    const { api } = server(() => new Response(null, { status: 401 }));
    assert.deepEqual(await api.list(SITE), {
      ok: false,
      error: { error: "server_error", status: 401 },
    });
  });
});
