import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it, type TestContext } from "node:test";
import { approvalPaths, type Role } from "@hum/session";
import { createAuditService } from "../src/audit.ts";
import { toldOf } from "../src/work-order-approval-reads.ts";
import { auditIn, detailIn, errorIn, fieldIn } from "./approval-answers.ts";
import {
  activity,
  approve,
  ask,
  begin,
  FINE,
  good,
  item,
  latest,
  lockWaited,
  orderAs,
  peopleTold,
  REJECTED,
  reject,
  rejectedWork,
  said,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  byKey,
  edit,
  guestOn,
  h,
  id,
  make,
  rule,
  schedule,
  site,
  statusOf,
  writeAs,
} from "./approval-harness.ts";
import { callHeaders } from "./sync-harness.ts";

const KNOWN = ["refused", "work_order_approval_rejected"];
const HELD = ["refused", "work_order_waiting_approval"];
const STANDS = ["applied", null];

it("refuses a first start of rejected work to every role, and starts it once approved", async () => {
  const { order } = await rejectedWork();
  const roles: Role[] = [
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ];
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  for (const role of roles) {
    const { person, by } = await someone(`Lead ${role}`, "Technician", role);
    await edit(order, { lead_id: person });
    assert.deepEqual(await said(begin(by, order)), REJECTED, role);
  }
  assert.equal(await statusOf(order), "scheduled");
  assert.equal((await latest(order)).started, false);
});

it("starts approved work, and doesn't call it started before approval", async () => {
  await rule("Big jobs");
  for (const phone of [false, true]) {
    const order = await make();
    await schedule(order);
    assert.deepEqual(await said(approve("Manager", order)), FINE);
    if (phone)
      assert.deepEqual(
        await startByPhone("Technician", order, {
          made_offline: true,
          made_at: new Date(Date.now() - 3_600_000).toISOString(),
        }),
        STANDS,
      );
    else assert.deepEqual(await said(begin("Technician", order)), FINE);
    assert.equal((await latest(order)).started, false);
    const { approval } = await orderAs("Technician", order);
    assert.equal(approval?.state, "approved");
  }
});

it("refuses emergency work rejected before it started, and work an agent's key would start", async () => {
  const { order } = await rejectedWork({ urgency: "emergency" });
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  assert.deepEqual(
    await said(
      ask(byKey(), "POST", `/api/work-orders/${order}/start`, {
        from: "scheduled",
        reason: "The crew is ready",
      }),
    ),
    [409, "work_order_not_assigned"],
  );
  assert.equal(await statusOf(order), "scheduled");
});

it("holds rejected work through a hold made before it started, and refuses its resume", async () => {
  const { order } = await rejectedWork();
  for (const how of ["resume", "undo-hold"]) {
    const { what, body } = await good(
      ask("Technician", "POST", `/api/work-orders/${order}/hold`, {
        from: "scheduled",
        reason_key: "parts",
      }),
    );
    const hold = detailIn(what, body).holds?.at(-1)?.id;
    const back = (way: string) =>
      said(
        ask("Technician", "POST", `/api/work-orders/${order}/${way}`, {
          hold_id: hold,
        }),
      );
    // Resume work is refused as a start is; undoing the hold only takes it back.
    if (how === "resume") {
      assert.deepEqual(await back(how), REJECTED);
      assert.equal(await statusOf(order), "on_hold");
      assert.deepEqual(await back("undo-hold"), FINE);
    } else assert.deepEqual(await back(how), FINE);
    assert.equal(await statusOf(order), "scheduled", how);
    assert.deepEqual(await said(begin("Technician", order)), REJECTED, how);
  }
});

it("never stops work that had started when it was rejected", async () => {
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await said(begin("Technician", order)), FINE);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  const { what, body } = await good(
    ask("Technician", "POST", `/api/work-orders/${order}/hold`, {
      from: "in_progress",
      reason_key: "parts",
    }),
  );
  await good(
    ask("Technician", "POST", `/api/work-orders/${order}/resume`, {
      hold_id: detailIn(what, body).holds?.at(-1)?.id,
    }),
  );
  assert.equal(await statusOf(order), "in_progress");
  const { approval } = await orderAs("Planner", order);
  assert.ok(approval?.state === "rejected");
  assert.deepEqual(
    [approval.started_before, approval.submit_again],
    [true, null],
  );
  assert.deepEqual(
    await peopleTold((await latest(order)).id),
    [],
    "it stops nothing",
  );
});

it("keeps a start made with no signal by someone Hum hadn't told, and records it", async () => {
  const { order, approval } = await rejectedWork();
  assert.deepEqual(await peopleTold(approval), [id("Manager")]);
  assert.deepEqual(await startByPhone("Technician", order), STANDS);
  assert.equal(await statusOf(order), "in_progress");
  const now = await latest(order);
  assert.deepEqual([now.state, now.started], ["rejected", true]);
  assert.equal((await item(order)).decided?.started_before, true);
  assert.deepEqual(
    (await activity(order)).map((entry) => entry.action),
    [
      "Started before approval",
      "Grace Sample rejected this",
      "Asked for approval",
    ],
  );
});

const activityPath = (query: Record<string, string> = {}) =>
  `/api/sites/${site}/audit?${new URLSearchParams(query)}`;

const READS: Record<string, (order: string) => Promise<unknown>> = {
  "the work order": (order) => orderAs("Technician", order),
  "the list": () =>
    good(ask("Technician", "GET", `/api/sites/${site}/work-orders`)),
  "the asset's work": async (order) =>
    good(
      ask(
        "Technician",
        "GET",
        `/api/assets/${(await orderAs("Planner", order)).asset_id}/work-orders`,
      ),
    ),
  Home: () =>
    good(ask("Technician", "GET", `/api/sites/${site}/monitor/assigned_work`)),
};
const LEARNS: typeof READS = {
  ...READS,
  "its Activity": (order) =>
    good(
      ask(
        "Technician",
        "GET",
        activityPath({ table: "work_order", record: order }),
      ),
    ),
  "a refused start": (order) => begin("Technician", order),
};
for (const [how, learn] of Object.entries(LEARNS))
  it(`refuses a start sent as offline once ${how} said it was rejected`, async () => {
    const { order, approval } = await rejectedWork();
    await learn(order);
    assert.ok((await peopleTold(approval)).includes(id("Technician")), how);
    for (const over of [
      { made_offline: true },
      { made_offline: true, made_at: "2026-01-05T08:00:00.000Z" },
      { made_at: "2026-01-05T08:00:00.000Z" },
    ])
      assert.deepEqual(await startByPhone("Technician", order, over), KNOWN);
    assert.equal(await statusOf(order), "scheduled");
  });

/** Runs `meanwhile` once the Technician's answer is read, just before Hum keeps that it told them. */
function beforeTelling(t: TestContext, meanwhile: () => Promise<void>) {
  const query = h.appPool.query.bind(h.appPool) as (
    ...args: unknown[]
  ) => Promise<unknown>;
  let met = false;
  t.mock.method(h.appPool, "query", async (...args: unknown[]) => {
    const [sql, values] = args;
    if (
      !met &&
      /INSERT INTO work_order_approval_told/.test(String(sql)) &&
      Array.isArray(values) &&
      values.includes(id("Technician"))
    ) {
      met = true;
      await meanwhile();
    }
    return query(...args);
  });
  return () => met;
}
for (const [how, read] of Object.entries(READS))
  it(`tells nothing of a later rejection by ${how} read before it, and tells by one read after`, async (t) => {
    for (const again of [false, true]) {
      const { order, approval } = await rejectedWork();
      const met = beforeTelling(t, async () => {
        await edit(order, { title: "Refit press seal" });
        await good(submit(order, approval));
        await good(reject("Manager", order));
      });
      const answer = JSON.stringify(await read(order));
      t.mock.restoreAll();
      const later = (await latest(order)).id;
      assert.ok(met() && later !== approval, "it was rejected again meanwhile");
      assert.ok(answer.includes(approval) && !answer.includes(later), answer);
      assert.ok(!(await peopleTold(later)).includes(id("Technician")));
      if (again) {
        assert.ok(JSON.stringify(await read(order)).includes(later));
        assert.ok((await peopleTold(later)).includes(id("Technician")));
      }
      assert.deepEqual(
        await startByPhone("Technician", order),
        again ? KNOWN : STANDS,
      );
    }
  });

const LEARNS_AT_SITE: Record<
  string,
  (who: { person: string; by: Record<string, string> }) => Promise<unknown>
> = {
  "the site's Activity": ({ by }) => good(ask(by, "GET", activityPath())),
  "an export": async ({ by }) => {
    const res = await h.app.request(
      `http://hum.test/api/sites/${site}/audit/exports`,
      { method: "POST", headers: callHeaders(by), body: "{}" },
    );
    assert.equal(res.status, 200);
    assert.match(await res.text(), /rejected this/);
  },
  "an export made in the background": async ({ person }) => {
    const audit = createAuditService({ pool: h.appPool, backgroundAbove: 0 });
    const sent = await audit.startExport(person, site, {});
    assert.ok("job" in sent, JSON.stringify(sent));
    await audit.idle();
    const { rows } = await h.pool.query(
      "SELECT 1 FROM work_order_approval_told WHERE person_id = $1",
      [person],
    );
    assert.equal(rows.length, 0, "nobody has opened the file yet");
    const file = await audit.download(person, site, sent.job.id);
    assert.ok("csv" in file, JSON.stringify(file));
    assert.match(file.csv, /rejected this/);
  },
};
for (const [n, [how, learn]] of Object.entries(LEARNS_AT_SITE).entries())
  it(`refuses a start sent as offline once ${how} said it was rejected`, async () => {
    const { order, approval } = await rejectedWork();
    const reader = await someone(`Rosa Sample ${n}`, "Technician", "Manager");
    await edit(order, { lead_id: reader.person });
    await learn(reader);
    assert.ok((await peopleTold(approval)).includes(reader.person));
    assert.deepEqual(await startByPhone(reader.by, order), KNOWN);
  });

const NOTHING_CHANGED = [409, "approval_nothing_changed"] as const;
/**
 * Work rejected after `lead` read its approval waiting, so they hold its id
 * and haven't heard what came of it.
 */
const rejectedUnheard = async (lead: Awaited<ReturnType<typeof someone>>) => {
  await rule("Big jobs");
  const order = await make();
  await schedule(order);
  await edit(order, { lead_id: lead.person });
  const { approval } = await orderAs(lead.by, order);
  assert.ok(approval?.state === "waiting");
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  assert.ok(!(await peopleTold(approval.id)).includes(lead.person));
  return { order, approval: approval.id };
};
/** All that Hum holds of a work order and its approvals, read on a connection of its own. */
const storedOf = async (order: string) => {
  const { rows } = await h.pool.query<Record<string, unknown>>(
    `SELECT to_jsonb(w) AS work,
       (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.asked_order)
        FROM work_order_approval a WHERE a.work_order_id = w.id) AS approvals,
       (SELECT max(id) FROM audit_entry)::text AS last_entry,
       (SELECT count(*) FROM hum_event)::text AS events
     FROM work_order w WHERE w.id = $1`,
    [order],
  );
  return rows[0] ?? assert.fail(`no work order ${order}`);
};

it("refuses a start sent as offline once Submit again said nothing changed since the rejection", async () => {
  const lead = await someone("Noor Sample", "Planner", "Technician");
  const { order, approval } = await rejectedUnheard(lead);
  assert.deepEqual(
    await said(submit(order, approval, lead.by)),
    NOTHING_CHANGED,
  );
  assert.deepEqual(
    await startByPhone(lead.by, order, {
      made_offline: true,
      made_at: "2026-01-05T08:00:00.000Z",
    }),
    KNOWN,
  );
  assert.equal(await statusOf(order), "scheduled");
});

it("keeps only who that answer told, once, and nothing of anyone refused before it", async () => {
  const lead = await someone("Ines Sample", "Planner", "Technician");
  const { order, approval } = await rejectedUnheard(lead);
  const other = await someone("Tariq Sample", "Technician");
  await edit(order, { assignee_ids: [other.person] });
  const away = await h.person("Lena Sample");
  await h.createSite("Example Quarry", [away], ["Planner"]);
  const elsewhere = h.bearer((await h.signIn(away)).token);
  const before = await peopleTold(approval);
  const kept = await storedOf(order);

  assert.deepEqual(await said(submit(order, approval, other.by)), [
    403,
    "role_refused",
  ]);
  assert.deepEqual(await said(submit(order, approval, elsewhere)), [
    404,
    "not_found",
  ]);
  assert.deepEqual(await said(submit(order, approval, byKey())), [
    403,
    "person_only",
  ]);
  assert.deepEqual(await peopleTold(approval), before);

  for (let sent = 0; sent < 2; sent += 1) {
    assert.deepEqual(
      await said(submit(order, approval, lead.by)),
      NOTHING_CHANGED,
    );
    assert.deepEqual(await peopleTold(approval), [...before, lead.person]);
  }
  assert.deepEqual(await storedOf(order), kept);
  assert.deepEqual(await startByPhone(other.by, order), STANDS);
});

it("counts only the rejections on the page of Activity that was read", async () => {
  const { order, approval } = await rejectedWork();
  await edit(order, { title: "Refit press seal" });
  await good(submit(order, approval));
  await good(reject("Manager", order));
  const second = (await latest(order)).id;
  const query = { table: "work_order", record: order } as const;
  const newest = await createAuditService({ pool: h.appPool }).page(
    id("Admin"),
    site,
    query,
    1,
  );
  assert.ok("entries" in newest && newest.nextCursor);
  const { what, body } = await good(
    ask(
      "Technician",
      "GET",
      activityPath({ ...query, cursor: newest.nextCursor }),
    ),
  );
  const older = auditIn(what, body);
  assert.ok(older.entries.some((e) => /rejected this/.test(e.action)));
  assert.ok(!(await peopleTold(second)).includes(id("Technician")));
  assert.deepEqual(await startByPhone("Technician", order), STANDS);
});

it("refuses a start made with a signal, and the same one sent again as offline", async () => {
  const { order } = await rejectedWork();
  for (const made_offline of [false, true])
    assert.deepEqual(
      await startByPhone("Technician", order, { made_offline }),
      KNOWN,
    );
  assert.equal(await statusOf(order), "scheduled");
});

it("doesn't hold what one person was told against another", async () => {
  const { order, approval } = await rejectedWork();
  const other = await someone("Omar Sample", "Technician");
  await edit(order, { assignee_ids: [other.person] });
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  assert.ok(!(await peopleTold(approval)).includes(other.person));
  assert.deepEqual(await startByPhone(other.by, order), STANDS);
});

it("counts the approver who lost to a rejection as told", async () => {
  await rule("Big jobs", { backup_person_id: id("Technician") });
  const order = await make();
  await schedule(order);
  const { approval_id, facts_version } = await item(order);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  const lost = await said(
    ask(
      "Technician",
      "POST",
      `/api/work-order-approvals/${approval_id}/decision`,
      { facts_version, decision: "approved" },
    ),
  );
  assert.deepEqual(lost, [409, "approval_decided"]);
  assert.deepEqual(await startByPhone("Technician", order), KNOWN);
});

const LATE_ANSWERS: Record<
  string,
  (approval: string, facts_version: string) => [path: string, body: object]
> = {
  "a decision": (approval, facts_version) => [
    approvalPaths.decision(approval),
    { facts_version, decision: "approved" },
  ],
  "a new approver": (approval) => [
    approvalPaths.reassign(approval),
    { version: 1, approver_person_id: id("Supervisor") },
  ],
};
for (const [n, [how, late]] of Object.entries(LATE_ANSWERS).entries())
  it(`tells nothing of a later rejection by refusing ${how} on the one before it, and tells by refusing one on it`, async () => {
    const backup = await someone(`Zuri Sample ${n}`, "Technician", "Admin");
    await rule("Big jobs", { backup_person_id: backup.person });
    for (const again of [false, true]) {
      const order = await make();
      await schedule(order);
      await edit(order, { lead_id: backup.person });
      const { approval_id: first, facts_version } = await item(order);
      await good(reject("Manager", order));
      await edit(order, { title: "Refit press seal" });
      await good(submit(order, first));
      await good(reject("Manager", order));
      const later = (await latest(order)).id;
      assert.notEqual(later, first);
      const refusedOn = async (approval: string) => {
        const sent = await ask(
          backup.by,
          "POST",
          ...late(approval, facts_version),
        );
        assert.equal(sent.status, 409, JSON.stringify(sent.body));
        assert.equal(errorIn(sent.what, sent.body), "approval_decided");
        const decided = fieldIn(sent.what, sent.body, "decided");
        assert.equal(fieldIn(sent.what, decided, "approval_id"), approval);
      };
      await refusedOn(first);
      assert.ok(!(await peopleTold(later)).includes(backup.person));
      if (again) {
        await refusedOn(later);
        assert.ok((await peopleTold(later)).includes(backup.person));
      }
      assert.deepEqual(
        await startByPhone(backup.by, order),
        again ? KNOWN : STANDS,
      );
    }
  });

it("makes a start wait for an answer that is telling the same person", async () => {
  const { order } = await rejectedWork();
  let sent: ReturnType<typeof startByPhone> | undefined;
  await writeAs(id("Technician"), async (tx) => {
    await toldOf(tx.client, id("Technician"), [order]);
    sent = startByPhone("Technician", order);
    await lockWaited();
  });
  assert.deepEqual(await sent, KNOWN);
});

it("tells once, however often it is read, and never an agent's key", async () => {
  const { order, approval } = await rejectedWork();
  await Promise.all(
    Array.from({ length: 6 }, () => orderAs("Technician", order)),
  );
  await good(ask(byKey(), "GET", `/api/work-orders/${order}`));
  assert.deepEqual(
    (await peopleTold(approval)).sort(),
    [id("Manager"), id("Technician")].sort(),
  );
});

it("tells a guest only that the start is held, and holds them to it", async () => {
  const { order, approval } = await rejectedWork();
  const guest = await guestOn(order);
  const path = `/api/work-orders/${order}`;
  const seen: unknown = (await guest.call("GET", path)).body;
  const detail = detailIn("a guest's work order", seen);
  assert.deepEqual(detail.work_order.approval, { state: "held" });
  const refused: { status: number; body: unknown } = await guest.call(
    "POST",
    `${path}/start`,
    { from: "scheduled" },
  );
  assert.deepEqual(refused, {
    status: 409,
    body: { error: "work_order_waiting_approval" },
  });
  const raw = JSON.stringify([seen, refused.body]);
  for (const hidden of ["Grace Sample", id("Manager"), "Too dear", "rejected"])
    assert.ok(!raw.includes(hidden), hidden);
  assert.ok((await peopleTold(approval)).includes(guest.person));
  const sent: unknown = (
    await guest.call("POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          record_id: order,
          site_id: site,
          op: "command",
          fields: { kind: "start", from: "scheduled" },
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
        },
      ],
    })
  ).body;
  assert.ok(JSON.stringify(sent).includes(HELD[1] ?? ""), JSON.stringify(sent));
  assert.equal(await statusOf(order), "scheduled");
});
