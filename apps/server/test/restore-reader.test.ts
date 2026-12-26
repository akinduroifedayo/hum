import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { writePackage } from "../src/full-export-build.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { type About, sha256 } from "./full-export-package.ts";
import { startSyncHarness } from "./sync-harness.ts";

const server = { version: "v1.10.0", migrations: [] as string[] };
const limits = {
  metadataBytes: 8 * 1024 ** 2,
  entries: 10000,
  expandedBytes: 128 * 1024 ** 2,
  indexedRows: 10000,
  lineBytes: 2 * 1024 ** 2,
};
const part = 65536;
const manual = randomBytes(part * 3 + 13);
const flagPhoto = Buffer.concat([
  Buffer.from([255, 216, 255]),
  randomBytes(61),
]);
const photo = randomBytes(part * 10 + 13);
const partial = randomBytes(part);

describe("restore preflight", () => {
  let dir: string, path: string;
  let admin: string;
  const original = new Map<string, Uint8Array>();
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-reader-"));
    path = join(dir, "package.zip");
    const h = await startSyncHarness();
    try {
      admin = h.admin;
      const ended = await h.person("Ena Past", "Admin");
      const local = await h.person("Ivo West");
      const site_id = (await h.createSite("Tinmill", [local], ["Admin"])).id;
      const { organisation_id } =
        (
          await h.pool.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM site WHERE id=$1",
            [site_id],
          )
        ).rows[0] ?? {};
      assert.ok(organisation_id);
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "person", ended, {
          access_ended_at: new Date(),
          access_ended_by: admin,
        });
        const location = await createRecord(tx, "location", {
          site_id,
          name: 'Room "B"\nwest',
          code: "B",
        });
        const doc = await createRecord(tx, "document", {
          id: randomUUID(),
          organisation_id,
          site_id,
          location_id: location.id,
          title: "Room manual",
        });
        const chunks = Array.from(
          { length: Math.ceil(manual.length / part) },
          (_, i) => manual.subarray(i * part, (i + 1) * part),
        );
        const version = await createRecord(tx, "document_version", {
          id: randomUUID(),
          organisation_id,
          site_id,
          document_id: doc.id,
          file_name: "Room.PDF",
          mime_type: "application/pdf",
          byte_size: manual.length,
          part_size: part,
          part_count: chunks.length,
          digest: sha256(
            Buffer.concat(chunks.map((b) => Buffer.from(sha256(b), "hex"))),
          ),
        });
        for (const [part_index, data] of chunks.entries())
          await createRecord(tx, "document_part", {
            organisation_id,
            site_id,
            version_id: version.id,
            part_index,
            byte_size: data.length,
            sha256: sha256(data),
            data,
          });
        await updateRecord(tx, "document_version", version.id, {
          verified_at: new Date(),
          number: 1,
        });
        await createRecord(tx, "equipment_flag_photo", {
          site_id,
          data: flagPhoto.toString("base64"),
        });
        const order = await createRecord(tx, "work_order", {
          site_id,
          location_id: location.id,
          title: "Check pin",
          work_type: "inspection",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
        });
        for (const kind of ["photo", "partial", "deleted"]) {
          const data =
            kind === "photo"
              ? photo
              : kind === "partial"
                ? Buffer.concat([randomBytes(part), partial])
                : randomBytes(700);
          const pieces = Array.from(
            { length: Math.ceil(data.length / part) },
            (_, i) => data.subarray(i * part, (i + 1) * part),
          );
          const recording = kind === "deleted";
          const media = await createRecord(tx, "media", {
            id: randomUUID(),
            site_id,
            work_order_id: order.id,
            kind: recording ? "recording" : "photo",
            mime_type: recording ? "audio/mp4" : "image/jpeg",
            byte_size: data.length,
            part_size: part,
            part_count: pieces.length,
            digest: sha256(
              Buffer.concat(pieces.map((b) => Buffer.from(sha256(b), "hex"))),
            ),
            ...(recording && { duration_ms: 1200 }),
          });
          for (const [part_index, data] of pieces.entries()) {
            if (kind === "partial" && part_index === 0) continue;
            await createRecord(tx, "media_part", {
              site_id,
              media_id: media.id,
              part_index,
              byte_size: data.length,
              sha256: sha256(data),
              data,
            });
          }
          if (kind !== "partial")
            await updateRecord(tx, "media", media.id, {
              verified_at: new Date(),
            });
          if (recording) {
            await updateRecord(tx, "media", media.id, {
              purged_at: new Date(),
              purge_reason: "deleted",
            });
            await tx.client.query(
              "UPDATE media_part SET data = NULL WHERE media_id = $1",
              [media.id],
            );
            await removeRecord(tx, "media", media.id);
          }
        }
      });
      const db = await h.pool.connect();
      try {
        await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const applied = await db.query<{ name: string }>(
          "SELECT name FROM schema_migration",
        );
        server.migrations = applied.rows.map((row) => row.name);
        const chunks: Uint8Array[] = [];
        await writePackage(
          {
            db,
            snapshotAt: new Date(),
            madeBy: admin,
            humVersion: "1.9",
            async progress() {},
          },
          new WritableStream({
            write(b) {
              chunks.push(b);
            },
          }),
        );
        await writeFile(path, Buffer.concat(chunks));
      } finally {
        db.release(true);
      }
    } finally {
      await h.close();
    }
    const zip = new ZipReader(new Uint8ArrayReader(await readFile(path)), {
      useWebWorkers: false,
    });
    for (const e of await zip.getEntries()) {
      assert.ok(!e.directory);
      original.set(e.filename, await e.getData(new Uint8ArrayWriter()));
    }
    await zip.close();
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function variant(
    edit: (m: About, files: Map<string, Uint8Array>) => void,
  ) {
    const files = new Map(original);
    const about = JSON.parse(
      new TextDecoder().decode(files.get("about.json")),
    ) as About;
    edit(about, files);
    files.set("about.json", Buffer.from(JSON.stringify(about)));
    const zip = new ZipWriter(new Uint8ArrayWriter(), {
      useWebWorkers: false,
      zip64: true,
      level: 0,
    });
    for (const [name, data] of files)
      await zip.add(name, new Uint8ArrayReader(data));
    const other = join(dir, "variant.zip");
    await writeFile(other, await zip.close());
    return other;
  }

  const noop = { async record() {}, async file() {} };
  function replace(
    m: About,
    files: Map<string, Uint8Array>,
    path: string,
    text: string,
  ) {
    const data = Buffer.from(text);
    files.set(path, data);
    const f = m.files.find((f) => f.path === path);
    assert.ok(f);
    f.bytes = data.length;
    f.sha256 = sha256(data);
  }

  const history = {
    "missing table": (m, files) => {
      const path = "records/home_pin.jsonl";
      delete m.records.home_pin;
      files.delete(path);
      m.files = m.files.filter((f) => f.path !== path);
    },
    "retired table": (m, files) => {
      const path = "records/old_pin.jsonl",
        data = Buffer.from('{"id":"42"}\n');
      m.records.old_pin = { path, count: 1 };
      files.set(path, data);
      m.files.push({ path, bytes: data.length, sha256: sha256(data) });
    },
    "earlier withheld list": (m) => {
      delete m.records.login?.withheld?.link_hash;
    },
    "earlier omission list": (m) => {
      delete m.left_out.api_page;
    },
    "narrower CSV": (m, files) => {
      const path = "csv/people.csv";
      const csv = Buffer.from(files.get(path) ?? [])
        .toString()
        .replace(/,"[^"]*"\r\n/g, "\r\n");
      replace(m, files, path, csv);
    },
  } satisfies Record<string, Parameters<typeof variant>[0]>;
  for (const [name, edit] of Object.entries(history)) {
    it(`reads older inventories only on older builds: ${name}`, async () => {
      const other = await variant(edit);
      const current = await checkRestore(
        other,
        { ...server, version: "1.9" },
        limits,
      );
      assert.ok(!current.ok);
      const result = await checkRestore(other, server, limits);
      assert.ok(result.ok && result.older);
      assert.deepEqual(
        result.missingTables,
        name === "missing table" ? ["home_pin"] : [],
      );
      const retired: string[] = [];
      assert.deepEqual(
        await result.replay({
          ...noop,
          async record(table, line) {
            if (table === "old_pin") retired.push(line);
          },
        }),
        { ok: true },
      );
      assert.deepEqual(
        retired,
        name === "retired table" ? ['{"id":"42"}'] : [],
      );
    });
  }

  for (const [from, to] of [
    ["0.0.0", "1.9"],
    ["1.9", "0.0.0"],
    ["0.0.0", "0.0.0"],
  ] as const) {
    it(`uses an untagged inventory at the same schema from ${from} to ${to}`, async () => {
      const other = await variant((m, files) => {
        m.hum.version = from;
        history["missing table"](m, files);
        history["narrower CSV"](m, files);
      });
      const result = await checkRestore(
        other,
        {
          version: to,
          migrations: server.migrations,
        },
        limits,
      );
      assert.ok(result.ok);
      assert.equal(result.older, false);
      assert.deepEqual(result.missingTables, ["home_pin"]);
      assert.deepEqual(await result.replay(noop), { ok: true });
    });
  }

  it("uses only schema when either release is untagged", async () => {
    const source = await checkRestore(
      path,
      { ...server, version: "0.0.0" },
      limits,
    );
    assert.ok(source.ok && !source.older);
    const untagged = await variant((m) => {
      m.hum.version = "0.0.0";
    });
    const release = await checkRestore(untagged, server, limits);
    assert.ok(release.ok && !release.older);
  });

  it("reports two missing and two changed files together in manifest order", async () => {
    const damaged: { path: string; problem: string }[] = [];
    const other = await variant((m, files) => {
      for (const f of m.files) {
        if (["records/login.jsonl", "csv/assets.csv"].includes(f.path)) {
          files.delete(f.path);
          damaged.push({ path: f.path, problem: "missing" });
        } else if (
          ["records/person.jsonl", "csv/people.csv"].includes(f.path)
        ) {
          f.sha256 = "0".repeat(64);
          damaged.push({ path: f.path, problem: "changed" });
        }
      }
    });
    assert.equal(damaged.length, 4);
    assert.deepEqual(await checkRestore(other, server, limits), {
      ok: false,
      failure: { kind: "damaged", files: damaged },
    });
  });

  it("reads across fixed-size parts and refuses a replacement before replay", async () => {
    const data = await readFile(path),
      size = 4096;
    const parts = Array.from(
      { length: Math.ceil(data.length / size) },
      (_, i) => data.subarray(i * size, (i + 1) * size),
    );
    let id = "first";
    const source = {
      size: data.length,
      async identity() {
        return id;
      },
      async read(offset: number, length: number) {
        const first = Math.floor(offset / size);
        return Buffer.concat(
          parts.slice(first, Math.ceil((offset + length) / size)),
        ).subarray(offset % size, (offset % size) + length);
      },
    };
    const result = await checkRestore(source, server, limits);
    assert.ok(result.ok);
    assert.deepEqual(await result.replay(noop), { ok: true });
    id = "replacement";
    let seen = false;
    assert.ok(
      !(
        await result.replay({
          ...noop,
          async record() {
            seen = true;
          },
        })
      ).ok,
    );
    assert.ok(!seen);
  });

  it("preserves source errors", async () => {
    const failure = new Error("unavailable");
    await assert.rejects(
      checkRestore(path, server, limits, () => {
        throw failure;
      }),
      (e) => e === failure,
    );
    const data = await readFile(path);
    let interrupted = false;
    const checked = await checkRestore(
      {
        size: data.length,
        async identity() {
          return "stable";
        },
        async read(offset, length) {
          if (interrupted) throw failure;
          return data.subarray(offset, offset + length);
        },
      },
      server,
      limits,
    );
    assert.ok(checked.ok);
    await assert.rejects(
      checked.replay({
        ...noop,
        async record() {
          interrupted = true;
        },
      }),
      (e) => e === failure,
    );
    await assert.rejects(
      checkRestore(
        {
          size: 1000,
          async identity() {
            return "id";
          },
          async read() {
            throw failure;
          },
        },
        server,
        limits,
      ),
      (e) => e === failure,
    );
    await assert.rejects(checkRestore(join(dir, "absent"), server, limits), {
      code: "ENOENT",
    });
  });

  it("preserves the consumer error for rollback", async () => {
    const checked = await checkRestore(path, server, limits);
    assert.ok(checked.ok);
    const failure = new Error("no space");
    await assert.rejects(
      checked.replay({
        ...noop,
        async record() {
          throw failure;
        },
      }),
      (e) => e === failure,
    );
    await assert.rejects(
      checked.replay({
        ...noop,
        async file() {
          throw failure;
        },
      }),
      (e) => e === failure,
    );
  });

  it("compares the actual exporter and server migration sets in either order", async () => {
    const equal = {
      version: "1.9",
      migrations: [...server.migrations].sort().reverse(),
    };
    const result = await checkRestore(path, equal, limits);
    assert.ok(result.ok && !result.older);
    assert.deepEqual(
      result.manifest.hum.migrations,
      [...server.migrations].sort(),
    );
    const reversed = await variant((m) => {
      m.hum.migrations.reverse();
    });
    const other = await checkRestore(
      reversed,
      { ...equal, migrations: [...server.migrations].sort() },
      limits,
    );
    assert.ok(other.ok && !other.older);
  });

  it("accepts a package missing late 0162 even with 0163 in both sets", async () => {
    const late = "0162_change_sources.sql";
    assert.ok(
      server.migrations.includes(late) &&
        server.migrations.includes("0163_full_export.sql"),
    );
    const other = await variant((m, files) => {
      m.hum.migrations = m.hum.migrations.filter((name) => name !== late);
      history["missing table"](m, files);
      history["narrower CSV"](m, files);
    });
    const checked = await checkRestore(
      other,
      { ...server, version: "1.9" },
      limits,
    );
    assert.ok(checked.ok && checked.older);
    assert.deepEqual(checked.missingTables, ["home_pin"]);
    assert.deepEqual(await checked.replay(noop), { ok: true });
  });

  it("lists every migration missing from the server regardless of number", async () => {
    const late = "0162_change_sources.sql";
    const target = {
      ...server,
      migrations: server.migrations.filter((name) => name !== late),
    };
    for (const extra of [[], ["0163_other.sql", "0166_later.sql"]]) {
      const other = await variant((m) => {
        m.hum.migrations.unshift(...extra);
      });
      assert.deepEqual(await checkRestore(other, target, limits), {
        ok: false,
        failure: {
          kind: "newer",
          field: "migrations",
          unknown: [...extra, late],
        },
      });
    }
  });

  it("rejects missing, empty, duplicate and malformed migration inventories", async () => {
    for (const migrations of [
      undefined,
      null,
      [],
      "0163_full_export.sql",
      [null],
      ["bad.sql"],
      ["0163_bad/sql"],
      ["0163_full_export.sql", ...server.migrations],
    ]) {
      const other = await variant((m) => {
        Object.assign(m.hum, { migrations });
      });
      assert.deepEqual(await checkRestore(other, server, limits), {
        ok: false,
        failure: { kind: "invalid" },
      });
    }
  });

  it("replays a multipart document and a flag photo from the exporter", async () => {
    const result = await checkRestore(path, server, limits);
    assert.ok(result.ok);
    const doc: Uint8Array[] = [],
      flag: Uint8Array[] = [];
    assert.deepEqual(
      await result.replay({
        ...noop,
        async file(file, chunk) {
          if (file.record?.type === "document_version") {
            assert.match(file.path, /\.pdf$/);
            doc.push(chunk);
          }
          if (file.record?.type === "equipment_flag_photo") flag.push(chunk);
        },
      }),
      { ok: true },
    );
    assert.ok(Buffer.concat(doc).equals(manual));
    assert.ok(Buffer.concat(flag).equals(flagPhoto));
  });
  it("checks the exporter, then streams exact lines and whole and partial bytes", async () => {
    let last = -1;
    const result = await checkRestore(path, server, limits, (done, total) => {
      assert.equal(done, ++last);
      assert.equal(total, original.size - 1);
    });
    assert.ok(result.ok, result.ok ? "" : JSON.stringify(result.failure));
    assert.equal(last, original.size - 1);
    assert.ok(result.older);
    assert.ok(result.preview.sites.includes("Tinmill"));
    assert.deepEqual(
      result.preview.admins.map((a) => a.id),
      [admin],
    );
    assert.equal(result.preview.files, 4);
    assert.equal(
      result.preview.records,
      Object.values(result.manifest.records).reduce(
        (n, record) => n + record.count,
        0,
      ),
    );
    const whole: Uint8Array[] = [],
      pieces: Uint8Array[] = [];
    const media: string[] = [];
    const replay = await result.replay({
      async record(table, line) {
        if (table === "media") media.push(line);
      },
      async file(file, chunk) {
        if (file.record?.type !== "media") return;
        (file.record?.part_index === 1 ? pieces : whole).push(chunk);
      },
    });
    assert.deepEqual(replay, { ok: true });
    assert.deepEqual(Buffer.concat(whole), photo);
    assert.deepEqual(Buffer.concat(pieces), partial);
    assert.equal(
      `${media.join("\n")}\n`,
      new TextDecoder().decode(original.get("records/media.jsonl")),
    );
    assert.ok(media.some((line) => line.includes('"purge_reason":"deleted"')));
  });
  it("orders minor releases, prereleases, formats and migration sets independently", async () => {
    for (const [field, value] of [
      ["version", "1.10"],
      ["version", "v1.9.0-rc.10"],
      ["format_version", 2],
    ] as const) {
      const other = await variant((m) => {
        if (field === "format_version") m.format_version = value;
        else m.hum[field] = value;
      });
      const result = await checkRestore(
        other,
        {
          ...server,
          version: value === "v1.9.0-rc.10" ? "v1.9.0-rc.9" : "1.9",
        },
        limits,
      );
      assert.ok(!result.ok && result.failure.kind === "newer");
      assert.equal(result.failure.field, field);
    }
    const older = await checkRestore(
      path,
      { ...server, migrations: ["0164_later.sql", ...server.migrations] },
      limits,
    );
    assert.ok(older.ok && older.older);
    const unknown = await variant((m) => {
      m.format_version = 0;
    });
    assert.deepEqual(await checkRestore(unknown, server, limits), {
      ok: false,
      failure: { kind: "invalid" },
    });
  });

  it("names missing and changed files even with a valid ZIP CRC", async () => {
    const photoPath = [...original.keys()].find((k) => k.endsWith(".jpg"));
    assert.ok(photoPath);
    for (const name of ["csv/people.csv", "records/person.jsonl", photoPath]) {
      const missing = await variant((_, files) => {
        files.delete(name);
      });
      assert.deepEqual(await checkRestore(missing, server, limits), {
        ok: false,
        failure: {
          kind: "damaged",
          files: [{ problem: "missing", path: name }],
        },
      });
      const changed = await variant((m) => {
        const file = m.files.find((f) => f.path === name);
        assert.ok(file);
        file.sha256 = "0".repeat(64);
      });
      assert.deepEqual(await checkRestore(changed, server, limits), {
        ok: false,
        failure: {
          kind: "damaged",
          files: [{ problem: "changed", path: name }],
        },
      });
    }
  });

  it("rejects contradictory inventory, ownership, row counts and part hashes", async () => {
    const edits: Parameters<typeof variant>[0][] = [
      (m) => {
        m.hum.version = "1.9.0-";
      },
      (m) => {
        m.made_at = "invalid";
      },
      (m, files) => {
        const f = m.files.find((f) => f.path === "csv/people.csv");
        assert.ok(f);
        const data = Buffer.concat([
          files.get(f.path) ?? new Uint8Array(),
          Buffer.from('"extra"\r\n'),
        ]);
        files.set(f.path, data);
        f.bytes = data.length;
        f.sha256 = sha256(data);
      },
      (m) => {
        m.files.push(m.files[0] as About["files"][number]);
      },
      (_, files) => {
        files.set("extra.txt", new Uint8Array());
      },
      (m) => {
        delete m.records.site;
      },
      (m) => {
        const r = m.records.audit_entry;
        assert.ok(r);
        r.count++;
      },
      (m) => {
        const c = m.copies[0];
        assert.ok(c);
        c.rows++;
      },
      (m) => {
        const f = m.files[0];
        assert.ok(f);
        f.bytes++;
      },
      (m) => {
        const f = m.files.find((f) => f.record);
        assert.ok(f?.record);
        f.record.id = randomUUID();
      },
      (m, files) => {
        const f = m.files.find((f) => f.path.endsWith(".part-1"));
        assert.ok(f);
        const data = randomBytes(f.bytes);
        files.set(f.path, data);
        f.sha256 = sha256(data);
      },
      (m, files) => {
        const f = m.files.find((f) => f.path.endsWith(".jpg"));
        assert.ok(f);
        files.delete(f.path);
        m.files = m.files.filter((v) => v !== f);
      },
    ];
    for (const edit of edits) {
      const result = await checkRestore(await variant(edit), server, limits);
      assert.ok(!result.ok);
    }
  });

  it("preserves JSON numeric tokens, decimal text, ids and microseconds on ZIP64 replay", async () => {
    const exact =
      '{"id":"9007199254740993","after_value":{"n":9007199254740993.00001,"cost":"12.3400"},"created_at":"2026-12-24T09:40:00.123456Z"}';
    const other = await variant((m, files) => {
      const f = m.files.find((f) => f.path === "records/audit_entry.jsonl");
      assert.ok(f && m.records.audit_entry);
      const data = Buffer.from(`${exact}\n`);
      files.set(f.path, data);
      f.bytes = data.length;
      f.sha256 = sha256(data);
      m.records.audit_entry.count = 1;
    });
    const result = await checkRestore(other, server, limits);
    assert.ok(result.ok);
    let observed = "";
    const consumer = {
      async record(table: string, line: string) {
        if (table === "audit_entry") observed = line;
      },
      async file() {},
    };
    assert.deepEqual(await result.replay(consumer), { ok: true });
    assert.equal(observed, exact);
    observed = "";
    await writeFile(other, await readFile(path));
    assert.ok(!(await result.replay(consumer)).ok);
    assert.equal(observed, "");
  });

  it("refuses over-budget inputs before returning any customer fields", async () => {
    for (const key of Object.keys(limits)) {
      assert.deepEqual(
        await checkRestore(path, server, { ...limits, [key]: 1 }),
        { ok: false, failure: { kind: "limit" } },
      );
    }
  });
});
