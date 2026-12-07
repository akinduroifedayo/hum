import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, removeRecord, withActor } from "@hum/db";
import type { ChecklistState } from "@hum/session";
import type { Change, Json, Receipt, SyncedRow } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  closeOutRuleAt,
  count,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// Checklists from phones with no signal (#171; WO rule 22). Sample: WO-1056
// Inspect drive motor M-304. Priya Nair built the checklist; Dana Reyes
// leads, Marco Velez works with her, Ahmed Siddiqui isn't on it; Sam Kim
// supervises and decides the review queue.

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const supervisor = await h.person("Sam Kim");
  const dana = await h.person("Dana Reyes");
  const marco = await h.person("Marco Velez");
  const ahmed = await h.person("Ahmed Siddiqui");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", []);
  await noCloseOutRequired(h.pool, site.id);
  const line = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [dana, "Technician"],
      [marco, "Team lead"],
      [ahmed, "Technician"],
      [planner, "Planner"],
      [supervisor, "Supervisor"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    return (
      await createRecord(tx, "location", { site_id: site.id, name: "Line 3" })
    ).id;
  });
  const { order, steps } = await withActor(h.pool, planner, async (tx) => {
    const made = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: line,
      title: "Inspect drive motor M-304",
      work_type: "inspection",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
      lead_id: dana,
      assignee_ids: JSON.stringify([marco]),
    });
    const made_: string[] = [];
    for (const [position, step] of [
      { kind: "pass_fail", title: "Guard in place" },
      {
        kind: "reading",
        title: "Vibration",
        reading_min: 2,
        reading_max: 11,
        reading_unit: "mm/s",
      },
      { kind: "note", title: "Anything else", required: false },
    ].entries())
      made_.push(
        (
          await createRecord(tx, "checklist_step", {
            site_id: site.id,
            work_order_id: made.id,
            position: position + 1,
            required: true,
            ...step,
          })
        ).id,
      );
    await tx.client.query(
      "UPDATE work_order SET status = 'planned' WHERE id = $1",
      [made.id],
    );
    return { order: made.id, steps: made_ as [string, string, string] };
  });
  await readyToSchedule(h.pool, planner, order);
  for (const status of ["scheduled", "in_progress"])
    await withActor(h.pool, dana, (tx) =>
      tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        order,
        status,
      ]),
    );
  const identities = new Map<string, { device_id: string }>();
  const identity = async (person: string) => {
    if (!identities.has(person)) identities.set(person, await h.signIn(person));
    return {
      person_id: person,
      device_id: (identities.get(person) as { device_id: string }).device_id,
      client: "phone" as const,
    };
  };
  const sendWhole = async (person: string, change: Change) => {
    const [receipt] = await h.sync.push(await identity(person), [change]);
    assert.ok(receipt);
    return receipt;
  };
  const changeOf = (
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Change =>
    ({
      change_id: randomUUID(),
      site_id: site.id,
      base: {},
      made_at: new Date().toISOString(),
      made_offline: true,
      ...change,
    }) as Change;
  const send = (
    person: string,
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => sendWhole(person, changeOf(change));
  const result = (
    person: string,
    step: string,
    value: Record<string, Json>,
    id = randomUUID(),
  ) =>
    send(person, {
      table: "checklist_result",
      record_id: id,
      op: "create",
      fields: {
        work_order_id: order,
        step_id: step,
        recorded_at: new Date(Date.now() - 60_000).toISOString(),
        ...value,
      },
    });
  const signOff = (person: string) =>
    send(person, {
      table: "checklist_signoff",
      record_id: randomUUID(),
      op: "create",
      fields: { work_order_id: order, signed_at: new Date().toISOString() },
    });
  const move = (person: string, kind: string, from: string) =>
    send(person, {
      table: "work_order",
      record_id: order,
      op: "command",
      fields: { kind, from },
    });
  const view = async () => {
    const token = (await h.signIn(supervisor)).token;
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${order}/checklist`,
      { headers: h.bearer(token) },
    );
    return (await res.json()) as {
      results: Array<{ id: string; made_offline: boolean }>;
      late_results: Array<{ review_id: string; late_reason: string }>;
      state: ChecklistState;
    };
  };
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  return {
    h,
    site,
    order,
    steps,
    dana,
    marco,
    ahmed,
    planner,
    supervisor,
    identity,
    send,
    sendWhole,
    changeOf,
    result,
    signOff,
    move,
    view,
    pastUndo,
  };
}

test("results recorded with no signal upload as made offline; a phone can't write steps", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard, vib] = s.steps;
  const made = await s.result(s.dana, guard, { outcome: "pass" });
  assert.equal(made.outcome, "applied", JSON.stringify(made));
  assert.equal(made.outcome === "applied" && made.record_version, 1);
  assert.equal(
    (await s.result(s.dana, vib, { reading: 12.4 })).outcome,
    "applied",
  );
  const shown = await s.view();
  assert.equal(shown.results.length, 2);
  assert.ok(shown.results.every((r) => r.made_offline));
  assert.equal(shown.state.done, 2);
  assert.equal(shown.state.done_for_complete, true);
  const step = await s.send(s.planner, {
    table: "checklist_step",
    record_id: guard,
    op: "update",
    fields: { title: "Guard fitted" },
    base: { title: 1 },
  });
  assert.equal(step.outcome, "refused");
  const outsider = await s.result(s.ahmed, guard, { outcome: "fail" });
  assert.equal(
    outsider.outcome === "refused" && outsider.detail,
    "work_order_not_assigned",
  );
  const wrongKind = await s.result(s.dana, guard, { reading: 3 });
  assert.equal(
    wrongKind.outcome === "refused" && wrongKind.detail,
    "checklist_result_invalid",
  );
});

test("two phones record the same step offline: both are kept, the first to reach Hum counts, never a clash", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard] = s.steps;
  const marcos = await s.result(s.marco, guard, { outcome: "fail" });
  const danas = await s.result(s.dana, guard, { outcome: "pass" });
  assert.equal(marcos.outcome, "applied", JSON.stringify(marcos));
  assert.equal(danas.outcome, "applied", JSON.stringify(danas));
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM checklist_result WHERE step_id = $1",
      [guard],
    ),
    2,
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM sync_conflict"),
    0,
  );
  const step = (await s.view()).state.sections[0]?.steps[0];
  assert.equal(step?.status, "fail");
  assert.equal(step?.results.length, 2);
});

test("a result sent again, or whose reply was lost, lands once", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard] = s.steps;
  const change = s.changeOf({
    table: "checklist_result",
    record_id: randomUUID(),
    op: "create",
    fields: { work_order_id: s.order, step_id: guard, outcome: "pass" },
  });
  const first = await s.sendWhole(s.dana, change);
  const again = await s.sendWhole(s.dana, change);
  assert.deepEqual(again, { ...first, replayed: true });
  // The same result under a new change id (a phone that lost its outbox's
  // receipt and queued it afresh) is the one Hum already holds.
  const fresh = await s.sendWhole(s.dana, {
    ...change,
    change_id: randomUUID(),
  });
  assert.equal(fresh.outcome, "applied", JSON.stringify(fresh));
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM checklist_result"),
    1,
  );

  let faults: FaultInjectingTransport | undefined;
  const phone = await s.h.device(s.dana, "dana", (http) => {
    faults = new FaultInjectingTransport(http, {}, 171);
    return faults;
  });
  assert.ok(faults);
  await phone.engine.pull();
  const made = phone.store.create("checklist_result", s.site.id, {
    work_order_id: s.order,
    step_id: s.steps[1],
    reading: 7.2,
    recorded_at: new Date().toISOString(),
  });
  faults.setProfile({ dropReplyRate: 1 });
  await phone.engine.push().catch(() => false);
  faults.setProfile({ dropReplyRate: 0 });
  phone.restart();
  await phone.engine.syncUntilDrained();
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM checklist_result WHERE id = $1",
      [made.record_id],
    ),
    1,
  );
  assert.deepEqual(phone.store.notApplied(), []);
  assert.equal(phone.store.pendingCount(), 0);
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM sync_conflict"),
    0,
  );
});

test("a result that reaches Hum after the sign-off waits in the review queue, and only there; accepting files it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard, vib] = s.steps;
  await s.result(s.marco, guard, { outcome: "pass" });
  await s.result(s.dana, vib, { reading: 6.1 });
  const early = await s.signOff(s.marco);
  assert.equal(
    early.outcome === "refused" && early.detail,
    "checklist_signer_required",
  );
  const signed = await s.signOff(s.dana);
  assert.equal(signed.outcome, "applied", JSON.stringify(signed));

  const lateId = randomUUID();
  const late = await s.result(s.marco, guard, { outcome: "fail" }, lateId);
  assert.equal(late.outcome, "late", JSON.stringify(late));
  const kept = await s.h.pool.query<{
    id: string;
    route: string;
    late_reason: string;
    record_id: string;
  }>("SELECT id, route, late_reason, record_id FROM sync_conflict");
  assert.deepEqual(
    kept.rows.map((r) => [r.route, r.late_reason, r.record_id]),
    [["review_queue", "signed_off", lateId]],
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM checklist_result WHERE id = $1",
      [lateId],
    ),
    0,
  );
  const shown = await s.view();
  assert.deepEqual(
    shown.late_results.map((l) => l.late_reason),
    ["signed_off"],
  );
  assert.equal(shown.state.sections[0]?.steps[0]?.after_signoff, true);
  // A sign-off sent twice from another phone is refused, not late.
  const second = await s.signOff(s.marco);
  assert.equal(
    second.outcome === "refused" && second.detail,
    "checklist_signed_off",
  );

  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: kept.rows[0]?.id as string,
    op: "command",
    fields: { kind: "accept", seen: 0 },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  const filed = await s.h.pool.query<{ outcome: string; created_by: string }>(
    "SELECT outcome, created_by FROM checklist_result WHERE id = $1",
    [lateId],
  );
  assert.deepEqual(filed.rows, [{ outcome: "fail", created_by: s.marco }]);
  // The sign-off and the first result still stand.
  const after = (await s.view()).state;
  assert.equal(after.sections[0]?.steps[0]?.status, "pass");
  assert.ok(after.signoff);
});

test("a sign-off that reaches Hum after Close goes to the review queue; accepting reopens and files it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard, vib] = s.steps;
  await s.result(s.dana, guard, { outcome: "pass" });
  await s.result(s.dana, vib, { reading: 6.1 });
  assert.equal(
    (await s.move(s.dana, "complete", "in_progress")).outcome,
    "applied",
  );
  assert.equal(
    (await s.move(s.supervisor, "close", "complete")).outcome,
    "applied",
  );
  const late = await s.signOff(s.dana);
  assert.equal(late.outcome, "late", JSON.stringify(late));
  const review = await s.h.pool.query<{ id: string; late_reason: string }>(
    "SELECT id, late_reason FROM sync_conflict WHERE route = 'review_queue'",
  );
  assert.equal(review.rows[0]?.late_reason, "closed");
  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: review.rows[0]?.id as string,
    op: "command",
    fields: { kind: "accept", seen: 0 },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  const status = await s.h.pool.query<{ status: string }>(
    "SELECT status FROM work_order WHERE id = $1",
    [s.order],
  );
  assert.equal(status.rows[0]?.status, "in_progress");
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM checklist_signoff"),
    1,
  );
});

test("a Complete from a phone on work with no checklist is refused when the work type's Checklist box is on (#400)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await closeOutRuleAt(s.h.pool, s.site.id, "inspection", {
    required: ["checklist"],
    close_automatically: false,
  });
  await withActor(s.h.pool, s.planner, async (tx) => {
    for (const step of s.steps) await removeRecord(tx, "checklist_step", step);
  });
  const refused = await s.move(s.dana, "complete", "in_progress");
  assert.equal(refused.outcome, "refused", JSON.stringify(refused));
  assert.equal(
    refused.outcome === "refused" && refused.detail,
    "work_order_closeout_no_checklist",
  );
  await withActor(s.h.pool, s.planner, (tx) =>
    createRecord(tx, "checklist_step", {
      site_id: s.site.id,
      work_order_id: s.order,
      position: 4,
      kind: "note",
      title: "Anything else",
      required: false,
    }),
  );
  assert.equal(
    (await s.move(s.dana, "complete", "in_progress")).outcome,
    "applied",
  );
});

test("phones pull the steps, results and sign-off; a refused result is discarded by its author", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const [guard, vib] = s.steps;
  const refused = s.changeOf({
    table: "checklist_result",
    record_id: randomUUID(),
    op: "create",
    fields: { work_order_id: s.order, step_id: guard, note: "Wrong kind" },
  });
  const answer = await s.sendWhole(s.marco, refused);
  assert.equal(answer.outcome, "refused");
  const discarded = await s.send(s.marco, {
    table: "checklist_result",
    record_id: refused.record_id,
    op: "discard",
    fields: { change_id: refused.change_id },
  });
  assert.equal(discarded.outcome, "applied", JSON.stringify(discarded));

  await s.result(s.dana, guard, { outcome: "pass" });
  await s.result(s.dana, vib, { reading: 6.1 });
  await s.signOff(s.dana);
  const rows: SyncedRow[] = [];
  const cursors: Record<string, string> = {};
  for (let more = true; more; ) {
    const pulled = await s.h.sync.pull(await s.identity(s.marco), { cursors });
    more = false;
    for (const page of pulled.pages) {
      cursors[page.site_id] = page.cursor;
      if (page.more) more = true;
      if (page.site_id === s.site.id) rows.push(...page.rows);
    }
  }
  const of = (table: string) => rows.filter((r) => r.table === table);
  assert.equal(of("checklist_step").length, 3);
  assert.equal(of("checklist_result").length, 2);
  assert.equal(of("checklist_signoff").length, 1);
  for (const r of [...of("checklist_result"), ...of("checklist_signoff")])
    assert.equal(r.row.version, 1);
  assert.equal(of("checklist_template").length, 0);
});
