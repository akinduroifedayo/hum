import {
  alongLine,
  type Box,
  clearSpot,
  LETTER,
  LINE,
  wordsWidth,
} from "@hum/session/chart-marks";
import { cutTo } from "../../charts/marks.ts";
import { boxOf, fitWords, type PartWords } from "../../charts/parts.ts";
import {
  type AuthorDrawing,
  markText,
  partName,
  shortAmount,
} from "./author-words.ts";
import { type PlotSeries, readOf } from "./plot-model.ts";

/** Between the parts of a stack or a pie, and between neighbouring columns. */
export const GAP = 2;
const WIDEST = 38;
/** The part of a place's room its columns take. */
const FILLED = 0.48;
/** Past this many parts the colours repeat, so each part is named. */
const COLOURS = 3;
/** Between a column and the words beside it. */
const BESIDE = 6;
/** Between two amounts, whose letters can be wider than counted. */
const APART = 8;

export interface PlotLabel {
  text: string;
  box: Box;
  quiet: boolean;
}

/** How places and amounts turn into pixels. */
export interface PlotScales {
  area: Box;
  /** Room to the right of the plot. */
  right: number;
  middle: (place: number) => number;
  up: (series: PlotSeries, value: number) => number;
}

/** Amounts that differ in unit from the line's are read on the right. */
export const axisOf = ({ series }: AuthorDrawing) => {
  const split = new Set(series.map(({ unit }) => unit)).size > 1;
  return ({ mark }: PlotSeries): "main" | "bars" =>
    split && mark === "bar" ? "bars" : "main";
};

const columnsOf = ({ series }: AuthorDrawing) =>
  series.filter(({ mark }) => mark === "bar");

const namesParts = (plot: AuthorDrawing) =>
  plot.stacked && columnsOf(plot).length > COLOURS;

/** Room right of the plot: enough for the parts' names when they are short. */
export function partsRoom(plot: AuthorDrawing, width: number): number {
  const edge = 16;
  if (!namesParts(plot)) return edge;
  const names =
    Math.max(...columnsOf(plot).map(({ label }) => wordsWidth(label))) + BESIDE;
  return names <= width * 0.3 ? names : edge;
}

/** Where each column is. Null when its place has no amount. */
function columnBoxes(
  plot: AuthorDrawing,
  { area, middle, up }: PlotScales,
): (series: PlotSeries, place: number) => Box | null {
  const columns = columnsOf(plot);
  const across = plot.stacked ? 1 : Math.max(1, columns.length);
  const room = (area.width / plot.places.length) * FILLED;
  const width = Math.min(
    WIDEST,
    Math.floor((room - (across - 1) * GAP) / across),
  );
  return (series, place) => {
    const value = series.values[place] ?? null;
    if (value === null) return null;
    const at = columns.indexOf(series);
    const under = plot.stacked
      ? columns
          .slice(0, at)
          .reduce((sum, { values }) => sum + (values[place] ?? 0), 0)
      : 0;
    const foot = up(series, under);
    const end = up(series, under + value);
    const from =
      across === 1 ? -width / 2 : at === 0 ? -width - GAP / 2 : GAP / 2;
    return {
      x: middle(place) + from,
      y: Math.min(end, foot),
      width,
      height: Math.abs(foot - end),
    };
  };
}

/**
 * Words right of each stacked column, level with their part: amounts when the
 * author shows them and, once colours repeat, the parts' names on the last
 * column with any, or every part's number when those don't fit.
 */
function besideColumns(
  plot: AuthorDrawing,
  { area, right }: PlotScales,
  boxAt: ReturnType<typeof columnBoxes>,
): { labels: PlotLabel[]; numbered: boolean } {
  const columns = columnsOf(plot);
  const stacks = plot.places.map((_, place) =>
    columns.map((series) => {
      const box = boxAt(series, place);
      return box && box.height > 0 ? box : null;
    }),
  );
  const filled = stacks.flatMap((stack, place) => {
    const first = stack.find((box) => box !== null);
    return first ? [{ stack, place, x: first.x }] : [];
  });
  const fitted = (
    at: number,
    words: (series: PlotSeries, part: number, place: number) => string,
  ): PartWords[] => {
    const own = filled[at];
    if (!own) return [];
    const end = filled[at + 1]?.x ?? area.x + area.width + right;
    return fitWords(
      own.stack.map((box, part) => {
        const series = columns[part];
        const name = series ? words(series, part, own.place) : "";
        return box && name
          ? {
              name,
              x: box.x + box.width + BESIDE,
              y: box.y + box.height / 2,
            }
          : null;
      }),
      { x: area.x, y: 0, width: end - area.x, height: area.y + area.height },
    );
  };
  const last = filled.length - 1;
  const names = namesParts(plot);
  const numbered =
    names &&
    (last < 0 || fitted(last, ({ label }) => label).some((name) => !name));
  const labels = filled.flatMap((_, at) =>
    fitted(at, (series, part, place) => {
      const name = numbered
        ? `${part + 1}`
        : names && at === last
          ? partName(series, part, false)
          : "";
      const amount = plot.values ? markText(plot, series, place) : "";
      return [name, amount].filter(Boolean).join(" ");
    }).flatMap((spot) =>
      spot ? [{ text: spot.name, box: boxOf(spot), quiet: true }] : [],
    ),
  );
  return { labels, numbered };
}

/**
 * The words drawn on a plot, each clear of the others: the author's own lines
 * first, then parts, then amounts with the latest first. A line's amounts keep
 * off the columns too. Amounts that don't fit are only in the figures, and a
 * line's whole name is under the plot.
 */
export function plotLabels(
  plot: AuthorDrawing,
  scales: PlotScales,
): { labels: PlotLabel[]; numbered: boolean } {
  const { area, middle, up } = scales;
  const boxAt = columnBoxes(plot, scales);
  const read = readOf(plot.series);
  if (!read) return { labels: [], numbered: false };
  const levels = plot.references.map(({ name, value }) => {
    const amount = shortAmount(value, read.unit);
    const most = Math.floor(area.width / LETTER) - amount.length - 1;
    // Half of the plot leaves a cut name room to sit clear of the marks.
    const said = name.length > most ? cutTo(Math.floor(most / 2), name) : name;
    return { text: `${said} ${amount}`, y: up(read, value) };
  });
  const columns = columnsOf(plot).flatMap((series) =>
    plot.places.flatMap((_, place) => boxAt(series, place) ?? []),
  );
  const marks = [
    ...columns,
    ...plot.series
      .filter(({ mark }) => mark !== "bar")
      .flatMap((series) =>
        alongLine(
          series.values.map((value, place) =>
            value === null ? null : { x: middle(place), y: up(series, value) },
          ),
        ),
      ),
    ...levels.map(({ y }) => ({ x: area.x, y, width: area.width, height: 1 })),
  ];
  const room = {
    x: area.x,
    y: 0,
    width: area.width + scales.right - APART / 2,
    height: area.y + area.height,
  };
  const { labels, numbered } = plot.stacked
    ? besideColumns(plot, scales, boxAt)
    : { labels: [], numbered: false };
  const say = (
    text: string,
    quiet: boolean,
    spots: readonly (readonly [number, number])[],
    off: readonly Box[] = [],
  ) => {
    const box = clearSpot(
      spots.map(([x, y]) => ({
        x,
        y,
        width: wordsWidth(text),
        height: LINE,
      })),
      room,
      [
        ...off,
        ...labels.map((label) => ({
          ...label.box,
          x: label.box.x - APART,
          width: label.box.width + 2 * APART,
        })),
      ],
      marks,
    );
    if (box) labels.push({ text, box, quiet });
  };

  for (const { text, y } of levels) {
    const free = Math.max(0, area.width - wordsWidth(text));
    say(
      text,
      true,
      [0, 0.25, 0.5, 0.75, 1].flatMap((part) => [
        [area.x + free * part, y - LINE - 3] as const,
        [area.x + free * part, y + 4] as const,
      ]),
    );
  }

  const places = plot.places.map((_, at) => at);
  if (plot.detail.dated) places.reverse();
  for (const place of places)
    for (const series of plot.series.toReversed()) {
      const value = series.values[place] ?? null;
      const bar = series.mark === "bar";
      const alone =
        !bar && series.values.filter((each) => each !== null).length === 1;
      if (value === null || (bar && plot.stacked)) continue;
      if (!bar && (series.color === null || !(plot.values || alone))) continue;
      if (bar && !plot.values) continue;
      const text = markText(plot, series, place);
      const half = wordsWidth(text) / 2;
      const y = up(series, value);
      const box = bar ? boxAt(series, place) : null;
      const quiet = series.color === null;
      if (box) {
        const x = box.x + box.width / 2 - half;
        // Below zero: under the column's end, or over the zero line it hangs from.
        const spots: [number, number][] = value < 0 ? [[x, y + 4]] : [];
        say(text, quiet, [...spots, [x, box.y - LINE - 3]]);
        continue;
      }
      const at = middle(place);
      const edge = Math.max(
        0,
        ...columnsOf(plot).map((column) => {
          const own = boxAt(column, place);
          return own ? own.x + own.width - at : 0;
        }),
      );
      // Past its own column, an amount stays short of the next one's.
      const side = edge + BESIDE + half;
      const next = area.width / plot.places.length - edge;
      const beside = edge === 0 || side + half <= next ? [side, -side] : [];
      say(
        text,
        quiet,
        [0, ...beside].flatMap((from) => [
          [at + from - half, y - LINE - 6] as const,
          [at + from - half, y + 6] as const,
        ]),
        columns,
      );
    }
  return { labels, numbered };
}
