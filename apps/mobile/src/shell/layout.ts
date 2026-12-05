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
/** The sync pill keeps its one line; what sits beside it gives way first. */
export const pill = {
  height: 32,
  dot: 6,
  gap: 6,
  padX: 12,
  lines: 1,
  shrink: 0,
};
export const screenMargin = 16;
export const headerGap = 8;

const monoGlyphWidthRatio = 0.6;
const monoWidth = (chars: number, size: number, scale: number) =>
  chars * size * monoGlyphWidthRatio * scale;

export interface HeaderLayout {
  pill: "top-row" | "own-row";
}

function syncPillWidth(
  platform: NativePlatform,
  fontScale: number,
  label: string,
) {
  return (
    pill.padX * 2 +
    pill.dot +
    pill.gap * fontScale +
    monoWidth(label.length, nativeType[platform].meta.size, fontScale)
  );
}

export function headerLayout(input: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  siteCode: string;
  pillLabel: string;
}): HeaderLayout {
  if (input.fontScale >= largeTextScale) return { pill: "own-row" };
  const type = nativeType[input.platform];
  const chipWidth =
    chip.padStart +
    chip.avatar +
    chip.gap * 2 +
    monoWidth(input.siteCode.length, type.telemetry.size, input.fontScale) +
    chip.chevron[input.platform] +
    chip.padEnd;
  const pillWidth = syncPillWidth(
    input.platform,
    input.fontScale,
    input.pillLabel,
  );
  const needed =
    screenMargin * 2 +
    chipWidth +
    headerGap * 2 +
    pillWidth +
    touchTarget[input.platform].size;
  return { pill: needed > input.windowWidth ? "own-row" : "top-row" };
}

export const messagePad = { start: 16, end: 4, action: 8 };
const textGlyphWidthRatio = 0.5;
const textWidth = (chars: number, size: number, scale: number) =>
  chars * size * textGlyphWidthRatio * scale;

export function screenBarPillLayout({
  platform,
  fontScale,
  windowWidth,
  title,
  action,
  pillLabel,
}: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  title: string;
  action: string;
  pillLabel: string;
}): HeaderLayout["pill"] {
  if (fontScale >= largeTextScale) return "own-row";
  const ios = platform === "ios";
  const type = nativeType[platform];
  const leading = ios ? 72 + headerGap : touchTarget.android.size;
  const margins = ios ? screenMargin * 2 : screenMargin + headerGap * 2;
  const titleWidth = title
    ? textWidth(title.length, type["title-page"].size, fontScale) +
      headerGap * 2
    : 0;
  const actionWidth = action
    ? textWidth(action.length, type["body-large"].size, ios ? 1 : fontScale) +
      headerGap
    : 0;
  const needed =
    margins +
    leading +
    titleWidth +
    syncPillWidth(platform, fontScale, pillLabel) +
    actionWidth;
  return needed > windowWidth ? "own-row" : "top-row";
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
