import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { dropDatabase } from "@hum/db/testing";
import {
  AGENT_WRITES_HEADER,
  type AuditEntryView,
  agentWrites,
  COMMENT_EDIT_MS,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { type Answer, errorOf, objectOf, read } from "./answers.ts";
import { type ProgramComments, programComments } from "./program-comments.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// A program's comments and proposals after a real backup and restore, as
// README.md runs one: `pg_dump -Fc`, `pg_restore --exit-on-error` into a new,
// empty database, then a new install identity (#1473, #1487). `psql` runs what
// `pg_restore` writes, stopping at the first error. Invented data.

const bin = (name: string) => path.join(findPostgresBin() ?? "", name);
/**
 * PostgreSQL 17 and later programs set `transaction_timeout` to its default
 * first, which a 16 server refuses. Every other line stays.
 */
const loadable = (sql: string) =>
  sql.replace(/^SET transaction_timeout = 0;\n/m, "");
const urlOf = (pool: pg.Pool, database?: string): string => {
  const url = new URL(pool.options.connectionString as string);
  if (database) url.pathname = `/${database}`;
  return url.toString();
};

/** Every row of every table, as one digest each, and the change counter. */
async function contentOf(pool: pg.Pool): Promise<Record<string, string>> {
  const { rows: tables } = await pool.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
  );
  const content: Record<string, string> = {};
  for (const { name } of tables) {
    const { rows } = await pool.query<{ said: string }>(
      `SELECT count(*) || ' ' || coalesce(md5(string_agg(to_jsonb(t)::text, E'\\n'
         ORDER BY to_jsonb(t)::text)), '') AS said FROM "${name}" t`,
    );
    content[name] = rows[0]?.said as string;
  }
  const { rows } = await pool.query("SELECT last_value FROM hum_sync_seq");
  content.hum_sync_seq = String(rows[0].last_value);
  return content;
}

/**
 * Every check, trigger and function, as the database would write it again.
 * A dump nests a check's ANDs another way, so brackets don't count.
 */
const rulesOf = async (pool: pg.Pool) =>
  (
    await pool.query<{ name: string; made: string }>(
      `SELECT conrelid::regclass || '.' || conname AS name,
         pg_get_constraintdef(oid) || ' ' || convalidated AS made
       FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype <> 't'
       UNION ALL SELECT tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid) || tgenabled::text
       FROM pg_trigger WHERE NOT tgisinternal
       UNION ALL SELECT p.oid::regprocedure::text, pg_get_functiondef(p.oid)
       FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
       WHERE p.pronamespace = 'public'::regnamespace AND l.lanname IN ('sql', 'plpgsql')
       ORDER BY 1, 2`,
    )
  ).rows.map(({ name, made }) => ({ name, made: made.replace(/[()]/g, "") }));

describe("a program's comments after a backup and restore (#1473)", () => {
  const time = { now: Date.now() };
  const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-restore-"));
  const archive = path.join(dir, "hum.dump");
  const script = path.join(dir, "hum.sql");
  let h: SyncHarness;
  let ids: ProgramComments;
  let copy: pg.Pool;
  let copyApp: pg.Pool;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let contentBefore: Record<string, string>;
  let contentAfter: Record<string, string>;
  let trailBefore: Answer;
  let listing: string[];
  let stamp: Date;

  async function send(
    on: { request: SyncHarness["app"]["request"] },
    who: string,
    method: string,
    to: string,
    body?: object,
  ): Promise<Answer> {
    const res = await on.request(`http://hum.test${to}`, {
      method,
      headers: callHeaders({
        ...h.bearer(ids.callers[who]?.secret as string),
        [AGENT_WRITES_HEADER]: agentWrites.join(),
      }),
      ...(body && { body: JSON.stringify(body) }),
    });
    return {
      from: `${who}: ${method} ${to}`,
      status: res.status,
      body: await res.json(),
    };
  }
  /** What the site's audit trail says of comments. */
  async function trail(on: Parameters<typeof send>[0]): Promise<Answer> {
    const page = await send(
      on,
      "Ada",
      "GET",
      `/api/sites/${ids.site}/audit?kind=Comments`,
    );
    assert.equal(page.status, 200);
    assert.equal(objectOf(page.body, page.from).nextCursor, null);
    return page;
  }
  const rawEntries = ({ from, body }: Answer) => objectOf(body, from).entries;
  const entriesOf = (page: Answer) => read(page, parseAuditPage).entries;
  const row = async (id: string) =>
    (await copy.query("SELECT * FROM agent_proposal WHERE id = $1", [id]))
      .rows[0];
  const versions = async (comment: string) =>
    (
      await copy.query(
        "SELECT kind, body, created_by, author_name FROM comment_version WHERE comment_id = $1 ORDER BY number",
        [comment],
      )
    ).rows.map((v) => [v.kind, v.body, v.created_by, v.author_name]);

  /** An import undone (#1478): one asset gone, a Retired one kept, and the one it sits under. */
  async function undoneImport() {
    const ask = async (method: string, to: string, body?: object) => {
      const res = await send(h.app, "Ada", method, to, body);
      assert.ok(res.status < 300, `${res.from}: ${JSON.stringify(res.body)}`);
      return res;
    };
    const imports = `/api/sites/${ids.site}/imports`;
    const file = {
      file_name: "assets.csv",
      file: Buffer.from(
        "ID,Name,Location,Under\nA1,Coil press,Bay 2,\nA2,Coil pump,Bay 2,Coil press\nA3,Quench fan,Bay 2,\n",
      ).toString("base64"),
      mapping: {
        kind: "asset",
        columns: [null, "name", "location", "parent"],
        identify: 0,
      },
    } as const;
    const { digest } = read(
      await ask("POST", `${imports}/preview`, file),
      parseImportPreview,
    );
    const { id, outcomes } = read(
      await ask("POST", imports, { ...file, id: randomUUID(), digest }),
      parseImportReport,
    );
    const pump = outcomes.find((o) => o.source_id === "A2")?.record_id;
    await ask("POST", `/api/assets/${pump}/retire`, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
    const undo = read(
      await ask("GET", `${imports}/${id}/undo`),
      parseImportUndo,
    );
    assert.ok(undo.state === "ready", undo.state);
    await ask("POST", `${imports}/${id}/undo`, { digest: undo.digest });
  }

  before(async () => {
    h = await startSyncHarness({ now: () => time.now });
    ids = await programComments(h, time);
    await undoneImport();
    trailBefore = await trail(h.app);
    contentBefore = await contentOf(h.pool);

    execFileSync(bin("pg_dump"), ["-Fc", "-f", archive, "-d", urlOf(h.pool)]);
    listing = execFileSync(bin("pg_restore"), ["--list", archive])
      .toString("utf8")
      .split("\n");
    await h.pool.query(`CREATE DATABASE ${name} TEMPLATE template0`);
    copy = new pg.Pool({ connectionString: urlOf(h.pool, name) });
    execFileSync(bin("pg_restore"), ["--exit-on-error", "-f", script, archive]);
    fs.writeFileSync(script, loadable(fs.readFileSync(script, "utf8")));
    const loaded = spawnSync(
      bin("psql"),
      ["-Xq", "-v", "ON_ERROR_STOP=1", "-d", urlOf(h.pool, name), "-f", script],
      { encoding: "utf8" },
    );
    assert.deepEqual([loaded.status, loaded.stderr], [0, ""]);
    contentAfter = await contentOf(copy);
    stamp = (await row(ids.inUndoEdit)).confirm_reached_at;

    await copy.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    copyApp = new pg.Pool({ connectionString: urlOf(h.appPool, name) });
    const { relay: _, ...rest } = services(
      copyApp,
      undefined,
      undefined,
      () => time.now,
    );
    proposals = rest.agentProposals;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: rest,
    });
  });
  after(async () => {
    await copyApp?.end();
    await copy?.end();
    if (h) await dropDatabase(h.pool, name);
    for (const file of [archive, script])
      if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
    await h?.close();
  });

  it("loads every row and every rule as they were", async () => {
    assert.deepEqual(contentAfter, contentBefore);
    assert.match(contentAfter.agent_proposal ?? "", /^19 /);
    assert.match(contentAfter.import_batch_kept ?? "", /^2 /);
    const rules = await rulesOf(copy);
    assert.deepEqual(rules, await rulesOf(h.pool));
    for (const rule of [
      "agent_proposal.agent_proposal_comment",
      "agent_proposal.agent_proposal_confirm_reached",
      "agent_proposal.agent_proposal_closed_as_check",
      "agent_proposal.agent_proposal_kind_check",
      "agent_grant.agent_grant_action_check",
    ])
      assert.match(rules.find((r) => r.name === rule)?.made ?? "", / true$/);
  });

  it("loads rows before any of 0169's or 0173's triggers is there to run", () => {
    const place = (part: string) =>
      listing.findIndex((line) => line.includes(part));
    const lastRows = listing.findLastIndex((line) => / TABLE DATA /.test(line));
    for (const trigger of [
      "TRIGGER public agent_proposal hum_agent_proposal_comment",
      "TRIGGER public comment hum_comment_program_scope",
      "TRIGGER public agent_proposal hum_undone_link",
      "TRIGGER public comment hum_undone_link",
      "TRIGGER public import_batch_kept hum_add_only_no_change",
    ])
      assert.ok(place(trigger) > lastRows, trigger);
  });

  it("shows each post once in the trail, with its own program, grant or confirmer", async () => {
    const now = await trail(app);
    assert.deepEqual(rawEntries(now), rawEntries(trailBefore));
    const field = (entry: AuditEntryView, name: string) =>
      entry.fields.find((f) => f.name === name)?.after ?? null;
    const said = (words: string) =>
      entriesOf(now)
        .filter((e) => field(e, "Comment") === words)
        .map((e) => [
          e.action,
          e.actorName,
          e.underGrant ?? null,
          field(e, "Confirmed by"),
          field(e, "Edited and confirmed by"),
        ]);
    const grant = ["Comment on work orders"];
    assert.deepEqual(said("Belt slips again. @Owen Sample"), [
      ["Comment posted", "Line Watch", grant, null, null],
    ]);
    assert.deepEqual(said("Belt looks worn. @Owen Sample"), [
      ["Comment posted", "Line Watch", null, "Tess Sample", null],
    ]);
    assert.deepEqual(said(ids.better), [
      ["Comment posted", "Line Watch", null, null, "Tess Sample"],
    ]);
  });

  it("can't confirm an edit whose 15 minutes are over", async () => {
    assert.equal((await row(ids.oldEdit)).status, "waiting");
    const late = await send(
      app,
      "Tess",
      "POST",
      `/api/agent-proposals/${ids.oldEdit}/confirm`,
      { seen: { comment: 1 } },
    );
    assert.deepEqual(
      [late.status, errorOf(late)],
      [409, "comment_edit_window"],
    );
    const { status, closed_as } = await row(ids.oldEdit);
    assert.deepEqual([status, closed_as], ["closed", "comment_edit_window"]);
    assert.equal((await versions(ids.old)).length, 1);
  });

  it("saves what a person confirmed before the backup once, though the restore took longer than 15 minutes", async () => {
    // The 15 minutes run out: the comment and the confirm of its edit both age.
    const db = await copy.connect();
    const aged = COMMENT_EDIT_MS + 60_000;
    try {
      await db.query("BEGIN");
      await db.query("SET LOCAL session_replication_role = replica");
      await db.query(
        "UPDATE comment SET created_at = created_at - $2 * interval '1 millisecond' WHERE id = $1",
        [ids.undoFirst, aged],
      );
      await db.query(
        "UPDATE agent_proposal SET confirm_reached_at = confirm_reached_at - $2 * interval '1 millisecond' WHERE id = $1",
        [ids.inUndoEdit, aged],
      );
      await db.query("COMMIT");
    } finally {
      db.release();
    }
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await proposals.finalizeDue(), 2);
    assert.equal(await proposals.finalizeDue(), 0);

    const words = "Bearing is hot, 82 °C. @Owen Sample";
    const program = [ids.program, "Line Watch"];
    assert.deepEqual(await versions(ids.inUndo), [["post", words, ...program]]);
    assert.deepEqual(await versions(ids.undoFirst), [
      ["post", "Noise at the drive end", ...program],
      ["edit", "Noise at both ends", ...program],
    ]);
    const saved = await row(ids.inUndoEdit);
    assert.equal(saved.status, "confirmed");
    assert.equal(saved.confirm_reached_at.getTime(), stamp.getTime() - aged);
    assert.equal(saved.decided_by, ids.callers.Tess?.id);
    assert.equal((await row(ids.inUndo)).confirm_reached_at, null);
    // The install the backup came from is untouched.
    const { rows } = await h.pool.query("SELECT 1 FROM comment WHERE id = $1", [
      ids.inUndo,
    ]);
    assert.deepEqual(rows, []);

    const posts = entriesOf(await trail(app)).filter(
      (e) =>
        e.action === "Comment posted" &&
        JSON.stringify(e.fields).includes(words),
    );
    assert.equal(posts.length, 1);
    assert.match(JSON.stringify(posts[0]?.fields), /Tess Sample/);
  });

  it("lets the program withdraw an old comment, and never edit one late, even under its grant", async () => {
    const granted = await send(
      app,
      "Ada",
      "PUT",
      `/api/agents/${ids.program}/grants`,
      { site_id: ids.site, action: "commentOnWorkOrders", on: true },
    );
    assert.equal(granted.status, 200);
    const at = `/api/work-orders/${ids.orders.order2}/comments/${ids.old}`;
    const late = await send(app, "Line Watch", "PATCH", at, {
      body: "Too late",
      reason: "The first words named the wrong belt",
    });
    assert.deepEqual(
      [late.status, errorOf(late)],
      [409, "comment_edit_window"],
    );
    const gone = await send(app, "Line Watch", "POST", `${at}/withdraw`);
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.deepEqual(
      (await versions(ids.old)).map(([kind]) => kind),
      ["post", "withdraw"],
    );
  });
});
