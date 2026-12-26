import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { createRecord, migrate, migrationFiles, withActor } from "@hum/db";
import { parseImportReport } from "@hum/session";
import type { PullResponse, PushResponse } from "@hum/sync";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { objectOf } from "./answers.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { importsAt, startImports } from "./restore-imports.ts";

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
    undo: { state: "restored" },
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
    assert.ok(report.restored);
    assert.equal(report.undo_first, null);
    assert.deepEqual(await restored.look(id), { state: "restored" });
    for (const d of ["", digest, "unrelated"])
      assert.deepEqual(await restored.post(id, d, 409), {
        error: "undo_changed",
        undo: { state: "restored" },
      });
  }
  assert.deepEqual(await restored.look(assets.id), { state: "undone" });
  assert.deepEqual(await restored.report(assets.id), {
    ...undone,
    restored: true,
  });
  assert.deepEqual(parseImportReport(await restored.post(assets.id, "old")), {
    ...undone,
    restored: true,
  });
  assert.deepEqual(await state(h), before);
  const again = await exported(h.app, admin, join(dir, "again.zip"));
  for (const table of [
    "asset",
    "import_batch",
    "import_batch_row",
    "import_batch_kept",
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
  assert.equal((await plain.look(latest.id)).state, "ready");
  assert.ok((await plain.undo(latest.id)).undone);
  const fresh = await restored.run("ID,Name\nL3,North Yard\n");
  const repeat = await restored.run("ID,Name\nL2,East Yard\nL4,South Yard\n");
  assert.equal(repeat.counts.no_change, 1);
  assert.equal(repeat.counts.new, 1);
  assert.equal((await restored.look(fresh.id)).state, "later");
  assert.equal((await restored.look(first.id)).state, "restored");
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
  assert.equal((await copied.look(latest.id)).state, "restored");
  await copied.undo(fresh.id);
  assert.equal((await copied.look(latest.id)).state, "restored");
  const next = await exported(h.app, admin, join(dir, "next.zip"));
  const second = await load(t, next, admin);
  assert.equal((await second.app.query("SELECT FROM sync_era")).rowCount, 2);
  const twice = await importsAt(second.app, site, password);
  for (const id of [latest.id, fresh.id])
    assert.equal((await twice.look(id)).state, "restored");
  const third = await twice.run("ID,Name\nL5,Tool Room\n");
  await twice.undo(third.id);
  assert.equal((await twice.look(fresh.id)).state, "restored");
  const older = await load(t, zip, admin);
  const back = await importsAt(older.app, site, password);
  assert.equal((await back.list()).length, 3);
  assert.equal((await older.app.query("SELECT FROM sync_era")).rowCount, 1);
  assert.equal((await back.look(latest.id)).state, "restored");
  await back.undo((await back.run("ID,Name\nL6,Fresh Yard\n")).id);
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
  const edit = (record_id: string, name: string, late = false) => ({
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
    assert.equal(answer.outcome, "applied");
    assert.deepEqual(await push(pending), { ...answer, replayed: true });
    assert.equal((await row(third)).name, pending.fields.name);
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
    assert.equal((await phone.look(live.id)).state, "restored");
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
    assert.equal((await phone.look(live.id)).state, "restored");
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
    again: (await on.preview(set)).outcomes.map((o) => [
      o.name,
      o.result,
      o.reason?.code,
    ]),
  });
  const seen = await looks(from);
  assert.equal(
    seen.again.filter(([, , why]) => why === "kept_undone").length,
    4,
  );
  const tables = [
    "asset",
    "location",
    "import_batch",
    "import_batch_row",
    "import_batch_kept",
  ];
  const stored = async (h: Db) =>
    (
      await h.app.query(
        `SELECT ${tables.map((name) => `(SELECT jsonb_agg(r ORDER BY r::text) FROM ${name} r) AS ${name}`).join()}`,
      )
    ).rows[0];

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
    const on = await importsAt(h.app, site, password);
    assert.deepEqual(await looks(on), view);
    for (const [i, batch] of old.entries()) {
      const report = await on.report(batch.id);
      assert.deepEqual(report, {
        ...known[i],
        restored: true,
        undo_first: null,
      });
      if (report.undone) {
        assert.deepEqual(await on.look(batch.id), { state: "undone" });
        continue;
      }
      assert.deepEqual(await on.look(batch.id), { state: "restored" });
      assert.deepEqual(await on.post(batch.id, digest, 409), {
        error: "undo_changed",
        undo: { state: "restored" },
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
    assert.deepEqual(await on.look(live.id), { state: "restored" });
    const plan = await on.look(next.id);
    assert.ok(plan.state === "ready");
    assert.deepEqual(plan.by_kind, {
      asset: 1,
      location: 1,
      kept_locations: 0,
    });
    assert.ok((await on.undo(next.id)).undone);
    digest = await on.ready(fresh.id);
    old = [first, live, fresh, next];
    known = await Promise.all(old.map((b) => on.report(b.id)));
    view = await looks(on);
  }
});
