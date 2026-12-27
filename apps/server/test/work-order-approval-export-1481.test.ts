import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { dropDatabase, freshDatabase } from "@hum/db/testing";
import pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { createApp } from "../src/app.ts";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { approve, good, REJECTED, reassign, reject } from "./approval-calls.ts";
import {
  agentKey,
  answer,
  as,
  call,
  cost,
  detailOf,
  errorOf,
  h,
  history,
  id,
  make,
  move,
  objectAt,
  ok,
  rule,
  rules,
  schedule,
  site,
  start,
  textAt,
  tokens,
  WAITING,
} from "./approval-harness.ts";
import { callHeaders, services } from "./sync-harness.ts";

// Work order approvals in a full export (#1466) and in a real backup and
// restore (#1487), as README.md runs one (#1481). Invented data.

/** A temporary file, gone when its test ends. */
function temporary(t: TestContext, name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-approval-"));
  const file = path.join(dir, name);
  t.after(() => {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  return file;
}

/** One work order for each way an approval can stand. */
async function everyKind() {
  const big = await rule("Everything");
  await rule("Big jobs", { cost_over: 2500 });
  const [waiting, cancelled, urgent, off, again, rejected, moved] = [
    await make(),
    await make(),
    await make({ urgency: "emergency" }),
    await make({ work_type: "safety" }),
    await make(),
    await make(),
    await make(),
  ];
  for (const order of [waiting, urgent, rejected]) await schedule(order);
  await ok(
    move("Supervisor", cancelled, "cancel", {
      from: "approved",
      reason: "Raised twice",
    }),
  );
  await ok(start(urgent));
  assert.deepEqual(await answer(start(waiting)), WAITING);
  // Approved, then asked again by an edit that crossed the second rule.
  await cost(again, 2400);
  await good(approve("Manager", again));
  await cost(again, 4850);
  await good(reject("Manager", rejected));
  await good(reassign("Admin", moved, id("Technician")));
  assert.deepEqual(await answer(start(rejected)), [...REJECTED]);
  return { big, waiting, cancelled, urgent, off, again, rejected, moved };
}

const TABLES = {
  work_order_approval: "id",
  work_order_approval_decision: "id",
  work_order_approval_told: "approval_id, person_id",
} as const;
type Table = keyof typeof TABLES;
/** Each row of these tables, column by column, as PostgreSQL writes it. */
const stored = async (pool: pg.Pool, table: Table = "work_order_approval") =>
  (
    await pool.query<{ row: Record<string, unknown> }>(
      `SELECT to_jsonb(a) AS row FROM ${table} a ORDER BY ${TABLES[table]}`,
    )
  ).rows.map(({ row }) => row);
const allStored = async (pool: pg.Pool) => ({
  approvals: await stored(pool),
  decisions: await stored(pool, "work_order_approval_decision"),
  told: await stored(pool, "work_order_approval_told"),
});

it("holds a waiting, an ended and a started approval whole in a full export, and their history", async (t) => {
  const zip = temporary(t, "package.zip");
  // Two first asks, one by an edit that crossed the rule and one that didn't.
  const firsts = [await make(), await make()] as const;
  await cost(firsts[0], 2400);
  await cost(firsts[1], 3000);
  await rule("Dear jobs", { cost_over: 2500 });
  await cost(firsts[0], 4850);
  await cost(firsts[1], 4000);
  const { waiting, cancelled, urgent, again, rejected, moved } =
    await everyKind();
  await ok(
    call("Admin", "POST", "/api/full-exports", { site_id: null, after: null }),
  );
  await h.fullExports.idle();
  const page = await ok(call("Admin", "GET", "/api/full-exports"));
  assert.equal(textAt(page, "latest", "state"), "ready");
  const res = await h.app.request(
    `http://hum.test/api/full-exports/${textAt(page, "latest", "id")}/file`,
    { headers: as("Admin") },
  );
  assert.equal(res.status, 200);
  fs.writeFileSync(zip, new Uint8Array(await res.arrayBuffer()));
  const read = (file: string) =>
    execFileSync("unzip", ["-p", zip, file], {
      maxBuffer: 256 * 1024 * 1024,
    }).toString("utf8");
  const records = (type: string): Record<string, unknown>[] =>
    read(`records/${type}.jsonl`)
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));

  const rows = records("work_order_approval");
  // Times and 64-bit numbers are written as text; the rest is the row itself.
  const plain = (row: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(row).map(([column, value]) => [
        column,
        /_at$/.test(column) && value !== null
          ? Date.parse(String(value))
          : column.startsWith("sync_") ||
              /^(asked_order|estimated_cost)$/.test(column)
            ? value && String(value)
            : value,
      ]),
    );
  const wanted = {
    work_order_approval: 10,
    work_order_approval_decision: 2,
    work_order_approval_told: 2,
  };
  const about: unknown = JSON.parse(read("about.json"));
  for (const table of Object.keys(TABLES) as Table[]) {
    const [sent, held] = [records(table), await stored(h.pool, table)];
    assert.equal(sent.length, wanted[table], table);
    assert.deepEqual(sent.map(plain), held.map(plain), table);
    const type = objectAt(about, "records", table);
    assert.equal(type.count, sent.length, table);
    assert.ok(!("withheld" in type), table);
  }

  const of = (order: string) => {
    const [row, ...others] = rows.filter((r) => r.work_order_id === order);
    assert.ok(row && others.length === 0);
    return row;
  };
  const says = (order: string) => {
    const row = of(order);
    return [row.state, row.end_cause, row.rule_name, row.approver_person_id];
  };
  assert.deepEqual(says(waiting), [
    "waiting",
    null,
    "Everything",
    id("Manager"),
  ]);
  assert.deepEqual(says(cancelled), [
    "ended",
    "cancelled",
    "Everything",
    id("Manager"),
  ]);
  assert.deepEqual(says(urgent), [
    "waiting",
    null,
    "Everything",
    id("Manager"),
  ]);
  assert.deepEqual(says(moved), [
    "waiting",
    null,
    "Everything",
    id("Technician"),
  ]);
  const first = records("work_order_event").find(
    (event) =>
      event.work_order_id === urgent && event.to_status === "in_progress",
  );
  assert.ok(first);
  assert.equal(of(urgent).started_event_id, first.id);
  assert.equal(of(waiting).started_event_id, null);

  // The decisions, and why one was asked again, as they were made.
  const decisions = records("work_order_approval_decision").map((d) => [
    d.work_order_id,
    d.decision,
    d.reason,
    d.estimated_cost,
    d.created_by,
  ]);
  assert.deepEqual(
    decisions.toSorted((a, b) => String(a[1]).localeCompare(String(b[1]))),
    [
      [again, "approved", null, "2400", id("Manager")],
      [rejected, "rejected", "Too dear this month", null, id("Manager")],
    ],
  );
  const reasons = rows
    .filter((row) => row.work_order_id === again)
    .toSorted((a, b) => Number(a.asked_order) - Number(b.asked_order))
    .map((row) => [row.state, objectAt(row, "matched").asked_again]);
  assert.deepEqual(reasons, [
    ["approved", undefined],
    ["waiting", { estimated_cost: { from: 2400, to: 4850 } }],
  ]);
  const unexplained = rows.filter(
    (row) => !("asked_again" in objectAt(row, "matched")),
  );
  assert.equal(unexplained.length, 9, "every other one is a first ask");
  for (const order of firsts)
    assert.ok(unexplained.some((row) => row.work_order_id === order));

  // The trail's copies are whole too: nothing in an approval is a secret.
  const trail = records("audit_entry").filter((entry) =>
    /^work_order_approval(_decision)?$/.test(String(entry.table_name)),
  );
  const { rows: entries } = await h.pool.query(
    `SELECT id::text, action, before_value, after_value FROM audit_entry
     WHERE table_name IN ('work_order_approval', 'work_order_approval_decision')
     ORDER BY audit_entry.id`,
  );
  assert.deepEqual(
    trail.map(({ id, action, before_value, after_value }) => ({
      id: String(id),
      action,
      before_value,
      after_value,
    })),
    entries,
  );
  assert.equal(trail.length, entries.length);
  assert.ok(trail.some((e) => JSON.stringify(e).includes('"cancelled"')));

  // Hum has no restore of a package yet, so its rows go straight into an
  // empty install of the same version, and read back the same.
  const { pool: empty, close } = await freshDatabase();
  t.after(close);
  const into = await empty.connect();
  try {
    await into.query("SET session_replication_role = replica");
    for (const table of Object.keys(TABLES) as Table[]) {
      assert.deepEqual(await stored(empty, table), []);
      await into.query(
        `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
        [JSON.stringify(records(table))],
      );
      assert.deepEqual(await stored(empty, table), await stored(h.pool, table));
    }
  } finally {
    into.release(true);
  }
  const text = JSON.stringify([rows, trail]);
  assert.ok(!text.includes("[redacted]"));
  for (const secret of [agentKey, ...tokens.values()])
    assert.ok(!text.includes(secret));
});

it("comes back from a backup with its history, and still holds the start", async (t) => {
  const dump = temporary(t, "hum.dump");
  const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
  const { big, waiting, cancelled, urgent, off, again, rejected, moved } =
    await everyKind();
  await rules("PATCH", `/${big}`, { enabled: false });
  const safety = await rule("Safety work", { work_type: "safety" });
  const { holds } = detailOf(
    await ok(
      move("Technician", waiting, "hold", {
        from: "scheduled",
        reason_key: "parts",
      }),
    ),
  );
  // Switching the rule off ended it; an edit crosses another one.
  await ok(
    call("Planner", "PATCH", `/api/work-orders/${waiting}`, {
      work_type: "safety",
    }),
  );
  await good(reassign("Admin", waiting, id("Technician")));
  assert.deepEqual(await history(waiting), [
    "Everything ended rule_off",
    "Safety work waiting",
  ]);
  assert.deepEqual(await history(again), [
    "Everything approved",
    "Everything ended rule_off",
  ]);
  const orders = [waiting, cancelled, urgent, off, again, rejected, moved];
  const trailOf = (order: string) =>
    `/api/sites/${site}/audit?record=${order}&table=work_order`;
  const trail = await Promise.all(
    orders.map((order) => ok(call("Planner", "GET", trailOf(order)))),
  );
  const details = await Promise.all(
    orders.map((order) =>
      ok(call("Planner", "GET", `/api/work-orders/${order}`)),
    ),
  );
  const rows = await allStored(h.pool);
  assert.ok(JSON.stringify(trail).includes("Asked again because"));

  const bin = (tool: string) => path.join(findPostgresBin() ?? "", tool);
  const urlOf = (pool: pg.Pool, database?: string) => {
    const url = new URL(String(pool.options.connectionString));
    if (database) url.pathname = `/${database}`;
    return url.toString();
  };
  execFileSync(bin("pg_dump"), ["-Fc", "-f", dump, "-d", urlOf(h.pool)]);
  await h.pool.query(`CREATE DATABASE ${name} TEMPLATE template0`);
  const copy = new pg.Pool({ connectionString: urlOf(h.pool, name) });
  const copyApp = new pg.Pool({ connectionString: urlOf(h.appPool, name) });
  t.after(async () => {
    await copyApp.end();
    await copy.end();
    await dropDatabase(h.pool, name);
  });
  const said = execFileSync(
    bin("pg_restore"),
    ["--exit-on-error", "-d", urlOf(h.pool, name), dump],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  assert.equal(said.toString(), "");
  assert.deepEqual(await allStored(copy), rows);
  await copy.query("UPDATE sync_epoch SET id = gen_random_uuid()");

  const { relay: _, ...rest } = services(copyApp);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: rest,
  });
  const there = async (
    who: "Admin" | "Planner" | "Technician",
    method: string,
    at: string,
    body?: object,
  ) => {
    const res = await app.request(`http://hum.test${at}`, {
      method,
      headers: callHeaders(as(who)),
      ...(body && { body: JSON.stringify(body) }),
    });
    const read: unknown = await res.json();
    return { status: res.status, body: read };
  };
  for (const [index, order] of orders.entries()) {
    assert.deepEqual(
      (await there("Planner", "GET", trailOf(order))).body,
      trail[index],
    );
    // Whom it waits for, its reason and whether work started before it.
    assert.deepEqual(
      (await there("Planner", "GET", `/api/work-orders/${order}`)).body,
      details[index],
    );
  }

  const refusedStart = await there(
    "Technician",
    "POST",
    `/api/work-orders/${rejected}/start`,
    { from: "scheduled" },
  );
  assert.deepEqual(
    [refusedStart.status, errorOf(refusedStart.body)],
    [...REJECTED],
  );
  const resume = () =>
    there("Technician", "POST", `/api/work-orders/${waiting}/resume`, {
      hold_id: holds.at(-1)?.id,
    });
  const refused = await resume();
  assert.deepEqual([refused.status, errorOf(refused.body)], WAITING);
  // Once nobody is asked any more it goes on, in the copy alone.
  const ended = await there(
    "Admin",
    "PATCH",
    `/api/sites/${site}/approval-rules/${safety}`,
    { enabled: false },
  );
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  assert.equal((await resume()).status, 200);
  const started = await there(
    "Technician",
    "POST",
    `/api/work-orders/${waiting}/start`,
    { from: "scheduled" },
  );
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(
    detailOf(await ok(call("Planner", "GET", `/api/work-orders/${waiting}`)))
      .work_order.status,
    "on_hold",
  );
});

it("fails a full export while any approval table is in neither list", async () => {
  await rule("Everything");
  await make();
  const listed = EXPORT_RECORDS as Record<string, unknown>;
  for (const table of Object.keys(TABLES)) {
    const was = listed[table];
    delete listed[table];
    try {
      const page = await ok(call("Admin", "GET", "/api/full-exports"));
      const { latest } = objectAt(page);
      await ok(
        call("Admin", "POST", "/api/full-exports", {
          site_id: null,
          after: latest ? textAt(latest, "id") : null,
        }),
      );
      await h.fullExports.idle();
    } finally {
      listed[table] = was;
    }
    const after = await ok(call("Admin", "GET", "/api/full-exports"));
    assert.equal(textAt(after, "latest", "state"), "failed", table);
  }
});
