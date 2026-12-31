import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, siteDayBoundary, type WorkOrderStatus } from "@hum/session";
import {
  importedWorkEvents,
  unfinishedStatuses,
  type WorkBucketSize,
  type WorkJob,
  type WorkJobEvent,
  type WorkMovement,
  type WorkPeriod,
  type WorkTally,
  workBucketDays,
  workBucketSizes,
  workMovement,
  workMovementKinds,
  workSeries,
} from "@hum/session/work-movement";

const ZONE = "America/Chicago";
const RECORDED = "2020-01-01T00:00:00.000Z";
const midnight = (day: string) => siteDayBoundary(day, ZONE);
const period = (from: string, to: string): WorkPeriod => ({
  start: midnight(from),
  end: midnight(addDays(to, 1)),
});
const track = (from: string, to: string, size: WorkBucketSize) =>
  workBucketDays(from, to, size).map((days) => period(days.from, days.to));

let jobs = 0;
type Step = [to: WorkOrderStatus, at: string, reached?: string];
function job(...steps: Step[]): WorkJob {
  let from: WorkOrderStatus | null = null;
  const events = steps.map(([to, at, reached]): WorkJobEvent => {
    const event = {
      from_status: from,
      to_status: to,
      at,
      recorded_at: reached ?? at,
    };
    from = to;
    return event;
  });
  return { id: `job-${++jobs}`, status: from ?? "approved", events };
}
const noon = (day: string) => `${day}T18:00:00.000Z`;

function series(
  all: readonly WorkJob[],
  periods: WorkPeriod[],
  recorded: string | null = RECORDED,
) {
  const [found] = workSeries(all, [periods], recorded);
  assert.ok(found);
  return found;
}

/** What a bucket says, beside the separate summary for the same dates. */
function sameAsSummary(
  tally: WorkTally<WorkJob>,
  opening: number | null,
  m: WorkMovement,
  label: string,
) {
  for (const kind of workMovementKinds) {
    assert.equal(tally[kind] ?? 0, m[kind], `${label}: ${kind}`);
    if (tally[kind] === null)
      assert.ok(tally.may_be_short.includes(kind), `${label}: ${kind} null`);
  }
  assert.equal(opening, m.opening, `${label}: opening`);
  assert.equal(tally.closing, m.closing, `${label}: closing`);
  if (m.state === "known") {
    assert.deepEqual(tally.may_be_short, [], label);
    assert.equal(
      m.opening + m.new + m.returned - m.finished - m.cancelled,
      tally.closing,
      label,
    );
  }
}

describe("the days in a bucket", () => {
  it("are the site's own days, weeks from Monday and months, cut to the dates", () => {
    assert.deepEqual(workBucketDays("2026-12-02", "2026-12-15", "week"), [
      { from: "2026-12-02", to: "2026-12-06" },
      { from: "2026-12-07", to: "2026-12-13" },
      { from: "2026-12-14", to: "2026-12-15" },
    ]);
    assert.deepEqual(workBucketDays("2026-12-30", "2027-01-02", "day"), [
      { from: "2026-12-30", to: "2026-12-30" },
      { from: "2026-12-31", to: "2026-12-31" },
      { from: "2027-01-01", to: "2027-01-01" },
      { from: "2027-01-02", to: "2027-01-02" },
    ]);
    const months = workBucketDays("2027-11-15", "2028-12-05", "month");
    assert.equal(months.length, 14);
    assert.deepEqual(
      months.map(({ to }) => to.slice(5)),
      // 2028 is a leap year.
      "11-30 12-31 01-31 02-29 03-31 04-30 05-31 06-30 07-31 08-31 09-30 10-31 11-30 12-05".split(
        " ",
      ),
    );
    assert.equal(months[0]?.from, "2027-11-15");
    for (const size of workBucketSizes)
      assert.deepEqual(workBucketDays("2026-12-09", "2026-12-09", size), [
        { from: "2026-12-09", to: "2026-12-09" },
      ]);
  });

  it("join up with no gap, for a year and for ten", () => {
    for (const [from, to] of [
      ["2026-01-01", "2026-12-31"],
      ["2017-03-15", "2027-03-14"],
    ] as const)
      for (const size of workBucketSizes) {
        const all = workBucketDays(from, to, size);
        assert.equal(all[0]?.from, from);
        assert.equal(all.at(-1)?.to, to);
        for (const [n, { from: day }] of all.entries())
          if (n > 0) assert.equal(day, addDays(all[n - 1]?.to ?? "", 1));
      }
    assert.equal(
      workBucketDays("2026-01-01", "2026-12-31", "month").length,
      12,
    );
    assert.equal(
      workBucketDays("2017-03-15", "2027-03-14", "month").length,
      121,
    );
  });
});

describe("unfinished work along the days (#1707)", () => {
  it("adds up in every bucket at every size, and to the period's own figures", () => {
    const all = [
      job(["approved", noon("2026-11-20")]),
      job(
        ["approved", noon("2026-12-01")],
        ["complete", noon("2026-12-02")],
        ["in_progress", noon("2026-12-09")],
        ["complete", noon("2026-12-14")],
      ),
      job(["approved", noon("2026-12-03")], ["cancelled", noon("2026-12-08")]),
      job(["approved", noon("2026-12-31")]),
      job(["approved", noon("2027-01-04")]),
    ];
    const [from, to] = ["2026-12-02", "2027-01-05"];
    const whole = workMovement(all, period(from, to), RECORDED);
    assert.deepEqual(
      [whole.opening, whole.new, whole.returned, whole.finished],
      [2, 3, 1, 2],
    );
    for (const size of workBucketSizes) {
      const { opening, buckets } = series(all, track(from, to, size));
      assert.equal(opening, whole.opening);
      let at = opening ?? Number.NaN;
      for (const b of buckets) {
        at +=
          (b.new ?? 0) +
          (b.returned ?? 0) -
          (b.finished ?? 0) -
          (b.cancelled ?? 0);
        assert.equal(b.closing, at, size);
      }
      assert.equal(at, whole.closing);
      for (const kind of workMovementKinds)
        assert.equal(
          buckets.reduce((sum, b) => sum + (b[kind] ?? 0), 0),
          whole[kind],
          `${size} ${kind}`,
        );
    }
  });

  it("counts a finish and a return on one day, and each move of a busy day", () => {
    const busy = job(
      ["approved", noon("2026-12-01")],
      ["complete", "2026-12-09T15:00:00.000Z"],
      ["in_progress", "2026-12-09T16:00:00.000Z"],
      ["complete", "2026-12-09T17:00:00.000Z"],
      ["closed", "2026-12-10T17:00:00.000Z"],
    );
    const { opening, buckets } = series(
      [busy],
      track("2026-12-08", "2026-12-10", "day"),
    );
    assert.deepEqual(
      [opening, ...buckets.map(({ closing }) => closing)],
      [1, 1, 0, 0],
    );
    assert.deepEqual(
      buckets.map((b) => [b.returned, b.finished]),
      [
        [0, 0],
        [1, 2],
        [0, 0],
      ],
    );
    assert.deepEqual(
      buckets[1]?.moves.map(({ kind, index }) => [kind, index]),
      [
        ["finished", 1],
        ["returned", 2],
        ["finished", 3],
      ],
    );
  });

  it("puts a late move on the site day it happened, on days of 23 and 25 hours too", () => {
    const late = job(
      ["approved", noon("2026-10-20")],
      ["complete", "2026-11-02T05:59:59.999Z", noon("2026-11-05")],
    );
    const autumn = series([late], track("2026-10-31", "2026-11-03", "day"));
    assert.deepEqual(
      autumn.buckets.map(({ finished }) => finished),
      [0, 1, 0, 0],
    );
    // Clocks go forward on 14 March 2027: that day ends at 05:00Z.
    const spring = series(
      [
        job(["approved", "2027-03-15T04:59:59.999Z"]),
        job(["approved", "2027-03-15T05:00:00.000Z"]),
      ],
      track("2027-03-13", "2027-03-15", "day"),
    );
    assert.deepEqual(
      spring.buckets.map((b) => b.new),
      [0, 1, 1],
    );
  });

  it("still running counts everything there is, and closes on the work there is now", () => {
    const all = [job(["approved", noon("2026-12-14")])];
    const today: WorkPeriod = { start: midnight("2026-12-15"), end: null };
    const { buckets } = series(all, [
      period("2026-12-14", "2026-12-14"),
      today,
    ]);
    assert.deepEqual(
      buckets.map(({ closing }) => closing),
      [1, 1],
    );
  });
});

describe("what a bucket can't know", () => {
  it("leaves only the days before the records empty, and says which one they start in", () => {
    const all = [job(["approved", noon("2026-12-09")])];
    const { opening, buckets } = series(
      all,
      track("2026-12-07", "2026-12-11", "day"),
      "2026-12-09T15:00:00.000Z",
    );
    assert.equal(opening, null);
    assert.deepEqual(
      buckets.map((b) => [b.records, b.new, b.finished, b.closing]),
      [
        ["none", null, null, null],
        ["none", null, null, null],
        // One was seen, and more may have come before the first record.
        ["part", 1, null, 1],
        ["whole", 0, 0, 1],
        ["whole", 0, 0, 1],
      ],
    );
    assert.deepEqual(buckets[2]?.may_be_short, [...workMovementKinds]);
    assert.deepEqual(buckets[3]?.may_be_short, []);
    // Records that start on the stroke of midnight don't reach the day before.
    const edge = series(
      all,
      track("2026-12-08", "2026-12-09", "day"),
      midnight("2026-12-09"),
    );
    assert.deepEqual(
      edge.buckets.map(({ records }) => records),
      ["none", "part"],
    );
    assert.equal(
      series([], track("2026-12-08", "2026-12-08", "day"), null).buckets[0]
        ?.records,
      "none",
    );
  });

  it("an undated move known to be in one month leaves that month whole and its days unknown", () => {
    // Finished some time between 5 and 20 December.
    const undated: WorkJob = {
      id: "undated",
      status: "complete",
      events: [
        {
          from_status: null,
          to_status: "approved",
          at: noon("2026-12-05"),
          recorded_at: noon("2026-12-05"),
        },
        {
          from_status: "approved",
          to_status: "complete",
          at: null,
          recorded_at: noon("2026-12-20"),
        },
      ],
    };
    const [from, to] = ["2026-11-01", "2027-01-31"];
    const months = series([undated], track(from, to, "month"));
    assert.deepEqual(
      months.buckets.map((b) => [b.finished, b.closing, b.may_be_short]),
      [
        [0, 0, []],
        [1, 0, []],
        [0, 0, []],
      ],
    );
    assert.deepEqual(
      months.buckets[1]?.moves.map(({ kind, at }) => [kind, at]),
      [
        ["new", noon("2026-12-05")],
        ["finished", null],
      ],
    );
    const days = workBucketDays(from, to, "day");
    const byDay = series([undated], track(from, to, "day"));
    for (const [n, b] of byDay.buckets.entries()) {
      const day = days[n]?.from ?? "";
      const maybe = day >= "2026-12-05" && day <= "2026-12-20";
      assert.deepEqual(b.may_be_short, maybe ? ["finished"] : [], day);
      assert.equal(b.finished, maybe ? null : 0, day);
      assert.equal(b.new, day === "2026-12-05" ? 1 : 0, day);
      // On its last possible day it has finished by midnight.
      assert.equal(
        b.closing,
        day >= "2026-12-05" && day < "2026-12-20" ? null : 0,
        day,
      );
    }
  });

  it("a job with a move missing is unknown until it was last heard of, whatever the size", () => {
    const gap: WorkJob = {
      ...job(
        ["approved", noon("2026-12-02")],
        ["complete", noon("2026-12-04")],
        ["in_progress", noon("2026-12-05")],
        ["complete", noon("2026-12-09")],
      ),
    };
    const broken = { ...gap, events: gap.events.filter((_, n) => n !== 2) };
    const [from, to] = ["2026-12-07", "2026-12-15"];
    const [days, weeks] = workSeries(
      [broken],
      [track(from, to, "day"), track(from, to, "week")],
      RECORDED,
    );
    assert.deepEqual(
      days?.buckets.map(({ closing }) => closing),
      [null, null, 0, 0, 0, 0, 0, 0, 0],
    );
    assert.deepEqual(
      days?.buckets.map((b) => b.may_be_short.length),
      [4, 4, 4, 0, 0, 0, 0, 0, 0],
    );
    assert.deepEqual(
      weeks?.buckets.map(({ closing, may_be_short }) => [
        closing,
        may_be_short.length,
      ]),
      [
        [0, 4],
        [0, 0],
      ],
    );
    // Its status is known now, though not how it got there.
    const open: WorkJob = { ...gap, status: "in_progress" };
    const now = series(
      [open],
      [
        period("2026-12-14", "2026-12-14"),
        { start: midnight("2026-12-15"), end: null },
      ],
    );
    assert.deepEqual(
      now.buckets.map(({ closing }) => closing),
      [null, 1],
    );
  });
});

describe("over generated histories", () => {
  /** A small repeatable source of numbers, so a failure can be run again. */
  const dice = (seed: number) => {
    let state = seed;
    return (sides: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * sides);
    };
  };
  const statuses: WorkOrderStatus[] = [
    "approved",
    "scheduled",
    "in_progress",
    "complete",
    "closed",
    "cancelled",
  ];
  const HOUR = 3_600_000;
  const FIRST = Date.parse("2026-10-20T00:00:00.000Z");

  function history(roll: ReturnType<typeof dice>, hours: number): WorkJob {
    if (roll(5) === 0) {
      const day = () =>
        roll(4) === 0 ? null : addDays("2026-10-20", roll(hours / 24));
      const status = roll(2) ? "closed" : "approved";
      return {
        id: `job-${++jobs}`,
        status,
        events: importedWorkEvents(
          {
            status,
            created_on: day(),
            completed_on: day(),
            closed_on: day(),
            imported_at: new Date(FIRST + (hours / 2) * HOUR).toISOString(),
          },
          ZONE,
        ),
      };
    }
    let from: WorkOrderStatus | null = null;
    let recorded = FIRST + roll(hours) * HOUR;
    const events: WorkJobEvent[] = [];
    for (let n = roll(7); n >= 0; n--) {
      const to: WorkOrderStatus =
        from === null ? "approved" : (statuses[roll(6)] ?? "approved");
      events.push({
        from_status: from,
        to_status: to,
        // On time, late by up to four days, or with no time at all.
        at:
          roll(12) === 0
            ? null
            : new Date(
                recorded - (roll(3) ? 0 : roll(96)) * HOUR,
              ).toISOString(),
        recorded_at: new Date(recorded).toISOString(),
      });
      from = to;
      recorded += roll(90) * HOUR;
    }
    return { id: `job-${++jobs}`, status: from ?? "approved", events };
  }

  it("each bucket is what a separate summary for its dates says, and the sizes agree", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const roll = dice(seed);
      const all = Array.from({ length: 1 + roll(12) }, () =>
        history(roll, 24 * 60),
      );
      const recorded =
        roll(3) === 0
          ? new Date(FIRST + roll(24 * 40) * HOUR).toISOString()
          : RECORDED;
      const from = addDays("2026-10-22", roll(20));
      const to = addDays(from, roll(45));
      const live = roll(3) === 0;
      const tracks = workBucketSizes.map((size) => {
        const periods = track(from, to, size);
        const last = periods.at(-1);
        if (live && last) last.end = null;
        return periods;
      });
      const found = workSeries(all, tracks, recorded);
      const at = new Map<string | null, number | null>();
      for (const [n, { opening, buckets }] of found.entries()) {
        let before = opening;
        for (const [k, bucket] of buckets.entries()) {
          const window = tracks[n]?.[k];
          assert.ok(window);
          const label = `seed ${seed}, ${workBucketSizes[n]} ${window.start}`;
          sameAsSummary(
            bucket,
            before,
            workMovement(all, window, recorded),
            label,
          );
          if (at.has(window.end))
            assert.equal(bucket.closing, at.get(window.end), label);
          at.set(window.end, bucket.closing);
          before = bucket.closing;
        }
      }
      const whole = workMovement(
        all,
        {
          start: midnight(from),
          end: live ? null : midnight(addDays(to, 1)),
        },
        recorded,
      );
      for (const { opening, buckets } of found) {
        assert.equal(opening, whole.opening, `seed ${seed}`);
        assert.equal(buckets.at(-1)?.closing, whole.closing, `seed ${seed}`);
        const complete = buckets.every((b) => b.may_be_short.length === 0);
        for (const kind of workMovementKinds) {
          const sum = buckets.reduce((n, b) => n + (b[kind] ?? 0), 0);
          assert.ok(sum <= whole[kind], `seed ${seed}`);
          if (complete) assert.equal(sum, whole[kind], `seed ${seed}`);
        }
      }
    }
    assert.equal(unfinishedStatuses.length, 5);
  });
});
