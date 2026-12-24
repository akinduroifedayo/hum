import {
  alongLine,
  type Box,
  clearSpot,
  LINE,
  type Reading,
  touch,
  wordsWidth,
} from "@hum/session/chart-marks";
import {
  nativeFontFamilies,
  type PhoneTextStyle,
  phoneSizes,
} from "@hum/tokens";
import { largeTextScale } from "../shell/layout.ts";

export const plotHeight = 184;
/** Room at both ends, so a dot on the edge is drawn whole. */
export const inset = 8;

/** The grouped card a chart sits in. */
export const chartCard = {
  borderRadius: phoneSizes.card.radius,
  borderWidth: 1,
} as const;

export interface Point {
  x: number;
  y: number;
}

export const axisText = {
  fontFamily: nativeFontFamilies.sans,
  fontSize: 12,
  lineHeight: LINE,
  fontWeight: "400",
} as const satisfies PhoneTextStyle;
export const strongAxisText = {
  ...axisText,
  fontWeight: "600",
} as const satisfies PhoneTextStyle;

/** Room for words, which run wider than counted when they are short. */
const ROOM = 4;
const roomFor = (words: string): number => wordsWidth(words) + ROOM;

/** Zero, the middle and a round top over every value, highest first. */
export function chartTicks(
  values: readonly Reading[],
): [number, number, number] {
  const least = Math.max(1, Math.max(0, ...values.map((v) => v ?? 0)) / 2);
  const unit = 10 ** Math.floor(Math.log10(least));
  const step =
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8]
      .map((each) => each * unit)
      .find((each) => each >= least && Number.isInteger(each)) ?? 10 * unit;
  return [2 * step, step, 0];
}

/** Where a value sits, with room over the top for a name on its line. */
export function heightOf(
  top: number,
  scale: number,
): (value: number) => number {
  const ceiling = LINE * scale + 4;
  const floor = plotHeight - (LINE * scale) / 2;
  return (value) => floor - ((floor - ceiling) * value) / top;
}

/** Where a reading sits. One reading alone sits in the middle. */
export const placeOf = (at: number, count: number, width: number): number =>
  count < 2 ? width / 2 : inset + (at * (width - 2 * inset)) / (count - 1);

/** Straight lines between readings side by side, broken at a missing one. */
export function linePath(points: readonly (Point | null)[]): string {
  return points
    .map((point, at) =>
      point ? `${points[at - 1] ? "L" : "M"}${point.x} ${point.y}` : "",
    )
    .join("");
}

export interface AxisName {
  /** The middle of what it names. */
  x: number;
  text: string;
  weight: "chosen" | "strong" | "plain";
}

/** Its text may hold a line break. */
export interface PlacedName extends AxisName {
  left: number;
  width: number;
  /** The side a name keeps to when the plot's edge moves it. */
  align: "flex-start" | "center" | "flex-end";
}

/** Words on two lines, broken where they need the least room. */
function onTwoLines(words: string): string[] {
  const parts = words.split(" ");
  const breaks = parts.map((_, at) => [
    parts.slice(0, at + 1).join(" "),
    parts.slice(at + 1).join(" "),
  ]);
  const least = Math.min(...breaks.map(roomForLines));
  return breaks.find((lines) => roomForLines(lines) === least) ?? [words];
}
const roomForLines = (lines: readonly string[]): number =>
  Math.max(...lines.map(roomFor));

/** Clear space between two names. */
const APART = 8;
/** What a space takes less than a letter. */
const NARROWER = 4;
/** Large names have no room to spare, so their spaces are counted as spaces. */
const nameWidth = (words: string, scale: number): number =>
  scale *
  (scale >= largeTextScale
    ? wordsWidth(words) - NARROWER * (words.split(" ").length - 1)
    : roomFor(words));

/**
 * Names under a plot, the most important first. One that would touch a name
 * already there is left out, so names never overlap and the first always shows.
 * At large text the longest takes two lines if it leaves no room for another.
 */
export function placeNames(
  names: readonly AxisName[],
  width: number,
  scale: number,
  /** Free room to the left of the plot. */
  before = 0,
): PlacedName[] {
  const rooms = names.map(({ text }) => nameWidth(text, scale));
  const longest = Math.max(...rooms);
  const breaks =
    scale >= largeTextScale &&
    names.length > 1 &&
    longest + Math.min(...rooms) + APART > before + width;
  const kept: PlacedName[] = [];
  const box = ({ left, width: wide }: PlacedName): Box => ({
    x: left - APART / 2,
    y: 0,
    width: wide + APART,
    height: 1,
  });
  for (const [at, name] of names.entries()) {
    const lines =
      breaks && rooms[at] === longest ? onTwoLines(name.text) : [name.text];
    const full = Math.max(...lines.map((line) => nameWidth(line, scale)));
    const wide = Math.min(full, before + width);
    const middle = name.x - wide / 2;
    // A name that would touch the next one moves into the free room.
    const nexts = before > 0 ? kept.filter(({ x }) => x > name.x) : [];
    const end = Math.min(
      width,
      ...nexts.map((next) => Math.floor(next.left - APART)),
    );
    const left = Math.max(
      0 - before,
      Math.min(Math.max(0 - before, middle), end - wide),
    );
    const placed: PlacedName = {
      ...name,
      text: lines.join("\n").trim(),
      left,
      width: wide,
      // One with too little room keeps its end in the plot.
      align:
        full > wide || middle > left
          ? "flex-end"
          : middle < left
            ? "flex-start"
            : "center",
    };
    if (!kept.some((other) => touch(box(placed), box(other))))
      kept.push(placed);
  }
  return kept;
}

/** The places a level's name is tried along its line, the ends and middle first. */
const ALONG = [0, 0.5, 1, 0.25, 0.75, 0.125, 0.375, 0.625, 0.875];

/** An upright line in pieces, broken where words sit on it. */
export function uprightPath(
  x: number,
  top: number,
  floor: number,
  words: readonly (Box | null)[],
): string {
  let from = top;
  const pieces: string[] = [];
  for (const box of words
    .filter((each) => each !== null)
    .filter((each) => x > each.x && x < each.x + each.width)
    .sort((a, b) => a.y - b.y)) {
    if (box.y > from) pieces.push(`M${x} ${from}L${x} ${box.y}`);
    from = Math.max(from, box.y + box.height);
  }
  if (from < floor) pieces.push(`M${x} ${from}L${x} ${floor}`);
  return pieces.join("");
}

const around = ({ x, y }: Point, reach: number): Box => ({
  x: x - reach,
  y: y - reach,
  width: 2 * reach,
  height: 2 * reach,
});

/**
 * Where the last reading's words and a level's name are clear of the lines and
 * of each other. A name longer than the plot has no place in it, and nor does
 * a large one that only fits over a line.
 */
export function placeWords({
  lines,
  grid,
  last,
  level,
  width,
  floor,
  scale,
}: {
  /** The current line first. */
  lines: readonly (readonly (Point | null)[])[];
  /** Where the lines of the scale sit. */
  grid: readonly number[];
  last: string | null;
  level: { y: number; name: string } | null;
  width: number;
  floor: number;
  scale: number;
}): { last: Box | null; level: Box | null } {
  const plot = { x: 0, y: 0, width, height: floor };
  const gap = 6;
  const large = scale >= largeTextScale;
  // Large letters leave more of their line empty, which may lie over a mark.
  const over = 4 * Math.max(0, scale - 1);
  const inkOf = (under: number) =>
    LINE * scale - over - under * Math.max(0, scale - 1);
  const lineOf = (ink: Box | null): Box | null =>
    ink && { ...ink, y: ink.y - over, height: LINE * scale };
  const scaleLines = grid.map((y) => ({ x: 0, y: y - 0.5, width, height: 1 }));
  const readingsWith = (reach: number) => [
    ...lines.flatMap(alongLine),
    ...lines.flat().flatMap((dot) => (dot ? [around(dot, reach)] : [])),
  ];
  const readings = readingsWith(4);
  const point = lines[0]?.findLast((each) => each !== null);
  let spoken: Box | null = null;
  if (last !== null && point) {
    const wide = wordsWidth(last) * scale;
    // Figures and `so far` have nothing under their line.
    const height = inkOf(3);
    const x = Math.min(Math.max(0, point.x - wide / 2), width - wide);
    const spot = (left: number, y: number): Box => ({
      x: left,
      y,
      width: wide,
      height,
    });
    const aboveAndBelow = (rows: number) => [
      spot(x, point.y - gap - (1 + rows) * height),
      spot(x, point.y + gap + rows * height),
    ];
    const beside = [
      ...aboveAndBelow(0),
      spot(point.x - gap - wide, point.y - height / 2),
    ];
    const drawn = level
      ? [
          ...readings,
          ...alongLine([
            { x: 0, y: level.y },
            { x: width, y: level.y },
          ]),
        ]
      : readings;
    // Large words stay by their dot, even with a line of the scale behind them.
    const kept = large ? drawn : [...scaleLines, ...drawn];
    spoken =
      clearSpot(
        beside.filter((each) => !kept.some((mark) => touch(each, mark))),
        plot,
        [],
        scaleLines,
      ) ??
      clearSpot(
        [...beside, ...[0.5, 1, 1.5, 2, 2.5, 3].flatMap(aboveAndBelow)],
        plot,
        [],
        [...scaleLines, ...drawn],
      );
  }
  if (!level) return { last: lineOf(spoken), level: null };
  const wide = wordsWidth(level.name) * scale;
  const height = inkOf(1);
  const named = clearSpot(
    [level.y - height - 2, level.y + 2].flatMap((y) =>
      ALONG.map((along) => ({
        x: along * (width - wide),
        y,
        width: wide,
        height,
      })),
    ),
    plot,
    spoken ? [spoken] : [],
    [...scaleLines, ...readings],
  );
  // With no clear place the name goes under the plot. Small words may brush
  // the edge of a dot, but never stand over it or over a line.
  const hides =
    named !== null &&
    readingsWith(large ? 4 : 2).some((mark) => touch(named, mark));
  return { last: lineOf(spoken), level: hides ? null : lineOf(named) };
}

/** Even-width figures are wider than letters. */
export const figureWidth = (words: string, size = 12): number =>
  (words.length * 8 * size) / 12;

/**
 * The width of each column of figures, at the reader's text size, with its
 * name on one line or on two.
 */
export function columnWidths(
  head: readonly string[],
  rows: readonly (readonly string[])[],
  scale: number,
  lines: 1 | 2,
): number[] {
  return head.map((name, at) =>
    Math.ceil(
      scale *
        Math.max(
          lines === 1 ? roomFor(name) : roomForLines(onTwoLines(name)),
          ...rows.map((cells) => figureWidth(cells[at] ?? "", 14)),
        ),
    ),
  );
}
