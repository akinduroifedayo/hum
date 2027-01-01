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
  besideTip,
  chartAtEnds,
  endFigures,
  figureBoxes,
  gapWords,
} from "../src/reports/work/work-ends.ts";
import {
  clearedOf,
  pickedIn,
  pickersFor,
} from "../src/reports/work/work-pickers.ts";
import {
  lineNameTop,
  tipRoom,
  workPlot,
} from "../src/reports/work/work-plot.ts";
import { backTo, jobsDrawn } from "../src/reports/work/work-return.ts";
import { chartEndTip } from "../src/ui/chart-end-tip.ts";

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
/** As Geist draws them: a digit at 14px and 600, and `No record` at 12px. */
const figureWide = (text: string) => text.length * 8.75;
const NO_RECORD = 53.75;
const boxOf = ({
  text,
  left,
  top,
}: Omit<NonNullable<Figure>, "top"> & { top: number }): Box => ({
  left,
  right: left + figureWide(text),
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
  const figures = endFigures(plot, at, String, figureWide);
  const gap = gapWords(plot, at, chart.gap, NO_RECORD, figures, figureWide);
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
  // The scale, on whichever side it is, and the bars and their names.
  const scaleAt = plot.narrow ? x(chart.length) + 6 : 76;
  for (const middle of [
    ...chart.lineTicks.map(y),
    plot.mid - 44,
    plot.mid + 44,
  ])
    marks.push({
      left: scaleAt,
      right: scaleAt + 32,
      top: middle - 8,
      bottom: middle + 8,
    });
  if (!plot.narrow)
    for (const top of [65, plot.mid - 31, plot.mid + 13])
      marks.push({ left: 0, right: 90, top, bottom: top + 18 });
  for (const { from, to, came } of chart.bars)
    if (came)
      marks.push({
        left: x(from),
        right: x(to),
        top: plot.mid - came * plot.unit,
        bottom: plot.mid,
      });
  return { figures, gap, ink, marks, from, to, plot, chart, at };
}

function holds(view: ReturnType<typeof drawn>, what: string) {
  const { figures, gap, ink, marks, from, to, plot, at } = view;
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
  if (gap) {
    const words = {
      left: gap.left,
      right: gap.left + NO_RECORD,
      top: gap.top,
      bottom: gap.top + 16,
    };
    for (const box of [...ink, ...marks, start, end])
      assert.ok(!box || !touch(box, words), `no record: ${what}`);
  }
  const near = (box: Box, by: number) => ({
    left: box.left - by,
    right: box.right + by,
    top: box.top - by,
    bottom: box.bottom + by,
  });
  // A figure is left out only when no place near its end is clear.
  for (const [side, value, other] of [
    ["end", at.closing, null],
    ["start", at.opening, end],
  ] as const) {
    if (value === null || figures[side]) continue;
    const text = String(value);
    const room = to - from - 12 - figureWide(text);
    const { y } = plot;
    for (let along = 0; along <= Math.min(24, room / 2); along += 2)
      for (let down = -48; down <= 28; down += 2) {
        const left = side === "start" ? from + 6 + along : to - 6 - along;
        const top = y(value) + down;
        if (top < 0 || top + 20 > y(0) + 5) continue;
        const box = boxOf({
          text,
          left: side === "start" ? left : left - figureWide(text),
          top,
        });
        const clear =
          ![...ink, ...marks].some((each) => touch(each, near(box, 3))) &&
          !(other && touch(other, near(box, 3)));
        assert.ok(!clear, `${side} left out of a clear place: ${what}`);
      }
  }
  // And `No record`, only when nowhere over those days is.
  const { gap: none } = view.chart;
  if (!none || gap) return;
  const [first, last] = [plot.x(none.from), plot.x(none.to)];
  for (let left = plot.narrow ? 0 : first; left < last; left += 1) {
    const right = left + NO_RECORD;
    if (right <= first || right > plot.x(view.chart.length)) continue;
    for (let top = plot.y(0) - 24; top >= 32; top -= 8) {
      const box = near({ left, right, top, bottom: top + 16 }, 3);
      const clear = ![...ink, ...marks, start, end].some(
        (each) => each && touch(each, box),
      );
      assert.ok(!clear, `no record left out of ${left}, ${top}: ${what}`);
    }
  }
}

/** How wide the chart itself is in a window of each width. */
const WINDOWS = {
  320: 254,
  390: 324,
  720: 654,
  1024: 842,
  1200: 610,
  1440: 850,
} as const;
const WIDTHS = [
  ...Object.values(WINDOWS),
  ...[258, 280, 296, 358, 390, 440, 559, 560, 768, 902, 1024, 1440],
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

  it("goes just below the line when the place above is taken", () => {
    const today = "2026-12-29";
    const days = { from: "2026-12-21", to: today };
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    // A peak just before the end, as in the review's `12`.
    const peak: Closing = (day) =>
      day === today ? 12 : day >= "2026-12-25" ? 14 : 6;
    for (const [window, width] of Object.entries(WINDOWS)) {
      const view = drawn(days, days, read, today, peak, width);
      const { end } = view.figures;
      assert.ok(end, window);
      assert.equal(end.top, view.plot.y(12) + 7, window);
      holds(view, `peak ${window}`);
    }
    // A peak and then a dip take both, so it goes to the next place along.
    const both: Closing = (day) =>
      day === today ? 12 : day === "2026-12-28" ? 5 : 20;
    const view = drawn(days, days, read, today, both, 324);
    assert.ok(view.figures.end);
    holds(view, "peak and dip");
  });

  it("finds a place beside the line for a start that goes up and down", () => {
    const today = "2026-12-29";
    const days = { from: "2026-11-30", to: "2026-12-13" };
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    const path = [10, 13, 6, 5, 7, 6, 8, 9, 8, 11, 12, 14, 13, 15, 17];
    const upAndDown: Closing = (day) =>
      path[Math.max(0, (Date.parse(day) - Date.parse("2026-11-29")) / 864e5)] ??
      17;
    for (const [window, width] of Object.entries(WINDOWS)) {
      const view = drawn(days, days, read, today, upAndDown, width);
      holds(view, `up and down at ${window}`);
      const { start } = view.figures;
      assert.equal(start?.text, "10", window);
      // Still beside its own end, and level with it.
      assert.ok(start.left - view.from <= 30, window);
      assert.ok(Math.abs(start.top + 10 - view.plot.y(10)) <= 40, window);
    }
  });

  it("holds for ended dates and for a start nobody knows", () => {
    const today = "2026-12-29";
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    let shown = 0;
    for (const [window, width] of Object.entries(WINDOWS))
      for (let seed = 1; seed < 20; seed += 1)
        for (const [from, to, first] of [
          ["2026-11-30", "2026-12-13", "2026-01-01"],
          ["2026-12-01", "2026-12-20", "2026-01-01"],
          ["2026-11-30", today, "2026-12-14"],
          ["2026-12-20", today, "2026-12-24"],
          ["2026-10-06", today, "2026-01-01"],
          ["2026-10-06", today, "2026-11-12"],
        ] as const) {
          const closing: Closing = (day) =>
            day < first
              ? null
              : 12 + ((Number(day.slice(8)) * 7 * seed + seed) % 19);
          const days = { from, to };
          const view = drawn(days, days, read, today, closing, width);
          holds(view, `${from} to ${to}, ${first}, ${seed} at ${window}`);
          shown += view.figures.end ? 1 : 0;
        }
    assert.ok(shown > 100, `${shown}`);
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
    return { ...view, left: view.gap?.left };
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
            const { left, gap, plot, chart, ink, from, to } = place(
              first,
              width,
              asked,
            );
            if (left === undefined) {
              gone += 1;
              continue;
            }
            there += 1;
            const top = gap?.top ?? 0;
            const box = { left, right: left + 53.75, top, bottom: top + 16 };
            const what = `${first} ${asked.from} ${asked.to} ${width}`;
            assert.ok(chart.gap, what);
            // A narrow chart has nothing before its first day but margin.
            const edge = plot.narrow ? 0 : plot.x(chart.gap.from);
            assert.ok(box.left >= edge, what);
            assert.ok(box.right > plot.x(chart.gap.from), what);
            assert.ok(box.left < plot.x(chart.gap.to), what);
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

  it("is there at every width where it is clear", () => {
    for (const [window, width] of Object.entries(WINDOWS))
      for (let n = 1; n < 25; n += 1) {
        const first = addDays(days.from, n);
        const view = place(first, width, days, 12);
        holds(view, `${first} at ${window}`);
        assert.ok(view.left, `${first} at ${window}`);
      }
  });

  it("begins in a narrow chart's empty margin when a start cuts it short", () => {
    // Dragged, the start leaves 56px of days, and 24px before them.
    const asked = { from: "2026-12-09", to: today };
    for (const width of [WINDOWS[320], WINDOWS[390]]) {
      const view = place("2026-12-04", width, asked, 12);
      holds(view, `cut short at ${width}`);
      const { left, plot, chart, from } = view;
      assert.ok(left !== undefined && chart.gap, `${width}`);
      assert.ok(left >= 0 && left + NO_RECORD <= from - 3, `${width}`);
      assert.ok(left + NO_RECORD > plot.x(chart.gap.from), `${width}`);
    }
  });

  it("goes over a line that runs along the bottom", () => {
    for (const width of Object.values(WINDOWS)) {
      const low: Closing = (day) =>
        day < "2026-12-02" ? null : day > "2026-12-20" ? 30 : 2;
      const view = drawn(days, days, read, today, low, width);
      holds(view, `low at ${width}`);
      assert.ok(view.gap, `${width}`);
    }
  });

  it("stays in the days without one while it fits there", () => {
    for (const width of [254, 324]) {
      const { left, plot, chart } = place("2026-12-14", width);
      assert.ok(left && chart.gap);
      assert.ok(left + NO_RECORD <= plot.x(chart.gap.to));
    }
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
  const back = (record: string, all = false) => ({
    record,
    top: 300,
    all,
    where: "days",
    opener: null,
    move: { id: record, at: null, index: 0 },
    below: 0,
  });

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

describe("The line's name beside its scale (#1707)", () => {
  /** As drawn at 12px and 13px: a digit is under 7px wide, a comma under 4. */
  const tick = (value: number) =>
    [...value.toLocaleString("en-US")].reduce(
      (wide, letter) => wide + (letter === "," ? 3.3 : 6.7),
      0,
    );
  const widths = [560, 640, 760, 900, 1200];
  const steps = [1, 2, 2.5, 5].flatMap((step) =>
    [1, 10, 100, 1000, 10_000, 100_000].map((power) => step * power),
  );
  // Longer and shorter words too, for other languages.
  const names = [40, 66, 70];

  it("never lies on a figure, whatever the amounts, and stays put when clear", () => {
    let moved = 0;
    for (const step of steps.filter(Number.isInteger))
      for (const count of [1, 2, 3, 4])
        for (const width of widths)
          for (const name of names) {
            const lineTicks = Array.from(
              { length: count },
              (_, n) => (n + 1) * step,
            );
            const plot = workPlot({ length: 30, lineTicks, barTop: 10 }, width);
            const top = lineNameTop(plot, lineTicks, { name, tick });
            const lies = (at: number) =>
              lineTicks.some((value) => {
                // The figure ends 108 across, and is 16 high round its line.
                const left = Math.max(76, 108 - tick(value));
                const y = plot.y(value);
                return left < 18 + name && at < y + 8 && at + 18 > y - 8;
              });
            const what = `${lineTicks} at ${width}, name ${name}: ${top}`;
            assert.ok(!lies(top), what);
            assert.ok(top >= 0 && top + 18 <= plot.mid - 31, what);
            if (top !== 97) {
              moved += 1;
              // It goes no further than the next place between two figures.
              assert.ok(Math.abs(top - 97) <= 18, what);
            }
          }
    assert.ok(moved > 0);
  });

  it("goes just under 1,000 when that is the second of four", () => {
    const lineTicks = [500, 1000, 1500, 2000];
    const plot = workPlot({ length: 30, lineTicks, barTop: 10 }, 760);
    assert.equal(lineNameTop(plot, lineTicks, { name: 66, tick }), 114);
    const low = [20, 40, 60, 80];
    const small = workPlot({ length: 30, lineTicks: low, barTop: 10 }, 760);
    assert.equal(lineNameTop(small, low, { name: 66, tick }), 97);
  });
});

describe("The date beside a grip on its way (#1707, F3)", () => {
  it("never lies on a figure, at any width or day", () => {
    const today = "2026-12-29";
    const days = { from: "2026-11-30", to: today };
    const read = {
      as_of: "2026-12-29T13:02:00.000Z",
      time_zone: "America/Chicago",
    };
    let [covered, seen] = [0, 0];
    for (const [window, width] of Object.entries(WINDOWS))
      for (const flat of [12, 24, 30])
        for (let n = 0; n < 30; n += 1)
          for (const side of ["start", "end"] as const) {
            const day = addDays(days.from, n);
            const asked =
              side === "start"
                ? { from: day, to: today }
                : { from: days.from, to: day };
            const closing: Closing = (each) =>
              flat - (Number(each.slice(8)) % 4);
            const { figures, from, to, plot, chart, marks } = drawn(
              days,
              asked,
              read,
              today,
              closing,
              width,
            );
            const words = n % 2 ? 88 : 170;
            const spot = (clearOf: Box[]) => {
              const { left, top } = chartEndTip({
                side,
                start: from,
                end: to,
                width,
                words,
                clearOf,
                under: tipRoom(plot, chart.length),
              });
              return { left, top, right: left + words, bottom: top + 26 };
            };
            const boxes = figureBoxes(figures, figureWide);
            const tip = spot(boxes);
            if (plot.narrow)
              for (const scale of marks.filter(
                (each) => each.left === plot.x(chart.length) + 6,
              ))
                assert.ok(!touch(scale, tip), `${side} ${day} at ${window}`);
            const left = Object.values(besideTip(figures, tip, figureWide));
            for (const figure of left)
              assert.ok(
                !figure || !touch(boxOf(figure), tip),
                `${side} ${day} at ${window}`,
              );
            const hidden = boxes.length - left.filter(Boolean).length;
            covered += hidden;
            seen += boxes.length;
            // It moves only for a figure, and a figure goes only for it.
            if (!boxes.some((box) => touch(box, spot([])))) {
              assert.deepEqual(tip, spot([]));
              assert.equal(hidden, 0);
            }
          }
    assert.ok(covered > 0 && covered < seen / 4, `${covered} of ${seen}`);
  });
});
