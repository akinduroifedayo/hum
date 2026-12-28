import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { migrate, migrationsDir, updateRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  MAX_MEDIA_PART_BYTES,
  MEDIA_PART_BYTES,
  MIN_MEDIA_PART_BYTES,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  partCountOf,
} from "@hum/session";
import { mediaDigest, sha256, sha256Hex } from "@hum/sync";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { createDocumentsService } from "../src/documents.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A document's digest depends on the part size it was uploaded in. An import
// has to find the same bytes whatever that was. Invented sample data only.

/** The same bytes for the same seed, and different ones of the same size for another. */
function bytes(size: number, seed: number) {
  const data = Buffer.alloc(size, "Lubrication chart. ");
  data[size - 1] = seed;
  return data;
}
const SMALL = MIN_MEDIA_PART_BYTES + 1;
const LARGE = MEDIA_PART_BYTES + 1;
const LATE = "0215_import_attachments.sql";

/** An install that took every other migration, 0224 included, before 0215. */
async function lateHarness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-late-0215-"));
  for (const file of fs.readdirSync(migrationsDir))
    if (file.endsWith(".sql") && file !== LATE)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  const h = await startSyncHarness({ migrationDirectory: dir });
  assert.deepEqual(await migrate(h.pool), [LATE]);
  return h;
}

for (const [install, start] of [
  ["a new install", () => startSyncHarness()],
  ["an install that took 0215 after 0224", lateHarness],
] as const)
  describe(`files uploaded in other part sizes, on ${install} (#1485)`, () => {
    let h: SyncHarness;
    let ada: Record<string, string>;
    let site: string;

    before(async () => {
      h = await start();
      ada = h.bearer((await h.signIn(h.admin)).token);
    });
    after(() => h.close());
    beforeEach(async () => {
      site = (await h.createSite(`Works ${randomUUID().slice(0, 8)}`, [])).id;
    });

    async function call(method: string, to: string, body?: unknown) {
      const res = await h.app.request(
        `http://hum.test/api/sites/${site}/imports${to}`,
        {
          method,
          headers: { "content-type": "application/json", ...ada },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      return { status: res.status, body: (await res.json()) as unknown };
    }
    async function supply(files: Record<string, Buffer>, zip = false) {
      const id = randomUUID();
      let sent = Object.entries(files);
      if (zip) {
        const writer = new ZipWriter(new Uint8ArrayWriter(), {
          useWebWorkers: false,
        });
        for (const [name, data] of sent)
          await writer.add(name, new Uint8ArrayReader(data));
        sent = [["files.zip", Buffer.from(await writer.close())]];
      }
      for (const [name, data] of sent) {
        const res = await h.app.request(
          `http://hum.test/api/sites/${site}/imports/attachments/${id}`,
          {
            method: "PUT",
            headers: {
              ...ada,
              "content-type": "application/octet-stream",
              "x-file-name": name,
              ...(zip && { "x-attachment-kind": "zip" }),
            },
            body: data,
          },
        );
        assert.equal(res.status, 201, await res.text());
      }
      return { id, files: sent.length };
    }
    function request(
      csv: string,
      more: {
        continues?: string;
        attachments?: { id: string; files: number };
        location?: string;
      } = {},
      kind: ImportMapping["kind"] = "location",
    ) {
      const { continues, attachments, location } = more;
      const mapping: ImportMapping = {
        kind,
        columns: [null, "name", "attachments"],
        identify: 0,
        rules: [{ column: 2, separator: ";" }],
      };
      return {
        files: [
          {
            file_name: "bays.csv",
            file: Buffer.from(`ID,Name,Files\n${csv}`).toString("base64"),
            sources: [
              {
                sheet: null,
                header_row: 1,
                mappings: [mapping],
                ...(location && {
                  placements: [{ row: 2, target: { id: location } }],
                }),
                ...((continues || location) && {
                  continues: continues ?? null,
                }),
              },
            ],
          },
        ],
        ...(attachments && { attachments }),
      };
    }
    type Request = ReturnType<typeof request>;
    async function preview(body: Request): Promise<ImportPreview> {
      const res = await call("POST", "/preview", body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return parseImportPreview(res.body);
    }
    const confirm = (
      body: Request,
      digest: string,
      id: string = randomUUID(),
    ) => call("POST", "", { ...body, id, digest });
    /** Imports it, and checks the preview told what the import then did. */
    async function run(body: Request): Promise<ImportReport> {
      const seen = await preview(body);
      const res = await confirm(body, seen.digest);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      const report = parseImportReport(res.body);
      assert.deepEqual(report.attachments, seen.attachments);
      return report;
    }
    async function undo(batch: string) {
      const plan = parseImportUndo((await call("GET", `/${batch}/undo`)).body);
      assert.ok(plan.state === "ready", JSON.stringify(plan));
      const res = await call("POST", `/${batch}/undo`, { digest: plan.digest });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return plan;
    }
    const recordOf = (report: ImportReport, at: number) => {
      const id = report.outcomes[at]?.record_id;
      assert.ok(id);
      return id;
    };

    /** Uploads through the documents service, as a person's client does. */
    async function upload(
      to: { document: string } | { owner: string; kind?: "asset" },
      data: Buffer,
      part_size: number,
      parts = partCountOf(data.length, part_size),
    ) {
      const service = createDocumentsService({ pool: h.appPool });
      const cut = Array.from(
        { length: partCountOf(data.length, part_size) },
        (_, i) => data.subarray(i * part_size, (i + 1) * part_size),
      );
      const file = {
        version_id: randomUUID(),
        file_name: "kept.bin",
        mime_type: "application/octet-stream",
        byte_size: data.length,
        part_size,
        part_count: cut.length,
        digest: mediaDigest(cut.map((part) => sha256(part))),
      };
      const made =
        "document" in to
          ? await service.addVersion(h.admin, to.document, file)
          : await service.create(h.admin, {
              owner: { kind: to.kind ?? "location", id: to.owner },
              title: "Kept",
              safety: false,
              file,
            });
      assert.ok("upload" in made, JSON.stringify(made));
      let verified = false;
      for (const [i, part] of cut.slice(0, parts).entries()) {
        const put = await service.putPart(
          h.admin,
          file.version_id,
          i,
          part,
          sha256Hex(part),
        );
        assert.ok(!("error" in put), JSON.stringify(put));
        verified = !!put.verified_at;
      }
      assert.equal(verified, parts === cut.length);
      const { rows } = await h.pool.query<{ document_id: string }>(
        "SELECT document_id FROM document_version WHERE id=$1",
        [file.version_id],
      );
      assert.ok(rows[0]);
      return rows[0].document_id;
    }
    const archive = (document: string) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "document", document, {
          archived_at: new Date(),
          archived_by: h.admin,
        }),
      );
    /** `owner file` for each live document, by the owner's source ID. */
    const live = async () =>
      (
        await h.pool.query<{ held: string }>(
          `SELECT DISTINCT r.source_id || ' ' || v.file_name AS held
           FROM document d JOIN document_version v ON v.document_id=d.id AND v.verified_at IS NOT NULL
           JOIN import_batch_row r ON r.record_id=coalesce(d.location_id,d.asset_id) AND r.result='new'
           WHERE d.site_id=$1 AND d.archived_at IS NULL ORDER BY 1`,
          [site],
        )
      ).rows.map((r) => r.held);
    const names = (refs: { outcome: number; name: string }[] = []) =>
      refs.map((r) => `${r.outcome} ${r.name}`).sort();

    for (const zip of [false, true])
      it(`leaves out the same bytes and attaches others of the same size, from a ${zip ? "ZIP" : "folder"}`, async () => {
        const layouts = [
          [SMALL, MIN_MEDIA_PART_BYTES],
          [SMALL, MEDIA_PART_BYTES],
          [LARGE, MIN_MEDIA_PART_BYTES],
          [LARGE, 100_003],
          [LARGE, MEDIA_PART_BYTES],
          [LARGE, MAX_MEDIA_PART_BYTES],
        ] as const;
        const first = await run(
          request(layouts.map((_, i) => `B${i},Bay ${i},`).join("\n")),
        );
        for (const [i, [size, part]] of layouts.entries())
          await upload({ owner: recordOf(first, i) }, bytes(size, 1), part);
        const attachments = await supply(
          {
            [`same-${SMALL}.bin`]: bytes(SMALL, 1),
            [`other-${SMALL}.bin`]: bytes(SMALL, 2),
            [`same-${LARGE}.bin`]: bytes(LARGE, 1),
            [`other-${LARGE}.bin`]: bytes(LARGE, 2),
          },
          zip,
        );
        const saved = await run(
          request(
            layouts
              .map(
                ([size], i) =>
                  `B${i},Bay ${i} east,same-${size}.bin;other-${size}.bin`,
              )
              .join("\n"),
            { continues: first.id, attachments },
          ),
        );
        assert.deepEqual(
          names(saved.attachments?.not_new),
          layouts.map(([size], i) => `${i} same-${size}.bin`),
        );
        assert.deepEqual(
          names(saved.attachments?.matched),
          layouts.map(([size], i) => `${i} other-${size}.bin`),
        );
        const plan = await undo(saved.id);
        assert.equal(plan.attachments, layouts.length);
        assert.deepEqual(
          await live(),
          layouts.map((_, i) => `B${i} kept.bin`),
        );
      });

    it("compares an asset's files too", async () => {
      const location = recordOf(await run(request("L1,Hall,")), 0);
      const first = await run(request("A1,Pump,", { location }, "asset"));
      await upload(
        { owner: recordOf(first, 0), kind: "asset" },
        bytes(SMALL, 1),
        MIN_MEDIA_PART_BYTES,
      );
      const saved = await run(
        request(
          "A1,Pump east,same.bin;other.bin",
          {
            location,
            continues: first.id,
            attachments: await supply({
              "same.bin": bytes(SMALL, 1),
              "other.bin": bytes(SMALL, 2),
            }),
          },
          "asset",
        ),
      );
      assert.deepEqual(names(saved.attachments?.not_new), ["0 same.bin"]);
      assert.deepEqual(names(saved.attachments?.matched), ["0 other.bin"]);
    });

    it("decides each record by its own current files, and Undo takes only this batch's links", async () => {
      const first = await run(
        request(
          "B0,Holds it,\nB1,Archived it,\nB2,Replaced it,\nB3,Went back to it,\nB4,Never finished it,\nB5,Unchanged,",
        ),
      );
      const kept = bytes(SMALL, 1);
      const put = (at: number, data = kept, parts?: number) =>
        upload(
          { owner: recordOf(first, at) },
          data,
          MIN_MEDIA_PART_BYTES,
          parts,
        );
      await put(0);
      await archive(await put(1));
      await upload(
        { document: await put(2) },
        bytes(SMALL, 3),
        MIN_MEDIA_PART_BYTES,
      );
      await upload(
        { document: await put(3, bytes(SMALL, 3)) },
        kept,
        MAX_MEDIA_PART_BYTES,
      );
      await put(4, kept, 1);
      const before = await live();

      // Two names for the same bytes: at most one of them attaches.
      const body = request(
        [
          "B0,Holds it II,a.bin;b.bin",
          "B1,Archived it II,a.bin;b.bin",
          "B2,Replaced it II,a.bin",
          "B3,Went back to it II,a.bin",
          "B4,Never finished it II,a.bin",
          "B5,Unchanged,a.bin",
          "B6,New,a.bin;b.bin",
        ].join("\n"),
        {
          continues: first.id,
          attachments: await supply({ "a.bin": kept, "b.bin": kept }),
        },
      );
      const seen = await preview(body);
      assert.deepEqual(names(seen.attachments?.matched), [
        "1 a.bin",
        "2 a.bin",
        "4 a.bin",
        "6 a.bin",
      ]);
      assert.deepEqual(names(seen.attachments?.not_new), [
        "0 a.bin",
        "0 b.bin",
        "1 b.bin",
        "3 a.bin",
        "5 a.bin",
        "6 b.bin",
      ]);
      const id = randomUUID();
      const done = await confirm(body, seen.digest, id);
      assert.equal(done.status, 201, JSON.stringify(done.body));
      const saved = parseImportReport(done.body);
      assert.deepEqual(saved.attachments, seen.attachments);
      const after = await live();
      // The answer was lost: the same import again makes no second copy.
      assert.deepEqual(await confirm(body, seen.digest, id), done);
      assert.deepEqual(await live(), after);
      // Nor does the next refresh from the same files.
      const again = await run(
        request(
          "B0,Holds it III,a.bin\nB1,Archived it III,a.bin\nB6,New III,b.bin",
          {
            continues: first.id,
            attachments: await supply({ "a.bin": kept, "b.bin": kept }),
          },
        ),
      );
      assert.deepEqual(again.attachments?.matched, []);
      assert.deepEqual(await live(), after);

      await undo(again.id);
      assert.deepEqual(await live(), after);
      assert.equal((await undo(saved.id)).attachments, 4);
      assert.deepEqual(await live(), before);
    });

    it("asks again when the same bytes finish uploading, or are archived, after the preview", async () => {
      const first = await run(request("B0,Bay,"));
      const owner = recordOf(first, 0);
      const body = request("B0,Bay II,a.bin", {
        continues: first.id,
        attachments: await supply({ "a.bin": bytes(SMALL, 1) }),
      });
      const empty = await preview(body);
      assert.deepEqual(names(empty.attachments?.matched), ["0 a.bin"]);
      const held = await upload(
        { owner },
        bytes(SMALL, 1),
        MIN_MEDIA_PART_BYTES,
      );
      const refused = await confirm(body, empty.digest);
      assert.equal(refused.status, 409);
      const full = await preview(body);
      assert.deepEqual((refused.body as { preview: unknown }).preview, full);
      assert.deepEqual(names(full.attachments?.not_new), ["0 a.bin"]);
      await archive(held);
      assert.equal((await confirm(body, full.digest)).status, 409);
      assert.deepEqual(await live(), []);
      assert.deepEqual(names((await run(body)).attachments?.matched), [
        "0 a.bin",
      ]);
      assert.deepEqual(await live(), ["B0 a.bin"]);
    });
  });
