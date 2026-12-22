import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  type Action,
  can,
  emptyPlan,
  mayWorkOn,
  moveFrom,
  type Role,
  siteGuestPersonOf,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import {
  contractorChoices,
  crewNote,
  dayChoices,
  moveRows,
  pageActions,
  planFormOf,
  planFormResult,
  planMeta,
  planSaveResult,
  planViewOf,
  reasonScreenOf,
  refusedCardOf,
  shiftDayNote,
  shiftOptionsFor,
  toggleOther,
  withLead,
  workerChoices,
} from "../src/work-orders/model.ts";
import {
  crewsOf,
  editWorkOrder,
  moveWorkOrder,
  planWorkOrder,
  shiftsOf,
  sitePeopleOf,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { assertNoBannedTerms } from "./glossary.ts";

// Assign and schedule on the phone (#157; WO rules 7, 8 and 19, story 43).
// Sample: Northfield Foods, Dallas Plant 02.

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER_SITE = "7a2d3b63-1e1f-4c76-8b68-2a1e8d4c0b12";
const LINE = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";
const DAY = "8c9d0e1f-2a3b-4c5d-8e6f-7a8b9c0d1e2f";
const NIGHT = "9d0e1f2a-3b4c-4d5e-8f60-8b9c0d1e2f3a";
const CREW_A = "a0e1f2a3-b4c5-4d6e-8f70-9c0d1e2f3a4b";
const DANA = "b1f2a3b4-c5d6-4e7f-8081-0d1e2f3a4b5c";
const MARCO = "c2a3b4c5-d6e7-4f80-8192-1e2f3a4b5c6d";
const AHMED = "d3b4c5d6-e7f8-4091-82a3-2f3a4b5c6d7e";
const LUIS = "e4c5d6e7-f809-41a2-83b4-3a4b5c6d7e8f";
const ME = {
  id: "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a",
  name: "Priya Nair",
  role: "Planner" as const,
};

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

const DAY_SHIFT = {
  id: DAY,
  site_id: SITE,
  name: "Day shift",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
};
// 4 on / 4 off from Tue 1 Dec, weekends included.
const NIGHT_SHIFT = {
  ...DAY_SHIFT,
  id: NIGHT,
  name: "Night shift",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "cycle",
  days_of_week: null,
  cycle_pattern: [true, true, true, true, false, false, false, false],
  effective_on: "2026-12-01",
};

const member = (
  id: string,
  person: string,
  name: string,
  roles: string[],
  active = true,
) =>
  row("site_member", {
    id,
    site_id: SITE,
    person_id: person,
    person_name: name,
    roles,
    active,
  });

const ORDER_ROW = {
  id: ORDER,
  site_id: SITE,
  code: "WO-1042",
  asset_id: null,
  location_id: LINE,
  title: "Replace bearing on M-304",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 2.5,
  status: "planned",
  status_since: "2026-12-02T08:00:00.000Z",
  urgency: "normal",
  priority: 3,
  priority_overridden: false,
  target_from: "2026-12-01T08:00:00.000Z",
  finish_by: "2026-12-08T08:00:00.000Z",
  created_by: ME.id,
  created_at: "2026-12-01T08:00:00.000Z",
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
};

function phone(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-plan-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE, OTHER_SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          row("site_shift", DAY_SHIFT),
          row("site_shift", NIGHT_SHIFT),
          row("site_crew", {
            id: CREW_A,
            site_id: SITE,
            name: "Crew A",
            shift_id: DAY,
            member_ids: [AHMED],
            archived_at: null,
          }),
          member("f0000000-0000-4000-8000-000000000001", DANA, "Dana Reyes", [
            "Technician",
          ]),
          member("f0000000-0000-4000-8000-000000000002", MARCO, "Marco Vélez", [
            "Team lead",
          ]),
          member(
            "f0000000-0000-4000-8000-000000000003",
            AHMED,
            "Ahmed Siddiqui",
            ["Technician"],
          ),
          member("f0000000-0000-4000-8000-000000000004", LUIS, "Luis Ortega", [
            "Storekeeper",
          ]),
          row("work_order", ORDER_ROW),
        ],
      },
      {
        site_id: OTHER_SITE,
        cursor: "c1",
        more: false,
        rows: [
          row("site_shift", {
            ...DAY_SHIFT,
            id: "1e2f3a4b-5c6d-4e7f-8091-a2b3c4d5e6f7",
            site_id: OTHER_SITE,
            name: "Early",
          }),
        ],
      },
    ],
  });
  return store;
}

const roleMay = (role: Role) => (action: Action) => can(role, action);

describe("assign and schedule on the phone (#157)", () => {
  it("reads the site's shifts, crews and people from what it pulled, never another site's", () => {
    const store = phone();
    assert.deepEqual(
      shiftsOf(store, SITE)
        .map((s) => s.name)
        .sort(),
      ["Day shift", "Night shift"],
    );
    assert.deepEqual(
      crewsOf(store, SITE).map((c) => c.member_ids),
      [[AHMED]],
    );
    const people = sitePeopleOf(store, SITE);
    assert.equal(people.length, 4);
    assert.equal(people.find((p) => p.id === MARCO)?.name, "Marco Vélez");
    assert.deepEqual(
      workerChoices(people, []).map((p) => p.name),
      ["Ahmed Siddiqui", "Dana Reyes", "Marco Vélez"],
      "a Storekeeper isn't offered as a technician",
    );
    const storekeeper = people.find(
      (p) => !workerChoices(people, []).some((w) => w.id === p.id),
    );
    const LEFT = "00000000-0000-4000-8000-0000000000ff";
    assert.deepEqual(
      workerChoices(
        people,
        storekeeper ? [storekeeper.id, storekeeper.id, LEFT] : [LEFT],
      ).map((p) => [p.name, p.gone]),
      [
        ["Ahmed Siddiqui", false],
        ["Dana Reyes", false],
        ["Marco Vélez", false],
        ["Luis Ortega", true],
        ["No longer at this site", true],
      ],
      "someone already on the plan stays listed, marked no longer here",
    );
  });

  it("offers a pulled contractor guest as another person, never as the lead (#176)", () => {
    const KAI = "00000000-0000-4000-8000-00000000ca10";
    const LEE = "00000000-0000-4000-8000-00000000ca11";
    const people = [
      ...sitePeopleOf(phone(), SITE),
      ...[
        { person_id: KAI, person_name: "Kai Brandt", active: true },
        { person_id: LEE, person_name: "Lee Okoro", active: false },
      ].map(
        (row) =>
          siteGuestPersonOf(row) as NonNullable<
            ReturnType<typeof siteGuestPersonOf>
          >,
      ),
    ];
    assert.ok(!workerChoices(people, [KAI]).some((p) => p.id === KAI));
    assert.deepEqual(
      contractorChoices(people, [LEE]).map((p) => [p.name, p.gone]),
      [
        ["Kai Brandt", false],
        ["Lee Okoro", true],
      ],
    );
    assert.deepEqual(
      contractorChoices(people, []).map((p) => p.name),
      ["Kai Brandt"],
    );
  });

  it("queues planned labour with no signal, and clears it back to the calculation (#1251)", () => {
    const store = phone();
    const shown = () => {
      const { orders } = workOrdersOf(store, SITE, { ...ME }, []);
      const order = orders.find((w) => w.id === ORDER);
      assert.ok(order);
      const view = planViewOf(
        order,
        { shifts: [], crews: [], people: [] },
        true,
      );
      return [view.crewSize, view.labour];
    };
    assert.deepEqual(shown(), ["—", "Needs a crew size"]);
    assert.ok(
      editWorkOrder(store, ORDER, {
        planned_headcount: 3,
        labour_hours_override: 6,
      }).ok,
    );
    assert.deepEqual(shown(), ["3", "6 h set by a planner"]);
    assert.ok(editWorkOrder(store, ORDER, { labour_hours_override: null }).ok);
    assert.deepEqual(shown(), ["3", "7.5 h"]);
    const queued = store.outbox().length;
    assert.deepEqual(editWorkOrder(store, ORDER, { planned_headcount: 0 }), {
      ok: false,
      field: "planned_headcount",
      problem: "not_headcount",
    });
    assert.equal(store.outbox().length, queued);
  });

  it("queues a plan with no signal: it shows on the work order at once, saved on the device", () => {
    const store = phone();
    const result = planWorkOrder(store, ORDER, {
      lead_id: DANA,
      assignee_ids: [MARCO],
      crew_id: CREW_A,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY,
    });
    assert.deepEqual(result, { ok: true, id: ORDER });
    assert.equal(store.recordSyncState("work_order", ORDER), "saved_on_device");
    const [change] = store.outbox().map((e) => e.change);
    assert.equal(change?.op, "update");
    assert.deepEqual(change?.fields.assignee_ids, [MARCO]);
    const { orders } = workOrdersOf(store, SITE, { ...ME }, []);
    const order = orders.find((w) => w.id === ORDER);
    assert.equal(order?.lead_id, DANA);
    assert.equal(order?.scheduled_day, "2026-12-03");
    const view = planViewOf(
      order ?? { ...emptyPlan, estimated_hours: null },
      {
        shifts: shiftsOf(store, SITE),
        crews: crewsOf(store, SITE),
        people: sitePeopleOf(store, SITE),
      },
      true,
    );
    assert.deepEqual(view, {
      dayShift: "Thu 3 Dec · Day shift",
      dayShiftParts: ["Thu 3 Dec", "Day shift"],
      daySpoken:
        "Day, Thu 3 Dec. Shift, Day shift, 06:00 to 14:00, start time not set.",
      needsDayAndShift: false,
      hours: "06:00–14:00 · start time not set",
      duration: "2.5 h",
      crewSize: "—",
      labour: "Needs a crew size",
      lead: "Dana Reyes",
      with: "Marco Vélez, Crew A",
      ownTime: "Each person logs their own time",
      plannerNote: null,
    });
    const schedule = {
      shifts: shiftsOf(store, SITE),
      crews: crewsOf(store, SITE),
      people: sitePeopleOf(store, SITE),
    };
    const planned = order ?? { ...emptyPlan, status: "planned" };
    assert.equal(
      planMeta(planned, schedule)?.text,
      "Thu 3 Dec · Day shift · Lead Dana Reyes",
    );
    // At accessibility text sizes the list row stacks the date, shift and lead.
    assert.equal(
      planMeta(planned, schedule, true)?.text,
      "Thu 3 Dec\nDay shift\nLead Dana Reyes",
    );
    for (const name of [
      "Night shift",
      "Maintenance shift",
      "Maintenance–Packaging shift",
      "ElectricalMaintenance",
      "Maintenance · Packaging shift",
    ]) {
      const later = { ...planned, scheduled_day: "2026-12-10" };
      const customSchedule = {
        ...schedule,
        shifts: schedule.shifts.map((shift) =>
          shift.id === DAY ? { ...shift, name } : shift,
        ),
      };
      assert.equal(
        planMeta(later, customSchedule)?.text,
        `Thu 10 Dec · ${name} · Lead Dana Reyes`,
      );
      assert.equal(
        planMeta(later, customSchedule, true)?.text,
        `Thu 10 Dec\n${name}\nLead Dana Reyes`,
      );
    }
  });

  it("refuses the lead twice or a day with no shift before queuing anything", () => {
    const store = phone();
    assert.deepEqual(
      planWorkOrder(store, ORDER, { lead_id: DANA, assignee_ids: [DANA] }),
      { ok: false, plan: "lead_twice" },
    );
    assert.deepEqual(
      planWorkOrder(store, ORDER, { scheduled_day: "2026-12-03" }),
      {
        ok: false,
        plan: "schedule_incomplete",
      },
    );
    assert.equal(store.outbox().length, 0);
  });

  it("queues the reason for a move in a locked week with the plan change, trimmed (#175)", () => {
    const store = phone();
    assert.deepEqual(
      planWorkOrder(
        store,
        ORDER,
        { scheduled_day: "2026-12-03", scheduled_shift_id: DAY },
        undefined,
        "  Breakdown on line 3 ",
      ),
      { ok: true, id: ORDER },
    );
    planWorkOrder(store, ORDER, { assignee_ids: [MARCO] }, undefined, "Why");
    planWorkOrder(store, ORDER, { crew_id: CREW_A }, undefined, "   ");
    assert.deepEqual(
      store.outbox().map((e) => e.change.reason),
      ["Breakdown on line 3", undefined, undefined],
      "only a day, shift, crew or lead change carries one; a blank one is none",
    );
    assert.deepEqual(
      planWorkOrder(
        store,
        ORDER,
        { crew_id: null },
        undefined,
        "x".repeat(501),
      ),
      { ok: false, field: "reason", problem: "too_long" },
    );
    assert.equal(store.outbox().length, 3);
  });

  it("blocks Save on a shift or crew the phone already knows Hum would refuse, and queues nothing (product lead, #157)", () => {
    const store = phone();
    const [order] = workOrdersOf(store, SITE, ME, []).orders;
    if (!order) throw new Error("no work order");
    const known = {
      shifts: shiftsOf(store, SITE),
      crews: crewsOf(store, SITE),
    };
    const gone = "2026-12-01T00:00:00Z";
    const save = (form: ReturnType<typeof planFormOf>, k = known) => {
      // What the Plan form's Save does: only a clean result reaches data.plan.
      const result = planSaveResult(form, order, order.status, k);
      if ("changes" in result) planWorkOrder(store, ORDER, result.changes);
      return result;
    };
    const form = planFormOf(order);
    // Sat 12 Dec: Day shift is off.
    assert.deepEqual(save({ ...form, day: "2026-12-12", shift_id: DAY }), {
      blocked: {
        shift:
          "Day shift is off on Sat 12 Dec. It works Mon 7 – Fri 11 and Mon 14 – Fri 18.",
        crew: null,
      },
    });
    const archived = {
      shifts: known.shifts.map((s) => ({ ...s, archived_at: gone })),
      crews: known.crews.map((c) => ({ ...c, archived_at: gone })),
    };
    assert.deepEqual(
      save({ ...form, day: "2026-12-03", shift_id: DAY }, archived),
      {
        blocked: {
          shift: "This shift was archived. Pick another.",
          crew: null,
        },
      },
    );
    assert.deepEqual(save({ ...form, crew_id: CREW_A }, archived), {
      blocked: { shift: null, crew: "This crew was archived. Pick another." },
    });
    assert.equal(store.outbox().length, 0, "nothing queued");
    // A working day and live crew still save and queue.
    assert.ok(
      "changes" in
        save({ ...form, day: "2026-12-03", shift_id: DAY, crew_id: CREW_A }),
    );
    assert.equal(store.outbox().length, 1);
  });

  it("offers the shifts that work on the picked day first, across a 4 on / 4 off repeat, and says why one is off", () => {
    const shifts = shiftsOf(phone(), SITE);
    // Sun 6 Dec: off for Mon–Fri and day 6 of the night cycle.
    assert.deepEqual(
      shiftOptionsFor(shifts, "2026-12-06").map((o) => [
        o.label,
        o.works,
        o.sub,
      ]),
      [
        ["Day shift", false, "Off shift · 06:00–14:00"],
        ["Night shift", false, "Off shift · 18:00–06:00 next day"],
      ],
    );
    assert.equal(
      shiftDayNote(shifts, "2026-12-06", null),
      "No shift works on Sun 6 Dec.",
    );
    // Sat 12 Dec: the night cycle has started again (9 Dec), Day shift is off.
    assert.deepEqual(
      shiftOptionsFor(shifts, "2026-12-12").map((o) => [o.label, o.works]),
      [
        ["Night shift", true],
        ["Day shift", false],
      ],
    );
    assert.equal(
      shiftDayNote(shifts, "2026-12-12", DAY),
      "Day shift is off on Sat 12 Dec. It works Mon 7 – Fri 11 and Mon 14 – Fri 18.",
    );
    assert.equal(shiftDayNote(shifts, "2026-12-03", DAY), null);
    const gone = "2026-12-01T00:00:00Z";
    const archivedShifts = shifts.map((s) => ({ ...s, archived_at: gone }));
    assert.equal(
      shiftDayNote(archivedShifts, "2026-12-03", DAY),
      "This shift was archived. Pick another.",
    );
    const was = { scheduled_day: "2026-12-03", scheduled_shift_id: DAY };
    assert.equal(
      shiftDayNote(archivedShifts, "2026-12-03", DAY, { changedFrom: was }),
      null,
    );
    assert.equal(
      shiftDayNote(archivedShifts, "2026-12-04", DAY, { changedFrom: was }),
      "This shift was archived. Pick another.",
    );
    const archivedCrews = crewsOf(phone(), SITE).map((c) => ({
      ...c,
      archived_at: gone,
    }));
    assert.equal(
      crewNote(archivedCrews, CREW_A),
      "This crew was archived. Pick another.",
    );
    assert.equal(
      crewNote(archivedCrews, CREW_A, { changedFrom: CREW_A }),
      null,
    );
    assert.equal(
      crewNote(archivedCrews, CREW_A, { changedFrom: null }),
      "This crew was archived. Pick another.",
    );
  });

  it("turns the form into only what changed, clearing the shift and start with the day", () => {
    const order = {
      ...emptyPlan,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY,
      scheduled_start_time: "07:30",
    };
    let form = planFormOf(order);
    form = withLead(toggleOther(form, DANA), DANA);
    assert.deepEqual(form.assignee_ids, [], "the lead leaves the others");
    assert.deepEqual(planFormResult({ ...form, day: "" }, order), {
      changes: {
        lead_id: DANA,
        scheduled_day: null,
        scheduled_shift_id: null,
        scheduled_start_time: null,
      },
    });
    assert.deepEqual(planFormResult({ ...form, day: "3 Dec" }, order), {
      problem: "not_day",
    });
    assert.deepEqual(planFormResult({ ...form, start: "7.30" }, order), {
      problem: "not_time",
    });
    assert.deepEqual(planFormResult({ ...form, shift_id: null }, order), {
      problem: "schedule_incomplete",
    });
  });

  it("gives seven day chips from the site's today, with the full day and date to read aloud", () => {
    const days = dayChoices("2026-12-03");
    assert.equal(days.length, 7);
    assert.deepEqual(days[0], {
      day: "2026-12-03",
      label: "Thu 3 Dec",
      full: "Thursday 3 December 2026",
    });
    assert.equal(days[6]?.label, "Wed 9 Dec");
  });

  it("puts Assign and schedule in the ⋯ for a Planner on open work only", () => {
    assert.deepEqual(
      pageActions("scheduled", roleMay("Planner")).map((a) => a.label),
      ["Edit", "Assign and schedule…", "Change priority…"],
    );
    assert.deepEqual(pageActions("scheduled", roleMay("Supervisor")), []);
    assert.deepEqual(pageActions("closed", roleMay("Planner")), []);
  });

  it("shows plain values to anyone else, with who changes them", () => {
    const view = planViewOf(
      { ...emptyPlan, estimated_hours: null, status: "planned" },
      { shifts: [], crews: [], people: [] },
      false,
    );
    assert.equal(view.dayShift, "Not scheduled yet");
    assert.equal(view.lead, "No lead yet");
    assert.equal(view.with, "Nobody else yet");
    assert.equal(view.plannerNote, "Only the planner changes it.");
    assert.equal(
      planMeta(
        { ...emptyPlan, status: "planned" },
        { shifts: [], crews: [], people: [] },
      ),
      null,
    );
  });

  it("hides Start from a technician not on assigned work, and keeps it for its people and a Supervisor", () => {
    const store = phone();
    const crews = crewsOf(store, SITE);
    const plan = { ...emptyPlan, lead_id: DANA, crew_id: CREW_A };
    const kinds = (person: string, role: Role) =>
      moveRows(
        "scheduled",
        roleMay(role),
        0,
        mayWorkOn(plan, person, crews, [role]),
      ).map((r) => r.kind);
    assert.ok(!kinds(MARCO, "Technician").includes("start"));
    assert.ok(kinds(DANA, "Technician").includes("start"));
    assert.ok(kinds(AHMED, "Technician").includes("start"), "a crew member");
    assert.ok(kinds(MARCO, "Supervisor").includes("start"));
    assert.ok(
      moveRows(
        "scheduled",
        roleMay("Technician"),
        0,
        mayWorkOn(emptyPlan, MARCO, crews, ["Technician"]),
      )
        .map((r) => r.kind)
        .includes("start"),
      "unassigned work stays open to every role that starts work",
    );
  });

  it("says moving back from Scheduled takes it off its day and shift", () => {
    assert.equal(
      reasonScreenOf("back", "WO-1042", "planned", "Thu 3 Dec · Day shift")
        .intro,
      "This takes it off Thu 3 Dec · Day shift. The reason stays in Activity.",
    );
    assert.equal(
      reasonScreenOf("back", "WO-1042", "approved", null).intro,
      "The reason stays in Activity.",
    );
  });

  it("words a refused plan in plain language", () => {
    const refused = (detail: string) =>
      refusedCardOf(
        {
          code: "WO-1042",
          refusal: {
            change_id: "c1",
            reason: "invalid",
            detail,
            move: null,
            priority: null,
            readiness: null,
            made_at: "2026-12-03T10:52:00.000Z",
          },
        },
        [],
        null,
        "America/Chicago",
      ).card?.body;
    assert.equal(
      refused("work_order_shift_off"),
      "You changed WO-1042 on this phone at 04:52. That shift doesn’t work on the day picked. Nothing else changed.",
    );
    for (const detail of [
      "work_order_schedule_incomplete",
      "work_order_person_invalid",
      "work_order_crew_invalid",
      "work_order_shift_invalid",
      "work_order_lead_twice",
      "work_order_not_assigned",
      "work_order_needs_schedule",
    ])
      assert.ok(!refused(detail)?.includes(workOrderCopy.why.invalid), detail);
  });

  it("keeps out the words the glossary bans", () => {
    assertNoBannedTerms([
      workOrderCopy.planAction,
      workOrderCopy.planFooter,
      workOrderCopy.plannerOnly,
      workOrderCopy.noShiftsYet,
      workOrderCopy.why.notAssigned,
      ...Object.values(workOrderCopy.planProblems),
      workOrderCopy.why.needsSchedule,
      workOrderCopy.scheduleIntro,
      workOrderCopy.pickDayFirst("WO-1042"),
    ]);
  });
});

describe("Scheduled needs a day and shift on the phone (WO rule 7)", () => {
  it("blocks a move to Scheduled without both on the device and queues nothing", () => {
    const store = phone();
    const result = moveWorkOrder(store, ORDER, moveFrom("planned", "schedule"));
    assert.deepEqual(result, { ok: false, plan: "needs_schedule" });
    assert.equal(store.outbox().length, 0);
    assert.equal(
      workOrderCopy.planProblems.needs_schedule,
      "Scheduled work needs a day and a shift. Pick both.",
    );
  });

  it("saves the pick and then the move, in that order, and shows it Scheduled on its day at once", () => {
    const store = phone();
    const form = {
      ...planFormOf({ ...ORDER_ROW, assignee_ids: [] }),
      day: "2026-12-03",
      shift_id: DAY,
    };
    const picked = planFormResult(form, ORDER_ROW, "scheduled");
    assert.ok("changes" in picked);
    assert.deepEqual(planWorkOrder(store, ORDER, picked.changes, "scheduled"), {
      ok: true,
      id: ORDER,
    });
    assert.deepEqual(
      moveWorkOrder(store, ORDER, moveFrom("planned", "schedule")),
      { ok: true, id: ORDER },
    );
    assert.deepEqual(
      store.outbox().map((e) => e.change.op),
      ["update", "command"],
    );
    const [order] = workOrdersOf(store, SITE, ME, []).orders;
    assert.equal(order?.status, "scheduled");
    assert.equal(order?.scheduled_day, "2026-12-03");
    assert.equal(store.recordSyncState("work_order", ORDER), "saved_on_device");
  });

  it("keeps the day and shift on Scheduled work: a Planner can't clear them", () => {
    const store = phone();
    planWorkOrder(store, ORDER, {
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY,
    });
    moveWorkOrder(store, ORDER, moveFrom("planned", "schedule"));
    const queued = store.outbox().length;
    const form = { ...planFormOf(ORDER_ROW), day: "", shift_id: null };
    assert.deepEqual(planFormResult(form, ORDER_ROW, "scheduled"), {
      problem: "needs_schedule",
    });
    assert.deepEqual(
      planWorkOrder(
        store,
        ORDER,
        { scheduled_day: null, scheduled_shift_id: null },
        "scheduled",
      ),
      { ok: false, plan: "needs_schedule" },
    );
    assert.equal(store.outbox().length, queued);
  });

  it("reads work Scheduled before the rule as Needs a day and shift, on the page and in the list", () => {
    const legacy = { ...emptyPlan, estimated_hours: null, status: "scheduled" };
    const schedule = { shifts: [], crews: [], people: [] };
    const view = planViewOf(legacy, schedule, true);
    assert.equal(view.dayShift, "Needs a day and shift");
    assert.equal(view.needsDayAndShift, true);
    assert.deepEqual(planMeta(legacy, schedule), {
      needsDayAndShift: true,
      text: null,
    });
    const dana = {
      id: DANA,
      name: "Dana Reyes",
      roles: ["Technician" as const],
      active: true,
    };
    assert.deepEqual(
      planMeta({ ...legacy, lead_id: DANA }, { ...schedule, people: [dana] }),
      { needsDayAndShift: true, text: "Lead Dana Reyes" },
    );
    assert.equal(
      planViewOf({ ...legacy, status: "planned" }, schedule, true)
        .needsDayAndShift,
      false,
    );
  });

  it("words a refused move to Scheduled", () => {
    assert.equal(
      workOrderCopy.why.needsSchedule,
      "It needed a day and shift to be Scheduled.",
    );
  });
});
