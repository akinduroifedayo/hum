import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, it, type TestContext } from "node:test";
import { updateRecord } from "@hum/db";
import { dropDatabase, freshDatabase } from "@hum/db/testing";
import pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { sumUpUpgrade } from "../src/approval-summary.ts";
import {
  APPROVAL_UPGRADE_ACTOR,
  holdWorkFromBefore,
} from "../src/approval-upgrade.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { runPmSweep } from "../src/pms.ts";
import { jobBefore, upgrade } from "./approval-before.ts";
import { approve, ask, good, latest } from "./approval-calls.ts";
import {
  answer,
  as,
  call,
  h,
  id,
  ok,
  press,
  rule,
  rules,
  site,
  start,
  textAt,
  WAITING,
  writeAs,
} from "./approval-harness.ts";
import { approvalEvents, dispatch, feed } from "./approval-post.ts";
import { restoreApprovalBackup } from "./approval-restore.ts";

// What the upgrade held (#1481), through a backup, a full export, an older
// Hum and the work raised after it. Invented data.

const SUMMARY = "approval_upgrade_summary";
const costly = () => rule("Costly work", { cost_over: 2500 });
const urlOf = (pool: pg.Pool, database?: string) => {
  const url = new URL(String(pool.options.connectionString));
  if (database) url.pathname = `/${database}`;
  return url.toString();
};
const held = async (pool: pg.Pool) =>
  (
    await pool.query<{ row: unknown }>(
      "SELECT to_jsonb(a) AS row FROM work_order_approval a WHERE state = 'waiting' ORDER BY id",
    )
  ).rows.map(({ row }) => row);
const summaries = async (pool: pg.Pool) =>
  (
    await pool.query<{ approvals: Record<string, string[]> }>(
      `SELECT payload -> 'approvals' AS approvals FROM hum_event WHERE kind = $1
       ORDER BY created_at, id`,
      [SUMMARY],
    )
  ).rows.map(({ approvals }) => Object.keys(approvals).sort());
const told = async (pool: pg.Pool) =>
  (
    await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM notification WHERE kind = $1",
      [SUMMARY],
    )
  ).rows[0]?.n;

beforeEach(async () => {
  for (const { id } of (await rules("GET")).rules)
    await rules("DELETE", `/${id}`);
  await sumUpUpgrade(h.appPool);
  await dispatch();
});

/** Backs the database up and restores it beside it, with a new sync identity (README.md). */
async function restored(t: TestContext): Promise<[pg.Pool, pg.Pool]> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-upgrade-"));
  const file = path.join(dir, "hum.dump");
  const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
  const bin = (tool: string) => path.join(findPostgresBin() ?? "", tool);
  execFileSync(bin("pg_dump"), ["-Fc", "-f", file, "-d", urlOf(h.pool)]);
  await h.pool.query(`CREATE DATABASE ${name} TEMPLATE template0`);
  const copy = new pg.Pool({ connectionString: urlOf(h.pool, name) });
  const app = new pg.Pool({ connectionString: urlOf(h.appPool, name) });
  t.after(async () => {
    await app.end();
    await copy.end();
    await dropDatabase(h.pool, name);
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  restoreApprovalBackup(bin, file, urlOf(h.pool, name));
  await copy.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  return [copy, app];
}
/** A server's start on that database: holds, sums up, and hands events on. */
async function startOn(app: pg.Pool) {
  const { held } = await holdWorkFromBefore(app);
  const written = await sumUpUpgrade(app);
  await dispatchEvents(app, { mailer: null, enqueuePush: async () => {} });
  return { held, written };
}

it("comes back from a backup taken before, between or after, with each job held and told of once", async (t) => {
  await costly();
  const orders = [await jobBefore(5200), await jobBefore(6000)];
  const [olderCopy, older] = await restored(t);
  assert.deepEqual(await upgrade(), { held: 2, started: 0, unknown: [] });
  const [betweenCopy, between] = await restored(t);
  const [was, count] = [await told(h.pool), (await summaries(h.pool)).length];
  assert.equal(await sumUpUpgrade(h.appPool), 1);
  await dispatch();
  const [afterCopy, after] = await restored(t);
  const ours = await held(h.pool);
  const named = (await summaries(h.pool)).at(-1);

  // Restoring alone holds, writes and tells nothing.
  assert.equal(await told(olderCopy), was);
  assert.equal(await told(betweenCopy), was);
  assert.equal((await summaries(betweenCopy)).length, count);
  assert.deepEqual(await held(betweenCopy), ours);
  assert.deepEqual(await held(afterCopy), ours);

  assert.deepEqual(await startOn(older), { held: 2, written: 1 });
  assert.deepEqual(await startOn(between), { held: 0, written: 1 });
  assert.deepEqual((await summaries(betweenCopy)).at(-1), named);
  assert.deepEqual(await startOn(after), { held: 0, written: 0 });
  for (const [copy, app] of [
    [olderCopy, older],
    [betweenCopy, between],
    [afterCopy, after],
  ] as const) {
    assert.deepEqual(await startOn(app), { held: 0, written: 0 });
    assert.equal((await held(copy)).length, orders.length);
    assert.equal((await summaries(copy)).length, count + 1);
    // The approver and the backup, once each.
    assert.equal(await told(copy), Number(was) + 2);
  }
});

/** The records of a full export of the whole Hum, by type. */
async function exported(t: TestContext, last: string | null = null) {
  await ok(
    call("Admin", "POST", "/api/full-exports", { site_id: null, after: last }),
  );
  await h.fullExports.idle();
  const page = await ok(call("Admin", "GET", "/api/full-exports"));
  assert.equal(textAt(page, "latest", "state"), "ready");
  const res = await h.app.request(
    `http://hum.test/api/full-exports/${textAt(page, "latest", "id")}/file`,
    { headers: as("Admin") },
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-upgrade-"));
  const zip = path.join(dir, "package.zip");
  fs.writeFileSync(zip, new Uint8Array(await res.arrayBuffer()));
  t.after(() => {
    fs.unlinkSync(zip);
    fs.rmdirSync(dir);
  });
  const read = (type: string): Record<string, unknown>[] =>
    execFileSync("unzip", ["-p", zip, `records/${type}.jsonl`], {
      maxBuffer: 256 * 1024 * 1024,
    })
      .toString("utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  return { read, export: textAt(page, "latest", "id") };
}

it("is whole in a full export, before the summary and after it, and reads back", async (t) => {
  await costly();
  const order = await jobBefore(5200);
  const before = await exported(t);
  assert.ok(
    !before.read("work_order_approval").some((r) => r.work_order_id === order),
  );
  await upgrade();
  const between = await exported(t, before.export);
  await sumUpUpgrade(h.appPool);
  const after = await exported(t, between.export);
  const { id: approval } = await latest(order);
  for (const { read } of [between, after]) {
    const rows = read("work_order_approval");
    const row = rows.find(({ work_order_id }) => work_order_id === order);
    assert.deepEqual(
      [row?.id, row?.state, row?.created_by],
      [approval, "waiting", APPROVAL_UPGRADE_ACTOR],
    );
    const names = read("hum_event").some(
      ({ kind, payload }) =>
        kind === SUMMARY && JSON.stringify(payload).includes(approval),
    );
    assert.equal(names, read === after.read);
    const { pool: empty, close } = await freshDatabase();
    const into = await empty.connect();
    try {
      await into.query("SET session_replication_role = replica");
      await into.query(
        "INSERT INTO work_order_approval SELECT * FROM jsonb_populate_recordset(NULL::work_order_approval, $1::jsonb)",
        [JSON.stringify(rows)],
      );
      const { rows: loaded } = await into.query<{ row: unknown }>(
        "SELECT to_jsonb(a) AS row FROM work_order_approval a ORDER BY id",
      );
      const { rows: ours } = await h.pool.query<{ row: unknown }>(
        "SELECT to_jsonb(a) AS row FROM work_order_approval a ORDER BY id",
      );
      assert.deepEqual(loaded, ours);
    } finally {
      into.release(true);
      await close();
    }
  }
});

it("asks and tells about the work a PM raises after the upgrade in the ordinary way", async () => {
  await costly();
  const old = await jobBefore(5200);
  await upgrade();
  await sumUpUpgrade(h.appPool);
  await dispatch();
  await rule("All PM work", { work_type: "preventive" });
  await good(
    ask("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: press,
      title: "Grease the bearings",
      interval_days: 10,
      start_on: new Date(Date.now() - 8 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      lead_days: 4,
    }),
  );
  await runPmSweep(h.appPool, new Date());
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE pm_id IS NOT NULL",
  );
  assert.ok(rows.length > 0);
  for (const { id: raised } of rows) {
    const events = await approvalEvents(raised);
    assert.deepEqual(
      events.map(({ kind }) => kind),
      ["approval_waiting"],
    );
    const asked = await latest(raised);
    assert.equal(asked.state, "waiting");
    const { rows: by } = await h.pool.query<{ created_by: string }>(
      "SELECT created_by FROM work_order_approval WHERE id = $1",
      [asked.id],
    );
    assert.notEqual(by[0]?.created_by, APPROVAL_UPGRADE_ACTOR);
  }
  assert.deepEqual(await approvalEvents(old), []);
  // The next start neither asks nor names any of it.
  const written = (await summaries(h.pool)).length;
  assert.equal((await upgrade()).held, 0);
  await sumUpUpgrade(h.appPool);
  assert.equal((await summaries(h.pool)).length, written);
});

it("goes on after an older Hum ran on what it had held", async () => {
  await costly();
  const [started, cancelled, waits] = [
    await jobBefore(5200),
    await jobBefore(5300),
    await jobBefore(5400),
  ];
  await upgrade();
  // The older Hum knows no approvals: it starts and cancels as before.
  await writeAs(id("Technician"), (tx) =>
    updateRecord(tx, "work_order", started, { status: "in_progress" }),
  );
  await writeAs(id("Planner"), async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Not needed', true)",
    );
    await updateRecord(tx, "work_order", cancelled, { status: "cancelled" });
  });
  const meanwhile = await jobBefore(5500);
  assert.equal((await upgrade()).held, 1);
  assert.equal(await sumUpUpgrade(h.appPool), 1);
  await dispatch();
  for (const order of [waits, meanwhile])
    assert.deepEqual(await answer(start(order)), WAITING);
  await good(approve("Manager", started));
  const [row] = (await feed("Manager")).filter(({ kind }) => kind === SUMMARY);
  assert.equal(row?.what.params.count, 3);
  await good(approve("Manager", cancelled));
});
