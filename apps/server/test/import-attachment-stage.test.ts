import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withActor } from "@hum/db";
import {
  bindAttachments,
  undoAttachments,
} from "../src/import-attachment-bind.ts";
import { previewAttachments } from "../src/import-attachment-stage.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("only the importing Admin at this site may stage and cancel a file", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = (await h.createSite("Lime Works", [])).id;
  const other = (await h.createSite("Stone Works", [])).id;
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const second = h.bearer(
    (await h.signIn(await h.person("Second", "Admin"))).token,
  );
  const id = randomUUID();
  const path = (s: string) => `/api/sites/${s}/imports/attachments/${id}`;
  const send = (at: string, headers: Record<string, string>, suffix = "") =>
    h.app.request(path(at) + suffix, {
      method: suffix ? "POST" : "PUT",
      headers: {
        ...headers,
        "content-type": suffix
          ? "application/json"
          : "application/octet-stream",
        "x-file-name": "guide.pdf",
      },
      body: "%PDF-1.7",
    });
  assert.equal((await send(site, admin)).status, 201);
  assert.equal((await send(site, second, "/cancel")).status, 404);
  assert.equal((await send(other, admin, "/cancel")).status, 404);
  assert.equal((await send(site, admin, "/cancel")).status, 200);
});

test("preview, concurrent binding, verified parts, quiet provenance and undo", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = (await h.createSite("North Works", [])).id;
  const headers = h.bearer((await h.signIn(h.admin)).token);
  const base = `http://hum.test/api/sites/${site}/imports`;
  const post = async (suffix: string, body: object) => {
    const res = await h.app.request(base + suffix, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = (await res.json()) as { digest: string };
    assert.ok(res.ok, JSON.stringify(result));
    return result;
  };
  const csv = {
    file_name: "zones.csv",
    file: Buffer.from("ID,Name\n1,West\n2,East\n").toString("base64"),
    mapping: { kind: "location", columns: [null, "name"], identify: 0 },
  };
  const batch = randomUUID();
  await post("", {
    ...csv,
    id: batch,
    digest: (await post("/preview", csv)).digest,
  });
  const id = randomUUID();
  const body = Buffer.from("%PDF-1.7");
  const put = (bytes: Buffer) =>
    h.app.request(base + "/attachments/" + id, {
      method: "PUT",
      headers: {
        ...headers,
        "x-file-name": "guide.pdf",
        "content-type": "application/octet-stream",
      },
      body: bytes,
    });
  assert.equal((await put(body)).status, 201);
  assert.equal((await put(Buffer.from("changed"))).status, 409);
  const selection = {
    ids: [id],
    rows: [
      { row: "0", names: ["guide.pdf", "missing.pdf", "https://old.invalid"] },
      { row: "1", names: ["guide.pdf"] },
    ],
  };
  const { digest, plan } = await previewAttachments(
    h.appPool,
    h.admin,
    site,
    selection,
  );
  assert.equal(plan.matched.length, 2);
  assert.equal(plan.missing.length, 1);
  assert.equal(plan.links.length, 1);
  const bind = (confirmed = digest) =>
    withActor(h.appPool, h.admin, (tx) =>
      bindAttachments(h.appPool, tx, site, batch, selection, confirmed),
    );
  await assert.rejects(bind("changed"));
  const [a, b] = await Promise.all([bind(), bind()]);
  assert.deepEqual(a, b);
  assert.equal(a.links.length, 2);
  const records = await h.pool.query(
    "SELECT p.data,v.mime_type,v.verified_at,d.location_id FROM document d JOIN document_version v ON d.id=v.document_id JOIN document_part p ON p.version_id=v.id",
  );
  assert.equal(records.rowCount, 2);
  for (const row of records.rows) {
    assert.deepEqual(row.data, body);
    assert.equal(row.mime_type, "application/pdf");
    assert.ok(row.verified_at);
  }
  assert.equal(
    (
      await h.pool.query(
        "SELECT 1 FROM audit_entry WHERE source='import' AND source_id=$1 AND table_name='document'",
        [batch],
      )
    ).rowCount,
    2,
  );
  await withActor(h.appPool, h.admin, (tx) => undoAttachments(tx, site, batch));
  assert.equal(
    (await h.pool.query("SELECT 1 FROM document WHERE archived_at IS NULL"))
      .rowCount,
    0,
  );
});
