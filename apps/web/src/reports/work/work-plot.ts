import type { WorkChart } from "@hum/session/work-report-chart";

/** Room left of the first day for the names and the scale. */
const GUTTER = 116;
/** Room for the end's grip and press area. */
const RIGHT = 44;
const LINE = 140;
const COLUMNS = 44;
/** Below this the names go above their marks and the scale to the right. */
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

export function workPlot(
  chart: Pick<WorkChart, "length" | "lineTicks" | "barTop">,
  width: number,
): WorkPlot {
  const narrow = width < NARROW_PLOT;
  const left = narrow ? 24 : GUTTER;
  const slot = Math.max(0, width - left - RIGHT) / chart.length;
  const top = 36;
  const most = chart.lineTicks.at(-1) ?? 1;
  const mid = top + LINE + (narrow ? 32 : 24) + COLUMNS;
  const foot = mid + COLUMNS + (narrow ? 30 : 10);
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
