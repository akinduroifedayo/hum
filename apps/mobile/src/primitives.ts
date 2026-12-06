import {
  type ButtonVariant,
  controlHeight,
  controlStates,
  disabledOpacity,
  type HumColors,
  type MotionSettings,
  type NativePlatform,
  radius,
  type Scheme,
  shadows,
  spacing,
} from "@hum/tokens";
import { touchTarget } from "./shell/layout.ts";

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
 * Colours, size and state treatment for a core button, all from tokens:
 * Primary `ctaPrimaryBg`, AI Confirm `aiConfirmBg`, Secondary `surface`
 * (`surfaceElevated` in dark) with a 1px strong border.
 */
export function buttonLook(
  colors: HumColors,
  scheme: Scheme,
  variant: ButtonVariant,
  state: PhoneButtonState,
  motion: MotionSettings,
): ButtonLook {
  const fill =
    variant === "primary"
      ? colors.ctaPrimaryBg
      : variant === "ai-confirm"
        ? colors.aiConfirmBg
        : scheme === "dark"
          ? colors.surfaceElevated
          : colors.surface;
  return {
    backgroundColor: fill,
    color:
      variant === "primary"
        ? colors.ctaPrimaryFg
        : variant === "ai-confirm"
          ? colors.textOnHero
          : colors.textPrimary,
    borderColor: variant === "secondary" ? colors.hairlineStrong : fill,
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: controlHeight.native.button,
    paddingHorizontal: variant === "secondary" ? spacing.md : 14,
    opacity: state === "disabled" ? disabledOpacity : 1,
    pressedScale: motion.pressScale,
    focusRing: state === "focus-visible" ? colors.focus : null,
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
): InputLook {
  return {
    borderColor: state === "error" ? colors.redline : colors.hairlineStrong,
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: controlHeight.native.input,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
    opacity: state === "disabled" ? disabledOpacity : 1,
    focusRing: state === "focus-visible" ? colors.focus : null,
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

/**
 * A segmented control (DESIGN.md first run step 1). iOS: a filled track with
 * the chosen segment raised, as the native control draws it. Android: a
 * Material 3 segmented button, an outlined pill with the choice filled and
 * checked.
 */
export function segmentedLook(
  colors: HumColors,
  scheme: Scheme,
  platform: NativePlatform,
): SegmentedLook {
  const dark = scheme === "dark";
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
