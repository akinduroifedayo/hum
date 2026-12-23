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

/** The room a short name takes, as shares of the plot's width and height. */
const NAME = { width: 0.2, height: 0.13 };

/** How often marks run through a box given in places and values. */
function crowding(
  series: readonly (readonly Reading[])[],
  [from, to]: readonly [number, number],
  [low, high]: readonly [number, number],
  columns: boolean,
): number {
  const looks = Array.from(
    { length: 25 },
    (_, look) => from + ((to - from) * look) / 24,
  );
  return series
    .flatMap((readings) =>
      looks.map((at) => {
        if (columns) return (readings[Math.round(at)] ?? 0) >= low;
        const before = readings[Math.floor(at)];
        const after = readings[Math.ceil(at)];
        if (before == null || after == null) return false;
        const height = before + (after - before) * (at - Math.floor(at));
        return height >= low && height <= high;
      }),
    )
    .filter(Boolean).length;
}

/** Whether the last reading's words are clearer under its dot than over it. */
export function wordsGoUnder(
  readings: readonly Reading[],
  others: readonly (readonly Reading[])[],
  top: number,
): boolean {
  const at = readings.findLastIndex((reading) => reading !== null);
  const reading = readings[at];
  const room = NAME.height * top;
  if (reading == null || reading < room * 1.3) return false;
  const width = NAME.width * (readings.length - 1);
  const places = wordsRunLeft(readings)
    ? ([at - width, at] as const)
    : ([at, at + width] as const);
  const gap = 0.03 * top;
  const crowd = (low: number) =>
    crowding([readings, ...others], places, [low, low + room], false);
  return crowd(reading - gap - room) < crowd(reading + gap);
}

/** The last reading's words run towards the middle of the plot. */
export const wordsRunLeft = (readings: readonly Reading[]): boolean =>
  readings.findLastIndex((reading) => reading !== null) >= readings.length / 2;

export type NameSpot =
  | "insideBottomLeft"
  | "insideTopLeft"
  | "insideBottomRight"
  | "insideTopRight";

/** Where a level line's name is clearest: over or under it, at either end. */
export function nameSpot(
  level: number,
  series: readonly (readonly Reading[])[],
  top: number,
  columns: boolean,
): NameSpot {
  const end = Math.max(0, ...series.map(({ length }) => length - 1));
  const width = NAME.width * end;
  const room = NAME.height * top;
  const gap = 0.01 * top;
  const over = [level + gap, level + gap + room] as const;
  const under = [level - gap - room, level - gap] as const;
  const left = [0, width] as const;
  const right = [end - width, end] as const;
  const spots = [
    ["insideBottomLeft", left, over],
    ["insideTopLeft", left, under],
    ["insideBottomRight", right, over],
    ["insideTopRight", right, under],
  ] as const;
  const crowds = spots.map(([, places, values]) =>
    crowding(series, places, values, columns),
  );
  return spots[crowds.indexOf(Math.min(...crowds))]?.[0] ?? "insideBottomLeft";
}

/** Close to a 12px letter's width. SVG can't say before it is drawn. */
export const LETTER = 7;
/** A name may be cut to about eight letters before its neighbours give way. */
const SHORTEST = 56;
const BETWEEN = 8;

/**
 * The names that fit under evenly spaced columns, each at its middle. Long ones
 * are cut and ones that would touch are null. The chosen name always stays.
 */
export function axisNames(
  names: readonly string[],
  chosen: number,
  width: number,
): ({ text: string; middle: number } | null)[] {
  const band = width / names.length;
  const most = Math.min(width, Math.max(SHORTEST, band - BETWEEN));
  const fitted = names.map((name, at) => {
    const text =
      name.length * LETTER > most
        ? `${name.slice(0, Math.floor(most / LETTER) - 1).trimEnd()}…`
        : name;
    const half = (text.length * LETTER) / 2;
    const middle = Math.min(Math.max((at + 0.5) * band, half), width - half);
    return { text, middle, from: middle - half, to: middle + half };
  });
  const kept = fitted.filter((_, at) => at === chosen);
  for (const name of fitted)
    if (
      kept.every(
        ({ from, to }) =>
          name.to + BETWEEN <= from || name.from >= to + BETWEEN,
      )
    )
      kept.push(name);
  return fitted.map((name) =>
    kept.includes(name) ? { text: name.text, middle: name.middle } : null,
  );
}

/**
 * Dates under their readings, whole and evenly spaced back from the last one,
 * which always shows. Each stays inside the plot.
 */
export function dateNames(
  names: readonly string[],
  middles: readonly number[],
  from: number,
  to: number,
): ({ text: string; middle: number } | null)[] {
  const last = names.length - 1;
  const fitted = names.map((text, at) => {
    const half = Math.min(text.length * LETTER, to - from) / 2;
    const middle = Math.min(
      Math.max(middles[at] ?? from, from + half),
      to - half,
    );
    return { text, middle, from: middle - half, to: middle + half };
  });
  const every = (stride: number) =>
    fitted.filter((_, at) => (last - at) % stride === 0);
  let stride = 1;
  while (
    every(stride).some((name, at, shown) => {
      const before = shown[at - 1];
      return before !== undefined && before.to + BETWEEN > name.from;
    })
  )
    stride += 1;
  return fitted.map(({ text, middle }, at) =>
    (last - at) % stride === 0 ? { text, middle } : null,
  );
}
