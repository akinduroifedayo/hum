import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  Role,
  ScheduleSetup,
  SiteCrew,
  SiteShift,
  WorkOrder,
} from "@hum/session";
import type { Json } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Crews, shifts, assignment and scheduling (#157): Sites rule 10, WO rules
// 7, 8, 18 and 19, story 43. Sample: Northfield Foods, Dallas Plant 02.

type Answer = Partial<ScheduleSetup & SiteShift & SiteCrew> & {
  error?: string;
  field?: string;
  problem?: string;
  work_order: WorkOrder;
  work_orders: WorkOrder[];
  entries?: Array<{
    action: string;
    kind: string;
    fields: Array<{
      name: string;
      before: string | null;
      after: string | null;
    }>;
  }>;
};

const ROLES: Role[] = [
  "Admin",
  "Planner",
  "Supervisor",
  "Technician",
  "Team lead",
  "Viewer",
  "Manager",
];

const DAY_SHIFT = {
  name: "Day shift",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  effective_on: "2026-11-30",
};
const NIGHT_SHIFT = {
  name: "Night shift",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "cycle",
  cycle_pattern: [true, true, true, true, false, false, false, false],
  effective_on: "2026-12-01",
};

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const people = new Map<Role, string>();
  const names: Record<Role, string> = {
    Admin: "Ana Admin",
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Technician: "Dana Reyes",
    "Team lead": "Marco Velez",
    Viewer: "Vic Viewer",
    Requester: "",
    Storekeeper: "",
    Manager: "Mia Manager",
  };
  for (const role of ROLES) people.set(role, await h.person(names[role]));
  const ahmed = await h.person("Ahmed Siddiqui");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const other = await h.createSite("Memphis Plant 01", [], ["Viewer"]);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: ahmed,
      roles: ["Technician"],
    });
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: people.get("Admin"),
      roles: ["Admin"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
    return { line, motor };
  });
  const tokens = new Map<Role, string>();
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  const call = async (
    role: Role,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(role) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };
  const createOrder = async () =>
    (
      await call("Planner", "POST", `/api/sites/${site.id}/work-orders`, {
        asset_id: made.motor.id,
        location_id: null,
        title: "Replace bearing on M-304",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2.5,
        urgency: "normal",
      })
    ).body.work_order;
  const shifts = async () => {
    const day = await call(
      "Admin",
      "POST",
      `/api/sites/${site.id}/shifts`,
      DAY_SHIFT,
    );
    const night = await call(
      "Admin",
      "POST",
      `/api/sites/${site.id}/shifts`,
      NIGHT_SHIFT,
    );
    return { day: day.body as SiteShift, night: night.body as SiteShift };
  };
  const trail = async (query: string) =>
    (await call("Admin", "GET", `/api/sites/${site.id}/audit?${query}`)).body
      .entries ?? [];
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  return {
    h,
    people,
    ahmed,
    site,
    other,
    ...made,
    call,
    createOrder,
    shifts,
    trail,
    pastUndo,
  };
}

test("an Admin sets up a site's shifts, rotating ones too, and crews; every reader sees them and a Planner, Supervisor, Manager or Admin changes them", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dana = s.people.get("Technician") as string;
  const marco = s.people.get("Team lead") as string;

  const { day, night } = await s.shifts();
  assert.equal(day.rotation_kind, "weekly");
  assert.deepEqual(day.days_of_week, [1, 2, 3, 4, 5]);
  assert.equal(night.end_time, "06:00");
  assert.deepEqual(night.cycle_pattern, NIGHT_SHIFT.cycle_pattern);
  assert.equal(night.days_of_week, null);

  const crew = await s.call("Admin", "POST", `/api/sites/${s.site.id}/crews`, {
    name: "Crew A",
    shift_id: day.id,
    member_ids: [dana, marco],
  });
  assert.equal(crew.status, 201);
  assert.deepEqual(crew.body.member_ids, [dana, marco]);

  for (const role of [
    "Planner",
    "Supervisor",
    "Technician",
    "Viewer",
  ] as const) {
    const read = await s.call(
      role,
      "GET",
      `/api/sites/${s.site.id}/schedule-setup`,
    );
    assert.equal(read.status, 200, role);
    assert.equal(read.body.time_zone, "Europe/Berlin");
    assert.deepEqual(
      read.body.shifts?.map((x) => x.name),
      ["Day shift", "Night shift"],
    );
    assert.equal(read.body.crews?.[0]?.name, "Crew A");
    assert.ok(read.body.people?.some((p) => p.name === "Dana Reyes"));
    assert.ok(
      !JSON.stringify(read.body.people).includes("@"),
      "people carry no email",
    );
  }

  // Planner, Supervisor, Manager and Admin set them up; everyone else reads.
  const crewId = crew.body.id as string;
  for (const role of ["Technician", "Team lead", "Viewer"] as const) {
    const shift = await s.call(role, "POST", `/api/sites/${s.site.id}/shifts`, {
      ...DAY_SHIFT,
      name: `${role} shift`,
    });
    assert.equal(shift.status, 403, role);
    const crewEdit = await s.call(
      role,
      "PATCH",
      `/api/sites/${s.site.id}/crews/${crewId}`,
      { version: 1, name: "Taken over" },
    );
    assert.equal(crewEdit.status, 403, role);
  }
  let version = crew.body.version as number;
  for (const role of ["Planner", "Supervisor", "Manager"] as const) {
    const shift = await s.call(role, "POST", `/api/sites/${s.site.id}/shifts`, {
      ...DAY_SHIFT,
      name: `${role} shift`,
    });
    assert.equal(shift.status, 201, role);
    const archived = await s.call(
      role,
      "PATCH",
      `/api/sites/${s.site.id}/shifts/${shift.body.id}`,
      { version: shift.body.version, archived: true },
    );
    assert.equal(archived.status, 200, role);
    const renamed = await s.call(
      role,
      "PATCH",
      `/api/sites/${s.site.id}/crews/${crewId}`,
      { version, name: `Crew A (${role})` },
    );
    assert.equal(renamed.status, 200, role);
    version = renamed.body.version as number;
  }
  const back = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.site.id}/crews/${crewId}`,
    { version, name: "Crew A" },
  );
  assert.equal(back.status, 200);

  const theirs = await s.call(
    "Admin",
    "POST",
    `/api/sites/${s.other.id}/shifts`,
    DAY_SHIFT,
  );
  assert.equal(
    theirs.status,
    201,
    "another site keeps its own shift of the same name",
  );
  const crossed = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.site.id}/shifts/${theirs.body.id}`,
    { version: 1, name: "Taken over" },
  );
  assert.equal(crossed.status, 404);
  const outsider = await s.call(
    "Planner",
    "GET",
    `/api/sites/${s.other.id}/schedule-setup`,
  );
  assert.equal(outsider.status, 404);

  const twice = await s.call(
    "Admin",
    "POST",
    `/api/sites/${s.site.id}/shifts`,
    {
      ...DAY_SHIFT,
      name: " day shift ",
    },
  );
  assert.deepEqual([twice.status, twice.body.error], [409, "name_taken"]);
  const sameTime = await s.call(
    "Admin",
    "POST",
    `/api/sites/${s.site.id}/shifts`,
    {
      ...DAY_SHIFT,
      name: "Odd",
      end_time: "06:00",
    },
  );
  assert.deepEqual(
    [sameTime.status, sameTime.body.field, sameTime.body.problem],
    [400, "end_time", "same_time"],
  );
  const viewerCrew = await s.call(
    "Admin",
    "POST",
    `/api/sites/${s.site.id}/crews`,
    {
      name: "Crew V",
      member_ids: [s.people.get("Viewer")],
    },
  );
  assert.deepEqual(
    [viewerCrew.status, viewerCrew.body.error],
    [400, "site_crew_member_invalid"],
  );

  const archived = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.site.id}/shifts/${night.id}`,
    { version: night.version, archived: true },
  );
  assert.equal(archived.status, 200);
  assert.ok(archived.body.archived_at);
  const stale = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.site.id}/shifts/${night.id}`,
    { version: night.version, archived: false },
  );
  assert.deepEqual([stale.status, stale.body.error], [409, "version_changed"]);
  const restored = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.site.id}/shifts/${night.id}`,
    {
      version: archived.body.version,
      archived: false,
      cycle_pattern: [true, true, false, false],
    },
  );
  assert.equal(restored.body.archived_at, null);
  assert.deepEqual(restored.body.cycle_pattern, [true, true, false, false]);

  const settings = await s.trail("kind=Settings");
  const actions = settings.map((e) => e.action);
  for (const action of [
    "Shift added",
    "Crew added",
    "Shift archived",
    "Shift restored",
  ])
    assert.ok(actions.includes(action), action);
  const restoreEntry = settings.find((e) => e.action === "Shift restored");
  assert.deepEqual(
    restoreEntry?.fields.find((f) => f.name === "Cycle"),
    { name: "Cycle", before: "4 on / 4 off", after: "2 on / 2 off" },
  );
  const crewEntry = settings.find((e) => e.action === "Crew added");
  assert.ok(
    crewEntry?.fields.some(
      (f) => f.name === "Members" && f.after === "Dana Reyes, Marco Velez",
    ),
  );
  assert.ok(
    crewEntry?.fields.some(
      (f) => f.name === "Default shift" && f.after === "Day shift",
    ),
  );
});

test("those who edit crews designate and clear a crew's leads; nobody else does, and only an eligible member is taken", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dana = s.people.get("Technician") as string;
  const marco = s.people.get("Team lead") as string;
  const crews = `/api/sites/${s.site.id}/crews`;
  const made = await s.call("Admin", "POST", crews, {
    name: "Crew A",
    member_ids: [dana, marco],
  });
  assert.deepEqual(made.body.lead_ids, [], "nobody leads until designated");
  let version = made.body.version as number;
  const patch = (role: Role, body: Record<string, unknown>) =>
    s.call(role, "PATCH", `${crews}/${made.body.id}`, { version, ...body });
  const saved = async (role: Role, body: Record<string, unknown>) => {
    const answer = await patch(role, body);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    version = answer.body.version as number;
    return answer.body.lead_ids;
  };

  for (const role of ["Planner", "Supervisor", "Manager", "Admin"] as const) {
    assert.deepEqual(await saved(role, { lead_ids: [marco] }), [marco], role);
    assert.deepEqual(await saved(role, { lead_ids: [] }), [], role);
  }
  await saved("Planner", { lead_ids: [marco.toUpperCase()] });
  for (const role of ["Team lead", "Technician", "Viewer"] as const)
    for (const lead_ids of [[], [marco]]) {
      const answer = await patch(role, { lead_ids });
      assert.deepEqual(
        [answer.status, answer.body.error],
        [403, "role_refused"],
        role,
      );
    }
  const setup = await s.call(
    "Viewer",
    "GET",
    `/api/sites/${s.site.id}/schedule-setup`,
  );
  assert.deepEqual(setup.body.crews?.[0]?.lead_ids, [marco]);

  const refusal = async (lead_ids: unknown) => {
    const { status, body } = await patch("Admin", { lead_ids });
    return [status, body.error, body.field];
  };
  assert.deepEqual(await refusal([dana]), [
    400,
    "site_crew_lead_invalid",
    undefined,
  ]);
  assert.deepEqual(await refusal([marco, marco]), [400, "invalid", "lead_ids"]);
  for (const bad of [null, marco, ["x"]])
    assert.deepEqual(await refusal(bad), [400, "bad_request", undefined]);
  const elsewhere = await s.call(
    "Admin",
    "PATCH",
    `/api/sites/${s.other.id}/crews/${made.body.id}`,
    { version, lead_ids: [] },
  );
  assert.equal(elsewhere.status, 404);

  assert.deepEqual(await saved("Planner", { name: "Crew B" }), [marco]);
  assert.deepEqual(await saved("Planner", { member_ids: [dana] }), []);
  const stale = await s.call("Planner", "PATCH", `${crews}/${made.body.id}`, {
    version: version - 1,
    lead_ids: [],
  });
  assert.deepEqual([stale.status, stale.body.error], [409, "version_changed"]);

  const fields = (await s.trail("kind=Settings")).flatMap((e) => e.fields);
  assert.ok(
    fields.some((f) => f.name === "Crew leads" && f.after === "Marco Velez"),
  );

  const both = await s.call("Planner", "POST", crews, {
    name: "Crew C",
    member_ids: [marco],
    lead_ids: [marco],
  });
  assert.deepEqual([both.status, both.body.lead_ids], [201, [marco]]);
});

test("a Planner assigns a lead, others and a crew and schedules a day and shift; Hum refuses an off-shift day and words it all in Activity", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dana = s.people.get("Technician") as string;
  const marco = s.people.get("Team lead") as string;
  const { day, night } = await s.shifts();
  const crew = (
    await s.call("Admin", "POST", `/api/sites/${s.site.id}/crews`, {
      name: "Crew A",
      member_ids: [s.ahmed],
    })
  ).body as SiteCrew;
  const order = await s.createOrder();
  const plan = (role: Role, body: Record<string, unknown>) =>
    s.call(role, "PATCH", `/api/work-orders/${order.id}`, body);

  for (const role of ["Supervisor", "Technician", "Admin"] as const)
    assert.equal((await plan(role, { lead_id: dana })).status, 403, role);

  const assigned = await plan("Planner", {
    lead_id: dana,
    assignee_ids: [marco],
    crew_id: crew.id,
  });
  assert.equal(assigned.status, 200);
  assert.equal(assigned.body.work_order.lead_id, dana);
  assert.deepEqual(assigned.body.work_order.assignee_ids, [marco]);

  const twice = await plan("Planner", { assignee_ids: [dana] });
  assert.deepEqual(
    [twice.status, twice.body.error],
    [409, "work_order_lead_twice"],
  );
  const viewerLead = await plan("Planner", { lead_id: s.people.get("Viewer") });
  assert.deepEqual(viewerLead.body.error, "work_order_person_invalid");

  const half = await plan("Planner", { scheduled_day: "2026-12-03" });
  assert.deepEqual(
    [half.status, half.body.error],
    [409, "work_order_schedule_incomplete"],
  );
  // Sun 6 Dec is off for both: Mon–Fri, and day 6 of a 4 on / 4 off from Tue 1 Dec.
  for (const shift of [day, night]) {
    const off = await plan("Planner", {
      scheduled_day: "2026-12-06",
      scheduled_shift_id: shift.id,
    });
    assert.deepEqual(
      [off.status, off.body.error],
      [409, "work_order_shift_off"],
    );
  }
  const scheduled = await plan("Planner", {
    scheduled_day: "2026-12-03",
    scheduled_shift_id: day.id,
  });
  assert.equal(scheduled.body.work_order.scheduled_day, "2026-12-03");
  assert.equal(scheduled.body.work_order.scheduled_start_time, null);
  const timed = await plan("Planner", { scheduled_start_time: "07:30" });
  assert.equal(timed.body.work_order.scheduled_start_time, "07:30");

  const list = await s.call(
    "Technician",
    "GET",
    `/api/sites/${s.site.id}/work-orders`,
  );
  assert.equal(list.body.work_orders[0]?.scheduled_shift_id, day.id);

  const activity = await s.trail(`table=work_order&record=${order.id}`);
  const lead = activity.find((e) => e.action === "Lead and others set");
  assert.deepEqual(
    lead?.fields.map((f) => [f.name, f.before, f.after]).sort(),
    [
      ["Crew", null, "Crew A"],
      ["Lead", null, "Dana Reyes"],
      ["Other technicians", "None", "Marco Velez"],
    ],
  );
  const set = activity.find(
    (e) =>
      e.action === "Day and shift set" &&
      e.fields.some((f) => f.name === "Day"),
  );
  assert.ok(
    set?.fields.some((f) => f.name === "Day" && f.after === "Thu 3 Dec 2026"),
  );
  assert.ok(
    set?.fields.some((f) => f.name === "Shift" && f.after === "Day shift"),
  );
  assert.ok(
    activity.some((e) =>
      e.fields.some((f) => f.name === "Start time" && f.after === "07:30"),
    ),
  );
});

test("Back to Planned takes the work order off its day and shift; once assigned only its people and a Supervisor start and complete it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dana = s.people.get("Technician") as string;
  const { day } = await s.shifts();
  const order = await s.createOrder();
  const move = (role: Role, kind: string, body: Record<string, unknown>) =>
    s.call(role, "POST", `/api/work-orders/${order.id}/${kind}`, body);

  await move("Planner", "plan", { from: "approved" });
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    scheduled_day: "2026-12-03",
    scheduled_shift_id: day.id,
    scheduled_start_time: "07:30",
  });
  await move("Planner", "schedule", { from: "planned" });
  const back = await move("Planner", "back", {
    from: "scheduled",
    reason: "Bearing not in stock",
  });
  assert.equal(back.body.work_order.status, "planned");
  assert.equal(back.body.work_order.scheduled_day, null);
  assert.equal(back.body.work_order.scheduled_shift_id, null);
  assert.equal(back.body.work_order.scheduled_start_time, null);

  // Scheduled needs a day and shift again (WO rule 7).
  const bare = await move("Planner", "schedule", { from: "planned" });
  assert.deepEqual(
    [bare.status, bare.body.error],
    [409, "work_order_needs_schedule"],
  );
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    scheduled_day: "2026-12-04",
    scheduled_shift_id: day.id,
  });
  // Unassigned: any role that starts work may (role table until WO rule 8 narrows it).
  await move("Planner", "schedule", { from: "planned" });
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    lead_id: dana,
  });
  const marco = await move("Team lead", "start", { from: "scheduled" });
  assert.deepEqual(
    [marco.status, marco.body.error],
    [403, "work_order_not_assigned"],
  );
  const started = await move("Technician", "start", { from: "scheduled" });
  assert.equal(started.body.work_order.status, "in_progress");
  const planner = await move("Planner", "complete", { from: "in_progress" });
  assert.equal(planner.body.error, "work_order_not_assigned");
  const supervisor = await move("Supervisor", "complete", {
    from: "in_progress",
  });
  assert.equal(supervisor.body.work_order.status, "complete");
});

test("a Planner's phone assigns and schedules with no signal; two Planners' days clash by field, a locked work order sends it to review, and an off-shift day comes back refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const planner = s.people.get("Planner") as string;
  const dana = s.people.get("Technician") as string;
  const marco = s.people.get("Team lead") as string;
  const { day, night } = await s.shifts();
  const crew = (
    await s.call("Admin", "POST", `/api/sites/${s.site.id}/crews`, {
      name: "Crew A",
      shift_id: day.id,
      member_ids: [dana],
    })
  ).body as SiteCrew;
  const order = await s.createOrder();

  const phone = await s.h.device(planner, "priya-phone");
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    phone.store
      .records("site_shift")
      .map((r) => r.data.name)
      .sort(),
    ["Day shift", "Night shift"],
  );
  assert.equal(phone.store.records("site_crew")[0]?.data.name, "Crew A");
  const members = phone.store.records("site_member");
  const danaRow = members.find((m) => m.data.person_id === dana);
  assert.equal(danaRow?.data.person_name, "Dana Reyes");
  assert.equal(danaRow?.data.active, true);
  assert.ok(!JSON.stringify(members.map((m) => m.data)).includes("@"));

  // No signal: the change waits in the outbox and shows on the phone at once.
  const fields: Record<string, Json> = {
    lead_id: dana,
    assignee_ids: [marco],
    crew_id: crew.id,
    scheduled_day: "2026-12-04",
    scheduled_shift_id: day.id,
  };
  phone.store.update("work_order", order.id, fields);
  assert.equal(
    phone.store.recordSyncState("work_order", order.id),
    "saved_on_device",
  );
  assert.deepEqual(
    phone.store.record("work_order", order.id)?.data.assignee_ids,
    [marco],
  );
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.recordSyncState("work_order", order.id), "synced");
  const server = await s.h.pool.query(
    "SELECT lead_id, assignee_ids, scheduled_day::text AS day FROM work_order WHERE id = $1",
    [order.id],
  );
  assert.deepEqual(server.rows[0], {
    lead_id: dana,
    assignee_ids: [marco],
    day: "2026-12-04",
  });

  // Two Planners move the same day: the later one clashes (WO rule 19).
  const tablet = await s.h.device(planner, "priya-tablet");
  await tablet.engine.syncUntilDrained();
  phone.store.update("work_order", order.id, { scheduled_day: "2026-12-03" });
  tablet.store.update("work_order", order.id, {
    scheduled_day: "2026-12-02",
    assignee_ids: [marco, s.ahmed],
  });
  await phone.engine.syncUntilDrained();
  await tablet.engine.syncUntilDrained();
  assert.equal(
    tablet.store.recordSyncState("work_order", order.id),
    "needs_review",
  );
  const clash = tablet.store
    .records("sync_conflict")
    .find(
      (c) => c.data.record_id === order.id && c.data.field === "scheduled_day",
    );
  assert.ok(clash, "a clash on the day, by field");
  assert.equal(clash.data.client_value, "2026-12-02");
  assert.deepEqual(
    tablet.store.record("work_order", order.id)?.data.assignee_ids,
    [marco, s.ahmed],
    "the field nobody else changed applied",
  );
  const seen =
    tablet.store.record("work_order", order.id)?.field_versions.scheduled_day ??
    0;
  tablet.store.command("sync_conflict", clash.id, {
    kind: "settle",
    keep: "device",
    seen,
  });
  await tablet.engine.syncUntilDrained();
  const settled = await s.h.pool.query(
    "SELECT scheduled_day::text AS day FROM work_order WHERE id = $1",
    [order.id],
  );
  assert.equal(settled.rows[0]?.day, "2026-12-02");

  // An off-shift day is refused whole and kept on the phone as Needs review.
  await phone.engine.syncUntilDrained();
  phone.store.update("work_order", order.id, {
    scheduled_day: "2026-12-07",
    scheduled_shift_id: night.id,
  });
  await phone.engine.syncUntilDrained();
  const refused = phone.store.refusedChanges("work_order", order.id);
  assert.equal(refused[0]?.detail, "work_order_shift_off");

  // A plan edit queued before Cancel arrives late and goes to review (WO rule 18).
  phone.store.discard(refused[0]?.change.change_id ?? "");
  await phone.engine.syncUntilDrained();
  phone.store.update("work_order", order.id, {
    lead_id: marco,
    assignee_ids: [],
  });
  await s.call("Planner", "POST", `/api/work-orders/${order.id}/cancel`, {
    from: "approved",
    reason: "Duplicate of WO-0002",
  });
  await phone.engine.syncUntilDrained();
  const late = phone.store
    .records("sync_conflict")
    .find(
      (c) => c.data.record_id === order.id && c.data.route === "review_queue",
    );
  assert.ok(late, "late, not applied");
  assert.equal(late.data.late_reason, "cancelled");
  const lead = await s.h.pool.query(
    "SELECT lead_id FROM work_order WHERE id = $1",
    [order.id],
  );
  assert.equal(lead.rows[0]?.lead_id, dana);
});

test("a Planner settles a clash on the other technicians by keeping the device's list", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const planner = s.people.get("Planner") as string;
  const dana = s.people.get("Technician") as string;
  const marco = s.people.get("Team lead") as string;
  const order = await s.createOrder();
  const phone = await s.h.device(planner, "priya-phone");
  await phone.engine.syncUntilDrained();
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    assignee_ids: [dana],
  });
  phone.store.update("work_order", order.id, {
    assignee_ids: [marco, s.ahmed],
  });
  await phone.engine.syncUntilDrained();
  const clash = phone.store
    .records("sync_conflict")
    .find((c) => c.data.field === "assignee_ids");
  assert.ok(clash);
  const seen =
    phone.store.record("work_order", order.id)?.field_versions.assignee_ids ??
    0;
  phone.store.command("sync_conflict", clash.id, {
    kind: "settle",
    keep: "device",
    seen,
  });
  await phone.engine.syncUntilDrained();
  const after = await s.h.pool.query(
    "SELECT assignee_ids FROM work_order WHERE id = $1",
    [order.id],
  );
  assert.deepEqual(after.rows[0]?.assignee_ids, [marco, s.ahmed]);
  assert.equal(phone.store.recordSyncState("work_order", order.id), "synced");
});

test("a member's name and roles reach phones without their email; ending access later leaves their plans alone", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dana = s.people.get("Technician") as string;
  const order = await s.createOrder();
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    lead_id: dana,
  });
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "person", dana, {
      access_ended_at: new Date(),
      access_ended_by: s.h.admin,
    }),
  );
  const edit = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      title: "Replace bearing and seal on M-304",
    },
  );
  assert.equal(edit.status, 200, "a plan made before access ended stays");
  const again = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      assignee_ids: [dana],
      lead_id: null,
    },
  );
  assert.equal(again.body.error, "work_order_person_invalid");
});

test("Scheduled needs a day and shift (WO rule 7): a bare move is refused on the API and from a phone, and work Scheduled before the rule must get both on its next edit", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const planner = s.people.get("Planner") as string;
  const { day } = await s.shifts();
  const order = await s.createOrder();
  await s.call("Planner", "POST", `/api/work-orders/${order.id}/plan`, {
    from: "approved",
  });

  // A phone that skipped the pick: Hum refuses it, the phone shows Needs review.
  const phone = await s.h.device(planner, "priya-phone");
  await phone.engine.syncUntilDrained();
  phone.store.command("work_order", order.id, {
    kind: "schedule",
    from: "planned",
  });
  await phone.engine.syncUntilDrained();
  const [refused] = phone.store.notApplied();
  assert.equal(refused?.detail, "work_order_needs_schedule");
  assert.equal(
    phone.store.recordSyncState("work_order", order.id),
    "needs_review",
  );

  // Scheduled before the rule: kept as it is, read as needing a day and shift.
  await s.h.pool.query(
    "ALTER TABLE work_order DISABLE TRIGGER hum_b_work_order_plan_rules",
  );
  try {
    await withActor(s.h.pool, s.h.admin, (tx) =>
      updateRecord(tx, "work_order", order.id, { status: "scheduled" }),
    );
  } finally {
    await s.h.pool.query(
      "ALTER TABLE work_order ENABLE TRIGGER hum_b_work_order_plan_rules",
    );
  }
  const list = await s.call(
    "Viewer",
    "GET",
    `/api/sites/${s.site.id}/work-orders`,
  );
  const legacy = list.body.work_orders.find((w) => w.id === order.id);
  assert.equal(legacy?.status, "scheduled");
  assert.equal(legacy?.scheduled_day, null);

  const edit = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      title: "Replace bearing and seal on M-304",
    },
  );
  assert.deepEqual(
    [edit.status, edit.body.error],
    [409, "work_order_needs_schedule"],
  );
  const half = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      lead_id: s.people.get("Technician"),
    },
  );
  assert.equal(half.body.error, "work_order_needs_schedule");
  const fixed = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      scheduled_day: "2026-12-03",
      scheduled_shift_id: day.id,
    },
  );
  assert.equal(fixed.status, 200);
  assert.equal(fixed.body.work_order.scheduled_day, "2026-12-03");
});
