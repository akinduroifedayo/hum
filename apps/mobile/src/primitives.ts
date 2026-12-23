import {
  type ButtonVariant,
  controlHeight,
  controlStates,
  disabledOpacity,
  type HumColors,
  type MotionSettings,
  type NativePlatform,
  nextPhoneSizes,
  radius,
  type Scheme,
  shadows,
  spacing,
} from "@hum/tokens";
import { touchTarget } from "./shell/layout.ts";
import type { Look } from "./shell/next-look.ts";

/** Keep the thumb visible against both native tracks in each theme. */
export function switchLook(colors: HumColors) {
  return {
    trackColor: { true: colors.focus, false: colors.textMuted },
    thumbColor: colors.surface,
    ios_backgroundColor: colors.textMuted,
  };
}

/** Button states shown on the phone. Hover is fine-pointer only, so phones skip it. */
export const phoneButtonStates = controlStates.button.filter(
  (s) => s !== "hover",
);
export type PhoneButtonState = (typeof phoneButtonStates)[number];

export interface ButtonLook {
  backgroundColor: string;
  color: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  minHeight: number;
  paddingHorizontal: number;
  opacity: number;
  /** Scale while pressed (1 under Reduce Motion). */
  pressedScale: number;
  /** Draw a 2px focus ring 2px outside the button. */
  focusRing: string | null;
}

/**
 * A button that can't be used in the new look: grey, with words that still
 * read. Today's look fades the whole button instead.
 */
export function lockedButton(colors: HumColors) {
  return {
    backgroundColor: colors.skeleton,
    borderColor: colors.skeleton,
    color: colors.textSecondary,
  };
}

/**
 * Colours, size and state treatment for a core button, all from tokens:
 * Primary `ctaPrimaryBg`, Secondary `surface` (`surfaceElevated` in dark) with
 * a 1px strong border. AI confirms use Secondary. `50` tall in a list; the
 * pinned action bar uses `controlHeight.native.buttonPinned`.
 */
export function buttonLook(
  colors: HumColors,
  scheme: Scheme,
  variant: ButtonVariant,
  state: PhoneButtonState,
  motion: MotionSettings,
  look: Look = "today",
): ButtonLook {
  const next = look === "next";
  const fill =
    variant === "primary"
      ? colors.ctaPrimaryBg
      : scheme === "dark" && !next
        ? colors.surfaceElevated
        : colors.surface;
  return {
    backgroundColor: fill,
    color: variant === "primary" ? colors.ctaPrimaryFg : colors.textPrimary,
    borderColor: variant === "secondary" ? colors.hairlineStrong : fill,
    borderWidth: 1,
    borderRadius: radius.action,
    minHeight: controlHeight.native.button,
    paddingHorizontal: spacing.lg,
    opacity: state === "disabled" && !next ? disabledOpacity : 1,
    pressedScale: motion.pressScale,
    focusRing: state === "focus-visible" ? colors.focusRing : null,
    ...(state === "disabled" && next ? lockedButton(colors) : {}),
  };
}

export interface InputLook {
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  minHeight: number;
  backgroundColor: string;
  color: string;
  opacity: number;
  focusRing: string | null;
  /** Inline error colour beneath the field, never tooltip-only. */
  errorColor: string | null;
}

export function inputLook(
  colors: HumColors,
  state: (typeof controlStates.input)[number],
  look: Look = "today",
): InputLook {
  const off = state === "disabled";
  const next = look === "next";
  return {
    borderColor: state === "error" ? colors.redline : colors.controlLine,
    borderWidth: 1,
    borderRadius: radius.lg,
    minHeight: controlHeight.native.input,
    backgroundColor: off && next ? colors.surfaceSubtle : colors.surface,
    color: off && next ? colors.textSecondary : colors.textPrimary,
    opacity: off && !next ? disabledOpacity : 1,
    focusRing: state === "focus-visible" ? colors.focusRing : null,
    errorColor: state === "error" ? colors.redline : null,
  };
}

export interface SegmentedLook {
  /** Grows past this when large text wraps a label. */
  minHeight: number;
  padding: number;
  borderRadius: number;
  segmentRadius: number;
  borderWidth: number;
  borderColor: string;
  trackColor: string;
  chosenColor: string;
  /** The chosen segment's lift (iOS light). */
  chosenShadow: string | undefined;
  /** Material: a check before the chosen label and a line between segments. */
  material: boolean;
}

/** A segment label's words: where its lines may break (#676). */
export const labelWords = (label: string) => label.match(/\S+/g) ?? [];

/**
 * Whether a row of `count` segments would split a word (#803). `track` is
 * the control's measured width and `widest` the widest label word measured
 * on one line. Each segment gets an equal share inside the track's padding
 * and border, less its own side padding `padX`, the line between segments
 * (Material) and the check before the chosen label (`mark`, Material). When
 * the widest word is wider than that, the segments stack into a list.
 */
export function segmentsStack({
  track,
  widest,
  count,
  look,
  padX,
  mark,
}: {
  track: number;
  widest: number;
  count: number;
  look: SegmentedLook;
  padX: number;
  mark: number;
}) {
  if (track <= 0 || widest <= 0 || count < 2) return false;
  const inner = track - 2 * (look.padding + look.borderWidth);
  const lines = look.material ? count - 1 : 0;
  const share = (inner - lines) / count;
  const room = share - 2 * padX - (look.material ? mark : 0);
  return widest > room;
}

/**
 * A segmented control (DESIGN.md first run step 1). iOS: a filled track with
 * the chosen segment raised, as the native control draws it. Android: a
 * Material 3 segmented button, an outlined pill with the choice filled and
 * checked. The new look draws one tray with a raised choice on both.
 */
export function segmentedLook(
  colors: HumColors,
  scheme: Scheme,
  platform: NativePlatform,
  look: Look = "today",
): SegmentedLook {
  const dark = scheme === "dark";
  if (look === "next") {
    const { height, radius: corner } = nextPhoneSizes.tabs;
    const padding = 3;
    return {
      minHeight: height[platform],
      padding,
      borderRadius: corner,
      segmentRadius: corner - padding,
      borderWidth: 0,
      borderColor: colors.hairline,
      trackColor: dark ? colors.surfaceElevated : colors.hairline,
      chosenColor: dark ? colors.hairlineStrong : colors.surface,
      chosenShadow: undefined,
      material: false,
    };
  }
  if (platform === "ios")
    return {
      minHeight: touchTarget.ios.size,
      padding: 2,
      borderRadius: radius.md + 1,
      segmentRadius: radius.sm + 1,
      borderWidth: 0,
      borderColor: colors.hairline,
      trackColor: dark ? colors.surface : colors.hairline,
      chosenColor: dark ? colors.hairlineStrong : colors.surface,
      chosenShadow: dark ? undefined : shadows.light.sheet,
      material: false,
    };
  return {
    minHeight: touchTarget.android.size,
    padding: 0,
    borderRadius: radius.pill,
    segmentRadius: 0,
    borderWidth: 1,
    borderColor: colors.hairlineStrong,
    trackColor: colors.surface,
    chosenColor: dark ? colors.hairlineStrong : colors.hairline,
    chosenShadow: undefined,
    material: true,
  };
}

/** Keeps `WO-0041` and `AST-0001` whole on screen: a line wraps at spaces only. */
export function unbroken(text: string): string {
  return text.replace(/-/g, "\u2011");
}

/** Keeps a dot at the end of its line, so a wrapped line never starts with one. */
export function dotsAtLineEnd(text: string): string {
  return text.replace(/ · /g, "\u00a0· ");
}
