import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, siteDayBoundary } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  type WorkBucketSize,
  workBucketDays,
} from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  dayCount,
  NO_WORK_FILTERS,
  type WorkReportRead,
  workBarSize,
} from "@hum/session/work-report";
import { type WorkPoint, workChart } from "@hum/session/work-report-chart";
import {
  chartAtEnds,
  endFigures,
  gapWords,
} from "../src/reports/work/work-ends.ts";
import {
  clearedOf,
  pickedIn,
  pickersFor,
} from "../src/reports/work/work-pickers.ts";
import { workPlot } from "../src/reports/work/work-plot.ts";
import { rowsWanted } from "../src/reports/work/work-read.ts";
import { backTo, jobsDrawn } from "../src/reports/work/work-return.ts";

type Closing = (day: string) => number | null;

/** A report whose unfinished work ends each day at `closing`. */
function reportOf(
  { from, to }: ReportDays,
  today: string,
  closing: Closing,
): DatedWorkReport {
  const cut = (a: string, b: string, size: WorkBucketSize) =>
    workBucketDays(a, b, size).map((days) => ({
      ...days,
      version: "v",
      counted_at: "",
      running: days.to === today,
      new: 1,
      returned: 0,
      finished: 1,
      cancelled: 0,
      closing: closing(days.to),
      may_be_short: [],
      records:
        closing(days.to) === null ? ("none" as const) : ("whole" as const),
    }));
  const size = workBarSize(dayCount({ from, to }));
  const opening = closing(addDays(from, -1));
  return {
    from,
    to,
    ended: to < today,
    figures: {
      state: opening === null ? "incomplete" : "known",
      why: null,
      recorded_from: null,
      opening,
      closing: closing(to),
      new: 1,
      returned: 0,
      finished: 1,
      cancelled: 0,
      jobs: { moved: 1, finished: 1, unplaced: 0 },
    },
    series: {
      version: "v",
      opening,
      sizes: [{ size, buckets: cut(from, to, size) }],
      quiet: {
        opening: closing(addDays(from, -8)),
        before: cut(addDays(from, -7), addDays(from, -1), "day"),
        after:
          addDays(to, 7) <= today
            ? cut(addDays(to, 1), addDays(to, 7), "day")
            : [],
      },
    },
  } as unknown as DatedWorkReport;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const boxOf = ({ text, left, top }: NonNullable<Figure>): Box => ({
  left,
  right: left + text.length * 9,
  top,
  bottom: top + 20,
});
type Figure = ReturnType<typeof endFigures>["start"];
const touch = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The chart as drawn, checked by walking its lines instead of by algebra. */
function drawn(
  days: ReportDays,
  asked: ReportDays,
  read: Pick<WorkReportRead, "as_of" | "time_zone">,
  today: string,
  closing: Closing,
  width: number,
) {
  const report = reportOf(days, today, closing);
  const chart = workChart(read, report);
  const plot = workPlot(chart, width);
  const at = chartAtEnds(chart, report, asked, today);
  const { x, y, foot } = plot;
  const figures = endFigures(plot, at, String);
  const ink: Box[] = [];
  const walk = (points: readonly WorkPoint[]) =>
    points.forEach((b, n) => {
      const a = points[n - 1];
      if (!a || a.value === null || b.value === null) return;
      const [x1, y1, x2, y2] = [x(a.at), y(a.value), x(b.at), y(b.value)];
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
      for (let k = 0; k <= steps; k += 1) {
        const [px, py] = [
          x1 + ((x2 - x1) * k) / steps,
          y1 + ((y2 - y1) * k) / steps,
        ];
        ink.push({
          left: px - 0.9,
          right: px + 0.9,
          top: py - 0.9,
          bottom: py + 0.9,
        });
      }
    });
  for (const part of [at.before, at.line, at.after]) walk(part);
  const [from, to] = [x(at.start), x(at.end)];
  const marks: Box[] = [
    { left: from - 1, right: from + 1, top: 0, bottom: foot },
    { left: to - 1, right: to + 1, top: 0, bottom: foot },
    { left: from - 20, right: from, top: 0, bottom: 28 },
    { left: to, right: to + 20, top: 0, bottom: 28 },
  ];
  if (at.closing !== null)
    marks.push({
      left: to - 4,
      right: to + 4,
      top: y(at.closing) - 4,
      bottom: y(at.closing) + 4,
    });
  return { figures, ink, marks, from, to, plot, chart, at };
}

function holds(
  { figures, ink, marks, from, to }: ReturnType<typeof drawn>,
  what: string,
) {
  const [start, end] = [figures.start, figures.end].map(
    (each) => each && boxOf(each),
  );
  for (const [side, box] of [
    ["start", start],
    ["end", end],
  ] as const) {
    if (!box) continue;
    assert.ok(!ink.some((dot) => touch(dot, box)), `${side} on line: ${what}`);
    assert.ok(!marks.some((m) => touch(m, box)), `${side} on a mark: ${what}`);
    assert.ok(box.left >= from && box.right <= to, `${side} outside: ${what}`);
  }
  if (start && end) {
    assert.ok(!touch(start, end), `both: ${what}`);
    assert.ok(start.left < end.left, `swapped: ${what}`);
  }
}

const WIDTHS = [
  258, 280, 296, 320, 358, 390, 440, 559, 560, 640, 768, 848, 902, 1024, 1440,
];

describe("The figures at the ends, on every kind of day (#1707, F3 and F4)", () => {
  const zones = [
    // Ordinary days, then the 23 and 25 hour days of 2026.
    ["America/Chicago", ["2026-12-29", "2026-03-08", "2026-11-01"]],
    ["Europe/Berlin", ["2026-12-29", "2026-03-29", "2026-10-25"]],
    ["Asia/Kolkata", ["2026-12-29"]],
  ] as const;
  const hours = ["00:05", "01:00", "03:59", "04:00", "12:00", "23:59"];
  const shapes: Record<string, (today: string) => Closing> = {
    rise: (today) => (day) => (day < today ? 29 : 34),
    fall: (today) => (day) => (day < today ? 34 : 29),
    same: () => () => 30,
    "small rise": (today) => (day) => (day < today ? 3 : 4),
    zero: (today) => (day) => (day < today ? 0 : 1),
  };

  it("holds for today alone, at every hour, zone and width", () => {
    let shown = 0;
    let days = 0;
    for (const [time_zone, todays] of zones)
      for (const today of todays) {
        const length =
          (Date.parse(siteDayBoundary(addDays(today, 1), time_zone)) -
            Date.parse(siteDayBoundary(today, time_zone))) /
          36e5;
        days += length === 24 ? 0 : 1;
        for (const hour of hours) {
          // The clock on the wall, whatever the day's own length.
          const as_of = instantOf(today, hour, time_zone);
          for (const [name, shape] of Object.entries(shapes))
            for (const width of WIDTHS) {
              const one = { from: today, to: today };
              const view = drawn(
                one,
                one,
                { as_of, time_zone },
                today,
                shape(today),
                width,
              );
              holds(view, `${time_zone} ${today} ${hour} ${name} ${width}`);
              shown += view.figures.start || view.figures.end ? 1 : 0;
            }
        }
      }
    assert.equal(days, 4);
    // Late in the day there is room, so the rule isn't only "leave it out".
    assert.ok(shown > 0);
  });

  it("holds with either end moved to any day of 30", () => {
    const today = "2026-12-29";
    const days = { from: "2026-11-30", to: today };
    const read = {
      as_of: "2026-12-29T09:30:00.000Z",
      time_zone: "America/Chicago",
    };
    // Up and down by a different amount each day.
    const jagged: Closing = (day) =>
      12 + ((Number(day.slice(8)) * 7 + Number(day.slice(5, 7))) % 19);
    for (const width of WIDTHS)
      for (let n = 0; n < 30; n += 1) {
        const day = addDays(days.from, n);
        for (const asked of [
          { from: day, to: today },
          { from: days.from, to: day },
          { from: day, to: day },
        ])
          holds(
            drawn(days, asked, read, today, jagged, width),
            `${asked.from} to ${asked.to} at ${width}`,
          );
      }
  });

  it("still shows both on the boards' ordinary 30 days", () => {
    const today = "2026-12-29";
    const days = { from: "2026-11-30", to: today };
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    // Board P1: 18 to start, 28 now, by way of 14 and 17.
    const path =
      "18,16,17,18,17,17,17,17,15,15,16,17,15,17,17,17,20,20,18,19,19,21,22,23,24,22,22,22,24,26,28".split(
        ",",
      );
    const board: Closing = (day) => {
      const n = Math.round(
        (Date.parse(day) - Date.parse(days.from)) / 864e5 + 1,
      );
      return Number(path[Math.max(0, n)] ?? 18);
    };
    for (const width of [848, 902, 735, 324]) {
      const { figures } = drawn(days, days, read, today, board, width);
      assert.equal(figures.start?.text, "18", `start at ${width}`);
      assert.equal(figures.end?.text, "28", `end at ${width}`);
    }
  });

  it("leaves out a figure the line runs through", () => {
    const today = "2026-12-29";
    const days = { from: "2026-12-21", to: today };
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    // A peak just before the end, as in the review's `12`.
    const peak: Closing = (day) =>
      day === today ? 12 : day >= "2026-12-27" ? 15 : 6;
    const view = drawn(days, days, read, today, peak, 324);
    assert.equal(view.figures.end, null);
    holds(view, "peak");
  });
});

describe("`No record` on the chart (#1707, F2)", () => {
  const today = "2026-12-29";
  const read = {
    as_of: "2026-12-29T13:02:00.000Z",
    time_zone: "America/Chicago",
  };
  const days = { from: "2026-11-30", to: today };
  const place = (first: string, width: number, asked = days, least = 2) => {
    const view = drawn(
      days,
      asked,
      read,
      today,
      (day) => (day < first ? null : least + Number(day.slice(8)) / 3),
      width,
    );
    const { plot, at, chart, figures } = view;
    return {
      ...view,
      left: gapWords(plot, at, chart.gap, "No record", figures)?.left,
    };
  };

  it("is clear inside the days without one, or not there", () => {
    let [there, gone] = [0, 0];
    for (const width of WIDTHS)
      for (const first of ["2026-12-02", "2026-12-06", "2026-12-14"])
        for (let n = 0; n < 30; n += 1) {
          const day = addDays(days.from, n);
          for (const asked of [
            days,
            { from: day, to: today },
            { from: days.from, to: day },
          ]) {
            const { left, plot, chart, ink, from, to } = place(
              first,
              width,
              asked,
            );
            if (left === undefined) {
              gone += 1;
              continue;
            }
            there += 1;
            const box = {
              left,
              right: left + 54,
              top: plot.y(0) - 24,
              bottom: plot.y(0) - 8,
            };
            const what = `${first} ${asked.from} ${asked.to} ${width}`;
            assert.ok(chart.gap, what);
            assert.ok(box.left >= plot.x(chart.gap.from), what);
            assert.ok(box.left < plot.x(chart.gap.to), what);
            // In a narrow chart it never runs under the line either.
            if (plot.narrow)
              assert.ok(
                !ink.some(
                  (dot) => dot.left < box.right && dot.right > box.left,
                ),
                what,
              );
            assert.ok(!ink.some((dot) => touch(dot, box)), what);
            for (const line of [from, to])
              assert.ok(line + 1 <= box.left || line - 1 >= box.right, what);
          }
        }
    assert.ok(there > 0 && gone > 0);
  });

  it("stays where it was on a wide chart, unless something is there", () => {
    // The line starts well above the words, as in the review.
    for (const width of [735, 848, 902])
      for (const first of ["2026-12-02", "2026-12-03", "2026-12-14"]) {
        const { left, plot, chart } = place(first, width, days, 12);
        assert.equal(
          left,
          plot.x(chart.gap?.from ?? -1) + 8,
          `${first} ${width}`,
        );
      }
  });

  it("is there in a narrow chart that has room for it", () => {
    assert.ok(place("2026-12-14", 324).left);
    assert.equal(place("2026-12-02", 258).left, undefined);
  });
});

/** The instant a wall clock shows `hour` on `day`. */
function instantOf(day: string, hour: string, timeZone: string): string {
  const [h, m] = hour.split(":").map(Number);
  const wall = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const start = Date.parse(siteDayBoundary(day, timeZone));
  for (let k = -1; k <= 1; k += 1) {
    const at = start + ((h ?? 0) + k) * 36e5 + (m ?? 0) * 6e4;
    if (at >= start && wall.format(at) === hour)
      return new Date(at).toISOString();
  }
  throw new Error(`no ${hour} on ${day} in ${timeZone}`);
}

describe("Back to the job a person opened (#1707, F1)", () => {
  const rows = Array.from({ length: 250 }, (_, n) => `job${n + 1}`);
  const back = (record: string, all = false) => ({ record, top: 300, all });

  it("draws the row at once, wherever it is in the list kept", () => {
    for (const n of [1, 10, 11, 26, 100, 101, 250])
      for (const fit of [10, 14]) {
        const drawn = jobsDrawn(rows, fit, false, back(`job${n}`));
        assert.ok(drawn >= n, `${n} of ${drawn}`);
        assert.equal(drawn, n > fit ? 250 : fit);
      }
  });

  it("draws the whole list again when it was open, and no more when not", () => {
    assert.equal(jobsDrawn(rows, 10, false, back("job3", true)), 250);
    assert.equal(jobsDrawn(rows, 10, false, back("job3")), 10);
    assert.equal(jobsDrawn(rows, 10, false, null), 10);
    assert.equal(jobsDrawn(rows, 10, true, null), 250);
    assert.equal(jobsDrawn(rows.slice(0, 4), 10, false, null), 4);
  });

  it("calls the row gone only once the list has been read since", () => {
    assert.equal(backTo(back("job120"), rows, false), "there");
    assert.equal(backTo(back("job120"), rows, true), "there");
    assert.equal(backTo(back("job999"), rows, false), "waiting");
    assert.equal(backTo(back("job1"), [], false), "waiting");
    assert.equal(backTo(back("job999"), rows, true), "gone");
  });

  it("reads as far down as before, and further if work has moved", () => {
    const was = { key: "v1", selection: "days", rows };
    const same = { key: "v1", selection: "days" };
    const moved = { key: "v2", selection: "days" };
    assert.equal(rowsWanted(was, same, true), 250);
    assert.equal(rowsWanted(was, same, false), 250);
    assert.equal(rowsWanted(was, moved, true), 251);
    // Without a job to go back to, new figures start the list again.
    assert.equal(rowsWanted(was, moved, false), 0);
    assert.equal(rowsWanted(was, { key: "x", selection: "week" }, true), 0);
    assert.equal(rowsWanted(null, same, true), 0);
  });
});

describe("The filter fields (#1707, F6)", () => {
  const none = NO_WORK_FILTERS;
  const asset = { ...none, asset: "a" };
  const both = { ...asset, priority: "2" };
  const start = { filters: none, round: 0 };

  it("stay through each choice and each removal made in them", () => {
    let seen = start;
    for (const next of [asset, both, asset, none]) {
      seen = pickedIn(seen, next);
      assert.equal(pickersFor(seen, { ...next }), seen);
      assert.equal(seen.round, 0);
    }
  });

  it("start again on Clear filters, so half-typed text goes", () => {
    const seen = clearedOf(pickedIn(start, asset), none);
    assert.equal(pickersFor(seen, none).round, 1);
  });

  it("start again when Back or a link sets the filters", () => {
    const seen = pickedIn(start, asset);
    const after = pickersFor(seen, none);
    assert.deepEqual(after, { filters: none, round: 1 });
    // Forward to the same choice is from outside too.
    assert.equal(pickersFor(after, asset).round, 2);
  });
});
