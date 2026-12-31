import type { WorkChart } from "@hum/session/work-report-chart";

/** Room left of the first day for the names and the scale. */
const GUTTER = 116;
/** Room for the end's grip and press area. */
const RIGHT = 44;
const LINE = 140;
const COLUMNS = 44;
/** Below this the names go above the chart and the scale to the right. */
export const NARROW_PLOT = 560;

/** Where everything on the Work report's chart goes, in pixels. */
export interface WorkPlot {
  narrow: boolean;
  width: number;
  height: number;
  left: number;
  /** How wide one day, week or month is. */
  slot: number;
  top: number;
  mid: number;
  /** Where the bars end; the ends' lines stop here. */
  foot: number;
  /** One job on the bars' scale. */
  unit: number;
  x: (at: number) => number;
  /** The day place under a pixel. */
  at: (x: number) => number;
  y: (unfinished: number) => number;
}

/** The scale in a narrow chart is this far right of the last day. */
export const SCALE = 6;

/** Where a date dropped under the grips must end: before a scale that is there. */
export const tipRoom = (
  { narrow, x, width }: Pick<WorkPlot, "narrow" | "x" | "width">,
  length: number,
) => (narrow ? x(length) + SCALE - 2 : width);

export function workPlot(
  chart: Pick<WorkChart, "length" | "lineTicks" | "barTop">,
  width: number,
): WorkPlot {
  const narrow = width < NARROW_PLOT;
  const left = narrow ? 24 : GUTTER;
  const slot = Math.max(0, width - left - RIGHT) / chart.length;
  const top = 36;
  const most = chart.lineTicks.at(-1) ?? 1;
  const mid = top + LINE + 24 + COLUMNS;
  const foot = mid + COLUMNS + 10;
  return {
    narrow,
    width,
    height: foot + 28,
    left,
    slot,
    top,
    mid,
    foot,
    unit: COLUMNS / chart.barTop,
    x: (at) => left + at * slot,
    at: (x) => (slot > 0 ? (x - left) / slot : 0),
    y: (value) => top + LINE - (value * LINE) / most,
  };
}
