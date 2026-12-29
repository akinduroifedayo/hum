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

test("work order documents, approve, Use vN and Keep on phones reach their routes", async () => {
  const calls: Array<[string, string | undefined, unknown]> = [];
  const view = {
    instructions: [],
    groups: [],
    max_file_bytes: 1000,
    powers: {
      open: true,
      edit: true,
      note: true,
      approve: true,
      use_version: true,
      keep_on_phones: true,
    },
  };
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (url, init) => {
      calls.push([
        url.replace("https://hum.example.test", ""),
        init.method,
        init.body === undefined ? undefined : JSON.parse(String(init.body)),
      ]);
      return url.endsWith("/keep-on-phones")
        ? Response.json({ document_id: "doc", keep_on_phones: true })
        : Response.json(view);
    },
  });
  assert.equal((await api.workOrder("wo")).kind, "ok");
  assert.equal((await api.approve("v3", "d".repeat(64))).kind, "ok");
  assert.equal(
    (await api.useVersion("wo", "doc", { version_id: "v3", seen: "v2" })).kind,
    "ok",
  );
  assert.deepEqual(await api.keepOnPhones("doc", true), {
    kind: "ok",
    value: { document_id: "doc", keep_on_phones: true },
  });
  assert.deepEqual(calls, [
    ["/api/work-orders/wo/documents", "GET", undefined],
    ["/api/document-versions/v3/approve", "POST", { digest: "d".repeat(64) }],
    [
      "/api/work-orders/wo/documents/doc/use",
      "POST",
      { version_id: "v3", seen: "v2" },
    ],
    ["/api/documents/doc/keep-on-phones", "PUT", { keep: true }],
  ]);
});

test("a waiting version carries its file type when Hum sends one", async () => {
  const version = {
    id: "v1",
    number: 1,
    file_name: "lockout.docx",
    mime_type: "application/msword",
    byte_size: 10,
    verified_at: "2026-12-05T10:00:00Z",
    created_by_name: "Avery Planner",
    digest: "a".repeat(64),
    part_size: 65536,
    approval: null,
  };
  const answerWith = (waiting: object) => ({
    instructions: [
      {
        id: "loto",
        title: "Lockout P-101",
        safety: true,
        archived_at: null,
        state: { kind: "unapproved", waiting },
        open: version,
        use_newest: null,
        status: [],
      },
    ],
    groups: [],
    max_file_bytes: 1000,
    powers: {
      open: true,
      edit: false,
      note: false,
      approve: true,
      use_version: false,
      keep_on_phones: false,
    },
  });
  const waiting = { version_id: "v1", number: 1, approve: true };
  const read = async (sent: object) => {
    const api = documentsApi("https://hum.example.test", "fixture-token", {
      fetch: async () => Response.json(answerWith(sent)),
    });
    const answer = await api.workOrder("wo");
    return answer.kind === "ok"
      ? answer.value.instructions[0]?.state.waiting
      : answer.kind;
  };
  assert.deepEqual(
    await read({ ...waiting, mime_type: "application/msword" }),
    {
      ...waiting,
      mime_type: "application/msword",
    },
  );
  assert.deepEqual(await read(waiting), waiting);
  assert.equal(await read({ ...waiting, mime_type: 7 }), "unreachable");
});

test("Use vN refusals keep the issued number and the clash", async () => {
  const answers = [
    { error: "work_order_started", issued_number: 2 },
    { error: "work_order_changed" },
  ];
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async () => Response.json(answers.shift(), { status: 409 }),
  });
  const input = { version_id: "v3", seen: "v2" };
  assert.deepEqual(await api.useVersion("wo", "doc", input), {
    kind: "refused",
    error: { error: "work_order_started", issued_number: 2 },
  });
  assert.deepEqual(await api.useVersion("wo", "doc", input), {
    kind: "refused",
    error: { error: "work_order_changed" },
  });
});

test("a new work instruction sends safety only when marked", async () => {
  const bodies: unknown[] = [];
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({
        document_id: "doc",
        version_id: "v1",
        part_size: 1048576,
        part_count: 1,
      });
    },
  });
  const file = {
    version_id: "v1",
    file_name: "lockout.pdf",
    mime_type: "application/pdf",
    byte_size: 10,
    part_size: 1048576,
    part_count: 1,
    digest: "a".repeat(64),
  };
  const owner = { kind: "work_order", id: "wo" } as const;
  await api.start({ kind: "new", owner, title: "Lockout", safety: true }, file);
  await api.start({ kind: "new", owner, title: "Steps" }, file);
  assert.deepEqual(bodies, [
    { owner, title: "Lockout", file, safety: true },
    { owner, title: "Steps", file },
  ]);
});

test("a PM's work instructions load from the PM, and another owner's list is refused", async () => {
  const powers = {
    open: true,
    edit: true,
    note: false,
    approve: true,
    use_version: false,
    keep_on_phones: false,
  };
  const pm_status = {
    id: "pm-1",
    site_id: "site",
    install_id: "epoch",
    version: 5,
    switched_off: true,
  };
  let owner = { kind: "pm", id: "pm-1", name: "PM-0042" };
  const api = documentsApi("https://hum.example.test", "fixture-token", {
    fetch: async (url) => {
      if (url === "https://hum.example.test/api/document-versions/v2/approve")
        return Response.json({
          owner,
          powers,
          pm_status,
          id: "doc",
          title: "Steps",
          versions: [],
          notes: [],
          archived_at: null,
          max_file_bytes: 1000,
        });
      assert.equal(url, "https://hum.example.test/api/pms/pm-1/documents");
      return Response.json({
        owner,
        pm_status,
        documents: [],
        instructions: [],
        powers,
        max_file_bytes: 1000,
      });
    },
  });
  const answer = await api.pm("pm-1");
  assert.equal(answer.kind, "ok");
  if (answer.kind === "ok") assert.equal(answer.value.owner.kind, "pm");
  const approved = await api.approvePm("v2", "d".repeat(64));
  for (const reply of [approved, answer]) {
    assert.equal(reply.kind, "ok");
    if (reply.kind === "ok") assert.deepEqual(reply.value.pm_status, pm_status);
  }
  owner = { kind: "work_order", id: "pm-1", name: "WO-1130" };
  assert.notEqual((await api.pm("pm-1")).kind, "ok");
});
