import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";
import { setAuditContext, updateRecord } from "@hum/db";
import { approvalStopsStart, parseAgentProposalDetail } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { runPmSweep } from "../src/pms.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
  insertWorkOrder,
} from "../src/work-orders.ts";
import {
  agent,
  answer,
  approvalOf,
  byKey,
  call,
  cost,
  detailOf,
  edit,
  errorOf,
  h,
  history,
  id,
  input,
  line,
  listAt,
  make,
  member,
  move,
  NAMES,
  ok,
  outcomeOf,
  press,
  push,
  rowOf,
  rule,
  ruleOf,
  rules,
  schedule,
  send,
  setRoles,
  shelf,
  site,
  start,
  statusOf,
  textAt,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

it("asks nobody at a site with rules off, or for work no rule matches", async () => {
  await rule("Improvements", { work_type: "improvement" });
  const other = await make();
  assert.equal(await approvalOf(other), null);
  await rules("PATCH", "", { on: false });
  const off = await make({ work_type: "improvement" });
  assert.equal(await approvalOf(off), null);
  await schedule(off);
  assert.deepEqual(await answer(start(off)), [200, "in_progress"]);
  assert.deepEqual(await history(off), []);
});

it("asks the approver of the first rule on that matches, as it was then", async () => {
  await rule("Stale", { work_type: "improvement" });
  const stale = (await rules("GET")).rules[0]?.id;
  await rules("PATCH", `/${stale}`, { enabled: false });
  const first = await rule("Line work", { location_id: line });
  await rule("Improvements", { work_type: "improvement" });
  const order = await make({ work_type: "improvement" });
  const asked = await approvalOf(order);
  assert.ok(asked && approvalStopsStart(asked));
  assert.deepEqual(asked.rule, { id: first, name: "Line work" });
  assert.deepEqual(asked.waits_for, {
    kind: "person",
    id: id("Manager"),
    name: NAMES.Manager,
  });
  assert.deepEqual(asked.backup, {
    id: id("Supervisor"),
    name: NAMES.Supervisor,
  });

  const list = await ok(
    call("Technician", "GET", `/api/sites/${site}/work-orders`),
  );
  assert.deepEqual(rowOf(listAt(list, "work_orders"), order).approval, asked);
  const shelved = await make({ asset_id: shelf, work_type: "improvement" });
  assert.equal(await ruleOf(shelved), "Improvements");
});

it("names the backup when the rule bars the approver's own request", async () => {
  await rule("Own work", {
    approver_person_id: id("Planner"),
    forbid_own_request: true,
  });
  await rule("By role", { approver_person_id: null, approver_role: "Manager" });
  const asked = await approvalOf(await make());
  assert.deepEqual(asked?.waits_for, {
    kind: "person",
    id: id("Supervisor"),
    name: NAMES.Supervisor,
  });
  assert.equal(asked?.backup, null);
  await rules("DELETE", `/${asked?.rule.id}`);
  assert.deepEqual((await approvalOf(await make()))?.waits_for, {
    kind: "role",
    role: "Manager",
  });
});

it("matches a cost only strictly over the limit, and None never", async () => {
  await rule("Any spend", { cost_over: 0 });
  const order = await make();
  assert.equal(await approvalOf(order), null, "None");
  await cost(order, 0);
  assert.equal(await approvalOf(order), null, "a typed zero is not over zero");
  await cost(order, 0.01);
  assert.equal(await ruleOf(order), "Any spend");
  await cost(order, null);
  assert.equal(await ruleOf(order), "Any spend", "a lower figure still waits");
});

it("reaches work already here at the next edit of what rules read", async () => {
  const order = await make();
  await cost(order, 3000);
  await rule("Big jobs", { cost_over: 2500 });
  assert.equal(await approvalOf(order), null, "a new rule reaches nothing");
  await edit(order, { title: "Replace press seal and gasket" });
  await cost(order, 3000);
  assert.equal(await approvalOf(order), null, "nothing it reads changed");
  await cost(order, 4000);
  assert.equal(await ruleOf(order), "Big jobs");

  await rule("Safety work", { work_type: "safety" });
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("asks anew when an edit crosses into a rule higher in the list", async () => {
  await rule("Safety work", { work_type: "safety" });
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await cost(order, 3000);
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await history(order), [
    "Big jobs ended replaced",
    "Safety work waiting",
  ]);
});

it("lets waiting work be planned, kitted, scheduled and talked about, and nobody start it", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  await ok(
    call(
      "Planner",
      "PUT",
      `/api/work-orders/${order}/readiness/machine_available`,
      { applies: true },
    ),
  );
  await ok(
    call("Technician", "POST", "/api/comments", {
      table: "work_order",
      record: order,
      id: randomUUID(),
      body: "The new seal is in the van",
      mentions: [],
      photos: [],
    }),
  );
  for (const who of ["Technician", "Supervisor", "Planner"] as const) {
    await edit(order, { lead_id: id(who) });
    assert.deepEqual(await answer(start(order, who)), WAITING, who);
  }
  for (const who of ["Manager", "Admin"] as const)
    assert.equal((await start(order, who)).status, 403, who);
  assert.equal(await statusOf(order), "scheduled");
});

it("refuses an agent's status move with the reason", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  await edit(order, { lead_id: null });
  await writeAs(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, agent],
    );
    await updateRecord(tx, "site_member", rows[0]?.id ?? "", {
      roles: ["Planner", "Supervisor"],
    });
  });
  assert.deepEqual(
    await writeAs(agent, (tx) =>
      applyWorkOrderCommand(tx, agent, order, {
        kind: "start",
        from: "scheduled",
      }),
    ),
    { error: "work_order_waiting_approval" },
  );
});

it("holds work put on hold before any start, and never work that has started", async () => {
  const off = await rule("Everything");
  const order = await make();
  await schedule(order);
  const hold = async (from: string) =>
    ok(move("Technician", order, "hold", { from, reason_key: "parts" }));
  const resume = async () => {
    const { holds } = detailOf(
      await ok(call("Planner", "GET", `/api/work-orders/${order}`)),
    );
    return answer(
      move("Technician", order, "resume", { hold_id: holds.at(-1)?.id }),
    );
  };
  await hold("scheduled");
  assert.deepEqual(await resume(), WAITING);
  assert.equal(await statusOf(order), "on_hold");

  await rules("PATCH", `/${off}`, { enabled: false });
  assert.deepEqual(await resume(), [200, "scheduled"]);
  await ok(start(order));
  await rule("Safety work", { work_type: "safety" });
  await edit(order, { work_type: "safety" });
  const asked = await approvalOf(order);
  assert.equal(asked?.started_before, true);
  assert.equal(approvalStopsStart(asked), false);
  await hold("in_progress");
  assert.deepEqual(await resume(), [200, "in_progress"]);
  await ok(move("Technician", order, "complete", { from: "in_progress" }));
  await ok(
    move("Supervisor", order, "back", {
      from: "complete",
      reason: "The guard is still off",
    }),
  );
  await ok(move("Technician", order, "complete", { from: "in_progress" }));
  await ok(move("Supervisor", order, "close", { from: "complete" }));
  await ok(
    move("Supervisor", order, "reopen", {
      from: "closed",
      reason: "It leaks again",
    }),
  );
  assert.deepEqual(await history(order), [
    "Everything ended rule_off",
    "Safety work waiting started",
  ]);
});

it("starts emergency work a person called an emergency, and keeps that it did", async () => {
  await rule("Everything");
  const order = await make({ urgency: "emergency" });
  const asked = await approvalOf(order);
  assert.equal(asked?.emergency, true);
  assert.equal(approvalStopsStart(asked), false);
  await schedule(order);
  assert.deepEqual(await answer(start(order)), [200, "in_progress"]);
  assert.equal((await approvalOf(order))?.started_before, true);

  const { rows } = await h.pool.query<{ id: string; event: string }>(
    `SELECT a.id, a.started_event_id AS event FROM work_order_approval a
     JOIN work_order_event e ON e.id = a.started_event_id
     WHERE a.work_order_id = $1 AND e.to_status = 'in_progress'`,
    [order],
  );
  assert.equal(rows.length, 1);
  const change = (fields: Record<string, unknown>) =>
    writeAs(id("Admin"), (tx) =>
      updateRecord(tx, "work_order_approval", rows[0]?.id ?? "", fields),
    );
  await assert.rejects(
    change({ started_event_id: null }),
    /work_order_approval_fixed/,
  );
  await assert.rejects(
    change({ backup_person_id: id("Planner") }),
    /work_order_approval_fixed/,
  );
  await assert.rejects(
    h.pool.query("DELETE FROM work_order_approval WHERE id = $1", [
      rows[0]?.id,
    ]),
  );
});

it("doesn't count an emergency only an agent chose, until a person confirms it", async () => {
  await rule("Everything");
  const made = await writeAs(agent, (tx) =>
    insertWorkOrder(tx, agent, site, {
      asset_id: press,
      location_id: line,
      title: "Agent says it is urgent",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "emergency",
    }),
  );
  assert.equal((await approvalOf(made.id))?.emergency, false);
  await schedule(made.id);
  assert.deepEqual(await answer(start(made.id)), WAITING);

  const { body, status } = await send(
    byKey(),
    "POST",
    `/api/sites/${site}/work-orders`,
    { ...input({ urgency: "emergency" }), id: randomUUID(), reason: "Leak" },
  );
  assert.equal(status, 202, JSON.stringify(body));
  const proposed = textAt(body, "proposal", "id");
  assert.deepEqual(await history(proposed), [], "a proposal asks nobody");
  const { proposal } = parseAgentProposalDetail(
    await ok(call("Planner", "GET", `/api/agent-proposals/${proposed}`)),
  );
  const offered = proposal.urgency?.options.find(
    (option) => option.urgency === "emergency",
  );
  assert.ok(offered, JSON.stringify(proposal));
  await ok(
    call("Planner", "POST", `/api/agent-proposals/${proposed}/confirm`, {
      seen: proposal.seen,
      urgency: offered.urgency,
      priority: offered.priority,
    }),
  );
  const confirmed = await approvalOf(proposed);
  assert.equal(confirmed?.rule.name, "Everything");
  assert.equal(confirmed?.emergency, true);
});

it("asks for an edit an agent makes under a grant, and tells a key nothing of who decides", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make();
  const written = await send(byKey(), "PATCH", `/api/work-orders/${order}`, {
    work_type: "safety",
    reason: "The guard is missing",
  });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(await ruleOf(order), "Safety work");
  for (const path of [
    `/api/work-orders/${order}`,
    `/api/sites/${site}/work-orders`,
  ]) {
    const read = await send(byKey(), "GET", path);
    assert.equal(read.status, 200);
    assert.ok(!JSON.stringify(read.body).includes('"approval"'), path);
  }
});

it("asks for on-the-spot work after it started", async () => {
  await rule("Everything");
  const order = randomUUID();
  const receipt = await push({
    record_id: order,
    op: "create",
    fields: {
      title: "Press jammed",
      asset_id: press,
      location_id: line,
      work_type: "breakdown",
      urgency: "high",
    },
    on_the_spot: {
      person_id: id("Technician"),
      machine_stopped: false,
      timer_snapshot: [],
    },
  });
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  assert.deepEqual(await history(order), ["Everything waiting started"]);
  assert.equal((await approvalOf(order))?.emergency, true);
});

it("keeps a start made with no signal, and refuses one made with it", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  const begin = (made_offline: boolean) =>
    push({
      record_id: order,
      fields: { kind: "start", from: "scheduled" },
      made_offline,
    });
  const online = await begin(false);
  assert.deepEqual(outcomeOf(online), [
    "refused",
    "work_order_waiting_approval",
  ]);
  assert.equal((await begin(true)).outcome, "applied");
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(await history(order), ["Everything waiting started"]);
});

it("answers a start sent twice with its first receipt, and changes nothing more", async () => {
  const by = await rule("Everything");
  const [refused, kept] = [await make(), await make()];
  const sent = async (order: string, made_offline: boolean) => {
    await schedule(order);
    return {
      change_id: randomUUID(),
      made_at: new Date().toISOString(),
      record_id: order,
      fields: { kind: "start", from: "scheduled" },
      made_offline,
    };
  };
  const online = await sent(refused, false);
  const offline = await sent(kept, true);
  assert.equal((await push(online)).outcome, "refused");
  assert.equal((await push(offline)).outcome, "applied");
  await rules("PATCH", `/${by}`, { enabled: false });
  const [first, second] = [await push(online), await push(offline)];
  assert.deepEqual(
    [first, second].map((r) => [r.outcome, r.replayed]),
    [
      ["refused", true],
      ["applied", true],
    ],
  );
  assert.equal(await statusOf(refused), "scheduled");
  assert.deepEqual(await history(kept), ["Everything ended rule_off started"]);
});

it("checks a work order a phone makes, edits or settles a conflict on", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = randomUUID();
  const { estimated_hours: _, ...fields } = input({ location_id: line });
  assert.equal(
    (
      await push(
        {
          op: "create",
          record_id: order,
          fields: {
            ...fields,
            status: "approved",
            work_type: "safety",
          },
        },
        "Planner",
      )
    ).outcome,
    "applied",
  );
  assert.equal(await ruleOf(order), "Safety work");

  const edited = await make();
  const change = {
    op: "update",
    record_id: edited,
    fields: { work_type: "safety" },
  } as const;
  await push({ ...change, base: { work_type: 1 } }, "Planner");
  assert.equal(await ruleOf(edited), "Safety work");

  const clashed = await make();
  await edit(clashed, { work_type: "inspection" });
  const clash = await push(
    { ...change, record_id: clashed, base: { work_type: 1 } },
    "Planner",
  );
  assert.equal(clash.outcome, "conflict");
  assert.equal(await approvalOf(clashed), null, "nothing was written yet");
  const conflict = {
    table: "sync_conflict",
    record_id: clash.conflicts[0]?.id ?? "",
  };
  const settled = randomUUID();
  await push(
    {
      ...conflict,
      change_id: settled,
      fields: { kind: "settle", keep: "device", seen: 2 },
    },
    "Planner",
  );
  assert.equal(await ruleOf(clashed), "Safety work");

  await rule("Inspections", { work_type: "inspection" });
  const undone = await push(
    { ...conflict, fields: { kind: "undo", change_id: settled } },
    "Planner",
  );
  assert.equal(undone.outcome, "applied", JSON.stringify(undone));
  assert.equal(await ruleOf(clashed), "Inspections");
});

it("leaves what phones hold as it was", async () => {
  await rule("Everything");
  const order = await make();
  const phone = await h.device(id("Technician"), "approval-phone");
  await phone.engine.syncUntilDrained();
  const held = phone.store.record("work_order", order);
  assert.equal(held?.version, 1);
  assert.ok(held && !("approval" in held.data));
  const synced: string[] = SYNC_REGISTRY.map((t) => t.table);
  assert.ok(!synced.includes("work_order_approval"));
});

it("asks for work a PM raises", async () => {
  await rule("PM work", { work_type: "preventive" });
  await ok(
    call("Planner", "POST", `/api/sites/${site}/pms`, {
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
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE site_id = $1 AND pm_id IS NOT NULL",
    [site],
  );
  assert.equal(rows.length, 1);
  const order = rows[0]?.id ?? "";
  assert.equal(await ruleOf(order), "PM work");
  await schedule(order);
  assert.deepEqual(await answer(start(order)), WAITING);
});

it("asks nobody for an imported work order until an edit crosses a rule", async () => {
  await rule("Line work", { location_id: line });
  await rule("Big jobs", { cost_over: 2500 });
  const { id: order } = await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    return insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Imported job",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
  });
  assert.equal(await approvalOf(order), null);
  await edit(order, { title: "Imported job, renamed" });
  await cost(order, 100);
  assert.equal(await approvalOf(order), null);
  await cost(order, 2600);
  assert.equal(await ruleOf(order), "Line work", "the first in the list asks");
});

it("ends what waits when the work order is cancelled, or its rule or site is off", async () => {
  const seen: string[][] = [];
  for (const end of [
    (order: string) =>
      ok(
        move("Planner", order, "cancel", {
          from: "approved",
          reason: "Not needed",
        }),
      ),
    (_: string, by: string) => rules("PATCH", `/${by}`, { enabled: false }),
    (_: string, by: string) => rules("DELETE", `/${by}`),
    () => rules("PATCH", "", { on: false }),
  ]) {
    const by = await rule("Everything");
    const order = await make();
    await end(order, by);
    assert.equal(await approvalOf(order), null);
    seen.push(await history(order));
    await rules("PATCH", "", { on: true });
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
  assert.deepEqual(seen.flat(), [
    "Everything ended cancelled",
    "Everything ended rule_off",
    "Everything ended rule_removed",
    "Everything ended site_off",
  ]);
});

it("leaves nothing waiting under a rule switched off while it asked", async () => {
  const by = await rule("Everything");
  let off: Promise<unknown> | undefined;
  const order = await writeAs(id("Planner"), async (tx) => {
    const made = await insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Raised as the rule ends",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    off = rules("PATCH", `/${by}`, { enabled: false });
    const waits = async () =>
      (
        await h.pool.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
        )
      ).rows.length > 0;
    while (!(await waits())) await new Promise((r) => setTimeout(r, 10));
    // The rule's end waits for this work order, and never holds one up:
    // a setting that locks the site and then this row would deadlock here.
    await applyWorkOrderUpdate(tx, id("Planner"), made.id, {
      estimated_cost: 10,
    });
    return made.id;
  });
  await off;
  assert.deepEqual(await history(order), ["Everything ended rule_off"]);
});

it("says in Activity who was asked, that work started first, and why it ended", async () => {
  const by = await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await ok(start(order));
  await rules("PATCH", `/${by}`, { enabled: false });
  const page = await ok(
    call(
      "Admin",
      "GET",
      `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
    ),
  );
  const shown = listAt(page, "entries").filter((e) =>
    /approval/i.test(textAt(e, "action")),
  );
  assert.deepEqual(
    shown.map((e) => e.action),
    ["Approval ended", "Started before approval", "Asked for approval"],
  );
  assert.deepEqual(
    listAt(shown[2], "fields").map((f) => [f.name, f.after]),
    [
      ["Waits for", NAMES.Manager],
      ["Backup", NAMES.Supervisor],
      ["Rule", "Big jobs"],
    ],
  );
  assert.deepEqual(await whyEnded(order), [
    "The rule “Big jobs” was switched off",
  ]);
});

/** Why each approval of the work order ended, as Activity says it, oldest first. */
async function whyEnded(order: string) {
  const page = await ok(
    call(
      "Admin",
      "GET",
      `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
    ),
  );
  return listAt(page, "entries")
    .filter((e) => e.action === "Approval ended")
    .map((e) => {
      const fields = listAt(e, "fields");
      assert.deepEqual(
        fields.map((f) => [f.name, f.before]),
        [["Why", null]],
      );
      return textAt(fields, 0, "after");
    })
    .reverse();
}

it("names the rule in Activity by the name it asked under, however the approval ended", async () => {
  const cancel = (order: string) =>
    ok(
      move("Planner", order, "cancel", {
        from: "approved",
        reason: "Not needed",
      }),
    );
  const ends: [string, (order: string, by: string) => Promise<unknown>][] = [
    ["The work order was cancelled", cancel],
    [
      "The rule “Safety work” was switched off",
      (_, by) => rules("PATCH", `/${by}`, { enabled: false }),
    ],
    [
      "The rule “Safety work” was removed",
      (_, by) => rules("DELETE", `/${by}`),
    ],
    [
      "Approvals were switched off at the site",
      () => rules("PATCH", "", { on: false }),
    ],
    [
      "The work order changed, and another rule asks now in place of “Safety work”",
      (order) => cost(order, 3000),
    ],
  ];
  for (const [why, end] of ends) {
    const higher = await rule("Big jobs", { cost_over: 2500 });
    const by = await rule("Safety work", { work_type: "safety" });
    const order = await make({ work_type: "safety" });
    assert.equal(await ruleOf(order), "Safety work");
    await end(order, by);
    assert.deepEqual(await whyEnded(order), [why]);
    await rules("PATCH", "", { on: true });
    for (const { id: old } of (await rules("GET")).rules)
      if (old !== higher) await rules("DELETE", `/${old}`);
    assert.deepEqual(await whyEnded(order), [why], "once the rule is gone");
    await rules("DELETE", `/${higher}`);
  }
});

it("keeps a rule's old name in Activity when it is renamed before or after the end", async () => {
  const by = await rule("Safety work", { work_type: "safety" });
  const order = await make({ work_type: "safety" });
  const rename = async (name: string) => {
    const now = (await rules("GET")).rules.find((r) => r.id === by);
    await rules("PUT", `/${by}`, {
      version: now?.version,
      name,
      work_type: "safety",
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: id("Manager"),
      approver_role: null,
      backup_person_id: id("Supervisor"),
      forbid_own_request: false,
    });
  };
  await rename("Guarding");
  await rules("PATCH", `/${by}`, { enabled: false });
  const why = ["The rule “Safety work” was switched off"];
  assert.deepEqual(await whyEnded(order), why);
  await rename("Guards and interlocks");
  assert.deepEqual(await whyEnded(order), why);
});

it("keeps one approval through cost changes, under the first rule that matches", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  const waits: [number | null, string[]][] = [
    [2500, []],
    [2500.01, ["Big jobs waiting"]],
    [100, ["Big jobs waiting"]],
    [null, ["Big jobs waiting"]],
  ];
  for (const [amount, expected] of waits) {
    await cost(order, amount);
    assert.deepEqual(await history(order), expected, String(amount));
  }
  const asked = await approvalOf(order);
  await edit(order, { title: "Replace press seal, both sides" });
  await edit(order, { lead_id: id("Technician") });
  assert.deepEqual(await approvalOf(order), asked, "not asked again");

  await rule("Safety work", { work_type: "safety" });
  await cost(order, 3000);
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await approvalOf(order), asked, "Big jobs is still first");
});

it("answers a start by someone who may no longer start as it did before", async () => {
  await rule("Improvements", { work_type: "improvement" });
  const person = await member("Kofi Sample", "Technician");
  const { token } = await h.signIn(person);
  const waiting = await make({ work_type: "improvement" });
  const free = await make();
  for (const order of [waiting, free]) {
    await schedule(order);
    await edit(order, { lead_id: person });
  }
  const tries = async () => {
    const seen = [];
    for (const order of [waiting, free]) {
      const { status, body } = await send(
        h.bearer(token),
        "POST",
        `/api/work-orders/${order}/start`,
        { from: "scheduled" },
      );
      seen.push([status, errorOf(body)]);
    }
    return seen;
  };
  await setRoles(person, "Viewer");
  const [asWaiting, asFree] = await tries();
  assert.deepEqual(asWaiting, asFree);
  assert.deepEqual(asWaiting, [403, "role_refused"]);
  await setRoles(person);
  assert.deepEqual(await tries(), [
    [404, "not_found"],
    [404, "not_found"],
  ]);
});

/**
 * Everything that makes a work order. Its urgency and `unplanned` never
 * change after (`work_order_kept`), so an emergency that nobody confirmed
 * could only come from here.
 */
const WORK_ORDER_MAKERS: Record<string, string> = {
  "work-orders.ts": "insertWorkOrder, the person who calls it",
  "sync.ts": "on-the-spot work from a person's own phone",
  "import-work-order-store.ts":
    "an Admin's import, by the urgency they matched",
};
const INSERT_CALLERS: Record<string, string> = {
  "automation-raise.ts":
    "Hum raises work with the urgency a person set in the rule",
  "work-orders.ts": "a person's create",
  "close-out.ts": "a follow-up, always normal",
  "pms.ts": "a PM's own urgency, set by a person",
  "triage.ts": "a person's approve",
  "agent-proposals.ts":
    "an agent's create, tried and undone, and a person's confirm",
};

it("lets no agent or key make an emergency by itself", async () => {
  const folder = new URL("../src/", import.meta.url);
  const files = (await readdir(folder, { recursive: true })).filter((f) =>
    f.endsWith(".ts"),
  );
  const makers = new Set<string>();
  const callers = new Set<string>();
  for (const file of files) {
    const text = await readFile(new URL(file, folder), "utf8");
    if (
      /create(?:Synced)?Record(?:<[^(]*>)?\(\s*\w+,\s*"work_order"/.test(text)
    )
      makers.add(file);
    if (/INSERT INTO work_order\b(?!_)/.test(text)) makers.add(file);
    if (/insertWorkOrder\(/.test(text)) callers.add(file);
  }
  assert.deepEqual([...makers].sort(), Object.keys(WORK_ORDER_MAKERS).sort());
  assert.deepEqual([...callers].sort(), Object.keys(INSERT_CALLERS).sort());

  await rule("Everything");
  for (const action of ["planWorkOrders", "overridePriority", "triageRequests"])
    await call("Admin", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action,
      on: true,
    });
  const count = async () =>
    (
      await h.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM work_order",
      )
    ).rows[0]?.n;
  const order = await make();
  const before = await count();
  const made = await send(byKey(), "POST", `/api/sites/${site}/work-orders`, {
    ...input({ urgency: "emergency" }),
    id: randomUUID(),
    reason: "Leak",
  });
  assert.equal(made.status, 202, "a proposal, whatever the agent holds");
  const spot = await send(byKey(), "POST", "/api/sync/push", { changes: [] });
  assert.equal(spot.status, 403, JSON.stringify(spot.body));
  for (const change of [{ urgency: "emergency" }, { unplanned: true }]) {
    const sent = await send(byKey(), "PATCH", `/api/work-orders/${order}`, {
      ...change,
      reason: "Leak",
    });
    assert.equal(sent.status, 400, JSON.stringify(sent.body));
  }
  assert.equal(await count(), before);
  assert.equal((await approvalOf(order))?.emergency, false);
});
