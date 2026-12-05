import {
  type NativePlatform,
  type NativeTypeRole,
  nativeType,
} from "@hum/tokens";

export const touchTarget: Readonly<
  Record<NativePlatform, { size: number; gap: number }>
> = {
  ios: { size: 44, gap: 0 },
  android: { size: 48, gap: 8 },
};

export const fabSize = 56;

export const largeTextScale = 1.5;

/** A text's line limit: a count, or `"wrap"` for as many lines as it needs. */
export type LineLimit = number | "wrap";

/**
 * A clamped text's lines below `largeTextScale` and from it up. Both are
 * required, so a clamp copied from a 100% screen says what it does at
 * accessibility sizes, where DESIGN.md has names wrap and nothing truncate
 * (#242). Counts, codes and bar items that keep their line say why.
 */
export interface Lines {
  normal: LineLimit;
  large: LineLimit;
}

/** `numberOfLines` for a text at this font scale; undefined wraps. */
export function linesAt(lines: Lines | undefined, fontScale: number) {
  const limit = lines?.[fontScale >= largeTextScale ? "large" : "normal"];
  return limit === "wrap" ? undefined : limit;
}

export const tabLabelMaxScale: Readonly<Record<NativePlatform, number>> = {
  ios: 1,
  android: 1.5,
};

export const chip = {
  height: 36,
  avatar: 28,
  padStart: 4,
  padEnd: 10,
  gap: 8,
  chevron: { ios: 12, android: 16 },
};
/**
 * The sync pill keeps its one line and stays in its bar at every text size
 * (#263). Its label grows to `maxScale` and holds; only where the full label
 * still doesn't fit does it drop its suffix and keep the state word.
 */
export const pill = {
  height: 32,
  dot: 6,
  gap: 6,
  padX: 12,
  lines: 1,
  shrink: 0,
  maxScale: { ios: 15 / nativeType.ios.meta.size, android: 1.3 },
};
export const screenMargin = 16;
export const headerGap = 8;

/** React Native's iOS font scale at Accessibility Medium (AX1). */
const iosAX1 = 1.786;
const barTitleHiddenFrom: Readonly<Record<NativePlatform, number>> = {
  ios: iosAX1,
  android: 1.5,
};

/** An iOS back button shows the chevron alone from AX1, to leave the pill room. */
export function chevronOnly(platform: NativePlatform, fontScale: number) {
  return platform === "ios" && fontScale >= iosAX1;
}

export function barShowsTitle(platform: NativePlatform, fontScale: number) {
  return fontScale < barTitleHiddenFrom[platform];
}

const monoGlyphWidthRatio = 0.6;
const monoWidth = (chars: number, size: number, scale: number) =>
  chars * size * monoGlyphWidthRatio * scale;

/** `word` shows the pill's state word alone: `Uploading` for `Uploading · 0 of 2`. */
export type PillFit = "full" | "word";

function syncPillWidth(
  platform: NativePlatform,
  fontScale: number,
  label: string,
) {
  const scale = Math.min(fontScale, pill.maxScale[platform]);
  return (
    pill.padX * 2 +
    pill.dot +
    pill.gap * scale +
    monoWidth(label.length, nativeType[platform].meta.size, scale)
  );
}

function pillFit(
  platform: NativePlatform,
  fontScale: number,
  label: string,
  room: number,
): PillFit {
  return syncPillWidth(platform, fontScale, label) > room ? "word" : "full";
}

export function headerLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  siteCode: string;
  pillLabel: string;
}): { pill: PillFit } {
  const type = nativeType[input.platform];
  const chipWidth =
    chip.padStart +
    chip.avatar +
    chip.gap * 2 +
    monoWidth(input.siteCode.length, type.telemetry.size, input.fontScale) +
    chip.chevron[input.platform] +
    chip.padEnd;
  const room =
    input.windowWidth -
    screenMargin * 2 -
    chipWidth -
    headerGap * 2 -
    touchTarget[input.platform].size;
  return {
    pill: pillFit(input.platform, input.fontScale, input.pillLabel, room),
  };
}

/**
 * A bar of icon buttons around the sync pill: one leading (back, close) and,
 * with `actions`, ⋯ at the end. Text beside them (a back label, a title)
 * gives way first.
 */
export function iconBarLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  actions: boolean;
  pillLabel: string;
}): { pill: PillFit } {
  const target = touchTarget[input.platform].size;
  const room =
    input.windowWidth -
    screenMargin * 2 -
    headerGap * 2 -
    target -
    (input.actions ? target : 0);
  return {
    pill: pillFit(input.platform, input.fontScale, input.pillLabel, room),
  };
}

export const messagePad = { start: 16, end: 4, action: 8 };
const textGlyphWidthRatio = 0.5;
const textWidth = (chars: number, size: number, scale: number) =>
  chars * size * textGlyphWidthRatio * scale;

/**
 * A pushed screen's bar: leading button, title, sync pill, then a text
 * `action` or a `trailing` icon button. The title truncates before the
 * pill drops its suffix.
 */
export function screenBarPillLayout({
  platform,
  fontScale,
  windowWidth,
  action,
  trailing,
  pillLabel,
}: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  action: string;
  trailing: boolean;
  pillLabel: string;
}): { pill: PillFit; title: boolean } {
  const ios = platform === "ios";
  const type = nativeType[platform];
  const leading = ios ? 72 + headerGap : touchTarget.android.size;
  const margins = ios ? screenMargin * 2 : screenMargin + headerGap * 2;
  const end = action
    ? textWidth(action.length, type["body-large"].size, ios ? 1 : fontScale) +
      headerGap
    : trailing
      ? touchTarget[platform].size + headerGap
      : 0;
  return {
    pill: pillFit(
      platform,
      fontScale,
      pillLabel,
      windowWidth - margins - leading - end,
    ),
    title: barShowsTitle(platform, fontScale),
  };
}

export interface MessageLayout {
  action: "inline" | "own-row";
}

export function messageLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  text: string;
  textRole: NativeTypeRole;
  action: string;
}): MessageLayout {
  const type = nativeType[input.platform];
  const actionWidth = Math.max(
    touchTarget[input.platform].size,
    messagePad.action * 2 +
      textWidth(input.action.length, type.body.size, input.fontScale),
  );
  const available =
    input.windowWidth -
    screenMargin * 2 -
    messagePad.start -
    messagePad.end -
    actionWidth;
  const needed = textWidth(
    input.text.length,
    type[input.textRole].size,
    input.fontScale,
  );
  return { action: needed > available * 2 ? "own-row" : "inline" };
}
