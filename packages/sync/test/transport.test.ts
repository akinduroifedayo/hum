import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { httpTransport, TransportError } from "../src/device/index.ts";

type Sent = { url: string; headers: Record<string, string> };

function transport(token: string | null, answer: () => Promise<Response>) {
  const sent: Sent[] = [];
  const t = httpTransport({
    baseUrl: "https://hum.example.test/",
    token: () => token,
    fetch: async (url, init) => {
      sent.push({ url, headers: init.headers as Record<string, string> });
      return answer();
    },
  });
  return { t, sent };
}

async function failure(promise: Promise<unknown>): Promise<TransportError> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof TransportError);
    return err;
  }
  assert.fail("expected the call to fail");
}

describe("httpTransport", () => {
  it("sends the session token as a bearer credential", async () => {
    const { t, sent } = transport("t0ken", async () =>
      Response.json({ sites: [], pages: [] }),
    );
    await t.pull({ cursors: {} });
    assert.equal(sent[0]?.url, "https://hum.example.test/api/sync/pull");
    assert.equal(sent[0]?.headers.authorization, "Bearer t0ken");
  });

  it("sends no credential when there is no token", async () => {
    const { t, sent } = transport(null, async () =>
      Response.json({ receipts: [] }),
    );
    await t.push({ changes: [] });
    assert.equal(sent[0]?.headers.authorization, undefined);
  });

  it("tells an ended session from a dropped connection", async () => {
    const ended = await failure(
      transport("t0ken", async () =>
        Response.json({ error: "session_ended" }, { status: 401 }),
      ).t.pull({ cursors: {} }),
    );
    assert.equal(ended.status, 401);
    assert.equal(ended.error, "session_ended");

    const dropped = await failure(
      transport("t0ken", () =>
        Promise.reject(new TypeError("fetch failed")),
      ).t.pull({ cursors: {} }),
    );
    assert.equal(dropped.status, undefined);
    assert.equal(dropped.error, undefined);

    const busy = await failure(
      transport(
        "t0ken",
        async () => new Response("busy", { status: 503 }),
      ).t.pull({
        cursors: {},
      }),
    );
    assert.equal(busy.status, 503);
    assert.equal(busy.error, undefined);
  });

  it("names the sites whose pull cursors the server refused", async () => {
    const pull = (status: number, body: unknown) =>
      failure(
        transport("t0ken", async () => Response.json(body, { status })).t.pull({
          cursors: {},
        }),
      );

    const refused = await pull(400, {
      error: "cursor_refused",
      sites: ["site-a", "site-b"],
    });
    assert.equal(refused.error, "cursor_refused");
    assert.deepEqual(refused.refusedCursors, ["site-a", "site-b"]);

    for (const [status, body] of [
      [400, { error: "cursors must be an object" }],
      [400, { error: "cursor_refused" }],
      [400, { error: "cursor_refused", sites: [] }],
      [400, { error: "cursor_refused", sites: ["site-a", 7] }],
      [400, { error: "cursor_refused", sites: "site-a" }],
      [500, { error: "cursor_refused", sites: ["site-a"] }],
    ] as const)
      assert.equal(
        (await pull(status, body)).refusedCursors,
        undefined,
        JSON.stringify([status, body]),
      );
  });
});
