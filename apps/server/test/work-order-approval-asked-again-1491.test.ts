import assert from "node:assert/strict";
import { it } from "node:test";
import { updateRecord } from "@hum/db";
import { parseAgentProposalDetail, type Role } from "@hum/session";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import {
  activity,
  approvalsOn,
  approve,
  ask,
  begin,
  type Caller,
  cancel,
  decide,
  FINE,
  good,
  item,
  latest,
  orderAs,
  reject,
  said,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  agent,
  as,
  at,
  byKey,
  cost,
  edit,
  guestOn,
  h,
  id,
  line,
  listAt,
  make,
  objectAt,
  press,
  rule,
  rules,
  schedule,
  send,
  site,
  statusOf,
  textAt,
  writeAs,
} from "./approval-harness.ts";
import { callHeaders } from "./sync-harness.ts";

// Why an approval was asked again (#1491; DESIGN.md "An edit after approval"):
// what the edit changed, kept as it was at that moment.

const BIG = { cost_over: 2500 };
const SAFETY = { work_type: "safety" };
const ROSE = { estimated_cost: { from: 2400, to: 4850 } };
// The site's own currency.
const ROSE_TEXT =
  "Asked again because the estimated cost went from €2,400 to €4,850.";

/** The facts as they were sent, null where the answer says nothing of them. */
async function facts(order: string) {
  const { body } = await good(
    ask("Planner", "GET", `/api/work-orders/${order}`),
  );
  const { asked_again = null } = objectAt(body, "work_order", "approval");
  return asked_again;
}
/** Every ask Activity shows, newest first, with its reason. */
const asks = async (order: string) =>
  (await activity(order)).flatMap(({ action, fields }) =>
    /^(asked|submitted) /i.test(action)
      ? [[action, fields.find((f) => f.name === "Why")?.after ?? null]]
      : [],
  );
const FIRST = ["Asked for approval", null];

/** Scheduled work approved at 3,000, whose estimate then went down to 2,400. */
async function lowered(over: object = {}) {
  await rule("Big jobs", BIG);
  const order = await make(over);
  await cost(order, 3000);
  await schedule(order);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await cost(order, 2400);
  return order;
}

it("keeps the figures of the edit that crossed the limit, not of the last decision", async () => {
  const order = await lowered();
  assert.deepEqual(await approvalsOn(order), ["approved"]);
  assert.equal(await facts(order), null);
  await cost(order, 4850);
  assert.deepEqual(await facts(order), ROSE);
  assert.deepEqual(await asks(order), [["Asked again", ROSE_TEXT], FIRST]);

  const { id: approval } = await latest(order);
  const [big] = (await rules("GET")).rules;
  assert.ok(big);
  const later = {
    "a dearer estimate": () => cost(order, 5000),
    "an estimate back under the limit": () => cost(order, 100),
    "one over it again": () => cost(order, 9000),
    "a new name for the rule": () =>
      writeAs(h.admin, (tx) =>
        updateRecord(tx, "approval_rule", big.id, { name: "Dear jobs" }),
      ),
  };
  for (const [what, change] of Object.entries(later)) {
    await change();
    assert.equal((await latest(order)).id, approval, what);
    assert.deepEqual(await facts(order), ROSE, what);
    assert.deepEqual(
      await asks(order),
      [["Asked again", ROSE_TEXT], FIRST],
      what,
    );
  }
  assert.equal((await item(order)).facts.estimated_cost, 9000);
  assert.deepEqual(await said(approve("Supervisor", order)), FINE);
  const { decided, history } = await item(order);
  assert.deepEqual(
    [decided, ...history].map((d) => d?.estimated_cost),
    [9000, 3000],
  );
  assert.equal(await facts(order), null, "decided");
});

const CAUSES: Record<
  string,
  {
    rules: [string, object][];
    /** The work when it was approved, and what became of it since. */
    was: object;
    since?: object;
    edit: object;
    facts: object;
    text: string;
    by?: string;
  }
> = {
  "the work type alone": {
    rules: [
      ["Safety work", SAFETY],
      ["Big jobs", BIG],
    ],
    was: { estimated_cost: 3000 },
    edit: SAFETY,
    facts: { work_type: { from: "corrective", to: "safety" } },
    text: "Asked again because the work type changed from Corrective to Safety.",
    by: "Safety work",
  },
  "the cost, with a work type that crosses nothing": {
    rules: [["Big jobs", BIG]],
    was: { estimated_cost: 3000 },
    since: { estimated_cost: 2400 },
    edit: { estimated_cost: 4850, work_type: "inspection" },
    facts: ROSE,
    text: ROSE_TEXT,
  },
  "the cost and the work type, under a rule each": {
    rules: [
      ["Safety work", SAFETY],
      ["Big jobs", BIG],
    ],
    was: { estimated_cost: 3000 },
    since: { estimated_cost: 2400 },
    edit: { estimated_cost: 4850, ...SAFETY },
    facts: { ...ROSE, work_type: { from: "corrective", to: "safety" } },
    text: "Asked again because the estimated cost went from €2,400 to €4,850 and the work type changed from Corrective to Safety.",
    by: "Safety work",
  },
  "the one condition of a rule that wasn't met": {
    rules: [["Big safety jobs", { ...BIG, ...SAFETY }]],
    was: { estimated_cost: 3000, ...SAFETY },
    since: { estimated_cost: 2400 },
    edit: { estimated_cost: 4850 },
    facts: ROSE,
    text: ROSE_TEXT,
  },
  "a first estimate": {
    rules: [["Big jobs", BIG]],
    was: { estimated_cost: 3000 },
    since: { estimated_cost: null },
    edit: { estimated_cost: 4850 },
    facts: { estimated_cost: { from: null, to: 4850 } },
    text: "Asked again because the estimated cost went from no estimate to €4,850.",
  },
  "what crossed a lower rule, when a higher one asks": {
    rules: [
      ["Line work", { asset_id: null }],
      ["Big jobs", BIG],
    ],
    was: { estimated_cost: 2400 },
    edit: { estimated_cost: 4850 },
    facts: ROSE,
    text: ROSE_TEXT,
    by: "Line work",
  },
};
for (const [what, kase] of Object.entries(CAUSES))
  it(`names ${what}`, async () => {
    for (const [name, over] of kase.rules)
      await rule(name, name === "Line work" ? { location_id: line } : over);
    const order = await make();
    await edit(order, kase.was);
    assert.deepEqual(await said(approve("Manager", order)), FINE);
    if (kase.since) await edit(order, kase.since);
    assert.deepEqual(await approvalsOn(order), ["approved"]);
    await edit(order, kase.edit);
    assert.deepEqual(await facts(order), kase.facts);
    assert.deepEqual(await asks(order), [["Asked again", kase.text], FIRST]);
    assert.equal((await item(order)).rule.name, kase.by ?? kase.rules[0]?.[0]);
  });

it("says the later crossing when a higher rule replaces one asked again", async () => {
  await rule("Safety work", SAFETY);
  const order = await lowered();
  await cost(order, 4850);
  await edit(order, SAFETY);
  assert.deepEqual(await approvalsOn(order), ["approved", "ended", "waiting"]);
  assert.deepEqual(await facts(order), {
    work_type: { from: "corrective", to: "safety" },
  });
  assert.deepEqual(await asks(order), [
    [
      "Asked again",
      "Asked again because the work type changed from Corrective to Safety.",
    ],
    ["Asked again", ROSE_TEXT],
    FIRST,
  ]);
});

const heldAndResumed = async (order: string) => {
  const path = `/api/work-orders/${order}`;
  await good(
    ask("Technician", "POST", `${path}/hold`, {
      from: "in_progress",
      reason_key: "parts",
    }),
  );
  await cost(order, 4850);
  const { body } = await good(ask("Technician", "GET", path));
  await good(
    ask("Technician", "POST", `${path}/resume`, {
      hold_id: listAt(body, "holds").at(-1)?.id,
    }),
  );
};
const STARTED: Record<string, (order: string) => Promise<unknown>> = {
  "in progress": async (order) => {
    await good(begin("Technician", order));
    await cost(order, 4850);
  },
  "on hold after its start": async (order) => {
    await good(begin("Technician", order));
    await heldAndResumed(order);
  },
  "started with no signal, which Hum hears later": async (order) => {
    await cost(order, 4850);
    assert.deepEqual(await startByPhone("Technician", order), [
      "applied",
      null,
    ]);
  },
};
for (const [what, work] of Object.entries(STARTED))
  it(`has the reason in Activity for work ${what}`, async () => {
    const order = await lowered();
    await work(order);
    assert.equal(await statusOf(order), "in_progress");
    const { approval } = await orderAs("Technician", order);
    assert.ok(approval?.state === "waiting" && approval.started_before);
    assert.deepEqual(await facts(order), ROSE);
    assert.deepEqual(await asks(order), [["Asked again", ROSE_TEXT], FIRST]);
    assert.equal((await activity(order))[0]?.action, "Started before approval");
    assert.deepEqual(await said(approve("Manager", order)), FINE);
  });

it("asks again after a rejection that came once the work had started", async () => {
  const order = await lowered();
  await good(begin("Technician", order));
  await cost(order, 4850);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  await cost(order, 2000);
  assert.deepEqual(await approvalsOn(order), ["approved", "rejected"]);
  await cost(order, 6000);
  assert.deepEqual(await facts(order), {
    estimated_cost: { from: 2000, to: 6000 },
  });
  assert.equal((await asks(order)).length, 3);
  assert.equal(await statusOf(order), "in_progress");
});

it("keeps Submitted again its own words after a rejection before the start", async () => {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  const order = await make();
  await cost(order, 3000);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  await cost(order, 2400);
  await cost(order, 4850);
  assert.deepEqual(await approvalsOn(order), ["rejected"]);
  assert.equal(await facts(order), null);
  assert.deepEqual(await asks(order), [FIRST]);
  await good(submit(order, (await latest(order)).id));
  assert.equal(await facts(order), null);
  assert.deepEqual(await asks(order), [["Submitted again", null], FIRST]);
  await edit(order, SAFETY);
  assert.deepEqual(await facts(order), {
    work_type: { from: "corrective", to: "safety" },
  });
});

it("says nothing new on a first ask, one that replaces it, or an old row", async () => {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  const first = await make();
  await cost(first, 4850);
  assert.equal(await facts(first), null);
  await edit(first, SAFETY);
  assert.deepEqual(await approvalsOn(first), ["ended", "waiting"]);
  assert.equal(await facts(first), null, "nobody had decided");
  assert.deepEqual(await asks(first), [FIRST, FIRST]);
  await good(cancel(first));

  const old = await make();
  await cost(old, 3000);
  assert.deepEqual(await said(approve("Manager", old)), FINE);
  await cost(old, 2400);
  await cost(old, 4850);
  // As a server from before this wrote it, which the triggers refuse now.
  const client = await h.pool.connect();
  try {
    await client.query("SET session_replication_role = replica");
    for (const [table, column, key] of [
      ["work_order_approval", "matched", "id"],
      ["audit_entry", "after_value", "record_id"],
    ])
      await client.query(
        `UPDATE ${table} SET ${column} = ${column} #- $2 WHERE ${key} = $1`,
        [
          (await latest(old)).id,
          table === "audit_entry"
            ? ["matched", "asked_again"]
            : ["asked_again"],
        ],
      );
  } finally {
    await client.query("SET session_replication_role = DEFAULT");
    client.release();
  }
  assert.equal(await facts(old), null);
  const { approval } = await orderAs("Planner", old);
  assert.equal(approval?.state, "waiting");
  assert.equal((await asks(old))[0]?.[1], null, "it never guesses");
});

it("asks nobody and keeps the sentence when an import refreshes the work", async () => {
  const order = await lowered();
  const refresh = (estimated_cost: number) =>
    writeAs(id("Planner"), async (tx) => {
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      const before = await tx.client.query(
        "SELECT * FROM work_order WHERE id = $1",
        [order],
      );
      await updateRecord(tx, "work_order", order, { estimated_cost });
      const { askForApproval, ruledWorkOf } = await import(
        "../src/work-order-approvals.ts"
      );
      await askForApproval(tx, order, ruledWorkOf(before.rows[0]));
    });
  await refresh(4850);
  assert.deepEqual(await approvalsOn(order), ["approved"]);
  assert.equal(await facts(order), null);
  await refresh(2400);
  await cost(order, 4850);
  await refresh(7000);
  assert.deepEqual(await approvalsOn(order), ["approved", "waiting"]);
  assert.deepEqual(await facts(order), ROSE);
});

it("uses what the work was when an agent's edit landed, or its proposal was accepted", async () => {
  // An agent may not touch the estimate, so what it can cross is the work type.
  await rule("Big safety jobs", { ...BIG, ...SAFETY });
  const order = await make(SAFETY);
  await cost(order, 3000);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await edit(order, { work_type: "corrective" });
  const byAgent = () =>
    good(
      ask(byKey(), "PATCH", `/api/work-orders/${order}`, {
        ...SAFETY,
        reason: "The guard is missing",
      }),
    );
  await byAgent();
  assert.deepEqual(await facts(order), {
    work_type: { from: "corrective", to: "safety" },
  });
  const [entry] = await activity(order);
  assert.deepEqual(
    [entry?.action, entry?.actorName, entry?.reason],
    ["Asked again", "Example Agent", null],
  );
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await edit(order, { work_type: "corrective", estimated_cost: 2400 });

  const grant = (on: boolean) =>
    good(
      ask("Admin", "PUT", `/api/agents/${agent}/grants`, {
        site_id: site,
        action: "editWorkOrders",
        on,
      }),
    );
  await grant(false);
  try {
    const { body } = await byAgent();
    const path = `/api/agent-proposals/${textAt(body, "proposal", "id")}`;
    const seenNow = async () =>
      parseAgentProposalDetail((await good(ask("Planner", "GET", path))).body)
        .proposal.seen;
    const stale = await seenNow();
    await edit(order, { work_type: "inspection", estimated_cost: 4850 });
    const refused = await ask("Planner", "POST", `${path}/confirm`, {
      seen: stale,
    });
    assert.deepEqual(
      [refused.status, at(refused.body, "error")],
      [409, "proposal_changed"],
    );
    const finalize = () =>
      createAgentProposalsService({
        pool: h.appPool,
        now: () => Date.now() + 3_600_000,
      }).finalizeDue();
    await finalize();
    assert.deepEqual(await approvalsOn(order), ["approved", "approved"]);
    assert.equal((await asks(order)).length, 2, "a stale one records nothing");
    await good(
      ask("Planner", "POST", `${path}/confirm`, {
        seen: await seenNow(),
        choices: { work_type: "proposed" },
      }),
    );
    await finalize();
    assert.deepEqual(
      await facts(order),
      { work_type: { from: "inspection", to: "safety" } },
      "not the estimate, which passed the limit before it was accepted",
    );
    assert.equal(
      (await asks(order))[0]?.[1],
      "Asked again because the work type changed from Inspection to Safety.",
    );
  } finally {
    await grant(true);
  }
});

it("refuses an answer to the facts from before it was asked again", async () => {
  await rule("Big jobs", BIG);
  const order = await make();
  await cost(order, 3000);
  const seen = await item(order);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await cost(order, 2400);
  await cost(order, 4850);
  const { facts_version } = seen;
  const answer = (approval: string) =>
    said(
      ask("Manager", "POST", `/api/work-order-approvals/${approval}/decision`, {
        facts_version,
        decision: "rejected",
        reason: "Too dear this month",
      }),
    );
  assert.deepEqual(await answer(seen.approval_id), [409, "approval_decided"]);
  const now = await item(order);
  assert.deepEqual(await answer(now.approval_id), [
    409,
    "approval_work_changed",
  ]);
  assert.deepEqual(await approvalsOn(order), ["approved", "waiting"]);
  assert.match(now.facts_version, /^\d+\.[0-9a-f]{24}\.[0-9a-f]{24}$/);
  assert.equal((await item(order)).facts_version, now.facts_version);
  assert.deepEqual(
    await said(
      decide("Manager", order, {
        decision: "approved",
        facts_version: now.facts_version,
      }),
    ),
    FINE,
  );
});

const saysWhy = (body: unknown) =>
  /asked_again|Asked again/.test(JSON.stringify(body));

it("tells each reader only what they already read", async () => {
  const order = await lowered();
  await cost(order, 4850);
  const { id: approval } = await latest(order);
  const paths = {
    order: `/api/work-orders/${order}`,
    list: `/api/sites/${site}/work-orders`,
    asset: `/api/assets/${press}/work-orders`,
    item: `/api/work-order-approvals/${approval}`,
    activity: `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
  };
  const reads = async (by: Caller) => {
    const got: Record<string, unknown> = {};
    for (const [what, path] of Object.entries(paths)) {
      const { status, body } = await ask(by, "GET", path);
      got[what] = status < 300 ? saysWhy(body) : status;
    }
    return got;
  };
  const records = { order: true, list: true, asset: true, activity: true };
  for (const who of ["Admin", "Manager", "Supervisor"] as const)
    assert.deepEqual(await reads(who), { ...records, item: true }, who);
  for (const who of ["Planner", "Technician"] as const)
    assert.deepEqual(await reads(who), { ...records, item: 403 }, who);
  const others: [Role, object][] = [
    ["Storekeeper", { ...records, item: 403 }],
    ["Viewer", { ...records, item: 403 }],
    [
      "Requester",
      { order: 404, list: 404, asset: 404, item: 404, activity: 404 },
    ],
  ];
  for (const [role, expected] of others) {
    const { by } = await someone(`Remy ${role}`, role);
    assert.deepEqual(await reads(by), expected, role);
  }
  const { body: shown } = await good(ask("Technician", "GET", paths.order));
  assert.equal(
    at(shown, "work_order", "estimated_cost"),
    4850,
    "whoever reads the reason reads the estimate",
  );

  const byAgent = await reads(byKey());
  assert.deepEqual(
    byAgent,
    { order: false, list: false, asset: false, item: 403, activity: false },
    "a key reads no approval, in Activity either",
  );
  const { body: log } = await good(ask(byKey(), "GET", paths.activity));
  const costs = listAt(log, "entries").filter((entry) =>
    listAt(entry, "fields").some((f) => f.name === "Estimated cost"),
  );
  assert.ok(
    costs.length >= 3,
    "it reads the estimates, from the edits themselves",
  );

  const guest = await guestOn(order);
  const jobs = await guest.call("GET", "/api/guest/work-orders");
  assert.equal(jobs.status, 200, JSON.stringify(jobs.body));
  assert.match(JSON.stringify(jobs.body), /"approval":\{"state":"held"\}/);
  assert.equal(saysWhy(jobs.body), false);
  for (const path of Object.values(paths)) {
    const { status, body } = await guest.call("GET", path);
    assert.ok(status >= 400 || !saysWhy(body), `${path} ${status}`);
  }
});

it("has the entry and its reason in the export, and none in a phone's records", async () => {
  const order = await lowered();
  await cost(order, 4850);
  const res = await h.app.request(
    `http://hum.test/api/sites/${site}/audit/exports`,
    { method: "POST", headers: callHeaders(as("Admin")), body: "{}" },
  );
  const csv = await res.text();
  assert.match(res.headers.get("content-type") ?? "", /^text\/csv/, csv);
  const code = (await orderAs("Planner", order)).code ?? "";
  const rows = csv
    .split("\n")
    .filter((row) => row.includes(code) && row.includes(ROSE_TEXT));
  assert.equal(rows.length, 1, code);
  assert.match(rows[0] ?? "", /"Asked again"/);

  const pulled = await send(as("Technician"), "POST", "/api/sync/pull", {
    cursors: {},
  });
  assert.equal(pulled.status, 200);
  assert.equal(saysWhy(pulled.body), false);
});
