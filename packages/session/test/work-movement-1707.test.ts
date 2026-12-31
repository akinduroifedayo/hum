import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { siteDayBoundary, type WorkOrderStatus } from "@hum/session";
import {
  importedWorkEvents,
  type WorkJob,
  type WorkJobEvent,
  type WorkMovement,
  workMovement,
  workMovementKind,
} from "@hum/session/work-movement";

const START = "2026-12-07T06:00:00.000Z";
const END = "2026-12-14T06:00:00.000Z";
const RECORDED = "2026-11-01T00:00:00.000Z";
const BEFORE = "2026-12-01T15:00:00.000Z";
const on = (day: number, hour = 15) =>
  `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

let jobs = 0;
/** A job that starts To plan at `created`, then takes each step in turn. */
function job(
  created: string,
  ...steps: [to: WorkOrderStatus, at: string, reached?: string][]
): WorkJob {
  let from: WorkOrderStatus | null = null;
  const events = (
    [["approved", created], ...steps] as [WorkOrderStatus, string, string?][]
  ).map(([to, at, reached]): WorkJobEvent => {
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

const period = (start = START, end: string | null = END) => ({ start, end });
const moved = (all: WorkJob[], window = period(), recorded = RECORDED) =>
  workMovement(all, window, recorded);

function reconciles(m: WorkMovement) {
  assert.ok(m.state === "known", JSON.stringify(m));
  assert.equal(
    m.opening + m.new + m.returned - m.finished - m.cancelled,
    m.closing,
  );
}
const figures = (m: WorkMovement) => [
  m.opening,
  m.new,
  m.returned,
  m.finished,
  m.cancelled,
  m.closing,
];

describe("which moves count", () => {
  it("counts a move only when it crosses into or out of unfinished work", () => {
    const cases: [WorkOrderStatus | null, WorkOrderStatus, string | null][] = [
      [null, "approved", "new"],
      [null, "in_progress", "new"],
      [null, "requested", null],
      ["requested", "approved", "new"],
      ["requested", "cancelled", null],
      ["scheduled", "planned", null],
      ["in_progress", "scheduled", null],
      ["in_progress", "on_hold", null],
      ["on_hold", "in_progress", null],
      ["in_progress", "complete", "finished"],
      ["complete", "closed", null],
      ["closed", "in_progress", "returned"],
      ["complete", "in_progress", "returned"],
      ["on_hold", "cancelled", "cancelled"],
      ["complete", "cancelled", null],
      ["closed", "cancelled", null],
    ];
    for (const [from, to, kind] of cases)
      assert.equal(workMovementKind(from, to), kind, `${from} to ${to}`);
  });
});

describe("work in the selected dates", () => {
  it("starts with one, adds two, finishes two, reopens one, then cancels one", () => {
    const old = job(BEFORE);
    const first = job(on(8), ["in_progress", on(8, 16)], ["complete", on(9)]);
    const back = job(
      on(8),
      ["in_progress", on(8, 16)],
      ["complete", on(9)],
      ["closed", on(9, 17)],
      ["in_progress", on(10)],
    );
    const two = moved([old, first, back]);
    assert.deepEqual(figures(two), [1, 2, 1, 2, 0, 2]);
    reconciles(two);

    const cancelled = job(BEFORE, ["cancelled", on(11)]);
    const one = moved([cancelled, first, back]);
    assert.deepEqual(figures(one), [1, 2, 1, 2, 1, 1]);
    reconciles(one);
    assert.deepEqual([one.jobs.moved, one.jobs.finished], [3, 2]);
  });

  it("keeps an offline finish on Friday when it syncs and is signed off on Monday", () => {
    // Friday 11 December 23:30 at the site; Hum hears on Monday.
    const friday = "2026-12-12T05:30:00.000Z";
    const late = job(
      BEFORE,
      ["in_progress", on(10)],
      ["complete", friday, on(14)],
      ["closed", on(14, 18)],
    );
    const week = moved([late]);
    assert.deepEqual(figures(week), [1, 0, 0, 1, 0, 0]);
    reconciles(week);
    const day = moved([late], period(on(11, 6), on(12, 6)));
    assert.deepEqual(figures(day), [1, 0, 0, 1, 0, 0]);
    reconciles(day);
    const monday = moved([late], period(END, on(15, 6)));
    assert.deepEqual(figures(monday), [0, 0, 0, 0, 0, 0]);
    reconciles(monday);
  });

  it("counts a second finish after a reopening", () => {
    const again = job(
      on(8),
      ["in_progress", on(8, 16)],
      ["complete", on(9)],
      ["closed", on(9, 17)],
      ["in_progress", on(10)],
      ["complete", on(11)],
      ["closed", on(11, 18)],
    );
    const m = moved([again]);
    assert.deepEqual(figures(m), [0, 1, 1, 2, 0, 0]);
    reconciles(m);
  });

  it("shows two finishes and one return as one job", () => {
    const twice = job(
      BEFORE,
      ["in_progress", on(8)],
      ["complete", on(9)],
      ["in_progress", on(9, 16)],
      ["complete", on(10)],
    );
    const m = moved([twice]);
    assert.deepEqual(figures(m), [1, 0, 1, 2, 0, 0]);
    assert.deepEqual(m.jobs, { moved: 1, finished: 1, unplaced: 0 });
    reconciles(m);
  });

  it("adds nothing for Scheduled back to Planned, or for a hold", () => {
    const planned = job(
      BEFORE,
      ["planned", BEFORE],
      ["scheduled", on(8)],
      ["planned", on(9)],
    );
    const held = job(BEFORE, ["in_progress", on(8)], ["on_hold", on(9)]);
    const m = moved([planned, held]);
    assert.deepEqual(figures(m), [2, 0, 0, 0, 0, 2]);
    assert.equal(m.jobs.moved, 0);
    reconciles(m);
  });

  it("takes one off, not two, for a job cancelled after it finished", () => {
    const m = moved([
      job(BEFORE, ["complete", on(8)], ["cancelled", on(9)]),
      job(BEFORE, ["cancelled", on(9)]),
    ]);
    assert.deepEqual(figures(m), [2, 0, 0, 1, 1, 0]);
    reconciles(m);
  });

  it("carries one day's closing into the next day's opening, whatever the dates", () => {
    const all = [
      job(BEFORE, ["in_progress", on(8)], ["complete", on(9)]),
      job(on(8), ["cancelled", on(10)]),
      job(on(9), ["complete", on(9, 18)], ["in_progress", on(12)]),
      job(on(13)),
    ];
    let before: number | null = null;
    for (let day = 7; day < 14; day++) {
      const m = moved(all, period(on(day, 6), on(day + 1, 6)));
      reconciles(m);
      if (before !== null) assert.equal(m.opening, before);
      before = m.closing;
    }
    for (const window of [
      period(),
      period(siteDayBoundary("2026-12-01", "America/Chicago"), on(31, 6)),
      period(on(9, 6), on(13, 6)),
      period(START, null),
    ])
      reconciles(moved(all, window));
  });

  it("puts a finish on the site's day across midnight and a clock change", () => {
    const day = (date: string, next: string) =>
      period(
        siteDayBoundary(date, "America/Chicago"),
        siteDayBoundary(next, "America/Chicago"),
      );
    // Clocks go back on 1 November 2026, so that site day has 25 hours.
    const sunday = day("2026-11-01", "2026-11-02");
    assert.deepEqual(sunday, {
      start: "2026-11-01T05:00:00.000Z",
      end: "2026-11-02T06:00:00.000Z",
    });
    const recorded = "2026-09-01T00:00:00.000Z";
    const created = "2026-10-01T00:00:00.000Z";
    const last = job(created, ["complete", "2026-11-02T05:59:59.999Z"]);
    const next = job(created, ["complete", "2026-11-02T06:00:00.000Z"]);
    const m = moved([last, next], sunday, recorded);
    assert.deepEqual(figures(m), [2, 0, 0, 1, 0, 1]);
    reconciles(m);
    const monday = moved(
      [last, next],
      day("2026-11-02", "2026-11-03"),
      recorded,
    );
    assert.deepEqual(figures(monday), [1, 0, 0, 1, 0, 0]);
    reconciles(monday);
  });

  it("never lets a slow phone clock finish work before it arrived", () => {
    const m = moved([job(on(8), ["complete", BEFORE, on(9)])]);
    assert.deepEqual(figures(m), [0, 1, 0, 1, 0, 0]);
    reconciles(m);
  });
});

describe("what Hum can't know", () => {
  it("gives no opening before its records start, and keeps what it saw", () => {
    const all = [job(on(9)), job(on(9), ["complete", on(10)])];
    const m = moved(all, period(), on(8));
    assert.partialDeepStrictEqual(m, {
      state: "incomplete",
      why: "before_history",
      recorded_from: on(8),
    });
    assert.deepEqual(figures(m), [null, 2, 0, 1, 0, 1]);
    assert.deepEqual(figures(moved(all, period(on(1, 6), on(7, 6)), on(8))), [
      null,
      0,
      0,
      0,
      0,
      null,
    ]);
    assert.equal(moved([], period(), START).state, "incomplete");
    assert.equal(workMovement([], period(), null).opening, null);
  });

  const zone = "America/Chicago";
  interface Days {
    created_on?: string;
    completed_on?: string;
    closed_on?: string;
  }
  const brought = (
    { created_on, completed_on, closed_on }: Days,
    status: "approved" | "closed",
  ): WorkJob => ({
    id: `job-${++jobs}`,
    status,
    events: importedWorkEvents(
      {
        created_on: created_on ?? null,
        completed_on: completed_on ?? null,
        closed_on: closed_on ?? null,
        status,
        imported_at: on(9),
      },
      zone,
    ),
  });

  it("puts imported work on its own days, never the day it was uploaded", () => {
    const m = moved([
      brought({ created_on: "2026-12-08" }, "approved"),
      brought({ created_on: "2026-11-20" }, "approved"),
      brought(
        { created_on: "2026-11-20", completed_on: "2026-11-25" },
        "closed",
      ),
      brought({ created_on: "2026-11-20", closed_on: "2026-12-08" }, "closed"),
    ]);
    assert.deepEqual(figures(m), [2, 1, 0, 1, 0, 2]);
    reconciles(m);
  });

  it("says so when imported work has no date to place it by", () => {
    const undated = brought({}, "approved");
    const m = moved([job(BEFORE), undated]);
    assert.partialDeepStrictEqual(m, {
      state: "incomplete",
      why: "unknown_dates",
      jobs: { unplaced: 1 },
    });
    assert.deepEqual(figures(m), [null, 0, 0, 0, 0, 2]);
    // From the upload on, Hum knows it was there.
    const after = moved([job(BEFORE), undated], period(on(10, 6)));
    assert.deepEqual(figures(after), [2, 0, 0, 0, 0, 2]);
    reconciles(after);

    const finished = brought({}, "closed");
    assert.deepEqual(figures(moved([finished])), [null, 0, 0, 0, 0, 0]);
    reconciles(moved([finished], period(on(10, 6))));
    // Finished before the dates, so when it arrived changes nothing.
    reconciles(moved([brought({ completed_on: "2026-11-25" }, "closed")]));
  });

  it("knows neither day when an import's own dates contradict each other", () => {
    // Brought in on 9 December, the last day it can have happened.
    const early = period(on(1, 6), on(5, 6));
    const across = period(on(4, 6), on(7, 6));
    const between = period(on(8, 6), on(9, 6));
    const after = period(on(10, 6), on(12, 6));
    const all = [early, across, between, period(), after];
    const unknownIn = (days: Days, status: "approved" | "closed" = "closed") =>
      all.map((window) => {
        const m = moved([brought(days, status)], window, "2026-10-01T00:00Z");
        if (m.state === "known") {
          reconciles(m);
          assert.equal(m.jobs.unplaced, 0);
          return false;
        }
        assert.deepEqual(
          [m.why, m.finished, m.jobs.unplaced],
          ["unknown_dates", 0, 1],
        );
        return true;
      });
    const never = [false, false, false, false, false];
    const untilImport = [true, true, true, true, false];
    const fromCreated = [false, true, true, true, false];
    const created_on = "2026-12-05";
    assert.deepEqual(
      unknownIn({ created_on, completed_on: "2026-12-04" }),
      untilImport,
      "completed before created",
    );
    assert.deepEqual(
      unknownIn({ created_on, closed_on: "2026-12-04" }),
      untilImport,
      "closed before created",
    );
    assert.deepEqual(
      unknownIn({
        created_on,
        completed_on: "2026-12-07",
        closed_on: "2026-12-04",
      }),
      untilImport,
      "closed before created, whatever the completed day",
    );
    assert.deepEqual(
      unknownIn({
        created_on,
        completed_on: "2026-12-07",
        closed_on: "2026-12-06",
      }),
      fromCreated,
      "closed before completed: created still fits both",
    );
    assert.deepEqual(
      unknownIn({ created_on, completed_on: "2026-12-10" }),
      fromCreated,
      "completed after the import",
    );
    assert.deepEqual(
      unknownIn({ created_on: "2026-12-10" }, "approved"),
      untilImport,
      "created after the import",
    );
    // These fit: same day, closed after completed, the import's own day, and a
    // closed day still to come, which says nothing against the completed one.
    for (const days of [
      { created_on, completed_on: created_on },
      { created_on, completed_on: "2026-12-06", closed_on: "2026-12-08" },
      { created_on: "2026-12-09", closed_on: "2026-12-09" },
      { created_on, completed_on: "2026-12-06", closed_on: "2026-12-20" },
    ])
      assert.deepEqual(unknownIn(days), never, JSON.stringify(days));
  });

  it("leaves out finished work untouched since before the period, even when an old move is missing", () => {
    // Its return was never recorded, so its two finishes don't follow on.
    const gap = job(
      BEFORE,
      ["complete", "2026-12-02T15:00:00.000Z"],
      ["in_progress", "2026-12-03T15:00:00.000Z"],
      ["complete", "2026-12-04T15:00:00.000Z"],
    );
    const broken = { ...gap, events: gap.events.filter((_, n) => n !== 2) };
    assert.deepEqual(figures(moved([broken])), [0, 0, 0, 0, 0, 0]);
    assert.equal(moved([broken]).jobs.unplaced, 0);
  });

  it("does not fill a gap where a move is missing", () => {
    const gap = job(BEFORE, ["complete", on(8)]);
    assert.partialDeepStrictEqual(moved([{ ...gap, status: "in_progress" }]), {
      state: "incomplete",
      why: "unknown_dates",
      opening: null,
    });
    const headless = { ...gap, events: gap.events.slice(1) };
    assert.equal(moved([headless]).opening, null);
  });
});
