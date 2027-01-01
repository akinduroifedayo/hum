import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SiteShift } from "../src/schedule.ts";
import {
  type PartClaim,
  type PlannedJob,
  partConflicts,
  timeConflicts,
} from "../src/schedule-conflicts.ts";

const ZONE = "America/Chicago";
const shift = (
  id: string,
  start_time: string,
  end_time: string,
): SiteShift => ({
  id,
  site_id: "site",
  name: id,
  start_time,
  end_time,
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  cycle_pattern: null,
  effective_on: "2026-01-01",
  archived_at: null,
  version: 1,
});
const shifts = [
  shift("day", "06:00", "14:00"),
  shift("night", "22:00", "06:00"),
];
const job = (id: string, over: Partial<PlannedJob> = {}): PlannedJob => ({
  id,
  status: "scheduled",
  lead_id: "dana",
  assignee_ids: [],
  scheduled_day: "2026-12-08",
  scheduled_shift_id: "day",
  scheduled_start_time: null,
  estimated_hours: null,
  ...over,
});
const at = (
  start: string,
  hours: number | null,
  over: Partial<PlannedJob> = {},
) => ({
  scheduled_start_time: start,
  estimated_hours: hours,
  ...over,
});
const found = (...jobs: PlannedJob[]) => timeConflicts(jobs, shifts, ZONE);

describe("one person's overlapping work (#1704)", () => {
  it("gives the exact time two known jobs share, for the lead and for an assignee", () => {
    assert.deepEqual(
      found(
        job("pump", at("09:00", 2)),
        job(
          "standby",
          at("10:00", 3, { lead_id: "sam", assignee_ids: ["dana"] }),
        ),
      ),
      [
        {
          kind: "overlap",
          person_id: "dana",
          work_order_ids: ["pump", "standby"],
          from: "2026-12-08T16:00:00.000Z",
          to: "2026-12-08T17:00:00.000Z",
        },
      ],
    );
  });

  it("finds nothing for touching times, different people, or finished work", () => {
    assert.deepEqual(
      found(job("a", at("09:00", 1)), job("b", at("10:00", 1))),
      [],
    );
    assert.deepEqual(
      found(
        job("a", at("09:00", 2)),
        job("b", at("09:00", 2, { lead_id: "sam" })),
      ),
      [],
    );
    for (const status of ["complete", "closed", "cancelled"] as const)
      assert.deepEqual(
        found(job("a", at("09:00", 2)), job("b", at("09:00", 2, { status }))),
        [],
      );
  });

  it("never claims an overlap when only the shift is known", () => {
    assert.deepEqual(
      found(job("a", at("09:00", 2)), job("b", { estimated_hours: 1 })),
      [
        {
          kind: "uncertain",
          person_id: "dana",
          // The shift opens before 09:00, so the one that may come first is first.
          work_order_ids: ["b", "a"],
          unknown: [{ work_order_id: "b", start: true, estimate: false }],
        },
      ],
    );
    // A different shift can't meet it.
    assert.deepEqual(
      found(
        job("a", at("09:00", 2)),
        job("b", { scheduled_shift_id: "night" }),
      ),
      [],
    );
  });

  it("groups one person's shift-only work once, not once a pair", () => {
    const conflicts = found(job("a"), job("b"), job("c"));
    assert.equal(conflicts.length, 1);
    assert.deepEqual(conflicts[0]?.work_order_ids, ["a", "b", "c"]);
  });

  it("knows a start inside other work collides, though not for how long", () => {
    const [first, ...rest] = found(
      job("a", at("09:00", 2)),
      job("b", at("10:00", null)),
    );
    assert.deepEqual(rest, []);
    assert.deepEqual(first && "to" in first && [first.from, first.to], [
      "2026-12-08T16:00:00.000Z",
      null,
    ]);
    // Started before it with no estimate: it may or may not still be running.
    assert.equal(
      found(job("a", at("09:00", 2)), job("b", at("08:00", null)))[0]?.kind,
      "uncertain",
    );
  });

  it("places an overnight start after midnight on the next day", () => {
    const conflicts = found(
      job("late", at("02:00", 2, { scheduled_shift_id: "night" })),
      job("early", at("03:00", 1, { scheduled_day: "2026-12-09" })),
    );
    assert.equal(conflicts[0]?.kind, "overlap");
    assert.equal(
      conflicts[0]?.kind === "overlap" && conflicts[0].from,
      "2026-12-09T09:00:00.000Z",
    );
  });

  it("counts elapsed hours across a clock change", () => {
    // 01:30 to 03:30 is one elapsed hour on 8 March 2026 in Chicago.
    const night = { scheduled_day: "2026-03-07", scheduled_shift_id: "night" };
    assert.deepEqual(
      found(job("a", at("01:30", 1, night)), job("b", at("03:30", 1, night))),
      [],
    );
  });

  it("is certain only to the end of the shift for an estimate that runs past it", () => {
    const long = job("long", at("12:00", 6));
    assert.equal(found(long, job("b", at("15:00", 1)))[0]?.kind, "uncertain");
    assert.equal(found(long, job("b", at("13:00", 1)))[0]?.kind, "overlap");
  });
});

const claim = (id: string, over: Partial<PartClaim> = {}): PartClaim => ({
  reservation_id: id,
  work_order_id: `job-${id}`,
  part_id: "seal",
  part_bin_id: "bin",
  requested: 1,
  picked: 0,
  reserved: 0,
  shortage: 1,
  ...over,
});
const held = { reserved: 1, shortage: 0 };
const none = [{ part_id: "seal", available: 0 }];

describe("competing claims on a part (#1704)", () => {
  it("names the job holding the last one and the job short of it", () => {
    const claims = [claim("standby", held), claim("pump")];
    assert.deepEqual(partConflicts(claims, none), [
      { part_id: "seal", short: 1, available: 0, claims },
    ]);
  });

  it("finds nothing when free stock covers the shortage, in any bin", () => {
    assert.deepEqual(
      partConflicts(
        [claim("standby", held), claim("pump")],
        [...none, { part_id: "seal", available: 1 }],
      ),
      [],
    );
  });

  it("doesn't call a plain shortage, a job's own lines or a picked kit a competing claim", () => {
    assert.deepEqual(partConflicts([claim("a"), claim("b")], none), []);
    assert.deepEqual(
      partConflicts(
        [
          claim("a", { ...held, work_order_id: "x" }),
          claim("b", { work_order_id: "x" }),
        ],
        none,
      ),
      [],
    );
    assert.deepEqual(
      partConflicts([claim("a", { picked: 1, shortage: 0 }), claim("b")], none),
      [],
    );
  });

  it("compares in thousandths, so decimals don't invent a shortage", () => {
    assert.deepEqual(
      partConflicts(
        [
          claim("a", { requested: 0.1, shortage: 0.1 }),
          claim("b", { requested: 0.2, shortage: 0.2 }),
        ],
        [{ part_id: "seal", available: 0.3 }],
      ),
      [],
    );
  });
});
