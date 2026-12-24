import {
  type Box,
  LINE,
  touch,
  within,
  wordsWidth,
} from "@hum/session/chart-marks";

/** Whole percents of a total, or one decimal when whole ones miss 100. */
export function sharesOf(
  values: readonly (number | null)[],
): (number | null)[] {
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  if (total <= 0) return values.map(() => null);
  const rounded = (places: number) =>
    values.map((value) =>
      value === null
        ? null
        : Math.round((value / total) * 100 * 10 ** places) / 10 ** places,
    );
  const whole = rounded(0);
  return whole.reduce<number>((sum, share) => sum + (share ?? 0), 0) === 100
    ? whole
    : rounded(1);
}

/** Where a part's name goes. Null when there is no part to name. */
export interface PartSpot {
  name: string;
  x: number;
  y: number;
  /** The words end here instead of starting here. */
  end?: boolean;
}

export type PartWords = PartSpot | null;

/** The box around words centred on their spot's height. */
export const boxOf = ({ name, x, y, end }: PartSpot): Box => ({
  x: end ? x - wordsWidth(name) : x,
  y: y - LINE / 2,
  width: wordsWidth(name),
  height: LINE,
});

/** The words that stay inside the plot and clear of the ones before them. */
export function fitWords(spots: readonly PartWords[], plot: Box): PartWords[] {
  const taken: Box[] = [];
  return spots.map((spot) => {
    if (spot === null) return null;
    const box = boxOf(spot);
    if (!within(box, plot) || taken.some((other) => touch(box, other)))
      return null;
    taken.push(box);
    return spot;
  });
}

/**
 * Names beside a chart's parts, or a number beside each when one name doesn't
 * fit. A part with no room for its number either gets no words.
 */
export function partWords(
  spots: readonly PartWords[],
  plot: Box,
): { numbered: boolean; words: PartWords[] } {
  const named = fitWords(spots, plot);
  const numbered = spots.some((spot, at) => spot !== null && !named[at]);
  return {
    numbered,
    words: numbered
      ? fitWords(
          spots.map((spot, at) => spot && { ...spot, name: `${at + 1}` }),
          plot,
        )
      : named,
  };
}

/** Room for words above and below a round chart, and beside it. */
const AROUND = 26;

/** Degrees clockwise from the top, and the words beside the part. */
export interface RoundPart {
  from: number;
  to: number;
  words: PartWords;
}

/** Parts of a whole, clockwise from the top in the order given. */
export function roundParts(
  parts: readonly { name: string; value: number }[],
  width: number,
  height: number,
): { radius: number; numbered: boolean; parts: RoundPart[] } {
  const total = parts.reduce((sum, { value }) => sum + value, 0);
  const radius = Math.max(0, Math.min(width, height) / 2 - AROUND);
  let from = 0;
  const turns = parts.map(({ value }) => {
    const start = from;
    from += total > 0 ? (value / total) * 360 : 0;
    return { from: start, to: from };
  });
  const { numbered, words } = partWords(
    turns.map((turn, at) => {
      if (turn.to === turn.from) return null;
      const middle = (((turn.from + turn.to) / 2 - 90) * Math.PI) / 180;
      return {
        name: parts[at]?.name ?? "",
        x: width / 2 + Math.cos(middle) * (radius + 10),
        y: height / 2 + Math.sin(middle) * (radius + 12),
        end: Math.cos(middle) < 0,
      };
    }),
    { x: 0, y: 0, width, height },
  );
  return {
    radius,
    numbered,
    parts: turns.map((turn, at) => ({ ...turn, words: words[at] ?? null })),
  };
}

/** Percent of the series colour in each shade of a heat map, lightest first. */
export const SHADES = [10, 20, 30, 40] as const;

const ROUND_STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The even, round step whose four shades reach the highest figure. */
export function shadeStep(most: number): number {
  const least = most / SHADES.length;
  const size = 10 ** Math.floor(Math.log10(least));
  const round = ROUND_STEPS.find((step) => step * size >= least) ?? 10;
  return Number((round * size).toPrecision(3));
}

/** Which shade a figure takes, or null for zero. A step's top is still in it. */
export const shadeOf = (value: number, step: number): number | null =>
  value <= 0
    ? null
    : Math.min(
        SHADES.length,
        Math.ceil(Number((value / step).toPrecision(9))),
      ) - 1;
