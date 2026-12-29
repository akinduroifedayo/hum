import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type ImportField,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  parseSavedMatches,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { createDocumentsService } from "../src/documents.ts";
import { writePackage } from "../src/full-export-build.ts";
import { addAttachment } from "../src/import-attachment-stage.ts";
import { createImportsService } from "../src/imports.ts";
import { restoreInto } from "./restore-into.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Answered = { status: number; body: unknown };
type Supply = { id: string; files: number };

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const jpeg = (text: string) =>
  Buffer.concat([Buffer.from([255, 216, 255]), Buffer.from(text)]);
const pdf = (text: string) => Buffer.from(`%PDF-1.7 ${text}`);

/** Five pumps: two files, a link, a missing one, a name used twice and a file too large. */
const PUMPS = [
  "ID,Name,Files",
  "P1,Feed pump,front.jpg; guide.pdf ;front.jpg",
  "P2,Drain pump,guide.pdf;https://old.example.test/files/2",
  "P3,Sump pump,lost.pdf",
  "P4,Dose pump,twice.pdf",
  "P5,Spare pump,big.bin",
].join("\n");
const FILES: Record<string, Buffer> = {
  "plant/front.jpg": jpeg("front"),
  "plant/guide.pdf": pdf("guide"),
  "plant/a/twice.pdf": pdf("one"),
  "plant/b/twice.pdf": pdf("two"),
  "plant/unused.pdf": pdf("unused"),
};

async function zipOf(files: Record<string, Buffer>, level?: number) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [path, bytes] of Object.entries(files))
    await zip.add(path, new Uint8ArrayReader(bytes), { level });
  return Buffer.from(await zip.close());
}

describe("photos and documents beside the import files (#1485)", () => {
  let h: SyncHarness;
  let ada: Record<string, string>;
  let site: string;

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  beforeEach(async () => {
    site = (await h.createSite(`Works ${randomUUID().slice(0, 8)}`, [])).id;
  });

  const at = (path = "", where = site) =>
    `http://hum.test/api/sites/${where}/imports${path}`;
  async function call(
    method: string,
    url: string,
    body?: unknown,
    headers = ada,
  ): Promise<Answered> {
    const res = await h.app.request(url, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  async function send(
    id: string,
    path: string,
    bytes: Buffer | null,
    extra: Record<string, string> = {},
    headers = ada,
  ): Promise<Answered> {
    const res = await h.app.request(at(`/attachments/${id}`), {
      method: "PUT",
      headers: {
        ...headers,
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(path),
        ...extra,
      },
      body: bytes,
    });
    return { status: res.status, body: await res.json() };
  }
  const asZip = { "x-attachment-kind": "zip" };
  async function folder(files = FILES): Promise<Supply> {
    const id = randomUUID();
    const sent = await Promise.all(
      Object.entries(files).map(([path, bytes]) => send(id, path, bytes)),
    );
    for (const { status, body } of sent)
      assert.equal(status, 201, JSON.stringify(body));
    return { id, files: sent.length };
  }
  async function zip(files = FILES): Promise<Supply> {
    const id = randomUUID();
    const sent = await send(id, "plant.zip", await zipOf(files), asZip);
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    return { id, files: 1 };
  }

  function request(
    csv = PUMPS,
    {
      attachments = undefined as Supply | undefined,
      columns = [null, "name", "attachments"] as (ImportField | null)[],
      location = undefined as string | undefined,
      continues = undefined as string | null | undefined,
      kind = "location" as ImportMapping["kind"],
    } = {},
  ) {
    const column = columns.indexOf("attachments");
    const mapping: ImportMapping = {
      kind,
      columns,
      identify: 0,
      ...(column < 0 ? {} : { rules: [{ column, separator: ";" as const }] }),
    };
    return {
      files: [
        {
          file_name: "pumps.csv",
          file: Buffer.from(csv).toString("base64"),
          sources: [
            {
              sheet: null,
              header_row: 1,
              mappings: [mapping],
              ...(location && {
                placements: [{ row: 2, target: { id: location } }],
              }),
              ...(continues !== undefined && { continues }),
            },
          ],
        },
      ],
      ...(attachments ? { attachments } : {}),
    };
  }
  type Request = ReturnType<typeof request>;
  async function preview(body: Request): Promise<ImportPreview> {
    const res = await call("POST", at("/preview"), body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  const confirm = (body: Request, digest: string, id: string = randomUUID()) =>
    call("POST", at(), { ...body, id, digest });
  async function run(body: Request): Promise<ImportReport> {
    const res = await confirm(body, (await preview(body)).digest);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  const documents = async () =>
    (
      await h.pool.query<{
        id: string;
        owner: string;
        title: string;
        file_name: string;
        archived: boolean;
        version: string;
        bytes: Buffer;
      }>(
        `SELECT d.id, d.title, l.name AS owner, v.file_name, v.id AS version,
                d.archived_at IS NOT NULL AS archived,
                (SELECT string_agg(p.data, ''::bytea ORDER BY p.part_index)
                 FROM document_part p WHERE p.version_id = v.id) AS bytes
         FROM document d JOIN document_version v ON v.document_id = d.id
         JOIN location l ON l.id = d.location_id
         WHERE d.site_id = $1 ORDER BY l.name, v.file_name`,
        [site],
      )
    ).rows;
  const batches = async () =>
    (
      await h.pool.query("SELECT id FROM import_batch WHERE site_id = $1", [
        site,
      ])
    ).rowCount;
  const setLimit = (max_file_bytes: number) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { max_file_bytes }),
    );
  async function undoPlan(id: string): Promise<ImportUndo> {
    return parseImportUndo((await call("GET", at(`/${id}/undo`))).body);
  }

  // Run the small aggregate-budget cases before other tests stage files.
  it("retries a ZIP over half the supply budget and imports after a lost reply", async () => {
    const id = randomUUID();
    await setLimit(100);
    const bytes = await zipOf(
      { "guide.pdf": pdf("guide"), "oversized.bin": Buffer.alloc(2304, 7) },
      0,
    );
    const budget = {
      supplyBytes: bytes.length,
      scratchBytes: bytes.length * 2,
    };
    assert.ok(bytes.length > 2048);
    const upload = (
      body: ReadableStream<Uint8Array>,
      supplyId = id,
      actor = h.admin,
      where = site,
    ) =>
      addAttachment(
        h.appPool,
        actor,
        where,
        supplyId,
        { path: "plant.zip", zip: true },
        { body, signal: new AbortController().signal },
        budget,
      );
    await upload(new Blob([bytes]).stream());
    const body = request("ID,Name,Files\nP1,Feed pump,guide.pdf", {
      attachments: { id, files: 1 },
    });
    const { digest } = await preview(body);
    // The client lost the successful PUT reply. Resend with different chunking.
    const bodyStream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let at = 0; at < bytes.length; at += 119)
          c.enqueue(bytes.subarray(at, at + 119));
        c.close();
      },
    });
    await upload(bodyStream);
    // Another actor and site fill the shared store with a separate supply.
    const actor = await h.person("ZIP sender", "Admin");
    const other = (await h.createSite(`Other ${randomUUID()}`, [])).id;
    const otherId = randomUUID();
    const repeat = () => new Blob([bytes]).stream();
    await upload(repeat(), otherId, actor, other);
    await assert.rejects(upload(repeat(), randomUUID()), { problem: "full" });
    await Promise.all([upload(repeat()), upload(repeat())]);
    const otherHeaders = h.bearer((await h.signIn(actor)).token);
    assert.equal((await cancel(otherId, {}, otherHeaders, other)).status, 200);
    await assert.rejects(upload(new Blob([bytes, bytes]).stream()), {
      problem: "too_large",
    });
    assert.equal((await preview(body)).digest, digest);
    assert.equal((await confirm(body, digest)).status, 201);
    assert.deepEqual(
      (await documents()).map((file) => file.bytes),
      [pdf("guide")],
    );
  });

  it("charges replaced and removed ranges while keeping an interrupted member", async () => {
    const id = randomUUID();
    const attachments = { id, files: 3 };
    await setLimit(200_000);
    const budget = { supplyBytes: 350_000, scratchBytes: 400_000 };
    const first = pdf("original");
    const middle = Buffer.alloc(130_000, 7);
    const last = pdf("last");
    const body = request("ID,Name,Files\nP1,Feed pump,first.pdf;last.pdf", {
      attachments,
    });
    const put = (
      path: string,
      bytes: Buffer | ReadableStream<Uint8Array>,
      signal = new AbortController().signal,
      scratchBytes = budget.scratchBytes,
    ) =>
      addAttachment(
        h.appPool,
        h.admin,
        site,
        id,
        { path, zip: false },
        {
          body: Buffer.isBuffer(bytes) ? new Blob([bytes]).stream() : bytes,
          signal,
        },
        { ...budget, scratchBytes },
      );

    await put("first.pdf", first);
    await put("middle.bin", middle);
    await put("last.pdf", last);
    const changed = Buffer.from(middle);
    changed[changed.length - 1] = 8;
    await put("middle.bin", changed);
    await put("middle.bin", changed, undefined, 0);
    const { digest } = await preview(body);
    const lost = new AbortController();
    let waiting = () => {};
    const written = new Promise<void>((resolve) => {
      waiting = resolve;
    });
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          pulls++;
          if (pulls === 1) c.enqueue(changed.subarray(0, 65536));
          else if (pulls === 2) c.enqueue(pdf("changed suffix"));
          else waiting();
        },
      },
      { highWaterMark: 0 },
    );
    const failed = assert.rejects(put("middle.bin", stream, lost.signal), {
      problem: "gone",
    });
    await written;
    lost.abort();
    await failed;
    assert.equal((await preview(body)).digest, digest);
    await put("middle.bin", changed, undefined, 0);

    await assert.rejects(put("extra.bin", Buffer.alloc(91_000)), {
      problem: "too_large",
    });
    await assert.rejects(
      put("extra.bin", Buffer.alloc(41_000), undefined, 300_000),
      {
        problem: "full",
      },
    );
    await put("first.pdf", first.subarray(0, first.length - 1));
    const final = pdf("replacement");
    await put("first.pdf", final);
    assert.notEqual((await preview(body)).digest, digest);
    assert.equal(
      (
        await cancel(id, {
          files: [{ path: "middle.bin", zip: false }],
        })
      ).status,
      200,
    );
    await assert.rejects(put("extra.bin", Buffer.alloc(91_000)), {
      problem: "too_large",
    });
    await run({ ...body, attachments: { id, files: 2 } });
    assert.deepEqual(
      (await documents()).map((file) => file.bytes),
      [final, last],
    );
  });

  for (const [form, supply] of [
    ["folder", folder],
    ["ZIP", zip],
  ] as const)
    it(`attaches what a ${form} matches, lists the rest and keeps the report`, async () => {
      await setLimit(100);
      const attachments = await supply({
        ...FILES,
        ...(form === "ZIP" ? { "plant/big.bin": Buffer.alloc(101, 7) } : {}),
      });
      if (form === "folder") {
        const big = await send(attachments.id, "plant/big.bin", null, {
          "x-file-size": "101",
        });
        assert.deepEqual(big.body, { max_file_bytes: 100, send: false });
        attachments.files++;
      }
      const body = request(PUMPS, { attachments });
      const before = await preview(body);
      const report = before.attachments;
      assert.ok(report);
      assert.deepEqual(report.matched, [
        { outcome: 0, name: "front.jpg" },
        { outcome: 0, name: "guide.pdf" },
        { outcome: 1, name: "guide.pdf" },
      ]);
      assert.deepEqual(report.missing, [{ outcome: 2, name: "lost.pdf" }]);
      assert.deepEqual(report.links, [
        { outcome: 1, name: "https://old.example.test/files/2" },
      ]);
      assert.deepEqual(
        report.extra.map((f) => f.path),
        ["plant/unused.pdf"],
      );
      assert.deepEqual(
        report.ambiguous.map((f) => [f.name, f.files.sort(), f.outcomes]),
        [["twice.pdf", ["plant/a/twice.pdf", "plant/b/twice.pdf"], [3]]],
      );
      assert.deepEqual(report.rejected, [
        {
          path: "plant/big.bin",
          size: 101,
          reason: "file_too_large",
          outcomes: [4],
        },
      ]);
      assert.equal(report.max_file_bytes, 100);
      assert.equal(before.counts.new, 5);
      assert.equal(await batches(), 0);

      const id = randomUUID();
      const done = await confirm(body, before.digest, id);
      assert.equal(done.status, 201, JSON.stringify(done.body));
      assert.deepEqual(parseImportReport(done.body).attachments, report);
      assert.deepEqual(
        (await documents()).map((d) => [d.owner, d.file_name, d.bytes]),
        [
          ["Drain pump", "guide.pdf", FILES["plant/guide.pdf"]],
          ["Feed pump", "front.jpg", FILES["plant/front.jpg"]],
          ["Feed pump", "guide.pdf", FILES["plant/guide.pdf"]],
        ],
      );
      // The answer was lost: the same import again makes no second copy.
      assert.deepEqual(
        (await confirm(body, before.digest, id)).body,
        done.body,
      );
      assert.equal((await documents()).length, 3);
      assert.deepEqual((await call("GET", at(`/${id}`))).body, done.body);
      // Its staged bytes are let go once they are in.
      assert.equal((await call("POST", at("/preview"), body)).status, 409);
    });

  const three = async () => {
    const attachments = await folder();
    const body = request(PUMPS, { attachments });
    return { attachments, body, digest: (await preview(body)).digest };
  };
  const refusal = ({ status, body }: Answered) => [
    status,
    (body as { error: string }).error,
    (body as { problem?: string }).problem,
  ];
  const cancel = (id: string, body = {}, headers = ada, where = site) =>
    call("POST", at(`/attachments/${id}/cancel`, where), body, headers);
  const nothingIn = async () => {
    assert.equal(await batches(), 0);
    assert.deepEqual(await documents(), []);
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM location WHERE site_id = $1 AND name LIKE '% pump'",
      [site],
    );
    assert.equal(rowCount, 0);
  };
  /** Holds the site's import lock, as another import would, while `work` runs. */
  async function whileLocked(work: (waiting: () => Promise<void>) => unknown) {
    const other = await h.pool.connect();
    try {
      await other.query("BEGIN");
      await other.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
        [site],
      );
      await work(async () => {
        for (let i = 0; i < 200; i++) {
          const { rowCount } = await h.pool.query(
            `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
          );
          if (rowCount) return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.fail("the import never waited for the lock");
      });
    } finally {
      await other.query("COMMIT");
      other.release();
    }
  }

  it("rejects an overlong JPEG name without losing its companion", async () => {
    const name = `${"x".repeat(252)}.jpg`;
    const photo = jpeg("front");
    const guide = pdf("guide");
    const attachments = await folder({ [name]: photo, "guide.pdf": guide });
    const body = request(`ID,Name,Files\n1,Feed pump,${name};guide.pdf`, {
      attachments,
    });
    const before = await preview(body);
    assert.deepEqual(before.attachments?.rejected, [
      { path: name, size: photo.length, reason: "unsupported", outcomes: [0] },
    ]);
    assert.deepEqual(before.attachments?.matched, [
      { outcome: 0, name: "guide.pdf" },
    ]);
    const done = await confirm(body, before.digest);
    assert.equal(done.status, 201, JSON.stringify(done.body));
    const report = parseImportReport(done.body);
    assert.deepEqual(report.attachments, before.attachments);
    assert.deepEqual(
      (await documents()).map((d) => [d.file_name, d.bytes]),
      [["guide.pdf", guide]],
    );
  });

  it("trims a shortened fallback title when the stem has no words", async () => {
    const stem = "_".repeat(199);
    const name = `${stem} _.pdf`;
    const attachments = await folder({ [name]: pdf("guide") });
    await run(request(`ID,Name,Files\n1,Feed pump,${name}`, { attachments }));
    assert.deepEqual(
      (await documents()).map((d) => [d.file_name, d.title]),
      [[name, stem]],
    );
  });

  it("brings a file with the records of a file that names none, and lists every name when no file came", async () => {
    const attachments = await folder({ "a.pdf": pdf("a") });
    const unnamed = request("ID,Name\n1,West pump", {
      attachments,
      columns: [null, "name"],
    });
    const { attachments: report } = await run(unnamed);
    assert.deepEqual(report?.extra, [{ path: "a.pdf", size: 10 }]);

    const alone = await run(
      request("ID,Name,Files\n2,East pump,b.pdf;www.example.test/c;../d.pdf", {
        continues: null,
      }),
    );
    assert.deepEqual(alone.attachments?.missing, [
      { outcome: 0, name: "b.pdf" },
      { outcome: 0, name: "../d.pdf", invalid: true },
    ]);
    assert.deepEqual(alone.attachments?.links, [
      { outcome: 0, name: "www.example.test/c" },
    ]);
    assert.deepEqual(await documents(), []);
  });

  it("holds supplied files on unchanged records", async () => {
    const first = await run(
      request("ID,Name\nP1,Feed pump", { columns: [null, "name"] }),
    );
    const attachments = await folder();
    const { attachments: report, counts } = await run(
      request(PUMPS, { attachments, continues: first.id }),
    );
    assert.equal(counts.no_change, 1);
    assert.deepEqual(report?.not_new, [
      { outcome: 0, name: "front.jpg" },
      { outcome: 0, name: "guide.pdf" },
    ]);
    assert.deepEqual(
      (await documents()).map((d) => d.owner),
      ["Drain pump"],
    );
  });

  it("attaches on a confirmed refresh alongside new records without fetching links", async (t) => {
    const first = await run(
      request("ID,Name\nP1,Feed pump\nP3,West pump", {
        columns: [null, "name"],
      }),
    );
    const attachments = await folder({
      "tile.png": png,
      "note.txt": Buffer.from("Bay seven"),
    });
    const csv =
      "ID,Name,Files\nP1,Feed pump east,note.txt\nP2,Drain pump,tile.png;https://old.example.test/p";
    const outbound = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("unexpected fetch");
    });
    const ask = await call(
      "POST",
      at("/preview"),
      request(csv, { attachments }),
    );
    assert.equal(ask.status, 409);
    assert.equal((ask.body as { error: string }).error, "sources_needed");
    const body = request(csv, { attachments, continues: first.id });
    const seen = await preview(body);
    assert.equal(seen.counts.refreshed, 1);
    assert.equal(seen.counts.new, 1);
    assert.deepEqual(
      seen.missing.map((r) => r.source_id),
      ["P3"],
    );
    const saved = await run(body);
    assert.equal(saved.outcomes[0]?.record_id, first.outcomes[0]?.record_id);
    assert.equal(saved.outcomes[0]?.result, "refreshed");
    assert.deepEqual(saved.attachments, seen.attachments);
    assert.deepEqual(saved.attachments?.not_new, []);
    assert.deepEqual(saved.attachments?.matched, [
      { outcome: 0, name: "note.txt" },
      { outcome: 1, name: "tile.png" },
    ]);
    assert.deepEqual(saved.attachments?.links, [
      { outcome: 1, name: "https://old.example.test/p" },
    ]);
    assert.deepEqual(
      (await documents()).map((d) => [d.owner, d.bytes]),
      [
        ["Drain pump", png],
        ["Feed pump east", Buffer.from("Bay seven")],
      ],
    );
    assert.equal((await undoPlan(saved.id)).state, "ready");
    assert.equal(outbound.mock.callCount(), 0);
  });

  const note = Buffer.from("Check the north bearing.");
  const next = Buffer.from("Check the south bearing.");
  async function initial() {
    return run(
      request("ID,Name,Files\nP1,Feed,old.txt\nP2,West,\nP3,East,", {
        attachments: await folder({ "old.txt": note }),
      }),
    );
  }

  async function change(continues: string) {
    return request("ID,Name,Files\nP1,Feed II,copy.txt;new.txt;again.txt", {
      continues,
      attachments: await folder({
        "copy.txt": note,
        "new.txt": next,
        "again.txt": next,
      }),
    });
  }

  it("deduplicates by bytes per record and holds files on unchanged and skipped rows", async () => {
    const first = await initial();
    const id = first.outcomes[2]?.record_id;
    assert.ok(id);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "location", id, { name: "Mine" }),
    );
    const body = await change(first.id);
    assert.ok(body.files[0]);
    body.files[0].file = Buffer.from(
      "ID,Name,Files\nP1,Feed II,copy.txt;new.txt;again.txt\nP2,West,new.txt\nP3,East II,copy.txt\nP4,South,new.txt;again.txt",
    ).toString("base64");
    const seen = await preview(body);
    assert.deepEqual(
      seen.outcomes.map((o) => o.result),
      ["refreshed", "no_change", "skipped", "new"],
    );
    const saved = await run(body);
    assert.deepEqual(saved.attachments, seen.attachments);
    assert.deepEqual(saved.attachments?.matched, [
      { outcome: 0, name: "new.txt" },
      { outcome: 3, name: "new.txt" },
    ]);
    assert.deepEqual(
      saved.attachments?.not_new.map((r) => [r.outcome, r.name]).sort(),
      [
        [0, "again.txt"],
        [0, "copy.txt"],
        [1, "new.txt"],
        [2, "copy.txt"],
        [3, "again.txt"],
      ],
    );
    assert.deepEqual(
      (await documents()).map((d) => [d.owner, d.bytes]),
      [
        ["Feed II", next],
        ["Feed II", note],
        ["South", next],
      ],
    );
    const again = await run(
      request("ID,Name,Files\nP1,Feed III,renamed.txt", {
        continues: first.id,
        attachments: await folder({ "renamed.txt": next }),
      }),
    );
    assert.deepEqual(again.attachments?.matched, []);
    assert.equal((await documents()).length, 3);
  });

  async function waiting() {
    for (let i = 0; i < 400; i++) {
      const { rowCount } = await h.pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'",
      );
      if (rowCount) return;
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.fail("nothing waited for a lock");
  }

  it("rechecks duplicate decisions after an archive in flight, with no stale writes", async () => {
    const first = await initial();
    const body = await change(first.id);
    const seen = await preview(body);
    const [old] = await documents();
    assert.ok(old);
    let pending: Promise<Answered> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "document", old.id, {
        archived_at: new Date(),
        archived_by: h.admin,
      });
      pending = confirm(body, seen.digest);
      await waiting();
    });
    const sent = await pending;
    assert.ok(sent);
    assert.equal(sent.status, 409);
    assert.equal(await batches(), 1);
    assert.deepEqual(
      (await documents()).map((d) => d.owner),
      ["Feed"],
    );
    const fresh = await preview(body);
    assert.deepEqual((sent.body as { preview: unknown }).preview, fresh);
    assert.equal(fresh.attachments?.matched.length, 2);
    assert.equal((await run(body)).attachments?.matched.length, 2);
  });

  it("compares only the latest verified version and leaves ordinary uploads alone", async () => {
    const first = await initial();
    const owner = first.outcomes[0]?.record_id;
    const [old] = await documents();
    assert.ok(owner && old);
    const service = createDocumentsService({ pool: h.appPool });
    const file = (bytes: Buffer) => ({
      version_id: randomUUID(),
      file_name: "work.txt",
      mime_type: "application/octet-stream",
      byte_size: bytes.length,
      part_size: 64 * 1024,
      part_count: 1,
      digest: mediaDigest([sha256(bytes)]),
    });
    const finish = async (id: string, bytes: Buffer) => {
      const result = await service.putPart(
        h.admin,
        id,
        0,
        bytes,
        createHash("sha256").update(bytes).digest("hex"),
      );
      assert.ok(
        "verified_at" in result && result.verified_at,
        JSON.stringify(result),
      );
    };
    const version = file(next);
    assert.ok("upload" in (await service.addVersion(h.admin, old.id, version)));
    const body = await change(first.id);
    const before = await preview(body);
    assert.deepEqual(before.attachments?.matched, [
      { outcome: 0, name: "new.txt" },
    ]);
    await finish(version.version_id, next);
    assert.equal((await confirm(body, before.digest)).status, 409);
    assert.equal(await batches(), 1);
    const saved = await run(body);
    assert.deepEqual(saved.attachments?.matched, [
      { outcome: 0, name: "copy.txt" },
    ]);
    const plan = await undoPlan(saved.id);
    assert.ok(plan.state === "ready");
    const later = Buffer.from("Inspection complete.");
    const outside = file(later);
    const created = await service.create(h.admin, {
      owner: { kind: "location", id: owner },
      title: "Inspection",
      safety: false,
      file: outside,
    });
    assert.ok("upload" in created, JSON.stringify(created));
    await finish(outside.version_id, later);
    assert.equal(
      (await call("POST", at(`/${saved.id}/undo`), { digest: plan.digest }))
        .status,
      200,
    );
    const docs = await documents();
    assert.equal(docs.length, 4);
    for (const d of docs) {
      assert.equal(d.archived, d.file_name === "copy.txt");
      assert.equal(d.owner, "Feed");
    }
  });

  it("undoing a refresh frees the earlier batch to undo its own documents", async () => {
    const first = await initial();
    const saved = await run(await change(first.id));
    for (const batch of [saved, first]) {
      const plan = await undoPlan(batch.id);
      assert.ok(plan.state === "ready", JSON.stringify(plan));
      assert.equal(plan.attachments, 1);
      assert.equal(
        (await call("POST", at(`/${batch.id}/undo`), { digest: plan.digest }))
          .status,
        200,
      );
    }
    assert.ok((await documents()).every((d) => d.archived));
  });

  it("keeps the refresh report and its links through restore without reopening Undo", async (t) => {
    const first = await initial();
    const saved = await run(await change(first.id));
    const copy = await freshDatabase();
    t.after(copy.close);
    await restoreInto(h.pool, copy.pool);
    await copy.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
    const imports = createImportsService({ pool: copy.appPool });
    const report = await imports.report(site, saved.id);
    assert.equal(report?.before_restore, true);
    assert.deepEqual(report?.attachments, saved.attachments);
    assert.deepEqual(await imports.undoPlan(site, saved.id), {
      state: "unavailable",
      before_restore: true,
    });
    const { rows } = await copy.pool.query(
      `SELECT p.data FROM import_batch b
       CROSS JOIN LATERAL jsonb_array_elements(b.attachments->'links') f
       JOIN document_version v ON v.id=(f->>'version')::uuid AND v.document_id=(f->>'document')::uuid
       JOIN document_part p ON p.version_id=v.id WHERE b.id=$1`,
      [saved.id],
    );
    assert.deepEqual(rows, [{ data: next }]);
  });

  it("Undo protects an intervening record edit and archives just the new link", async () => {
    const first = await initial();
    const saved = await run(await change(first.id));
    const id = saved.outcomes[0]?.record_id;
    assert.ok(id);
    const before = await undoPlan(saved.id);
    assert.ok(before.state === "ready");
    assert.equal(before.attachments, 1);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "location", id, { name: "Mine" }),
    );
    const undo = (digest: string) =>
      call("POST", at(`/${saved.id}/undo`), { digest });
    assert.equal((await undo(before.digest)).status, 409);
    assert.ok((await documents()).every((d) => !d.archived));
    const now = await undoPlan(saved.id);
    assert.ok(now.state === "ready");
    assert.equal(now.refreshes?.edited[0]?.id, id);
    assert.equal((await undo(now.digest)).status, 200);
    assert.deepEqual(
      (await documents()).map((d) => [d.owner, d.file_name, d.archived]),
      [
        ["Mine", "new.txt", true],
        ["Mine", "old.txt", false],
      ],
    );
  });

  it("Undo waits for a touched batch document on a refresh and refuses the whole batch", async () => {
    const first = await initial();
    const saved = await run(await change(first.id));
    const plan = await undoPlan(saved.id);
    assert.ok(plan.state === "ready");
    const doc = (await documents()).find((d) => d.file_name === "new.txt");
    assert.ok(doc);
    let pending: Promise<Answered> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "document", doc.id, { title: "My instructions" });
      pending = call("POST", at(`/${saved.id}/undo`), { digest: plan.digest });
      await waiting();
    });
    assert.equal((await pending)?.status, 409);
    const blocked = await undoPlan(saved.id);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.flatMap((d) => d.records.map((r) => r.id)),
      [doc.id],
    );
    assert.ok(
      (await documents()).every((d) => !d.archived && d.owner === "Feed II"),
    );
  });

  it("only the Admin who sent a supply uses or cancels it, at its own site", async () => {
    const { attachments, body, digest } = await three();
    const person = await h.person("Second", "Admin");
    const second = h.bearer((await h.signIn(person)).token);
    const other = (await h.createSite(`Other ${randomUUID()}`, [])).id;
    const gone = [409, "attachments", "gone"];
    const { id } = attachments;
    assert.deepEqual(refusal(await cancel(id, {}, second)), gone);
    assert.deepEqual(refusal(await cancel(id, {}, ada, other)), gone);
    assert.deepEqual(
      refusal(await send(id, "x.pdf", pdf("x"), {}, second)),
      gone,
    );
    for (const path of ["/preview", ""])
      assert.deepEqual(
        refusal(
          await call(
            "POST",
            at(path),
            path ? body : { ...body, digest, id: randomUUID() },
            second,
          ),
        ),
        gone,
      );
    // Their own supply goes unused once they may no longer import.
    const theirs = randomUUID();
    assert.equal(
      (await send(theirs, "x.pdf", pdf("x"), {}, second)).status,
      201,
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", person, { company_role: null }),
    );
    assert.ok(
      [403, 404].includes(
        (await send(theirs, "y.pdf", pdf("y"), {}, second)).status,
      ),
    );
    await nothingIn();
    assert.equal((await confirm(body, digest)).status, 201);
  });

  it("refuses requests that name no file, or too odd a one", async () => {
    const id = randomUUID();
    for (const [name, headers] of [
      ["", {}],
      ["../up.pdf", {}],
      ["a.pdf", { "x-file-size": "many" }],
      ["a.zip", { ...asZip, "x-file-size": "5" }],
    ] as const)
      assert.deepEqual(
        refusal(await send(id, name, pdf("x"), headers)).slice(0, 2),
        [400, "bad_request"],
      );
    assert.equal((await send("not-an-id", "a.pdf", pdf("x"))).status, 400);
    assert.deepEqual(
      refusal(await send(id, "broken.zip", Buffer.from("PK no"), asZip)),
      [422, "attachments", "unreadable"],
    );
    await setLimit(4);
    assert.deepEqual(refusal(await send(id, "a.pdf", pdf("long"))), [
      413,
      "attachments",
      "too_large",
    ]);
    assert.deepEqual(
      (await send(id, "a.pdf", null, { "x-file-size": "4" })).body,
      { max_file_bytes: 4, send: true },
    );
  });

  it("retries a streamed 600 MiB ZIP through the upload route", {
    skip: process.env.HUM_TEST_LARGE_IMPORT_ZIP !== "1",
    timeout: 120_000,
  }, async () => {
    const id = randomUUID();
    await setLimit(100);
    const upload = async () => {
      const archive = new TransformStream<Uint8Array, Uint8Array>();
      const writer = new ZipWriter(archive.writable, {
        useWebWorkers: false,
        level: 0,
        lastModDate: new Date("2026-01-01T00:00:00Z"),
      });
      const chunk = new Uint8Array(1024 ** 2).fill(7);
      let remaining = 600;
      const large = new ReadableStream<Uint8Array>({
        pull(c) {
          if (remaining-- > 0) c.enqueue(chunk);
          else c.close();
        },
      });
      const produce = async () => {
        await writer.add("guide.pdf", new Uint8ArrayReader(pdf("guide")));
        await writer.add("oversized.bin", large);
        await writer.close();
      };
      const init: RequestInit = {
        method: "PUT",
        headers: {
          ...ada,
          ...asZip,
          "content-type": "application/octet-stream",
          "x-file-name": "plant.zip",
        },
        duplex: "half",
        body: archive.readable,
      };
      const sendArchive = async () => {
        const res = await h.app.request(
          new Request(at(`/attachments/${id}`), init),
        );
        if (res.status !== 201) {
          const answer = await res.text();
          void archive.readable.cancel().catch(() => {});
          assert.equal(res.status, 201, answer);
        }
      };
      await Promise.all([sendArchive(), produce()]);
    };
    await upload();
    await upload();
    await run(
      request("ID,Name,Files\nP1,Feed pump,guide.pdf", {
        attachments: { id, files: 1 },
      }),
    );
    assert.deepEqual(
      (await documents()).map(({ bytes }) => bytes),
      [pdf("guide")],
    );
  });

  it("keeps both staged files through an append error and never moves live ranges", async (t) => {
    let id = randomUUID();
    const first = pdf("original");
    const later = Buffer.alloc(140_000, 7);
    const changed = pdf("replaced");
    await setLimit(200_000);
    const put = (bytes: Buffer) =>
      addAttachment(
        h.appPool,
        h.admin,
        site,
        id,
        { path: "first.pdf", zip: false },
        {
          body: new Blob([bytes]).stream(),
          signal: new AbortController().signal,
        },
      );
    await put(first);
    assert.equal((await send(id, "later.bin", later)).status, 201);
    const body = request("ID,Name,Files\nP1,Feed pump,first.pdf;later.bin", {
      attachments: { id, files: 2 },
    });
    const { digest } = await preview(body);

    const handle = await open(import.meta.filename, "r");
    const prototype = Object.getPrototypeOf(handle) as FileHandle;
    await handle.close();
    const write = prototype.write;
    const ioError = Object.assign(new Error("scratch I/O failure"), {
      code: "EIO",
    });
    let failAppend = true;
    let moves = 0;
    let watchMoves = true;
    t.mock.method(
      prototype,
      "write",
      async function (
        this: FileHandle,
        bytes: Uint8Array,
        offset: number,
        length: number,
        position: number,
      ) {
        if (watchMoves && position < first.length + later.length) {
          if (++moves === 2) throw ioError;
        } else if (failAppend) {
          await Reflect.apply(write, this, [bytes, offset, 1, position]);
          throw ioError;
        }
        return Reflect.apply(write, this, [bytes, offset, length, position]);
      },
    );
    const truncate = t.mock.method(prototype, "truncate", async () => {
      throw ioError;
    });
    await assert.rejects(put(changed), { code: "EIO" });
    assert.equal(truncate.mock.callCount(), 1);
    truncate.mock.restore();
    assert.equal((await preview(body)).digest, digest);
    failAppend = false;
    await run(body);
    assert.deepEqual(
      (await documents()).map(({ bytes }) => bytes),
      [first, later],
    );

    id = randomUUID();
    watchMoves = false;
    await put(first);
    assert.equal((await send(id, "later.bin", later)).status, 201);
    watchMoves = true;
    await put(changed);
    assert.equal(moves, 0);
    assert.equal((await cancel(id)).status, 200);
  });

  it("a file sent again replaces itself, and a changed or missing one stops the import", async () => {
    const { attachments, body, digest } = await three();
    const { id } = attachments;
    const guide = "plant/guide.pdf";
    assert.equal((await send(id, guide, FILES[guide] ?? null)).status, 201);
    assert.equal((await preview(body)).digest, digest);
    assert.equal((await send(id, guide, pdf("other"))).status, 201);
    const changed = await confirm(body, digest);
    assert.deepEqual(refusal(changed).slice(0, 2), [409, "preview_changed"]);

    const files = [{ path: guide, zip: false }];
    assert.equal((await cancel(id, { files })).status, 200);
    // As after a server restart: some of what was sent isn't there.
    const gone = [409, "attachments", "gone"];
    const { digest: fresh } = await preview({
      ...body,
      attachments: { id, files: 4 },
    });
    assert.deepEqual(refusal(await confirm(body, fresh)), gone);
    assert.equal((await cancel(id)).status, 200);
    assert.deepEqual(refusal(await confirm(body, fresh)), gone);
    await nothingIn();
  });

  it("an upload stopped halfway leaves nothing, by the person or their connection", async () => {
    for (const stop of ["cancel", "connection"] as const) {
      const id = randomUUID();
      const lost = new AbortController();
      let pulled = () => {};
      const started = new Promise<void>((resolve) => {
        pulled = resolve;
      });
      const pending = addAttachment(
        h.appPool,
        h.admin,
        site,
        id,
        { path: "a.pdf", zip: false },
        {
          signal: lost.signal,
          body: new ReadableStream<Uint8Array>(
            {
              pull(c) {
                c.enqueue(pdf("half"));
                pulled();
                return new Promise(() => {});
              },
            },
            { highWaterMark: 0 },
          ),
        },
      );
      const stopped = assert.rejects(pending, { problem: "gone" });
      await started;
      const body = request(PUMPS, { attachments: { id, files: 1 } });
      assert.equal((await call("POST", at("/preview"), body)).status, 409);
      if (stop === "cancel") assert.equal((await cancel(id)).status, 200);
      else lost.abort();
      await stopped;
      assert.equal((await cancel(id)).status, 409);
    }
  });

  it("no room for a scratch file fails that request alone, and the same supply works after", async () => {
    const { TMPDIR } = process.env;
    const id = randomUUID();
    const put = async (supply: string, size?: number) =>
      (
        await h.app.request(at(`/attachments/${supply}`), {
          method: "PUT",
          headers: {
            ...ada,
            "content-type": "application/octet-stream",
            "x-file-name": "big.pdf",
            ...(size && { "x-file-size": String(size) }),
          },
          body: size ? null : pdf("big"),
        })
      ).status;
    const tooBig = 2 ** 40;
    try {
      process.env.TMPDIR = `/nowhere/${randomUUID()}`;
      const alone = [await put(id, tooBig), await put(id)];
      const together = await Promise.all([put(id, tooBig), put(id), put(id)]);
      // More supplies than a server holds, so one left behind each time would fill it.
      const others = [];
      for (let i = 0; i < 65; i++) others.push(await put(randomUUID(), tooBig));
      assert.deepEqual(
        {
          alone,
          together,
          others: [...new Set(others)],
        },
        {
          alone: [500, 500],
          together: [500, 500, 500],
          others: [500],
        },
      );
    } finally {
      if (TMPDIR === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = TMPDIR;
    }
    assert.deepEqual(refusal(await cancel(id)), [409, "attachments", "gone"]);
    assert.equal(await put(id, tooBig), 201);
    assert.equal((await send(id, "guide.pdf", pdf("guide"))).status, 201);
    const { attachments } = await run(
      request("ID,Name,Files\nP1,Feed pump,guide.pdf", {
        attachments: { id, files: 2 },
      }),
    );
    assert.equal(attachments?.matched.length, 1);
    assert.equal(attachments?.rejected.length, 1);
  });

  it("a supply left alone for an hour is let go, and a full server refuses a new one", async (t) => {
    const timers = t.mock.method(globalThis, "setTimeout");
    const { attachments, body } = await three();
    const timer = timers.mock.calls.find((c) => c.arguments[1] === 3600000);
    timers.mock.restore();
    assert.ok(timer);
    assert.equal(timer.result?.hasRef(), false);

    const ids: string[] = [];
    for (;;) {
      const id = randomUUID();
      const sent = await send(id, "a.pdf", pdf("a"));
      if (sent.status !== 201) {
        assert.deepEqual(refusal(sent), [503, "attachments", "full"]);
        break;
      }
      ids.push(id);
      assert.ok(ids.length <= 64);
    }
    await preview(body);
    for (const id of ids) assert.equal((await cancel(id)).status, 200);

    timer.arguments[0]();
    assert.deepEqual(refusal(await cancel(attachments.id)), [
      409,
      "attachments",
      "gone",
    ]);
  });

  it("imports sent at once make one batch, whether they share an id or not", async () => {
    const { body, digest } = await three();
    const id = randomUUID();
    let answers: Promise<Answered[]> | undefined;
    await whileLocked(async (waiting) => {
      answers = Promise.all([
        confirm(body, digest, id),
        confirm(body, digest, id),
        confirm(body, digest),
      ]);
      await waiting();
      await nothingIn();
    });
    const [a, b, c] = (await answers) ?? [];
    assert.ok(a && b && c);
    assert.equal(await batches(), 1);
    assert.equal((await documents()).length, 3);
    if (c.status === 201) assert.deepEqual([a.status, b.status], [409, 409]);
    else {
      assert.deepEqual(a, b);
      assert.equal(a.status, 201);
      assert.equal(c.status, 409);
    }
  });

  it("a limit or a supply that changes while the import waits stops it", async () => {
    const { attachments, body, digest } = await three();
    let answer: Promise<Answered> | undefined;
    await whileLocked(async (waiting) => {
      answer = confirm(body, digest);
      await waiting();
      await setLimit(8);
    });
    const changed = await answer;
    assert.ok(changed);
    assert.deepEqual(refusal(changed).slice(0, 2), [409, "preview_changed"]);
    const { preview: now } = changed.body as { preview: unknown };
    assert.equal(
      parseImportPreview(now).attachments?.rejected[0]?.reason,
      "file_too_large",
    );
    await setLimit(100);
    const { digest: fresh } = await preview(body);
    await whileLocked(async (waiting) => {
      answer = confirm(body, fresh);
      await waiting();
      assert.equal((await cancel(attachments.id)).status, 200);
    });
    assert.deepEqual(refusal((await answer) ?? changed), [
      409,
      "attachments",
      "gone",
    ]);
    await nothingIn();
  });

  it("a failure partway puts everything back, and the same supply works again", async () => {
    const { body, digest } = await three();
    await h.pool.query(`CREATE FUNCTION fail_1485() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'disk trouble'; END; $$;
      CREATE TRIGGER fail_1485 BEFORE UPDATE ON document_version
      FOR EACH ROW EXECUTE FUNCTION fail_1485()`);
    try {
      assert.equal(
        (
          await h.app.request(at(), {
            method: "POST",
            headers: { ...ada, "content-type": "application/json" },
            body: JSON.stringify({ ...body, id: randomUUID(), digest }),
          })
        ).status,
        500,
      );
    } finally {
      await h.pool.query(
        "DROP TRIGGER fail_1485 ON document_version; DROP FUNCTION fail_1485",
      );
    }
    await nothingIn();
    assert.equal((await preview(body)).digest, digest);
    assert.equal((await confirm(body, digest)).status, 201);
    assert.equal((await documents()).length, 3);
  });

  it("Undo archives the batch's files with its records and keeps their bytes", async () => {
    const { body, digest } = await three();
    const id = randomUUID();
    const { body: imported } = await confirm(body, digest, id);
    const plan = await undoPlan(id);
    assert.ok(plan.state === "ready");
    assert.equal(plan.attachments, 3);
    assert.equal(plan.removed, 5);
    const undone = await call("POST", at(`/${id}/undo`), {
      digest: plan.digest,
    });
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.deepEqual(
      parseImportReport(undone.body).attachments,
      parseImportReport(imported).attachments,
    );
    assert.deepEqual(
      (await documents()).map((d) => [d.archived, d.bytes.length > 0]),
      [
        [true, true],
        [true, true],
        [true, true],
      ],
    );
    const { rows } = await h.pool.query(
      `SELECT DISTINCT source, source_id::text FROM audit_entry
       WHERE table_name = 'document' AND site_id = $1`,
      [site],
    );
    assert.deepEqual(rows, [{ source: "import", source_id: id }]);
  });

  it("Undo stops at a file someone has worked on, in its preview and under its lock", async () => {
    const { body, digest } = await three();
    const id = randomUUID();
    await confirm(body, digest, id);
    const before = await undoPlan(id);
    assert.ok(before.state === "ready");
    const [first, second] = await documents();
    assert.ok(first && second);
    const archive = (document: string) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "document", document, { archived_at: new Date() }),
      );
    // Archived by a person: still only the import's own, so it doesn't count.
    await archive(second.id);
    const fewer = await undoPlan(id);
    assert.ok(fewer.state === "ready");
    assert.equal(fewer.attachments, 2);

    await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site],
      );
      await createRecord(tx, "document_note", {
        id: randomUUID(),
        organisation_id: rows[0].organisation_id,
        site_id: site,
        document_id: first.id,
        version_id: first.version,
        note: "Page 2 is out of date",
      });
    });
    const blocked = await undoPlan(id);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["document", [first.id]]],
    );
    const refused = await call("POST", at(`/${id}/undo`), {
      digest: fewer.digest,
    });
    assert.deepEqual(refusal(refused).slice(0, 2), [409, "undo_changed"]);
    assert.deepEqual((refused.body as { undo: unknown }).undo, blocked);
    assert.equal((await documents()).filter((d) => d.archived).length, 1);
  });

  it("undoes PMs alongside live and archived asset files without treating either as safety text", async () => {
    const place = await run(
      request("ID,Name\nL1,West bay", { columns: [null, "name"] }),
    );
    const location = place.outcomes[0]?.record_id;
    assert.ok(location);
    const first = await run(
      request("ID,Name,Files\nA0,Pump,", {
        location,
        kind: "asset",
        continues: null,
      }),
    );
    const body = request(
      "ID,Name,Files\nA1,Fan,note.txt;copy.txt;manual.pdf\nA0,Pump II,guide.pdf",
      {
        location,
        kind: "asset",
        continues: first.id,
        attachments: await folder({
          "note.txt": Buffer.from("Isolate."),
          "copy.txt": Buffer.from("Isolate."),
          "manual.pdf": pdf("Fan"),
          "guide.pdf": pdf("Pump"),
        }),
      },
    );
    for (const file of request(
      "ID,Name,Asset,Kind,Unit,Reading\nM1,Hours,A1,hours,h,40",
      {
        kind: "meter",
        columns: [
          null,
          "name",
          "asset",
          "meter_kind",
          "unit",
          "latest_reading",
        ],
        continues: first.id,
      },
    ).files)
      body.files.push({ ...file, file_name: "meters.csv" });
    for (const file of request(
      "ID,Title,Asset,Days,Last,Steps\nP1,Check fan,A1,30,2026-01-01,Isolate.",
      {
        kind: "pm",
        columns: [
          null,
          "title",
          "asset",
          "interval_days",
          "last_done_on",
          "steps",
        ],
        continues: first.id,
      },
    ).files)
      body.files.push({ ...file, file_name: "plans.csv" });
    const saved = await run(body);
    assert.equal(saved.counts.refreshed, 1);
    assert.equal(saved.counts.new, 3);
    const asset = first.outcomes[0]?.record_id;
    const name = async () =>
      (await h.pool.query("SELECT name FROM asset WHERE id=$1", [asset]))
        .rows[0].name;
    assert.equal(await name(), "Pump II");
    const docs = async () =>
      (
        await h.pool.query(
          "SELECT id, asset_id, safety, pm_id, archived_at FROM document WHERE site_id=$1 ORDER BY id",
          [site],
        )
      ).rows;
    const rows = await docs();
    const ordinary = rows.filter((d) => !d.pm_id);
    assert.deepEqual(
      ordinary.map((d) => d.safety),
      [false, false, false],
    );
    assert.deepEqual(
      rows.filter((d) => d.pm_id).map((d) => d.safety),
      [true],
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(
        tx,
        "document",
        ordinary.find((d) => d.asset_id !== asset).id,
        {
          archived_at: new Date(),
          archived_by: h.admin,
        },
      ),
    );
    const plan = await undoPlan(saved.id);
    assert.ok(
      plan.state === "ready" && plan.attachments === 2,
      JSON.stringify(plan),
    );
    const undone = await call("POST", at(`/${saved.id}/undo`), {
      digest: plan.digest,
    });
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.equal(await name(), "Pump");
    assert.ok((await docs()).every((d) => d.archived_at));
  });

  it("protects a refreshed asset's new main photo when Undo would clear it", async () => {
    const place = await run(
      request("ID,Name\nL1,Boiler house", { columns: [null, "name"] }),
    );
    const location = place.outcomes[0]?.record_id;
    assert.ok(location);
    const first = await run(
      request("ID,Name,Files\nA1,Boiler,", {
        location,
        kind: "asset",
        continues: null,
      }),
    );
    const report = await run(
      request("ID,Name,Files\nA1,Boiler II,tile.png", {
        location,
        kind: "asset",
        continues: first.id,
        attachments: await folder({ "tile.png": png }),
      }),
    );
    const asset = report.outcomes[0]?.record_id;
    assert.ok(asset && report.outcomes[0]?.result === "refreshed");
    const plan = await undoPlan(report.id);
    assert.ok(plan.state === "ready" && plan.attachments === 1);
    const { rows } = await h.pool.query(
      "SELECT v.id FROM document d JOIN document_version v ON v.document_id=d.id WHERE d.asset_id=$1",
      [asset],
    );
    const photo = { kind: "document_version", id: rows[0].id };
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", asset, { main_photo: photo }),
    );
    assert.equal(
      (await call("POST", at(`/${report.id}/undo`), { digest: plan.digest }))
        .status,
      409,
    );
    assert.equal((await undoPlan(report.id)).state, "blocked");
    assert.deepEqual(
      (await h.pool.query("SELECT main_photo FROM asset WHERE id=$1", [asset]))
        .rows,
      [{ main_photo: photo }],
    );
  });

  it("Undo takes back an asset whose main photo came with the import", async () => {
    const attachments = await folder({ "a.jpg": jpeg("a") });
    const plain = request("ID,Name\n1,Boiler house", {
      columns: [null, "name"],
    });
    const place = (await run(plain)).outcomes[0];
    assert.ok(place?.record_id);
    const report = await run(
      request("ID,Name,Files\nA1,Boiler,a.jpg", {
        attachments,
        kind: "asset",
        location: place.record_id,
        continues: null,
      }),
    );
    const asset = report.outcomes[0]?.record_id;
    assert.ok(asset, JSON.stringify(report));
    const { rows } = await h.pool.query(
      `SELECT v.id FROM document d JOIN document_version v ON v.document_id = d.id
       WHERE d.asset_id = $1`,
      [asset],
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", asset, {
        main_photo: { kind: "document_version", id: rows[0].id },
      }),
    );
    const plan = await undoPlan(report.id);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    const { status } = await call("POST", at(`/${report.id}/undo`), {
      digest: plan.digest,
    });
    assert.equal(status, 200);
  });

  it("a full export holds each attached file and what the batch kept", async () => {
    const { attachments, body, digest } = await three();
    await confirm(body, digest);
    const chunks: Buffer[] = [];
    const db = await h.appPool.connect();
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
    const reader = new ZipReader(new Uint8ArrayReader(Buffer.concat(chunks)), {
      useWebWorkers: false,
      checkSignature: true,
    });
    const entries = new Map<string, Buffer>();
    for (const entry of await reader.getEntries())
      if (!entry.directory)
        entries.set(
          entry.filename,
          Buffer.from(await entry.getData(new Uint8ArrayWriter())),
        );
    await reader.close();
    const kept = (entries.get("records/import_batch.jsonl") ?? "")
      .toString()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .find((batch) => batch.site_id === site);
    const documentsNow = await documents();
    assert.deepEqual(
      kept.attachments.links.map((l: { version: string }) => l.version).sort(),
      documentsNow.map((d) => d.version).sort(),
    );
    for (const { version, bytes } of documentsNow) {
      const path = [...entries.keys()].find((name) => name.includes(version));
      assert.ok(path?.startsWith("files/documents/"));
      assert.deepEqual(entries.get(path ?? ""), bytes);
    }
    for (const [name, bytes] of entries)
      assert.ok(!bytes.includes(attachments.id), name);
  });

  it("saved matches keep the file column and how its names are split", async () => {
    const attachments = await folder();
    const body = request(PUMPS, { attachments });
    const name = `Pumps ${randomUUID()}`;
    const { digest } = await preview(body);
    const res = await call("POST", at(), {
      ...body,
      id: randomUUID(),
      digest,
      save: [{ sources: ["pumps.csv"], name }],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { body: sets } = await call(
      "GET",
      `http://hum.test/api/sites/${site}/import-matches`,
    );
    const saved = parseSavedMatches(sets).find((set) => set.name === name);
    assert.deepEqual(saved?.mappings[0]?.columns, [
      null,
      "name",
      "attachments",
    ]);
    assert.deepEqual(saved?.mappings[0]?.rules, [
      { column: 2, separator: ";" },
    ]);
  });

  for (const [form, supply] of [
    ["folder", folder],
    ["ZIP", zip],
  ] as const)
    it(`takes a ${form} of 1,204 files with one file open`, async () => {
      const names = Array.from({ length: 1204 }, (_, i) => `photo-${i}.jpg`);
      const opened = () =>
        existsSync("/proc/self/fd") ? readdirSync("/proc/self/fd").length : 0;
      const before = opened();
      const attachments = await supply(
        Object.fromEntries(names.map((n) => [`plant/${n}`, jpeg(n)])),
      );
      if (form === "folder") {
        const bytes = jpeg("photo-0.jpg");
        const supplyBytes = names.reduce(
          (sum, name) => sum + jpeg(name).length,
          0,
        );
        await addAttachment(
          h.appPool,
          h.admin,
          site,
          attachments.id,
          { path: "plant/photo-0.jpg", zip: false },
          {
            body: new Blob([bytes]).stream(),
            signal: new AbortController().signal,
          },
          { supplyBytes, scratchBytes: 0 },
        );
      }
      assert.ok(opened() - before < 30, "no file stays open for each member");
      const rows = names.map((n, i) => `${i},Pump ${i},${n}`);
      const report = await run(
        request(["ID,Name,Files", ...rows].join("\n"), { attachments }),
      );
      assert.equal(report.attachments?.matched.length, 1204);
      const stored = await documents();
      assert.equal(stored.length, 1204);
      for (const { file_name, bytes } of stored)
        assert.deepEqual(bytes, jpeg(file_name));
    });
});
