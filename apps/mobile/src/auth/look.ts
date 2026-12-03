import { spacing } from "@hum/tokens";

/** DESIGN.md "Phone auth screens": sizes that differ by platform. */
export const look = {
  ios: {
    mark: 44,
    title: 32,
    titleLine: 38,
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
    afterTitle: spacing["2xl"],
    headerTop: spacing["3xl"] + spacing.md,
    afterHeader: spacing.xl,
    row: 56,
    label: 0,
    primary: 48,
    margin: spacing["2xl"],
  },
} as const;
