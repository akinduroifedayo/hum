import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import { addDays, daysBetween } from "../src/schedule.ts";
import {
  type WorkBucketSize,
  workBucketDays,
  workMovementKinds,
} from "../src/work-movement.ts";
import {
  type DatedWorkReport,
  dayCount,
  drawnDays,
  moveWorkEnd,
  NO_WORK_FILTERS,
  parseWorkMoves,
  parseWorkReport,
  shiftWorkDates,
  type WorkBucketRead,
  type WorkMoveRead,
  type WorkReportRead,
  workBarSize,
  workDays,
  workEndKey,
  workEndLimits,
  workEndMenu,
  workMovesQuery,
  workReportQuery,
  workRowSize,
} from "../src/work-report.ts";
import {
  barTopFor,
  chosenRoom,
  dayPart,
  labelsThatFit,
  lineTicksFor,
  workChart,
} from "../src/work-report-chart.ts";
import {
  plainText,
  workDatesText,
  workDaysAt,
  workEndTip,
  workEndTitle,
  workFigure,
  workFigureName,
  workFileRows,
  workHeadline,
  workJobsCounts,
  workJobsEmpty,
  workJobsTitle,
  workNote,
  workNow,
  workPath,
  workRowText,
  workShowAllText,
  workStatusText,
  workSum,
  workWhy,
} from "../src/work-report-words.ts";

const ZONE = "America/Chicago";
/** Tue 29 Dec 2026, 07:02 at the site. */
const NOW = "2026-12-29T13:02:00.000Z";
const TODAY = "2026-12-29";

/** What moved each day from 23 Nov to 29 Dec: new, returned, finished, cancelled. */
const FIRST = "2026-11-23";
const CAME =
  "2,2,1,2,3,0,0,2,2,1,3,2,1,0,2,1,4,1,2,2,1,4,2,2,3,2,1,0,2,1,2,2,1,3,1,2,0"
    .split(",")
    .map(Number);
const WENT =
  "1,1,0,3,4,0,0,4,3,1,2,0,3,1,2,0,1,1,4,1,2,1,2,1,2,1,2,0,2,2,2,1,0,0,0,1,0"
    .split(",")
    .map(Number);

const at = (days: readonly number[], from: string, to: string) =>
  days
    .slice(Math.max(0, daysBetween(FIRST, from)), daysBetween(FIRST, to) + 1)
    .reduce((sum, n) => sum + n, 0);
const unfinishedAfter = (day: string) =>
  17 + at(CAME, FIRST, day) - at(WENT, FIRST, day);

/** The answer Hum gives for those days, with records starting on `recorded`. */
function answer(
  from: string,
  to: string,
  { recorded = null as string | null, unplaced = 0 } = {},
): WorkReportRead & { report: DatedWorkReport } {
  const bucket = (days: { from: string; to: string }): WorkBucketRead => {
    const none = recorded !== null && days.to < recorded;
    const first =
      recorded !== null && recorded > days.from ? recorded : days.from;
    return {
      ...days,
      version: `v:${days.from}`,
      counted_at: NOW,
      running: days.to === TODAY,
      new: none ? null : at(CAME, first, days.to),
      returned: none ? null : 0,
      finished: none ? null : at(WENT, first, days.to),
      cancelled: none ? null : 0,
      closing: none ? null : unfinishedAfter(days.to),
      may_be_short: [],
      records: none
        ? "none"
        : recorded !== null && recorded > days.from
          ? "part"
          : "whole",
    };
  };
  const cut = (days: { from: string; to: string }, size: WorkBucketSize) =>
    workBucketDays(days.from, days.to, size).map(bucket);
  const days = dayCount({ from, to });
  const known = recorded === null || recorded <= from;
  const whole = bucket({ from, to });
  const ended = to < TODAY;
  const afterTo = addDays(to, 7) < TODAY ? addDays(to, 7) : TODAY;
  const opening = known ? unfinishedAfter(addDays(from, -1)) : null;
  return {
    as_of: NOW,
    time_zone: ZONE,
    report: {
      from,
      to,
      ended,
      figures: {
        state: known && !unplaced ? "known" : "incomplete",
        why: known ? (unplaced ? "unknown_dates" : null) : "before_history",
        recorded_from: recorded && `${recorded}T14:00:00.000Z`,
        opening,
        closing: whole.closing,
        new: whole.new ?? 0,
        returned: 0,
        finished: whole.finished ?? 0,
        cancelled: 0,
        jobs: {
          moved: 63,
          finished: Math.max(0, (whole.finished ?? 0) - 1),
          unplaced,
        },
      },
      series: {
        version: "v",
        opening,
        sizes: [...new Set([workBarSize(days), workRowSize(days)])].map(
          (size) => ({ size, buckets: cut({ from, to }, size) }),
        ),
        quiet: {
          opening: known ? unfinishedAfter(addDays(from, -8)) : null,
          before: cut(
            { from: addDays(from, -7), to: addDays(from, -1) },
            "day",
          ),
          after: ended ? cut({ from: addDays(to, 1), to: afterTo }, "day") : [],
        },
      },
    },
    now: {
      as_of: NOW,
      unfinished: 28,
      overdue: 13,
      on_hold: 5,
      awaiting_sign_off: 6,
      backlog: 12,
      locked_plan: { finished: 1, planned: 14 },
    },
  };
}
const MONTH = answer("2026-11-30", TODAY);
const ENDED = answer("2026-11-30", "2026-12-13");
const EARLY = answer("2026-11-30", TODAY, { recorded: "2026-12-03" });

/** The same answer with other figures. */
const withFigures = (
  read: typeof MONTH,
  figures: Partial<DatedWorkReport["figures"]>,
): DatedWorkReport => ({
  ...read.report,
  figures: { ...read.report.figures, ...figures },
});
const days = workDaysAt(MONTH);

describe("which dates and which sizes", () => {
  it("turns each preset into site days", () => {
    const of = (dates: Parameters<typeof workDays>[0]) => {
      const { from, to } = workDays(dates, TODAY);
      return `${from} ${to}`;
    };
    assert.equal(of("days30"), `2026-11-30 ${TODAY}`);
    assert.equal(of("today"), `${TODAY} ${TODAY}`);
    assert.equal(of("week"), `2026-12-28 ${TODAY}`);
    assert.equal(of("month"), `2026-12-01 ${TODAY}`);
    assert.equal(of("days84"), `2026-10-07 ${TODAY}`);
    assert.equal(of("year"), `2026-01-01 ${TODAY}`);
    assert.equal(
      of({ from: "2026-12-01", to: "2026-12-02" }),
      "2026-12-01 2026-12-02",
    );
  });

  it("changes size after 45 days and 26 weeks for bars, 14 days and 12 weeks for rows", () => {
    assert.deepEqual([1, 45, 46, 182, 183, 366].map(workBarSize), [
      "day",
      "day",
      "week",
      "week",
      "month",
      "month",
    ]);
    assert.deepEqual([1, 14, 15, 84, 85, 366].map(workRowSize), [
      "day",
      "day",
      "week",
      "week",
      "month",
      "month",
    ]);
  });

  it("asks for each size once, and for quiet days beside every size", () => {
    const query = (dates: Parameters<typeof workDays>[0]) =>
      workReportQuery({ dates, filters: NO_WORK_FILTERS }, TODAY);
    assert.equal(
      query("days30"),
      "days=30&compare=none&series=day%2Cweek&quiet_days=7",
    );
    assert.equal(query("today"), "days=1&compare=none&series=day&quiet_days=7");
    assert.equal(
      query("year"),
      "unit=year&compare=none&series=month&quiet_days=7",
    );
    assert.equal(
      workReportQuery(
        {
          dates: { from: "2026-12-01", to: "2026-12-07" },
          filters: { ...NO_WORK_FILTERS, priority: "1" },
        },
        TODAY,
      ),
      "from=2026-12-01&to=2026-12-07&priority=1&compare=none&series=day&quiet_days=7",
    );
  });

  it("opens a row with its own version and the time the figures were read", () => {
    assert.equal(
      workMovesQuery({
        stretch: { from: "2026-12-21", to: "2026-12-27", version: "a b" },
        asOf: NOW,
        filters: { ...NO_WORK_FILTERS, asset: "A" },
        kind: "finished",
        cursor: null,
      }),
      `from=2026-12-21&to=2026-12-27&asset=A&kind=finished&as_of=${encodeURIComponent(NOW)}&version=a+b&limit=100`,
    );
  });
});

describe("how far each end can go", () => {
  const limits = (read: typeof MONTH, recorded: string | null = null) =>
    workEndLimits({
      dates: read.report,
      drawn: drawnDays(read.report),
      recorded,
      today: TODAY,
    });

  it("stops at the chart's edge, today and the other end", () => {
    const month = limits(MONTH);
    assert.deepEqual(month, {
      start: { min: "2026-11-23", max: TODAY },
      end: { min: "2026-11-30", max: TODAY },
    });
    assert.deepEqual(limits(ENDED).end, {
      min: "2026-11-30",
      max: "2026-12-20",
    });
    const move = (end: "start" | "end", day: string) =>
      Object.values(moveWorkEnd(MONTH.report, end, day, month)).join(" ");
    assert.equal(move("start", "2026-01-01"), `2026-11-23 ${TODAY}`);
    assert.equal(move("start", "2027-01-01"), `${TODAY} ${TODAY}`);
    assert.equal(move("end", "2026-01-01"), "2026-11-30 2026-11-30");
    assert.equal(move("end", "2027-01-01"), `2026-11-30 ${TODAY}`);
  });

  it("stops the start at the first record, and never moves it there by itself", () => {
    assert.equal(limits(MONTH, "2026-11-27").start.min, "2026-11-27");
    // Dates that began before the first record can only be brought closer.
    assert.equal(limits(EARLY, "2026-12-03").start.min, "2026-11-30");
  });

  it("lets both ends out by a week beside month bars", () => {
    const months = answer("2026-02-10", "2026-11-20");
    const { start, end } = limits(months);
    assert.equal(start.min, "2026-02-03");
    assert.equal(end.max, "2026-11-27");
  });

  it("moves by keys: a day, a week with Shift, and the limits", () => {
    const { start } = limits(MONTH);
    const to = (key: string, shift = false) =>
      workEndKey(key, shift, "2026-11-30", start);
    assert.equal(to("ArrowLeft"), "2026-11-29");
    assert.equal(to("ArrowRight"), "2026-12-01");
    assert.equal(to("ArrowLeft", true), "2026-11-23");
    assert.equal(to("ArrowRight", true), "2026-12-07");
    assert.equal(to("Home"), "2026-11-23");
    assert.equal(to("End"), TODAY);
    assert.equal(to("a"), null);
  });

  it("turns off the menu rows that would pass a limit", () => {
    const off = (day: string, end: "start" | "end") =>
      workEndMenu(day, limits(MONTH)[end])
        .filter((row) => row.off)
        .map(({ id }) => id);
    assert.deepEqual(off(TODAY, "end"), ["day_later", "week_later"]);
    assert.deepEqual(off("2026-11-30", "start"), []);
    assert.deepEqual(off("2026-11-24", "start"), ["week_earlier"]);
  });

  it("shifts both dates by their own length, never past today", () => {
    const week = { from: "2026-12-14", to: "2026-12-20" };
    assert.deepEqual(shiftWorkDates(week, "earlier", TODAY), {
      from: "2026-12-07",
      to: "2026-12-13",
    });
    assert.deepEqual(
      shiftWorkDates({ from: "2026-12-20", to: "2026-12-26" }, "later", TODAY),
      { from: "2026-12-23", to: TODAY },
    );
    assert.equal(
      shiftWorkDates({ from: "2026-12-28", to: TODAY }, "later", TODAY),
      null,
    );
  });
});

describe("the chart", () => {
  const chart = workChart(MONTH, MONTH.report);

  it("draws a quiet week, the dates, and part of today", () => {
    assert.equal(chart.length, 37);
    assert.equal(chart.start, 7);
    assert.equal(chart.end, 36 + dayPart(NOW, ZONE));
    assert.deepEqual(chart.before[0], { at: 0, value: 17 });
    assert.deepEqual(chart.before.at(-1), { at: 7, value: 18 });
    assert.deepEqual(chart.line[0], { at: 7, value: 18 });
    assert.deepEqual(chart.line.at(-1), { at: chart.end, value: 28 });
    assert.equal(chart.bars.filter(({ quiet }) => quiet).length, 7);
    assert.deepEqual(chart.lineTicks, [10, 20, 30]);
    assert.equal(chart.barTop, 4);
    assert.equal(chart.gap, null);
  });

  it("labels each week, the newest strongest", () => {
    const text = ({ labels }: typeof chart) =>
      labels.map(({ day, latest }) => day.slice(5) + (latest ? "!" : ""));
    assert.deepEqual(text(chart), [
      "11-23",
      "11-30",
      "12-07",
      "12-14",
      "12-21",
      "12-28!",
    ]);
    // Ended: the last day drawn is named too, and nothing is the newest.
    assert.deepEqual(text(workChart(ENDED, ENDED.report)), [
      "11-23",
      "11-30",
      "12-07",
      "12-14",
      "12-20",
    ]);
    assert.deepEqual(
      labelsThatFit(chart.labels, 3, 30).map(({ day }) => day),
      ["2026-11-30", "2026-12-14", "2026-12-28"],
    );
  });

  it("keeps the newest day, and the rest as their own words have room", () => {
    // A week is 21 wide here. One day's words take the room of two others.
    const room = ({ day }: { day: string }) => (day === "2026-12-14" ? 40 : 20);
    assert.deepEqual(
      labelsThatFit(chart.labels, 3, room).map(({ day }) => day),
      ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-21", "2026-12-28"],
    );
  });

  it("keeps the newest day where its words had to go, and none they reach", () => {
    // It starts a week and a bit before its own day.
    const from = chart.labels.at(-1)!.at - 8;
    assert.deepEqual(
      labelsThatFit(chart.labels, 3, 18, from).map(({ day }) => day),
      ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-28"],
    );
  });

  it("draws quiet days after dates that ended", () => {
    const ended = workChart(ENDED, ENDED.report);
    assert.equal(ended.end, 21);
    assert.equal(ended.after.length, 8);
    assert.deepEqual(ended.after[0], { at: 21, value: 17 });
    assert.equal(ended.length, 28);
  });

  it("leaves a gap where there is no record, with nothing drawn as zero", () => {
    const early = workChart(EARLY, EARLY.report);
    assert.deepEqual(early.gap, { from: 0, to: 3 });
    assert.equal(early.before.length, 0);
    assert.deepEqual(
      early.line.slice(0, 5).map(({ value }) => value),
      [null, null, null, null, 16],
    );
    assert.deepEqual(
      early.bars.slice(0, 4).map(({ came }) => came),
      [null, null, null, 3],
    );
  });

  it("sits a chosen week under its own days", () => {
    assert.deepEqual(
      chosenRoom(chart, { from: "2026-12-21", to: "2026-12-27" }),
      { from: 28, to: 35 },
    );
  });

  it("settles a dragged end on whole days", () => {
    const { dayAt } = chart.axis;
    assert.equal(dayAt("start", 7), "2026-11-30");
    assert.equal(dayAt("start", 14.4), "2026-12-07");
    assert.equal(dayAt("start", 14.6), "2026-12-08");
    // Today ends where its line stops, not at the end of the day.
    assert.equal(dayAt("end", chart.end), TODAY);
    assert.equal(dayAt("end", 36), "2026-12-28");
    assert.equal(dayAt("end", 21), "2026-12-13");
    assert.equal(dayAt("end", 8), "2026-11-30");
  });

  it("settles on days inside weeks and months too", () => {
    const weeks = answer("2026-10-14", TODAY);
    const byWeek = workChart(weeks, weeks.report);
    assert.equal(byWeek.axis.dayAt("start", byWeek.start), "2026-10-14");
    assert.equal(
      byWeek.axis.dayAt("start", byWeek.start + 1 / 7),
      "2026-10-15",
    );
    // A short first week takes the room of its days; the running one a whole week.
    const [first] = byWeek.bars.filter(({ quiet }) => !quiet);
    assert.ok(first && Math.abs(first.to - first.from - 5 / 7) < 1e-9);
    assert.ok(Math.abs(byWeek.length - 89 / 7) < 1e-9);

    const year = answer("2026-01-01", TODAY);
    year.report.series.quiet = null;
    const byMonth = workChart(year, year.report);
    assert.equal(byMonth.length, 12);
    assert.equal(byMonth.labels.length, 12);
    for (const day of ["2026-01-01", "2026-02-28", "2026-03-01", "2026-12-29"])
      assert.equal(byMonth.axis.dayAt("start", byMonth.axis.startOf(day)), day);
    assert.equal(byMonth.axis.dayAt("end", byMonth.end), TODAY);
    assert.equal(
      byMonth.axis.dayAt("end", byMonth.axis.endOf("2026-02-28")),
      "2026-02-28",
    );
  });

  it("keeps quiet days out of the month bars, their labels and their scale", () => {
    const months = answer("2026-02-10", "2026-11-20");
    const quiet = months.report.series.quiet;
    assert.ok(quiet?.before[0]);
    // A busy day outside the dates may not stretch the bars' scale.
    quiet.before[0].new = 900;
    const chart = workChart(months, months.report);
    assert.equal(chart.bars.length, 10);
    assert.ok(chart.bars.every((bar) => !bar.quiet));
    assert.ok(chart.barTop < 900);
    assert.equal(chart.labels[0]?.day, "2026-02-10");
    assert.equal(chart.labels.length, 10);
    // The week either side is on the line, and has room to drag into.
    assert.equal(chart.before.length, 8);
    assert.equal(chart.after.length, 8);
    assert.ok(chart.start > 0 && chart.end < chart.length);
    assert.equal(chart.axis.dayAt("end", chart.length), "2026-11-27");
  });

  it("measures today by the site's own hours when the clocks change", () => {
    // 1 Nov 2026 has 25 hours in Chicago, 8 Mar 23.
    assert.equal(dayPart("2026-11-01T17:30:00.000Z", ZONE), 12.5 / 25);
    assert.equal(dayPart("2026-03-08T16:30:00.000Z", ZONE), 10.5 / 23);
    assert.equal(dayPart("2026-12-29T06:00:00.000Z", ZONE), 0);
  });

  it("picks round scales", () => {
    assert.deepEqual(lineTicksFor(0), [1]);
    assert.deepEqual(lineTicksFor(3), [1, 2, 3]);
    assert.deepEqual(lineTicksFor(83), [25, 50, 75, 100]);
    assert.deepEqual(lineTicksFor(1013), [500, 1000, 1500]);
    assert.deepEqual([0, 4, 7, 208, 1000].map(barTopFor), [1, 4, 8, 250, 1000]);
  });
});

describe("what each state says", () => {
  const said = (report: DatedWorkReport, at = days) => {
    const why = workWhy(report, at);
    const sum = workSum(report, at);
    return {
      headline: workHeadline(report, at),
      why: why && plainText(why),
      sum: [
        `${sum.start.figure} ${sum.start.words}`,
        ...sum.moves.map(
          ({ sign, figure, words }) =>
            `${sign ? `${sign} ` : ""}${figure} ${words}`,
        ),
        `${sum.known ? "= " : ""}${sum.end.figure} ${sum.end.words}`,
      ].join(" "),
      note: workNote(report, at),
    };
  };

  it("dates that end today", () => {
    const report = withFigures(MONTH, {
      new: 50,
      returned: 2,
      finished: 40,
      cancelled: 2,
      jobs: { moved: 63, finished: 39, unplaced: 0 },
    });
    assert.deepEqual(said(report), {
      headline: "28 unfinished, up 10",
      why: "Since Mon 30 Nov, 52 came in and 42 went out",
      sum: "18 at the start + 50 new + 2 returned − 40 finished − 2 cancelled = 28 now",
      note: "94 moves by 63 jobs. 40 finishes by 39 jobs: one finished twice.",
    });
    assert.deepEqual(
      workWhy(report, days)?.filter(({ strong }) => strong),
      [
        { text: "52 came in", strong: true },
        { text: "42 went out", strong: true },
      ],
    );
  });

  it("dates that ended earlier", () => {
    const report = withFigures(ENDED, {
      new: 23,
      returned: 1,
      finished: 24,
      cancelled: 1,
      jobs: { moved: 34, finished: 23, unplaced: 0 },
    });
    assert.deepEqual(said(report), {
      headline: "17 unfinished on 13 Dec, down 1",
      why: "In those 14 days, 24 came in and 25 went out",
      sum: "18 at the start + 23 new + 1 returned − 24 finished − 1 cancelled = 17 at the end of 13 Dec",
      note: "49 moves by 34 jobs. 24 finishes by 23 jobs: one finished twice.",
    });
  });

  it("a year, with repeat finishes", () => {
    const report = withFigures(answer("2026-01-01", TODAY), {
      opening: 64,
      closing: 76,
      new: 2115,
      returned: 112,
      finished: 2157,
      cancelled: 58,
      jobs: { moved: 2164, finished: 2061, unplaced: 0 },
    });
    assert.deepEqual(said(report), {
      headline: "76 unfinished, up 12",
      why: "Since Thu 1 Jan, 2,227 came in and 2,215 went out",
      sum: "64 at the start + 2,115 new + 112 returned − 2,157 finished − 58 cancelled = 76 now",
      note: "4,442 moves by 2,164 jobs. 2,157 finishes by 2,061 jobs: 96 were repeat finishes.",
    });
  });

  it("dates that began before Hum's records claim no change and no sum", () => {
    const report = withFigures(EARLY, {
      new: 45,
      returned: 2,
      finished: 33,
      cancelled: 1,
      jobs: { moved: 55, finished: 32, unplaced: 0 },
    });
    assert.deepEqual(said(report, workDaysAt(EARLY)), {
      headline: "28 unfinished",
      why: "Since Thu 3 Dec, 47 came in and 34 went out",
      sum: "Not known at the start 45 new 2 returned 33 finished 1 cancelled 28 now",
      note: "Opening balance isn’t known before Thu 3 Dec. Moves are counted from then: 81 moves by 55 jobs, 33 finishes by 32 jobs.",
    });
  });

  it("work orders with no usable date", () => {
    const at = answer("2026-11-30", TODAY, { unplaced: 3 });
    const report = withFigures(at, { opening: null, closing: null });
    const { headline, sum, note } = said(report);
    assert.equal(headline, "52 came in, 42 went out");
    assert.equal(
      sum,
      "Not known at the start 52 new 0 returned 42 finished 0 cancelled Not known now",
    );
    assert.match(note ?? "", /3 work orders have no usable date\.$/);
    assert.match(
      workNote(
        withFigures(at, { jobs: { moved: 1, finished: 0, unplaced: 1 } }),
        days,
      ) ?? "",
      /1 work order has no usable date\.$/,
    );
  });

  it("never writes a kind it can't count as 0", () => {
    const at = answer("2026-11-30", TODAY, { unplaced: 1 });
    for (const { buckets } of at.report.series.sizes)
      for (const bucket of buckets) {
        bucket.returned = null;
        bucket.may_be_short = ["returned"];
      }
    const { moves } = workSum(at.report, days);
    assert.deepEqual(
      moves.map(({ figure }) => figure),
      ["52", "Not known", "42", "0"],
    );
    assert.equal(workFigure(null), "Not known");
    assert.equal(workFigure(null, "none"), "No record");
    assert.equal(workFigure(0), "0");
  });

  it("dates with no moves", () => {
    const report = withFigures(MONTH, {
      opening: 28,
      new: 0,
      finished: 0,
      jobs: { moved: 0, finished: 0, unplaced: 0 },
    });
    assert.deepEqual(said(report), {
      headline: "28 unfinished, no change",
      why: "Since Mon 30 Nov, 0 came in and 0 went out",
      sum: "28 at the start + 0 new + 0 returned − 0 finished − 0 cancelled = 28 now",
      note: null,
    });
  });

  it("one day", () => {
    const one = answer("2026-12-13", "2026-12-13");
    assert.equal(said(one.report).why, "On that day, 1 came in and 2 went out");
    assert.equal(workJobsTitle(one.report, null, "day", days), "Sun 13 Dec");
  });

  it("dates that haven't started yet carry only what is true now", () => {
    const read = parseWorkReport({
      as_of: NOW,
      dates: { state: "not_started", time_zone: ZONE, from: "2027-01-04" },
      current: null,
      now: MONTH.now,
      series: null,
    });
    assert.equal(read.report, null);
    assert.equal(read.now.unfinished, 28);
  });

  it("right now, with and without a locked plan", () => {
    const now = workNow(MONTH.now, ZONE);
    assert.equal(now.time, "Tue 29 Dec, 07:02");
    assert.deepEqual(
      now.counts.map(({ figure, words }) => `${figure} ${words}`),
      [
        "28 unfinished",
        "13 late",
        "5 on hold",
        "12 in Backlog",
        "6 waiting for sign-off",
      ],
    );
    assert.equal(
      plainText(now.plan ?? []),
      "This week’s plan: 1 of 14 finished",
    );
    assert.equal(workNow({ ...MONTH.now, locked_plan: null }, ZONE).plan, null);
  });
});

describe("rows, titles and ends", () => {
  const rows = (read: typeof MONTH, size: WorkBucketSize) =>
    read.report.series.sizes
      .find((each) => each.size === size)
      ?.buckets.toReversed()
      .map((bucket) => workRowText(bucket, size, workDaysAt(read)));

  it("names days, weeks from Monday and months", () => {
    assert.deepEqual(rows(MONTH, "week"), [
      "28 to 29 Dec, so far",
      "21 to 27 Dec",
      "14 to 20 Dec",
      "7 to 13 Dec",
      "30 Nov to 6 Dec",
    ]);
    assert.equal(rows(EARLY, "week")?.at(-1), "3 to 6 Dec, from first record");
    assert.deepEqual(rows(ENDED, "day")?.slice(0, 2), [
      "Sun 13 Dec",
      "Sat 12 Dec",
    ]);
    const year = rows(answer("2025-12-10", TODAY), "month") ?? [];
    assert.equal(year[0], "Dec, so far");
    assert.equal(year[1], "Nov");
    assert.equal(year.at(-1), "10 to 31 Dec 2025");
    assert.equal(
      rows(answer("2026-01-01", "2026-12-15"), "month")?.[0],
      "1 to 15 Dec",
    );
  });

  it("titles the jobs with the dates or the chosen row", () => {
    const week = MONTH.report.series.sizes.find(({ size }) => size === "week");
    const title = (n: number) =>
      workJobsTitle(MONTH.report, week?.buckets[n] ?? null, "week", days);
    assert.equal(title(3), "Mon 21 to Sun 27 Dec");
    assert.equal(title(0), "Mon 30 Nov to Sun 6 Dec");
    assert.equal(title(9), "30 Nov to 29 Dec");
    assert.equal(
      workJobsTitle(EARLY.report, null, "week", workDaysAt(EARLY)),
      "3 Dec to 29 Dec",
    );
    assert.equal(
      workDatesText({ from: "2025-12-31", to: "2026-01-02" }, TODAY),
      "31 Dec 2025 to 2 Jan",
    );
  });

  it("says where an end will land", () => {
    const to = TODAY;
    assert.equal(
      workEndTip("start", { from: "2026-12-07", to }, TODAY),
      "From Mon 7 Dec, 23 days",
    );
    assert.equal(
      workEndTip("start", { from: TODAY, to }, TODAY),
      "From Tue 29 Dec, 1 day",
    );
    assert.equal(
      workEndTip("end", { from: "2026-11-30", to }, TODAY),
      "To Tue 29 Dec, 30 days",
    );
    assert.equal(
      workEndTitle("start", { from: "2026-11-30", to }, TODAY),
      "From Mon 30 Nov",
    );
    assert.equal(workShowAllText("day", 14), "Show all 14 days");
  });

  it("writes every row to the file, with full dates and nothing unknown as 0", () => {
    const file = workFileRows(EARLY.report, "week", workDaysAt(EARLY));
    assert.deepEqual(file[0], [
      "Week",
      "From",
      "To",
      "New",
      "Returned",
      "Finished",
      "Cancelled",
      "Unfinished at the end",
    ]);
    assert.deepEqual(file[1]?.slice(0, 3), [
      "28 to 29 Dec, so far",
      "2026-12-28",
      TODAY,
    ]);
    const [gone] = EARLY.report.series.sizes[0]?.buckets ?? [];
    assert.ok(gone);
    const byDay = {
      ...EARLY.report,
      from: "2026-12-01",
      to: "2026-12-02",
      series: {
        ...EARLY.report.series,
        sizes: [{ size: "day" as const, buckets: [gone] }],
      },
    };
    assert.deepEqual(
      workFileRows(byDay, "day", workDaysAt(EARLY))[1]?.slice(3),
      Array(5).fill("No record"),
    );
  });
});

describe("dates before the first record, and dates when nothing moved", () => {
  const before = answer("2026-11-24", "2026-11-28", { recorded: "2026-12-03" });
  for (const { buckets } of before.report.series.sizes)
    for (const bucket of buckets) bucket.may_be_short = [...workMovementKinds];
  const still = answer("2026-12-27", "2026-12-27");
  for (const { buckets } of still.report.series.sizes)
    for (const bucket of buckets) bucket.new = bucket.finished = 0;
  still.report.figures.new = still.report.figures.finished = 0;

  it("keeps an unknown figure unknown in the sum and its spoken name", () => {
    const names = ({ report }: typeof before) =>
      workSum(report, workDaysAt(before)).moves.map(
        ({ kind, count, figure }) => [
          figure,
          workFigureName(count, "whole", kind, "those days"),
        ],
      );
    assert.deepEqual(names(before)[0], [
      "Not known",
      "Not known new, those days",
    ]);
    assert.ok(names(before).every((each) => !/\b0\b/.test(each.join())));
    assert.deepEqual(names(still)[0], ["0", "0 new, those days"]);
  });

  it("says nothing moved only when Hum knows it", () => {
    const totals = (n: number | null) => {
      const each = { moves: n, jobs: n, may_be_short: n === null };
      return {
        unfinished_before: n,
        unfinished_after: n,
        all: each,
        new: each,
        returned: each,
        finished: each,
        cancelled: each,
      };
    };
    for (const kind of [null, "new", "cancelled"] as const)
      assert.equal(workJobsEmpty(totals(null), kind), "Not known");
    assert.equal(
      workJobsEmpty(totals(0), null),
      "No work moved in these dates.",
    );
    assert.equal(workJobsEmpty(totals(0), "new"), "None in these dates.");
  });

  it("counts no finishes when Hum can't tell if there were any", () => {
    const part = answer("2026-11-30", TODAY, { recorded: "2026-12-03" });
    part.report.figures.finished = part.report.figures.jobs.finished = 0;
    const [first] = part.report.series.sizes.flatMap(({ buckets }) => buckets);
    assert.ok(first);
    first.may_be_short = ["finished"];
    part.report.series.sizes.forEach(({ buckets }) => {
      if (buckets[0]) buckets[0].may_be_short = ["finished"];
    });
    const note = workNote(part.report, workDaysAt(part));
    assert.match(note ?? "", /moves by 63 jobs\.$/);
    assert.doesNotMatch(note ?? "", /finish/);
  });
});

describe("moves an import dated before the first record", () => {
  // Hum counts them on their own day, so they aren't counted from its first record.
  const RECORDED = "2026-12-03";
  const imported = (from: string, to: string, days: string[]) => {
    const read = answer(from, to, { recorded: RECORDED });
    for (const { buckets } of read.report.series.sizes)
      for (const bucket of buckets) {
        const held = days.filter((d) => bucket.from <= d && d <= bucket.to);
        if (held.length > 0) bucket.new = (bucket.new ?? 0) + held.length;
      }
    read.report.figures.new += days.length;
    return read;
  };
  const said = ({ report, ...read }: ReturnType<typeof imported>) => {
    const at = workDaysAt({ report, ...read });
    const why = workWhy(report, at);
    return {
      note: workNote(report, at) ?? "",
      why: why && plainText(why),
      title: workJobsTitle(report, null, "week", at),
    };
  };

  it("never says dates that end before it are counted from it", () => {
    const read = imported("2026-11-20", "2026-11-28", ["2026-11-24"]);
    read.report.figures.new = 4;
    read.report.figures.finished = 1;
    read.report.figures.jobs = { moved: 5, finished: 1, unplaced: 0 };
    assert.equal(
      said(read).note,
      "Opening balance isn’t known before Thu 3 Dec. 5 moves by 5 jobs. 1 finish by 1 job.",
    );
  });

  it("keeps the words for dates that cross it when nothing came earlier", () => {
    const { note, why, title } = said(imported("2026-11-30", TODAY, []));
    assert.match(note, /Moves are counted from then: /);
    assert.match(why ?? "", /^Since Thu 3 Dec, /);
    assert.equal(title, "3 Dec to 29 Dec");
  });

  it("says the dates themselves when some did", () => {
    const read = imported("2026-11-30", TODAY, ["2026-12-01"]);
    const { note, why, title } = said(read);
    assert.doesNotMatch(note, /counted from then/);
    assert.match(
      note,
      /^Opening balance isn’t known before Thu 3 Dec\. \d+ moves by /,
    );
    assert.match(why ?? "", /^Since Mon 30 Nov, /);
    assert.equal(title, "30 Nov to 29 Dec");
    const week = read.report.series.sizes.at(-1)?.buckets[0];
    assert.ok(week);
    assert.equal(
      workRowText(week, "week", workDaysAt(read)),
      "30 Nov to 6 Dec",
    );
  });

  it("makes no claim when only a whole week says when they came", () => {
    // Over 45 days there is no figure for a day, and this week has both sides.
    const read = imported("2026-10-14", TODAY, ["2026-12-01"]);
    assert.doesNotMatch(said(read).note, /counted from then/);
  });
});

describe("the jobs behind a figure", () => {
  const total = (moves: number | null, jobs: number | null) => ({
    moves,
    jobs,
    may_be_short: moves === null,
  });
  const totals = {
    unfinished_before: 22 as number | null,
    unfinished_after: 27 as number | null,
    all: total(19, 18),
    new: total(12, 12),
    returned: total(2, 2),
    finished: total(1, 1),
    cancelled: total(null, null),
  };
  const read = (over = {}) => ({
    totals: { ...totals, ...over },
    total: 19,
    moves: [],
    next_cursor: null,
  });

  it("counts moves apart from jobs", () => {
    assert.deepEqual(workJobsCounts(read(), null, false), [
      "19 moves by 18 jobs",
      "22 unfinished before, 27 after",
    ]);
    assert.deepEqual(
      workJobsCounts(read({ unfinished_before: null }), null, true)[1],
      "Unfinished before isn’t known, 27 now",
    );
    assert.deepEqual(
      workMovementKinds.map((kind) => workJobsCounts(read(), kind, false)),
      [
        ["12 new jobs"],
        ["2 returns by 2 jobs"],
        ["1 finish by 1 job"],
        ["Moves in these dates aren’t known"],
      ],
    );
  });

  const row = (over: Partial<WorkMoveRead>): WorkMoveRead => ({
    id: "j",
    code: "WO-0132",
    title: "Replace shaft seal",
    status: "closed",
    asset: null,
    location: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    unfinished_at_start: false,
    moves: [],
    kind: "returned",
    at: null,
    index: 0,
    ...over,
  });
  const on = (day: string) => `${day}T18:00:00.000Z`;

  it("tells a returned job's path through the dates", () => {
    assert.equal(
      workPath(
        row({
          moves: [
            { kind: "new", at: on("2026-12-03") },
            { kind: "finished", at: on("2026-12-09") },
            { kind: "returned", at: on("2026-12-11") },
            { kind: "finished", at: on("2026-12-12") },
          ],
        }),
        ZONE,
        TODAY,
      ),
      "New Thu 3 Dec, finished Wed 9 Dec, returned Fri 11 Dec, finished again Sat 12 Dec.",
    );
    assert.equal(
      workPath(
        row({ moves: [{ kind: "returned", at: on("2026-12-17") }] }),
        ZONE,
        TODAY,
      ),
      "Finished before these dates, returned Thu 17 Dec.",
    );
    assert.equal(
      workPath(
        row({
          unfinished_at_start: true,
          moves: [
            { kind: "finished", at: null },
            { kind: "returned", at: on("2026-12-17") },
          ],
        }),
        ZONE,
        TODAY,
      ),
      "Unfinished before these dates, finished date not known, returned Thu 17 Dec.",
    );
  });

  it("names today's status in the words the boards use", () => {
    assert.equal(
      workStatusText(row({ status: "complete" })),
      "Waiting for sign-off",
    );
    assert.equal(workStatusText(row({ status: "approved" })), "In Backlog");
    assert.equal(
      workStatusText(
        row({
          status: "scheduled",
          scheduled_day: TODAY,
          scheduled_shift_id: "s",
        }),
      ),
      "Scheduled",
    );
  });

  it("reads Hum's answer, and refuses one it can't read", () => {
    const body = {
      as_of: NOW,
      totals,
      total: 1,
      moves: [row({ moves: [{ kind: "returned", at: NOW }], at: NOW })],
      next_cursor: "next",
    };
    const { moves, next_cursor } = parseWorkMoves(body);
    assert.equal(moves[0]?.title, "Replace shaft seal");
    assert.equal(next_cursor, "next");
    assert.throws(() => parseWorkMoves({ ...body, total: "1" }));
  });
});

it("says nothing outside the catalogs", () => {
  inLocale("pseudo", () => {
    const words = [
      workHeadline(EARLY.report, workDaysAt(EARLY)),
      workNote(EARLY.report, workDaysAt(EARLY)) ?? "",
      plainText(workWhy(ENDED.report, days) ?? []),
      workEndTip("end", ENDED.report, TODAY),
      ...workFileRows(MONTH.report, "week", days).map(([name = ""]) => name),
    ];
    for (const text of words)
      assert.deepEqual(untranslatedWords(text), [], text);
  });
});
