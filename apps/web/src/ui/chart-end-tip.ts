/** The words beside a chart end while it is dragged, in pixels. */
const GRIP = { width: 20, height: 28 };
/** From the words to the line they belong to. */
const NEAR = 10;
/** From the words to a grip they must leave in view. */
const CLEAR = 16;

/**
 * Where the words go: over the chosen days, else past their own grip, else past
 * the other one. With no room beside either they drop under both grips.
 */
export function chartEndTip({
  side,
  start,
  end,
  width,
  words,
}: {
  side: "start" | "end";
  /** Where each end's line is. */
  start: number;
  end: number;
  /** The chart's width, and the words'. */
  width: number;
  words: number;
}): { left: number; top: number } {
  const inside = side === "start" ? start + NEAR : end - NEAR - words;
  const leftOfStart = start - GRIP.width - CLEAR - words;
  const rightOfEnd = end + GRIP.width + CLEAR;
  const clear = (left: number) =>
    left >= 0 &&
    left + words <= width &&
    (left + words <= start - GRIP.width || left >= start) &&
    (left + words <= end || left >= end + GRIP.width);
  const left = (
    side === "start"
      ? [inside, leftOfStart, rightOfEnd]
      : [inside, rightOfEnd, leftOfStart]
  ).find(clear);
  return left === undefined
    ? {
        left: Math.max(0, Math.min(inside, width - words)),
        top: GRIP.height + 4,
      }
    : { left, top: 1 };
}
