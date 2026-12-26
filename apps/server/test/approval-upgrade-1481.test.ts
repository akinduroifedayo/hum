import assert from "node:assert/strict";
import { it } from "node:test";
import { createRecord, setAuditContext, updateRecord } from "@hum/db";
import { approvalPaths } from "@hum/session";
import type { holdWorkFromBefore } from "../src/approval-upgrade.ts";
import {
  costBefore,
  jobBefore,
  madeBefore,
  upgrade,
} from "./approval-before.ts";
import {
  activity,
  approve,
  ask,
  begin,
  FINE,
  fromRequestBy,
  good,
  item,
  latest,
  lockWaited,
  orderAs,
  queue,
  REJECTED,
  reassign,
  reject,
  said,
  someone,
  startByPhone,
} from "./approval-calls.ts";
import {
  byApi,
  GRANT,
  held,
  leaves,
  program,
  refusalIn,
  START,
} from "./approval-doors.ts";
import {
  byKey,
  cost,
  endAccess,
  guestOn,
  h,
  history,
  id,
  line,
  make,
  move,
  ok,
  press,
  rule,
  rules,
  schedule,
  setRoles,
  site,
  statusOf,
  WAITING,
  writeAs,
} from "./approval-harness.ts";
import { approvalEvents, waiting } from "./approval-post.ts";
import { startServer } from "./server-process.ts";

// The upgrade from a Hum that had rules but asked nobody (#1481): what must
// wait, what must not change at all, and what a stop or a crowd does to it.
// approval-upgrade-generated-1481.test.ts compares it with asking all along.

const COSTLY = "Costly work";
const costly = (over: object = {}) =>
  rule(COSTLY, { cost_over: 2500, ...over });
const NOTHING = { held: 0, started: 0, unknown: [] };

/** A rule saved as it is but for `over`. */
async function save(rule: string, over: object) {
  const now = (await rules("GET")).rules.find((r) => r.id === rule);
  assert.ok(now);
  await rules("PUT", `/${rule}`, {
    name: now.name,
    work_type: now.work_type,
    cost_over: now.cost_over,
    location_id: now.place?.kind === "location" ? now.place.id : null,
    asset_id: now.place?.kind === "asset" ? now.place.id : null,
    approver_person_id: now.approver.kind === "person" ? now.approver.id : null,
    approver_role: now.approver.kind === "role" ? now.approver.role : null,
    backup_person_id: now.backup.id,
    forbid_own_request: now.forbid_own_request,
    version: now.version,
    ...over,
  });
}
const toggle = async (rule: string) => {
  await rules("PATCH", `/${rule}`, { enabled: false });
  await rules("PATCH", `/${rule}`, { enabled: true });
};

it("leaves all of this exactly as it is", async () => {
  const before = await jobBefore(5200);
  const lowRule = await costly();
  const started = await jobBefore(6000);
  await writeAs(id("Technician"), (tx) =>
    updateRecord(tx, "work_order", started, { status: "in_progress" }),
  );
  const paused = await jobBefore(6000);
  await writeAs(id("Technician"), (tx) =>
    updateRecord(tx, "work_order", paused, { status: "in_progress" }),
  );
  const { hold_id } = await onHold(paused, "in_progress");
  const cancelled = await jobBefore(6000);
  await ok(
    move("Planner", cancelled, "cancel", {
      from: "scheduled",
      reason: "Not needed",
    }),
  );
  const imported = await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    const { id: order } = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: press,
      location_id: line,
      title: "Imported job",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
      work_type: "corrective",
      urgency: "normal",
    });
    await updateRecord(tx, "work_order", order, { estimated_cost: 6000 });
    return order;
  });
  const free = await jobBefore(2500);
  const unpriced = await jobBefore(null);
  // Edits that change nothing the rules read, or only an import made.
  await writeAs(id("Planner"), async (tx) => {
    await updateRecord(tx, "work_order", before, { title: "Renamed" });
    await updateRecord(tx, "work_order", imported, { title: "Renamed" });
  });
  await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    await updateRecord(tx, "work_order", before, { estimated_cost: 5300 });
  });
  // Every state an approval can be in.
  const [asked, approved, rejected, off] = [
    await make(),
    await make(),
    await make(),
    await make(),
  ];
  for (const order of [asked, approved, rejected, off]) await cost(order, 6000);
  await good(approve("Manager", approved));
  await good(reject("Manager", rejected));
  await toggle(lowRule);
  assert.deepEqual(await history(off), [`${COSTLY} ended rule_off`]);

  const all = {
    before,
    started,
    paused,
    cancelled,
    imported,
    free,
    unpriced,
    asked,
    approved,
    rejected,
    off,
  };
  await writeAs(id("Planner"), (tx) =>
    // Raised again after the switch, so a rule applies to the started ones.
    updateRecord(tx, "work_order", started, { estimated_cost: 6100 }),
  );
  await writeAs(id("Planner"), (tx) =>
    updateRecord(tx, "work_order", paused, { estimated_cost: 6100 }),
  );
  for (const [name, order] of Object.entries(all))
    await leaves(order, async () => {
      const done = await upgrade();
      assert.deepEqual(done, { ...NOTHING, started: 2 }, name);
    });
  // And started work carries on.
  await good(
    ask("Technician", "POST", `/api/work-orders/${paused}/resume`, { hold_id }),
  );
  assert.deepEqual(await history(paused), []);
  await good(begin("Technician", before));
});

async function onHold(order: string, from: string) {
  const { body } = await good(
    ask("Technician", "POST", `/api/work-orders/${order}/hold`, {
      from,
      reason_key: "parts",
    }),
  );
  const { holds } = body as { holds: { id: string }[] };
  return { hold_id: holds.at(-1)?.id };
}

it("holds work put On hold before any start, and an emergency, which can still start", async () => {
  await costly();
  const paused = await jobBefore(5200);
  const { kind, ...resume } = await held(paused);
  const urgent = await jobBefore(5200, { urgency: "emergency" });
  const byAgent = await madeBefore(
    5200,
    { urgency: "emergency" },
    (await program(["Planner", "Supervisor"])).id,
  );
  await schedule(byAgent);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 3 });
  assert.deepEqual(
    await said(
      ask("Technician", "POST", `/api/work-orders/${paused}/${kind}`, resume),
    ),
    WAITING,
  );
  assert.deepEqual(await said(begin("Technician", byAgent)), WAITING);
  await good(begin("Technician", urgent));
  assert.deepEqual(await history(urgent), [`${COSTLY} waiting started`]);
});

it("asks about imported work only once an edit in Hum crossed the rule", async () => {
  await costly();
  const bring = (estimated_cost: number) =>
    writeAs(id("Planner"), async (tx) => {
      await setAuditContext(tx, { source: "import" });
      const { id: order } = await createRecord(tx, "work_order", {
        site_id: site,
        location_id: line,
        title: "Imported job",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        work_type: "corrective",
        urgency: "normal",
        estimated_cost,
      });
      return order;
    });
  const [over, crosses] = [await bring(5200), await bring(2000)];
  await costBefore(over, 5300);
  await costBefore(crosses, 5200);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 1 });
  assert.deepEqual(await history(over), []);
  assert.deepEqual(await history(crosses), [`${COSTLY} waiting`]);
});

it("counts a rule from when it was on and its conditions from when they changed", async () => {
  const costlyRule = await costly();
  const order = async (estimate: number) => jobBefore(estimate);
  const a = await order(5200);
  // Renamed, given to someone else and moved in the list, it is the same rule.
  const other = await rule("Safety work", { work_type: "safety" });
  await save(costlyRule, {
    name: "Dear work",
    approver_person_id: null,
    approver_role: "Planner",
  });
  await rules("PUT", "/order", {
    from: [costlyRule, other],
    to: [other, costlyRule],
  });
  // Raised, then lowered: 5,200 matched all along, 3,000 only since.
  await save(costlyRule, { cost_over: 5000 });
  const b = await order(3000);
  await save(costlyRule, { cost_over: 2600 });
  const c = await order(2800);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 2 });
  assert.deepEqual(await history(a), ["Dear work waiting"]);
  assert.deepEqual(await history(b), []);
  assert.deepEqual(await history(c), ["Dear work waiting"]);
  // Who decides, and what it says matched, is the rule as it is today.
  const { rows } = await h.pool.query(
    `SELECT approver_person_id, approver_role, matched FROM work_order_approval WHERE work_order_id = $1`,
    [a],
  );
  assert.equal(rows[0].approver_role, "Planner");
  assert.equal(rows[0].approver_person_id, null);
  assert.equal(rows[0].matched.cost_over, 2600);
  assert.equal(rows[0].matched.work.estimated_cost, 5200);
  assert.equal("asked_again" in rows[0].matched, false);
});

it("starts over when the rule or the site was switched off, and asks for nobody under a removed one", async () => {
  const costlyRule = await costly();
  const first = await jobBefore(5200);
  await toggle(costlyRule);
  assert.deepEqual(await upgrade(), NOTHING);
  const second = await jobBefore(5200);
  await rules("PATCH", "", { on: false });
  await rules("PATCH", "", { on: true });
  assert.deepEqual(await upgrade(), NOTHING);
  const third = await jobBefore(5200);
  await rules("DELETE", `/${costlyRule}`);
  assert.deepEqual(await upgrade(), NOTHING);
  // The same rule set up again is a new rule.
  await costly();
  assert.deepEqual(await upgrade(), NOTHING);
  const fourth = await jobBefore(5200);
  await rules("PATCH", "", { on: false });
  assert.deepEqual(await upgrade(), NOTHING, "the site has rules off");
  for (const order of [first, second, third, fourth])
    assert.deepEqual(await history(order), []);
});

it("asks once under the first of several rules in today's list", async () => {
  const big = await rule("Big jobs", { cost_over: 5000 });
  const all = await rule("Everything");
  const order = await jobBefore(5200);
  const small = await jobBefore(100);
  await rules("PUT", "/order", { from: [big, all], to: [all, big] });
  // A rule set up since asks about later work only, though it comes first.
  await rule("Newest", { above: all });
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 2 });
  assert.deepEqual(await history(order), ["Everything waiting"]);
  assert.deepEqual(await history(small), ["Everything waiting"]);
});

it("reads where the work was then from the trail, and where it is from now", async () => {
  const area = await writeAs(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Example Area" }),
  );
  const under = (place: string, parent_id: string | null) =>
    writeAs(h.admin, (tx) =>
      updateRecord(tx, "location", place, { parent_id }),
    );
  await under(line, area.id);
  await rule("Area work", { location_id: area.id });
  const inside = await jobBefore(null);
  await under(line, null);
  const outside = await jobBefore(null);
  assert.deepEqual(await upgrade(), NOTHING, "the line has left the area");
  await under(line, area.id);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 1 });
  assert.deepEqual(await history(inside), ["Area work waiting"]);
  assert.deepEqual(await history(outside), []);
  await under(line, null);
});

it("asks nobody where the trail misses a change, and names the work", async () => {
  const costlyRule = await costly();
  const order = await jobBefore(2000);
  const other = await jobBefore(5200);
  const hidden = async (sql: string, values: unknown[]) => {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(sql, values);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  };
  // As someone with the database's own password could.
  await hidden("UPDATE work_order SET estimated_cost = 5200 WHERE id = $1", [
    order,
  ]);
  const { code } = await orderAs("Admin", order);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 1, unknown: [code] });
  assert.deepEqual(await history(order), []);
  assert.deepEqual(await history(other), [`${COSTLY} waiting`]);
  // The same for the rule: when it began to match isn't shown.
  const third = await jobBefore(2400);
  await hidden("UPDATE approval_rule SET cost_over = 2300 WHERE id = $1", [
    costlyRule,
  ]);
  assert.deepEqual(await upgrade(), {
    ...NOTHING,
    unknown: [code, (await orderAs("Admin", third)).code],
  });
  // As it was, so the tests after this one read a whole trail.
  await hidden("UPDATE work_order SET estimated_cost = 2000 WHERE id = $1", [
    order,
  ]);
});

it("is seen at once by who decides, and by nobody else than any approval", async () => {
  const third = await someone("Holder Sample", "Manager");
  await costly({ approver_person_id: null, approver_role: "Manager" });
  const order = await jobBefore(5200);
  const events = await approvalEvents();
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 1 });
  assert.deepEqual(await approvalEvents(), events, "it tells nobody itself");
  const { id: approval } = await latest(order);
  for (const who of ["Manager", "Supervisor", third.by] as const) {
    assert.ok(JSON.stringify(await queue(who)).includes(approval));
    assert.equal((await waiting(who))?.count, 1);
  }
  assert.equal((await item(order, "Admin")).approval_id, approval);
  assert.deepEqual(
    (await activity(order)).map(({ action, actorName }) => [action, actorName]),
    [["Asked for approval", "Hum"]],
  );
  // A key's start is refused, and its reads say nothing of why.
  const by = await program(["Planner", "Supervisor"], GRANT);
  assert.deepEqual(refusalIn(await byApi(by, order, START)), WAITING);
  for (const path of [
    `/api/work-orders/${order}`,
    `/api/sites/${site}/work-orders`,
    `/api/sites/${site}/audit?table=work_order&record=${order}`,
    `/api/notifications/waiting?site=${site}`,
    approvalPaths.item(approval),
    approvalPaths.queue(site, "everyone"),
  ]) {
    const { status, body } = await ask(byKey(), "GET", path);
    assert.doesNotMatch(
      JSON.stringify(body),
      /approv(al|er)"|Costly/i,
      `${path} ${status}`,
    );
    assert.ok(!JSON.stringify(body).includes(approval), path);
  }
  const guest = await guestOn(order);
  const { body } = await guest.call("GET", `/api/work-orders/${order}`);
  assert.deepEqual(
    (body as { work_order: { approval: unknown } }).work_order.approval,
    { state: "held" },
  );
});

it("falls to the backup when the approver left, and to an Admin when both did", async () => {
  const leaver = await someone("Leaver Sample", "Manager");
  const second = await someone("Second Sample", "Manager");
  await costly({
    approver_person_id: leaver.person,
    backup_person_id: second.person,
  });
  const order = await jobBefore(5200);
  await endAccess(leaver.person);
  const last = await jobBefore(5300);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 2 });
  await good(approve(second.by, order));
  await setRoles(second.person, "Technician");
  // Nobody is left who can decide it, so an Admin gives it to someone.
  assert.ok(
    JSON.stringify(await queue("Admin", "everyone")).includes(
      (await latest(last)).id,
    ),
  );
  await good(reassign("Admin", last, id("Manager")));
  await good(approve("Manager", last));
});

it("keeps an asker from deciding their own, for a request's sender too", async () => {
  await costly({ forbid_own_request: true });
  const asked = await fromRequestBy(id("Manager"));
  await rules("DELETE", `/${(await rules("GET")).rules[0]?.id}`);
  await costly({ forbid_own_request: true });
  await costBefore(asked, 5200);
  assert.deepEqual(await upgrade(), { ...NOTHING, held: 1 });
  assert.equal((await said(approve("Manager", asked)))[0], 403);
  assert.deepEqual(await said(approve("Supervisor", asked)), FINE);
});

it("takes a start a phone made with no signal before the upgrade as rule 7 does", async () => {
  await costly();
  const order = await jobBefore(5200);
  const refused = await jobBefore(5200);
  await upgrade();
  // Made offline, before Hum could ask, and synced after.
  assert.deepEqual(await startByPhone("Technician", order), ["applied", null]);
  assert.deepEqual(await history(order), [`${COSTLY} waiting started`]);
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(
    await startByPhone("Technician", refused, { made_offline: false }),
    ["refused", "work_order_waiting_approval"],
  );
  await good(reject("Manager", refused));
  assert.deepEqual(await said(begin("Technician", refused)), REJECTED);
});

it("asks and tells about later work in the ordinary way", async () => {
  await costly();
  const old = await jobBefore(5200);
  await upgrade();
  const { id: approval } = await latest(old);
  await rules("DELETE", `/${(await rules("GET")).rules[0]?.id}`);
  assert.equal((await latest(old)).state, "ended");
  await costly();
  const later = await make();
  await cost(later, 5200);
  const told = async (order: string) =>
    (await approvalEvents(order)).map(({ kind }) => kind);
  assert.deepEqual(await told(later), ["approval_waiting"]);
  assert.deepEqual(await told(old), []);
  // The old one, edited again, is asked again and told of.
  await cost(old, 5300);
  assert.notEqual((await latest(old)).id, approval);
  assert.deepEqual(await told(old), ["approval_waiting"]);
  assert.deepEqual(await upgrade(), NOTHING);
});

const url = () => String(h.appPool.options.connectionString);
const marks = async (orders: readonly string[]) =>
  (
    await h.pool.query<{ rows: number; entries: number }>(
      `SELECT count(*)::int AS rows,
              (SELECT count(*)::int FROM audit_entry e WHERE e.table_name = 'work_order_approval'
                 AND e.after_value ->> 'work_order_id' = ANY ($1::text[])) AS entries
       FROM work_order_approval WHERE work_order_id = ANY ($1::uuid[])`,
      [orders],
    )
  ).rows[0];

it("keeps whole work orders when it is killed part way, and several servers finish it once", async (t) => {
  await costly();
  const orders: string[] = [];
  for (let i = 0; i < 6; i += 1) orders.push(await jobBefore(5200 + i));
  const holder = await h.pool.connect();
  t.after(() => holder.release(true));
  await holder.query("BEGIN");
  await holder.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
    orders[3],
  ]);
  const killed = startServer(url());
  await lockWaited();
  assert.doesNotMatch(killed.output().stdout, /listening/);
  killed.child.kill("SIGKILL");
  await assert.rejects(killed.listening);
  await holder.query("ROLLBACK");
  assert.deepEqual(await marks(orders), { rows: 3, entries: 3 });

  const servers = [1, 2, 3].map(() => startServer(url()));
  t.after(async () => {
    for (const { child, exited } of servers) {
      child.kill("SIGTERM");
      await exited;
    }
  });
  await Promise.all(servers.map(({ listening }) => listening));
  assert.deepEqual(await marks(orders), { rows: 6, entries: 6 });
  for (const order of orders)
    assert.deepEqual(await history(order), [`${COSTLY} waiting`]);
  // Then one summary names all six, whichever server wrote it.
  const naming = async () => {
    const asked = await Promise.all(
      orders.map(async (o) => (await latest(o)).id),
    );
    const { rows } = await h.pool.query<{ named: number }>(
      `SELECT (SELECT count(*)::int FROM jsonb_object_keys(payload -> 'approvals') id
               WHERE id = ANY ($1::text[])) AS named
       FROM hum_event WHERE kind = 'approval_upgrade_summary' AND payload -> 'approvals' ?| $1::text[]`,
      [asked],
    );
    return rows.map(({ named }) => named);
  };
  for (let i = 0; i < 50 && (await naming()).length === 0; i += 1)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(await naming(), [6]);
  // Killed once it is written: the next start writes no other.
  for (const { child, exited } of servers) {
    child.kill("SIGKILL");
    await exited;
  }
  const next = startServer(url());
  servers.push(next);
  await next.listening;
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.deepEqual(await naming(), [6]);
});

it("doesn't listen when it can't hold one, says which, and goes on once it can", async (t) => {
  await costly();
  const [first, stuck, last] = [
    await jobBefore(5200),
    await jobBefore(5300),
    await jobBefore(5400),
  ];
  await h.pool.query(
    `CREATE FUNCTION refuse_one() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN IF NEW.work_order_id = '${stuck}' THEN RAISE EXCEPTION 'made to fail'; END IF; RETURN NEW; END; $$;
     CREATE TRIGGER refuse_one BEFORE INSERT ON work_order_approval FOR EACH ROW EXECUTE FUNCTION refuse_one()`,
  );
  const server = startServer(url());
  server.listening.catch(() => {});
  assert.equal(await server.exited, 1);
  const { stdout, stderr } = server.output();
  assert.doesNotMatch(stdout, /listening/);
  const { code } = await orderAs("Admin", stuck);
  assert.match(
    stderr,
    new RegExp(
      `Hum hasn't started.*stopped at ${code} after asking about 1: made to fail.*start Hum again`,
    ),
  );
  assert.deepEqual(await history(first), [`${COSTLY} waiting`]);
  assert.deepEqual(await history(last), []);
  await h.pool.query(
    "DROP TRIGGER refuse_one ON work_order_approval; DROP FUNCTION refuse_one()",
  );
  const again = startServer(url());
  t.after(async () => {
    again.child.kill("SIGTERM");
    await again.exited;
  });
  await again.listening;
  for (const order of [first, stuck, last])
    assert.deepEqual(await history(order), [`${COSTLY} waiting`]);
});

it("rechecks each one once it holds it: started, cancelled or edited meanwhile, it isn't asked", async () => {
  await costly();
  const started = await jobBefore(5200);
  const lowered = await jobBefore(5300);
  const holder = await h.pool.connect();
  let running: ReturnType<typeof holdWorkFromBefore> | undefined;
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT set_config('hum.actor', $1, true)", [
      id("Technician"),
    ]);
    await holder.query(
      "UPDATE work_order SET status = 'in_progress' WHERE id = $1",
      [started],
    );
    await holder.query(
      "UPDATE work_order SET estimated_cost = 100 WHERE id = $1",
      [lowered],
    );
    running = upgrade();
    await lockWaited();
    await holder.query("COMMIT");
  } finally {
    holder.release();
  }
  assert.deepEqual(await running, NOTHING);
  assert.deepEqual(await history(started), []);
  assert.deepEqual(await history(lowered), []);
});
