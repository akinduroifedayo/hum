import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  readAuditTrail,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditPage,
  parseAgentWithKey,
  parseApprovalRules,
  type Role,
  type WorkOrder,
  type WorkOrderDetail,
} from "@hum/session";
import { decisionStopsStart } from "@hum/session/work-order-approval-decision";
import { lockPerson } from "../src/people.ts";
import {
  createWorkOrderApprovalDecisionsService,
  standingDecisions,
  type WorkOrderApprovalDecisionsService,
} from "../src/work-order-approval-decisions.ts";
import {
  askForApproval,
  recordStartedBefore,
} from "../src/work-order-approvals.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const PEOPLE = {
  Ada: "Admin",
  Grace: "Manager",
  Mona: "Manager",
  Sam: "Supervisor",
  Priya: "Planner",
  Dana: "Technician",
  Vic: "Viewer",
  Rita: "Requester",
} as const satisfies Record<string, Role>;
type Who = keyof typeof PEOPLE;

let h: SyncHarness;
let decisions: WorkOrderApprovalDecisionsService;
let site = "";
let otherSite = "";
let line = "";
let press = "";
let agent = "";
const people = new Map<Who, string>();
const tokens = new Map<Who, string>();
const members = new Map<Who, string>();
const id = (who: Who) => people.get(who) as string;

async function ok(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders(h.bearer(tokens.get(who) ?? "")),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
  const answer = (await res.json()) as any;
  assert.ok(res.status < 300, `${res.status} ${JSON.stringify(answer)}`);
  return answer;
}
const writeAs = <T>(who: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, who, fn);

const rules = async (method: string, path = "", body?: unknown) =>
  parseApprovalRules(
    await ok("Ada", method, `/api/sites/${site}/approval-rules${path}`, body),
  );
const rule = async (over: object = {}) =>
  (
    await rules("POST", "", {
      name: "Big jobs",
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: id("Grace"),
      approver_role: null,
      backup_person_id: id("Sam"),
      forbid_own_request: false,
      ...over,
    })
  ).rules.at(-1)?.id ?? "";
const BY_ROLE = { approver_person_id: null, approver_role: "Manager" };

async function make(over: object = {}, who: Who = "Priya"): Promise<string> {
  const made: WorkOrderDetail = await ok(
    who,
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: press,
      location_id: null,
      title: "Replace press seal",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      ...over,
    },
  );
  return made.work_order.id;
}
const orderOf = async (order: string): Promise<WorkOrder> =>
  (await ok("Ada", "GET", `/api/work-orders/${order}`)).work_order;
const edit = (order: string, changes: object) =>
  ok("Priya", "PATCH", `/api/work-orders/${order}`, changes);

/** The latest approval on a work order, as stored. */
async function asked(order: string) {
  const { rows } = await h.pool.query<{
    id: string;
    state: string;
    version: number;
    started: boolean;
  }>(
    `SELECT id, state, version, started_event_id IS NOT NULL AS started
     FROM work_order_approval WHERE work_order_id = $1
     ORDER BY created_at DESC LIMIT 1`,
    [order],
  );
  return rows[0] as (typeof rows)[number];
}

async function send(who: string, order: string, body: object) {
  const { version } = await orderOf(order);
  return decisions.decide(who, (await asked(order)).id, {
    facts_version: String(version),
    ...body,
  });
}
const approve = (who: Who, order: string) =>
  send(id(who), order, { decision: "approved" });
const reject = (who: Who, order: string, reason = "Too dear this month") =>
  send(id(who), order, { decision: "rejected", reason });
async function reassign(who: Who, order: string, to: string, version?: number) {
  const at = await asked(order);
  return decisions.reassign(id(who), at.id, {
    version: version ?? at.version,
    approver_person_id: to,
  });
}
const errorOf = async (sent: Promise<object>) => {
  const answer = (await sent) as { error?: string; problem?: string };
  return answer.problem ?? answer.error ?? null;
};
const decided = async (sent: Promise<object>) => {
  const answer = await sent;
  assert.ok(
    "decided" in answer && !("error" in answer),
    JSON.stringify(answer),
  );
  return answer.decided as Extract<
    Awaited<ReturnType<WorkOrderApprovalDecisionsService["decide"]>>,
    { decided: unknown }
  >["decided"];
};
const count = async (order: string) =>
  (
    await h.pool.query(
      "SELECT 1 FROM work_order_approval_decision WHERE work_order_id = $1",
      [order],
    )
  ).rows.length;

const setRoles = (who: Who, to: Role[]) =>
  writeAs(h.admin, (tx) =>
    updateRecord(tx, "site_member", members.get(who) as string, { roles: to }),
  );

/** Until some transaction waits for a lock. */
async function lockWaited() {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const { rows } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows.length > 0) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("nothing waited for a lock within 10 seconds");
}

/** Starts `then` while `hold` keeps its locks, and commits once `then` waits for one. */
async function whileHeld<T>(
  who: string,
  hold: (tx: ActorTx) => Promise<unknown>,
  then: () => Promise<T>,
): Promise<T> {
  let waiting: Promise<T> | undefined;
  await writeAs(who, async (tx) => {
    await hold(tx);
    waiting = then();
    waiting.catch(() => {});
    await lockWaited();
  });
  return waiting as Promise<T>;
}
const lockOrder = (order: string) => (tx: ActorTx) =>
  tx.client.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [order]);

before(async () => {
  h = await startSyncHarness();
  decisions = createWorkOrderApprovalDecisionsService({ pool: h.appPool });
  people.set("Ada", h.admin);
  for (const who of Object.keys(PEOPLE) as Who[])
    if (who !== "Ada") people.set(who, await h.person(`${who} Sample`));
  site = (await h.createSite("Example Mill", [])).id;
  otherSite = (await h.createSite("Example Yard", [])).id;
  await noCloseOutRequired(h.pool, site);
  await writeAs(h.admin, async (tx) => {
    await updateRecord(tx, "site", site, { request_sign_in_required: true });
    for (const [who, person] of people)
      if (who !== "Ada")
        members.set(
          who,
          (
            await createRecord<RecordFields>(tx, "site_member", {
              site_id: site,
              person_id: person,
              roles: [PEOPLE[who]],
            })
          ).id,
        );
    line = (
      await createRecord<RecordFields>(tx, "location", {
        site_id: site,
        name: "Example Line",
      })
    ).id;
    press = (
      await createRecord<RecordFields>(tx, "asset", {
        site_id: site,
        name: "Example Press",
        location_id: line,
      })
    ).id;
  });
  for (const who of people.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  agent = parseAgentWithKey(
    await ok("Ada", "POST", "/api/agents", {
      name: "Example Agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Manager"] }],
      company_role: null,
    }),
  ).agent.id;
});
after(() => h?.close());

beforeEach(async () => {
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rules("PATCH", "", { on: true });
  for (const who of members.keys()) await setRoles(who, [PEOPLE[who]]);
});

it("records who approved, when, the rule and the estimated cost, and moves no status", async () => {
  const by = await rule();
  const order = await make({ urgency: "high" });
  await edit(order, { estimated_cost: 4850 });
  const was = await orderOf(order);
  const made = await decided(approve("Grace", order));
  const { at, ...rest } = made;
  assert.ok(Math.abs(Date.parse(at) - Date.now()) < 60_000);
  assert.deepEqual(rest, {
    approval_id: (await asked(order)).id,
    work_order_id: order,
    decision: "approved",
    reason: null,
    by: { id: id("Grace"), name: "Grace Sample" },
    decided_as: "approver",
    rule: { id: by, name: "Big jobs" },
    estimated_cost: 4850,
    own_request: false,
    started_before: false,
  });
  assert.equal((await asked(order)).state, "approved");
  assert.equal(decisionStopsStart(made), false);
  assert.deepEqual((await standingDecisions(h.pool, [order])).get(order), made);
  const now = await orderOf(order);
  assert.deepEqual([now.status, now.version], [was.status, was.version]);

  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order_approval_decision WHERE work_order_id = $1",
    [order],
  );
  const [entry] = await readAuditTrail(
    h.pool,
    "work_order_approval_decision",
    rows[0]?.id ?? "",
  );
  assert.deepEqual(
    [entry?.created_by, entry?.actor_role, entry?.source],
    [id("Grace"), "Manager", "person"],
  );
  assert.equal(entry?.created_at.toISOString(), at);
  assert.equal(entry?.after_value.rule_name, "Big jobs");
  assert.equal(entry?.after_value.estimated_cost, 4850);
  const page: AuditPage = await ok(
    "Ada",
    "GET",
    `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
  );
  assert.ok(page.entries.length > 0, "Activity still reads");
});

it("refuses a rejection with no reason, and holds work it rejects before a start", async () => {
  await rule();
  const order = await make();
  assert.equal(await errorOf(reject("Grace", order, "  ")), "blank");
  assert.equal(
    await errorOf(reject("Grace", order, "x".repeat(501))),
    "too_long",
  );
  assert.equal((await asked(order)).state, "waiting");
  const made = await decided(reject("Grace", order, " Too dear "));
  assert.equal(made.reason, "Too dear");
  assert.equal(decisionStopsStart(made), true);
  assert.equal((await orderOf(order)).status, "approved");
});

it("lets rejected work be asked about again, and keeps the first answer", async () => {
  await rule();
  const order = await make();
  const first = (await decided(reject("Grace", order))).approval_id;
  await edit(order, { title: "Refit press seal" });
  await writeAs(id("Priya"), (tx) => askForApproval(tx, order, null));
  const again = await asked(order);
  assert.notEqual(again.id, first);
  assert.equal(again.state, "waiting");
  assert.equal((await standingDecisions(h.pool, [order])).size, 0);
  await decided(approve("Sam", order));
  const standing = (await standingDecisions(h.pool, [order])).get(order);
  assert.deepEqual(
    [standing?.decision, standing?.approval_id],
    ["approved", again.id],
  );
  assert.equal(await count(order), 2);
});

it("records a rejection after emergency work started, and stops nothing", async () => {
  await rule();
  const order = await make({ urgency: "emergency" });
  const early = await make({ urgency: "emergency" });
  await edit(order, { lead_id: id("Dana") });
  const move = (who: Who, kind: string, from: string) =>
    ok(who, "POST", `/api/work-orders/${order}/${kind}`, { from });
  await move("Priya", "plan", "approved");
  await readyToSchedule(h.pool, id("Priya"), order);
  await move("Priya", "schedule", "planned");
  await move("Dana", "start", "scheduled");
  const late = await decided(reject("Grace", order));
  assert.deepEqual([late.decision, late.started_before], ["rejected", true]);
  assert.equal(decisionStopsStart(late), false);
  assert.equal((await orderOf(order)).status, "in_progress");
  assert.equal((await asked(order)).started, true);

  const before = await decided(reject("Grace", early));
  assert.equal(before.started_before, false);
  assert.equal(decisionStopsStart(before), true, "rejected before it started");
});

it("lets work started offline carry on when its rejection got there first", async () => {
  await rule({ cost_over: 1000 });
  const order = await make();
  await edit(order, { lead_id: id("Dana") });
  const move = (who: Who, kind: string, from: string) =>
    ok(who, "POST", `/api/work-orders/${order}/${kind}`, { from });
  await move("Priya", "plan", "approved");
  await readyToSchedule(h.pool, id("Priya"), order);
  await move("Priya", "schedule", "planned");
  await edit(order, { estimated_cost: 4850 });
  const made = await decided(reject("Grace", order));
  assert.equal(decisionStopsStart(made), true);

  await move("Dana", "start", "scheduled");
  await writeAs(id("Dana"), (tx) =>
    recordStartedBefore(tx, made.approval_id, order),
  );
  const now = (await standingDecisions(h.pool, [order])).get(order);
  assert.deepEqual(now, { ...made, started_before: true });
  assert.equal(now && decisionStopsStart(now), false);
  assert.equal((await asked(order)).state, "rejected");
});

it("asks the named person or the backup, and nobody else whatever their role", async () => {
  await rule();
  const order = await make();
  for (const who of ["Ada", "Mona", "Priya", "Vic"] as const)
    assert.equal(await errorOf(approve(who, order)), "approval_not_asked", who);
  assert.equal(await errorOf(approve("Rita", order)), "not_found");
  assert.equal((await decided(approve("Sam", order))).decided_as, "backup");
});

it("lets any one holder of a named role decide, as the role is held now", async () => {
  await rule(BY_ROLE);
  const first = await make();
  const second = await make();
  assert.equal((await decided(approve("Mona", first))).decided_as, "approver");
  const refused = await approve("Grace", first);
  assert.ok("error" in refused && refused.error === "approval_decided");
  assert.equal(refused.decided.by.id, id("Mona"));

  await setRoles("Mona", ["Technician"]);
  assert.equal(await errorOf(approve("Mona", second)), "approval_not_asked");
  await setRoles("Dana", ["Technician", "Manager"]);
  assert.equal((await decided(approve("Dana", second))).decided_as, "approver");
  const { rows } = await h.pool.query<{ actor_role: string }>(
    `SELECT actor_role FROM audit_entry
     WHERE table_name = 'work_order_approval_decision' AND after_value ->> 'work_order_id' = $1`,
    [second],
  );
  assert.deepEqual(rows, [{ actor_role: "Manager" }]);
});

it("refuses a person whose role or access no longer lets them decide", async () => {
  await rule();
  const order = await make();
  await setRoles("Grace", ["Viewer"]);
  assert.equal(await errorOf(approve("Grace", order)), "role_refused");
  await setRoles("Grace", ["Manager"]);
  const ended = (at: Date | null) =>
    writeAs(h.admin, (tx) =>
      updateRecord(tx, "person", id("Grace"), {
        access_ended_at: at,
        access_ended_by: at && h.admin,
      }),
    );
  await ended(new Date());
  assert.equal(await errorOf(approve("Grace", order)), "not_found");
  await ended(null);
  await setRoles("Sam", ["Viewer"]);
  assert.equal(await errorOf(approve("Sam", order)), "role_refused");
  assert.equal(await count(order), 0);
});

it("refuses an agent or integration, whatever role it holds or rule names", async () => {
  await rule(BY_ROLE);
  const order = await make();
  assert.equal(
    await errorOf(send(agent, order, { decision: "approved" })),
    "approval_needs_person",
  );
  const { id: approval, version } = await asked(order);
  await setRoles("Dana", ["Admin"]);
  assert.equal(
    await errorOf(
      decisions.reassign(agent, approval, {
        version,
        approver_person_id: id("Dana"),
      }),
    ),
    "approval_needs_person",
  );
  assert.equal(await errorOf(reassign("Ada", order, agent)), "cannot_decide");
  assert.equal((await asked(order)).state, "waiting");
});

it("records a person approving their own request, unless the rule leaves it to the backup", async () => {
  await setRoles("Grace", ["Manager", "Planner"]);
  await rule();
  const allowed = await make({}, "Grace");
  assert.equal((await decided(approve("Grace", allowed))).own_request, true);
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);

  await rule({ forbid_own_request: true });
  const barred = await make({}, "Grace");
  for (const sent of [approve("Grace", barred), reject("Grace", barred)])
    assert.equal(await errorOf(sent), "approval_own_request");
  const made = await decided(approve("Sam", barred));
  assert.deepEqual([made.decided_as, made.own_request], ["backup", false]);
});

it("counts who sent the request a work order came from, and who accepted it", async () => {
  await rule({ ...BY_ROLE, forbid_own_request: true });
  const request = randomUUID();
  await writeAs(id("Mona"), (tx) =>
    createRecord(tx, "request", {
      id: request,
      site_id: site,
      asset_id: press,
      location_id: line,
      description: "Seal is leaking",
      token_hash: randomUUID().replaceAll("-", "").repeat(2),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  const order = randomUUID();
  await ok("Priya", "POST", `/api/requests/${request}/decision`, {
    kind: "approve",
    work_order_id: order,
    title: "Replace press seal",
    work_type: "corrective",
    urgency: "normal",
  });
  await setRoles("Priya", ["Planner", "Manager"]);
  for (const who of ["Mona", "Priya"] as const)
    assert.equal(
      await errorOf(approve(who, order)),
      "approval_own_request",
      who,
    );
  assert.equal((await decided(approve("Grace", order))).own_request, false);
});

it("answers the same decision sent again, and writes it once", async () => {
  await rule();
  const order = await make();
  const [one, two] = await whileHeld(id("Ada"), lockOrder(order), async () => {
    const { version } = await orderOf(order);
    const { id: approval } = await asked(order);
    const click = () =>
      decisions.decide(id("Grace"), approval, {
        facts_version: String(version),
        decision: "rejected",
        reason: "Too dear",
      });
    return Promise.all([click(), click()]);
  });
  assert.deepEqual(one, two);
  assert.ok("decided" in one && !("error" in one));
  await edit(order, { title: "Refit press seal" });
  const resent = await reject("Grace", order, "Too dear");
  assert.deepEqual(resent, one, "a lost answer is found again after an edit");
  assert.equal(
    await errorOf(reject("Grace", order, "Other")),
    "approval_decided",
  );
  assert.equal(await errorOf(approve("Grace", order)), "approval_decided");
  assert.equal(await count(order), 1);
});

it("lets one of many at once decide, and shows the others that decision", async () => {
  await rule(BY_ROLE);
  const order = await make();
  const answers = await whileHeld(id("Ada"), lockOrder(order), () =>
    Promise.all([
      approve("Grace", order),
      reject("Mona", order),
      approve("Sam", order),
      reject("Sam", order),
    ]),
  );
  const won = answers.filter((a) => !("error" in a));
  assert.equal(won.length, 1);
  const stands = (await standingDecisions(h.pool, [order])).get(order);
  for (const answer of answers) {
    assert.ok("decided" in answer, JSON.stringify(answer));
    assert.deepEqual(answer.decided, stands);
  }
  assert.equal(await count(order), 1);
});

it("decides on what the person saw, not on what changed under them", async () => {
  await rule();
  const order = await make();
  const { version } = await orderOf(order);
  const { id: approval } = await asked(order);
  const body = { facts_version: String(version), decision: "approved" };
  await edit(order, { estimated_cost: 9000 });
  assert.equal(
    await errorOf(decisions.decide(id("Grace"), approval, body)),
    "approval_work_changed",
  );
  const now = (await orderOf(order)).version;
  await edit(order, { lead_id: id("Dana") });
  const made = await decided(
    decisions.decide(id("Grace"), approval, {
      ...body,
      facts_version: String(now),
    }),
  );
  assert.equal(made.estimated_cost, 9000, "a new lead changes no decision");
});

const SHOWN = {
  estimated_hours: 2.5,
  planned_headcount: 4,
  labour_hours_override: 7.5,
  priority: 1,
  finish_by: new Date("2027-01-15T06:00:00Z"),
  urgency: "emergency",
};
for (const [field, value] of Object.entries(SHOWN))
  it(`asks again when ${field} changed after the person looked`, async () => {
    await rule();
    const order = await make();
    const { version } = await orderOf(order);
    const { id: approval } = await asked(order);
    await withActor(h.pool, id("Priya"), async (tx) => {
      // No edit can change urgency today: the database keeps it as raised.
      const kept = (does: string) =>
        field === "urgency" &&
        tx.client.query(
          `ALTER TABLE work_order ${does} TRIGGER hum_a_work_order_rules`,
        );
      // A new priority needs a reason.
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Press is down', true)",
      );
      await kept("DISABLE");
      await updateRecord(tx, "work_order", order, { [field]: value });
      await kept("ENABLE");
    });
    const body = { facts_version: String(version), decision: "approved" };
    assert.equal(
      await errorOf(decisions.decide(id("Grace"), approval, body)),
      "approval_work_changed",
    );
    assert.equal(await count(order), 0);
    await decided(approve("Grace", order));
  });

it("refuses an approval its rule, its site or a cancel ended, and one another rule replaced", async () => {
  const ends: ((order: string, by: string) => Promise<unknown>)[] = [
    (_, by) => rules("PATCH", `/${by}`, { enabled: false }),
    (_, by) => rules("DELETE", `/${by}`),
    () => rules("PATCH", "", { on: false }),
    (order) =>
      ok("Priya", "POST", `/api/work-orders/${order}/cancel`, {
        from: "approved",
        reason: "Not needed",
      }),
  ];
  for (const end of ends) {
    await rules("PATCH", "", { on: true });
    const by = await rule();
    const order = await make();
    await end(order, by);
    assert.equal(await errorOf(approve("Grace", order)), "approval_ended");
    assert.equal(
      await errorOf(reassign("Ada", order, id("Mona"))),
      "approval_ended",
    );
    assert.equal(await count(order), 0);
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
  const safety = await rule({ name: "Safety work", work_type: "safety" });
  await rule();
  const order = await make();
  const stale = (await asked(order)).id;
  await edit(order, { work_type: "safety" });
  const { version } = await orderOf(order);
  const body = { facts_version: String(version), decision: "approved" };
  assert.equal(
    await errorOf(decisions.decide(id("Grace"), stale, body)),
    "approval_ended",
  );
  assert.equal((await decided(approve("Grace", order))).rule.id, safety);
});

it("refuses a decision that was on its way when its rule went off", async () => {
  const by = await rule();
  const late = await make();
  const early = await make();
  await decided(reject("Grace", early));
  let sent: Promise<string | null> | undefined;
  await writeAs(h.admin, async (tx) => {
    await lockOrder(late)(tx);
    sent = errorOf(approve("Grace", late));
    await lockWaited();
    await rules("PATCH", `/${by}`, { enabled: false });
  });
  assert.equal(await sent, "approval_ended");
  assert.equal(await count(late), 0);
  assert.equal((await asked(early)).state, "rejected", "it keeps its record");
});

it("waits for a role change in flight, and refuses on what it left", async () => {
  await rule();
  const order = await make();
  const answer = await whileHeld(
    h.admin,
    async (tx) => {
      await lockPerson(tx, id("Grace"));
      await updateRecord(tx, "site_member", members.get("Grace") as string, {
        roles: ["Viewer"],
      });
    },
    () => errorOf(approve("Grace", order)),
  );
  assert.equal(answer, "role_refused");
  assert.equal(await count(order), 0);
});

it("hands a waiting approval to another person, and records who did", async () => {
  await rule(BY_ROLE);
  const order = await make();
  const { id: approval, version } = await asked(order);
  const sent = await reassign("Ada", order, id("Dana"));
  assert.deepEqual(sent, {
    reassigned: {
      approval_id: approval,
      work_order_id: order,
      version: version + 1,
      approver: { id: id("Dana"), name: "Dana Sample" },
    },
  });
  assert.deepEqual(
    await reassign("Ada", order, id("Dana"), version),
    sent,
    "sent again, it writes nothing",
  );
  const trail = await readAuditTrail(h.pool, "work_order_approval", approval);
  const entry = trail.at(-1);
  assert.equal(trail.length, 2);
  assert.deepEqual([entry?.created_by, entry?.actor_role], [h.admin, "Admin"]);
  assert.equal(entry?.before_value?.approver_role, "Manager");
  assert.equal(entry?.after_value.approver_person_id, id("Dana"));

  assert.equal(await errorOf(approve("Grace", order)), "approval_not_asked");
  assert.equal((await decided(approve("Dana", order))).decided_as, "approver");
  assert.equal(
    await errorOf(reassign("Ada", order, id("Mona"))),
    "approval_decided",
  );
  const [next] = (await rules("GET")).rules;
  assert.equal(next?.approver.kind, "role", "the rule itself is unchanged");
});

it("refuses a reassignment by anyone but an Admin, or to anyone it can't go to", async () => {
  await rule({ forbid_own_request: true });
  const order = await make();
  for (const who of ["Grace", "Sam", "Priya"] as const)
    assert.equal(
      await errorOf(reassign(who, order, id("Mona"))),
      "role_refused",
      who,
    );
  const outsider = await h.person("Olga Sample");
  await writeAs(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: otherSite,
      person_id: outsider,
      roles: ["Manager"],
    }),
  );
  for (const [to, problem] of [
    [id("Vic"), "cannot_decide"],
    [id("Rita"), "cannot_decide"],
    [outsider, "cannot_decide"],
    [randomUUID(), "cannot_decide"],
    [id("Sam"), "already_decides"],
    [id("Priya"), "own_request"],
  ] as const)
    assert.equal(await errorOf(reassign("Ada", order, to)), problem);

  const { version } = await asked(order);
  assert.equal(await errorOf(reassign("Ada", order, id("Mona"))), null);
  assert.equal(
    await errorOf(reassign("Ada", order, id("Dana"), version)),
    "approval_reassigned",
  );
  assert.equal((await decided(approve("Mona", order))).by.id, id("Mona"));
});

it("lets a reassignment and the old approver's answer meet only once", async () => {
  await rule();
  const order = await make();
  const [moved, answered] = await whileHeld(
    h.admin,
    lockOrder(order),
    async () =>
      Promise.all([
        errorOf(reassign("Ada", order, id("Mona"))),
        errorOf(approve("Grace", order)),
      ]),
  );
  assert.ok(
    (moved === null && answered === "approval_not_asked") ||
      (moved === "approval_decided" && answered === null),
    `${moved} ${answered}`,
  );
});

it("finds nothing under an id that isn't an approval, or a body it can't read", async () => {
  await rule();
  const order = await make();
  const good = { facts_version: "1", decision: "approved" };
  for (const unknown of ["nonsense", randomUUID(), order])
    assert.equal(
      await errorOf(decisions.decide(id("Grace"), unknown, good)),
      "not_found",
    );
  const { id: approval } = await asked(order);
  for (const body of [
    null,
    {},
    { ...good, facts_version: "" },
    { ...good, reason: "" },
  ])
    assert.equal(
      await errorOf(decisions.decide(id("Grace"), approval, body)),
      "bad_request",
    );
  assert.equal(
    await errorOf(decisions.reassign(h.admin, approval, { version: 1 })),
    "bad_request",
  );
});
