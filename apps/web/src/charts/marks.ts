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

/**
 * The last reading's words go under its dot when the line comes down to it
 * and there is room above the baseline.
 */
export function wordsGoUnder(
  readings: readonly Reading[],
  top: number,
): boolean {
  const last = readings.at(-1);
  const before = readings.at(-2);
  return last != null && before != null && before > last && last >= top * 0.25;
}
