import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { createRecord, type RecordFields } from "@hum/db";
import {
  parseAgentProposalDetail,
  parsePersonWithLink,
  parsePhoneSignIn,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { firstApprovalRule } from "../src/approval-rules.ts";
import { createSyncService, REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { approvalRecipients } from "../src/work-order-approval-reads.ts";
import { detailIn } from "./approval-answers.ts";
import {
  activity,
  approvalsOn,
  approve,
  ask,
  atOnce,
  begin,
  type Caller,
  FINE,
  fromRequestBy,
  good,
  item,
  latest,
  orderAs,
  queue,
  reject,
  said,
  someone,
} from "./approval-calls.ts";
import {
  agent,
  byKey,
  cost,
  edit,
  h,
  id,
  line,
  listAt,
  make,
  NAMES,
  outcomeOf,
  press,
  receiptOf,
  rule,
  schedule,
  send,
  shelf,
  site,
  statusOf,
  store,
  textAt,
  writeAs,
} from "./approval-harness.ts";

// An edit that crosses a rule after a decision (#1491; Approval rules 5, 7 and
// 9), over HTTP and from phones.

const HELD = [409, "work_order_waiting_approval"] as const;
const BIG = { cost_over: 2500 };
const SAFETY = { work_type: "safety" };

type Sent = Partial<Change> & Pick<Change, "record_id" | "fields">;
/** One push of these changes, in order, with each one's outcome. */
async function batch(who: Caller, changes: Sent[]) {
  const { body } = await good(
    ask(who, "POST", "/api/sync/push", {
      changes: changes.map((change) => ({
        change_id: randomUUID(),
        table: "work_order",
        site_id: site,
        op: "command",
        base: {},
        made_at: new Date().toISOString(),
        ...change,
      })),
    }),
  );
  return listAt(body, "receipts").map((sent) =>
    receiptOf({ receipts: [sent] }),
  );
}

const askedIn = async (order: string) =>
  (await activity(order)).filter((e) => /^Asked (again|for)/.test(e.action))
    .length;

/** The work type an edit crossed a rule with. */
const became = (from: string, to = "safety") => ({ work_type: { from, to } });
/** Why the waiting approval was asked again. */
async function againOf(order: string) {
  const { approval } = await orderAs("Planner", order);
  return approval?.state === "waiting" ? approval.asked_again : undefined;
}

/** Exactly one approval waits, with why, Activity has one entry for it, and it names each person once. */
async function waitsOnce(
  order: string,
  before: string[],
  what: string,
  why: object = became("corrective"),
) {
  assert.deepEqual(await approvalsOn(order), [...before, "waiting"], what);
  assert.deepEqual(await againOf(order), why, what);
  assert.equal(await askedIn(order), before.length + 1, what);
  const { waits } = await approvalRecipients(h.pool, (await latest(order)).id);
  assert.deepEqual(
    waits.toSorted(),
    [id("Manager"), id("Supervisor")].toSorted(),
    what,
  );
}

/** Scheduled work, asked about for its cost and approved at 3,000. */
async function approvedWork() {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  const order = await make();
  await cost(order, 3000);
  await schedule(order);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  return order;
}

/**
 * Work whose type is `server` on Hum and `device` on `who`'s phone. `settle`
 * and `undo` push that person's choice, and `choice` makes one to send later.
 */
async function clashed(
  server: string,
  device: string,
  who: Caller = "Planner",
  made_as = "corrective",
) {
  const order = await make({ work_type: made_as });
  await edit(order, { work_type: server });
  const [clash] = await batch(who, [
    {
      op: "update",
      record_id: order,
      fields: { work_type: device },
      base: { work_type: 1 },
      made_offline: true,
    },
  ]);
  if (clash?.outcome !== "conflict") assert.fail(JSON.stringify(clash));
  const conflict = clash.conflicts[0]?.id ?? assert.fail("no conflict");
  const answer = async (fields: Change["fields"], change_id = randomUUID()) => {
    const [sent] = await batch(who, [
      { table: "sync_conflict", record_id: conflict, change_id, fields },
    ]);
    assert.equal(sent?.outcome, "applied", JSON.stringify(sent));
    return change_id;
  };
  /** Keeps the phone's value over the one Hum holds now. */
  const choice = async () => {
    const { rows } = await h.pool.query<{ seen: number }>(
      "SELECT (field_versions ->> 'work_type')::int AS seen FROM work_order WHERE id = $1",
      [order],
    );
    return { kind: "settle", keep: "device", seen: rows[0]?.seen ?? 0 };
  };
  return {
    order,
    conflict,
    choice,
    settle: async () => answer(await choice()),
    undo: (change_id: string) => answer({ kind: "undo", change_id }),
  };
}

const DECIDED = {
  approved: { decide: approve, after: ["approved", "waiting"] },
  rejected: { decide: reject, after: ["rejected"] },
} as const;

for (const [state, { decide, after }] of Object.entries(DECIDED)) {
  it(`settles a choice made before its author's access ended on ${state} work`, async () => {
    await rule("Inspections", { work_type: "inspection" });
    await rule("Safety work", SAFETY);
    const author = await h.person(`Noor Sample ${state}`);
    await writeAs(h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: author,
        roles: ["Planner"],
      }),
    );
    const { device_id, token } = await h.signIn(author);
    const { order, conflict, choice } = await clashed(
      "inspection",
      "safety",
      h.bearer(token),
    );
    const queued = await choice();
    assert.deepEqual(await said(decide("Manager", order)), FINE);

    await good(ask("Admin", "POST", `/api/people/${author}/end-access`));
    const restored = await good(
      ask("Admin", "POST", `/api/people/${author}/restore`),
    );
    const { link } = parsePersonWithLink(restored.body);
    const signedIn = await send({}, "POST", `/api/links/${link.token}`, {
      password: "brass flange washer six",
      client: "phone",
      device_id,
    });
    const back = h.bearer(parsePhoneSignIn(signedIn.body).token);
    const change_id = randomUUID();
    const [late] = await batch(back, [
      {
        table: "sync_conflict",
        record_id: conflict,
        change_id,
        fields: queued,
        made_offline: true,
        access: 0,
      },
    ]);
    if (late?.outcome !== "late") assert.fail(JSON.stringify(late));
    assert.deepEqual(await approvalsOn(order), [state], "it waits for review");

    const { rows } = await h.pool.query<{ version: number }>(
      "SELECT version FROM work_order WHERE id = $1",
      [order],
    );
    const seen = rows[0]?.version ?? 0;
    // Accepting it takes both the review queue and work order edits.
    const reviewer = await someone(`Ines ${state}`, "Supervisor", "Planner");
    const [accepted] = await batch(reviewer.by, [
      {
        table: "sync_conflict",
        record_id: late.review_id,
        fields: { kind: "accept", seen },
      },
    ]);
    assert.equal(accepted?.outcome, "applied", JSON.stringify(accepted));
    assert.deepEqual(await approvalsOn(order), [state], "Undo is still open");
    await createSyncService({
      pool: h.appPool,
      now: () => Date.now() + REVIEW_UNDO_GRACE_MS + 1000,
    }).finalizeDue();

    assert.equal((await orderAs("Planner", order)).work_type, "safety");
    assert.deepEqual(await approvalsOn(order), after);
    const written = await h.pool.query<{ table_name: string }>(
      `SELECT DISTINCT table_name FROM audit_entry
       WHERE created_by = $1 AND change_id = $2 AND device_id = $3
         AND (table_name = 'work_order' AND record_id = $4
              OR table_name = 'work_order_approval')
       ORDER BY table_name`,
      [author, change_id, device_id, order],
    );
    const asked = state === "approved" ? ["work_order_approval"] : [];
    assert.deepEqual(
      written.rows.map((row) => row.table_name),
      ["work_order", ...asked],
      "the author's own, from their phone",
    );
    if (state === "approved") {
      assert.deepEqual(await againOf(order), became("inspection"));
      const [entry] = await activity(order);
      assert.deepEqual(
        [entry?.action, entry?.actorName],
        ["Asked again", `Noor Sample ${state}`],
      );
    }
  });

  it(`reads the rules when a settled conflict is undone on ${state} work`, async () => {
    await rule("Safety work", SAFETY);
    const { order, settle, undo } = await clashed("safety", "inspection");
    assert.deepEqual(await said(decide("Manager", order)), FINE);
    const settled = await settle();
    assert.deepEqual(await approvalsOn(order), [state], "out of the rule");
    await undo(settled);
    assert.equal((await orderAs("Planner", order)).work_type, "safety");
    assert.deepEqual(await approvalsOn(order), after, "back into it");
    assert.deepEqual(
      await againOf(order),
      state === "approved" ? became("inspection") : undefined,
    );
  });
}

it("leaves the approval waiting when the Undo takes the work back out of the rule", async () => {
  await rule("Inspections", { work_type: "inspection" });
  await rule("Safety work", SAFETY);
  const { order, settle, undo } = await clashed(
    "corrective",
    "safety",
    "Planner",
    "inspection",
  );
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await undo(await settle());
  assert.equal((await orderAs("Planner", order)).work_type, "corrective");
  await waitsOnce(order, ["approved"], "undone");
  await settle();
  await waitsOnce(order, ["approved"], "settled again");
  assert.deepEqual(await said(approve("Manager", order)), FINE);
});

/** A start, the time it took, and two later changes, as one phone queued them. */
const phoneDay = (order: string, made_offline: boolean): Sent[] => {
  const changes: Sent[] = [
    { record_id: order, fields: { kind: "start", from: "scheduled" } },
    {
      table: "work_order_time",
      record_id: randomUUID(),
      op: "create",
      fields: {
        work_order_id: order,
        person_id: id("Technician"),
        kind: "manual",
        started_at: new Date(Date.now() - 3_600_000).toISOString(),
        ended_at: new Date(Date.now() - 1_800_000).toISOString(),
      },
    },
    {
      table: "comment",
      record_id: randomUUID(),
      op: "create",
      fields: { work_order_id: order, body: "Seal is out" },
    },
    { record_id: order, fields: { kind: "complete", from: "in_progress" } },
  ];
  return changes.map((change) => ({ ...change, made_offline }));
};

const keptOf = async (order: string) =>
  (
    await h.pool.query<{ time: string; comments: string }>(
      `SELECT (SELECT count(*) FROM work_order_time WHERE work_order_id = $1) AS time,
              (SELECT count(*) FROM comment WHERE work_order_id = $1) AS comments`,
      [order],
    )
  ).rows[0];

it("keeps a start made offline before Hum heard that an edit reopened the approval, and all that followed it", async () => {
  const order = await approvedWork();
  await edit(order, SAFETY);
  assert.deepEqual(await approvalsOn(order), ["approved", "waiting"]);
  const sent = await batch("Technician", phoneDay(order, true));
  assert.deepEqual(
    sent.map((receipt) => receipt.outcome),
    ["applied", "applied", "applied", "applied"],
    JSON.stringify(sent),
  );
  assert.equal(await statusOf(order), "complete");
  assert.deepEqual(await keptOf(order), { time: "1", comments: "1" });
  const { approval } = await orderAs("Planner", order);
  assert.ok(approval?.state === "waiting" && approval.started_before);
  assert.equal((await activity(order))[0]?.action, "Started before approval");
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  assert.equal((await item(order)).decided?.started_before, true);
  assert.equal(await statusOf(order), "complete");
});

it("refuses the same start made with a signal, and only what needs it", async () => {
  const order = await approvedWork();
  await edit(order, SAFETY);
  const sent = await batch("Technician", phoneDay(order, false));
  const [start, time, comment, complete] = sent;
  assert.ok(start && time && comment && complete);
  assert.deepEqual(outcomeOf(start), [
    "refused",
    "work_order_waiting_approval",
  ]);
  assert.deepEqual(
    [time.outcome, comment.outcome, complete.outcome],
    ["applied", "applied", "refused"],
    JSON.stringify(sent),
  );
  assert.deepEqual(await keptOf(order), { time: "1", comments: "1" });
  assert.deepEqual(await said(begin("Technician", order)), HELD);
  assert.equal(await statusOf(order), "scheduled");
  assert.equal((await latest(order)).started, false);
});

it("asks once more when the cost drops to the limit and rises past it, and keeps both decisions", async () => {
  const order = await approvedWork();
  await cost(order, 2500);
  assert.deepEqual(await approvalsOn(order), ["approved"], "at the limit");
  await cost(order, 4850);
  await waitsOnce(order, ["approved"], "over it again", {
    estimated_cost: { from: 2500, to: 4850 },
  });
  assert.deepEqual(await said(approve("Supervisor", order)), FINE);
  const { decided, history } = await item(order);
  assert.deepEqual(
    [decided, ...history].map((d) => [
      d?.decision,
      d?.by.name,
      d?.estimated_cost,
    ]),
    [
      ["approved", NAMES.Supervisor, 4850],
      ["approved", NAMES.Manager, 3000],
    ],
  );
});

for (const started of [false, true])
  it(`reopens work on hold ${started ? "after its start, which resumes" : "before any start, which can't start"}`, async () => {
    const order = await approvedWork();
    if (started) assert.deepEqual(await said(begin("Technician", order)), FINE);
    const status = started ? "in_progress" : "scheduled";
    const path = `/api/work-orders/${order}`;
    const held = await good(
      ask("Technician", "POST", `${path}/hold`, {
        from: status,
        reason_key: "parts",
      }),
    );
    await edit(order, SAFETY);
    const { approval } = await orderAs("Technician", order);
    assert.ok(approval?.state === "waiting");
    assert.equal(approval.started_before, started);
    const { holds } = detailIn(held.what, held.body);
    const resume = () =>
      said(
        ask("Technician", "POST", `${path}/resume`, {
          hold_id: holds.at(-1)?.id,
        }),
      );
    if (!started) {
      assert.deepEqual(await resume(), HELD);
      assert.equal(await statusOf(order), "on_hold");
      assert.deepEqual(await said(approve("Manager", order)), FINE);
    }
    assert.deepEqual(await resume(), FINE);
    assert.equal(await statusOf(order), status);
  });

const crossing = (order: string): Sent => ({
  op: "update",
  record_id: order,
  fields: SAFETY,
  base: { work_type: 1 },
  change_id: randomUUID(),
  made_at: new Date().toISOString(),
});
const REPEATS: Record<string, (order: string) => Promise<unknown>> = {
  "a phone's edit sent again": async (order) => {
    const change = crossing(order);
    const first = await batch("Planner", [change]);
    const again = await batch("Planner", [change]);
    assert.deepEqual(
      [first[0]?.outcome, again[0]?.replayed],
      ["applied", true],
    );
  },
  "an edit saved twice": async (order) => {
    await edit(order, SAFETY);
    await edit(order, SAFETY);
  },
  "the same edit saved twice at once": (order) =>
    atOnce(order, [() => edit(order, SAFETY), () => edit(order, SAFETY)]),
  "an edit on the web and one from a phone at once": (order) =>
    atOnce<unknown>(order, [
      () => edit(order, SAFETY),
      () => batch("Planner", [crossing(order)]),
    ]),
  "a second crossing while it waits": async (order) => {
    await edit(order, SAFETY);
    await edit(order, { work_type: "corrective" });
    await edit(order, SAFETY);
    await cost(order, 100);
    await cost(order, 9000);
  },
};
for (const [what, repeat] of Object.entries(REPEATS))
  it(`asks once on ${what}`, async () => {
    const order = await approvedWork();
    await repeat(order);
    await waitsOnce(order, ["approved"], what);
  });

it("names someone who holds the approver's role and is the backup once", async () => {
  await rule("Safety work", {
    ...SAFETY,
    approver_person_id: null,
    approver_role: "Manager",
    backup_person_id: id("Manager"),
  });
  const order = await make(SAFETY);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await edit(order, { work_type: "corrective" });
  await edit(order, SAFETY);
  const { waits } = await approvalRecipients(h.pool, (await latest(order)).id);
  assert.deepEqual(
    waits.filter((person) => person === id("Manager")),
    [id("Manager")],
  );
  assert.equal(new Set(waits).size, waits.length);
});

it("asks the approver and the backup again, and the backup decides", async () => {
  const order = await approvedWork();
  assert.equal((await queue("Supervisor")).count, 0);
  await edit(order, SAFETY);
  const waits_for = {
    kind: "person",
    id: id("Manager"),
    name: NAMES.Manager,
  };
  const backup = {
    id: id("Supervisor"),
    name: NAMES.Supervisor,
    can_decide: true,
  };
  const seen = await item(order, "Supervisor");
  assert.deepEqual([seen.waits_for, seen.asked.backup], [waits_for, backup]);
  assert.deepEqual(seen.you, {
    may_decide: true,
    as: "backup",
    own_request: false,
    barred_own_request: false,
  });
  for (const who of ["Manager", "Supervisor"] as const) {
    const { count, items } = await queue(who);
    assert.deepEqual(
      [count, items.map((one) => [one.work_order.id, one.waits_for_me])],
      [1, [[order, true]]],
      who,
    );
  }
  assert.deepEqual(await said(approve("Supervisor", order)), FINE);
  const { decided } = await item(order);
  assert.deepEqual(
    [decided?.by.name, decided?.decided_as],
    [NAMES.Supervisor, "backup"],
  );
  assert.equal((await queue("Manager")).count, 0);
});

it("goes to the backup when it reopens work the approver asked for, under a rule that bars that", async () => {
  await rule("Safety work", { ...SAFETY, forbid_own_request: true });
  const order = await fromRequestBy(id("Manager"));
  await edit(order, SAFETY);
  assert.deepEqual(await said(approve("Supervisor", order)), FINE);
  await edit(order, { work_type: "corrective" });
  await edit(order, SAFETY);
  assert.deepEqual((await item(order, "Supervisor")).waits_for, {
    kind: "person",
    id: id("Supervisor"),
    name: NAMES.Supervisor,
  });
  assert.equal((await queue("Manager")).count, 0);
  assert.equal((await queue("Supervisor")).count, 1);
  assert.deepEqual(await said(approve("Manager", order)), [
    403,
    "approval_own_request",
  ]);
  assert.deepEqual(await said(approve("Supervisor", order)), FINE);
});

it("reopens on an agent's edit and on a proposal a person accepts", async () => {
  await rule("Inspections", { work_type: "inspection" });
  await rule("Safety work", SAFETY);
  const grant = (on: boolean) =>
    good(
      ask("Admin", "PUT", `/api/agents/${agent}/grants`, {
        site_id: site,
        action: "editWorkOrders",
        on,
      }),
    );
  const byAgent = (order: string, work_type: string) =>
    good(
      ask(byKey(), "PATCH", `/api/work-orders/${order}`, {
        work_type,
        reason: "The guard is missing",
      }),
    );
  const order = await make({ work_type: "inspection" });
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  await byAgent(order, "safety");
  assert.deepEqual(await approvalsOn(order), ["approved", "waiting"]);
  assert.deepEqual(await said(approve("Manager", order)), FINE);

  await grant(false);
  try {
    const { body } = await byAgent(order, "inspection");
    const path = `/api/agent-proposals/${textAt(body, "proposal", "id")}`;
    const shown = await good(ask("Planner", "GET", path));
    const { seen } = parseAgentProposalDetail(shown.body).proposal;
    await good(ask("Planner", "POST", `${path}/confirm`, { seen }));
    assert.deepEqual(await approvalsOn(order), ["approved", "approved"]);
    await createAgentProposalsService({
      pool: h.appPool,
      now: () => Date.now() + 3_600_000,
    }).finalizeDue();
    await waitsOnce(
      order,
      ["approved", "approved"],
      "accepted",
      became("safety", "inspection"),
    );
  } finally {
    await grant(true);
  }
});

it("refuses to move a work order to another asset or location, and asks nobody", async () => {
  await rule("Work in the store", { location_id: store });
  await rule("Line work", { location_id: line });
  const order = await make();
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  const before = await latest(order);
  const moves: Change["fields"][] = [
    { asset_id: shelf },
    { location_id: store },
  ];
  for (const move of moves) {
    const { status, body } = await ask(
      "Planner",
      "PATCH",
      `/api/work-orders/${order}`,
      move,
    );
    assert.equal(status, 400, JSON.stringify(body));
    const [sent] = await batch("Planner", [
      { op: "update", record_id: order, fields: move },
    ]);
    assert.ok(sent?.outcome === "refused", JSON.stringify(sent));
    assert.equal(sent.reason, "field_not_writable");
  }
  const { asset_id, location_id } = await orderAs("Planner", order);
  assert.deepEqual([asset_id, location_id], [press, line]);
  assert.deepEqual(await approvalsOn(order), ["approved"]);
  assert.deepEqual(await latest(order), before);
});

it("reads the site's own tree when a place changes", async () => {
  const under = (table: "asset" | "location", fields: object) =>
    writeAs(h.admin, async (tx) => {
      const made = await createRecord<RecordFields>(tx, table, {
        site_id: site,
        ...fields,
      });
      return made.id;
    });
  const pump = await under("asset", {
    name: "Example Pump",
    parent_id: press,
    location_id: line,
  });
  const bay = await under("location", { name: "Example Bay", parent_id: line });
  const placed = (asset_id: string | null, location_id: string) => ({
    work_type: "corrective" as const,
    estimated_cost: null,
    asset_id,
    location_id,
  });
  const P = {
    press: placed(press, line),
    pump: placed(pump, line),
    shelf: placed(shelf, store),
    line: placed(null, line),
    bay: placed(null, bay),
  };
  const moved = async (from: keyof typeof P, to: keyof typeof P) =>
    (
      await firstApprovalRule(h.appPool, site, P[to], {
        before: P[from],
        asks_on: "crossing",
      })
    )?.rule.name ?? null;
  await rule("Press work", { asset_id: press });
  assert.equal(await moved("shelf", "press"), "Press work");
  assert.equal(await moved("line", "pump"), "Press work", "under the press");
  assert.equal(await moved("press", "pump"), null, "it was covered");
  assert.equal(await moved("press", "press"), null);
  assert.equal(await moved("pump", "shelf"), null, "out of it");
  await rule("Line work", { location_id: line });
  assert.equal(await moved("shelf", "bay"), "Line work", "under the line");
  assert.equal(await moved("line", "bay"), null);
  assert.equal(await moved("bay", "shelf"), null);
  assert.equal(
    await moved("shelf", "press"),
    "Press work",
    "first in the list",
  );
});
