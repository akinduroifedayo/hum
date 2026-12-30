import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createRecord,
  migrationFiles,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { mediaDigest, sha256, sha256Hex } from "@hum/sync";
import type { Pool } from "pg";
import {
  offlineDocumentNotes,
  type SendDocumentNote,
} from "../../mobile/src/documents/offline-notes.ts";
import {
  type DocumentShelf,
  phoneCopies,
} from "../../mobile/src/documents/phone-copies.ts";
import { createApp } from "../src/app.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import { storedFiles } from "../src/restore-files.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  editArchive,
  exported,
  limits,
  readArchive,
  replace,
  server,
} from "./restore-fixture.ts";
import { Phone, signInAgain } from "./restore-phone.ts";
import { restored as restoredAtFirstRun } from "./restore-stack.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

declare global {
  /** React Native's own; the phone's API modules read it. */
  var __DEV__: boolean | undefined;
}

const part = 65536;
/** A phone's folder of document files. */
function memoryShelf(): DocumentShelf {
  const files = new Map<string, Uint8Array>();
  const uri = (name: string) => {
    const bytes = files.get(name);
    return bytes ? Buffer.from(bytes).toString("latin1") : null;
  };
  return {
    names: () => [...files.keys()],
    text: uri,
    write: async (name, bytes) => void files.set(name, bytes),
    open(name) {
      const parts: Uint8Array[] = [];
      return {
        append: async (bytes) => void parts.push(bytes),
        keep: () => void files.set(name, Buffer.concat(parts)),
        discard() {},
      };
    },
    remove: (name) => void files.delete(name),
    uri,
  };
}
const day = (n: number) => new Date(Date.UTC(2027, 2, 1 + n, 12));
test("restore work order instructions and approved procedures from their original parts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "carried-"));
  let clock = day(0);
  const h = await startSyncHarness({ now: () => clock.getTime() });
  t.after(() => h.close());
  const planner = await h.person("Carrie Plan", "Planner");
  const supervisor = await h.person("Carrie Sue", "Supervisor");
  const outsider = await h.person("Carrie Away");
  const tech = await h.person("Carrie Tech");
  const site = (await h.createSite("Seal works", [tech], ["Technician"])).id;
  await noCloseOutRequired(h.appPool, site);
  const tokens = new Map<string, string>();
  async function call<T = unknown>(
    path: string,
    body?: unknown,
    who = planner,
    method = "POST",
  ) {
    let token = tokens.get(who);
    if (!token) {
      token = (await h.signIn(who)).token;
      tokens.set(who, token);
    }
    const raw = body instanceof Uint8Array;
    const response = await h.app.request(`/api/${path}`, {
      method,
      headers: {
        ...h.bearer(token),
        ...(raw
          ? {
              "content-type": "application/octet-stream",
              "x-hum-part-sha256": sha256Hex(body),
            }
          : { "content-type": "application/json" }),
      },
      body: raw ? body : JSON.stringify(body),
    });
    assert.ok(response.ok, `${method} ${path} returned ${response.status}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
  const makeAsset = (site: string) =>
    withActor(h.appPool, h.admin, async (tx) => {
      const loc = await createRecord(tx, "location", {
        site_id: site,
        name: "Mill",
      });
      return createRecord(tx, "asset", {
        site_id: site,
        location_id: loc.id,
        name: "Pump",
      });
    });
  const asset = await makeAsset(site);
  const base = `sites/${site}/pms`;
  async function plan(title: string, start: number): Promise<string> {
    return (
      await call<{ pm: { id: string } }>(base, {
        asset_id: asset.id,
        title,
        interval_days: 10,
        start_on: day(start).toISOString().slice(0, 10),
        lead_days: 1,
      })
    ).pm.id;
  }
  const pm = await plan("Check pump", 3),
    other = await plan("Lock out", 100);
  async function upload(
    owner: string,
    safety = false,
    doc?: string,
    bytes = randomBytes(2 * part + 37),
    partial = false,
  ) {
    const chunks = [
      bytes.subarray(0, part),
      bytes.subarray(part, part * 2),
      bytes.subarray(part * 2),
    ];
    const id = randomUUID();
    const file = {
      version_id: id,
      file_name: safety ? "Lock.PDF" : "Seal.PDF",
      mime_type: "application/pdf",
      byte_size: bytes.length,
      part_size: part,
      part_count: chunks.length,
      digest: mediaDigest(chunks.map((p) => sha256(p))),
    };
    const made = doc
      ? await call<{ document_id: string }>(`documents/${doc}/versions`, file)
      : await call<{ document_id: string }>("documents", {
          owner: { kind: "pm", id: owner },
          kind: "instruction",
          safety,
          title: safety ? "Lockout" : "Check seal",
          file,
        });
    for (const [i, chunk] of (partial ? chunks.slice(0, 1) : chunks).entries())
      await call(`document-versions/${id}/parts/${i}`, chunk, planner, "PUT");
    if (safety)
      await call(
        `document-versions/${id}/approve`,
        { digest: file.digest },
        supervisor,
      );
    return { id, bytes, doc: doc ?? String(made.document_id) };
  }
  // Use the same guarded link insert as PM draft approval.
  const manual = await upload(pm),
    safety = await upload(other, true);
  await withActor(h.appPool, planner, (tx) =>
    createRecord(tx, "pm_procedure", {
      site_id: site,
      pm_id: pm,
      document_id: safety.doc,
    }),
  );
  clock = day(12);
  await runPmSweep(h.appPool, clock);
  assert.equal(
    (
      await h.pool.query(
        "SELECT FROM document_version WHERE copied_from_id IS NOT NULL",
      )
    ).rowCount,
    2,
  );
  server.migrations = migrationFiles();
  const order = async () =>
    String(
      (
        await call<{ open_work_order: { id: string } }>(
          `${base}/${pm}`,
          undefined,
          planner,
          "GET",
        )
      ).open_work_order.id,
    );
  const first = await order();
  const wo = `work-orders/${first}`;
  await call(wo, { assignee_ids: [tech] }, planner, "PATCH");
  await call(`${wo}/plan`, { from: "approved" });
  await readyToSchedule(h.appPool, planner, first);
  await call(`${wo}/schedule`, { from: "planned" });
  await call(`${wo}/start`, { from: "scheduled" }, tech);
  clock = day(13);
  await call(`${wo}/complete`, { from: "in_progress" }, tech);
  await call(`${wo}/close`, { from: "complete" }, supervisor);
  clock = day(22);
  await runPmSweep(h.appPool, clock);
  const second = await order();
  assert.notEqual(first, second);
  const copies = async (pool: Pool) =>
    (
      await pool.query<{
        id: string;
        copied_from_id: string;
        work_order_id: string;
        document_id: string;
      }>(
        `SELECT v.id,v.document_id,v.copied_from_id,d.work_order_id FROM document_version v JOIN document d ON d.id=v.document_id WHERE copied_from_id IS NOT NULL ORDER BY v.id`,
      )
    ).rows;
  const issued = await copies(h.appPool);
  assert.equal(issued.length, 4);
  // Identical file metadata isolates the site and historical ownership checks.
  const unrelated = await upload(other, false, undefined, manual.bytes);
  const outside = (await h.createSite("Outside", [])).id;
  const foreignPm = await call<{ pm: { id: string } }>(`sites/${outside}/pms`, {
    asset_id: (await makeAsset(outside)).id,
    title: "Press",
    interval_days: 10,
    start_on: day(100).toISOString().slice(0, 10),
    lead_days: 1,
  });
  const foreign = await upload(foreignPm.pm.id, false, undefined, manual.bytes);
  const partial = await upload(other, false, undefined, manual.bytes, true);
  await call(
    `work-orders/${second}`,
    { assignee_ids: [tech] },
    planner,
    "PATCH",
  );
  const phone = new Phone(
    dir,
    { id: tech, email: "carrie.tech@example.test" },
    { url: "http://hum.test", send: async (u, i) => h.app.request(u, i) },
  );
  t.after(() => phone.store.close());
  await phone.signIn();
  await phone.engine.pull();
  const dir1 = join(dir, "plant.zip");
  const check = await exported(h.appPool, h.admin, dir1);
  await t.test(
    "a phone downloads them after a restore at first run",
    async (t) => {
      const mine = issued.filter((v) => v.work_order_id === second);
      const about = mine.find((v) => v.copied_from_id === manual.id);
      assert.ok(about && mine.length === 2);
      const notes = offlineDocumentNotes(
        memoryShelf(),
        tech,
        () => phone.store.access(),
        () => phone.store.restorePending(),
      );
      const { noteId, madeAt, access } = await notes.enqueue({
        noteId: randomUUID(),
        documentId: about.document_id,
        documentTitle: "Check seal",
        owner: { kind: "work_order", id: second, name: "Check pump" },
        versionId: about.id,
        versionNumber: 1,
        note: "Step 4 names the old seal",
        siteCode: "S1",
        authorName: "Carrie Tech",
      });

      const back = await restoredAtFirstRun(t, await readFile(dir1), h.admin);
      await signInAgain(phone, back);
      const sent: unknown[] = [];
      // The body the phone's documents API makes of a queued note.
      const note: SendDocumentNote = async (
        id,
        version_id,
        note,
        note_id,
        by,
      ) => {
        const body = {
          version_id,
          note,
          note_id,
          access: by.access,
          site_code: by.siteCode,
          made_at: by.madeAt,
        };
        sent.push(body);
        const res = await phone.ask("POST", `/api/documents/${id}/notes`, body);
        assert.equal(res.status, 201, JSON.stringify(res.body));
        return { kind: "ok", value: res.body };
      };
      await notes.replay(note);
      assert.deepEqual([sent, notes.pendingCount()], [[], 1]);
      assert.equal(await phone.engine.pull(), true);
      await notes.replay(note);
      assert.deepEqual(notes.all(), []);
      assert.deepEqual(sent, [
        {
          version_id: about.id,
          note: "Step 4 names the old seal",
          note_id: noteId,
          access,
          site_code: "S1",
          made_at: madeAt,
        },
      ]);
      const { rows } = await back.c.admin.query(
        "SELECT id, version_id, created_by FROM document_note",
      );
      assert.deepEqual(rows, [
        { id: noteId, version_id: about.id, created_by: tech },
      ]);

      const copies = phoneCopies(memoryShelf());
      await copies.keep({
        server: back.url,
        token: phone.credentials.token,
        send: fetch,
      });
      for (const { id, copied_from_id } of mine) {
        const file = copied_from_id === manual.id ? manual : safety;
        assert.equal(copies.fileFor(id), file.bytes.toString("latin1"));
      }
    },
  );
  const password = "Restored technician phrase 24!";
  const passwordHash = await hashPassword(password);
  async function destination() {
    const target = await restoreDatabase();
    t.after(() => target.close());
    const load = async (input: typeof check) => {
      const client = await target.owner.connect();
      try {
        return await loadRestore({
          client,
          check: input,
          restoreId: randomUUID(),
          admin: { personId: h.admin, passwordHash },
        });
      } finally {
        client.release();
      }
    };
    return { pool: target.app, load };
  }
  const target = await destination();
  const archive = await readArchive(dir1);
  type Row = Record<string, unknown>;
  type Edit = Parameters<typeof editArchive>[2];
  function records(table: string, change: (rows: Row[]) => void): Edit {
    return (about, files) => {
      const meta = about.records[table];
      assert.ok(meta);
      const lines = Buffer.from(files.get(meta.path) ?? [])
        .toString()
        .trimEnd()
        .split("\n");
      const rows: Row[] = lines.map((line) => JSON.parse(line));
      change(rows);
      meta.count = rows.length;
      replace(
        about,
        files,
        meta.path,
        rows.map((row) => `${JSON.stringify(row)}\n`).join(""),
      );
    };
  }
  function byId(rows: Row[], id: string) {
    const row = rows.find((r) => r.id === id);
    assert.ok(row);
    return row;
  }
  const versions = (change: (rows: Row[]) => void) =>
    records("document_version", change);
  const change = (id: string, values: Row) =>
    versions((rows) => Object.assign(byId(rows, id), values));
  const manualCopies = issued.filter((v) => v.copied_from_id === manual.id);
  const [copy, peer] = manualCopies;
  const procedure = issued.find((v) => v.copied_from_id === safety.id);
  assert.ok(copy && peer && procedure);
  const patch = (values: Row) => change(copy.id, values);
  const original = `files/documents/${manual.id}.pdf`;
  const partEdit = (edit: (part: Row, rows: Row[]) => void) =>
    records("document_part", (rows) => {
      const row = rows.find((r) => r.version_id === manual.id);
      assert.ok(row);
      edit(row, rows);
    });
  async function variant(edit: Edit) {
    const folder = await mkdtemp(join(dir, "case-"));
    return checkRestore(
      await editArchive(archive, folder, edit),
      server,
      limits,
    );
  }
  const clean = async () => {
    const pool = target.pool;
    const tables = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('schema_migration','sync_epoch','hum_event_reader')",
    );
    for (const { tablename } of tables.rows)
      assert.match(tablename, /^[a-z][a-z0-9_]*$/);
    const union = tables.rows
      .map(({ tablename }) => `SELECT 1 FROM "${tablename}"`)
      .join(" UNION ALL ");
    const empty = await pool.query(`${union} LIMIT 1`);
    assert.equal(empty.rowCount, 0);
    return (
      await pool.query(`SELECT id,base_seq,
(SELECT jsonb_agg(to_jsonb(s) ORDER BY oid) FROM pg_namespace s) schemas,
(SELECT jsonb_agg(to_jsonb(s) ORDER BY sequencename) FROM pg_sequences s WHERE schemaname='public') sequences,
(SELECT jsonb_agg(name ORDER BY name) FROM schema_migration) migrations FROM sync_epoch`)
    ).rows;
  };
  const initial = await clean();
  async function reject(
    name: string,
    edit: Edit,
    reason: "missing" | "changed" | "invalid" | "relations" = "invalid",
  ) {
    await t.test(name, async () => {
      const result = await variant(edit);
      if (reason === "relations") {
        assert.ok(result.ok);
        assert.deepEqual(await target.load(result), {
          ok: false,
          failure: { kind: "invalid" },
        });
      } else {
        assert.ok(!result.ok);
        assert.deepEqual(
          result.failure,
          reason === "invalid"
            ? { kind: reason }
            : { kind: "damaged", files: [{ path: original, problem: reason }] },
        );
      }
      assert.deepEqual(await clean(), initial);
    });
  }
  await reject(
    "missing original",
    (_, files) => {
      files.delete(original);
    },
    "missing",
  );
  await reject(
    "changed original",
    (_, files) => {
      const bytes = Buffer.from(manual.bytes);
      bytes[part] = bytes[part] === 0 ? 1 : 0;
      files.set(original, bytes);
    },
    "changed",
  );
  await reject(
    "changed part checksum",
    partEdit((row) => {
      row.sha256 = "0".repeat(64);
    }),
    "changed",
  );
  await reject(
    "missing original part",
    partEdit((row, rows) => rows.splice(rows.indexOf(row), 1)),
    "missing",
  );
  await reject(
    "missing source version",
    versions((rows) => rows.splice(rows.indexOf(byId(rows, manual.id)), 1)),
  );
  await reject("self reference", patch({ copied_from_id: copy.id }));
  await reject("copy of copy", patch({ copied_from_id: peer.id }));
  await reject(
    "cycle",
    versions((rows) => {
      byId(rows, peer.id).copied_from_id = copy.id;
      byId(rows, copy.id).copied_from_id = peer.id;
    }),
  );
  await reject("unverified source", change(manual.id, { verified_at: null }));
  await reject("incomplete source", patch({ copied_from_id: partial.id }));
  await reject("source at another site", patch({ copied_from_id: foreign.id }));
  await reject(
    "different organisation",
    patch({ organisation_id: randomUUID() }),
  );
  for (const [key, value] of Object.entries({
    digest: "1".repeat(64),
    byte_size: String(manual.bytes.length + 1),
    part_size: part + 1,
    part_count: 4,
    mime_type: "text/plain",
    file_name: "Renamed.pdf",
    verified_at: null,
  })) {
    await reject(`copy differs in ${key}`, patch({ [key]: value }));
  }
  await reject(
    "copy owns a part",
    partEdit((row, rows) =>
      rows.push({ ...row, id: randomUUID(), version_id: copy.id }),
    ),
  );
  await reject("copy claims its own file", (about, files) => {
    const path = `files/documents/${copy.id}.pdf`;
    files.set(path, manual.bytes);
    about.files.push({
      path,
      bytes: manual.bytes.length,
      sha256: sha256Hex(manual.bytes),
      record: { type: "document_version", id: copy.id },
    });
  });
  await reject(
    "unrelated source with identical bytes",
    patch({ copied_from_id: unrelated.id }),
    "relations",
  );
  await reject(
    "different safety",
    records("document", (rows) => {
      byId(rows, procedure.document_id).safety = false;
    }),
    "relations",
  );
  await reject(
    "different approval",
    change(procedure.id, { approved_by_name: "Other approver" }),
    "relations",
  );
  await reject(
    "safety source lacks approval",
    versions((rows) => {
      for (const row of rows)
        if (row.id === safety.id || row.copied_from_id === safety.id)
          Object.assign(row, {
            approved_by: null,
            approved_at: null,
            approved_by_name: null,
            approved_role: null,
          });
    }),
    "relations",
  );
  await reject(
    "copy belongs to a PM instead of a work order",
    records("document", (rows) => {
      Object.assign(byId(rows, copy.document_id), {
        work_order_id: null,
        pm_id: pm,
      });
    }),
    "relations",
  );
  await t.test("pre-0064 original without copied_from_id, parts first", () => {
    const files = storedFiles(
      check.manifest.files.filter((f) => f.path === original),
    );
    function rows(table: string): Row[] {
      return Buffer.from(archive.get(`records/${table}.jsonl`) ?? [])
        .toString()
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line));
    }
    for (const piece of rows("document_part"))
      if (piece.version_id === manual.id) files.row("document_part", piece);
    const version = byId(rows("document_version"), manual.id);
    delete version.copied_from_id;
    files.row("document_version", version);
    files.finish();
    files.check(original)(manual.bytes);
  });
  const ordered = (first: boolean) =>
    versions((rows) =>
      rows.sort(
        (a, b) =>
          (Number(Boolean(a.copied_from_id)) -
            Number(Boolean(b.copied_from_id))) *
          (first ? -1 : 1),
      ),
    );
  const before = await variant(ordered(true));
  assert.ok(before.ok);
  const after = await variant(ordered(false));
  assert.ok(after.ok);
  assert.ok((await target.load(before)).ok);
  const sourceParts = async (pool: Pool) =>
    (
      await pool.query(
        "SELECT version_id,part_index,data FROM document_part ORDER BY version_id,part_index",
      )
    ).rows;
  const parts = await sourceParts(h.appPool);
  assert.equal(parts.length, 13);
  const again = join(dir, "again.zip");
  const restored = await exported(target.pool, h.admin, again);
  const next = await destination();
  assert.ok((await next.load(restored)).ok);
  const twice = await exported(next.pool, h.admin, join(dir, "twice.zip"));
  const stored = (result: typeof check) =>
    result.manifest.files.filter((f) => f.record);
  assert.deepEqual(stored(restored), stored(check));
  assert.deepEqual(stored(twice), stored(check));
  assert.equal(stored(check).length, 5);
  const stable = (result: typeof check) =>
    result.manifest.files.filter(
      (f) =>
        !["records/sync_era.jsonl", "records/audit_entry.jsonl"].includes(
          f.path,
        ),
    );
  assert.deepEqual(stable(twice), stable(restored));
  // Compare the exported audit history. The writer redacts snapshots for
  // tables it leaves out, including restore_completion.
  const auditLines = async (path: string) => {
    const bytes = (await readArchive(path)).get("records/audit_entry.jsonl");
    assert.ok(bytes);
    return Buffer.from(bytes).toString().trimEnd().split("\n");
  };
  const prior = await auditLines(again);
  const current = await auditLines(join(dir, "twice.zip"));
  assert.equal(current.length, prior.length + 1);
  assert.ok(prior.every((line, index) => current[index] === line));
  const eras = async (pool: Pool) =>
    (await pool.query("SELECT last_seq FROM sync_era ORDER BY last_seq")).rows;
  const previous = await eras(target.pool);
  const boundaries = await eras(next.pool);
  assert.equal(boundaries.length, previous.length + 1);
  assert.deepEqual(boundaries.slice(0, -1), previous);
  assert.equal(
    (await next.pool.query("SELECT FROM audit_entry WHERE action='restore'"))
      .rowCount,
    2,
  );
  // Restore withholds passwords. Give the two test users fresh ones after comparing records.
  for (const pool of [target.pool, next.pool]) {
    assert.deepEqual(await copies(pool), issued);
    assert.deepEqual(await sourceParts(pool), parts);
    await withActor(pool, h.admin, async (tx) => {
      for (const person of [tech, outsider]) {
        const login = (
          await tx.client.query("SELECT id FROM login WHERE person_id=$1", [
            person,
          ])
        ).rows[0];
        await updateRecord(tx, "login", login.id, {
          password_hash: passwordHash,
        });
      }
    });
    const api = services(pool);
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: api,
    });
    async function signIn(email: string) {
      const result = await api.auth.signIn({
        email,
        password,
        client: "phone",
        device_id: randomUUID(),
      });
      assert.ok(result.ok);
      return h.bearer(result.token);
    }
    const headers = await signIn("carrie.tech@example.test");
    const denied = await signIn("carrie.away@example.test");
    for (const item of issued.filter((row) => row.work_order_id === first)) {
      const file = item.copied_from_id === manual.id ? manual : safety;
      const path = `/api/document-versions/${item.id}/content`;
      const full = await app.request(path, { headers });
      assert.equal(full.status, 200);
      assert.deepEqual(Buffer.from(await full.arrayBuffer()), file.bytes);
      const range = await app.request(path, {
        headers: { ...headers, range: `bytes=${part - 9}-${part + 10}` },
      });
      assert.equal(range.status, 206);
      assert.deepEqual(
        Buffer.from(await range.arrayBuffer()),
        file.bytes.subarray(part - 9, part + 11),
      );
      assert.equal((await app.request(path, { headers: denied })).status, 404);
    }
  }
  const carry = issued.find(
    (v) => v.work_order_id === second && v.copied_from_id === manual.id,
  );
  assert.ok(carry);
  await assert.rejects(
    withActor(target.pool, planner, (tx) =>
      createRecord(tx, "document_version", {
        id: randomUUID(),
        document_id: carry.document_id,
        copied_from_id: carry.id,
      }),
    ),
    /document_version_unknown/,
  );
  await runPmSweep(target.pool, day(109));
  assert.equal(
    (
      await target.pool.query(
        "SELECT FROM document_version v JOIN document d ON d.id=v.document_id JOIN work_order w ON w.id=d.work_order_id WHERE w.pm_id=$1 AND v.copied_from_id=$2",
        [other, safety.id],
      )
    ).rowCount,
    1,
  );
  // The link and the old issued versions survive unlinking and applying v3.
  const history = await createPmDraftsService({
    pool: h.appPool,
    pms: createPmsService(h.appPool),
    gateway: { ready: async () => false, send: async () => assert.fail() },
    pagesOf: async () => assert.fail(),
  }).unlink(planner, site, pm, safety.doc);
  assert.ok("version" in history);
  await upload(pm, false, manual.doc);
  await upload(pm, false, manual.doc);
  const latest = await call<{ version: { number: number } }>(
    `${base}/${pm}`,
    undefined,
    planner,
    "GET",
  );
  await call(`${base}/${pm}/apply`, {
    pm_version: latest.version.number,
    work_order_id: second,
  });
  await call(`documents/${manual.doc}/archive`, {});
  await withActor(h.appPool, planner, (tx) => removeRecord(tx, "pm", pm));
  const old = await exported(h.appPool, h.admin, join(dir, "history.zip"));
  const later = await destination();
  assert.ok((await later.load(old)).ok);
  assert.deepEqual(await copies(later.pool), await copies(h.appPool));
  assert.deepEqual(await sourceParts(later.pool), await sourceParts(h.appPool));
  const historyRows =
    await later.pool.query(`SELECT v.copied_from_id,d.archived_at,d.issued_version_id<>v.id stale,src.archived_at AS original_archived,w.status,p.deleted_at
FROM document_version v JOIN document d ON d.id=v.document_id JOIN work_order w ON w.id=d.work_order_id JOIN pm p ON p.id=w.pm_id JOIN document_version orig ON orig.id=v.copied_from_id JOIN document src ON src.id=orig.document_id`);
  assert.ok(historyRows.rows.some((r) => r.stale && r.original_archived));
  assert.ok(historyRows.rows.some((r) => r.archived_at));
  assert.ok(historyRows.rows.some((r) => r.status === "closed"));
  assert.ok(historyRows.rows.every((r) => r.deleted_at));
  assert.equal(
    (
      await later.pool.query(
        "SELECT FROM pm_procedure WHERE deleted_at IS NOT NULL",
      )
    ).rowCount,
    1,
  );
  assert.equal(
    (
      await later.pool.query(
        "SELECT max(number) FROM document_version WHERE document_id=$1",
        [manual.doc],
      )
    ).rows[0].max,
    3,
  );
});
