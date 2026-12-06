import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { createRequestsApi, sendDraft } from "../src/requests-api.ts";
import {
  type Draft,
  emptyDraft,
  photoDigest,
  type SendProgress,
} from "../src/requests-model.ts";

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
    });
    if (url === "/api/public/requests") {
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
