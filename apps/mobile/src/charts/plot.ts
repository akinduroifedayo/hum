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
  type NextPhoneTextStyle,
  nativeFontFamilies,
  nextPhoneSizes,
} from "@hum/tokens";

export const plotHeight = 184;
/** Room at both ends, so a dot on the edge is drawn whole. */
export const inset = 8;

/** The grouped card a chart sits in. */
export const chartCard = {
  borderRadius: nextPhoneSizes.card.radius,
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
} as const satisfies NextPhoneTextStyle;
export const strongAxisText = {
  ...axisText,
  fontWeight: "600",
} as const satisfies NextPhoneTextStyle;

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

export interface PlacedName extends AxisName {
  left: number;
  width: number;
  /** The side a name keeps to when the plot's edge moves it. */
  align: "flex-start" | "center" | "flex-end";
}

/**
 * Names under a plot, the most important first. One that would touch a name
 * already there is left out, so names never overlap and the first always shows.
 */
export function placeNames(
  names: readonly AxisName[],
  width: number,
  scale: number,
): PlacedName[] {
  const kept: PlacedName[] = [];
  const box = ({ left, width: wide }: PlacedName): Box => ({
    x: left - 4,
    y: 0,
    width: wide + 8,
    height: 1,
  });
  for (const name of names) {
    const wide = Math.min((wordsWidth(name.text) + 4) * scale, width);
    const middle = name.x - wide / 2;
    const left = Math.min(Math.max(0, middle), width - wide);
    const placed: PlacedName = {
      ...name,
      left,
      width: wide,
      align:
        middle < left ? "flex-start" : middle > left ? "flex-end" : "center",
    };
    if (!kept.some((other) => touch(box(placed), box(other))))
      kept.push(placed);
  }
  return kept;
}

/**
 * Where the last reading's words and a level's name are clear of the lines and
 * of each other. A name longer than the plot has no place in it.
 */
export function placeWords({
  lines,
  last,
  level,
  width,
  floor,
  scale,
}: {
  /** The current line first. */
  lines: readonly (readonly (Point | null)[])[];
  last: string | null;
  level: { y: number; name: string } | null;
  width: number;
  floor: number;
  scale: number;
}): { last: Box | null; level: Box | null } {
  const plot = { x: 0, y: 0, width, height: floor };
  const height = LINE * scale;
  const gap = 6;
  const marks = lines.flatMap(alongLine);
  const point = lines[0]?.findLast((each) => each !== null);
  let spoken: Box | null = null;
  if (last !== null && point) {
    const wide = wordsWidth(last) * scale;
    const x = Math.min(Math.max(0, point.x - wide / 2), width - wide);
    const spot = (left: number, y: number): Box => ({
      x: left,
      y,
      width: wide,
      height,
    });
    spoken = clearSpot(
      [
        spot(x, point.y - gap - height),
        spot(x, point.y + gap),
        spot(point.x - gap - wide, point.y - height / 2),
        spot(x, point.y - gap - 2 * height),
        spot(x, point.y + gap + height),
      ],
      plot,
      [],
      level
        ? [
            ...marks,
            ...alongLine([
              { x: 0, y: level.y },
              { x: width, y: level.y },
            ]),
          ]
        : marks,
    );
  }
  if (!level) return { last: spoken, level: null };
  const wide = wordsWidth(level.name) * scale;
  return {
    last: spoken,
    level: clearSpot(
      [level.y - height - 2, level.y + 2].flatMap((y) =>
        [0, (width - wide) / 2, width - wide].map((x) => ({
          x,
          y,
          width: wide,
          height,
        })),
      ),
      plot,
      spoken ? [spoken] : [],
      marks,
    ),
  };
}

/** The least room a column's name needs on two lines. */
function headWidth(words: string): number {
  const parts = words.split(" ");
  return Math.min(
    ...parts.map((_, at) =>
      Math.max(
        wordsWidth(parts.slice(0, at + 1).join(" ")),
        wordsWidth(parts.slice(at + 1).join(" ")),
      ),
    ),
  );
}

/** Even-width figures are wider than letters. */
export const figureWidth = (words: string, size = 12): number =>
  (words.length * 8 * size) / 12;

/** The width of each column of figures, at the reader's text size. */
export function columnWidths(
  head: readonly string[],
  rows: readonly (readonly string[])[],
  scale: number,
): number[] {
  return head.map((name, at) =>
    Math.ceil(
      scale *
        Math.max(
          headWidth(name),
          ...rows.map((cells) => figureWidth(cells[at] ?? "", 14)),
        ),
    ),
  );
}
