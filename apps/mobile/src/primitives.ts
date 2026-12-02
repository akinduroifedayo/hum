import {
  type ButtonVariant,
  controlHeight,
  controlStates,
  disabledOpacity,
  type HumColors,
  type MotionSettings,
  radius,
  type Scheme,
  spacing,
} from "@hum/tokens";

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
    color: variant === "secondary" ? colors.textPrimary : colors.ctaPrimaryFg,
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
