import { type NativePlatform, spacing } from "@hum/tokens";
import { largeTextScale } from "../shell/layout.ts";

/** DESIGN.md "Phone auth screens": sizes that differ by platform. */
export const look = {
  ios: {
    mark: 44,
    title: 32,
    titleLine: 38,
    titleWeight: "700",
    afterTitle: spacing.lg,
    headerTop: spacing["3xl"] + spacing.sm,
    afterHeader: spacing.lg,
    row: 52,
    label: 84,
    primary: 50,
    margin: spacing.xl,
    eyeIcon: 22,
  },
  android: {
    mark: 48,
    title: 28,
    titleLine: 36,
    /** Material Headline 28/36. */
    titleWeight: "400",
    afterTitle: spacing["2xl"],
    headerTop: spacing["3xl"] + spacing.md,
    afterHeader: spacing.xl,
    row: 56,
    label: 0,
    primary: 48,
    margin: spacing["2xl"],
    /** In a 48dp target flush with the outline: a 12dp end inset. */
    eyeIcon: 24,
  },
} as const;

/**
 * DESIGN.md "Loading": while a request runs, every row (the Server row and
 * its `Change` included) dims to 60% and nothing in the form takes a press.
 */
export function formLook(busy: boolean): {
  opacity: number;
  pressable: boolean;
} {
  return busy
    ? { opacity: 0.6, pressable: false }
    : { opacity: 1, pressable: true };
}

/** A `#RRGGBB` signal colour at 24%, the note border web draws with `color-mix(… 24%, transparent)`. */
export function noteBorder(signal: string): string {
  const [r, g, b] = [1, 3, 5].map((i) =>
    Number.parseInt(signal.slice(i, i + 2), 16),
  );
  return `rgba(${r}, ${g}, ${b}, 0.24)`;
}

/**
 * Whether a field's text wraps: any field but a password at large text, and
 * on Android the fields that ask for it (first run's name and email, 49-45)
 * at every size.
 */
export function fieldWraps(field: {
  platform: NativePlatform;
  fontScale: number;
  secure: boolean;
  wrapsOnAndroid: boolean;
}): boolean {
  if (field.secure) return false;
  return (
    field.fontScale >= largeTextScale ||
    (field.platform === "android" && field.wrapsOnAndroid)
  );
}

/**
 * How far the form scrolls so a focused field shows whole between the top of
 * the form and the pinned primary above the keyboard, with `margin` to spare
 *. Positive scrolls
 * down. A field taller than the view keeps its top in view.
 */
export function revealDelta(
  view: { top: number; height: number },
  field: { top: number; height: number },
  margin: number,
): number {
  const above = field.top - margin - view.top;
  if (above < 0) return above;
  const below = field.top + field.height + margin - (view.top + view.height);
  return below > 0 ? Math.min(below, above) : 0;
}

/**
 * The line height of a field's typed text: Material Body Large 16/24 when an
 * Android field wraps (49-45), so its lines sit 24dp apart; otherwise the
 * platform's own.
 */
export function inputLineHeight(field: {
  platform: NativePlatform;
  wraps: boolean;
}): number | undefined {
  return field.platform === "android" && field.wraps ? 24 : undefined;
}
