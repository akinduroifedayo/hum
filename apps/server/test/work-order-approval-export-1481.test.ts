import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { dropDatabase } from "@hum/db/testing";
import pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { createApp } from "../src/app.ts";
import {
  agentKey,
  answer,
  as,
  call,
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
  const [waiting, cancelled, urgent, off] = [
    await make(),
    await make(),
    await make({ urgency: "emergency" }),
    await make({ work_type: "safety" }),
  ];
  for (const order of [waiting, urgent]) await schedule(order);
  await ok(
    move("Supervisor", cancelled, "cancel", {
      from: "approved",
      reason: "Raised twice",
    }),
  );
  await ok(start(urgent));
  assert.deepEqual(await answer(start(waiting)), WAITING);
  return { big, waiting, cancelled, urgent, off };
}

/** Each approval, column by column, as PostgreSQL writes it. */
const stored = async (pool: pg.Pool) =>
  (
    await pool.query<{ row: Record<string, unknown> }>(
      "SELECT to_jsonb(a) AS row FROM work_order_approval a ORDER BY id",
    )
  ).rows.map(({ row }) => row);

it("holds a waiting, an ended and a started approval whole in a full export, and their history", async (t) => {
  const zip = temporary(t, "package.zip");
  const { waiting, cancelled, urgent } = await everyKind();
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
  const wanted = await stored(h.pool);
  assert.deepEqual(
    rows.map((row) => Object.keys(row).sort()),
    wanted.map((row) => Object.keys(row).sort()),
  );
  // Times and 64-bit numbers are written as text; the rest is the row itself.
  const plain = (row: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(row).map(([column, value]) => [
        column,
        /_at$/.test(column) && value !== null
          ? Date.parse(String(value))
          : column.startsWith("sync_")
            ? String(value)
            : value,
      ]),
    );
  assert.deepEqual(rows.map(plain), wanted.map(plain));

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
  const first = records("work_order_event").find(
    (event) =>
      event.work_order_id === urgent && event.to_status === "in_progress",
  );
  assert.ok(first);
  assert.equal(of(urgent).started_event_id, first.id);
  assert.equal(of(waiting).started_event_id, null);

  const about: unknown = JSON.parse(read("about.json"));
  const type = objectAt(about, "records", "work_order_approval");
  assert.equal(type.count, rows.length);
  assert.ok(!("withheld" in type));

  // The trail's copies are whole too: nothing in an approval is a secret.
  const trail = records("audit_entry").filter(
    (entry) => entry.table_name === "work_order_approval",
  );
  const { rows: entries } = await h.pool.query(
    `SELECT id::text, action, before_value, after_value FROM audit_entry
     WHERE table_name = 'work_order_approval' ORDER BY id`,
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
  const text = JSON.stringify([rows, trail]);
  assert.ok(!text.includes("[redacted]"));
  for (const secret of [agentKey, ...tokens.values()])
    assert.ok(!text.includes(secret));
});

it("comes back from a backup with its history, and still holds the start", async (t) => {
  const dump = temporary(t, "hum.dump");
  const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
  const { big, waiting, cancelled, urgent, off } = await everyKind();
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
  assert.deepEqual(await history(waiting), [
    "Everything ended rule_off",
    "Safety work waiting",
  ]);
  const orders = [waiting, cancelled, urgent, off];
  const trailOf = (order: string) =>
    `/api/sites/${site}/audit?record=${order}&table=work_order`;
  const trail = await Promise.all(
    orders.map((order) => ok(call("Planner", "GET", trailOf(order)))),
  );
  const rows = await stored(h.pool);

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
  assert.deepEqual(await stored(copy), rows);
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
  for (const [index, order] of orders.entries())
    assert.deepEqual(
      (await there("Planner", "GET", trailOf(order))).body,
      trail[index],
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
