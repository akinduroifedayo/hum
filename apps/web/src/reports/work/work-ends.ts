import { addDays } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import type { DatedWorkReport } from "@hum/session/work-report";
import type { WorkChart, WorkPoint } from "@hum/session/work-report-chart";
import type { WorkPlot } from "./work-plot.ts";

/** The chart as it looks with its ends on some dates. */
export interface WorkEndsChart {
  start: number;
  end: number;
  before: WorkPoint[];
  line: WorkPoint[];
  after: WorkPoint[];
  /** The room whose bars are in colour; the rest are quiet. */
  bars: { from: number; to: number };
  /** What came in, for the room its bars take. */
  cameIn: { from: number; to: number; came: number }[];
  /** Where the chart's last day ends. */
  last: number;
  /** Unfinished work at each end. Null when Hum hasn't sent that day's figure. */
  opening: number | null;
  closing: number | null;
}

/** Unfinished work at the end of every day Hum has sent it for. */
function closings({ from, series }: DatedWorkReport) {
  const { quiet } = series;
  const known = new Map<string, number | null>();
  for (const { buckets } of series.sizes)
    for (const { to, closing } of buckets) known.set(to, closing);
  const first = quiet?.before[0];
  if (quiet && first) known.set(addDays(first.from, -1), quiet.opening);
  for (const { to, closing } of [
    ...(quiet?.before ?? []),
    ...(quiet?.after ?? []),
  ])
    known.set(to, closing);
  known.set(addDays(from, -1), series.opening);
  return known;
}

/** How high the line is at a place, on the straight mark between two readings. */
function heightAt(points: readonly WorkPoint[], at: number): number | null {
  const next = points.findIndex((point) => point.at >= at);
  const [a, b] = [points[next - 1], points[next]];
  if (!b) return null;
  if (b.at === at) return b.value;
  if (!a || a.value === null || b.value === null) return null;
  return a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at);
}

/** Moves what is dark and coloured to `dates`, which can be on their way. */
export function chartAtEnds(
  chart: WorkChart,
  report: DatedWorkReport,
  dates: ReportDays,
  today: string,
): WorkEndsChart {
  const { axis } = chart;
  const start = axis.startOf(dates.from);
  const end = axis.endOf(dates.to);
  const known = closings(report);
  const all = [...chart.before, ...chart.line, ...chart.after].filter(
    // Two parts of the line share the place they meet.
    (point, n, points) => point.at !== points[n - 1]?.at,
  );
  const between = (from: number, to: number) => {
    const inside = all.filter(({ at }) => at > from && at < to);
    return from < to
      ? [
          { at: from, value: heightAt(all, from) },
          ...inside,
          { at: to, value: heightAt(all, to) },
        ]
      : [];
  };
  return {
    start,
    end,
    before: between(all[0]?.at ?? start, start),
    line: between(start, end),
    after: between(end, all.at(-1)?.at ?? end),
    bars: {
      from: start,
      // Today's bar keeps its colour across the part still to come.
      to: dates.to >= today ? chart.length : axis.startOf(addDays(dates.to, 1)),
    },
    cameIn: chart.bars.flatMap(({ from, to, came }) =>
      came ? [{ from, to, came }] : [],
    ),
    last: chart.length,
    opening: known.get(addDays(dates.from, -1)) ?? null,
    closing: known.get(dates.to) ?? null,
  };
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const meet = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether a straight piece of line passes through a box. */
function crosses(
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
  { left, top, right, bottom }: Box,
): boolean {
  // The part of the piece that is inside every edge met so far.
  let [first, last] = [0, 1];
  for (const [from, run, low, high] of [
    [ax, bx - ax, left, right],
    [ay, by - ay, top, bottom],
  ] as const) {
    if (run === 0) {
      if (from <= low || from >= high) return false;
      continue;
    }
    const ends = [(low - from) / run, (high - from) / run];
    first = Math.max(first, Math.min(...ends));
    last = Math.min(last, Math.max(...ends));
  }
  return first < last;
}

/** The space either side of an end's line. */
const GAP = 6;
/** Half the data line's stroke. A figure's box has air of its own round it. */
const STROKE = 1;
/** The dot at the end of the line. */
const DOT = 4;

type Drawn = Pick<WorkPlot, "x" | "y">;

/** How wide a figure is as drawn. */
type Wide = (text: string) => number;

/** Whether a box is clear of the data line, quiet parts and dot included. */
function clearOfLine(
  box: Box,
  { x, y }: Drawn,
  { before, line, after, end, closing }: WorkEndsChart,
): boolean {
  const room = {
    left: box.left - STROKE,
    top: box.top - STROKE,
    right: box.right + STROKE,
    bottom: box.bottom + STROKE,
  };
  const through = [before, line, after].some((points) =>
    points.some((b, n) => {
      const a = points[n - 1];
      return (
        a !== undefined &&
        a.value !== null &&
        b.value !== null &&
        crosses([x(a.at), y(a.value)], [x(b.at), y(b.value)], room)
      );
    }),
  );
  if (through || closing === null) return !through;
  const [dx, dy] = [x(end), y(closing)];
  const dot = {
    left: dx - DOT,
    right: dx + DOT,
    top: dy - DOT,
    bottom: dy + DOT,
  };
  return !meet(dot, box);
}

interface EndFigure {
  text: string;
  left: number;
  top: number;
}
type EndFigures = Record<"start" | "end", EndFigure | null>;

const FIGURE = 20;
const figureBox = ({ text, left, top }: EndFigure, wide: Wide): Box => ({
  left,
  top,
  right: left + wide(text),
  bottom: top + FIGURE,
});

/** The room the figures take. */
export const figureBoxes = (figures: EndFigures, wide: Wide): Box[] =>
  Object.values(figures).flatMap((figure) =>
    figure ? [figureBox(figure, wide)] : [],
  );

/**
 * The figures while an end is on its way: one that the date beside its grip
 * lies on waits until it is clear again.
 */
export function besideTip(
  figures: EndFigures,
  tip: Box | null,
  wide: Wide,
): EndFigures {
  const seen = (figure: EndFigure | null) =>
    figure && tip && meet(tip, figureBox(figure, wide)) ? null : figure;
  return { start: seen(figures.start), end: seen(figures.end) };
}

/**
 * Where the two figures at the ends go, or null where one has no clear room.
 * Each lies wholly between the two ends' lines, so neither can be read as the
 * other's or sit under a grip, and off the data line and the bars: just above
 * the line, else just below it.
 */
export function endFigures(
  plot: Drawn & Pick<WorkPlot, "mid" | "unit">,
  at: WorkEndsChart,
  text: (value: number) => string,
  wide: Wide,
): EndFigures {
  const { x, y, mid, unit } = plot;
  const from = x(at.start) + GAP;
  const to = x(at.end) - GAP;
  const onBars = (box: Box) =>
    at.cameIn.some(({ from, to, came }) =>
      meet(box, {
        left: x(from),
        right: x(to),
        top: mid - came * unit,
        bottom: mid,
      }),
    );
  const placed = (
    value: number | null,
    side: "start" | "end",
    other?: EndFigure | null,
  ): EndFigure | null => {
    if (value === null) return null;
    const words = text(value);
    const left = side === "start" ? from : to - wide(words);
    // The end's dot needs a little more.
    const off = side === "start" ? 5 : 7;
    for (const top of [y(value) - off - FIGURE, y(value) + off]) {
      const figure = { text: words, left, top };
      const box = figureBox(figure, wide);
      if (
        left >= from &&
        box.right <= to &&
        clearOfLine(box, plot, at) &&
        !onBars(box) &&
        !(other && meet(box, figureBox(other, wide)))
      )
        return figure;
    }
    return null;
  };
  // The end's figure is the newer one, so it is the one that stays.
  const end = placed(at.closing, "end");
  return { start: placed(at.opening, "start", end), end };
}

/** The least room `No record` needs beside a line. */
const CLOSE = 4;

/**
 * Where `No record` goes: in the days without one, clear of the data line,
 * both ends' lines and the figures. With no room for all of it there, it
 * starts there and runs on under the line. Null when that isn't clear either.
 */
export function gapWords(
  plot: Drawn,
  at: WorkEndsChart,
  gap: WorkChart["gap"],
  wide: number,
  figures: EndFigures,
  figureWide: Wide,
): { left: number; top: number } | null {
  if (!gap || wide === 0) return null;
  const top = plot.y(0) - 24;
  const taken = figureBoxes(figures, figureWide);
  const clear = (left: number) => {
    const box = { left, top, right: left + wide, bottom: top + 16 };
    return clearOfLine(box, plot, at) && !taken.some((each) => meet(each, box));
  };
  const cut = (last: number) =>
    [gap.from, at.start, at.end, last].map((place) =>
      plot.x(Math.min(Math.max(place, gap.from), last)),
    );
  const all = cut(at.last);
  const inside = cut(gap.to);
  // Between the ends first: those are the dates being read.
  const parts = [1, 0, 2];
  for (const n of parts) {
    const left = (all[n] ?? 0) + 8;
    const room = Math.min(all[n + 1] ?? 0, plot.x(gap.to)) - GAP;
    if (left + wide <= room && clear(left)) return { left, top };
  }
  for (const n of parts)
    for (
      let left = (inside[n] ?? 0) + CLOSE;
      left + wide + CLOSE <= (inside[n + 1] ?? 0);
      left += 1
    )
      if (clear(left)) return { left, top };
  for (const n of parts)
    for (const by of [8, CLOSE]) {
      const left = (all[n] ?? 0) + by;
      if (
        left < plot.x(gap.to) &&
        left + wide + CLOSE <= (all[n + 1] ?? 0) &&
        clear(left)
      )
        return { left, top };
    }
  return null;
}
