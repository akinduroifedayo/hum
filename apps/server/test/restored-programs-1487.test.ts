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
  labelToken,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
} from "@hum/session";
import type pg from "pg";
import { createApp } from "../src/app.ts";
import { openSession } from "../src/auth.ts";
import {
  CSV_COPIES,
  EXPORT_RECORDS,
  LEFT_OUT,
} from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { validateLoaded } from "../src/restore-finish.ts";
import { type LoadResult, loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { type Answer, objectOf, proposalIn, read } from "./answers.ts";
import {
  dropStopPermission,
  standInStopPermission,
} from "./before-stop-permission.ts";
import { type ProgramComments, programComments } from "./program-comments.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0200,
  editArchive,
  exported,
  exportsBefore0226,
  limits,
  readArchive,
  replace,
  server,
  standInRestoreOff,
  WEBHOOK_MIGRATIONS,
  withoutWebhooks,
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
  const raised = { confirmed: "", granted: "", byPerson: "", triage: "" };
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
    const res = await on.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders({
          ...h.bearer(secret),
          [AGENT_WRITES_HEADER]: agentWrites.join(),
        }),
        ...(body && { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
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

  /** One a person confirmed, one sent under a grant, and a person's own that a program triaged. */
  async function requests() {
    const secret = (who: string) => ids.callers[who]?.secret as string;
    const raise = () =>
      send(
        h.app,
        secret("Line Watch"),
        "POST",
        `/api/sites/${ids.site}/requests`,
        {
          asset_id: reading.asset,
          description: "Belt drive is running hot",
          reason: "Over its limit for 20 minutes",
        },
      );
    raised.confirmed = proposalIn(await raise());
    await confirm(h.app, secret("Tess"), raised.confirmed);
    await send(
      h.app,
      secret("Ada"),
      "PUT",
      `/api/agents/${ids.program}/grants`,
      { site_id: ids.site, action: "sendAppRequest", on: true },
    );
    raised.granted = read(
      await raise(),
      parseAgentWrittenAnswer,
    ).written.record_id;
    raised.byPerson = randomUUID();
    await send(h.app, secret("Tess"), "POST", "/api/requester/requests", {
      id: raised.byPerson,
      label: labelToken({ kind: "asset", id: reading.asset as string }),
      description: "Guard is loose",
      photos: [],
    });
    const desk = read(
      await send(h.app, secret("Ada"), "POST", "/api/agents", {
        kind: "integration",
        name: "Desk Watch",
        acts_for_id: null,
        sites: [{ site_id: ids.site, roles: ["Planner"] }],
        company_role: null,
      }),
      parseAgentWithKey,
    );
    raised.triage = proposalIn(
      await send(
        h.app,
        desk.key.key,
        "POST",
        `/api/requests/${raised.byPerson}/decision`,
        {
          kind: "reject",
          requester_reason: "Fixed on the night shift.",
          reason: "The guard was refitted",
        },
      ),
    );
    // Its Undo ends before those left open, as in `readings`.
    const now = time.now;
    time.now -= 2 * REVIEW_UNDO_GRACE_MS;
    await confirm(h.app, secret("Priya"), raised.triage);
    time.now = now;
    const due = services(h.appPool, undefined, undefined, () => time.now);
    assert.equal(await due.agentProposals.finalizeDue(), 1);
  }

  before(async () => {
    server.migrations = files;
    dir = await mkdtemp(join(tmpdir(), "hum-restored-programs-"));
    zip = join(dir, "from.zip");
    h = await startSyncHarness({ now: () => time.now });
    ids = await programComments(h, time);
    await readings();
    await requests();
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

  it("keeps who raised each request, and refuses a confirmed one that isn't the program's", async () => {
    const { rows } = await db.app.query(
      `SELECT r.id, r.created_by, p.id AS proposal, p.kind, p.status FROM request r
       LEFT JOIN agent_proposal p ON p.request_id = r.id`,
    );
    const { program, callers } = ids;
    const { confirmed, granted, byPerson, triage } = raised;
    const tess = callers.Tess?.id;
    assert.deepEqual(
      new Map(rows.map(({ id, ...row }) => [id, Object.values(row)])),
      new Map([
        [confirmed, [program, confirmed, "request_create", "confirmed"]],
        [granted, [program, null, null, null]],
        [byPerson, [tess, triage, "triage", "confirmed"]],
      ]),
    );

    const org = (await db.app.query("SELECT id FROM organisation")).rows[0].id;
    const authored = "UPDATE request SET created_by = $2 WHERE id = $1";
    const paired = "UPDATE agent_proposal SET request_id = $2 WHERE id = $1";
    for (const [what, sql, params] of [
      ["a person's name on it", authored, [confirmed, tess]],
      ["nobody's name on it", authored, [confirmed, ""]],
      ["a person's request", paired, [confirmed, byPerson]],
      ["another of the program's requests", paired, [confirmed, granted]],
    ] as const) {
      const client = await db.admin.connect();
      try {
        await client.query("BEGIN; SET LOCAL session_replication_role=replica");
        assert.equal((await client.query(sql, [...params])).rowCount, 1);
        await assert.rejects(
          validateLoaded(client, org, h.admin),
          { failure: { kind: "invalid_data" } },
          what,
        );
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    }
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
const RESTORES = files.filter((n) => /^0(179|180|199|200|211)_/.test(n));
const UNDO = "0169_import_undo.sql";
const SOURCES = "0171_import_sources.sql";

describe("packages from before 0172 or 0173 (#1487)", () => {
  let dir: string;
  before(async () => {
    server.migrations = files;
    dir = await mkdtemp(join(tmpdir(), "hum-restored-programs-"));
  });
  after(() => rm(dir, { recursive: true }));

  for (const [name, missing] of [
    ["main before both", [UNDO, SOURCES, READINGS, COMMENTS, ...RESTORES]],
    ["main with 0172 alone", [UNDO, SOURCES, COMMENTS, ...RESTORES]],
    ["main before the restore", RESTORES],
    ["a Hum before 0171 alone", [SOURCES]],
    ["a Hum with every migration but these two", [READINGS, COMMENTS]],
    ["the current Hum", []],
  ] as const)
    it(`restores one from ${name}`, async () => {
      const omitted = new Set<string>(missing);
      // Every release before the current one is from before webhooks.
      if (omitted.size > 0) for (const n of WEBHOOK_MIGRATIONS) omitted.add(n);
      // 0209 checks 0172/0173 links and 0210 follows it. 0212, 0213, 0214, 0217
      // and 0228 extend 0171's row format, and 0224 replaces its link guard. No
      // release from before 0171 has 0226, 0227, 0231, 0245, 0258, 0262 or 0277.
      if (omitted.has(COMMENTS)) {
        omitted.add("0209_work_order_status_from_keys.sql");
        omitted.add("0210_requests_from_keys.sql");
      }
      if (omitted.has(SOURCES)) {
        omitted.add("0212_import_parts.sql");
        omitted.add("0213_import_people.sql");
        omitted.add("0214_import_meters_and_pms.sql");
        omitted.add("0217_import_refresh.sql");
        omitted.add("0224_import_refresh_undo.sql");
        omitted.add("0226_work_order_import.sql");
        omitted.add("0227_work_order_import_undo.sql");
        omitted.add("0228_import_work_orders.sql");
        omitted.add("0231_reimport_cancelled_work_orders.sql");
        omitted.add("0236_import_part_refresh.sql");
        omitted.add("0238_import_equipment_refresh.sql");
        omitted.add("0239_import_work_order_refresh.sql");
        omitted.add("0245_failed_component.sql");
        omitted.add("0256_part_shortage_fill.sql");
        // Reads what 0227 adds to a work order.
        omitted.add("0257_checklist_findings.sql");
        omitted.add("0258_stop_without_work_order.sql");
        omitted.add("0260_checklist_first_answer.sql");
        omitted.add("0262_stop_classification.sql");
        omitted.add("0277_stop_answer_reports.sql");
        omitted.add("0278_stop_rulings.sql");
        omitted.add("0279_stop_correction_version.sql");
      }
      const has = (n: string) => !omitted.has(n);
      const old = join(dir, name);
      await mkdir(old);
      for (const n of files.filter(has))
        await copyFile(join(migrationsDir, n), join(old, n));
      const from = await restoreDatabase(old);
      const back: (() => unknown)[] = [];
      let into: Awaited<ReturnType<typeof restoreInto>> | undefined;
      try {
        const stops = has("0258_stop_without_work_order.sql");
        if (!stops) await standInStopPermission(from.owner);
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
        await from.admin.query(
          `BEGIN;
           SET LOCAL session_replication_role = replica;
           CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() AS agent,
             gen_random_uuid() AS key, gen_random_uuid() AS place, gen_random_uuid() AS asset,
             gen_random_uuid() AS meter, gen_random_uuid() AS saved, s.id AS site, s.organisation_id AS org,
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
           COMMIT`,
        );
        const undoneAt = (table: string) => {
          const csv = CSV_COPIES.find((c) => c.table === table)?.columns;
          assert.ok(csv);
          back.push(without(csv, "undone_at"));
        };
        if (!has("0183_webhooks.sql")) back.push(withoutWebhooks());
        const restores = has("0179_restore_completion.sql");
        if (!restores) {
          back.push(without(LEFT_OUT, "restore_completion"));
          await standInRestoreOff(from.owner);
        }
        if (!has(UNDO)) {
          back.push(without(EXPORT_RECORDS, "import_batch_kept"));
          undoneAt("asset");
        }
        if (!has(SOURCES)) {
          undoneAt("location");
          back.push(
            without(EXPORT_RECORDS, "import_batch_refresh"),
            without(EXPORT_RECORDS, "import_batch_missing"),
            exportsBefore0226(),
          );
        }
        if (!stops) {
          await dropStopPermission(from.owner);
          back.push(without(EXPORT_RECORDS, "stop_observation"));
          back.push(without(EXPORT_RECORDS, "stop_answer"));
          back.push(without(EXPORT_RECORDS, "site_stop_reasons"));
        }
        let path = join(dir, `${name}.zip`);
        await exported(from.app, admin, path);
        if (!restores)
          path = await editArchive(await readArchive(path), dir, before0200);
        for (const put of back.splice(0)) put();

        into = await restoreInto(path, admin);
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
