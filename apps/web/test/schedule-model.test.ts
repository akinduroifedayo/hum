import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Role,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  sampleSession,
} from "@hum/session";
import { scheduleCopy } from "../src/schedule-copy.ts";
import {
  addCycleDay,
  crewChanges,
  crewErrors,
  crewGroups,
  crewLines,
  crewsAccess,
  draftOfCrew,
  draftOfShift,
  emptyShiftDraft,
  memberChoices,
  previewOf,
  removeCycleDay,
  scheduleFailureEffect,
  scheduleFailureText,
  setCycleDay,
  shiftChanges,
  shiftErrors,
  shiftGroups,
  shiftInputOf,
  shiftLines,
  shiftWeek,
  toggleDay,
  toggleMember,
} from "../src/schedule-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const DANA = "00000000-0000-4000-8000-00000000da0a";
const MARCO = "00000000-0000-4000-8000-00000000a1c0";
const LUIS = "00000000-0000-4000-8000-0000000010e5";

const dayShift: SiteShift = {
  id: "00000000-0000-4000-8000-0000000000d1",
  site_id: SITE,
  name: "Day shift",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 3,
};
const nightShift: SiteShift = {
  ...dayShift,
  id: "00000000-0000-4000-8000-0000000000e1",
  name: "Night shift",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "cycle",
  days_of_week: null,
  cycle_pattern: [true, true, true, true, false, false, false, false],
  effective_on: "2026-12-01",
};
const people: SitePerson[] = [
  { id: DANA, name: "Dana Reyes", roles: ["Technician"], active: true },
  { id: MARCO, name: "Marco Vélez", roles: ["Team lead"], active: false },
  { id: LUIS, name: "Luis Ortega", roles: ["Storekeeper"], active: true },
];
const crew: SiteCrew = {
  id: "00000000-0000-4000-8000-0000000c0e0a",
  site_id: SITE,
  name: "Crew A",
  shift_id: dayShift.id,
  member_ids: [DANA, MARCO],
  archived_at: null,
  version: 2,
};

describe("the shift form (#157, #150 150-09)", () => {
  it("round-trips a weekly and a cycle shift, sending only the chosen rotation", () => {
    assert.deepEqual(shiftInputOf(draftOfShift(dayShift)), {
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      cycle_pattern: null,
      effective_on: "2026-11-30",
    });
    const night = draftOfShift(nightShift);
    assert.deepEqual(
      shiftInputOf(night).cycle_pattern,
      nightShift.cycle_pattern,
    );
    assert.equal(shiftInputOf(night).days_of_week, null);
    // Switching to weekly and back keeps the cycle typed.
    const back = { ...night, rotation_kind: "weekly" as const };
    assert.deepEqual(
      shiftInputOf({ ...back, rotation_kind: "cycle" }).cycle_pattern,
      nightShift.cycle_pattern,
    );
  });

  it("edits days and the cycle, and sends only what changed", () => {
    const draft = toggleDay(toggleDay(draftOfShift(dayShift), 5), 6);
    assert.deepEqual(draft.days, [1, 2, 3, 4, 6]);
    assert.deepEqual(shiftChanges(draft, dayShift), {
      days_of_week: [1, 2, 3, 4, 6],
    });
    const cycle = setCycleDay(addCycleDay(draftOfShift(nightShift)), 8, true);
    assert.equal(cycle.pattern.length, 9);
    assert.equal(cycle.pattern[8], true);
    assert.equal(removeCycleDay(cycle).pattern.length, 8);
  });

  it("puts each problem beside its field in words", () => {
    const empty = emptyShiftDraft("2026-12-03");
    assert.deepEqual(shiftErrors(empty), { name: "Give it a name." });
    assert.deepEqual(
      shiftErrors({
        ...empty,
        name: "Day",
        end_time: "06:00",
        start_time: "06:00",
      }),
      { end_time: "A shift can’t end when it starts." },
    );
    assert.deepEqual(shiftErrors({ ...empty, name: "Day", days: [] }), {
      days_of_week: "Pick at least one day.",
    });
    assert.deepEqual(
      shiftErrors({
        ...empty,
        name: "Night",
        rotation_kind: "cycle",
        pattern: [false, false],
      }),
      { cycle_pattern: "Mark at least one day on." },
    );
    assert.deepEqual(
      shiftErrors({
        ...empty,
        name: "Night",
        rotation_kind: "cycle",
        pattern: [true],
      }),
      { cycle_pattern: "A cycle is 2 to 28 days." },
    );
  });
});

describe("the shift row and its preview", () => {
  it("reads hours with next day, the rotation and when it takes effect", () => {
    assert.deepEqual(shiftLines(nightShift), {
      hours: "18:00–06:00 next day",
      rotation: "4 on / 4 off",
      effective: "Takes effect Tue 1 Dec 2026",
    });
    assert.equal(shiftLines(dayShift).rotation, "Mon–Fri");
  });

  it("previews 14 days across the cycle's repeat boundary, weekends included", () => {
    const cells = previewOf(nightShift, "2026-12-01");
    assert.equal(cells.length, 14);
    assert.deepEqual(
      cells.map((c) => (c.works ? 1 : 0)),
      [1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0],
    );
    assert.deepEqual(
      cells.filter((c) => c.repeats).map((c) => c.day),
      ["2026-12-01", "2026-12-09"],
    );
    assert.equal(
      cells[8]?.label,
      "Wed 9 Dec, on shift, the pattern starts again",
    );
    assert.deepEqual([cells[0]?.weekday, cells[0]?.date], ["Tue", "1"]);
  });

  it("previews a weekly shift with each Monday as its repeat", () => {
    const cells = previewOf(dayShift, "2026-12-03");
    assert.deepEqual(
      cells.filter((c) => c.repeats).map((c) => c.day),
      ["2026-12-07", "2026-12-14"],
    );
    assert.equal(cells[2]?.label, "Sat 5 Dec, off shift");
  });

  it("pages the narrow strip a Monday-to-Sunday week at a time over the same 14 days", () => {
    // Thu 3 Dec: the 14 days run to Wed 16 Dec, across three weeks.
    const first = shiftWeek(dayShift, "2026-12-03", 0);
    assert.equal(first.range, "Mon 30 Nov – Sun 6 Dec");
    assert.deepEqual(
      first.cells.map((c) => c.day),
      [
        "2026-11-30",
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
        "2026-12-05",
        "2026-12-06",
      ],
    );
    assert.deepEqual(
      first.cells.map((c) => c.works),
      [true, true, true, true, true, false, false],
    );
    assert.deepEqual([first.back, first.next], [false, true]);
    const second = shiftWeek(dayShift, "2026-12-03", 1);
    assert.equal(second.range, "Mon 7 – Sun 13 Dec");
    assert.deepEqual(
      [second.cells[0]?.weekday, second.cells[0]?.date],
      ["Mon", "7"],
    );
    assert.deepEqual([second.back, second.next], [true, true]);
    const last = shiftWeek(dayShift, "2026-12-03", 2);
    assert.equal(last.range, "Mon 14 – Sun 20 Dec");
    assert.deepEqual([last.back, last.next], [true, false]);
  });

  it("keeps a week on the pages it has, and names both months across a month end", () => {
    // Mon 30 Nov: 14 days are exactly two weeks.
    assert.equal(shiftWeek(dayShift, "2026-11-30", 1).next, false);
    assert.equal(
      shiftWeek(dayShift, "2026-11-30", 5).range,
      "Mon 7 – Sun 13 Dec",
    );
    assert.equal(
      shiftWeek(dayShift, "2026-11-30", -1).range,
      "Mon 30 Nov – Sun 6 Dec",
    );
    assert.equal(
      shiftWeek(nightShift, "2026-12-28", 0).range,
      "Mon 28 Dec – Sun 3 Jan",
    );
  });

  it("puts archived shifts and crews in their own group", () => {
    const archived = { ...nightShift, archived_at: "2026-12-02T10:00:00.000Z" };
    const groups = shiftGroups([archived, dayShift]);
    assert.deepEqual(
      [groups.live.map((s) => s.name), groups.archived.map((s) => s.name)],
      [["Day shift"], ["Night shift"]],
    );
    assert.equal(crewGroups([crew]).live.length, 1);
  });
});

describe("the crew form and row", () => {
  it("names the default shift and members", () => {
    assert.deepEqual(crewLines(crew, [dayShift], people), {
      shift: "Default shift: Day shift",
      members: "Dana Reyes, Marco Vélez",
      count: "2 members",
    });
    assert.equal(
      crewLines({ ...crew, shift_id: null, member_ids: [] }, [], people)
        .members,
      "No members yet",
    );
  });

  it("offers people who start work, and keeps anyone already on the crew", () => {
    assert.deepEqual(
      memberChoices(people, []).map((p) => p.name),
      ["Dana Reyes"],
    );
    assert.deepEqual(
      memberChoices(people, [MARCO]).map((p) => p.name),
      ["Dana Reyes", "Marco Vélez"],
    );
  });

  it("toggles members, sends only what changed, and needs a name", () => {
    const draft = toggleMember(draftOfCrew(crew), MARCO);
    assert.deepEqual(crewChanges(draft, crew), { member_ids: [DANA] });
    assert.deepEqual(crewErrors({ ...draft, name: " " }), {
      name: "Give it a name.",
    });
  });

  it("puts Hum's refusals into words, beside the field when there is one", () => {
    assert.deepEqual(scheduleFailureText({ error: "name_taken" }), {
      field: "name",
      text: "This site already has one with that name.",
    });
    assert.equal(
      scheduleFailureText({ error: "site_crew_member_invalid" }).field,
      "member_ids",
    );
    assert.equal(scheduleFailureEffect({ error: "role_refused" }), "refused");
    assert.equal(scheduleFailureEffect({ error: "version_changed" }), "stale");
    assert.equal(scheduleFailureEffect({ error: "no_connection" }), "shown");
  });
});

describe("words", () => {
  it("keep out the words the glossary bans", () => {
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function")
        texts.push(
          String((v as (...a: unknown[]) => string)("Day shift", true, true)),
        );
      else if (typeof v === "object" && v !== null)
        Object.values(v).forEach(walk);
    };
    walk(scheduleCopy);
    assertNoBannedTerms(texts);
  });

  it("lets everyone at the site read Crews & shifts and a Planner, Supervisor, Manager or Admin change it", () => {
    const at = (role: Role) => ({
      ...sampleSession,
      companyRole: null,
      rolesAt: { D02: [role] },
    });
    for (const role of ["Planner", "Supervisor", "Manager", "Admin"] as const)
      assert.equal(crewsAccess(at(role)), "edit", role);
    for (const role of [
      "Technician",
      "Team lead",
      "Storekeeper",
      "Viewer",
    ] as const)
      assert.equal(crewsAccess(at(role)), "read", role);
    assert.equal(crewsAccess(at("Requester")), null);
  });
});
