import { motion } from "@hum/tokens";

// The phone's four approved gestures (#824, DESIGN.md › Phone gestures): what
// they share. A function a gesture calls on the UI thread starts with the
// "worklet" directive; it is plain code anywhere else.

/** Taps are ignored this long after a state change (G3, A1). */
export const TAP_GUARD_MS = motion.tempo.slow;

/** Whether a tap at `now` counts, `changedAt` being the last state change. */
export function tapsAllowed(now: number, changedAt: number | null): boolean {
  "worklet";
  return changedAt === null || now - changedAt >= TAP_GUARD_MS;
}

/**
 * How a released drag lands. Reduce Motion keeps the drag 1:1 but swaps
 * every spring for a fade between the same two states: `150ms`, `200ms` for
 * sheets (*Reduced Motion & Transparency*).
 */
export type Landing =
  | {
      kind: "spring";
      duration: number;
      dampingRatio: number;
      overshootClamping: true;
    }
  | { kind: "fade"; duration: number };

export function landingOf(
  spring: "sheet" | "snapBack" | "settle",
  reduceMotion: boolean,
): Landing {
  "worklet";
  if (reduceMotion)
    return {
      kind: "fade",
      duration:
        spring === "sheet" ? motion.reducedFadeDuration : motion.tempo.label,
    };
  const { duration, dampingRatio } = motion.springs[spring];
  // No bounce on any: a sheet never overshoots, the thumb never passes 0, a
  // swiped row comes to rest at its edge.
  return { kind: "spring", duration, dampingRatio, overshootClamping: true };
}

/** A Settle curve token (`cubic-bezier(x1, y1, x2, y2)`) as its four numbers. */
export function bezierOf(curve: string): [number, number, number, number] {
  const found = /^cubic-bezier\(([^)]*)\)$/.exec(curve);
  const points = (found?.[1] ?? "").split(",").map(Number);
  if (points.length !== 4 || points.some(Number.isNaN))
    throw new Error(`not a cubic-bezier: ${curve}`);
  return points as [number, number, number, number];
}

/**
 * A cross-fade between two states (#824 A1): `--duration-morph` on
 * `--ease-out`, or `150ms` under Reduce Motion. Opacity only.
 */
export function crossFadeOf(reduceMotion: boolean): {
  duration: number;
  easing: [number, number, number, number];
} {
  return {
    duration: reduceMotion ? motion.tempo.label : motion.settle.morph.enter,
    easing: bezierOf(motion.easeOut),
  };
}
