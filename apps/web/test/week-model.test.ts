import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  breakInTileName,
  lockPreviewOf,
  moveNeedsReason,
  placesOutsideBaseline,
  scheduleChangesOf,
  showsConnectionNote,
  siteMoment,
  weekBandOf,
  weekHeaderItems,
  weekLockStateOf,
  weekSpanLabel,
} from "../src/week-model.ts";
import {
  baseline,
  CREW_A,
  CREW_B,
  change,
  DAY_SHIFT,
  lockedWeek,
  order,
  uuid,
  view,
  WEEK,
  ZONE,
} from "./week-fixtures.ts";

const planner = { mayLock: true, draftAvailable: true, online: true };
const manager = { mayLock: false, draftAvailable: false, online: true };

const report = (done: number, total: number, breakIn: string[] = []) => ({
  baselineCount: total,
  completedCount: done,
  compliance: total === 0 ? null : Math.round((done / total) * 100),
  complianceText: "",
  breakIn: breakIn.map((id) => ({ work_order_id: id, why: "added" as const })),
  breakInCount: breakIn.length,
});

const unlocked = lockedWeek({
  locked: false,
  // Sat 5 Dec 09:10 in Chicago.
  unlocked_at: "2026-12-05T15:10:00.000Z",
  unlocked_by: uuid(51),
  unlocked_by_name: "Priya Nair",
  unlock_reason: "Shutdown moved to Thursday",
});

describe("week header", () => {
  it("follows the spec's order for each week state", () => {
    assert.deepEqual(weekHeaderItems("never_locked", planner), [
      "draft",
      "lock",
      "backlog",
    ]);
    assert.deepEqual(weekHeaderItems("locked", planner), [
      "locked",
      "backlog",
      "changes",
      "unlock",
    ]);
    assert.deepEqual(weekHeaderItems("unlocked", planner), [
      "draft",
      "lock",
      "backlog",
      "changes",
    ]);
  });

  it("offers no lock until the week has loaded", () => {
    assert.equal(weekLockStateOf({ kind: "loading" }), "unknown");
    assert.equal(weekLockStateOf({ kind: "failed", view: null }), "unknown");
    assert.deepEqual(weekHeaderItems("unknown", planner), ["backlog"]);
  });

  it("reads the lock state from the loaded week", () => {
    assert.equal(
      weekLockStateOf({ kind: "loaded", view: view() }),
      "never_locked",
    );
    assert.equal(
      weekLockStateOf({ kind: "loaded", view: view({ week: lockedWeek() }) }),
      "locked",
    );
    assert.equal(
      weekLockStateOf({ kind: "failed", view: view({ week: unlocked }) }),
      "unlocked",
    );
  });

  it("hides Draft week when Hum says it isn't available", () => {
    assert.deepEqual(
      weekHeaderItems("never_locked", { ...planner, draftAvailable: false }),
      ["lock", "backlog"],
    );
  });

  it("shows a Manager or Viewer the pill and changes, never an action", () => {
    assert.deepEqual(weekHeaderItems("locked", manager), [
      "locked",
      "backlog",
      "changes",
    ]);
    assert.deepEqual(weekHeaderItems("never_locked", manager), ["backlog"]);
    assert.equal(showsConnectionNote({ ...manager, online: false }), false);
  });

  it("hides lock, unlock and Draft week offline and says why", () => {
    const off = { ...planner, online: false };
    assert.deepEqual(weekHeaderItems("locked", off), [
      "locked",
      "backlog",
      "changes",
    ]);
    assert.deepEqual(weekHeaderItems("unlocked", off), ["backlog", "changes"]);
    assert.equal(showsConnectionNote(off), true);
    assert.equal(showsConnectionNote(planner), false);
  });
});

describe("site times", () => {
  it("writes a moment and a week in the site's words", () => {
    assert.equal(
      siteMoment("2026-12-04T20:20:00.000Z", ZONE),
      "Fri 4 Dec 14:20",
    );
    assert.equal(weekSpanLabel(WEEK), "Mon 7 – Sun 13 Dec");
    assert.equal(weekSpanLabel("2026-12-28"), "Mon 28 Dec – Sun 3 Jan");
  });
});

describe("lock confirmation", () => {
  it("previews the baseline, crews, hours and backlog of the whole week", () => {
    const placed = (id: number, day: string, status = "scheduled") =>
      order({
        id: uuid(id),
        status: status as "scheduled",
        scheduled_day: day,
        scheduled_shift_id: DAY_SHIFT.id,
        crew_id: CREW_A.id,
        estimated_hours: 2,
      });
    const preview = lockPreviewOf({
      weekStart: WEEK,
      orders: [
        placed(1, "2026-12-08"),
        placed(2, "2026-12-09"),
        placed(3, "2026-12-09", "cancelled"),
        placed(4, "2026-12-15"),
        order({ id: uuid(5) }),
      ],
      shifts: [DAY_SHIFT],
      crews: [CREW_A, CREW_B],
    });
    assert.equal(preview.weekNumber, 50);
    assert.equal(preview.span, "Mon 7 – Sun 13 Dec");
    assert.equal(preview.baselineCount, 2);
    assert.equal(preview.crewCount, 2);
    assert.match(preview.hours, /^4 \/ \d+ h$/);
    assert.equal(preview.backlogCount, 1);
  });

  it("counts an empty baseline as zero", () => {
    const preview = lockPreviewOf({
      weekStart: WEEK,
      orders: [],
      shifts: [DAY_SHIFT],
      crews: [CREW_A],
    });
    assert.equal(preview.baselineCount, 0);
  });
});

describe("locked band", () => {
  it("has no band before the first lock", () => {
    assert.equal(weekBandOf(view(), [], ZONE), null);
  });

  it("shows compliance as a ratio with a percentage rounded down", () => {
    const band = weekBandOf(
      view({ week: lockedWeek(), report: report(12, 17) }),
      [],
      ZONE,
    );
    assert.deepEqual(band?.compliance, {
      kind: "ratio",
      value: "12 / 17",
      qualifier: "baseline work orders complete · 70%",
    });
    const almost = weekBandOf(
      view({ week: lockedWeek(), report: report(199, 200) }),
      [],
      ZONE,
    );
    assert.match(
      almost?.compliance.kind === "ratio" ? almost.compliance.qualifier : "",
      / 99%$/,
    );
  });

  it("shows no percentage for an empty baseline", () => {
    const band = weekBandOf(
      view({ week: lockedWeek(), report: report(0, 0) }),
      [],
      ZONE,
    );
    assert.deepEqual(band?.compliance, {
      kind: "empty",
      text: "No work in the baseline",
    });
  });

  it("counts Break-in work and its hours, and zero without red", () => {
    const orders = [
      order({ id: uuid(201), estimated_hours: 3 }),
      order({ id: uuid(202), estimated_hours: 1.5 }),
    ];
    const band = weekBandOf(
      view({
        week: lockedWeek(),
        report: report(0, 1, [uuid(201), uuid(202)]),
      }),
      orders,
      ZONE,
    );
    assert.deepEqual(band?.breakIn, { value: "2 · 4.5 h", zero: false });
    const none = weekBandOf(
      view({ week: lockedWeek(), report: report(0, 1) }),
      orders,
      ZONE,
    );
    assert.deepEqual(none?.breakIn, { value: "0", zero: true });
  });

  it("names who locked or unlocked the baseline", () => {
    assert.equal(
      weekBandOf(view({ week: lockedWeek(), report: report(0, 1) }), [], ZONE)
        ?.baseline,
      "Locked Fri 4 Dec 14:20 by Priya Nair",
    );
    assert.equal(
      weekBandOf(view({ week: unlocked, report: report(0, 1) }), [], ZONE)
        ?.baseline,
      "Unlocked Sat 5 Dec 09:10 by Priya Nair",
    );
  });
});

describe("Break-in tiles", () => {
  it("end their accessible name with break-in work", () => {
    assert.equal(
      breakInTileName("WO-1093", "Clear infeed jam", 3, null),
      "WO-1093, Clear infeed jam, 3 h, break-in work",
    );
    assert.equal(
      breakInTileName(
        "WO-1094",
        "Swap guard",
        1.5,
        "Not ready: Permit or lockout",
      ),
      "WO-1094, Swap guard, 1.5 h, Not ready: Permit or lockout, break-in work",
    );
  });
});

describe("moving work in a locked week", () => {
  const locked = view({ week: lockedWeek(), baseline: baseline([uuid(101)]) });

  it("asks for a reason when the move leaves or enters the locked week", () => {
    assert.equal(moveNeedsReason(locked, "2026-12-08", "2026-12-16"), true);
    assert.equal(moveNeedsReason(locked, null, "2026-12-09"), true);
    assert.equal(moveNeedsReason(locked, "2026-12-15", "2026-12-16"), false);
  });

  it("asks for nothing in an unlocked week", () => {
    assert.equal(moveNeedsReason(view(), null, "2026-12-09"), false);
    assert.equal(
      moveNeedsReason(view({ week: unlocked }), null, "2026-12-09"),
      false,
    );
  });

  it("warns when the work isn't in the baseline", () => {
    assert.equal(placesOutsideBaseline(locked, uuid(102), "2026-12-09"), true);
    assert.equal(placesOutsideBaseline(locked, uuid(101), "2026-12-09"), false);
    assert.equal(placesOutsideBaseline(locked, uuid(102), "2026-12-16"), false);
  });
});

describe("schedule changes", () => {
  const ctx = {
    weekStart: WEEK,
    orders: [
      order({ id: uuid(101), code: "WO-1093", title: "Clear infeed jam" }),
    ],
    shifts: [DAY_SHIFT],
    crews: [CREW_A, CREW_B],
  };

  it("lists each change with old and new placement, actor, time and reason", () => {
    const changes = scheduleChangesOf(
      view({
        week: lockedWeek(),
        baseline: baseline([uuid(101)]),
        changes: [change({})],
        report: report(4, 18),
      }),
      ctx,
      ZONE,
    );
    assert.equal(changes.count, 1);
    assert.deepEqual(changes.since, [
      {
        id: change({}).id,
        icon: "history",
        code: "WO-1093",
        title: "Clear infeed jam",
        move: "Tue 8 · Day shift · Crew A → Thu 10 · Day shift · Crew B",
        by: "Priya Nair · Sat 5 Dec 11:40",
        reason: "Crew A is short a fitter",
        breakIn: false,
      },
    ]);
    assert.equal(
      changes.baseline?.meta,
      "Locked Fri 4 Dec 14:20 by Priya Nair · 4 / 18 complete",
    );
  });

  it("marks work added from the backlog as Break-in", () => {
    const added = change({
      work_order_id: uuid(102),
      from_day: null,
      from_shift_id: null,
      from_crew_id: null,
    });
    const [row] = scheduleChangesOf(
      view({
        week: lockedWeek(),
        baseline: baseline([uuid(101)]),
        changes: [added],
        report: report(0, 1, [uuid(102)]),
      }),
      ctx,
      ZONE,
    ).since;
    assert.equal(row?.icon, "break-in");
    assert.equal(row?.breakIn, true);
    assert.match(row?.move ?? "", /^Backlog → Thu 10/);
  });

  it("keeps changes made before this baseline apart", () => {
    const early = change({
      id: uuid(62),
      created_at: "2026-12-03T10:00:00.000Z",
    });
    const changes = scheduleChangesOf(
      view({
        week: lockedWeek(),
        baseline: baseline([uuid(101)]),
        changes: [change({}), early],
        report: report(0, 1),
      }),
      ctx,
      ZONE,
    );
    assert.deepEqual(
      changes.since.map((c) => c.id),
      [change({}).id],
    );
    assert.deepEqual(
      changes.before.map((c) => c.id),
      [uuid(62)],
    );
  });

  it("shows the unlock and its reason on the current baseline", () => {
    const { baseline: current } = scheduleChangesOf(
      view({ week: unlocked, baseline: baseline([]), report: report(0, 0) }),
      ctx,
      ZONE,
    );
    assert.equal(
      current?.meta,
      "Locked Fri 4 Dec 14:20 by Priya Nair · Unlocked Sat 5 Dec 09:10 by Priya Nair · 0 / 0 complete",
    );
    assert.equal(current?.unlockReason, "Shutdown moved to Thursday");
  });
});
