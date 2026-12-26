import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type HoldReasons,
  type Role,
  timeSheet,
  type WorkOrderDetail,
} from "@hum/session";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { hasWorkOrderStarted } from "../src/work-orders.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// On hold with reasons, and each person's time (#158; WO rules 8, 9, 24).
// Sample: WO-1039 Replace inlet filter on AC-02, Dana Reyes (lead) and
// Marco Velez; Priya Nair plans; Sam Kim supervises.

type Answer = Partial<WorkOrderDetail> &
  Partial<HoldReasons> & {
    error?: string;
    used?: Record<string, number>;
    time?: unknown;
    detail?: WorkOrderDetail;
  };

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const people = new Map<string, string>();
  const roleOf: Record<string, Role> = {
    Admin: "Admin",
    Planner: "Planner",
    Supervisor: "Supervisor",
    Viewer: "Viewer",
    Dana: "Technician",
    Marco: "Team lead",
    Ahmed: "Technician",
  };
  const names: Record<string, string> = {
    Admin: "Ana Admin",
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Viewer: "Vic Viewer",
    Dana: "Dana Reyes",
    Marco: "Marco Velez",
    Ahmed: "Ahmed Siddiqui",
  };
  for (const who of Object.keys(roleOf))
    people.set(who, await h.person(names[who] as string));
  const site = await h.createSite("Dallas Plant 02", []);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [roleOf[who]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Roof",
    });
    const unit = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "AC-02",
      location_id: line.id,
    });
    return { unit };
  });
  const tokens = new Map<string, string>();
  for (const [who, person] of people)
    tokens.set(who, (await h.signIn(person)).token);
  const call = async (
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };
  const id = (who: string) => people.get(who) as string;
  /** WO-1039, In progress, Dana leading and Marco with her. */
  const inProgress = async () => {
    const made_ = await call(
      "Planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: made.unit.id,
        location_id: null,
        title: "Replace inlet filter on AC-02",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "normal",
      },
    );
    const wo = made_.body.work_order?.id as string;
    await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
    await call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, id("Planner"), wo);
    await call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
      from: "planned",
    });
    const started = await call("Dana", "POST", `/api/work-orders/${wo}/start`, {
      from: "scheduled",
    });
    assert.equal(started.status, 200);
    return wo;
  };
  const sheet = (detail: Answer) =>
    timeSheet(
      detail.time as WorkOrderDetail["time"],
      detail.holds ?? [],
      new Date().toISOString(),
    );
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
  };
  return { h, site, call, id, inProgress, sheet, pastUndo };
}

test("hold reasons: everyone reads the site's list, defaults first; an Admin adds, renames, retires and restores, and nothing is removed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const path = `/api/sites/${s.site.id}/hold-reasons`;

  const first = await s.call("Dana", "GET", path);
  assert.equal(first.status, 200);
  assert.equal(first.body.version, 0);
  assert.deepEqual(
    first.body.reasons?.map((r) => r.name),
    [
      "Waiting for parts",
      "Waiting for machine access",
      "Waiting for vendor",
      "Waiting for approval",
      "Waiting for information",
    ],
  );

  const list = (first.body.reasons ?? []).map((r) => ({
    key: r.key,
    name: r.key === "parts" ? "Waiting for spare parts" : r.name,
    retired: r.key === "vendor",
  }));
  for (const who of ["Planner", "Supervisor", "Dana"]) {
    const refused = await s.call(who, "PUT", path, {
      version: 0,
      reasons: list,
    });
    assert.equal(refused.status, 403, who);
  }
  const saved = await s.call("Admin", "PUT", path, {
    version: 0,
    reasons: [
      ...list,
      { key: null, name: "Permit or lockout", retired: false },
    ],
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.version, 1);
  assert.equal(saved.body.reasons?.[0]?.name, "Waiting for spare parts");
  assert.equal(saved.body.reasons?.[2]?.retired_by, s.id("Admin"));
  assert.equal(saved.body.reasons?.length, 6);

  const stale = await s.call("Admin", "PUT", path, {
    version: 0,
    reasons: list,
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "hold_reasons_changed");
  const dropped = await s.call("Admin", "PUT", path, {
    version: 1,
    reasons: list.slice(1),
  });
  assert.equal(dropped.status, 409);
  assert.equal(dropped.body.error, "hold_reason_kept");
  const none = await s.call("Admin", "PUT", path, {
    version: 1,
    reasons: (saved.body.reasons ?? []).map((r) => ({
      key: r.key,
      name: r.name,
      retired: true,
    })),
  });
  assert.equal(none.body.error, "hold_reasons_none_live");

  // A retired reason isn't offered; a renamed one keeps its key.
  const wo = await s.inProgress();
  const retired = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
    from: "in_progress",
    reason_key: "vendor",
  });
  assert.equal(retired.status, 409);
  assert.equal(retired.body.error, "work_order_hold_reason_invalid");
  const held = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
    from: "in_progress",
    reason_key: "parts",
    note: "Filter on back order",
  });
  assert.equal(held.status, 200);
  assert.equal(held.body.holds?.[0]?.reason, "Waiting for spare parts");

  // Renaming later changes new holds only.
  const renamed = await s.call("Admin", "PUT", path, {
    version: 1,
    reasons: (saved.body.reasons ?? []).map((r) => ({
      key: r.key,
      name: r.key === "parts" ? "Parts" : r.name,
      retired: r.retired_at !== null,
    })),
  });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.used?.parts, 1);
  const detail = await s.call("Dana", "GET", `/api/work-orders/${wo}`);
  assert.equal(detail.body.holds?.[0]?.reason, "Waiting for spare parts");
});

test("hold reason icons: an Admin adding a reason picks its icon, which a rename never changes; unpicked reasons store none (#356)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const path = `/api/sites/${s.site.id}/hold-reasons`;
  const stored = async () =>
    (
      await s.h.pool.query<{ reasons: Record<string, unknown>[] }>(
        "SELECT reasons FROM site_hold_reasons WHERE site_id = $1",
        [s.site.id],
      )
    ).rows[0]?.reasons ?? [];

  const first = await s.call("Admin", "GET", path);
  assert.ok(first.body.reasons?.every((r) => r.icon_key === null));
  const rows = (first.body.reasons ?? []).map((r) => ({
    key: r.key,
    name: r.name,
    retired: false,
  }));

  // An unknown icon is refused whole, and nothing is saved.
  const rocket = await s.call("Admin", "PUT", path, {
    version: 0,
    reasons: [
      ...rows,
      {
        key: null,
        name: "Waiting for crane",
        retired: false,
        icon_key: "rocket",
      },
    ],
  });
  assert.equal(rocket.status, 400);
  assert.equal(rocket.body.error, "bad_request");
  assert.deepEqual(await stored(), []);

  // A starter reason sent with an icon keeps none; the new one keeps its own.
  const added = await s.call("Admin", "PUT", path, {
    version: 0,
    reasons: [
      { ...rows[0], icon_key: "information" },
      ...rows.slice(1),
      {
        key: null,
        name: "Waiting for crane",
        retired: false,
        icon_key: "vendor",
      },
      { key: null, name: "Scaffold", retired: false, icon_key: null },
    ],
  });
  assert.equal(added.status, 200);
  assert.deepEqual(
    added.body.reasons?.map((r) => r.icon_key),
    [null, null, null, null, null, "vendor", null],
  );
  const crane = added.body.reasons?.[5]?.key as string;
  const read = await s.call("Dana", "GET", path);
  assert.equal(read.body.reasons?.[5]?.icon_key, "vendor");

  // Stored, only the picked reason carries an icon: the rest keep the four
  // fields every reason had before.
  const row = await stored();
  assert.deepEqual(
    row.map((r) => Object.keys(r).sort()),
    [
      ...Array(5).fill(["key", "name", "retired_at", "retired_by"]),
      ["icon_key", "key", "name", "retired_at", "retired_by"],
      ["key", "name", "retired_at", "retired_by"],
    ],
  );
  assert.equal(row[5]?.icon_key, "vendor");

  // Renamed and retired, sent with another icon: it keeps its own.
  const renamed = await s.call("Admin", "PUT", path, {
    version: 1,
    reasons: (added.body.reasons ?? []).map((r) => ({
      key: r.key,
      name: r.key === crane ? "Crane on site" : r.name,
      retired: r.key === crane,
      icon_key: "approval",
    })),
  });
  assert.equal(renamed.status, 200);
  const after = renamed.body.reasons?.find((r) => r.key === crane);
  assert.equal(after?.name, "Crane on site");
  assert.equal(after?.icon_key, "vendor");
  assert.notEqual(after?.retired_at, null);
  assert.deepEqual(
    renamed.body.reasons?.map((r) => r.icon_key),
    [null, null, null, null, null, "vendor", null],
  );

  // A phone pulls the picked icon with the list.
  const phone = await s.h.device(s.id("Dana"), "dana-phone");
  await phone.engine.syncUntilDrained();
  const pulled = phone.store
    .records("site_hold_reasons")
    .find((r) => r.site_id === s.site.id);
  const reasons = pulled?.data.reasons as Record<string, unknown>[] | undefined;
  assert.equal(reasons?.find((r) => r.key === crane)?.icon_key, "vendor");
});

test("putting on hold stops every running timer, counts hold time apart, and resuming goes back to the status it left with every timer still stopped until each person starts their own", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  const time = (who: string, body: unknown) =>
    s.call(who, "POST", `/api/work-orders/${wo}/time`, body);

  assert.equal((await time("Dana", { kind: "start" })).status, 201);
  assert.equal((await time("Marco", { kind: "start" })).status, 201);
  const twice = await time("Dana", { kind: "start" });
  assert.equal(twice.body.error, "work_order_timer_running");
  // Each assigned person logs their own: not someone who isn't assigned.
  const ahmed = await time("Ahmed", { kind: "start" });
  assert.equal(ahmed.status, 403);
  assert.equal(ahmed.body.error, "work_order_not_assigned");
  assert.equal((await time("Viewer", { kind: "start" })).status, 403);

  // Only assignees and Supervisors put assigned work on hold.
  const notYours = await s.call(
    "Ahmed",
    "POST",
    `/api/work-orders/${wo}/hold`,
    {
      from: "in_progress",
      reason_key: "parts",
    },
  );
  assert.equal(notYours.body.error, "work_order_not_assigned");
  const viewer = await s.call("Viewer", "POST", `/api/work-orders/${wo}/hold`, {
    from: "in_progress",
    reason_key: "parts",
  });
  assert.equal(viewer.status, 403);

  const held = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
    from: "in_progress",
    reason_key: "parts",
    note: "  Filter on back order  ",
  });
  assert.equal(held.status, 200);
  assert.equal(held.body.work_order?.status, "on_hold");
  const hold = held.body.holds?.[0];
  assert.equal(hold?.from_status, "in_progress");
  assert.equal(hold?.note, "Filter on back order");
  assert.equal(hold?.held_by_name, "Dana Reyes");
  assert.equal(hold?.created_by, s.id("Dana"));
  const stops = (held.body.time ?? []).filter((e) => e.kind === "stop");
  assert.deepEqual(
    stops.map((e) => [e.person_id, e.hold_id, e.created_by]).sort(),
    [
      [s.id("Dana"), hold?.id, s.id("Dana")],
      [s.id("Marco"), hold?.id, s.id("Dana")],
    ].sort(),
  );
  assert.deepEqual(
    stops.map((e) => e.stop_reason),
    ["hold", "hold"],
  );
  const sheet = s.sheet(held.body);
  for (const p of sheet.people) {
    assert.equal(p.running, null);
    assert.equal(p.stopped?.hold_id, hold?.id);
  }
  assert.equal(sheet.hold_count, 1);
  const event = held.body.events?.at(-1);
  assert.equal(event?.kind, "held");
  assert.equal(event?.reason, "Waiting for parts");

  // Online, no timer starts while on hold; time added by hand is kept.
  const onHold = await time("Marco", { kind: "start" });
  assert.equal(onHold.body.error, "work_order_on_hold");
  const added = await time("Marco", {
    kind: "manual",
    started_at: new Date(Date.now() - 3_600_000).toISOString(),
    ended_at: new Date(Date.now() - 1_800_000).toISOString(),
  });
  assert.equal(added.status, 201);

  // Resuming: back to In progress; no timer starts, Marco's included.
  const stale = await s.call("Marco", "POST", `/api/work-orders/${wo}/resume`, {
    hold_id: randomUUID(),
  });
  assert.equal(stale.body.error, "work_order_hold_changed");
  const resumed = await s.call(
    "Marco",
    "POST",
    `/api/work-orders/${wo}/resume`,
    {
      hold_id: hold?.id,
    },
  );
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.work_order?.status, "in_progress");
  const ended = resumed.body.holds?.[0];
  assert.equal(ended?.end_kind, "resumed");
  assert.equal(ended?.ended_by_name, "Marco Velez");
  const after = s.sheet(resumed.body);
  for (const p of after.people)
    assert.equal(p.running, null, `${p.person_id} starts their own`);
  assert.equal(
    (resumed.body.time ?? []).filter((e) => e.kind === "start").length,
    2,
    "no start written by the resume",
  );
  assert.equal((await time("Marco", { kind: "start" })).status, 201);
  assert.equal(resumed.body.events?.at(-1)?.kind, "resumed");

  // Its Undo is gone once it's resumed.
  const undo = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/undo-hold`,
    {
      hold_id: hold?.id,
    },
  );
  assert.equal(undo.body.error, "work_order_hold_changed");

  // Cancelling while on hold ends the hold.
  const again = await s.call("Marco", "POST", `/api/work-orders/${wo}/hold`, {
    from: "in_progress",
    reason_key: "approval",
  });
  assert.equal(again.status, 200);
  const cancelled = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${wo}/cancel`,
    {
      from: "on_hold",
      reason: "Unit replaced",
    },
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.holds?.at(-1)?.end_kind, "cancelled");
  const locked = await time("Dana", { kind: "start" });
  assert.equal(locked.body.error, "work_order_locked");
});

test("Undo after putting on hold restores every stopped timer with no gap, only for its maker, within the Undo time, and only if nothing changed since", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.call("Dana", "POST", `/api/work-orders/${wo}/time`, {
    kind: "start",
  });
  await s.call("Marco", "POST", `/api/work-orders/${wo}/time`, {
    kind: "start",
  });
  const hold = async () => {
    const held = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
      from: "in_progress",
      reason_key: "machine_access",
    });
    assert.equal(held.status, 200);
    return held.body.holds?.at(-1)?.id as string;
  };
  const undo = (who: string, hold_id: string) =>
    s.call(who, "POST", `/api/work-orders/${wo}/undo-hold`, { hold_id });

  const first = await hold();
  assert.equal(
    (await undo("Marco", first)).body.error,
    "work_order_hold_not_yours",
  );
  const undone = await undo("Dana", first);
  assert.equal(undone.status, 200);
  assert.equal(undone.body.work_order?.status, "in_progress");
  assert.equal(undone.body.holds?.[0]?.end_kind, "undone");
  const sheet = s.sheet(undone.body);
  assert.equal(sheet.hold_count, 0);
  for (const p of sheet.people) {
    assert.notEqual(p.running, null, "running again, from its first start");
    assert.equal(p.intervals.length, 1, "no gap");
  }
  assert.deepEqual(
    undone.body.events?.slice(-2).map((e) => e.kind),
    ["held", "hold_undone"],
  );

  // A timer touched since: Undo is refused; Resume is the way back.
  const second = await hold();
  await s.call("Marco", "POST", `/api/work-orders/${wo}/time`, {
    kind: "manual",
    started_at: new Date(Date.now() - 600_000).toISOString(),
    ended_at: new Date(Date.now() - 300_000).toISOString(),
  });
  assert.equal(
    (await undo("Dana", second)).status,
    200,
    "time added by hand touches no timer",
  );
  const third = await hold();
  await s.call("Planner", "PATCH", `/api/work-orders/${wo}`, {
    description: "Bring the long ladder",
  });
  assert.equal(
    (await undo("Dana", third)).body.error,
    "work_order_changed_since_hold",
  );
  await s.call("Dana", "POST", `/api/work-orders/${wo}/resume`, {
    hold_id: third,
  });
  const fourth = await hold();
  s.pastUndo();
  assert.equal(
    (await undo("Dana", fourth)).body.error,
    "work_order_undo_too_late",
  );

  // The trail keeps both entries.
  const trail = await s.call(
    "Admin",
    "GET",
    `/api/sites/${s.site.id}/audit?table=work_order&record=${wo}`,
  );
  const actions = (
    (trail.body as unknown as { entries?: Array<{ action: string }> })
      .entries ?? []
  ).map((e) => e.action);
  assert.ok(actions.includes("Put on hold"), actions.join(", "));
  assert.ok(actions.includes("Hold undone"), actions.join(", "));
});

test("putting Approved or Planned work on hold is a Planner's, as moving it forward is", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const made = await s.call(
    "Planner",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    {
      asset_id: null,
      location_id: (
        await s.h.pool.query("SELECT id FROM location WHERE site_id = $1", [
          s.site.id,
        ])
      ).rows[0]?.id,
      title: "Order a spare filter",
      work_type: "improvement",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "low",
    },
  );
  const wo = made.body.work_order?.id as string;
  const tech = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
    from: "approved",
    reason_key: "approval",
  });
  assert.equal(tech.status, 403);
  const planner = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${wo}/hold`,
    {
      from: "approved",
      reason_key: "approval",
    },
  );
  assert.equal(planner.status, 200);
  const back = await s.call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
    from: "on_hold",
  });
  assert.equal(back.status, 409, "on hold is not a step");
  const resumed = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${wo}/resume`,
    {
      hold_id: planner.body.holds?.[0]?.id,
    },
  );
  assert.equal(resumed.body.work_order?.status, "approved");
  assert.equal(
    resumed.body.time?.length ?? 0,
    0,
    "no timer on work not started",
  );
});

test("a timer stop keeps why it stopped: by the person, or switching work orders; the trail says which (#161)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  const time = (body: unknown) =>
    s.call("Dana", "POST", `/api/work-orders/${wo}/time`, body);

  assert.equal((await time({ kind: "start" })).status, 201);
  const own = await time({ kind: "stop" });
  assert.equal(own.status, 201);
  assert.equal((await time({ kind: "start" })).status, 201);
  const switched = await time({ kind: "stop", reason: "switched" });
  assert.equal(switched.status, 201);
  for (const reason of ["hold", "completed"])
    assert.equal((await time({ kind: "stop", reason })).status, 400, reason);

  const rows = await s.h.pool.query(
    `SELECT stop_reason FROM work_order_time
     WHERE work_order_id = $1 AND kind = 'stop' ORDER BY ended_at, created_at`,
    [wo],
  );
  assert.deepEqual(
    rows.rows.map((r) => r.stop_reason),
    ["stopped_by_me", "switched"],
  );
  const detail = await s.call("Dana", "GET", `/api/work-orders/${wo}`);
  assert.deepEqual(
    s.sheet(detail.body).people[0]?.intervals.map((i) => i.stop_reason),
    ["stopped_by_me", "switched"],
  );

  const trail = await s.call(
    "Admin",
    "GET",
    `/api/sites/${s.site.id}/audit?table=work_order&record=${wo}`,
  );
  const actions = (
    (trail.body as unknown as { entries?: Array<{ action: string }> })
      .entries ?? []
  ).map((e) => e.action);
  assert.ok(actions.includes("Timer stopped"), actions.join(", "));
  assert.ok(
    actions.includes("Timer paused for another work order"),
    actions.join(", "),
  );
  // A timer row is work_order_time but shows its work order's code, so it
  // says whose code that is: the web draws it as the tag ID chip (#647).
  const timers = (
    (
      trail.body as unknown as {
        entries?: Array<{
          table: string;
          code: string | null;
          codeTable?: string;
        }>;
      }
    ).entries ?? []
  ).filter((e) => e.table === "work_order_time");
  assert.ok(timers.length > 0, "no timer entries on the trail");
  for (const e of timers) {
    assert.match(e.code ?? "", /^WO-/);
    assert.equal(e.codeTable, "work_order");
  }
});

test("Complete stops every running timer, as the person completing, with reason completed; nothing more on a repeat, a Close or work with no timer (#383)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(s.h.pool, s.site.id);
  const wo = await s.inProgress();
  const time = (who: string, body: unknown) =>
    s.call(who, "POST", `/api/work-orders/${wo}/time`, body);
  const stops = async () =>
    (
      await s.h.pool.query<{
        person_id: string;
        ended_at: Date;
        stop_reason: string;
        hold_id: string | null;
        created_by: string;
      }>(
        `SELECT person_id, ended_at, stop_reason, hold_id, created_by
         FROM work_order_time WHERE work_order_id = $1 AND kind = 'stop'
         ORDER BY ended_at, person_id`,
        [wo],
      )
    ).rows;

  assert.equal((await time("Dana", { kind: "start" })).status, 201);
  assert.equal((await time("Marco", { kind: "start" })).status, 201);
  const before = Date.now();
  const done = await s.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
    from: "in_progress",
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "complete");
  const stopped = await stops();
  assert.deepEqual(
    stopped.map((r) => [r.person_id, r.stop_reason, r.hold_id, r.created_by]),
    [
      [s.id("Dana"), "completed", null, s.id("Dana")],
      [s.id("Marco"), "completed", null, s.id("Dana")],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
  for (const r of stopped)
    assert.ok(
      r.ended_at.getTime() >= before - 1000 &&
        r.ended_at.getTime() <= Date.now(),
    );
  const sheet = s.sheet(done.body);
  for (const p of sheet.people) {
    assert.equal(p.running, null);
    assert.equal(p.stopped, null, "not a hold's stop");
    assert.equal(p.intervals.at(-1)?.stop_reason, "completed");
  }

  // The trail says it in words, on the work order's Activity, by Dana.
  const trail = await s.call(
    "Admin",
    "GET",
    `/api/sites/${s.site.id}/audit?table=work_order&record=${wo}`,
  );
  const entries = (
    (
      trail.body as unknown as {
        entries?: Array<{
          table: string;
          action: string;
          actorName: string;
          fields: Array<{ name: string; after: string | null }>;
        }>;
      }
    ).entries ?? []
  ).filter((e) => e.action === "Timer stopped by Complete");
  assert.equal(entries.length, 2);
  for (const e of entries) {
    assert.equal(e.actorName, "Dana Reyes");
    const field = (name: string) =>
      e.fields.find((f) => f.name === name)?.after;
    assert.equal(field("Why it stopped"), "Completed");
    assert.equal(field("Entry"), "Timer stopped");
  }
  assert.deepEqual(
    entries
      .map((e) => e.fields.find((f) => f.name === "Whose time")?.after)
      .sort(),
    ["Dana Reyes", "Marco Velez"],
  );

  // A repeat is refused and stops nothing more; so does a Close.
  const again = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/complete`,
    {
      from: "in_progress",
    },
  );
  assert.equal(again.body.error, "work_order_status_changed");
  assert.equal((await stops()).length, 2);

  // Back to In progress: only a timer started since stops at the next Complete.
  const back = await s.call(
    "Supervisor",
    "POST",
    `/api/work-orders/${wo}/back`,
    {
      from: "complete",
      reason: "Filter seated wrong",
    },
  );
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal((await time("Marco", { kind: "start" })).status, 201);
  const second = await s.call(
    "Marco",
    "POST",
    `/api/work-orders/${wo}/complete`,
    { from: "in_progress" },
  );
  assert.equal(second.status, 200);
  const third = (await stops()).slice(2);
  assert.deepEqual(
    third.map((r) => [r.person_id, r.created_by]),
    [[s.id("Marco"), s.id("Marco")]],
  );
  // A start after Complete is normal (WO rule 18): it runs until Close.
  assert.equal((await time("Dana", { kind: "start" })).status, 201);
  const closed = await s.call(
    "Supervisor",
    "POST",
    `/api/work-orders/${wo}/close`,
    { from: "complete" },
  );
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal((await stops()).length, 3, "Close stops nothing");

  // Work with no running timer: Complete writes no time.
  const quiet = await s.inProgress();
  const quietDone = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${quiet}/complete`,
    { from: "in_progress" },
  );
  assert.equal(quietDone.status, 200);
  assert.deepEqual(quietDone.body.time, []);
});

test("an unmet permit or lockout check still holds back Start after a hold and resume (#158, #159)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const made = await s.call(
    "Planner",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    {
      asset_id: null,
      location_id: (
        await s.h.pool.query("SELECT id FROM location WHERE site_id = $1", [
          s.site.id,
        ])
      ).rows[0]?.id,
      title: "Isolate main breaker panel",
      work_type: "safety",
      sub_type_id: null,
      description: null,
      estimated_hours: 1,
      urgency: "high",
    },
  );
  const wo = made.body.work_order?.id as string;
  assert.equal(
    (
      await s.call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
        from: "approved",
      })
    ).status,
    200,
  );
  await readyToSchedule(s.h.pool, s.id("Planner"), wo);
  assert.equal(
    (
      await s.call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
        from: "planned",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await s.call(
        "Planner",
        "PUT",
        `/api/work-orders/${wo}/readiness/permit_or_lockout`,
        { applies: true },
      )
    ).status,
    200,
  );
  const held = await s.call("Dana", "POST", `/api/work-orders/${wo}/hold`, {
    from: "scheduled",
    reason_key: "machine_access",
  });
  assert.equal(held.status, 200);
  assert.equal(held.body.work_order?.status, "on_hold");

  assert.equal(await hasWorkOrderStarted(s.h.pool, wo), false);

  const resumed = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/resume`,
    { hold_id: held.body.holds?.[0]?.id },
  );
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.work_order?.status, "scheduled");
  assert.equal(await hasWorkOrderStarted(s.h.pool, wo), false);

  const blocked = await s.call("Dana", "POST", `/api/work-orders/${wo}/start`, {
    from: "scheduled",
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "work_order_permit_not_met");

  assert.equal(
    (
      await s.call(
        "Dana",
        "POST",
        `/api/work-orders/${wo}/readiness/permit_or_lockout/mark`,
        { met: true, note: "Lock applied" },
      )
    ).status,
    200,
  );
  const started = await s.call("Dana", "POST", `/api/work-orders/${wo}/start`, {
    from: "scheduled",
  });
  assert.equal(started.status, 200);
  assert.equal(started.body.work_order?.status, "in_progress");
  assert.equal(await hasWorkOrderStarted(s.h.pool, wo), true);
  const laterHold = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/hold`,
    {
      from: "in_progress",
      reason_key: "machine_access",
    },
  );
  assert.equal(laterHold.body.work_order?.status, "on_hold");
  assert.equal(await hasWorkOrderStarted(s.h.pool, wo), true);
  await s.call("Dana", "POST", `/api/work-orders/${wo}/resume`, {
    hold_id: laterHold.body.holds?.at(-1)?.id,
  });
  const movedBack = await s.call(
    "Supervisor",
    "POST",
    `/api/work-orders/${wo}/back`,
    { from: "in_progress", reason: "Waiting for the line to stop" },
  );
  assert.equal(movedBack.body.work_order?.status, "scheduled");
  assert.equal(await hasWorkOrderStarted(s.h.pool, wo), true);
});
