/** Null is a missing reading. Zero is a real one. */
export type Reading = number | null;

/** This many readings or fewer each get a dot. */
const FEW = 8;

const isAlone = (readings: readonly Reading[], at: number): boolean =>
  readings[at] != null && readings[at - 1] == null && readings[at + 1] == null;

const isFew = (readings: readonly Reading[]): boolean =>
  readings.filter((reading) => reading !== null).length <= FEW;

/** Which places of the current line get a dot. */
export function currentDots(readings: readonly Reading[]): boolean[] {
  const few = isFew(readings);
  const last = readings.findLastIndex((reading) => reading !== null);
  return readings.map(
    (reading, at) =>
      reading !== null && (few || at === last || isAlone(readings, at)),
  );
}

/** Which places of the earlier line get a dot. */
export function previousDots(readings: readonly Reading[]): boolean[] {
  const few = isFew(readings);
  return readings.map(
    (reading, at) => reading !== null && (few || isAlone(readings, at)),
  );
}

/**
 * The part of a line drawn solid, and the dashed segment into a last place
 * that is not finished. No dash when that place has no reading yet.
 */
export function splitLine(
  readings: readonly Reading[],
  unfinished: boolean,
): { firm: Reading[]; tail: Reading[] | null } {
  const last = readings.length - 1;
  if (!unfinished || readings[last] == null)
    return { firm: [...readings], tail: null };
  return {
    firm: readings.map((reading, at) => (at === last ? null : reading)),
    tail: readings.map((reading, at) => (at < last - 1 ? null : reading)),
  };
}

/** A rectangle in the plot's own pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Close to a 12px letter's width, which no drawing can say before it is drawn. */
export const LETTER = 7;
/** A 12px letter's line height. */
export const LINE = 16;
export const wordsWidth = (words: string): number => words.length * LETTER;

export const touch = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

export const within = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/**
 * The spot whose words run over the fewest marks, first one first. Null when
 * every spot leaves the plot or touches words already there.
 */
export function clearSpot(
  spots: readonly Box[],
  plot: Box,
  words: readonly Box[],
  marks: readonly Box[],
): Box | null {
  const free = spots.filter(
    (spot) => within(spot, plot) && !words.some((other) => touch(spot, other)),
  );
  const crowds = free.map(
    (spot) => marks.filter((mark) => touch(spot, mark)).length,
  );
  return free[crowds.indexOf(Math.min(...crowds))] ?? null;
}

/** Small boxes along a line, so words can keep off it. */
export function alongLine(
  points: readonly ({ x: number; y: number } | null)[],
): Box[] {
  const step = 6;
  return points.flatMap((to, at) => {
    const from = points[at - 1];
    if (!to || !from) return [];
    const count = Math.max(
      1,
      Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step),
    );
    return Array.from({ length: count }, (_, n) => ({
      x: from.x + ((to.x - from.x) * n) / count - 1,
      y: from.y + ((to.y - from.y) * n) / count - 1,
      width: 2,
      height: 2,
    }));
  });
}
