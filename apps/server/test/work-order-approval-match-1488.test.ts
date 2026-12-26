import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { updateRecord } from "@hum/db";
import type { ApprovalItem } from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import { itemIn } from "./approval-answers.ts";
import {
  ask,
  FINE,
  good,
  item,
  latest,
  orderAs,
  pushed,
  queue,
  reject,
  said,
  submit,
} from "./approval-calls.ts";
import {
  cost,
  edit,
  h,
  id,
  input,
  line,
  make,
  press,
  rule,
  rules,
  shelf,
  site,
  store,
  writeAs,
} from "./approval-harness.ts";

// Why someone was asked stays as it was, and what the work still needs before
// it can start is the work order's own (#1488).

type Match = NonNullable<ApprovalItem["matched"]>;

async function named(kind: "asset" | "location", place: string, name: string) {
  const { rows } = await h.pool.query<{ code: string | null }>(
    `SELECT code FROM ${kind} WHERE id = $1`,
    [place],
  );
  return { id: place, code: rows[0]?.code ?? null, name };
}
async function matched(order: string): Promise<Match> {
  const { matched: kept } = await item(order);
  assert.ok(kept, "Hum kept why it asked");
  return kept;
}
const rename = (table: string, record: string, name: string) =>
  writeAs(h.admin, (tx) => updateRecord(tx, table, record, { name }));
async function editRule(rule_id: string, over: object) {
  const shown = (await rules("GET")).rules.find(({ id: r }) => r === rule_id);
  await rules("PUT", `/${rule_id}`, {
    name: "Big jobs",
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    ...over,
    version: shown?.version,
  });
}

it("keeps the exact limit and the exact estimate that crossed it, whatever changes later", async () => {
  const was = {
    name: "Dear repairs",
    work_type: "corrective",
    cost_over: 2500.25,
    asset_id: press,
  };
  const by = await rule(was.name, was);
  const order = await make();
  await cost(order, 2500.26);
  const asset = await named("asset", press, "Example Press");
  const kept: Match = {
    work_type: "corrective",
    cost_over: 2500.25,
    place: { kind: "asset", ...asset },
    work: {
      work_type: "corrective",
      estimated_cost: 2500.26,
      asset,
      location: { id: line, name: "Example Line" },
    },
  };
  assert.deepEqual(await matched(order), kept);
  const later: [string, () => Promise<unknown>][] = [
    ["the limit", () => editRule(by, { ...was, cost_over: 9000 })],
    ["the name", () => editRule(by, { ...was, name: "Costly repairs" })],
    ["the work type", () => editRule(by, { ...was, work_type: "safety" })],
    [
      "the place",
      () => editRule(by, { ...was, asset_id: null, location_id: store }),
    ],
    ["the asset's name", () => rename("asset", press, "Renamed Press")],
    ["the location's name", () => rename("location", line, "Renamed Line")],
    ["the estimate", () => cost(order, 2600)],
  ];
  try {
    for (const [what, change] of later) {
      await change();
      const seen = await item(order);
      assert.deepEqual(seen.matched, kept, `after ${what} changed`);
      assert.equal(seen.rule.name, "Dear repairs", `after ${what} changed`);
    }
    assert.equal((await item(order)).asset?.name, "Renamed Press");
  } finally {
    await rename("asset", press, "Example Press");
    await rename("location", line, "Example Line");
  }
});

it("says a condition the rule didn't have is none, and names a place by its kind", async () => {
  await rule("All work");
  const all = await matched(await make());
  assert.deepEqual(
    [all.work_type, all.cost_over, all.place, all.work.estimated_cost],
    [null, null, null, null],
  );
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rule("In the store", { location_id: store });
  const there = await matched(
    await make({ asset_id: null, location_id: store }),
  );
  assert.deepEqual(there.place, {
    kind: "location",
    ...(await named("location", store, "Example Store")),
  });
  assert.equal(there.work.asset, null);
  assert.deepEqual(there.work.location, { id: store, name: "Example Store" });
  const under = await matched(await make({ asset_id: shelf }));
  assert.equal(under.place?.id, store, "the rule's place, not the work's");
  assert.equal(under.work.asset?.id, shelf);
});

it("keeps it on every way work is asked about", async () => {
  await rule("Safety work", { work_type: "safety" });
  const edited = await make();
  await edit(edited, { work_type: "safety" });
  const phone = randomUUID();
  const { estimated_hours: _, ...fields } = input({ location_id: line });
  const [outcome] = await pushed("Planner", {
    op: "create",
    record_id: phone,
    fields: { ...fields, status: "approved", work_type: "safety" },
  });
  assert.equal(outcome, "applied");
  for (const order of [edited, phone])
    assert.deepEqual(
      [(await matched(order)).work_type, (await matched(order)).work.work_type],
      ["safety", "safety"],
    );

  await rule("PM work", { work_type: "preventive" });
  await good(
    ask("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: press,
      title: "Grease press bearings",
      interval_days: 30,
      start_on: new Date(Date.now() - 28 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      lead_days: 4,
    }),
  );
  await runPmSweep(h.appPool, new Date());
  const raised = (await queue("Manager")).items.find(
    (one) => one.asked_by.kind === "pm",
  );
  assert.ok(raised, "the PM's work waits");
  assert.equal(
    (await matched(raised.work_order.id)).work.work_type,
    "preventive",
  );
});

it("keeps the rule as it is then on a resubmission, and the earlier one its own", async () => {
  const by = await rule("Big jobs", { cost_over: 1000 });
  const order = await make();
  await cost(order, 4850);
  const first = (await latest(order)).id;
  await good(reject("Manager", order));
  await editRule(by, { name: "Bigger jobs", cost_over: 3000 });
  await cost(order, 3900);
  await good(submit(order, first));
  const now = await item(order);
  assert.deepEqual(
    [now.rule.name, now.matched?.cost_over, now.matched?.work.estimated_cost],
    ["Bigger jobs", 3000, 3900],
  );
  const { what, body } = await good(
    ask("Manager", "GET", `/api/work-order-approvals/${first}`),
  );
  const before = itemIn(what, body);
  assert.deepEqual(
    [
      before.rule.name,
      before.matched?.cost_over,
      before.matched?.work.estimated_cost,
    ],
    ["Big jobs", 1000, 4850],
  );
});

it("says unknown for an approval made before Hum kept it, never today's rule", async () => {
  await rule("Big jobs", { cost_over: 1000 });
  const order = await make();
  await cost(order, 4850);
  const { id: approval } = await latest(order);
  const client = await h.pool.connect();
  try {
    await client.query("SET session_replication_role = replica");
    await client.query(
      "UPDATE work_order_approval SET matched = NULL WHERE id = $1",
      [approval],
    );
  } finally {
    await client.query("SET session_replication_role = DEFAULT");
    client.release();
  }
  assert.equal((await item(order)).matched, null);
});

it("shows the work order's own readiness, and a check marked met changes no fact", async () => {
  await rule("Big jobs");
  const order = await make();
  assert.deepEqual((await item(order)).readiness, []);
  const path = `/api/work-orders/${order}/readiness`;
  for (const check of ["permit_or_lockout", "machine_available"])
    await good(ask("Planner", "PUT", `${path}/${check}`, { applies: true }));
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "work_order", order, {
      parts_kitted_stock_met: false,
      parts_direct_purchase_required: true,
      purchase_services_booked: false,
    }),
  );
  const shown = await item(order);
  assert.deepEqual(
    shown.readiness,
    (await orderAs("Manager", order)).readiness,
  );
  assert.deepEqual(
    shown.readiness.map(({ check, met }) => [check, met]).sort(),
    [
      ["machine_available", false],
      ["parts_kitted", false],
      ["permit_or_lockout", false],
      ["tools_or_contractor_booked", false],
    ],
  );
  await good(
    ask("Planner", "POST", `${path}/machine_available/mark`, { met: true }),
  );
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "work_order", order, { purchase_services_booked: true }),
  );
  await edit(order, { lead_id: id("Technician") });
  const marked = await item(order);
  assert.deepEqual(
    marked.readiness,
    (await orderAs("Manager", order)).readiness,
  );
  assert.deepEqual(
    marked.readiness.filter(({ met }) => met).map(({ check }) => check),
    ["machine_available", "tools_or_contractor_booked"],
  );
  assert.equal(marked.facts_version, shown.facts_version);
  assert.deepEqual(
    await said(
      ask(
        "Manager",
        "POST",
        `/api/work-order-approvals/${shown.approval_id}/decision`,
        {
          facts_version: shown.facts_version,
          decision: "approved",
        },
      ),
    ),
    FINE,
  );
});
