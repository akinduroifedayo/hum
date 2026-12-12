/**
 * Settle timing for the two approved Motion uses (DESIGN.md › Component
 * sources › Motion (the library)): durations and curves are read from the
 * tokens when a release starts, so reduced motion (which zeroes the Settle
 * durations) applies, and the release rule both uses share.
 */

/** A token's duration (`240ms`, `0.2s`) in seconds; 0 when unreadable. */
export function parseSeconds(value: string): number {
  const text = value.trim();
  const number = Number.parseFloat(text);
  if (!Number.isFinite(number)) return 0;
  return text.endsWith("ms") ? number / 1000 : number;
}

/** A `cubic-bezier()` token as Motion's four numbers; `--ease-out` if not. */
export function parseCurve(value: string): [number, number, number, number] {
  const numbers = value.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
  const [a, b, c, d] = numbers;
  return numbers.length === 4 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined &&
    d !== undefined
    ? [a, b, c, d]
    : [0.23, 1, 0.32, 1];
}

/**
 * A release dismisses past one third of the surface's size along the move,
 * or faster than 500px/s that way.
 */
export function shouldDismiss(
  distance: number,
  size: number,
  velocity: number,
): boolean {
  return distance > size / 3 || velocity > 500;
}

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name);

/** A Settle duration token in seconds, as the page has it now. */
export const settleSeconds = (name: string) => parseSeconds(token(name));

/** A Settle curve token, as the page has it now. */
export const settleCurve = (name: string) => parseCurve(token(name));

/** The system setting, or the proof page's reduce switch. */
export function prefersReducedMotion(): boolean {
  return (
    document.documentElement.dataset.motion === "reduce" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
