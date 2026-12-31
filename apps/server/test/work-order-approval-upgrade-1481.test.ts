import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  parseApprovalItem,
  parseWorkOrderDetail,
  type Role,
} from "@hum/session";
import type pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { insertWorkOrder } from "../src/work-orders.ts";
import {
  addStopPermission,
  dropStopPermission,
} from "./before-stop-permission.ts";
import {
  callHeaders,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// 0177, 0186 and 0197 landed after 0178, 0185, 0195 and 0209, so an install
// that already has those takes the three last, over its own work (#1481,
// #1488). Invented sample data only.

const APPROVALS = [
  "0177_work_order_approvals.sql",
  "0186_work_order_approval_decisions.sql",
  "0197_work_order_approval_answers.sql",
];
const BASE = "0209_work_order_status_from_keys.sql";

/** The schema as pg_dump writes it. Newer ones put a random word around it. */
const schemaOf = (pool: pg.Pool) =>
  execFileSync(
    path.join(findPostgresBin() ?? "", "pg_dump"),
    [
      "--schema-only",
      "--no-owner",
      "--no-privileges",
      "-d",
      String(pool.options.connectionString),
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  )
    .toString("utf8")
    .split("\n")
    .filter((line) => !/^\\(?:un)?restrict /.test(line));

it("applies 0177, 0186 and 0197 last to an install with work, rules, grants and proposals, and asks for none of it", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-approvals-late-"));
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"));
  for (const file of files)
    if (file <= BASE && !APPROVALS.includes(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  await addStopPermission(dir);
  const h = await startSyncHarness({ migrationDirectory: dir });
  const fresh = await freshDatabase(migrationsDir);
  t.after(async () => {
    await fresh.close();
    await h.close();
    for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
    fs.rmdirSync(dir);
  });
  const { pool } = h;
  const applied = await pool.query<{ name: string }>(
    "SELECT name FROM schema_migration ORDER BY name",
  );
  const had = applied.rows.map((row) => row.name);
  for (const number of ["0178", "0185", "0195", "0209"])
    assert.ok(
      had.some((file) => file.startsWith(number)),
      number,
    );
  assert.ok(!had.some((file) => APPROVALS.includes(file)));

  const { id: site, organisation_id } = await h.createSite("North Hall", []);
  const as = <T>(fn: Parameters<typeof withActor<T>>[2]) =>
    withActor(pool, h.admin, fn);
  const person = async (name: string, role: Role) => {
    const id = await h.person(name);
    await as((tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    return { id, headers: h.bearer((await h.signIn(id)).token) };
  };
  const planner = await person("Priya Sample", "Planner");
  const technician = await person("Dana Sample", "Technician");
  const manager = await person("Grace Sample", "Manager");
  const { id: location_id } = await as((tx) =>
    createRecord(tx, "location", { site_id: site, name: "Bay" }),
  );
  const order = (title: string, more: object = {}) =>
    withActor(pool, planner.id, (tx) =>
      insertWorkOrder(tx, planner.id, site, {
        asset_id: null,
        location_id,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
        ...more,
      }),
    );
  const planned = await order("Replace the seal");
  const urgent = await order("Stop the leak", { urgency: "emergency" });
  const program = await as(async (tx) => {
    const { id: agent_id } = await createRecord(tx, "person", {
      organisation_id,
      name: "Example Program",
    });
    await createRecord(tx, "agent", { id: agent_id, organisation_id });
    const { id: agent_key_id } = await createRecord(tx, "agent_key", {
      organisation_id,
      agent_id,
      key_hash: "a".repeat(64),
      last_four: "X9q2",
    });
    await createRecord(tx, "agent_grant", {
      site_id: site,
      agent_id,
      action: "moveWorkOrderStatus",
    });
    await createRecord(tx, "approval_rule", {
      site_id: site,
      name: "Big jobs",
      position: 1,
      cost_over: 2500,
      approver_person_id: manager.id,
      backup_person_id: h.admin,
    });
    // Everything here already matches it.
    await createRecord(tx, "approval_rule", {
      site_id: site,
      name: "Everything",
      position: 2,
      approver_person_id: manager.id,
      backup_person_id: h.admin,
    });
    await updateRecord(tx, "site", site, { approval_rules_on: true });
    return { agent_id, agent_key_id };
  });
  await withActor(pool, program.agent_id, (tx) =>
    createRecord(tx, "agent_proposal", {
      ...program,
      site_id: site,
      acting_role: "Planner",
      acting_company: false,
      kind: "status_move",
      work_order_id: planned.id,
      proposed: JSON.stringify({
        from: "approved",
        status: "planned",
        action: "planWorkOrders",
        move: "plan",
      }),
      base: JSON.stringify({ status: "approved" }),
      base_versions: JSON.stringify({ status: 0 }),
      reason: "The crew is free",
    }),
  );
  const HELD = [
    "work_order",
    "work_order_event",
    "approval_rule",
    "agent_grant",
    "agent_proposal",
    "site",
    "hum_event",
    "audit_entry",
  ];
  const data = async () => {
    const all: Record<string, { row: Record<string, unknown> }[]> = {};
    for (const table of HELD) {
      const { rows } = await pool.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY 1`,
      );
      assert.ok(rows.length > 0, table);
      all[table] = rows;
    }
    return all;
  };
  const before = await data();

  await dropStopPermission(pool);
  assert.deepEqual(await migrate(pool), [
    ...APPROVALS,
    ...files.filter((file) => file > BASE).sort(),
  ]);
  assert.deepEqual(await migrate(pool), []);
  // 0227 adds the mark an import's undo leaves, empty on all of it (#1489).
  for (const { row } of before.work_order ?? []) row.undone_at = null;
  assert.deepEqual(await data(), before);
  const approvals = async () =>
    (
      await pool.query<{ rule_name: string; work_order_id: string }>(
        "SELECT rule_name, work_order_id FROM work_order_approval ORDER BY created_at",
      )
    ).rows;
  assert.deepEqual(await approvals(), []);
  const schema = schemaOf(pool);
  assert.ok(schema.some((line) => line.includes("work_order_approval")));
  assert.deepEqual(schema, schemaOf(fresh.pool));

  // It works on: old work starts, and only an edit that crosses a rule asks.
  const send = async (
    { headers }: typeof planner,
    method: string,
    at: string,
    body?: object,
  ) => {
    const res = await h.app.request(`http://hum.test${at}`, {
      method,
      headers: callHeaders({ ...headers, "x-hum-request-id": randomUUID() }),
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer: unknown = await res.json();
    assert.equal(res.status, 200, JSON.stringify(answer));
    return parseWorkOrderDetail(answer);
  };
  for (const { id } of [planned, urgent]) {
    const at = `/api/work-orders/${id}`;
    const read = await send(planner, "GET", at);
    assert.equal(read?.work_order.approval, null);
    await send(planner, "PATCH", at, { lead_id: technician.id });
    await send(planner, "POST", `${at}/plan`, { from: "approved" });
    await readyToSchedule(pool, planner.id, id);
    await send(planner, "POST", `${at}/schedule`, { from: "planned" });
  }
  await send(technician, "POST", `/api/work-orders/${planned.id}/start`, {
    from: "scheduled",
  });
  assert.deepEqual(await approvals(), []);
  await send(planner, "PATCH", `/api/work-orders/${urgent.id}`, {
    estimated_cost: 2600,
  });
  assert.deepEqual(await approvals(), [
    { rule_name: "Big jobs", work_order_id: urgent.id },
  ]);

  // And a decision there stands until an edit crosses the rule again.
  const waits = async () => {
    const read = await send(planner, "GET", `/api/work-orders/${urgent.id}`);
    return read?.work_order.approval;
  };
  const asked = await waits();
  assert.ok(asked?.state === "waiting");
  const at = `/api/work-order-approvals/${asked.id}`;
  const answered = async (method: string, path: string, body?: object) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(manager.headers),
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer: unknown = await res.json();
    assert.equal(res.status, 200, JSON.stringify(answer));
    return answer;
  };
  const item = parseApprovalItem(await answered("GET", at));
  assert.ok(item);
  await answered("POST", `${at}/decision`, {
    decision: "approved",
    facts_version: item.facts_version,
  });
  for (const estimated_cost of [2700, 2400]) {
    await send(planner, "PATCH", `/api/work-orders/${urgent.id}`, {
      estimated_cost,
    });
    assert.equal((await waits())?.state, "approved");
  }
  await send(planner, "PATCH", `/api/work-orders/${urgent.id}`, {
    estimated_cost: 4850,
  });
  const again = await waits();
  assert.ok(again?.state === "waiting");
  assert.deepEqual(again.asked_again, {
    estimated_cost: { from: 2400, to: 4850 },
  });
});
