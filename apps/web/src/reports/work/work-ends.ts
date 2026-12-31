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
    opening: known.get(addDays(dates.from, -1)) ?? null,
    closing: known.get(dates.to) ?? null,
  };
}

interface Box {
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

/** A digit at 14px and 600, and the space either side of a line. */
const DIGIT = 9;
const GAP = 6;
/** Half the data line's stroke. A figure's box has air of its own round it. */
const STROKE = 1;
/** The dot at the end of the line. */
const DOT = 4;

type Drawn = Pick<WorkPlot, "x" | "y">;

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

/**
 * Where the two figures at the ends go, or null where one has no clear room.
 * Each lies wholly between the two ends' lines, so neither can be read as the
 * other's or sit under a grip, and off the data line.
 */
export function endFigures(
  plot: Drawn,
  at: WorkEndsChart,
  text: (value: number) => string,
): Record<"start" | "end", EndFigure | null> {
  const from = plot.x(at.start) + GAP;
  const to = plot.x(at.end) - GAP;
  const placed = (value: number | null, side: "start" | "end") => {
    if (value === null) return null;
    const words = text(value);
    const wide = words.length * DIGIT;
    const left = side === "start" ? from : to - wide;
    const top = plot.y(value) - (side === "start" ? 25 : 27);
    const box = { left, top, right: left + wide, bottom: top + 20 };
    return left >= from && box.right <= to && clearOfLine(box, plot, at)
      ? { text: words, box }
      : null;
  };
  const end = placed(at.closing, "end");
  const start = placed(at.opening, "start");
  const figure = (each: typeof start) =>
    each && { text: each.text, left: each.box.left, top: each.box.top };
  return {
    // The end's figure is the newer one, so it is the one that stays.
    start: start && end && meet(start.box, end.box) ? null : figure(start),
    end: figure(end),
  };
}

/** A letter at 12px. */
const LETTER = 6.5;

/**
 * Where `No record` goes: from the days without one, clear of the data line,
 * both ends' lines and the figures. Null when it has no such room.
 */
export function gapWords(
  plot: Drawn & Pick<WorkPlot, "narrow">,
  at: WorkEndsChart,
  gap: WorkChart["gap"],
  words: string,
  figures: ReturnType<typeof endFigures>,
): { left: number; top: number } | null {
  if (!gap) return null;
  const wide = words.length * LETTER;
  const top = plot.y(0) - 24;
  // A narrow chart keeps it from running under the line too.
  const line = [...at.before, ...at.line, ...at.after].find(
    ({ at: place, value }) => place >= gap.from && value !== null,
  );
  const far = plot.narrow ? (line?.at ?? gap.to) : Number.POSITIVE_INFINITY;
  const edges = [gap.from, at.start, at.end, far]
    .map((place) => Math.min(Math.max(place, gap.from), far))
    .map(plot.x);
  const taken = Object.values(figures).flatMap((figure) =>
    figure
      ? [
          {
            ...figure,
            right: figure.left + figure.text.length * DIGIT,
            bottom: figure.top + 20,
          },
        ]
      : [],
  );
  // Between the ends first: those are the dates being read.
  for (const n of [1, 0, 2]) {
    const left = (edges[n] ?? 0) + 8;
    const box = { left, top, right: left + wide, bottom: top + 16 };
    if (
      left < plot.x(gap.to) &&
      box.right + GAP <= (edges[n + 1] ?? 0) &&
      clearOfLine(box, plot, at) &&
      !taken.some((figure) => meet(figure, box))
    )
      return { left, top };
  }
  return null;
}
