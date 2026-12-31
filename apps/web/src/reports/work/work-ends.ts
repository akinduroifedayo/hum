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

const GRIP = { width: 20, height: 28 };
/** A digit at 14px and 600, and the space either side of a line. */
const DIGIT = 9;
const GAP = 6;

/**
 * Where the two figures at the ends go, or null where one has no clear room:
 * it would cross the other end's line, sit under its grip or on its figure.
 */
export function endFigures(
  { x, y, foot }: Pick<WorkPlot, "x" | "y" | "foot">,
  at: Pick<WorkEndsChart, "start" | "end" | "opening" | "closing">,
  text: (value: number) => string,
): Record<"start" | "end", { text: string; left: number; top: number } | null> {
  const [from, to] = [x(at.start), x(at.end)];
  const lines: Record<"start" | "end", Box[]> = {
    start: [
      { left: from - 1, right: from + GAP, top: 0, bottom: foot },
      { left: from - GRIP.width, right: from, top: 0, bottom: GRIP.height },
    ],
    end: [
      { left: to - GAP, right: to + 1, top: 0, bottom: foot },
      { left: to, right: to + GRIP.width, top: 0, bottom: GRIP.height },
    ],
  };
  const box = (words: string, left: number, top: number): Box => ({
    left,
    right: left + words.length * DIGIT,
    top,
    bottom: top + 20,
  });
  const opening = at.opening === null ? null : text(at.opening);
  const closing = at.closing === null ? null : text(at.closing);
  const start = opening
    ? box(opening, from + GAP, y(at.opening ?? 0) - 25)
    : null;
  const end = closing
    ? box(closing, to - GAP - closing.length * DIGIT, y(at.closing ?? 0) - 27)
    : null;
  const endFits = end && !lines.start.some((line) => meet(line, end));
  // The end's figure is the newer one, so it is the one that stays.
  const startFits =
    start &&
    !lines.end.some((line) => meet(line, start)) &&
    !(endFits && meet(start, end));
  return {
    start:
      startFits && opening
        ? { text: opening, left: start.left, top: start.top }
        : null,
    end:
      endFits && closing
        ? { text: closing, left: end.left, top: end.top }
        : null,
  };
}
