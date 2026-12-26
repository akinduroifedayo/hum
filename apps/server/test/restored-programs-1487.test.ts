import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  migrationFiles,
  migrationsDir,
  withActor,
} from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  parseAgentProposalDetail,
} from "@hum/session";
import type pg from "pg";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { openSession } from "../src/auth.ts";
import {
  CSV_COPIES,
  EXPORT_RECORDS,
  LEFT_OUT,
} from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { type LoadResult, loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { type Answer, objectOf, proposalIn, read } from "./answers.ts";
import { type ProgramComments, programComments } from "./program-comments.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  editArchive,
  exported,
  limits,
  readArchive,
  replace,
  server,
} from "./restore-fixture.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What agents and integrations wrote and proposed (#1472, #1473), through a
// full export and its restore. Invented data.

type Row = Record<string, unknown>;
type Db = Awaited<ReturnType<typeof restoreDatabase>>;

const files = migrationFiles();
const passwordHash = await hashPassword("Sample restore phrase 77!");
const table = async (pool: pg.Pool, name: string): Promise<Row[]> =>
  (
    await pool.query<{ row: Row }>(
      `SELECT to_jsonb(t) AS row FROM ${name} t ORDER BY id`,
    )
  ).rows.map(({ row }) => row);
const count = async (pool: pg.Pool, from: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${from}`)).rows[0].n;

async function restoreInto(
  path: string,
  personId: string,
): Promise<{ db: Db; result: LoadResult }> {
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const db = await restoreDatabase();
  const client = await db.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      admin: { personId, passwordHash },
      restoreId: randomUUID(),
    });
    return { db, result };
  } finally {
    client.release(true);
  }
}

describe("what a program wrote, after a restore at first run (#1487)", () => {
  const time = { now: Date.now() };
  const reading: Record<string, string> = {};
  let dir: string;
  let zip: string;
  let h: SyncHarness;
  let ids: ProgramComments;
  let db: Db;
  let api: ReturnType<typeof services>;
  let app: ReturnType<typeof createApp>;

  async function send(
    on: { request: SyncHarness["app"]["request"] },
    secret: string,
    method: string,
    path: string,
    body?: object,
  ): Promise<Answer> {
    const res = await on.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders({
        ...h.bearer(secret),
        [AGENT_WRITES_HEADER]: agentWrites.join(),
      }),
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = { from: path, status: res.status, body: await res.json() };
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(answer.body)}`);
    return answer;
  }
  async function confirm(on: typeof app, secret: string, id: string) {
    const path = `/api/agent-proposals/${id}`;
    const { proposal } = read(
      await send(on, secret, "GET", path),
      parseAgentProposalDetail,
    );
    await send(on, secret, "POST", `${path}/confirm`, { seen: proposal.seen });
  }

  /** Readings saved under a grant, confirmed, inside Undo and undecided. */
  async function readings() {
    const secret = (who: string) => ids.callers[who]?.secret as string;
    async function makeMeter(name: string) {
      const asset = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "asset", {
          site_id: ids.site,
          location_id: hall,
          name,
        }),
      );
      reading.asset = asset.id;
      const made = await send(
        h.app,
        secret("Priya"),
        "POST",
        `/api/sites/${ids.site}/assets/${asset.id}/meters`,
        {
          name: "Run hours",
          kind: "hours",
          unit: "hr",
          starting_reading: {
            id: randomUUID(),
            value: 1000,
            source: "typed",
            recorded_at: new Date(Date.now() - 86_400_000).toISOString(),
          },
        },
      );
      const { meter } = objectOf(made.body, made.from);
      return objectOf(meter).id as string;
    }
    const hall = (
      await h.pool.query("SELECT id FROM location WHERE site_id = $1", [
        ids.site,
      ])
    ).rows[0].id;
    const meter = await makeMeter("Belt drive");
    reading.elsewhere = await makeMeter("Quench fan");
    const at = `/api/sites/${ids.site}/meters/${meter}/readings`;
    const reads = (value: number, minutesAgo: number) =>
      send(h.app, secret("Line Watch"), "POST", at, {
        value,
        recorded_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
        reason: "Read from the line controller",
      });
    const grant = (on: boolean) =>
      send(h.app, secret("Ada"), "PUT", `/api/agents/${ids.program}/grants`, {
        site_id: ids.site,
        action: "recordMeterReading",
        on,
      });
    // Its Undo ends before those `programComments` leaves open.
    const now = time.now;
    time.now -= 2 * REVIEW_UNDO_GRACE_MS;
    reading.confirmed = proposalIn(await reads(1010, 40));
    await confirm(h.app, secret("Tess"), reading.confirmed);
    time.now = now;
    const due = services(h.appPool, undefined, undefined, () => time.now);
    assert.equal(await due.agentProposals.finalizeDue(), 1);
    await grant(true);
    await reads(1020, 30);
    await grant(false);
    reading.inUndo = proposalIn(await reads(1030, 20));
    await confirm(h.app, secret("Tess"), reading.inUndo);
    reading.waiting = proposalIn(await reads(1040, 10));
  }

  before(async () => {
    server.migrations = files;
    dir = await mkdtemp(join(tmpdir(), "hum-restored-programs-"));
    zip = join(dir, "from.zip");
    h = await startSyncHarness({ now: () => time.now });
    ids = await programComments(h, time);
    await readings();
    await exported(h.pool, h.admin, zip);
  });
  after(async () => {
    await db?.close();
    await h?.close();
    await rm(dir, { recursive: true });
  });

  it("restores an export with a comment edit inside its Undo time", async () => {
    const back = await restoreInto(zip, h.admin);
    db = back.db;
    assert.ok(back.result.ok, JSON.stringify(back.result));
    api = services(db.app, undefined, undefined, () => time.now);
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: api,
    });
  });

  it("opens what was inside its Undo time again, and leaves every other proposal as it was", async () => {
    const reopened = [ids.inUndo, ids.inUndoEdit, reading.inUndo];
    const before = await table(h.pool, "agent_proposal");
    const pending = before.filter((p) => p.pending !== null);
    assert.deepEqual(pending.map((p) => p.id).sort(), [...reopened].sort());
    const edit = pending.find((p) => p.id === ids.inUndoEdit);
    assert.ok(edit?.confirm_reached_at);
    const settled = before.find((p) => p.id === ids.confirmedEdit);
    assert.ok(settled?.confirm_reached_at && settled.status === "confirmed");
    assert.deepEqual(
      await table(db.app, "agent_proposal"),
      before.map((p) =>
        reopened.includes(p.id as string)
          ? {
              ...p,
              pending: null,
              decision: null,
              decision_reason: null,
              decided_by: null,
              decided_at: null,
              undo_until: null,
              undo_held_until: null,
              confirm_reached_at: null,
            }
          : p,
      ),
    );
  });

  it("keeps each reading and comment with its author, source, ID and proposal", async () => {
    for (const name of ["meter_reading", "comment", "comment_version"])
      assert.deepEqual(
        await table(db.app, name),
        await table(h.pool, name),
        name,
      );
    const { rows } = await db.app.query(
      `SELECT r.value::int, r.source, r.created_by, p.id AS proposal, p.decided_by
       FROM meter_reading r LEFT JOIN agent_proposal p ON p.id = r.id ORDER BY 1`,
    );
    const { program, callers } = ids;
    assert.deepEqual(
      rows.map((r) => Object.values(r)),
      [
        [1000, "typed", callers.Priya?.id, null, null],
        [1000, "typed", callers.Priya?.id, null, null],
        [1010, "api", program, reading.confirmed, callers.Tess?.id],
        [1020, "api", program, null, null],
      ],
    );
  });

  it("sends and posts nothing again", async () => {
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await api.agentProposals.finalizeDue(), 0);
    const waiting = await db.app.query(
      "SELECT id FROM agent_proposal WHERE id = ANY($1::uuid[]) AND status = 'waiting'",
      [[ids.inUndo, ids.inUndoEdit, reading.inUndo, reading.waiting]],
    );
    assert.equal(waiting.rowCount, 4);
    assert.equal(
      await count(db.app, "hum_event WHERE dispatched_at IS NULL"),
      0,
    );
    assert.equal(await count(db.app, "mail_delivery WHERE outcome IS NULL"), 0);
    for (const name of [
      "hum_event",
      "mail_delivery",
      "notification",
      "comment_version",
      "meter_reading",
    ])
      assert.equal(await count(db.app, name), await count(h.pool, name), name);
  });

  it("lets a person confirm an edit that came back open, once", async () => {
    const tess = ids.callers.Tess?.id as string;
    const { organisation_id } = (
      await db.app.query("SELECT organisation_id FROM person WHERE id = $1", [
        tess,
      ])
    ).rows[0];
    const session = await withActor(db.app, tess, (tx) =>
      openSession(tx, organisation_id, tess, "web", randomUUID()),
    );
    await confirm(app, session, ids.inUndoEdit);
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await api.agentProposals.finalizeDue(), 1);
    assert.equal(await api.agentProposals.finalizeDue(), 0);
    const { rows } = await db.app.query(
      `SELECT v.id, v.body, v.created_by, p.decided_by FROM comment_version v
       JOIN agent_proposal p ON p.id = v.id WHERE v.comment_id = $1`,
      [ids.undoFirst],
    );
    assert.deepEqual(rows, [
      {
        id: ids.inUndoEdit,
        body: "Noise at both ends",
        created_by: ids.program,
        decided_by: tess,
      },
    ]);
  });

  for (const [what, table, id, patch] of [
    [
      "a program's comment on an asset",
      "comment",
      () => ids.granted,
      () => ({ work_order_id: null, asset_id: reading.asset }),
    ],
    [
      "an edit of a comment the program didn't write",
      "agent_proposal",
      () => ids.confirmedEdit,
      () => ({ comment_id: ids.byPerson }),
    ],
    [
      "a comment edit on another work order",
      "agent_proposal",
      () => ids.confirmedEdit,
      () => ({ work_order_id: ids.orders.order2 }),
    ],
    [
      "a reading for another asset's meter",
      "agent_proposal",
      () => reading.waiting,
      () => ({ meter_id: reading.elsewhere }),
    ],
  ] as const)
    it(`refuses ${what}`, async () => {
      const path = await editArchive(await readArchive(zip), dir, (m, all) => {
        const at = m.records[table]?.path as string;
        const rows = new TextDecoder()
          .decode(all.get(at))
          .trimEnd()
          .split("\n")
          .map((line) => objectOf(JSON.parse(line)));
        const row = rows.find((r) => r.id === id());
        assert.ok(row);
        Object.assign(row, patch());
        const text = rows.map((r) => `${JSON.stringify(r)}\n`).join("");
        replace(m, all, at, text);
      });
      const other = await restoreInto(path, h.admin);
      await other.db.close();
      assert.deepEqual(other.result, {
        ok: false,
        failure: { kind: "invalid_data" },
      });
    });
});

/** Takes an entry the older release didn't have out of a registry, until `back()`. */
function without(registry: object, key: string) {
  const entry = Object.getOwnPropertyDescriptor(registry, key);
  assert.ok(entry, key);
  Reflect.deleteProperty(registry, key);
  return () => Object.defineProperty(registry, key, entry);
}

const READINGS = "0172_meter_readings_from_keys.sql";
const COMMENTS = "0173_work_order_comments_from_keys.sql";
const RESTORES = files.filter((n) => /^0(179|180|199|211)_/.test(n));
const UNDO = "0169_import_undo.sql";
const SOURCES = "0171_import_sources.sql";

describe("packages from before 0171, 0172 or 0173 (#1487)", () => {
  let dir: string;
  before(async () => {
    server.migrations = files;
    dir = await mkdtemp(join(tmpdir(), "hum-restored-programs-"));
  });
  after(() => rm(dir, { recursive: true }));

  for (const [name, missing] of [
    [
      "main before import undo",
      [UNDO, SOURCES, READINGS, COMMENTS, ...RESTORES],
    ],
    ["main before all three", [SOURCES, READINGS, COMMENTS, ...RESTORES]],
    ["main with 0171 alone", [READINGS, COMMENTS, ...RESTORES]],
    ["main with 0172 alone", [SOURCES, COMMENTS, ...RESTORES]],
    ["main with 0172 and 0173 but not 0171", [SOURCES, ...RESTORES]],
    [
      "a Hum with every migration but these three",
      [SOURCES, READINGS, COMMENTS],
    ],
    ["the current Hum", []],
  ] as const)
    it(`restores one from ${name}`, async () => {
      const has = (n: string) => !(missing as readonly string[]).includes(n);
      const old = join(dir, name);
      await mkdir(old);
      for (const n of files.filter(has))
        await copyFile(join(migrationsDir, n), join(old, n));
      const from = await restoreDatabase(old);
      const back: (() => object)[] = [];
      let into: Awaited<ReturnType<typeof restoreInto>> | undefined;
      try {
        const setup = await services(from.app).auth.setup({
          organisation: { name: "Mill", units: "metric" },
          admin: {
            name: "Ena West",
            email: "ena@mill.example",
            password: "Sample access 42!",
          },
          site: {
            name: "Mill",
            code: "MILL",
            currency: "EUR",
            time_zone: "Europe/Berlin",
          },
          client: "web",
          device_id: randomUUID(),
        });
        assert.ok(setup.ok);
        const admin = setup.view.person.id;
        const readings = has(READINGS);
        const undo = has(UNDO);
        const sources = has(SOURCES);
        await from.admin.query(
          `BEGIN;
           SET LOCAL session_replication_role = replica;
           CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() AS agent,
             gen_random_uuid() AS key, gen_random_uuid() AS place, gen_random_uuid() AS asset,
             gen_random_uuid() AS meter, gen_random_uuid() AS saved, gen_random_uuid() AS live,
             gen_random_uuid() AS gone, gen_random_uuid() AS pump, gen_random_uuid() AS hall, s.id AS site, s.organisation_id AS org,
             '${admin}'::uuid AS admin FROM site s;
           INSERT INTO person (id, organisation_id, name) SELECT agent, org, 'Line Watch' FROM made;
           INSERT INTO agent (id, organisation_id) SELECT agent, org FROM made;
           INSERT INTO agent_key (id, organisation_id, agent_id, key_hash, last_four)
             SELECT key, org, agent, repeat('a', 64), 'A2BC' FROM made;
           INSERT INTO location (id, site_id, code, name) SELECT place, site, 'B2', 'Bay 2' FROM made;
           INSERT INTO asset (id, site_id, location_id, code, name) SELECT asset, site, place, 'BD-1', 'Belt drive' FROM made;
           INSERT INTO meter (id, site_id, asset_id, name, kind, unit)
             SELECT meter, site, asset, 'Run hours', 'hours', 'hr' FROM made;
           INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at, created_by)
             SELECT saved, site, meter, 1010, '${readings ? "api" : "typed"}', now(), agent::text FROM made;
           INSERT INTO agent_proposal (site_id, agent_id, agent_key_id, acting_role, acting_company, kind,
               proposed, reason, sources, pending, decided_by, decided_at, decision, undo_until
               ${readings ? ", asset_id, meter_id" : ""})
             SELECT site, agent, key, 'Technician', false, '${readings ? "meter_reading" : "create"}',
               '{}', 'Seen in the run log', '[]', pending, by, at, decision, until
               ${readings ? ", asset, meter" : ""}
             FROM made, LATERAL (VALUES (NULL, NULL::uuid, NULL::timestamptz, NULL::jsonb, NULL::timestamptz),
               ('confirm', admin, now(), '{}', now() + interval '10 seconds')) v(pending, by, at, decision, until);
           INSERT INTO import_batch (id, site_id, number, kind, file_name, headers, columns, digest, created_by
               ${undo ? ", undone_at, undone_by" : ""} ${sources ? ", sources" : ""})
             SELECT id, site, n, 'asset', 'pumps.csv', '["Name"]', '["name"]', repeat('0', 64), admin::text
               ${undo ? ", CASE WHEN n = 2 THEN now() END, CASE WHEN n = 2 THEN admin::text END" : ""}
               ${sources ? `, CASE WHEN n = 2 THEN '[{"name":"pumps.csv"},{"name":"halls.csv"}]'::jsonb END` : ""}
             FROM made, LATERAL (VALUES (live, 1), (gone, 2)) b(id, n);
           INSERT INTO import_batch_row (site_id, batch_id, position, rows, name, result, record_id, created_by)
             SELECT site, live, 0, '[2]', 'Belt drive', 'new', asset, admin::text FROM made;
           ${
             undo
               ? `INSERT INTO import_batch_row (site_id, batch_id, position, rows, name, result, record_id, created_by)
                    SELECT site, gone, 0, '[2]', 'Old pump', 'new', pump, admin::text FROM made;
                  INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason, created_by)
                    SELECT site, gone, pump, 'retired', admin::text FROM made;`
               : ""
           }
           INSERT INTO location (id, site_id, code, name ${sources ? ", undone_at" : ""})
             SELECT hall, site, 'H1', 'Hall 1' ${sources ? ", now()" : ""} FROM made;
           INSERT INTO asset (id, site_id, location_id, code, name, state ${undo ? ", undone_at" : ""})
             SELECT pump, site, hall, 'P-1', 'Old pump', 'retired' ${undo ? ", now()" : ""} FROM made;
           ${
             sources
               ? `INSERT INTO import_batch_row (site_id, batch_id, position, rows, name, result, reason, record_id, created_by, kind, origins)
                    SELECT site, gone, n, rows, label, result, reason, CASE WHEN n = 1 THEN hall END, admin::text, kind,
                      jsonb_build_array(jsonb_build_object('source', 'halls.csv', 'row', n + 1))
                    FROM made, LATERAL (VALUES (1, '[2]'::jsonb, 'Hall 1', 'new', NULL::jsonb, 'location'),
                      (2, '[3]', 'Meter', 'left_out', '{"code":"left_out"}', NULL)) r(n, rows, label, result, reason, kind);
                  INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason, created_by)
                    SELECT site, gone, hall, 'linked', admin::text FROM made;`
               : ""
           }
           COMMIT`,
        );
        const csv = (name: string) => {
          const copy = CSV_COPIES.find((c) => c.table === name)?.columns;
          assert.ok(copy);
          return copy;
        };
        if (!has("0179_restore_completion.sql"))
          back.push(without(LEFT_OUT, "restore_completion"));
        if (!undo) {
          back.push(without(EXPORT_RECORDS, "import_batch_kept"));
          back.push(without(csv("asset"), "undone_at"));
        }
        if (!sources) back.push(without(csv("location"), "undone_at"));
        const path = join(dir, `${name}.zip`);
        await exported(from.app, admin, path);
        for (const put of back.splice(0)) put();

        const dated = await editArchive(await readArchive(path), old, (m) => {
          m.made_at = "2026-12-05T22:45:10.250Z";
        });
        into = await restoreInto(dated, admin);
        // It ends with the comparison of the whole schema with a new one.
        assert.deepEqual(into.result.ok, true, JSON.stringify(into.result));
        const { rows } = await into.db.app.query(
          "SELECT name FROM schema_migration ORDER BY name",
        );
        assert.deepEqual(
          rows.map((r) => r.name),
          files,
        );
        assert.deepEqual(
          await table(into.db.app, "meter_reading"),
          await table(from.app, "meter_reading"),
        );
        const added: Record<string, Row> = {
          location: { undone_at: null },
          asset: { undone_at: null },
          import_batch: { undone_at: null, undone_by: null, sources: null },
          import_batch_row: { kind: null, origins: null },
          person: {},
          site: {},
        };
        for (const [name, columns] of Object.entries(added))
          assert.deepEqual(
            await table(into.db.app, name),
            (await table(from.app, name)).map((r) => ({ ...columns, ...r })),
            name,
          );
        const kept = async (pool: pg.Pool) =>
          (
            await pool.query(
              "SELECT to_jsonb(k) AS row FROM import_batch_kept k ORDER BY record_id",
            )
          ).rows;
        assert.deepEqual(
          await kept(into.db.app),
          undo ? await kept(from.app) : [],
        );

        const api = services(into.db.app);
        const signIn = (password: string) =>
          api.auth.signIn({
            email: "ena@mill.example",
            password,
            client: "phone",
            device_id: randomUUID(),
          });
        assert.ok(!(await signIn("Sample access 42!")).ok);
        const signedIn = await signIn("Sample restore phrase 77!");
        assert.ok(signedIn.ok);
        assert.equal(signedIn.view.person.id, admin);
        const [site] = await table(from.app, "site");
        const page = await createApp({
          checkDatabase: async () => ({ version: "test" }),
          services: api,
        }).request(
          `http://hum.test/api/sites/${site?.id}/audit?kind=Settings`,
          {
            headers: callHeaders({ authorization: `Bearer ${signedIn.token}` }),
          },
        );
        const [entry] = parseAuditPage(await page.json()).entries;
        assert.deepEqual(
          [entry?.action, entry?.actorName, entry?.fields],
          [
            "Restored from an export",
            "Ena West",
            [
              {
                name: "Went back to",
                before: null,
                after: "5 Dec 2026, 23:45",
              },
            ],
          ],
        );

        const empty = {
          meter_id: null,
          returned_as: null,
          comment_id: null,
          confirm_reached_at: null,
        };
        const decided = {
          pending: null,
          decided_by: null,
          decided_at: null,
          decision: null,
          undo_until: null,
        };
        assert.deepEqual(
          await table(into.db.app, "agent_proposal"),
          (await table(from.app, "agent_proposal")).map((p) => ({
            ...empty,
            ...p,
            ...decided,
          })),
        );
      } finally {
        for (const put of back) put();
        await into?.db.close();
        await from.close();
      }
    });
});
