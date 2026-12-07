import assert from "node:assert/strict";
import { test } from "node:test";
import { documentsApi } from "../src/documents/api.ts";

test("document calls use scoped bearer credentials and parse the answer", async () => {
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        "https://hum.example.test/api/assets/asset%20id/documents",
      );
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer fixture-token",
      );
      return Response.json({
        count: 0,
        groups: [],
        max_file_bytes: 1000,
        powers: {
          open: true,
          edit: false,
          note: false,
          approve: false,
          use_version: false,
          keep_on_phones: false,
        },
      });
    },
  });
  const answer = await api.asset("asset id");
  assert.equal(answer.kind, "ok");
  assert.equal(
    api.content("v/1")?.uri,
    "https://hum.example.test/api/document-versions/v%2F1/content",
  );
});

test("an insecure custom server receives neither the bearer nor file bytes", async () => {
  const api = documentsApi("http://hum.example.test", "fixture-token", {
    fetch: async () => assert.fail("sent credentials"),
  });
  assert.equal(api.content("version"), null);
  assert.deepEqual(await api.asset("id"), { kind: "unreachable" });
  assert.deepEqual(await api.put("version", 0, new Uint8Array(1), "hash"), {
    kind: "unreachable",
  });
});

test("archive sends a JSON request to the scoped document endpoint", async () => {
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        "https://hum.example.test/api/documents/doc%2F1/archive",
      );
      assert.equal(init.method, "POST");
      assert.equal(
        new Headers(init.headers).get("content-type"),
        "application/json",
      );
      assert.equal(init.body, "{}");
      return Response.json({ error: "not_found" }, { status: 404 });
    },
  });
  assert.deepEqual(await api.archive("doc/1"), {
    kind: "refused",
    error: { error: "not_found" },
  });
});

test("a binary part preserves its hash and raw bytes", async () => {
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (url, init) => {
      assert.match(url, /\/document-versions\/v1\/parts\/2$/);
      assert.equal(init.method, "PUT");
      assert.equal(
        new Headers(init.headers).get("x-hum-part-sha256"),
        "test-hash",
      );
      assert.deepEqual(init.body, new Uint8Array([0, 255]));
      return Response.json({ received: [0, 1, 2], verified_at: "done" });
    },
  });
  assert.deepEqual(
    await api.put("v1", 2, new Uint8Array([0, 255]), "test-hash"),
    {
      kind: "ok",
      value: { received: [0, 1, 2], verified_at: "done" },
    },
  );
});

test("a changed server limit is returned to the draft", async () => {
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async () =>
      Response.json(
        { error: "file_too_large", max_file_bytes: 500 },
        { status: 413 },
      ),
  });
  const answer = await api.start(
    { kind: "version", documentId: "doc" },
    {
      version_id: "v1",
      file_name: "large.pdf",
      mime_type: "application/pdf",
      byte_size: 1000,
      part_size: 65536,
      part_count: 1,
      digest: "digest",
    },
  );
  assert.deepEqual(answer, {
    kind: "refused",
    error: { error: "file_too_large", max_file_bytes: 500 },
  });
});
