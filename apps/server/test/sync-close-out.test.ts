import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { CloseOutValues } from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// Close-out by hand from phones (#162; WO rules 11, 18, 19 and 21). Sample:
// WO-1048 Pneumatic gripper air leak at manifold, Case Packer CP-04; Dana
// Reyes leads, Marco Velez works with her, Ahmed Siddiqui isn't on it.

const filled: CloseOutValues = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "other", text: "Hose rubbed on the guard" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
  note: null,
};

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const supervisor = await h.person("Sam Kim");
  const dana = await h.person("Dana Reyes");
  const marco = await h.person("Marco Velez");
  const ahmed = await h.person("Ahmed Siddiqui");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", []);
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
  const order = await withActor(h.pool, planner, async (tx) => {
    const made = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: line,
      title: "Pneumatic gripper air leak at manifold",
      work_type: "breakdown",
      status: "approved",
      urgency: "high",
      priority: 1,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
      lead_id: dana,
      assignee_ids: JSON.stringify([marco]),
    });
    await tx.client.query(
      "UPDATE work_order SET status = 'planned' WHERE id = $1",
      [made.id],
    );
    return made.id;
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
  const send = async (
    person: string,
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => {
    const [receipt] = await h.sync.push(await identity(person), [
      {
        change_id: randomUUID(),
        site_id: site.id,
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
        ...change,
      } as Change,
    ]);
    assert.ok(receipt);
    return receipt;
  };
  const closeOut = (
    person: string,
    op: "create" | "update",
    fields: Record<string, Json>,
    base: Record<string, number> = {},
  ) =>
    send(person, {
      table: "work_order_closeout",
      record_id: order,
      op,
      fields,
      base,
    });
  const command = (person: string, fields: Record<string, Json>) =>
    send(person, {
      table: "work_order_closeout",
      record_id: order,
      op: "command",
      fields,
    });
  const move = (person: string, kind: string, from: string) =>
    send(person, {
      table: "work_order",
      record_id: order,
      op: "command",
      fields: { kind, from },
    });
  const logTime = (person: string) =>
    send(person, {
      table: "work_order_time",
      record_id: randomUUID(),
      op: "create",
      fields: {
        work_order_id: order,
        person_id: person,
        kind: "manual",
        started_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        ended_at: new Date(Date.now() - 3_600_000).toISOString(),
      },
    });
  const row = async () =>
    (
      await h.pool.query("SELECT * FROM work_order_closeout WHERE id = $1", [
        order,
      ])
    ).rows[0];
  const status = async () =>
    (
      await h.pool.query<{ status: string }>(
        "SELECT status FROM work_order WHERE id = $1",
        [order],
      )
    ).rows[0]?.status;
  const detail = async () => {
    const token = (await h.signIn(supervisor)).token;
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${order}`,
      { headers: h.bearer(token) },
    );
    return (await res.json()) as {
      work_order: { status: string };
      late_closeout: Array<{
        review_id: string;
        person_id: string;
        kind: string;
        late_reason: string;
        status: string;
      }>;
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
    dana,
    marco,
    ahmed,
    planner,
    supervisor,
    send,
    closeOut,
    command,
    move,
    logTime,
    row,
    status,
    detail,
    pastUndo,
  };
}

test("a close-out typed with no signal uploads in order: the fields, the confirm, then Complete", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const made = await s.closeOut(s.dana, "create", {
    ...filled,
    cause: { key: "other", text: " Hose rubbed on the guard " },
    problem: { key: "leaking", text: "" },
  } as unknown as Record<string, Json>);
  assert.equal(made.outcome, "applied", JSON.stringify(made));
  assert.deepEqual((await s.row()).problem, filled.problem);
  assert.deepEqual((await s.row()).cause, filled.cause);
  assert.equal((await s.logTime(s.dana)).outcome, "applied");

  const early = await s.move(s.dana, "complete", "in_progress");
  assert.equal(early.outcome, "refused");
  assert.equal(
    early.outcome === "refused" && early.detail,
    "work_order_closeout_unconfirmed",
  );

  const stale = await s.command(s.dana, {
    kind: "confirm",
    seen: { ...filled, note: "Something else" },
  } as unknown as Record<string, Json>);
  assert.equal(
    stale.outcome === "refused" && stale.detail,
    "work_order_closeout_changed",
  );
  const confirmed = await s.command(s.dana, {
    kind: "confirm",
    seen: filled,
  } as unknown as Record<string, Json>);
  assert.equal(confirmed.outcome, "applied", JSON.stringify(confirmed));
  assert.equal((await s.row()).confirmed_by, s.dana);

  assert.equal(
    (await s.move(s.dana, "complete", "in_progress")).outcome,
    "applied",
  );
  assert.equal(await s.status(), "complete");
});

test("two phones that both start the close-out clash by field, never overwrite", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  assert.equal(
    (
      await s.closeOut(s.dana, "create", {
        cause: filled.cause,
        parts_used: [],
      } as unknown as Record<string, Json>)
    ).outcome,
    "applied",
  );
  const second = await s.closeOut(s.marco, "create", {
    cause: { key: "wear", text: "Wear" },
    remedy: filled.remedy,
  } as unknown as Record<string, Json>);
  assert.equal(second.outcome, "merged", JSON.stringify(second));
  assert.deepEqual(
    second.conflicts.map((c) => c.field),
    ["cause"],
  );
  const now = await s.row();
  assert.deepEqual(now.cause, filled.cause);
  assert.deepEqual(now.remedy, filled.remedy);
  const inbox = await s.h.pool.query(
    "SELECT field FROM sync_conflict WHERE route = 'conflict_inbox' AND record_id = $1",
    [s.order],
  );
  assert.deepEqual(
    inbox.rows.map((r) => r.field),
    ["cause"],
  );
  // The Conflict Inbox returns the work order's close-out record, and the
  // work order's Activity labels the clashed field as Cause (#162).
  const supToken = (await s.h.signIn(s.supervisor)).token;
  const conflictsRes = await s.h.app.request(
    `http://hum.test/api/sites/${s.site.id}/conflicts`,
    { headers: s.h.bearer(supToken) },
  );
  assert.equal(conflictsRes.status, 200);
  const conflictsBody = (await conflictsRes.json()) as {
    open: Array<{
      row: { table_name: string; record_id: string; field: string };
      record: { code?: string; field_version?: number } | null;
    }>;
  };
  const clash = conflictsBody.open.find(
    (c) =>
      c.row.table_name === "work_order_closeout" && c.row.record_id === s.order,
  );
  assert.ok(clash?.record, "expected non-null record for close-out clash");
  assert.match(clash.record.code ?? "", /^WO-/);
  assert.equal(clash.record.field_version, now.field_versions.cause ?? 0);

  const actRes = await s.h.app.request(
    `http://hum.test/api/sites/${s.site.id}/audit?table=work_order&record=${s.order}`,
    { headers: s.h.bearer(supToken) },
  );
  assert.equal(actRes.status, 200);
  const actBody = (await actRes.json()) as {
    entries: Array<{
      action: string;
      fields: Array<{ name: string }>;
    }>;
  };
  const clashEntry = actBody.entries.find(
    (e) => e.action === "Two values clashed",
  );
  assert.ok(clashEntry, "expected close-out clash on work order Activity");
  assert.equal(clashEntry.fields[0]?.name, "Cause");
});

test("someone not on the work order, a pick the site's list doesn't have, and a hand-set confirmer are refused and kept for review", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const outsider = await s.closeOut(s.ahmed, "create", {
    note: "Looked at it",
  });
  assert.equal(
    outsider.outcome === "refused" && outsider.detail,
    "work_order_not_assigned",
  );
  const unknown = await s.closeOut(s.dana, "create", {
    problem: { key: "melted", text: "Melted" },
  });
  assert.equal(
    unknown.outcome === "refused" && unknown.detail,
    "work_order_closeout_entry_invalid",
  );
  const handSet = await s.closeOut(s.dana, "create", {
    confirmed_by: s.dana,
  });
  assert.equal(
    handSet.outcome === "refused" && handSet.reason,
    "field_not_writable",
  );
});

test("a Planner confirms for a technician who can't, from a phone (Q8)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.closeOut(s.dana, "create", filled as unknown as Record<string, Json>);
  const forDana = {
    kind: "confirm_for",
    seen: filled,
    for: s.dana,
    reason: "has_left",
    note: null,
  } as unknown as Record<string, Json>;
  assert.equal(
    (await s.command(s.marco, forDana)).outcome === "refused",
    true,
    "a Team lead may not",
  );
  const done = await s.command(s.planner, forDana);
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  const now = await s.row();
  assert.equal(now.confirmed_by, s.planner);
  assert.equal(now.confirmed_for_name, "Dana Reyes");
  assert.equal(now.confirm_reason, "has_left");
});

test("a close-out edit that arrives after Close goes to the review queue; accepting reopens and files it (WO rule 18)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.closeOut(s.dana, "create", filled as unknown as Record<string, Json>);
  await s.logTime(s.dana);
  await s.command(s.dana, {
    kind: "confirm",
    seen: filled,
  } as unknown as Record<string, Json>);
  await s.move(s.dana, "complete", "in_progress");
  assert.equal(
    (await s.move(s.supervisor, "close", "complete")).outcome,
    "applied",
  );

  const late = await s.closeOut(
    s.marco,
    "update",
    { note: "Fitting was cracked" },
    { note: 0 },
  );
  assert.equal(late.outcome, "late", JSON.stringify(late));
  const review = await s.h.pool.query<{ id: string; late_reason: string }>(
    "SELECT id, late_reason FROM sync_conflict WHERE route = 'review_queue' AND record_id = $1",
    [s.order],
  );
  assert.equal(review.rows[0]?.late_reason, "closed");
  assert.equal((await s.row()).note, null);

  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: review.rows[0]?.id as string,
    op: "command",
    fields: { kind: "accept", seen: (await s.row()).version },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  assert.equal(await s.status(), "in_progress");
  const filed = await s.row();
  assert.equal(filed.note, "Fitting was cracked");
  // The edit needs a new confirm before the work order closes again.
  assert.equal(filed.confirmed_at, null);
});

test("a confirm made offline that arrives after Close is kept as late and goes to the review queue, never refused (WO rule 18)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.closeOut(s.dana, "create", filled as unknown as Record<string, Json>);
  await s.logTime(s.dana);
  await s.command(s.planner, {
    kind: "confirm_for",
    seen: filled,
    for: s.dana,
    reason: "has_left",
    note: null,
  } as unknown as Record<string, Json>);
  await s.move(s.dana, "complete", "in_progress");
  await s.move(s.supervisor, "close", "complete");

  const late = await s.command(s.dana, {
    kind: "confirm",
    seen: filled,
  } as unknown as Record<string, Json>);
  assert.equal(late.outcome, "late", JSON.stringify(late));
  const kept = await s.h.pool.query<{ route: string; late_reason: string }>(
    "SELECT route, late_reason FROM sync_conflict WHERE record_id = $1",
    [s.order],
  );
  assert.deepEqual(
    kept.rows.map((r) => [r.route, r.late_reason]),
    [["review_queue", "closed"]],
  );
  assert.equal((await s.row()).confirmed_by, s.planner);
  const shown = await s.detail();
  assert.deepEqual(
    shown.late_closeout.map((l) => [
      l.kind,
      l.late_reason,
      l.status,
      l.person_id,
    ]),
    [["confirm", "closed", "open", s.dana]],
  );

  // The web Review Queue gets the close-out's real version and work order info (#162).
  const supToken = (await s.h.signIn(s.supervisor)).token;
  const inboxRes = await s.h.app.request(
    `http://hum.test/api/sites/${s.site.id}/conflicts`,
    { headers: s.h.bearer(supToken) },
  );
  assert.equal(inboxRes.status, 200);
  const inbox = (await inboxRes.json()) as {
    review: Array<{
      row: { id: string; table_name: string };
      record: { code?: string; version?: number } | null;
    }>;
  };
  const entry = inbox.review.find(
    (r) => r.row.id === shown.late_closeout[0]?.review_id,
  );
  assert.ok(entry?.record, "expected non-null record for late close-out");
  assert.equal(entry.record.version, (await s.row()).version);
  assert.match(entry.record.code ?? "", /^WO-/);

  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: shown.late_closeout[0]?.review_id as string,
    op: "command",
    fields: { kind: "accept", seen: entry.record.version ?? -1 },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  assert.equal(await s.status(), "in_progress");
  const now = await s.row();
  assert.equal(now.confirmed_by, s.dana);
  assert.equal(now.confirmed_for, null);
});

test("a confirm that arrives after Cancel is kept as late; accepting keeps it as a note and the work order stays Cancelled", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.closeOut(s.dana, "create", filled as unknown as Record<string, Json>);
  const cancelled = await s.send(s.supervisor, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "cancel", from: "in_progress", reason: "Line removed" },
  });
  assert.equal(cancelled.outcome, "applied", JSON.stringify(cancelled));

  const late = await s.command(s.dana, {
    kind: "confirm",
    seen: filled,
  } as unknown as Record<string, Json>);
  assert.equal(late.outcome, "late", JSON.stringify(late));
  const review = await s.h.pool.query<{ id: string; late_reason: string }>(
    "SELECT id, late_reason FROM sync_conflict WHERE route = 'review_queue' AND record_id = $1",
    [s.order],
  );
  assert.equal(review.rows[0]?.late_reason, "cancelled");
  const decided = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: review.rows[0]?.id as string,
    op: "command",
    fields: { kind: "accept", seen: (await s.row()).version },
  });
  assert.equal(decided.outcome, "applied", JSON.stringify(decided));
  await s.pastUndo();
  assert.equal(await s.status(), "cancelled");
  assert.equal((await s.row()).confirmed_at, null);
});
