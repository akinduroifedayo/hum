import { spacing } from "@hum/tokens";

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
