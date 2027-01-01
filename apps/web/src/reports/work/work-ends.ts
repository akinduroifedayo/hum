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

/** How far a figure may be from its end before it stops being read as its own. */
const FAR = 24;
const STEP = 2;

/**
 * Places for a figure, nearest its end first: `along` the chart from the end's
 * line, and `up` or down from just above the data line or just below it.
 */
const PLACES = [0, 1].flatMap((below) => {
  const steps = Array.from({ length: FAR / STEP + 1 }, (_, n) => n * STEP);
  return steps.flatMap((along) =>
    [...steps, ...steps.slice(1).map((by) => -by)].map((down) => ({
      below: below === 1,
      along,
      down,
    })),
  );
});
PLACES.sort(
  (a, b) => a.along + Math.abs(a.down) - (b.along + Math.abs(b.down)),
);

/**
 * Where the two figures at the ends go, or null where one has no clear room.
 * Each lies wholly between the two ends' lines, so neither can be read as the
 * other's or sit under a grip, and off the data line and the bars: just above
 * the line at its end, else just below it, else the nearest clear place to
 * either that is still in its own half.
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
    const room = to - from - wide(words);
    if (room < 0) return null;
    // The end's dot needs a little more.
    const off = side === "start" ? 5 : 7;
    for (const { below, along, down } of PLACES) {
      if (along > room / 2) continue;
      const left = from + (side === "start" ? along : room - along);
      const top = y(value) + (below ? off : -off - FIGURE) + down;
      // Moved, it stays among the line's own heights.
      if (down !== 0 && (top < 0 || top + FIGURE > y(0) + off)) continue;
      const figure = { text: words, left, top };
      const box = figureBox(figure, wide);
      if (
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
const CLOSE = 3;

/**
 * Where `No record` goes: in the days without one, clear of the data line,
 * both ends' lines and the figures. With no room for all of it there, it
 * starts there and runs on beside the line, or on a narrow chart begins in the
 * empty margin before the first day. Low on the chart, else as low as is clear.
 */
export function gapWords(
  plot: Drawn & Pick<WorkPlot, "narrow" | "left">,
  at: WorkEndsChart,
  gap: WorkChart["gap"],
  wide: number,
  figures: EndFigures,
  figureWide: Wide,
): { left: number; top: number } | null {
  if (!gap || wide === 0) return null;
  const { x, y } = plot;
  const taken = figureBoxes(figures, figureWide);
  const from = x(gap.from);
  const to = x(gap.to);
  // A wide chart has the scale and the names there.
  const margin = plot.narrow && from <= plot.left;
  const lines = [x(at.start), x(at.end)];
  // Between the ends first: those are the dates being read.
  const parts = [
    { from: x(at.start), to: x(at.end) },
    { from: margin ? -CLOSE : from, to: x(at.start) },
    { from: x(at.end), to: x(at.last) },
  ].map((part) => {
    const first = Math.max(part.from, margin ? -CLOSE : from) + CLOSE;
    const last = part.to - CLOSE - wide;
    const inside = Math.max(part.from, from);
    // Well inside if there is room, else as near to that as it can be.
    const best = inside + 8;
    return { first, last: Math.min(last, to - 1), best, inside };
  });
  const spots = parts.flatMap(({ first, last, best, inside }) => {
    const lefts: number[] = [];
    if (best >= first && best <= last) lefts.push(best);
    for (let left = first; left <= last; left += 1) lefts.push(left);
    return lefts
      .filter((left) => left + wide > from)
      .map((left) => ({
        left,
        away:
          left >= inside && left + wide + CLOSE <= to
            ? 0
            : 1 +
              Math.max(0, inside - left) +
              Math.max(0, Math.max(left, best) + wide - to),
      }));
  });
  // Those wholly in the days without a record come first, in the order above.
  spots.sort((a, b) => a.away - b.away);
  for (let top = y(0) - 24; top >= 32; top -= 8)
    for (const { left } of spots) {
      const box = { left, top, right: left + wide, bottom: top + 16 };
      if (
        clearOfLine(box, plot, at) &&
        !taken.some((each) => meet(each, box)) &&
        lines.every((line) => line <= left || line >= box.right)
      )
        return { left, top };
    }
  return null;
}
