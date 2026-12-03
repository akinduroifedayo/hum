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
export const pill = { height: 32, dot: 6, gap: 6, padX: 12 };
export const screenMargin = 16;
export const headerGap = 8;

const monoGlyphWidthRatio = 0.6;
const monoWidth = (chars: number, size: number, scale: number) =>
  chars * size * monoGlyphWidthRatio * scale;

export interface HeaderLayout {
  pill: "top-row" | "own-row";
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
  const pillWidth =
    pill.padX * 2 +
    pill.dot +
    pill.gap * input.fontScale +
    monoWidth(input.pillLabel.length, type.meta.size, input.fontScale);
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
