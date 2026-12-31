/** The words beside a chart end while it is dragged, in pixels. */
const GRIP = { width: 20, height: 28 };
/** From the words to the line they belong to. */
const NEAR = 10;
/** From the words to a grip they must leave in view. */
const CLEAR = 16;

/** Something else on the chart, in the same pixels. */
export interface ChartEndBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** How tall the words are. */
export const TIP_HEIGHT = 26;

/**
 * Where the words go: over the chosen days, else past their own grip, else past
 * the other one. With no room beside either they drop under both grips. Of
 * those places the first that lies on nothing in `clearOf` is best.
 */
export function chartEndTip({
  side,
  start,
  end,
  width,
  words,
  clearOf = [],
  under: room = width,
}: {
  side: "start" | "end";
  /** Where each end's line is. */
  start: number;
  end: number;
  /** The chart's width, and the words'. */
  width: number;
  words: number;
  clearOf?: readonly ChartEndBox[];
  /** Where words under the grips must end, when that is before the edge. */
  under?: number;
}): { left: number; top: number } {
  const inside = side === "start" ? start + NEAR : end - NEAR - words;
  const leftOfStart = start - GRIP.width - CLEAR - words;
  const rightOfEnd = end + GRIP.width + CLEAR;
  const clear = (left: number) =>
    left >= 0 &&
    left + words <= width &&
    (left + words <= start - GRIP.width || left >= start) &&
    (left + words <= end || left >= end + GRIP.width);
  const places = (
    side === "start"
      ? [inside, leftOfStart, rightOfEnd]
      : [inside, rightOfEnd, leftOfStart]
  )
    .filter(clear)
    .map((left) => ({ left, top: 1 }));
  const under = {
    left: Math.max(0, Math.min(inside, room - words)),
    top: GRIP.height + 4,
  };
  const free = places.find(
    ({ left, top }) =>
      !clearOf.some(
        (box) =>
          left < box.right &&
          box.left < left + words &&
          top < box.bottom &&
          box.top < top + TIP_HEIGHT,
      ),
  );
  return free ?? places[0] ?? under;
}
