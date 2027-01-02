import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  createRecord,
  migrate,
  migrationFiles,
  migrationsDir,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type ImportKind,
  type ImportReport,
  parseImportReport,
  saidToSend,
} from "@hum/session";
import type { PullResponse, PushResponse } from "@hum/sync";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createAiService, parseAiConfig } from "../src/ai.ts";
import { EXPORT_RECORDS, LEFT_OUT } from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { runPmSweep } from "../src/pms.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { objectOf } from "./answers.ts";
import {
  dropStopPermission,
  standInStopPermission,
} from "./before-stop-permission.ts";
import { asked, csv, disclosureAt } from "./import-ai-harness.ts";
import { idIn, wideSheet } from "./import-runner.ts";
import { files as sixKinds } from "./import-six-kinds.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import {
  before0230,
  before0257,
  editArchive,
  exported,
  FEED_GAP_TABLES,
  FIXED_READING_APPROVAL,
  FIXED_READING_TABLES,
  limits,
  MACHINE_TABLES,
  omitEmpty,
  readArchive,
  replace,
  server,
} from "./restore-fixture.ts";
import { importsAt, startImports } from "./restore-imports.ts";

type Row = Record<string, unknown>;
const password = "New test phrase 987!";
const passwordHash = await hashPassword(password);
server.migrations = migrationFiles();
async function database(t: TestContext) {
  const h = await restoreDatabase();
  t.after(() => h.close());
  return h;
}
async function load(
  t: TestContext,
  check: Awaited<ReturnType<typeof exported>>,
  personId: string,
) {
  const h = await database(t);
  const client = await h.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash },
      async beforeCommit(c) {
        // As in pg_restore, only the functions' own search paths can resolve helpers.
        await c.query("SET LOCAL search_path=''");
        assert.equal(
          (
            await c.query(`SELECT FROM public.site_closeout_setting
          WHERE public.hum_closeout_lists_ok(lists)
            AND NOT EXISTS (SELECT FROM hum_before_restore.site_closeout_setting)`)
          ).rowCount,
          1,
        );
        await c.query("SET LOCAL search_path=public,pg_temp");
      },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  assert.deepEqual(await migrate(h.owner), []);
  assert.equal(
    (
      await h.app.query(
        "SELECT FROM site_closeout_setting WHERE hum_closeout_lists_ok(lists)",
      )
    ).rowCount,
    1,
  );
  const receipt = (
    await h.app.query(
      "SELECT r.restored_sync_seq,e.base_seq FROM restore_completion r CROSS JOIN sync_epoch e",
    )
  ).rows;
  assert.equal(receipt.length, 1);
  assert.equal(
    BigInt(receipt[0].base_seq),
    BigInt(receipt[0].restored_sync_seq) + 1n,
  );
  assert.equal(
    (
      await h.app.query("SELECT FROM import_batch WHERE sync_seq>$1", [
        receipt[0].restored_sync_seq,
      ])
    ).rowCount,
    0,
  );
  assert.equal(
    (await h.app.query("SELECT max(last_seq) AS n FROM sync_era")).rows[0].n,
    receipt[0].base_seq,
  );
  return h;
}
type Db = Awaited<ReturnType<typeof database>>;
/** What an import from before the last restore says of its undo. */
const TYPES = "0234_import_ai_values_types_parents.sql";
const RESTORED = { state: "unavailable", before_restore: true } as const;
async function copy(t: TestContext, h: Db, path: string) {
  const app = await copyDatabase(t, h, path);
  assert.equal(
    (
      await app.query(
        "SELECT FROM site_closeout_setting WHERE hum_closeout_lists_ok(lists)",
      )
    ).rowCount,
    1,
  );
  assert.ok((await app.query("SELECT FROM sync_era")).rowCount);
  return app;
}
async function state(h: Db) {
  return (
    await h.app.query(`SELECT (SELECT last_value FROM hum_sync_seq) AS seq,
 (SELECT count(*) FROM audit_entry) AS audits,(SELECT count(*) FROM hum_event) AS events,
 (SELECT count(*) FROM import_batch_kept) AS kept,
 (SELECT jsonb_agg(b ORDER BY id) FROM import_batch b) AS batches,
 (SELECT jsonb_agg(l ORDER BY id) FROM location l) AS places,
 (SELECT jsonb_agg(a ORDER BY id) FROM asset a) AS assets`)
  ).rows;
}
test("the report and both Undo routes respect the receiving install's receipt", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-undo-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const api = await importsAt(source.app, site);
  const first = await api.run("ID,Name\nL1,Mill Hall\n");
  const assets = await api.run(
    "ID,Name,Location,Parent\nA1,Press,Mill Hall,\nA2,Pump,Mill Hall,Press\nA3,Fan,Mill Hall,\n",
    "asset",
  );
  const pump = assets.outcomes[1]?.record_id;
  assert.ok(pump);
  await api.call(`/api/assets/${pump}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  const undone = await api.undo(assets.id);
  assert.deepEqual(undone.kept.map((k) => k.reason).sort(), [
    "linked",
    "retired",
  ]);
  const latest = await api.run("ID,Name\nL2,East Yard\n");
  const stale = await api.ready(latest.id);
  // The source clock ran ten years ahead for this batch.
  await source.admin.query(
    "BEGIN; SET LOCAL session_replication_role=replica; UPDATE import_batch SET created_at=created_at+interval '10 years' WHERE number=3; COMMIT",
  );
  const zip = await exported(source.app, admin, join(dir, "first.zip"));
  const h = await load(t, zip, admin);
  const restored = await importsAt(h.app, site, password);
  const before = await state(h);
  assert.deepEqual(await restored.post(latest.id, stale, 409), {
    error: "undo_changed",
    undo: RESTORED,
  });
  const live = await restored.report(latest.id);
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        live.id,
        [
          {
            kind: "location",
            id: live.outcomes[0]?.record_id,
            parent_id: null,
            location_id: null,
            retired: false,
          },
        ],
        [],
        { site, batchId: live.id, remove: [], keep: [], blocked: [] },
        // It refreshed nothing: none to put back, none left alone.
        [],
        [],
      ]),
    )
    .digest("hex");
  assert.equal(digest, stale);
  assert.deepEqual(
    (await restored.list()).map((b) => b.number),
    [3, 2, 1],
  );
  for (const id of [first.id, latest.id]) {
    const report = await restored.report(id);
    assert.equal(report.before_restore, true);
    assert.equal(report.undo_first, null);
    assert.deepEqual(await restored.look(id), RESTORED);
    for (const d of ["", digest, "unrelated"])
      assert.deepEqual(await restored.post(id, d, 409), {
        error: "undo_changed",
        undo: RESTORED,
      });
  }
  assert.deepEqual(await restored.look(assets.id), { state: "undone" });
  assert.deepEqual(await restored.report(assets.id), undone);
  assert.deepEqual(
    parseImportReport(await restored.post(assets.id, "old")),
    undone,
  );
  assert.deepEqual(await state(h), before);
  const again = await exported(h.app, admin, join(dir, "again.zip"));
  for (const table of [
    "asset",
    "import_batch",
    "import_batch_row",
    "import_batch_kept",
    "import_batch_refresh",
    "import_batch_missing",
    "site_closeout_setting",
  ]) {
    const path = `records/${table}.jsonl`;
    assert.deepEqual(
      again.manifest.files.find((f) => f.path === path),
      zip.manifest.files.find((f) => f.path === path),
    );
  }
  const plain = await importsAt(
    await copy(t, source, join(dir, "plain.dump")),
    site,
  );
  // A database backup restored with its new identity counts as a restore too.
  assert.deepEqual(await plain.look(latest.id), RESTORED);
  await plain.undo((await plain.run("ID,Name\nL2B,Copy Yard\n")).id);
  const fresh = await restored.run("ID,Name\nL3,North Yard\n");
  const repeat = await restored.run("ID,Name\nL2,East Yard\nL4,South Yard\n");
  assert.equal(repeat.counts.no_change, 1);
  assert.equal(repeat.counts.new, 1);
  assert.equal((await restored.look(fresh.id)).state, "later");
  assert.deepEqual(await restored.look(first.id), RESTORED);
  await restored.undo(repeat.id);
  assert.equal(
    (
      await h.app.query(
        "SELECT FROM location WHERE name='East Yard' AND deleted_at IS NULL",
      )
    ).rowCount,
    1,
  );
  assert.ok(await restored.ready(fresh.id));
  assert.equal(
    (
      await h.app.query(
        "SELECT FROM import_batch b CROSS JOIN restore_completion r WHERE b.id=$1 AND b.sync_seq>r.restored_sync_seq AND b.created_at>r.undo_cutoff",
        [fresh.id],
      )
    ).rowCount,
    1,
  );
  const copied = await importsAt(
    await copy(t, h, join(dir, "restored.dump")),
    site,
    password,
  );
  assert.deepEqual(await copied.look(latest.id), RESTORED);
  assert.deepEqual(await copied.look(fresh.id), RESTORED);
  await copied.undo((await copied.run("ID,Name\nL3B,Copy Yard\n")).id);
  assert.deepEqual(await copied.look(latest.id), RESTORED);
  const next = await exported(h.app, admin, join(dir, "next.zip"));
  const second = await load(t, next, admin);
  assert.equal((await second.app.query("SELECT FROM sync_era")).rowCount, 2);
  const twice = await importsAt(second.app, site, password);
  for (const id of [latest.id, fresh.id])
    assert.deepEqual(await twice.look(id), RESTORED);
  const third = await twice.run("ID,Name\nL5,Tool Room\n");
  await twice.undo(third.id);
  assert.deepEqual(await twice.look(fresh.id), RESTORED);
  const older = await load(t, zip, admin);
  const back = await importsAt(older.app, site, password);
  assert.equal((await back.list()).length, 3);
  assert.equal((await older.app.query("SELECT FROM sync_era")).rowCount, 1);
  assert.deepEqual(await back.look(latest.id), RESTORED);
  await back.undo((await back.run("ID,Name\nL6,Fresh Yard\n")).id);
});

test("an import of several files comes back whole, with the location its undo kept", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-sources-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const api = await importsAt(source.app, site);
  const file = (kind: ImportKind, csv: string, columns: (string | null)[]) => ({
    file_name: `${kind}s.csv`,
    file: Buffer.from(csv).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [{ kind, columns, identify: 0 }],
      },
    ],
  });
  const set = {
    files: [
      file("location", "ID,Name\nL1,Kiln Hall\nL2,Coil Bay\n", [null, "name"]),
      file("asset", "ID,Name,Location\nA1,Press,Coil Bay\nA2,Fan,Kiln Hall\n", [
        null,
        "name",
        "location",
      ]),
    ],
  };
  const made = await api.send(set);
  const press = made.outcomes.find((o) => o.name === "Press")?.record_id;
  await api.call(`/api/assets/${press}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  const undone = await api.undo(made.id);
  assert.deepEqual(undone.kept.map((k) => k.reason).sort(), [
    "linked",
    "retired",
  ]);
  const zip = await exported(source.app, admin, join(dir, "sources.zip"));
  const h = await load(t, zip, admin);
  const stored = async (pool: typeof h.app) =>
    (
      await pool.query(
        `SELECT b.sources, r.kind, r.origins, l.name, l.undone_at, l.deleted_at
         FROM import_batch b JOIN import_batch_row r ON r.batch_id=b.id
         LEFT JOIN location l ON l.id=r.record_id ORDER BY r.position`,
      )
    ).rows;
  const before = await stored(source.app);
  assert.equal(before.filter((r) => r.undone_at && !r.deleted_at).length, 1);
  assert.deepEqual(await stored(h.app), before);
  const restored = await importsAt(h.app, site, password);
  assert.deepEqual(await restored.report(made.id), undone);
  // The guard 0171 replaced is back on: nothing new goes under the kept place.
  const bay = before.find((r) => r.name === "Coil Bay" && r.undone_at);
  assert.ok(bay);
  await assert.rejects(
    withActor(h.app, admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        name: "Late",
        location_id: made.outcomes.find((o) => o.name === "Coil Bay")
          ?.record_id,
      }),
    ),
    { code: "P0001" },
  );
  assert.ok((await restored.run("ID,Name\nL1,Coil Bay\n")).counts.new === 1);
});

test("queued work, late review and replay across two restores", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-late-"));
  const device = randomUUID();
  let clock = Date.now();
  const now = () => clock;
  let h = await database(t);
  const { admin, site } = await startImports(h.app);
  let phone = await importsAt(h.app, site, undefined, device, now);
  const live = await phone.run(
    "ID,Name\nLive,East Yard\nOther,Tool Shed\nThird,Old Room\n",
  );
  const removed = await phone.run("ID,Name\nGone,West Yard\n");
  const active = live.outcomes[0]?.record_id;
  const gone = removed.outcomes[0]?.record_id;
  const other = live.outcomes[1]?.record_id;
  const third = live.outcomes[2]?.record_id;
  assert.ok(active && gone && other && third);
  const install = async () =>
    (await h.app.query("SELECT id FROM sync_epoch")).rows[0].id;
  let current = await install();
  const edit = (record_id: string, name: string, late = false) => ({
    queued_install: current,
    change_id: randomUUID(),
    site_id: site,
    table: "location",
    op: "update",
    record_id,
    fields: { name },
    base: { name: 1 },
    made_at: new Date().toISOString(),
    ...(late ? { access: 7 } : {}),
  });
  async function push(change: object) {
    const { receipts } = (await phone.call("/api/sync/push", {
      changes: [change],
    })) as PushResponse;
    const r = receipts[0];
    assert.ok(r);
    return r;
  }
  async function review(id: string, name: string) {
    const r = await push(edit(id, name, true));
    assert.equal(r.outcome, "late", JSON.stringify(r));
    return r.review_id;
  }
  const decision = async (record_id: string, id: string, accept: boolean) =>
    push({
      ...edit(id, ""),
      table: "sync_conflict",
      op: "command",
      record_id,
      base: {},
      fields: accept
        ? {
            kind: "accept",
            seen: (
              await h.app.query("SELECT version FROM location WHERE id=$1", [
                id,
              ])
            ).rows[0].version,
          }
        : { kind: "reject", reason: "Import removed" },
    });
  const row = async (id: string) =>
    (
      await h.app.query(
        "SELECT name,version,deleted_at FROM location WHERE id=$1",
        [id],
      )
    ).rows[0];
  const sent = edit(other, "Green Shed");
  const receipt = await push(sent);
  assert.equal(receipt.outcome, "applied");
  for (const round of [1, 2]) {
    const lateGone = await review(gone, `Removed ${round}`);
    const lateLive = await review(active, `Accepted ${round}`);
    if (round === 1) await phone.undo(removed.id);
    const queued = edit(gone, `Phone ${round}`);
    const pending = edit(third, `Blue Room ${round}`);
    pending.base.name = (await row(third)).version;
    const before = await row(gone);
    const pull = (await phone.call("/api/sync/pull", {
      cursors: {},
    })) as PullResponse;
    const cursor = pull.pages.find((p) => p.site_id === site)?.cursor;
    assert.ok(cursor);
    const zip = await exported(h.app, admin, join(dir, `${round}.zip`));
    h = await load(t, zip, admin);
    phone = await importsAt(h.app, site, password, device, now);
    current = await install();
    assert.deepEqual(
      await phone.call("/api/sync/pull", { cursors: { [site]: cursor } }, 400),
      { error: "cursor_refused", sites: [site] },
    );
    const direct = await push({
      ...edit(live.id, ""),
      table: "import_batch",
      fields: { undone_at: new Date().toISOString() },
      base: {},
    });
    assert.equal(
      direct.outcome === "refused" ? direct.reason : direct.outcome,
      "unknown_table",
    );
    assert.deepEqual(await push(sent), { ...receipt, replayed: true });
    assert.equal((await row(other)).version, 2);
    const answer = await push(pending);
    assert.equal(answer.outcome, "conflict");
    assert.equal(answer.conflicts.length, 1);
    assert.deepEqual(await push(pending), { ...answer, replayed: true });
    assert.equal((await row(third)).name, "Old Room");
    const conflict = await push(queued);
    assert.equal(conflict.outcome, "conflict");
    assert.equal(conflict.conflicts.length, 1);
    assert.deepEqual(await push(queued), { ...conflict, replayed: true });
    const denied = await decision(lateGone, gone, true);
    assert.equal(
      denied.outcome === "refused" ? denied.reason : denied.outcome,
      "unknown_record",
    );
    assert.equal((await decision(lateGone, gone, false)).outcome, "applied");
    assert.equal((await decision(lateLive, active, true)).outcome, "applied");
    clock += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await phone.api.sync.finalizeDue(), 2);
    assert.deepEqual(await row(gone), before);
    assert.equal((await row(active)).name, `Accepted ${round}`);
    assert.deepEqual(await phone.look(live.id), RESTORED);
    const fresh = await phone.run(`ID,Name\nF${round},Loading Dock ${round}\n`);
    const dock = fresh.outcomes[0]?.record_id;
    assert.ok(dock);
    const waiting = await review(dock, "Dock");
    await phone.undo(fresh.id);
    const refused = await decision(waiting, dock, true);
    assert.equal(
      refused.outcome === "refused" ? refused.reason : refused.outcome,
      "unknown_record",
    );
    assert.equal((await decision(waiting, dock, false)).outcome, "applied");
    clock += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await phone.api.sync.finalizeDue(), 1);
    assert.deepEqual(await phone.look(live.id), RESTORED);
  }
});

test("a mixed import keeps what it recorded and what its undo hid across two restores", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-mixed-"));
  const source = await database(t);
  const { admin, site } = await startImports(source.app);
  const from = await importsAt(source.app, site);
  const csv = (name: string, text: string, kind: "location" | "asset") => ({
    file_name: name,
    file: Buffer.from(text).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [
          {
            kind,
            identify: 0,
            columns:
              kind === "asset"
                ? [null, "name", "location", "parent"]
                : [null, "name", "parent"],
          },
        ],
      },
    ],
  });
  const book = {
    file_name: "plant-review.xlsx",
    file: await readFile(
      new URL("./import-fixtures/plant-review.xlsx", import.meta.url),
      "base64",
    ),
    sources: [
      {
        sheet: "Mixed",
        header_row: 1,
        split: {
          column: 0,
          choices: [
            { value: "Location", kind: "location" },
            { value: "Asset", kind: "asset" },
            { value: "Meter", kind: "left_out" },
            { value: "PM", kind: "left_out" },
          ],
        },
        mappings: ["location", "asset"].map((kind) => ({
          kind,
          identify: 1,
          columns: [null, "name", null, null, null],
        })),
        placements: [
          { row: 3, target: { source: "plant-review.xlsx › Mixed", row: 2 } },
        ],
      },
    ],
  };
  const set = {
    files: [
      csv(
        "halls.csv",
        "ID,Name,Parent\nL1,Kiln Hall,\nL2,Coil Bay,Kiln Hall\n",
        "location",
      ),
      csv(
        "pumps.csv",
        "ID,Name,Location,Parent\nA1,Coil press,Coil Bay,\nA2,Coil pump,Coil Bay,Coil press\nA3,Quench fan,Kiln Hall,\n",
        "asset",
      ),
      book,
    ],
  };
  const pair = (hall: string, fan: string) => ({
    files: [
      csv("yard.csv", `ID,Name,Parent\n${hall},${hall},\n`, "location"),
      csv(
        "fans.csv",
        `ID,Name,Location,Parent\n${fan},${fan},${hall},\n`,
        "asset",
      ),
    ],
  });
  const first = await from.send(set);
  const made = (name: string) => {
    const id = first.outcomes.find((o) => o.name === name)?.record_id;
    assert.ok(id, name);
    return id;
  };
  await from.call(`/api/assets/${made("Coil pump")}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  const undone = await from.undo(first.id);
  assert.deepEqual(
    undone.kept.map((k) => [k.name, k.reason, k.location]).sort(),
    [
      ["Coil Bay", "linked", undefined],
      ["Coil press", "linked", "Coil Bay"],
      ["Coil pump", "retired", "Coil Bay"],
      ["Kiln Hall", "linked", undefined],
    ],
  );
  assert.deepEqual(undone.counts, {
    new: 7,
    refreshed: 0,
    no_change: 0,
    skipped: 0,
    left_out: 2,
    error: 0,
  });
  const live = await from.send(pair("East Yard", "East fan"));
  const stale = await from.ready(live.id);
  const reports = [await from.report(first.id), await from.report(live.id)];
  const places = (rows: PullResponse) =>
    rows.pages
      .flatMap((p) => p.rows)
      .filter((r) => r.table === "location")
      .map(({ row }) => [row.id, row.deleted_at, row.undone_at])
      .sort();
  type On = typeof from;
  // The undone workbook has no live source suggestion. Confirm the two
  // CSV lists using the live batch, and read the workbook separately.
  const again = {
    files: set.files.map((file) => ({
      ...file,
      sources: file.sources.map((source) => ({
        ...source,
        ...(file === book
          ? { continues: null, system: "workbook" }
          : {
              continues: live.id,
              continues_file:
                file.file_name === "halls.csv" ? "yard.csv" : "fans.csv",
            }),
      })),
    })),
  };
  const looks = async (on: On) => ({
    lists: await Promise.all(
      ["locations", "assets"].map(async (kind) =>
        Object.values(
          objectOf(await on.call(`/api/sites/${site}/${kind}`)),
        ).flatMap((v) => (Array.isArray(v) ? v.map((r) => r.name) : [])),
      ),
    ),
    pulled: places(
      (await on.call("/api/sync/pull", { cursors: {} })) as PullResponse,
    ),
    again: (await on.preview(again)).outcomes.map((o) => [
      o.name,
      o.result,
      o.reason?.code,
      o.reason?.code === "refreshed" && o.reason.revived,
    ]),
  });
  const seen = await looks(from);
  assert.equal(seen.again.filter(([, , , revived]) => revived).length, 4);
  const tables = [
    "asset",
    "location",
    "import_batch",
    "import_batch_row",
    "import_batch_kept",
    "import_batch_refresh",
    "import_batch_missing",
    "import_proposal_set",
    "import_proposal_decision",
  ];
  const stored = async (h: Db) =>
    (
      await h.app.query(
        `SELECT ${tables.map((name) => `(SELECT jsonb_agg(r ORDER BY r::text) FROM ${name} r) AS ${name}`).join()}`,
      )
    ).rows[0];
  // What the AI proposed for the first import, and what became of it (#1486).
  await withActor(source.app, admin, async ({ client }) => {
    const { rows } = await client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, types, request_digest, profile_id, profile_label, sent_digest)
       VALUES (gen_random_uuid(), $1, '[]', '[{"contains":"pump","starter":"02","reason":"It fits."}]',
         repeat('a', 64), 'plant-model', 'Plant model server', repeat('b', 64)) RETURNING id`,
      [site],
    );
    await client.query(
      `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target, about, proposed, used, decision, row_count)
       VALUES ($1, $2, $3, 'f1s1', 'kinds', '["location"]', '["location"]', 'accepted', 2)`,
      [site, rows[0].id, first.id],
    );
  });
  const decided = async (h: Db) =>
    (
      await h.app.query(
        "SELECT * FROM audit_entry WHERE table_name = 'import_proposal_decision'",
      )
    ).rows;
  const audited = await decided(source);
  assert.equal(audited.length, 1);

  let h = source;
  let old = [first, live];
  let known = reports;
  let digest = stale;
  let view = seen;
  for (const round of [1, 2]) {
    const before = await stored(h);
    const zip = await exported(h.app, admin, join(dir, `${round}.zip`));
    h = await load(t, zip, admin);
    assert.deepEqual(await stored(h), before);
    assert.deepEqual(await decided(h), audited);
    const on = await importsAt(h.app, site, password);
    assert.deepEqual(await looks(on), view);
    for (const [i, batch] of old.entries()) {
      const report = await on.report(batch.id);
      assert.deepEqual(report, {
        ...known[i],
        ...(!report.undone && { before_restore: true }),
        undo_first: null,
      });
      if (report.undone) {
        assert.deepEqual(await on.look(batch.id), { state: "undone" });
        continue;
      }
      assert.deepEqual(await on.look(batch.id), RESTORED);
      assert.deepEqual(await on.post(batch.id, digest, 409), {
        error: "undo_changed",
        undo: RESTORED,
      });
    }
    const hall = made("Coil Bay");
    for (const [name, values, refusal] of [
      ["asset", { location_id: hall, name: "Fan" }, /asset_location_missing/],
      ["location", { parent_id: hall, name: "Pit" }, /location_parent_missing/],
      [
        "document",
        { location_id: hall, title: "Manual" },
        /document_owner_missing/,
      ],
    ] as const)
      await assert.rejects(
        withActor(h.app, admin, (tx) =>
          createRecord(tx, name, { site_id: site, ...values }),
        ),
        refusal,
      );
    assert.deepEqual(await stored(h), before);

    const fresh = await on.send(pair(`Yard ${round}`, `Fan ${round}`));
    const next = await on.send(pair(`Shed ${round}`, `Pump ${round}`));
    assert.deepEqual((await on.report(fresh.id)).undo_first, {
      id: next.id,
      number: next.number,
    });
    assert.equal((await on.report(live.id)).undo_first, null);
    assert.deepEqual(await on.look(live.id), RESTORED);
    const plan = await on.look(next.id);
    assert.ok(plan.state === "ready");
    assert.deepEqual(plan.by_kind, {
      asset: 1,
      location: 1,
      part: 0,
      person: 0,
      work_order: 0,
      kept_locations: 0,
    });
    assert.ok((await on.undo(next.id)).undone);
    digest = await on.ready(fresh.id);
    old = [first, live, fresh, next];
    known = await Promise.all(old.map((b) => on.report(b.id)));
    view = await looks(on);
  }
});

test("a restored refresh keeps its earlier values, missing rows and source", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-restored-refresh-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const from = await importsAt(source.app, site);
  await from.run("ID,Name\nL1,Mill Hall\nL2,North Yard\n");
  const batch = await from.run("ID,Name\nL1,West Hall\n");
  assert.equal(batch.counts.refreshed, 1);
  assert.deepEqual(
    batch.missing.map((row) => row.source_id),
    ["L2"],
  );
  const stored = async (h: Db) =>
    (
      await h.app.query(
        `
    SELECT b.continues, to_jsonb(f) AS refresh, to_jsonb(m) AS missing
    FROM import_batch b JOIN import_batch_refresh f ON f.batch_id=b.id
    JOIN import_batch_missing m ON m.batch_id=b.id WHERE b.id=$1`,
        [batch.id],
      )
    ).rows;
  const before = await stored(source);
  assert.equal(before.length, 1);
  assert.deepEqual(before[0].refresh.before, { name: "Mill Hall" });
  const back = await load(
    t,
    await exported(source.app, admin, join(dir, "refresh.zip")),
    admin,
  );
  assert.deepEqual(await stored(back), before);
  const on = await importsAt(back.app, site, password);
  assert.deepEqual(await on.report(batch.id), {
    ...(await from.report(batch.id)),
    before_restore: true,
  });
  assert.deepEqual(await on.look(batch.id), RESTORED);
});

test("an ordinary full restore keeps import documents and only allows Undo on the new refresh", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-restored-import-files-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const from = await importsAt(source.app, site);
  const body = (name: string, filename: string) => ({
    files: [
      {
        file_name: "locations.csv",
        file: Buffer.from(`ID,Name,Files\nL1,${name},${filename}\n`).toString(
          "base64",
        ),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "location",
                columns: [null, "name", "attachments"],
                identify: 0,
              },
            ],
          },
        ],
      },
    ],
  });
  const first = await from.send({
    ...body("Mill Hall", "manual.txt"),
    attachments: await from.stageAttachment("manual.txt", "Manual"),
  });
  const before = await from.ready(first.id);
  await from.stageAttachment("unused.txt", "Still staging");
  const back = await load(
    t,
    await exported(source.app, admin, join(dir, "attachments.zip")),
    admin,
  );
  const on = await importsAt(back.app, site, password);
  assert.deepEqual(await on.report(first.id), {
    ...(await from.report(first.id)),
    before_restore: true,
  });
  assert.deepEqual(await on.look(first.id), RESTORED);
  assert.deepEqual(await on.post(first.id, before, 409), {
    error: "undo_changed",
    undo: RESTORED,
  });

  const files = async () =>
    (
      await back.app.query(
        `SELECT v.file_name, d.archived_at IS NOT NULL AS archived,
                convert_from(p.data, 'UTF8') AS content
         FROM document d JOIN document_version v ON v.document_id=d.id
         JOIN document_part p ON p.version_id=v.id
         WHERE d.site_id=$1 ORDER BY v.file_name`,
        [site],
      )
    ).rows;
  const manual = {
    file_name: "manual.txt",
    archived: false,
    content: "Manual",
  };
  assert.deepEqual(await files(), [manual]);

  const refresh = await on.send({
    ...body("West Hall", "notes.txt"),
    attachments: await on.stageAttachment("notes.txt", "Notes"),
  });
  assert.equal(refresh.counts.refreshed, 1);
  const plan = await on.look(refresh.id);
  assert.ok(plan.state === "ready");
  assert.equal(plan.attachments, 1);
  const notes = { file_name: "notes.txt", archived: false, content: "Notes" };
  assert.deepEqual(await files(), [manual, notes]);
  await on.undo(refresh.id);
  assert.deepEqual(await files(), [manual, { ...notes, archived: true }]);
  assert.deepEqual(await on.look(first.id), RESTORED);
});

async function proposalSite(t: TestContext, kinds: string[]) {
  const sent: string[] = [];
  const ai = {
    config: parseAiConfig(
      {
        local_servers: [
          {
            id: "plant-model",
            label: "Plant model server",
            base_url: "http://127.0.0.1:9",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
    ),
    fetch: (async (_url, init) => {
      if (init?.method !== "POST") return new Response();
      sent.push(String(init.body));
      return Response.json({
        proposals: kinds.map((kind, at) => ({
          target: `f${at + 1}s1`,
          values: [kind],
          reason: "Its headings fit.",
        })),
      });
    }) as typeof fetch,
  };
  const switchOn = async (h: Db, person: string, at: string) => {
    const settings = createAiService({ pool: h.app, ...ai });
    const view = await settings.view(person, at);
    assert.ok("version" in view, JSON.stringify(view));
    const on = await settings.setProvider(person, at, true, {
      version: view.version,
      mode: "local",
      profile_id: "plant-model",
    });
    assert.ok(!("error" in on), JSON.stringify(on));
    await settings.setFeature(person, at, "import_matching", true);
  };
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  await switchOn(source, admin, site);
  const disclosure = await disclosureAt(source.app, ai.config, admin, site);
  const ask = async (
    api: Awaited<ReturnType<typeof importsAt>>,
    id: string,
    about: Awaited<ReturnType<typeof asked>>[],
  ) =>
    objectOf(
      await api.call(`/api/sites/${site}/imports/proposals`, {
        id,
        disclosure,
        sends: saidToSend("import_matching"),
        files: about,
      }),
    );
  const from = await importsAt(
    source.app,
    site,
    undefined,
    undefined,
    undefined,
    ai,
  );
  return { sent, source, site, admin, switchOn, ask, from, ai };
}

test("restored answers audit only visible proposals and replay the current split without resending (#1486)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-kept-"));
  const { sent, source, site, admin, switchOn, ask, from, ai } =
    await proposalSite(t, ["location", "asset", "asset"]);
  const mixed = csv(
    "mixed.csv",
    "Group,Type,Name,Unit\r\nNorth,Location,Bay 7,\r\nSouth,Part,Coil seal,each\r\n",
  );
  const mixedFiles = [await asked(mixed)];
  const whole = await ask(from, randomUUID(), mixedFiles);
  assert.equal(whole.outcome, "proposals", JSON.stringify(whole));
  const divided = randomUUID();
  await withActor(source.app, admin, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
       SELECT $2, site_id, jsonb_set(jsonb_set(files, '{0,sheets,0,kinds,values}', '["location", "unknown"]'),
           '{0,sheets,0,split}', $3::jsonb),
         request_digest, profile_id, profile_label, sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [
        whole.id,
        divided,
        JSON.stringify({
          column: "f1s1c1",
          choices: [
            { value: "location", kind: "location" },
            { value: "unknown", kind: "unknown" },
          ],
        }),
      ],
    ),
  );
  // Two copies of one file, and a sheet with a proposal under a heading this Hum masks.
  const mill = csv(
    "mill.csv",
    "Name,Zorbal tally,Unit\r\nBay 8,4,\r\nBay 9,6,\r\n",
  );
  const copies = [
    { ...mixed, file_name: "north.csv" },
    { ...mixed, file_name: "south.csv" },
    mill,
  ];
  const copyFiles = await Promise.all(copies.map((copy) => asked(copy)));
  const twice = await ask(from, randomUUID(), copyFiles);
  assert.equal(twice.outcome, "proposals", JSON.stringify(twice));
  const masked = randomUUID();
  await withActor(source.app, admin, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
       SELECT $2, site_id, jsonb_set(files, '{2,sheets,0,columns,0}', $3::jsonb),
         request_digest, profile_id, profile_label, sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [
        twice.id,
        masked,
        JSON.stringify({
          id: "f3s1c2",
          heading: "zorbal tally",
          fields: {
            values: ["part.quantity"],
            reason: "It counts.",
            formal: true,
          },
        }),
      ],
    ),
  );
  const asks = sent.length;
  assert.equal(asks, 2);
  const zip = await exported(source.app, admin, join(dir, "kept.zip"));
  const h = await load(t, zip, admin);
  const row = async (pool: Db["app"]) =>
    (
      await pool.query("SELECT * FROM import_proposal_set WHERE id = $1", [
        divided,
      ])
    ).rows;
  assert.deepEqual(await row(h.app), await row(source.app));
  await switchOn(h, admin, site);
  const back = await importsAt(h.app, site, password, undefined, undefined, ai);
  const decisions = async () =>
    parseAuditPage(await back.call(`/api/sites/${site}/audit`))
      .entries.filter(({ action }) => action.startsWith("Import proposal"))
      .map(({ action, fields: [kinds] }) => `${action}: ${kinds?.after}`)
      .sort();

  const split = {
    column: 1,
    choices: [
      { value: "Location", kind: "location" },
      { value: "Part", kind: "part" },
    ],
  };
  const parted = await ask(back, divided, mixedFiles);
  assert.deepEqual(parted, await ask(from, divided, mixedFiles));
  const [shown] = parted.files as { sheets: { split: object }[] }[];
  assert.deepEqual(shown?.sheets[0]?.split, {
    group: "needs_a_look",
    ...split,
    blank: 0,
    reason: "kind_words",
  });
  await back.send(
    {
      files: [
        {
          ...mixed,
          sources: [
            {
              sheet: null,
              header_row: 1,
              split,
              mappings: [
                {
                  kind: "location",
                  columns: [null, null, "name", null],
                  identify: null,
                },
                {
                  kind: "part",
                  columns: [null, null, "name", "stock_unit"],
                  identify: null,
                },
              ],
            },
          ],
        },
      ],
    },
    { proposals: divided },
  );
  assert.deepEqual(await decisions(), [
    "Import proposal accepted · Row split: File 1, sheet 1, column 2 · location: Locations · part: Parts",
  ]);

  const copied = await ask(back, masked, copyFiles);
  assert.deepEqual(copied, await ask(from, masked, copyFiles));
  const [, , shownMill] = copied.files as {
    sheets: { columns: { proposal: unknown; manual: unknown }[] }[];
  }[];
  assert.deepEqual(
    [
      shownMill?.sheets[0]?.columns[1]?.proposal,
      shownMill?.sheets[0]?.columns[1]?.manual,
    ],
    [null, "unreadable"],
  );
  const before = await decisions();
  const recorded = async (files: object[]) => {
    const { id } = await back.send({ files }, { proposals: masked });
    const { rows } = await h.app.query(
      `SELECT target, about, decision FROM import_proposal_decision
       WHERE batch_id = $1 ORDER BY sync_seq`,
      [id],
    );
    return rows.map((row) => [row.target, row.about, row.decision]);
  };
  const places = (upload: object, name: number) => ({
    ...upload,
    sources: [
      {
        sheet: null,
        header_row: 1,
        continues: null,
        mappings: [
          {
            kind: "location",
            columns: Array.from({ length: name ? 4 : 3 }, (_, at) =>
              at === name ? "name" : null,
            ),
            identify: name,
          },
        ],
      },
    ],
  });
  // Nothing says which copy came in, so only the third file has an outcome.
  assert.deepEqual(await recorded([places(copies[1] ?? {}, 2)]), [
    ["f3s1", "kinds", "rejected"],
  ]);
  assert.deepEqual(await recorded([places(mill, 0)]), [
    ["f1s1", "kinds", "rejected"],
    ["f2s1", "kinds", "rejected"],
    ["f3s1", "kinds", "edited"],
  ]);
  assert.equal((await decisions()).length, before.length + 4);
  assert.equal(sent.length, asks);
});

const STEPS = "  1. Isolate Ω\r\n\t2. 锁定  ";
const CHECKS = "\u00a0- Guard shut\t\r";
const planFile = {
  files: [
    {
      file_name: "locations.csv",
      file: Buffer.from("ID,Name\nB1,Press Bay\n").toString("base64"),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [
            { kind: "location", columns: [null, "name"], identify: 0 },
          ],
        },
      ],
    },
    {
      file_name: "assets.csv",
      file: Buffer.from("ID,Name,Location\nA1,Press,B1\n").toString("base64"),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [
            {
              kind: "asset",
              columns: [null, "name", "location"],
              identify: 0,
            },
          ],
        },
      ],
    },
    {
      file_name: "plans.csv",
      file: Buffer.from(
        `ID,Title,Asset,Every,Steps,Checks\r\nP1,Check guards,A1,7,"${STEPS}","${CHECKS}"\r\n`,
      ).toString("base64"),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [
            {
              kind: "pm",
              columns: [
                null,
                "title",
                "asset",
                "interval_days",
                "steps",
                "checklist",
              ],
              identify: 0,
            },
          ],
        },
      ],
    },
  ],
};
const planIn = (report: { outcomes: ImportReport["outcomes"] }) => {
  const id = report.outcomes.find((o) => o.kind === "pm")?.record_id;
  assert.ok(id);
  return id;
};
const textsOf = async (pool: Db["app"], pm: string) =>
  (
    await pool.query<{ id: string; digest: string; data: string }>(
      `SELECT v.id, v.digest, convert_from(p.data, 'UTF8') AS data
       FROM document d JOIN document_version v ON v.document_id = d.id
       JOIN document_part p ON p.version_id = v.id
       WHERE d.pm_id = $1 ORDER BY data DESC`,
      [pm],
    )
  ).rows;

test("an imported PM comes back off with its exact safety texts, and still needs every approval (#1484)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-plans-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const api = await importsAt(source.app, site);
  const made = await api.send(planFile);
  const pm = planIn(made);
  const texts = await textsOf(source.app, pm);
  assert.deepEqual(texts.map((x) => x.data).sort(), [CHECKS, STEPS].sort());
  const [first, second] = texts;
  assert.ok(first && second);
  await api.call(`/api/document-versions/${first.id}/approve`, {
    digest: first.digest,
  });

  const h = await load(
    t,
    await exported(source.app, admin, join(dir, "plans.zip")),
    admin,
  );
  const back = await importsAt(h.app, site, password);
  assert.deepEqual(await textsOf(h.app, pm), texts);
  assert.deepEqual(await back.look(made.id), RESTORED);
  const on = `/api/sites/${site}/pms/${pm}/switch-on`;
  assert.deepEqual(await back.call(on, {}, 409), {
    error: "pm_procedures_unapproved",
  });
  await back.call(`/api/document-versions/${second.id}/approve`, {
    digest: second.digest,
  });
  await back.call(on, {});
  await runPmSweep(h.app, new Date(Date.now() + 8 * 86_400_000));
  const issued = async (pool: Db["app"]) =>
    (
      await pool.query(
        `SELECT v.copied_from_id AS id, v.digest FROM work_order w
         JOIN document d ON d.work_order_id = w.id
         JOIN document_version v ON v.id = d.issued_version_id
         WHERE w.pm_id = $1`,
        [pm],
      )
    ).rows
      .map((r) => `${r.id} ${r.digest}`)
      .sort();
  const carried = texts.map((x) => `${x.id} ${x.digest}`).sort();
  assert.deepEqual(await issued(h.app), carried);

  // A PM that is on, with its issued order, comes back so a second time.
  const again = await load(
    t,
    await exported(h.app, admin, join(dir, "again.zip")),
    admin,
  );
  assert.deepEqual(await issued(again.app), carried);
  const { rows } = await again.app.query(
    `SELECT switched_off,
       (SELECT array_agg(state) FROM hum_pm_import_procedures(id)) AS texts
     FROM pm WHERE id = $1`,
    [pm],
  );
  assert.deepEqual(rows, [
    { switched_off: false, texts: ["approved", "approved"] },
  ]);
});

test("an export from before PM imports restores, and takes one afterwards (#1484)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-before-plans-"));
  const older = await mkdtemp(join(tmpdir(), "hum-migrations-"));
  const added = [
    "0191_imported_pm_procedures.sql",
    "0214_import_meters_and_pms.sql",
    "0225_imported_pm_replacements.sql",
  ];
  for (const name of migrationFiles())
    if (!added.includes(name))
      await copyFile(join(migrationsDir, name), join(older, name));
  const source = await restoreDatabase(older);
  t.after(() => source.close());
  const { site, admin } = await startImports(source.app);
  await (await importsAt(source.app, site)).run("ID,Name\nL1,Mill Hall\n");
  const zip = await exported(source.app, admin, join(dir, "older.zip"));
  const h = await load(t, zip, admin);
  const api = await importsAt(h.app, site, password);
  const made = await api.send(planFile);
  const pm = planIn(made);
  assert.equal((await textsOf(h.app, pm)).length, 2);
  await api.undo(made.id);
  assert.equal(
    (
      await h.app.query("SELECT FROM pm WHERE id = $1 AND deleted_at IS NULL", [
        pm,
      ])
    ).rowCount,
    0,
  );
});

test("an export with import proposals and an unapproved PM keeps both, and one from before proposals still holds its PM (#1484, #1486)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-both-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const api = await importsAt(source.app, site);
  const made = await api.send(planFile);
  const pm = planIn(made);
  const texts = await textsOf(source.app, pm);
  assert.equal(texts.length, 2);
  // Taken now, it holds no proposal, as every package from before 0230.
  const now = join(dir, "now.zip");
  await exported(source.app, admin, now);
  const path = await editArchive(await readArchive(now), dir, (m, files) => {
    before0230(m, files);
    before0257(m, files);
    omitEmpty(m, files, "pm_coverage_exception");
    omitEmpty(m, files, "temporary_fix_record");
    m.hum.migrations = m.hum.migrations.filter((name) => name < "0230_");
  });
  const older = await checkRestore(path, server, limits);
  assert.ok(older.ok);
  assert.deepEqual([...older.missingTables].sort(), [
    "checklist_finding_response",
    ...FIXED_READING_TABLES,
    "import_proposal_decision",
    "import_proposal_set",
    ...[...MACHINE_TABLES].sort(),
    "pm_coverage_exception",
    "site_stop_reasons",
    "stop_answer",
    "stop_observation",
    "temporary_fix_record",
    "work_order_part_fill",
  ]);

  await withActor(source.app, admin, async ({ client }) => {
    const { rows } = await client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, types, request_digest, profile_id, profile_label, sent_digest)
       VALUES (gen_random_uuid(), $1, '[]', '[{"contains":"pump","starter":"02","reason":"It fits."}]', repeat('a', 64), 'plant-model', 'Plant model server', repeat('b', 64)) RETURNING id`,
      [site],
    );
    await client.query(
      `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target, about, proposed, used, decision, row_count)
       VALUES ($1, $2, $3, 'f3s1', 'kinds', '["asset"]', '["pm"]', 'edited', 1)`,
      [site, rows[0].id, made.id],
    );
    await client.query(
      `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target, about, heading, proposed, used, decision, row_count)
       VALUES ($1, $2, $3, 'f3s1c4v1', 'value', 'Every', '{"value":"weekly","means":["pm.interval_days:7"]}', NULL, 'rejected', 1),
         ($1, $2, $3, 'f2s1:pump', 'type', NULL, '{"contains":"pump","type":"02"}', '{"contains":"other","type":"02"}', 'edited', 1),
         ($1, $2, $3, 'f2s1', 'parents', 'ID', '{"column":"f2s1c1"}', '{"column":"f2s1c1"}', 'accepted', 1)`,
      [site, rows[0].id, made.id],
    );
  });
  const decided = async (h: Db) => [
    ...(await h.app.query("SELECT * FROM import_proposal_set")).rows,
    ...(await h.app.query("SELECT * FROM import_proposal_decision ORDER BY id"))
      .rows,
  ];
  const kept = await decided(source);
  assert.equal(kept.length, 5);
  const both = join(dir, "both.zip");
  const newer = await exported(source.app, admin, both);
  // As a Hum from before 0234 packed it: a set with no asset types.
  const path0230 = await editArchive(
    await readArchive(both),
    await mkdtemp(join(tmpdir(), "hum-before-types-")),
    (m, files) => {
      // Neither the types nor any decision about one were there yet.
      const rewrite = (table: string, keep: (row: Row) => Row | null) => {
        const record = m.records[table] ?? assert.fail();
        const lines = new TextDecoder()
          .decode(files.get(record.path))
          .split("\n")
          .filter(Boolean)
          .flatMap((line) => keep(JSON.parse(line)) ?? []);
        record.count = lines.length;
        replace(
          m,
          files,
          record.path,
          lines.map((row) => `${JSON.stringify(row)}\n`).join(""),
        );
      };
      rewrite("import_proposal_set", ({ types: _, ...row }) => row);
      rewrite("import_proposal_decision", (row) =>
        row.about === "kinds" ? row : null,
      );
      m.hum.migrations = m.hum.migrations.filter((name) => name !== TYPES);
    },
  );
  const without = await checkRestore(path0230, server, limits);
  assert.ok(without.ok);

  for (const [zip, decisions] of [
    [older, []],
    [newer, kept],
    [
      without,
      kept.flatMap((row) =>
        "types" in row
          ? { ...row, types: [] }
          : row.about === "kinds"
            ? row
            : [],
      ),
    ],
  ] as const) {
    const h = await load(t, zip, admin);
    assert.deepEqual(await decided(h), decisions);
    assert.deepEqual(await textsOf(h.app, pm), texts);
    const back = await importsAt(h.app, site, password);
    const on = `/api/sites/${site}/pms/${pm}/switch-on`;
    for (const { id, digest } of texts) {
      assert.deepEqual(await back.call(on, {}, 409), {
        error: "pm_procedures_unapproved",
      });
      await back.call(`/api/document-versions/${id}/approve`, { digest });
    }
    await back.call(on, {});
  }
});

test("a restored answer naming PMs is neither shown nor recorded as a decision, and is not asked for again (#1484, #1486)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-kept-"));
  const sent: string[] = [];
  const ai = {
    config: parseAiConfig(
      {
        local_servers: [
          {
            id: "plant-model",
            label: "Plant model server",
            base_url: "http://127.0.0.1:9",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
    ),
    fetch: (async (_url, init) => {
      if (init?.method !== "POST") return new Response();
      sent.push(String(init.body));
      return Response.json({
        proposals: ["location", "asset", "asset"].map((kind, at) => ({
          target: `f${at + 1}s1`,
          values: [kind],
          reason: "Its headings fit.",
        })),
      });
    }) as typeof fetch,
  };
  const switchOn = async (h: Db, person: string, at: string) => {
    const settings = createAiService({ pool: h.app, ...ai });
    const view = await settings.view(person, at);
    assert.ok("version" in view, JSON.stringify(view));
    const on = await settings.setProvider(person, at, true, {
      version: view.version,
      mode: "local",
      profile_id: "plant-model",
    });
    assert.ok(!("error" in on), JSON.stringify(on));
    await settings.setFeature(person, at, "import_matching", true);
  };
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  await switchOn(source, admin, site);
  const disclosure = await disclosureAt(source.app, ai.config, admin, site);
  const files = await Promise.all(
    planFile.files.map(({ file, file_name }) => asked({ file, file_name })),
  );
  const ask = async (
    api: Awaited<ReturnType<typeof importsAt>>,
    id: string,
    about = files,
  ) =>
    objectOf(
      await api.call(`/api/sites/${site}/imports/proposals`, {
        id,
        disclosure,
        sends: saidToSend("import_matching"),
        files: about,
      }),
    );
  const from = await importsAt(
    source.app,
    site,
    undefined,
    undefined,
    undefined,
    ai,
  );
  const first = await ask(from, randomUUID());
  assert.equal(first.outcome, "proposals", JSON.stringify(first));
  assert.equal(sent.length, 1);
  // As another Hum might have stored the same answer.
  const kept = randomUUID();
  await withActor(source.app, admin, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
       SELECT $2, site_id, jsonb_set(files, '{2,sheets,0,kinds,values}', '["pm"]'),
         request_digest, profile_id, profile_label, sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [first.id, kept],
    ),
  );
  // One whose split names a PM, in a column that no longer tells the kinds apart.
  const mixed = csv(
    "mixed.csv",
    "Group,Type,Name,Unit\r\nNorth,Location,Bay 7,\r\nSouth,Part,Coil seal,each\r\n",
  );
  const mixedFiles = [await asked(mixed)];
  const whole = await ask(from, randomUUID(), mixedFiles);
  assert.equal(whole.outcome, "proposals", JSON.stringify(whole));
  const divided = randomUUID();
  await withActor(source.app, admin, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
       SELECT $2, site_id, jsonb_set(jsonb_set(files, '{0,sheets,0,kinds,values}', '["location", "pm"]'),
           '{0,sheets,0,split}', $3::jsonb),
         request_digest, profile_id, profile_label, sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [
        whole.id,
        divided,
        JSON.stringify({
          column: "f1s1c1",
          choices: [
            { value: "location", kind: "location" },
            { value: "pm", kind: "pm" },
          ],
        }),
      ],
    ),
  );
  // Two copies of one file, and a sheet with a proposal under a heading this Hum masks.
  const mill = csv(
    "mill.csv",
    "Name,Zorbal tally,Unit\r\nBay 8,4,\r\nBay 9,6,\r\n",
  );
  const copies = [
    { ...mixed, file_name: "north.csv" },
    { ...mixed, file_name: "south.csv" },
    mill,
  ];
  const copyFiles = await Promise.all(copies.map((copy) => asked(copy)));
  const twice = await ask(from, randomUUID(), copyFiles);
  assert.equal(twice.outcome, "proposals", JSON.stringify(twice));
  const masked = randomUUID();
  await withActor(source.app, admin, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
       SELECT $2, site_id, jsonb_set(files, '{2,sheets,0,columns,0}', $3::jsonb),
         request_digest, profile_id, profile_label, sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [
        twice.id,
        masked,
        JSON.stringify({
          id: "f3s1c2",
          heading: "zorbal tally",
          fields: {
            values: ["part.quantity"],
            reason: "It counts.",
            formal: true,
          },
        }),
      ],
    ),
  );
  const asks = sent.length;
  assert.equal(asks, 3);
  const zip = await exported(source.app, admin, join(dir, "kept.zip"));
  const h = await load(t, zip, admin);
  const row = async (pool: Db["app"]) =>
    (
      await pool.query("SELECT * FROM import_proposal_set WHERE id = $1", [
        kept,
      ])
    ).rows;
  assert.deepEqual(await row(h.app), await row(source.app));
  await switchOn(h, admin, site);
  const back = await importsAt(h.app, site, password, undefined, undefined, ai);
  const again = await ask(back, kept);
  assert.equal(again.outcome, "proposals", JSON.stringify(again));
  assert.deepEqual(again, await ask(from, kept));
  const seen = again.files as { sheets: { kinds: { group: string } }[] }[];
  assert.deepEqual(
    seen.map(({ sheets }) => sheets[0]?.kinds.group),
    ["needs_a_look", "needs_a_look", "cant_place"],
  );
  assert.equal(sent.length, asks);

  const made = await back.send(planFile, { proposals: kept });
  const decisions = async () =>
    parseAuditPage(await back.call(`/api/sites/${site}/audit`))
      .entries.filter(({ action }) => action.startsWith("Import proposal"))
      .map(({ action, fields: [kinds] }) => `${action}: ${kinds?.after}`)
      .sort();
  const known = [
    "Import proposal accepted · Kind of record: Assets",
    "Import proposal accepted · Kind of record: Locations",
  ];
  assert.deepEqual(await decisions(), known);
  const pm = planIn(made);
  const { rows } = await h.app.query(
    `SELECT switched_off, (SELECT array_agg(state) FROM hum_pm_import_procedures(id)) AS texts
     FROM pm WHERE id = $1`,
    [pm],
  );
  assert.deepEqual(rows, [
    { switched_off: true, texts: ["unapproved", "unapproved"] },
  ]);
  await back.undo(made.id);
  assert.deepEqual(await decisions(), known);

  const split = {
    column: 1,
    choices: [
      { value: "Location", kind: "location" },
      { value: "Part", kind: "part" },
    ],
  };
  const parted = await ask(back, divided, mixedFiles);
  assert.deepEqual(parted, await ask(from, divided, mixedFiles));
  const [shown] = parted.files as { sheets: { split: object }[] }[];
  assert.deepEqual(shown?.sheets[0]?.split, {
    group: "needs_a_look",
    ...split,
    blank: 0,
    reason: "kind_words",
  });
  await back.send(
    {
      files: [
        {
          ...mixed,
          sources: [
            {
              sheet: null,
              header_row: 1,
              split,
              mappings: [
                {
                  kind: "location",
                  columns: [null, null, "name", null],
                  identify: null,
                },
                {
                  kind: "part",
                  columns: [null, null, "name", "stock_unit"],
                  identify: null,
                },
              ],
            },
          ],
        },
      ],
    },
    { proposals: divided },
  );
  assert.deepEqual(await decisions(), [
    ...known,
    "Import proposal accepted · Row split: File 1, sheet 1, column 2 · location: Locations · part: Parts",
  ]);

  const copied = await ask(back, masked, copyFiles);
  assert.deepEqual(copied, await ask(from, masked, copyFiles));
  const [, , shownMill] = copied.files as {
    sheets: { columns: { proposal: unknown; manual: unknown }[] }[];
  }[];
  assert.deepEqual(
    [
      shownMill?.sheets[0]?.columns[1]?.proposal,
      shownMill?.sheets[0]?.columns[1]?.manual,
    ],
    [null, "unreadable"],
  );
  const before = await decisions();
  const recorded = async (files: object[]) => {
    const { id } = await back.send({ files }, { proposals: masked });
    const { rows } = await h.app.query(
      `SELECT target, about, decision FROM import_proposal_decision
       WHERE batch_id = $1 ORDER BY sync_seq`,
      [id],
    );
    return rows.map((row) => [row.target, row.about, row.decision]);
  };
  const places = (upload: object, name: number) => ({
    ...upload,
    sources: [
      {
        sheet: null,
        header_row: 1,
        continues: null,
        mappings: [
          {
            kind: "location",
            columns: Array.from({ length: name ? 4 : 3 }, (_, at) =>
              at === name ? "name" : null,
            ),
            identify: name,
          },
        ],
      },
    ],
  });
  // Nothing says which copy came in, so only the third file has an outcome.
  assert.deepEqual(await recorded([places(copies[1] ?? {}, 2)]), [
    ["f3s1", "kinds", "rejected"],
  ]);
  assert.deepEqual(await recorded([places(mill, 0)]), [
    ["f1s1", "kinds", "rejected"],
    ["f2s1", "kinds", "rejected"],
    ["f3s1", "kinds", "edited"],
  ]);
  assert.equal((await decisions()).length, before.length + 4);
  assert.equal(sent.length, asks);
});

test("unnumbered stock imported beside meters and PMs comes back row by row, with its PMs off (#1484)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-wide-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  await withActor(source.app, admin, async (tx) => {
    const { id: storeroom_id } = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Main store",
    });
    await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id,
      name: "A-01",
    });
  });
  const from = await importsAt(source.app, site);
  const made = await from.send({ files: [wideSheet(null)] });
  assert.deepEqual(
    made.outcomes.filter((o) => o.kind === "part").map((o) => o.rows),
    [[2], [3], [4]],
  );
  const stored = async (h: Db) =>
    (
      await h.app.query(
        `SELECT (SELECT jsonb_agg(b.on_hand ORDER BY b.id) FROM part_bin b) AS stock,
                (SELECT jsonb_agg(o ORDER BY o.id) FROM part_opening_balance o) AS opened,
                (SELECT jsonb_agg(m ORDER BY m.id) FROM meter m) AS meters,
                (SELECT jsonb_agg(p ORDER BY p.id) FROM pm p) AS pms`,
      )
    ).rows[0];
  const before = await stored(source);
  assert.deepEqual(
    [before.opened, before.meters, before.pms].map((rows) => rows.length),
    [3, 2, 2],
  );
  const back = await load(
    t,
    await exported(source.app, admin, join(dir, "wide.zip")),
    admin,
  );
  assert.deepEqual(await stored(back), before);
  for (const pm of before.pms)
    assert.deepEqual(
      [pm.switched_off, pm.switched_off_reason],
      [true, "import"],
    );
  const on = await importsAt(back.app, site, password);
  assert.deepEqual(await on.report(made.id), {
    ...(await from.report(made.id)),
    before_restore: true,
  });
  assert.deepEqual(await on.look(made.id), RESTORED);
});

for (const original of [false, true]) {
  test(`restore a ZIP from ${original ? "part-only 0236" : "before 0236"} and refresh a part (#1506)`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hum-part-zip-"));
    const part = "0236_import_part_refresh.sql";
    for (const name of migrationFiles()) {
      if (name === "0238_import_equipment_refresh.sql") continue;
      if (name === "0239_import_work_order_refresh.sql") continue;
      if (name !== part)
        await copyFile(join(migrationsDir, name), join(dir, name));
      else if (original)
        await copyFile(
          join(migrationsDir, "../test/fixtures/0236-part-only.sql"),
          join(dir, name),
        );
    }
    const source = await freshDatabase(dir);
    t.after(source.close);
    const { admin, site } = await startImports(source.appPool);
    const bin = await withActor(source.appPool, admin, async (tx) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: site,
        name: "Store",
      });
      return createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: room.id,
        name: "A",
      });
    });
    const parts = (row: string, continues?: string) => ({
      files: [
        {
          file_name: "parts.csv",
          file: Buffer.from(`ID,Name,Quantity,Cost\n${row}\n`).toString(
            "base64",
          ),
          sources: [
            {
              sheet: null,
              header_row: 1,
              mappings: [
                {
                  kind: "part",
                  identify: 0,
                  columns: [null, "name", "quantity", "unit_cost"],
                  stock_unit: "each",
                },
              ],
              bins: [{ storeroom: "", bin: "", target: { id: bin.id } }],
              ...(continues && { continues, continues_file: "parts.csv" }),
            },
          ],
        },
      ],
    });
    const api = await importsAt(source.appPool, site);
    const first = await api.send(parts("P1,Seal,8,2.50"));
    const id = first.outcomes[0]?.record_id;
    assert.ok(id);
    const prior = original
      ? await api.send(parts("P1,Ring,80,9", first.id))
      : null;
    const receipts = async (pool: typeof source.pool) =>
      (
        await pool.query(
          "SELECT to_jsonb(r) - 'sync_txid' AS receipt FROM import_batch_refresh r WHERE record_id=$1",
          [id],
        )
      ).rows;
    const before = await receipts(source.pool);
    assert.equal(before.length, original ? 1 : 0);
    const check = await exported(source.pool, admin, join(dir, "parts.zip"));
    assert.equal(check.manifest.hum.migrations.includes(part), original);
    const target = await load(t, check, admin);
    assert.deepEqual(await receipts(target.app), before);
    const restored = await importsAt(target.app, site, password);
    if (prior) assert.deepEqual(await restored.look(prior.id), RESTORED);
    const later = await restored.send(parts("P1,Gasket,40,7", first.id));
    assert.equal(later.counts.refreshed, 1);
    assert.equal(later.outcomes[0]?.record_id, id);
    assert.equal((await restored.undo(later.id)).refreshes?.restored, 1);
    assert.deepEqual(
      (
        await target.app.query(
          `SELECT p.name,c.on_hand::float AS qty,c.average_cost::float AS cost,c.stock_value::float AS value
       FROM part p JOIN part_site_cost c ON c.part_id=p.id WHERE p.id=$1`,
          [id],
        )
      ).rows,
      [{ name: original ? "Ring" : "Seal", qty: 8, cost: 2.5, value: 20 }],
    );
  });
}

test("an equipment import from a pre-0238 ZIP can refresh and undo on the restored site", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-equipment-"));
  const migration = "0238_import_equipment_refresh.sql";
  for (const name of migrationFiles())
    if (name !== migration)
      await copyFile(join(migrationsDir, name), join(dir, name));
  const source = await freshDatabase(dir);
  t.after(source.close);
  const { admin, site } = await startImports(source.appPool);
  const api = await importsAt(source.appPool, site);
  const first = await api.send(planFile);
  const id = planIn(first);
  const check = await exported(source.pool, admin, join(dir, "older.zip"));
  assert.equal(check.manifest.hum.migrations.includes(migration), false);
  const target = await load(t, check, admin);
  const back = await importsAt(target.app, site, password);
  assert.deepEqual(await back.look(first.id), RESTORED);
  const files = planFile.files.map((f) => ({
    ...f,
    file: Buffer.from(
      Buffer.from(f.file, "base64").toString().replace("A1,7,", "A1,14,"),
    ).toString("base64"),
    sources: f.sources.map((s) => ({ ...s, continues: first.id })),
  }));
  const later = await back.send({ files });
  assert.equal(planIn(later), id);
  assert.equal(later.counts.refreshed, 1);
  assert.equal((await back.undo(later.id)).refreshes?.restored, 1);
  assert.deepEqual(
    (
      await target.app.query(
        "SELECT interval_days,switched_off FROM pm WHERE id=$1",
        [id],
      )
    ).rows,
    [{ interval_days: 7, switched_off: true }],
  );
});

test("a pre-0239 ZIP keeps work order identity, refreshes and undoes on the restored site", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-order-zip-"));
  for (const name of migrationFiles())
    if (name !== "0239_import_work_order_refresh.sql")
      await copyFile(join(migrationsDir, name), join(dir, name));
  const source = await freshDatabase(dir);
  t.after(source.close);
  const { admin, site } = await startImports(source.appPool);
  await withActor(source.appPool, admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Bay" }),
  );
  const api = await importsAt(source.appPool, site);
  const jobs = (lines: string, continues?: string) => ({
    files: [
      {
        file_name: "jobs.csv",
        file: Buffer.from(`ID,Title,Location\n${lines}\n`).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "work_order",
                identify: 0,
                columns: [null, "name", "location"],
                blanks: {
                  status: "approved",
                  priority: "normal",
                  work_type: "corrective",
                },
              },
            ],
            ...(continues && { continues, continues_file: "jobs.csv" }),
          },
        ],
      },
    ],
  });
  const first = await api.send(jobs("W1,Oil,Bay\nW2,Inspect,Bay"));
  const id = first.outcomes[0]?.record_id;
  assert.ok(id);
  const check = await exported(source.pool, admin, join(dir, "orders.zip"));
  const target = await load(t, check, admin);
  const restored = await importsAt(target.app, site, password);
  assert.deepEqual(await restored.look(first.id), RESTORED);
  const later = await restored.send(jobs("W1,Grease,Bay", first.id));
  assert.equal(later.outcomes[0]?.record_id, id);
  assert.equal(later.counts.refreshed, 1);
  assert.deepEqual(
    later.missing.map((m) => m.source_id),
    ["W2"],
  );
  const title = async () =>
    (await target.app.query("SELECT title FROM work_order WHERE id=$1", [id]))
      .rows[0].title;
  assert.equal(await title(), "Grease");
  assert.equal((await restored.undo(later.id)).refreshes?.restored, 1);
  assert.equal(await title(), "Oil");
});

test("six kinds refresh after restore with the exact proposal receipt and Undo history", async (t) => {
  const { source, from, admin, site, ask, sent } = await proposalSite(t, [
    "location",
    "location",
  ]);
  await withActor(source.app, admin, async (tx) => {
    const store = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Spares",
    });
    await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: store.id,
      name: "Blue",
    });
  });
  const files = sixKinds(false);
  const places = files[0];
  assert.ok(places);
  const copies = [{ ...places, file_name: "omitted.csv" }, ...files];
  const set = await ask(
    from,
    randomUUID(),
    await Promise.all(
      copies.map((f, i) => asked(f, i < 2 ? {} : { skip: "by_hand" })),
    ),
  );
  assert.equal(set.outcome, "proposals");
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0] ?? "", /Isolate|Keep the key|Repair|strokes/);
  const first = await from.send(
    { files },
    {
      proposals: set.proposals,
      proposal_files: files.map((_, i) => `f${i + 2}`),
    },
  );
  assert.equal(first.counts.new, 15);
  const id = (key: string) => idIn(first, key);
  const receipt = async (db: Db) =>
    (
      await db.app.query(
        `SELECT d.target,d.about,d.decision,d.proposed,d.used,d.row_count,e.created_by,e.actor_role,e.source
     FROM import_proposal_decision d JOIN audit_entry e ON e.record_id=d.id
     WHERE d.batch_id=$1 AND d.set_id=$2 ORDER BY d.target`,
        [first.id, set.proposals],
      )
    ).rows;
  const common = {
    about: "kinds",
    proposed: ["location"],
    row_count: 2,
    created_by: admin,
    actor_role: "Admin",
    source: "person",
  };
  const expected = [
    { ...common, target: "f1s1", decision: "rejected", used: null },
    { ...common, target: "f2s1", decision: "accepted", used: ["location"] },
  ];
  assert.deepEqual(await receipt(source), expected);

  // P2 is absent from the newer export. Its issued copy predates the restore.
  const [text] = await textsOf(source.app, id("P2"));
  assert.ok(text);
  await from.call(`/api/document-versions/${text.id}/approve`, {
    digest: text.digest,
  });
  await from.call(`/api/sites/${site}/pms/${id("P2")}/switch-on`, {});
  await runPmSweep(source.app, new Date(Date.now() + 10 * 86400000));
  const protectedState = async (db: Db) =>
    (
      await db.app.query(
        `SELECT w.id,w.asset_id,w.location_id,v.copied_from_id,convert_from(p.data,'UTF8') AS body,
      c.on_hand::float,c.average_cost::float,c.stock_value::float
     FROM work_order w JOIN document d ON d.work_order_id=w.id
     JOIN document_version v ON v.id=d.issued_version_id
     JOIN document_part p ON p.version_id=v.copied_from_id
     JOIN part_site_cost c ON c.part_id=$2 WHERE w.pm_id=$1`,
        [id("P2"), id("B1")],
      )
    ).rows;
  const held = await protectedState(source);
  assert.equal(held.length, 1);
  assert.deepEqual(held, [
    {
      id: held[0].id,
      asset_id: id("A2"),
      location_id: id("L2"),
      copied_from_id: text.id,
      body: "Stop",
      on_hand: 4,
      average_cost: 2,
      stock_value: 8,
    },
  ]);
  const dir = await mkdtemp(join(tmpdir(), "hum-six-"));
  const back = await load(
    t,
    await exported(source.app, admin, join(dir, "six.zip")),
    admin,
  );
  const api = await importsAt(back.app, site, password);
  assert.deepEqual(await api.look(first.id), RESTORED);
  assert.deepEqual(await receipt(back), expected);
  assert.deepEqual(await protectedState(back), held);
  const newer = {
    files: sixKinds(true).map((f) => ({
      ...f,
      sources: f.sources.map((s) => ({
        ...s,
        continues: first.id,
        continues_file: f.file_name,
      })),
    })),
  };
  await withActor(back.app, admin, (tx) =>
    updateRecord(tx, "work_order", id("W4"), { title: "Local check" }),
  );
  const batch = await api.send(newer);
  assert.deepEqual(
    batch.outcomes
      .filter((o) => o.result === "skipped")
      .map((o) => o.source_id)
      .sort(),
    ["P3", "W3", "W4"],
  );
  assert.deepEqual(
    batch.outcomes
      .filter((o) => o.result === "refreshed")
      .map((o) => o.record_id)
      .sort(),
    ["L1", "A1", "B1", "M1", "P1", "W1"].map(id).sort(),
  );
  const extra = idIn(batch, "W5");
  const status = async () =>
    (
      await back.app.query(
        "SELECT status,undone_at,asset_id,location_id FROM work_order WHERE id=$1",
        [extra],
      )
    ).rows[0];
  await withActor(back.app, admin, async (tx) => {
    await setAuditContext(tx, { role: { role: "Admin", company: true } });
    await updateRecord(tx, "meter", id("M1"), { name: "Local cycles" });
    await tx.client.query("SELECT set_config('hum.reason','Duplicate',true)");
    await updateRecord(tx, "work_order", extra, { status: "cancelled" });
  });
  const last = await api.run("ID,Name\nL9,Spare bay\n");
  assert.equal((await api.look(batch.id)).state, "later");
  await api.undo(last.id);
  const undo = await api.undo(batch.id);
  assert.equal(undo.refreshes?.restored, 5);
  assert.deepEqual(
    undo.refreshes?.edited.map((r) => r.id),
    [id("M1")],
  );
  const hidden = await status();
  assert.ok(hidden.undone_at);
  const again = await api.send(newer);
  assert.equal(idIn(again, "W5"), extra);
  assert.deepEqual(await status(), {
    status: "cancelled",
    undone_at: null,
    asset_id: id("A1"),
    location_id: id("L1"),
  });
  await api.undo(again.id);
  assert.deepEqual(await status(), hidden);
  assert.deepEqual(await protectedState(back), held);
  assert.deepEqual(await receipt(back), expected);
  assert.equal(sent.length, 1);
});

// Each package comes from a database those migrations built, not from today's
// with names taken off its list.
const FILLS = "work_order_part_fill";
const FINDINGS = "checklist_finding_response";
const EXCEPTIONS = "pm_coverage_exception";
const TEMPORARY_FIXES = "temporary_fix_record";
const STOPS = "stop_observation";
const STOP_REASONS = "site_stop_reasons";
const STOP_ANSWERS = "stop_answer";
for (const [made, before, missing, also] of [
  [
    "before import proposals",
    "0230_",
    [
      "import_proposal_decision",
      "import_proposal_set",
      FILLS,
      FINDINGS,
      STOPS,
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the failed component",
    "0245_",
    [
      FILLS,
      FINDINGS,
      STOPS,
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the shortage fills",
    "0256_",
    [
      FILLS,
      FINDINGS,
      STOPS,
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the inspection findings",
    "0257_",
    [
      FINDINGS,
      STOPS,
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the stops with no work order",
    "0258_",
    [
      STOPS,
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the machine feeds",
    "0259_",
    [
      ...MACHINE_TABLES,
      EXCEPTIONS,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the coverage exceptions",
    "0261_",
    [
      EXCEPTIONS,
      ...FEED_GAP_TABLES,
      STOP_REASONS,
      STOP_ANSWERS,
      TEMPORARY_FIXES,
    ],
  ],
  [
    "before the stop answers",
    "0262_",
    [...FEED_GAP_TABLES, STOP_REASONS, STOP_ANSWERS, TEMPORARY_FIXES],
  ],
  [
    "before the feed gaps",
    "0263_",
    [...FEED_GAP_TABLES, STOP_ANSWERS, TEMPORARY_FIXES],
  ],
  ["before the temporary fixes", "0265_", [STOP_ANSWERS, TEMPORARY_FIXES]],
  // As main made them, which had 0267 (#1705) first.
  [
    "with the work time lock, before the temporary fixes",
    "0265_",
    [STOP_ANSWERS, TEMPORARY_FIXES],
    ["0267_work_under_way_lock.sql"],
  ],
  [
    "with the work time lock, before the feed gaps and the temporary fixes",
    "0263_",
    [...FEED_GAP_TABLES, STOP_ANSWERS, TEMPORARY_FIXES],
    ["0267_work_under_way_lock.sql"],
  ],
  // Then main had 0265 (#1726) as well, before 0263 (#1737).
  [
    "with the temporary fixes and the work time lock, before the feed gaps",
    "0263_",
    [...FEED_GAP_TABLES, STOP_ANSWERS],
    ["0265_temporary_fixes.sql", "0267_work_under_way_lock.sql"],
  ],
  [
    "with fixed reading approvals before the feed gaps",
    "0263_",
    [...FEED_GAP_TABLES, STOP_ANSWERS],
    [
      "0265_temporary_fixes.sql",
      "0267_work_under_way_lock.sql",
      FIXED_READING_APPROVAL,
    ],
  ],
  ["before each answer named its report", "0277_", [STOP_ANSWERS]],
  ["before a correction said what it knew of", "0278_", []],
  ["before the stop stored its correction version", "0279_", []],
  ["today", "9999_", []],
] as [string, string, string[], string[]?][])
  test(`a package made ${made} restores its close-outs and the site's component list (#1725)`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hum-component-zip-"));
    for (const name of migrationFiles())
      if (name < before || also?.includes(name))
        await copyFile(join(migrationsDir, name), join(dir, name));
    const source = await restoreDatabase(dir);
    t.after(() => source.close());
    if (before < "0259_") await standInStopPermission(source.owner);
    const { admin, site } = await startImports(source.app);
    if (before < "0259_") await dropStopPermission(source.owner);
    // Its database holds a failed component and the site's list.
    const current = before > "0245_";
    const wear = { key: "wear", text: "Wear" };
    const list = [
      { key: "casing", name: "Casing", retired_at: null, retired_by: null },
    ];
    // And what its stops say of why they happened and whether the pump failed.
    const answers = before > "0262_";
    const reasons = [
      { key: "s-jam", name: "Jam", retired_at: null, retired_by: null },
    ];
    const jobs = await withActor(source.app, admin, async (tx) => {
      if (answers)
        await createRecord(tx, "site_stop_reasons", {
          site_id: site,
          reasons: JSON.stringify(reasons),
        });
      const bay = await createRecord(tx, "location", {
        site_id: site,
        name: "Bay",
      });
      const asset = (name: string, parent_id: string | null) =>
        createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: bay.id,
          parent_id,
        });
      const pump = await asset("Pump", null);
      const seal = await asset("Seal", pump.id);
      if (current) {
        const { rows } = await tx.client.query(
          "SELECT id FROM site_closeout_setting",
        );
        await updateRecord(tx, "site_closeout_setting", rows[0].id, {
          components: JSON.stringify(list),
        });
      }
      const job = async (values: Row) => {
        const order = await createRecord(tx, "work_order", {
          site_id: site,
          asset_id: pump.id,
          location_id: bay.id,
          title: "Leaking at the seal",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: "2026-12-01T00:00:00Z",
          finish_by: "2026-12-31T00:00:00Z",
        });
        await createRecord(tx, "work_order_closeout", {
          id: order.id,
          site_id: site,
          ...values,
        });
        await createRecord(tx, "asset_downtime", {
          site_id: site,
          asset_id: pump.id,
          work_order_id: order.id,
          stopped_at: "2026-12-02T08:00:00Z",
          restarted_at: "2026-12-02T09:00:00Z",
          ...(answers && {
            failed: "yes",
            stop_reason: { key: "s-jam", text: "Jam, as it was named" },
            component: { kind: "asset", asset_id: seal.id, text: "Seal" },
          }),
        });
        return { id: order.id, ...values };
      };
      if (!current) return [await job({ cause: wear })];
      return [
        await job({ cause: wear }),
        await job({
          cause: { key: "unknown", text: "Cause unknown" },
          component: { kind: "asset", asset_id: seal.id, text: "Seal" },
        }),
        await job({
          cause: wear,
          component: { kind: "entry", key: "casing", text: "Casing" },
        }),
      ];
    });

    const absent = [
      ...missing.map((name) => [EXPORT_RECORDS, name] as const),
      ...(before <= FIXED_READING_APPROVAL &&
      !also?.includes(FIXED_READING_APPROVAL)
        ? FIXED_READING_TABLES.map((table) => [EXPORT_RECORDS, table] as const)
        : []),
      ...(before < "0260_" ? [[LEFT_OUT, "machine_test"] as const] : []),
    ].map(([list, name]) => {
      const entry = Object.getOwnPropertyDescriptor(list, name);
      assert.ok(entry);
      Reflect.deleteProperty(list, name);
      return () => Object.defineProperty(list, name, entry);
    });
    let zip: Awaited<ReturnType<typeof exported>>;
    try {
      zip = await exported(source.app, admin, join(dir, "made.zip"));
    } finally {
      for (const back of absent) back();
    }
    const h = await load(t, zip, admin);
    const { rows } = await h.app.query(
      "SELECT id, cause, component FROM work_order_closeout",
    );
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id);
    assert.deepEqual(
      rows.sort(byId),
      jobs.map((job) => ({ component: null, ...job })).sort(byId),
    );
    assert.deepEqual(
      (await h.app.query("SELECT components FROM site_closeout_setting")).rows,
      [{ components: current ? list : [] }],
    );
    // A stop from before 0258 says neither how it was planned nor any doubt.
    assert.deepEqual(
      (
        await h.app.query(
          `SELECT work_order_id AS id, planned, start_uncertain
           FROM asset_downtime`,
        )
      ).rows.sort(byId),
      jobs
        .map(({ id }) => ({ id, planned: "unknown", start_uncertain: false }))
        .sort(byId),
    );
    // One from before 0262 says nothing of why, or whether the machine failed.
    const said = async (pool: typeof h.app) =>
      (
        await pool.query(
          "SELECT id, failed, stop_reason, component, answered FROM asset_downtime ORDER BY id",
        )
      ).rows;
    const kept = await said(h.app);
    const { rowCount: informed } = await h.app.query(
      "SELECT 1 FROM asset_downtime WHERE failed_evidence IS NOT NULL OR failed_correction_version IS NOT NULL",
    );
    assert.equal(informed, 0, "nothing says it knew of another");
    if (answers) assert.deepEqual(kept, await said(source.app));
    // Which report each was given under comes with them, once. 0277 works it
    // out for a package from before it, as it does for an upgrade.
    const reported = async (pool: typeof h.app) =>
      (
        await pool.query<{ report_id: string; stamps: object; rows: string }>(
          `SELECT report_id, jsonb_object_agg(f.key, f.value) AS stamps, count(DISTINCT a.id) AS rows
           FROM stop_answer a, jsonb_each(a.answered) f GROUP BY 1 ORDER BY 1`,
        )
      ).rows;
    assert.deepEqual(
      await reported(h.app),
      answers
        ? kept.map(({ id, answered }) => ({
            report_id: id,
            stamps: answered,
            rows: before > "0277_" ? "1" : "3",
          }))
        : [],
    );
    for (const stop of kept) {
      assert.equal(stop.failed, answers ? "yes" : "unknown");
      assert.equal(
        stop.stop_reason?.text,
        answers ? "Jam, as it was named" : undefined,
      );
      assert.equal(stop.answered.failed?.by, answers ? admin : undefined);
    }
    assert.deepEqual(
      (await h.app.query("SELECT reasons FROM site_stop_reasons")).rows,
      answers ? [{ reasons }] : [],
    );
    const { rows: members } = await h.app.query(
      "SELECT may_record_stops FROM site_member",
    );
    assert.ok(members.every((m) => m.may_record_stops === false));
  });
