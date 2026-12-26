import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { writePackage } from "../src/full-export-build.ts";
import {
  bindAttachments,
  undoAttachments,
} from "../src/import-attachment-bind.ts";
import {
  attachmentScratch,
  previewAttachments,
  sealedFile,
  uploadAttachment,
} from "../src/import-attachment-stage.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("only the importing Admin at this site may stage and cancel a file", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = (await h.createSite("Lime Works", [])).id;
  const other = (await h.createSite("Stone Works", [])).id;
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const person = await h.person("Second", "Admin");
  const second = h.bearer((await h.signIn(person)).token);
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
  await assert.rejects(
    previewAttachments(h.appPool, h.admin, site, { ids: [id], rows: [] }),
    { status: 404 },
  );
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
  });
  await writer.add(
    "folder/photo.jpg",
    new Uint8ArrayReader(Buffer.from([255, 216, 255, 217])),
  );
  await writer.add("extra.pdf", new Uint8ArrayReader(Buffer.from("download")));
  const response = await h.app.request(path(site), {
    method: "PUT",
    headers: {
      ...admin,
      "content-type": "application/octet-stream",
      "x-attachment-kind": "zip",
    },
    body: await writer.close(),
  });
  assert.equal(response.status, 201);
  const zip = await previewAttachments(h.appPool, h.admin, site, {
    ids: [id],
    rows: [{ row: "0", names: ["photo.jpg"] }],
  });
  assert.equal(zip.plan.matched[0]?.file.description.mime, "image/jpeg");
  assert.equal(zip.plan.extra[0]?.description.mime, "application/octet-stream");
  assert.equal((await send(site, admin, "/cancel")).status, 200);
  let started = () => {};
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = uploadAttachment(h.appPool, h.admin, site, id, "guide.pdf", {
    signal: new AbortController().signal,
    body: new ReadableStream<Uint8Array>(
      {
        pull() {
          started();
        },
      },
      { highWaterMark: 0 },
    ),
  });
  const stopped = assert.rejects(pending, { status: 409 });
  await waiting;
  assert.equal((await send(site, admin)).status, 409);
  assert.equal((await send(site, admin, "/cancel")).status, 200);
  await stopped;
  assert.equal((await send(site, second)).status, 201);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", person, { company_role: null }),
  );
  await assert.rejects(
    previewAttachments(h.appPool, person, site, { ids: [id], rows: [] }),
    { status: 404 },
  );
  assert.ok([403, 404].includes((await send(site, second)).status));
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
    h.app.request(`${base}/attachments/${id}`, {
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
  await assert.rejects(bind("changed"), { status: 409 });
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { max_file_bytes: 4 }),
  );
  await assert.rejects(bind(), { status: 409 });
  const smaller = await previewAttachments(h.appPool, h.admin, site, selection);
  assert.equal(smaller.plan.rejected[0]?.reason, "file_too_large");
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { max_file_bytes: plan.maxFileBytes }),
  );
  // A failed outer transaction leaves no partial version. The same confirmed batch may retry.
  await assert.rejects(
    withActor(h.appPool, h.admin, async (tx) => {
      await bindAttachments(h.appPool, tx, site, batch, selection, digest);
      const quiet = await tx.client.query(
        "SELECT current_setting('hum.quiet') AS quiet",
      );
      assert.equal(quiet.rows[0].quiet, "true");
      throw new Error("rollback");
    }),
    /rollback/,
  );
  assert.equal((await h.pool.query("SELECT FROM document")).rowCount, 0);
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
  const db = await h.appPool.connect();
  const chunks: Buffer[] = [];
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        humVersion: "test",
        madeBy: h.admin,
        async progress() {},
      },
      new WritableStream({
        write(chunk) {
          chunks.push(Buffer.from(chunk));
        },
      }),
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
  const zip = new ZipReader(new Uint8ArrayReader(Buffer.concat(chunks)), {
    useWebWorkers: false,
    checkSignature: true,
  });
  try {
    const entries = await zip.getEntries();
    async function read(path: string) {
      const entry = entries.find((e) => e.filename === path);
      assert.ok(entry && !entry.directory);
      return Buffer.from(await entry.getData(new Uint8ArrayWriter()));
    }
    const history = JSON.parse(
      (await read("records/import_batch.jsonl")).toString(),
    );
    assert.deepEqual(history.attachments, a);
    for (const link of a.links)
      assert.deepEqual(await read(`files/documents/${link.version}.pdf`), body);
  } finally {
    await zip.close();
  }
  await withActor(h.appPool, h.admin, (tx) => undoAttachments(tx, site, batch));
  assert.equal(
    (await h.pool.query("SELECT 1 FROM document WHERE archived_at IS NULL"))
      .rowCount,
    0,
  );
});

test("a changed descriptor is rejected even when the file length stays the same", async () => {
  const file = await attachmentScratch();
  try {
    await file.writeFile("one");
    const staged = await sealedFile(file, 3);
    assert.equal((await staged.range(0, 3)).toString(), "one");
    await file.write("two", 0);
    await assert.rejects(staged.range(0, 3), { status: 409 });
  } finally {
    await file.close();
  }
});
