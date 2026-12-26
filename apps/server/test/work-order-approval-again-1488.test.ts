import assert from "node:assert/strict";
import { it } from "node:test";
import { removeRecord } from "@hum/db";
import { parseApprovalSubmitOutcome } from "@hum/session";
import { auditCsv } from "../src/audit.ts";
import { approvalRecipients } from "../src/work-order-approval-reads.ts";
import { fieldIn, read } from "./approval-answers.ts";
import {
  activity,
  approvalsOn,
  approve,
  ask,
  atOnce,
  begin,
  cancel,
  FINE,
  good,
  item,
  latest,
  orderAs,
  pushed,
  reject,
  rejectedWork,
  reserve,
  said,
  someone,
  stocked,
  submit,
} from "./approval-calls.ts";
import {
  as,
  cost,
  edit,
  endAccess,
  h,
  id,
  make,
  NAMES,
  rule,
  rules,
  schedule,
  site,
  writeAs,
} from "./approval-harness.ts";
import { callHeaders } from "./sync-harness.ts";

const SAME = [409, "approval_nothing_changed"] as const;
const outcome = async (sent: ReturnType<typeof submit>) => {
  const { what, body } = await good(sent);
  return read(what, body, parseApprovalSubmitOutcome);
};
const again = async (order: string) => {
  const { approval } = await orderAs("Planner", order);
  return approval?.state === "rejected" ? approval.submit_again : approval;
};

it("stays locked until something it was decided on changes, and not for a change taken back", async () => {
  const seal = await stocked("Example ring");
  let held = "";
  const release = () =>
    writeAs(id("Planner"), (tx) =>
      removeRecord(tx, "work_order_part_reservation", held),
    );
  const { order, approval } = await rejectedWork({ description: "Leaks" });
  const locked = { allowed: false, locked: "nothing_changed" };
  assert.deepEqual(await again(order), locked);
  assert.deepEqual(await said(submit(order, approval)), SAME);
  const changes: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    [
      "title",
      () => edit(order, { title: "Refit press seal" }),
      () => edit(order, { title: "Replace press seal" }),
    ],
    [
      "description",
      () => edit(order, { description: "Leaks badly" }),
      () => edit(order, { description: "Leaks" }),
    ],
    ["estimated cost", () => cost(order, 10), () => cost(order, null)],
    [
      "reserved parts",
      async () => {
        held = await reserve(order, seal.bin, 2);
      },
      release,
    ],
  ];
  for (const [what, change, back] of changes) {
    await change();
    assert.deepEqual(
      await again(order),
      { allowed: true, locked: null },
      `${what} changed`,
    );
    await back();
    assert.deepEqual(await again(order), locked, `${what} changed back`);
  }
  await edit(order, { estimated_hours: 9, lead_id: null });
  assert.deepEqual(
    await said(submit(order, approval)),
    SAME,
    "not one of them",
  );
  assert.deepEqual(await approvalsOn(order), ["rejected"]);
});

it("asks again under the rule that matches now, and keeps the old decision", async () => {
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: id("Technician"),
  });
  const { order, approval } = await rejectedWork();
  await edit(order, { title: "Refit press seal" });
  const { what, body } = await good(submit(order, approval));
  assert.equal(fieldIn(what, body, "outcome"), "asked");
  const now = await orderAs("Planner", order);
  assert.equal(now.approval?.state, "waiting");
  assert.deepEqual(await approvalsOn(order), ["rejected", "waiting"]);
  const seen = await item(order, "Manager");
  assert.deepEqual(
    seen.history.map((d) => [d.approval_id, d.decision, d.reason, d.by.name]),
    [[approval, "rejected", "Too dear this month", NAMES.Manager]],
  );
  assert.deepEqual(await said(begin("Technician", order)), [
    409,
    "work_order_waiting_approval",
  ]);
  assert.deepEqual(await said(approve("Manager", order)), FINE);
  assert.deepEqual(await said(begin("Technician", order)), FINE);
});

const ENDS: Record<string, (order: string) => Promise<unknown>> = {
  "no rule matches it any more": async (order) => {
    for (const { id: by } of (await rules("GET")).rules)
      await rules("DELETE", `/${by}`);
    await rule("Dear work", { cost_over: 1000 });
    await cost(order, 10);
  },
  "its rule went off": async () => {
    const [by] = (await rules("GET")).rules;
    await rules("PATCH", `/${by?.id}`, { enabled: false });
  },
  "rules went off at the site": () => rules("PATCH", "", { on: false }),
};
for (const [why, end] of Object.entries(ENDS))
  it(`ends the approval and frees the start when ${why}`, async () => {
    const { order, approval } = await rejectedWork();
    await end(order);
    assert.equal(await outcome(submit(order, approval)), "no_longer_needed");
    assert.equal(await outcome(submit(order, approval)), "no_longer_needed");
    const now = await latest(order);
    assert.deepEqual(
      [now.id, now.state, now.end_cause],
      [approval, "ended", "no_longer_needed"],
    );
    assert.equal((await orderAs("Planner", order)).approval, null);
    assert.equal((await item(order)).ended?.by?.name, NAMES.Planner);
    assert.deepEqual(await said(begin("Technician", order)), FINE);
  });

it("asks once for a double click, and answers a lost response the same", async () => {
  const { order, approval } = await rejectedWork();
  await edit(order, { title: "Refit press seal" });
  const both = await atOnce(order, [
    () => submit(order, approval),
    () => submit(order, approval),
  ]);
  for (const { what, body } of both)
    assert.equal(fieldIn(what, body, "outcome"), "asked");
  assert.equal(await outcome(submit(order, approval)), "asked");
  assert.deepEqual(await approvalsOn(order), ["rejected", "waiting"]);
});

it("refuses anyone but a Planner, and what is no standing rejection", async () => {
  const { order, approval } = await rejectedWork();
  await edit(order, { title: "Refit press seal" });
  for (const who of ["Manager", "Supervisor", "Technician", "Admin"] as const)
    assert.deepEqual(
      await said(submit(order, approval, who)),
      [403, "role_refused"],
      who,
    );
  const { approval: seen } = await orderAs("Manager", order);
  assert.ok(seen?.state === "rejected" && seen.submit_again === null);
  const other = await make();
  assert.deepEqual(await said(submit(other, approval)), [404, "not_found"]);
  assert.deepEqual(await said(submit(order, "nonsense")), [400, "bad_request"]);
  assert.deepEqual(await said(submit(other, (await latest(other)).id)), [
    409,
    "approval_not_rejected",
  ]);
  await good(cancel(order, "scheduled"));
  assert.deepEqual(await said(submit(order, approval)), [
    409,
    "approval_ended",
  ]);
});

it("refuses to submit work that has started", async () => {
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await good(begin("Technician", order));
  await good(reject("Manager", order));
  await edit(order, { title: "Refit press seal" });
  assert.deepEqual(await said(submit(order, (await latest(order)).id)), [
    409,
    "work_order_started",
  ]);
});

type Edit = (order: string, fields: object) => Promise<unknown>;
const pushEdit: Edit = async (order, fields) => {
  const { rows } = await h.pool.query<{ base: Record<string, number> }>(
    `SELECT jsonb_object_agg(f, coalesce((field_versions ->> f)::int, 0)) AS base
     FROM work_order, unnest($2::text[]) f WHERE id = $1`,
    [order, Object.keys(fields)],
  );
  const sent = await pushed("Planner", {
    op: "update",
    record_id: order,
    fields: { ...fields },
    base: rows[0]?.base ?? {},
  });
  assert.deepEqual(sent, ["applied", null]);
};
/** What takes the work out of its rule and back in. A phone can't change the estimate. */
const EDITS: Record<string, { change: Edit; out: object; back: object }> = {
  "an edit": {
    change: edit,
    out: { estimated_cost: 400 },
    back: { estimated_cost: 600 },
  },
  "an edit pushed from a phone": {
    change: pushEdit,
    out: { work_type: "inspection" },
    back: { work_type: "corrective" },
  },
};
const dearRepair = async (over: object) => {
  await rule("Dear repairs", { work_type: "corrective", cost_over: 500 });
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: id("Technician"),
  });
  const order = await make(over);
  await cost(order, 900);
  await schedule(order);
  return order;
};

for (const [how, { change, out, back }] of Object.entries(EDITS)) {
  for (const urgency of ["normal", "emergency"])
    it(`leaves rejected ${urgency} work to Submit again after ${how}`, async () => {
      const order = await dearRepair({ urgency });
      await good(reject("Manager", order));
      const { id: rejected } = await latest(order);
      const stands = async (after: string) => {
        assert.deepEqual(await approvalsOn(order), ["rejected"], after);
        assert.deepEqual(
          await said(begin("Technician", order)),
          [409, "work_order_approval_rejected"],
          after,
        );
      };
      await change(order, out);
      await change(order, back);
      await stands("the same rule matches again");
      await change(order, { work_type: "safety" });
      await stands("another rule matches");
      assert.equal(await outcome(submit(order, rejected)), "asked");
      assert.deepEqual(await approvalsOn(order), ["rejected", "waiting"]);
      const now = await latest(order);
      assert.equal(now.approver_person_id, id("Technician"));
    });

  it(`asks again about work rejected after it started, after ${how}`, async () => {
    const order = await dearRepair({ urgency: "emergency" });
    await good(begin("Technician", order));
    await good(reject("Manager", order));
    await change(order, out);
    assert.deepEqual(await approvalsOn(order), ["rejected"]);
    await change(order, back);
    assert.deepEqual(await approvalsOn(order), ["rejected", "waiting"]);
    assert.equal((await latest(order)).started, true);
  });
}

it("ends what waits or was rejected when the work is cancelled, and keeps one given", async () => {
  await rule("Big jobs");
  for (const [state, settle, left] of [
    ["waiting", null, "ended"],
    ["rejected", reject, "ended"],
    ["approved", approve, "approved"],
  ] as const) {
    const order = await make();
    if (settle) await good(settle("Manager", order));
    await good(cancel(order));
    const now = await latest(order);
    assert.deepEqual(
      [now.state, now.end_cause],
      [left, left === "ended" ? "cancelled" : null],
      state,
    );
    assert.equal((await orderAs("Planner", order)).approval, null, state);
    const { decided, ended } = await item(order);
    assert.equal(decided?.decision ?? null, settle ? state : null);
    assert.equal(ended?.cause ?? null, left === "ended" ? "cancelled" : null);
  }
});

it("lets a cancel and a submission meet, and leaves nothing waiting", async () => {
  const { order, approval } = await rejectedWork();
  await edit(order, { title: "Refit press seal" });
  const [cancelled, sent] = await atOnce(order, [
    () => cancel(order, "scheduled"),
    () => submit(order, approval),
  ]);
  assert.equal(cancelled?.status, 200, JSON.stringify(cancelled?.body));
  assert.ok(sent?.status === 200 || sent?.status === 409, sent?.what);
  assert.ok(!(await approvalsOn(order)).includes("waiting"));
  assert.equal((await latest(order)).end_cause, "cancelled");
});

it("tells only who can decide, and who raised or plans the work", async () => {
  const planner = await someone("Second Planner", "Planner");
  const asks = async (order: string, acted: string | null = null) =>
    approvalRecipients(h.pool, (await latest(order)).id, acted);
  await rule("Big jobs", { forbid_own_request: true });
  const order = await make();
  const waiting = await asks(order);
  assert.deepEqual(
    new Set(waiting.waits),
    new Set([id("Manager"), id("Supervisor")]),
  );
  assert.deepEqual(
    new Set(waiting.outcome),
    new Set([id("Planner"), planner.person]),
  );
  assert.ok(
    !(await asks(order, id("Planner"))).outcome.includes(id("Planner")),
  );
  await endAccess(planner.person);
  await good(reject("Manager", order));
  const after = await asks(order, id("Manager"));
  assert.deepEqual([after.waits, after.outcome], [[], [id("Planner")]]);
});

it("keeps one Activity entry for each thing that happened, and the same in the export", async () => {
  await rule("Big jobs");
  const order = await make();
  await cost(order, 4850);
  await good(
    ask(
      "Admin",
      "POST",
      `/api/work-order-approvals/${(await latest(order)).id}/reassign`,
      {
        version: (await latest(order)).version,
        approver_person_id: id("Technician"),
      },
    ),
  );
  await good(reject("Technician", order, "Wait for the shutdown"));
  await edit(order, { title: "Refit press seal" });
  await good(submit(order, (await latest(order)).id));
  await good(approve("Manager", order));
  const entries = await activity(order);
  assert.deepEqual(
    entries.map((e) => [e.action, e.actorName]),
    [
      ["Grace Sample approved this", NAMES.Manager],
      ["Submitted again", NAMES.Planner],
      ["Dana Sample rejected this", NAMES.Technician],
      ["Approval reassigned", "Ada Admin"],
      ["Asked for approval", NAMES.Planner],
    ],
  );
  const [approved, , rejected, moved] = entries;
  const shown = (entry: typeof approved) =>
    entry?.fields.map((f) => [f.name, f.after]);
  assert.deepEqual(shown(approved), [
    ["Rule", "Big jobs"],
    ["Estimated cost", "€4,850"],
  ]);
  assert.equal(rejected?.reason, "Wait for the shutdown");
  const csv = auditCsv(entries, "UTC", false);
  for (const words of [
    "Grace Sample approved this",
    "Dana Sample rejected this",
    "Wait for the shutdown",
    "Approval reassigned",
    "Submitted again",
    "€4,850",
  ])
    assert.ok(csv.includes(words), words);
  assert.deepEqual(shown(moved), [
    ["Rule", "Big jobs"],
    ["Waits for", NAMES.Technician],
  ]);
  await good(cancel(order));
  assert.ok(
    !(await activity(order)).some((e) => e.action === "Approval ended"),
    "an approval given stays",
  );
  const other = await make();
  await good(cancel(other));
  const [ended] = await activity(other);
  assert.equal(ended?.action, "Approval ended");
  assert.deepEqual(shown(ended), [["Why", "The work order was cancelled"]]);
});

it("says in Activity and its export which rule went off, and that none matches any more", async () => {
  const by = await rule("Big jobs");
  const off = await make();
  await rules("PATCH", `/${by}`, { enabled: false });
  const { order: none, approval } = await rejectedWork();
  for (const { id: left } of (await rules("GET")).rules)
    await rules("DELETE", `/${left}`);
  assert.equal(await outcome(submit(none, approval)), "no_longer_needed");
  const res = await h.app.request(
    `http://hum.test/api/sites/${site}/audit/exports`,
    { method: "POST", headers: callHeaders(as("Admin")), body: "{}" },
  );
  assert.equal(res.status, 200);
  const ends = (await res.text())
    .split("\n")
    .filter((line) => line.includes("Approval ended"));
  for (const [order, why] of [
    [off, "The rule “Big jobs” was switched off"],
    [none, "It was submitted again, and no rule asks about it any more"],
  ] as const) {
    const entries = (await activity(order)).filter(
      (e) => e.action === "Approval ended",
    );
    assert.deepEqual(
      entries.map((e) => e.fields.map((f) => [f.name, f.after])),
      [[["Why", why]]],
    );
    const { code } = await orderAs("Planner", order);
    assert.ok(code);
    const lines = ends.filter((line) => line.includes(code));
    assert.equal(lines.length, 1, code);
    assert.ok(lines[0]?.includes("Why") && lines[0].includes(why), lines[0]);
  }
});
