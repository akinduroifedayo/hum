import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { labelToken } from "@hum/session";
import { createRequestsApi, sendDraft } from "../src/requests-api.ts";
import {
  type Draft,
  emptyDraft,
  photoDigest,
  type SendProgress,
} from "../src/requests-model.ts";
import { matchAnswer } from "../src/similar-requests-model.ts";

const LABEL = "a0000000000000000000000";
const TOKEN = "7Kq2Hx9PzzzzzzzzzzzzzA";
const PART = 65536;
const VERIFIED = "2026-12-05T15:00:00.000Z";

async function draftWith(byteSize: number): Promise<Draft> {
  const bytes = new Uint8Array(byteSize).map((_, i) => i % 251);
  return {
    ...emptyDraft("00000000-0000-4000-8000-000000000001"),
    text: "Belt squeals",
    photos: [
      {
        id: "00000000-0000-4000-8000-000000000002",
        name: "belt.jpg",
        file: new Blob([bytes], { type: "image/jpeg" }),
        byte_size: byteSize,
        part_size: PART,
        digest: await photoDigest(bytes, PART),
      },
    ],
  };
}

interface Call {
  method: string;
  url: string;
  headers: Headers;
  length: number;
  sent: unknown;
}

/** A pretend Hum: holds `held` parts already, answers each part, verifies on the last. */
function hum(options: {
  held?: number[];
  createStatus?: number;
  createBody?: unknown;
  partFails?: number;
  parts: number;
}) {
  const calls: Call[] = [];
  const received = new Set(options.held ?? []);
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body;
    calls.push({
      method: init?.method ?? "GET",
      url,
      headers: new Headers(init?.headers),
      length: body instanceof Uint8Array ? body.length : 0,
      sent: typeof body === "string" ? JSON.parse(body) : undefined,
    });
    if (url === "/api/public/requests" || url === "/api/requester/requests") {
      if (options.createStatus)
        return Response.json(options.createBody, {
          status: options.createStatus,
        });
      return Response.json(
        {
          token: TOKEN,
          photos: [
            {
              id: "00000000-0000-4000-8000-000000000002",
              received: [...received],
              verified_at: null,
            },
          ],
        },
        { status: 201 },
      );
    }
    const index = Number(url.split("/").pop());
    if (options.partFails === index) throw new TypeError("network");
    received.add(index);
    return Response.json({
      received: [...received].sort(),
      verified_at: received.size === options.parts ? VERIFIED : null,
    });
  };
  return { api: createRequestsApi(fetchImpl), calls };
}

describe("sending a request", () => {
  it("creates it, then uploads each part with its hash, and reports progress", async () => {
    const draft = await draftWith(150_000);
    const { api, calls } = hum({ parts: 3 });
    const seen: SendProgress[] = [];
    const outcome = await sendDraft(api, draft, LABEL, (p) => seen.push(p));
    assert.deepEqual(outcome, { ok: true, token: TOKEN });
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        "POST /api/public/requests",
        `PUT /api/public/requests/${TOKEN}/photos/00000000-0000-4000-8000-000000000002/parts/0`,
        `PUT /api/public/requests/${TOKEN}/photos/00000000-0000-4000-8000-000000000002/parts/1`,
        `PUT /api/public/requests/${TOKEN}/photos/00000000-0000-4000-8000-000000000002/parts/2`,
      ],
    );
    const bytes = new Uint8Array(150_000).map((_, i) => i % 251);
    assert.equal(
      calls[1]?.headers.get("x-hum-part-sha256"),
      createHash("sha256").update(bytes.subarray(0, PART)).digest("hex"),
    );
    assert.equal(
      calls[1]?.headers.get("content-type"),
      "application/octet-stream",
    );
    assert.equal(calls[3]?.length, 150_000 - 2 * PART);
    assert.deepEqual(seen.at(0), { kind: "creating" });
    assert.deepEqual(seen.at(-1), {
      kind: "uploading",
      photos: 1,
      sent: 150_000,
      total: 150_000,
    });
  });

  it("resumes from the parts Hum already holds", async () => {
    const draft = await draftWith(150_000);
    const { api, calls } = hum({ parts: 3, held: [0, 1] });
    assert.deepEqual(await sendDraft(api, draft, LABEL, () => {}), {
      ok: true,
      token: TOKEN,
    });
    assert.deepEqual(
      calls.slice(1).map((c) => c.url.split("/").pop()),
      ["2"],
    );
  });

  it("sends the last part again when every part is in but the verified reply was lost", async () => {
    const draft = await draftWith(150_000);
    const { api, calls } = hum({ parts: 3, held: [0, 1, 2] });
    assert.deepEqual(await sendDraft(api, draft, LABEL, () => {}), {
      ok: true,
      token: TOKEN,
    });
    assert.deepEqual(
      calls.slice(1).map((c) => c.url.split("/").pop()),
      ["2"],
    );
  });

  it("says no connection when a part can't go, so Try again resumes", async () => {
    const draft = await draftWith(150_000);
    const { api } = hum({ parts: 3, partFails: 1 });
    assert.deepEqual(await sendDraft(api, draft, LABEL, () => {}), {
      ok: false,
      problem: { kind: "no_connection" },
    });
  });

  it("reads a limit refusal with its number and time", async () => {
    const draft = await draftWith(1000);
    const { api } = hum({
      parts: 1,
      createStatus: 429,
      createBody: {
        error: "device_limit",
        limit: 5,
        free_at: "2026-12-05T15:26:00.000Z",
      },
    });
    assert.deepEqual(await sendDraft(api, draft, LABEL, () => {}), {
      ok: false,
      problem: {
        kind: "device_limit",
        limit: 5,
        free_at: "2026-12-05T15:26:00.000Z",
      },
    });
  });

  it("sends a request with no photo straight to its link", async () => {
    const { api, calls } = hum({ parts: 0 });
    const draft = {
      ...emptyDraft("00000000-0000-4000-8000-000000000001"),
      text: "Leak",
    };
    const seen: SendProgress[] = [];
    assert.deepEqual(await sendDraft(api, draft, LABEL, (p) => seen.push(p)), {
      ok: true,
      token: TOKEN,
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(seen, [{ kind: "creating" }]);
  });
});

describe("reporting a problem from an asset page (#905)", () => {
  const ASSET = "00000000-0000-4000-8000-0000000000a1";
  const assetLabel = labelToken({ kind: "asset", id: ASSET });

  it("reads the asset's form, its location filled in, through the signed-in route", async () => {
    const asked: string[] = [];
    const api = createRequestsApi(async (input) => {
      asked.push(String(input));
      return Response.json({
        outcome: "requester_form",
        site_id: "00000000-0000-4000-8000-000000000d02",
        form: {
          site: "Riverside Plant",
          place: {
            kind: "asset",
            name: "Filler 2",
            code: "FL-02",
            path: ["Line 3"],
          },
          photo_limit: 5,
        },
      });
    });
    const found = await api.appLabel(assetLabel);
    assert.deepEqual(asked, [`/api/requester/labels/${assetLabel}`]);
    assert.ok(found.ok && found.value.outcome === "requester_form");
    assert.equal(found.value.form.place.name, "Filler 2");
    assert.deepEqual(found.value.form.place.path, ["Line 3"]);
  });

  it("asks for open requests like the draft with its words in the body, never the URL (#1693)", async () => {
    const draftId = "00000000-0000-4000-8000-000000000001";
    const match = {
      id: "00000000-0000-4000-8000-000000000009",
      description: "Water leaking from the seal",
      sent_at: "2026-12-30T14:00:00.000Z",
    };
    const api = createRequestsApi(async (input, init) => {
      assert.equal(
        String(input),
        `/api/requester/labels/${assetLabel}/matches`,
      );
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        description: "Seal leaking",
        draft_id: draftId,
      });
      return Response.json({ matches: [match] });
    });
    assert.deepEqual(await api.matches(assetLabel, "Seal leaking", draftId), {
      ok: true,
      value: [match],
    });
    const refused = createRequestsApi(async () =>
      Response.json({ error: "not_found" }, { status: 404 }),
    );
    const answer = await refused.matches(assetLabel, "Seal leaking", draftId);
    assert.equal(answer.ok, false);
  });

  it("reads one opened match at its site, and refuses anything else (#1693)", async () => {
    const id = "00000000-0000-4000-8000-0000000000e1";
    const row = {
      id,
      site_id: id,
      asset_id: null,
      location_id: id,
      description: "Water leaking from the seal",
      state: "sent",
      created_at: VERIFIED,
      photos: [],
    };
    const urls: string[] = [];
    const api = createRequestsApi(async (input) => {
      urls.push(String(input));
      return Response.json({ request: row });
    });
    const answer = await api.request("site-1", id);
    assert.ok(answer.ok);
    assert.equal(answer.value.description, row.description);
    assert.deepEqual(urls, [`/api/sites/site-1/requests/${id}`]);
    const odd = createRequestsApi(async () => Response.json({ requests: [] }));
    assert.equal((await odd.request("site-1", id)).ok, false);
  });

  it("tells a refused match from one worth trying again, and never why (#1693)", () => {
    assert.deepEqual(matchAnswer({ ok: true, value: 1 }), {
      kind: "ok",
      value: 1,
    });
    for (const error of ["not_found", "signed_out", "role_refused"])
      assert.deepEqual(matchAnswer({ ok: false, error: { error } }), {
        kind: "gone",
      });
    assert.deepEqual(
      matchAnswer({ ok: false, error: { error: "no_connection" } }),
      { kind: "failed" },
    );
    assert.deepEqual(
      matchAnswer({ ok: false, error: { error: "server_error", status: 502 } }),
      { kind: "failed" },
    );
  });

  it("reads a label the person can't send from as its outcome, with no form", async () => {
    for (const outcome of ["no_access", "unknown", "public_form"] as const) {
      const api = createRequestsApi(async () => Response.json({ outcome }));
      assert.deepEqual(await api.appLabel(assetLabel), {
        ok: true,
        value: { outcome },
      });
    }
  });

  it("sends through the route the phone uses, the asset's label on it, and its photos to the request", async () => {
    const draft = await draftWith(1000);
    const { api, calls } = hum({ parts: 1 });
    assert.deepEqual(await sendDraft(api, draft, assetLabel, () => {}, "app"), {
      ok: true,
      token: TOKEN,
    });
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        "POST /api/requester/requests",
        `PUT /api/public/requests/${TOKEN}/photos/00000000-0000-4000-8000-000000000002/parts/0`,
      ],
    );
    assert.deepEqual(calls[0]?.sent, {
      ...(calls[0]?.sent as object),
      label: assetLabel,
    });
  });
});

describe("the public API", () => {
  it("reads a label's outcome and a request's status", async () => {
    const api = createRequestsApi(async (input) =>
      String(input).startsWith("/api/public/labels/")
        ? Response.json({ outcome: "sign_in_required" })
        : Response.json({ error: "not_found" }, { status: 404 }),
    );
    assert.deepEqual(await api.label(LABEL), {
      ok: true,
      value: { outcome: "sign_in_required" },
    });
    assert.deepEqual(await api.status(TOKEN), {
      ok: false,
      error: { error: "not_found" },
    });
  });
});
