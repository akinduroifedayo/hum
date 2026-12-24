import {
  type HumColors,
  type NativePlatform,
  phoneType,
  radius,
  spacing,
} from "@hum/tokens";
import { largeTextScale } from "../shell/layout.ts";

/** DESIGN.md "Phone auth screens": sizes that differ by platform. */
export const look = {
  ios: {
    title: 32,
    titleLine: 38,
    titleWeight: "700",
    afterTitle: spacing.lg,
    headerTop: spacing["3xl"] + spacing.sm,
    afterHeader: spacing.lg,
    row: 52,
    primary: 50,
    margin: spacing.xl,
    eyeIcon: 22,
  },
  android: {
    title: 28,
    titleLine: 36,
    /** Material Headline 28/36. */
    titleWeight: "400",
    afterTitle: spacing["2xl"],
    headerTop: spacing["3xl"] + spacing.md,
    afterHeader: spacing.xl,
    row: 56,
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
 * at every size for fields that explicitly request wrapping on that platform.
 */
export function fieldWraps(field: {
  platform: NativePlatform;
  fontScale: number;
  secure: boolean;
  wrapsOnAndroid: boolean;
  wrapsOnIos?: boolean;
}): boolean {
  if (field.secure) return false;
  return (
    field.fontScale >= largeTextScale ||
    (field.platform === "android"
      ? field.wrapsOnAndroid
      : field.wrapsOnIos === true)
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
 * Where a scroll view scrolls so a focused field's group (its label above it
 * and the field) shows whole in the `height` it shows, `margin` clear of each
 * edge, or as much of `margin` as fits evenly. A group taller than that keeps
 * the field whole with as much label as fits; a field taller than that keeps
 * its top in view. All in the scroll content's coordinates. Null when the
 * view is already there.
 *
 * The answer is an absolute offset that depends on `offset` only through a
 * clamp: an offset still stale from a lagging onScroll, on the same side of
 * where the group shows, gives the same answer, so calling it again while a
 * scroll is on its way asks for the same place.
 */
export function revealOffset({
  offset,
  height,
  group,
  field,
  margin,
}: {
  offset: number;
  height: number;
  group: { top: number; bottom: number };
  field: { top: number; bottom: number };
  margin: number;
}): number | null {
  const room = height - (group.bottom - group.top);
  let target: number;
  if (room >= 0) {
    const m = Math.min(margin, room / 2);
    const lo = group.bottom + m - height;
    const hi = group.top - m;
    target = Math.min(Math.max(offset, lo), hi);
  } else
    target =
      field.bottom - field.top >= height ? field.top : field.bottom - height;
  target = Math.max(target, 0);
  return Math.abs(target - offset) < 0.5 ? null : target;
}

/** Between a field's label, its box and its help. */
export const fieldGap = 6;

/** A note starts at three lines, grows to eight, then scrolls. */
export const noteLines = { least: 3, most: 8 } as const;

/**
 * The box round a field, a choice or a date (DESIGN.md *Forms and fields*,
 * Phones). `picked` is the field the nameplate box points to.
 */
export function fieldBox(
  colors: HumColors,
  platform: NativePlatform,
  {
    focused = false,
    picked = false,
    wrong = false,
  }: { focused?: boolean; picked?: boolean; wrong?: boolean },
) {
  const on = focused || picked;
  return {
    minHeight: look[platform].row,
    borderRadius: radius.action,
    borderWidth: on ? 2 : 1,
    borderColor: wrong
      ? colors.redlineText
      : on
        ? colors.focus
        : colors.controlLine,
    backgroundColor: colors.surface,
  };
}

/** Inside a field's box, less its outline, so a thicker one moves nothing. */
export function fieldPadding(platform: NativePlatform, borderWidth: number) {
  const line = phoneType[platform].fact.lineHeight;
  return {
    paddingHorizontal: spacing.lg - borderWidth,
    paddingVertical: (look[platform].row - line) / 2 - borderWidth,
  };
}

/**
 * The line height of a field's typed text: the field's own 22 when an Android
 * field wraps, so its lines sit as its box counts them; otherwise the
 * platform's own.
 */
export function inputLineHeight(field: {
  platform: NativePlatform;
  wraps: boolean;
}): number | undefined {
  return field.platform === "android" && field.wraps
    ? phoneType.android.fact.lineHeight
    : undefined;
}
