import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  crewProblem,
  cycleSummary,
  dayAndShift,
  dayAndShiftSpoken,
  dayLabel,
  emptyPlan,
  isAssignedTo,
  isDay,
  isShiftWorkingOn,
  mayWorkOn,
  moveNeedsDayAndShift,
  needsDayAndShift,
  normaliseShift,
  parseScheduleSetup,
  planChanges,
  planProblem,
  readPlanChanges,
  rotationSummary,
  type SiteShift,
  shiftDurationHours,
  shiftHoursLabel,
  shiftPreviewDays,
  shiftProblem,
  shiftsWorkingOn,
  shiftTimeLine,
  siteCrewOf,
  sitePersonOf,
  siteShiftOf,
  siteToday,
  siteWorkers,
  workingRunsAround,
} from "../src/schedule.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const DAY_ID = "00000000-0000-4000-8000-0000000000d1";
const NIGHT_ID = "00000000-0000-4000-8000-0000000000e1";
const DANA = "00000000-0000-4000-8000-00000000da0a";
const MARCO = "00000000-0000-4000-8000-00000000a1c0";
const AHMED = "00000000-0000-4000-8000-00000000a4ed";
const CREW_A = "00000000-0000-4000-8000-0000000c0e0a";

const dayShift: SiteShift = {
  id: DAY_ID,
  site_id: SITE,
  name: "Day shift",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

// 4 on / 4 off from Tue 1 Dec, weekends included (#150 150-09).
const nightShift: SiteShift = {
  ...dayShift,
  id: NIGHT_ID,
  name: "Night shift",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "cycle",
  days_of_week: null,
  cycle_pattern: [true, true, true, true, false, false, false, false],
  effective_on: "2026-12-01",
};

describe("shift rotations (#157, Sites rule 10)", () => {
  it("works a weekly shift on its weekdays from the day it takes effect", () => {
    assert.equal(isShiftWorkingOn(dayShift, "2026-12-03"), true); // Thu
    assert.equal(isShiftWorkingOn(dayShift, "2026-12-05"), false); // Sat
    assert.equal(isShiftWorkingOn(dayShift, "2026-11-27"), false); // before
    assert.equal(isShiftWorkingOn(dayShift, "2026-13-01"), false);
  });

  it("counts a cycle from its first day across the repeat boundary and weekends", () => {
    const works = shiftPreviewDays(nightShift, "2026-12-01", 14).map((d) =>
      d.works ? 1 : 0,
    );
    assert.deepEqual(works, [1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0]);
    const repeats = shiftPreviewDays(nightShift, "2026-12-01", 14)
      .filter((d) => d.repeats)
      .map((d) => d.day);
    assert.deepEqual(repeats, ["2026-12-01", "2026-12-09"]);
    // A year on, the count still holds: 365 % 8 = 5, so 1 Dec 2027 is off.
    assert.equal(isShiftWorkingOn(nightShift, "2027-12-01"), false);
    assert.equal(isShiftWorkingOn(nightShift, "2027-11-28"), true);
    assert.equal(isShiftWorkingOn(nightShift, "2026-11-30"), false);
  });

  it("names the whole runs a shift works either side of a day it's off", () => {
    assert.deepEqual(workingRunsAround(nightShift, "2026-12-14"), [
      "Wed 9 – Sat 12",
      "Thu 17 – Sun 20",
    ]);
    assert.deepEqual(workingRunsAround(dayShift, "2026-12-05"), [
      "Mon 30 Nov – Fri 4",
      "Mon 7 – Fri 11",
    ]);
    assert.deepEqual(workingRunsAround(nightShift, "2026-11-29"), [
      "Tue 1 Dec – Fri 4 Dec",
    ]);
    assert.deepEqual(
      workingRunsAround({ ...dayShift, days_of_week: [3] }, "2026-12-07"),
      ["Wed 2", "Wed 9"],
    );
  });

  it("marks Mondays as the repeat of a weekly shift", () => {
    const repeats = shiftPreviewDays(dayShift, "2026-12-01", 14)
      .filter((d) => d.repeats)
      .map((d) => d.day);
    assert.deepEqual(repeats, ["2026-12-07", "2026-12-14"]);
  });

  it("labels hours, overnight shifts, duration and the rotation in words", () => {
    assert.equal(shiftHoursLabel(dayShift), "06:00–14:00");
    assert.equal(shiftHoursLabel(nightShift), "18:00–06:00 next day");
    assert.equal(shiftDurationHours(dayShift), 8);
    assert.equal(shiftDurationHours(nightShift), 12);
    assert.equal(rotationSummary(dayShift), "Mon–Fri");
    assert.equal(rotationSummary(nightShift), "4 on / 4 off");
    assert.equal(
      rotationSummary({ ...dayShift, days_of_week: [1, 3, 5] }),
      "Mon, Wed, Fri",
    );
    assert.equal(
      rotationSummary({ ...dayShift, days_of_week: [6, 7] }),
      "Sat, Sun",
    );
    assert.equal(
      rotationSummary({ ...dayShift, days_of_week: [1, 2, 3, 4, 5, 6, 7] }),
      "Every day",
    );
    assert.equal(
      cycleSummary([true, true, false, true, false]),
      "2 on / 1 off / 1 on / 1 off",
    );
  });

  it("lists only live shifts working on a day", () => {
    const archived = { ...nightShift, archived_at: "2026-12-02T00:00:00.000Z" };
    assert.deepEqual(
      shiftsWorkingOn([dayShift, nightShift], "2026-12-03").map((s) => s.name),
      ["Day shift", "Night shift"],
    );
    assert.deepEqual(
      shiftsWorkingOn([dayShift, archived], "2026-12-03").map((s) => s.name),
      ["Day shift"],
    );
    assert.deepEqual(shiftsWorkingOn([dayShift, nightShift], "2026-12-06"), []);
  });

  it("reads days only as real calendar days, and the site's today in its zone", () => {
    assert.equal(isDay("2026-02-29"), false);
    assert.equal(isDay("2028-02-29"), true);
    assert.equal(dayLabel("2026-12-03"), "Thu 3 Dec");
    const late = new Date("2026-12-04T03:30:00Z");
    assert.equal(siteToday(late, "America/Chicago"), "2026-12-03");
    assert.equal(siteToday(late, "Europe/London"), "2026-12-04");
  });

  it("builds one formatter for a time zone, however many days it reads", () => {
    const real = Intl.DateTimeFormat;
    const zones: (string | undefined)[] = [];
    Intl.DateTimeFormat = new Proxy(real, {
      construct(target, args: ConstructorParameters<typeof real>) {
        zones.push(args[1]?.timeZone);
        return new target(...args);
      },
    });
    try {
      const read = (zone: string) =>
        Array.from({ length: 40 }, (_, hour) =>
          siteToday(new Date(Date.UTC(2026, 11, 3, hour)), zone),
        );
      assert.equal(read("Asia/Kolkata")[39], "2026-12-04");
      assert.equal(read("Pacific/Auckland")[39], "2026-12-05");
      assert.equal(read("Asia/Kolkata")[0], "2026-12-03");
      assert.deepEqual(zones, ["Asia/Kolkata", "Pacific/Auckland"]);
    } finally {
      Intl.DateTimeFormat = real;
    }
  });
});

describe("shift and crew setup", () => {
  it("names what is wrong with a shift before it is sent", () => {
    assert.deepEqual(shiftProblem({ name: "  " }), {
      field: "name",
      problem: "blank",
    });
    assert.deepEqual(shiftProblem({ start_time: "6:00" }), {
      field: "start_time",
      problem: "not_time",
    });
    assert.deepEqual(shiftProblem({ start_time: "06:00", end_time: "06:00" }), {
      field: "end_time",
      problem: "same_time",
    });
    assert.deepEqual(
      shiftProblem({ rotation_kind: "weekly", days_of_week: [] }),
      { field: "days_of_week", problem: "no_days" },
    );
    assert.deepEqual(
      shiftProblem({ rotation_kind: "cycle", cycle_pattern: [true] }),
      { field: "cycle_pattern", problem: "cycle_length" },
    );
    assert.deepEqual(
      shiftProblem({ rotation_kind: "cycle", cycle_pattern: [false, false] }),
      { field: "cycle_pattern", problem: "no_on_day" },
    );
    assert.equal(shiftProblem(normaliseShift({ ...nightShift })), null);
    assert.deepEqual(crewProblem({ member_ids: [DANA, DANA] }), {
      field: "member_ids",
      problem: "duplicate",
    });
    assert.deepEqual(crewProblem({ lead_ids: [DANA, DANA] }), {
      field: "lead_ids",
      problem: "duplicate",
    });
    assert.equal(crewProblem({ member_ids: [DANA], lead_ids: [DANA] }), null);
  });

  it("reads a crew's designated leads, and tells none from a row stored without them", () => {
    const row = { id: CREW_A, site_id: SITE, name: "A", member_ids: [MARCO] };
    assert.deepEqual(siteCrewOf({ ...row, lead_ids: [MARCO] })?.lead_ids, [
      MARCO,
    ]);
    assert.deepEqual(siteCrewOf({ ...row, lead_ids: [] })?.lead_ids, []);
    const before = siteCrewOf(row);
    assert.ok(before && !("lead_ids" in before));
    assert.equal(siteCrewOf({ ...row, lead_ids: ["x"] }), null);
  });

  it("stores only the rotation's own field, with weekdays sorted once each", () => {
    const shift = normaliseShift({
      name: " Day shift ",
      rotation_kind: "weekly",
      days_of_week: [5, 1, 1, 3],
      cycle_pattern: [true, false],
    });
    assert.equal(shift.name, "Day shift");
    assert.deepEqual(shift.days_of_week, [1, 3, 5]);
    assert.equal(shift.cycle_pattern, null);
  });

  it("reads setup from the API and from pulled rows", () => {
    const setup = parseScheduleSetup({
      time_zone: "America/Chicago",
      shifts: [dayShift, nightShift],
      crews: [
        {
          id: CREW_A,
          site_id: SITE,
          name: "Crew A",
          shift_id: DAY_ID,
          member_ids: [DANA, MARCO],
          archived_at: null,
          version: 2,
        },
      ],
      people: [
        { id: DANA, name: "Dana Reyes", roles: ["Technician"], active: true },
      ],
    });
    assert.equal(setup?.crews[0]?.member_ids.length, 2);
    assert.equal(siteShiftOf({ ...dayShift, days_of_week: null }), null);
    assert.equal(siteShiftOf({ ...dayShift, deleted_at: "x" }), null);
    assert.equal(
      siteCrewOf({ id: CREW_A, site_id: SITE, name: "A", member_ids: ["x"] }),
      null,
    );
    const pulled = sitePersonOf({
      id: "00000000-0000-4000-8000-0000000000ff",
      person_id: MARCO,
      person_name: "Marco Velez",
      roles: ["Team lead", "Nonsense"],
      active: false,
    });
    assert.deepEqual(pulled, {
      id: MARCO,
      name: "Marco Velez",
      roles: ["Team lead"],
      active: false,
    });
  });

  it("offers as workers only active people whose roles start work", () => {
    const people = [
      {
        id: DANA,
        name: "Dana Reyes",
        roles: ["Technician" as const],
        active: true,
      },
      {
        id: MARCO,
        name: "Marco Velez",
        roles: ["Team lead" as const],
        active: false,
      },
      {
        id: AHMED,
        name: "Ahmed Siddiqui",
        roles: ["Storekeeper" as const],
        active: true,
      },
    ];
    assert.deepEqual(
      siteWorkers(people).map((p) => p.name),
      ["Dana Reyes"],
    );
  });
});

describe("a work order's plan (WO rules 7 and 8)", () => {
  const crews = [{ id: CREW_A, member_ids: [AHMED] }];

  it("needs a day and shift together, and the lead only once", () => {
    assert.equal(planProblem(emptyPlan), null);
    assert.equal(
      planProblem({ ...emptyPlan, scheduled_day: "2026-12-03" }),
      "schedule_incomplete",
    );
    assert.equal(
      planProblem({ ...emptyPlan, scheduled_start_time: "07:30" }),
      "schedule_incomplete",
    );
    assert.equal(
      planProblem({ ...emptyPlan, lead_id: DANA, assignee_ids: [DANA] }),
      "lead_twice",
    );
    assert.equal(
      planProblem({ ...emptyPlan, assignee_ids: [MARCO, MARCO] }),
      "duplicate_person",
    );
    assert.equal(
      planProblem({
        ...emptyPlan,
        scheduled_day: "2026-12-03",
        scheduled_shift_id: DAY_ID,
        scheduled_start_time: "25:00",
      }),
      "not_time",
    );
  });

  it("needs a day and shift on Scheduled work, and asks for them before moving to Scheduled (WO rule 7)", () => {
    const dated = {
      ...emptyPlan,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY_ID,
    };
    assert.equal(planProblem(emptyPlan, "scheduled"), "needs_schedule");
    assert.equal(planProblem(dated, "scheduled"), null);
    assert.equal(planProblem(emptyPlan, "planned"), null);
    assert.equal(needsDayAndShift({ ...emptyPlan, status: "scheduled" }), true);
    assert.equal(needsDayAndShift({ ...dated, status: "scheduled" }), false);
    assert.equal(needsDayAndShift({ ...emptyPlan, status: "planned" }), false);
    assert.equal(moveNeedsDayAndShift(emptyPlan, "scheduled"), true);
    assert.equal(moveNeedsDayAndShift(dated, "scheduled"), false);
    assert.equal(moveNeedsDayAndShift(emptyPlan, "in_progress"), false);
  });

  it("sends only what changed and reads a request strictly", () => {
    const was = { ...emptyPlan, lead_id: DANA, assignee_ids: [MARCO] };
    assert.deepEqual(
      planChanges({ ...was, assignee_ids: [MARCO], crew_id: CREW_A }, was),
      { crew_id: CREW_A },
    );
    assert.deepEqual(readPlanChanges({ assignee_ids: [MARCO.toUpperCase()] }), {
      assignee_ids: [MARCO],
    });
    assert.equal(readPlanChanges({ scheduled_day: "3 Dec" }), null);
    assert.equal(readPlanChanges({ lead_id: 4 }), null);
  });

  it("narrows Start and Complete to assignees, the crew and a Supervisor once assigned", () => {
    const assigned = { ...emptyPlan, lead_id: DANA, crew_id: CREW_A };
    assert.equal(mayWorkOn(emptyPlan, MARCO, crews, ["Technician"]), true);
    assert.equal(mayWorkOn(assigned, DANA, crews, ["Technician"]), true);
    assert.equal(mayWorkOn(assigned, AHMED, crews, ["Technician"]), true);
    assert.equal(mayWorkOn(assigned, MARCO, crews, ["Technician"]), false);
    assert.equal(mayWorkOn(assigned, MARCO, crews, ["Team lead"]), false);
    assert.equal(mayWorkOn(assigned, MARCO, crews, ["Supervisor"]), true);
    assert.equal(
      isAssignedTo({ ...emptyPlan, assignee_ids: [MARCO] }, MARCO, []),
      true,
    );
  });

  it("writes the day and shift the way the Plan block shows them", () => {
    const plan = {
      ...emptyPlan,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY_ID,
    };
    assert.equal(dayAndShift(plan, [dayShift]), "Thu 3 Dec · Day shift");
    assert.equal(dayAndShift(emptyPlan, [dayShift]), null);
    assert.equal(
      shiftTimeLine(plan, [dayShift]),
      "06:00–14:00 · start time not set",
    );
    assert.equal(
      shiftTimeLine({ ...plan, scheduled_start_time: "07:30" }, [dayShift]),
      "06:00–14:00 · starts 07:30",
    );
  });

  it("speaks the day and shift as two values, with no dot or dash (#502)", () => {
    const plan = {
      ...emptyPlan,
      scheduled_day: "2026-12-03",
      scheduled_shift_id: DAY_ID,
    };
    assert.equal(
      dayAndShiftSpoken(plan, [dayShift]),
      "Day, Thu 3 Dec. Shift, Day shift, 06:00 to 14:00, start time not set.",
    );
    assert.equal(
      dayAndShiftSpoken({ ...plan, scheduled_start_time: "07:30" }, [dayShift]),
      "Day, Thu 3 Dec. Shift, Day shift, 06:00 to 14:00, starts 07:30.",
    );
    assert.equal(
      dayAndShiftSpoken({ ...plan, scheduled_shift_id: NIGHT_ID }, [
        nightShift,
      ]),
      "Day, Thu 3 Dec. Shift, Night shift, 18:00 to 06:00 next day, start time not set.",
    );
    assert.equal(
      dayAndShiftSpoken({ ...plan, scheduled_shift_id: null }, [dayShift]),
      "Day, Thu 3 Dec.",
    );
    assert.equal(dayAndShiftSpoken(emptyPlan, [dayShift]), null);
  });
});
