import {
  type ButtonVariant,
  controlHeight,
  controlStates,
  type HumColors,
  type MotionSettings,
  type NativePlatform,
  phoneSizes,
  radius,
  type Scheme,
  spacing,
} from "@hum/tokens";

/**
 * The system's own switch in Hum's colours: blue on, the field outline off.
 * iPhone pins a switch to the top of its row unless it is told where to sit;
 * `stacked` is for a switch under its words.
 */
export function switchLook(colors: HumColors, stacked = false) {
  return {
    style: {
      alignSelf: stacked ? ("flex-start" as const) : ("center" as const),
    },
    trackColor: { true: colors.link, false: colors.controlLine },
    thumbColor: colors.surface,
    ios_backgroundColor: colors.controlLine,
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
  /** Scale while pressed (1 under Reduce Motion). */
  pressedScale: number;
  /** Draw a 2px focus ring 2px outside the button. */
  focusRing: string | null;
}

/** A button that can't be used: grey, with words that still read. */
export function lockedButton(colors: HumColors) {
  return {
    backgroundColor: colors.skeleton,
    borderColor: colors.skeleton,
    color: colors.textSecondary,
  };
}

/**
 * Colours, size and state treatment for a core button, all from tokens:
 * Primary `ctaPrimaryBg`, Secondary `surface` with a 1px `controlLine` border,
 * Destructive `redline`, Danger a Secondary with red words. AI confirms use
 * Secondary. `50` tall in a list; the pinned action bar uses
 * `controlHeight.native.buttonPinned`.
 */
export function buttonLook(
  colors: HumColors,
  scheme: Scheme,
  variant: ButtonVariant | "danger" | "destructive",
  state: PhoneButtonState,
  motion: MotionSettings,
): ButtonLook {
  const [fill, ink] = {
    primary: [colors.ctaPrimaryBg, colors.ctaPrimaryFg],
    secondary: [colors.surface, colors.textPrimary],
    danger: [colors.surface, colors.redlineText],
    destructive: [
      colors.redline,
      scheme === "dark" ? colors.inverseBg : colors.textOnFill,
    ],
  }[variant] as [string, string];
  return {
    backgroundColor: fill,
    color: ink,
    borderColor:
      variant === "secondary" || variant === "danger"
        ? colors.controlLine
        : fill,
    borderWidth: 1,
    borderRadius: radius.action,
    minHeight: controlHeight.native.button,
    paddingHorizontal: spacing.lg,
    pressedScale: motion.pressScale,
    focusRing: state === "focus-visible" ? colors.focusRing : null,
    ...(state === "disabled" ? lockedButton(colors) : {}),
  };
}

export interface InputLook {
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  minHeight: number;
  backgroundColor: string;
  color: string;
  focusRing: string | null;
  /** Inline error colour beneath the field, never tooltip-only. */
  errorColor: string | null;
}

export function inputLook(
  colors: HumColors,
  state: (typeof controlStates.input)[number],
): InputLook {
  const off = state === "disabled";
  return {
    borderColor: state === "error" ? colors.redline : colors.controlLine,
    borderWidth: 1,
    borderRadius: radius.lg,
    minHeight: controlHeight.native.input,
    backgroundColor: off ? colors.surfaceSubtle : colors.surface,
    color: off ? colors.textSecondary : colors.textPrimary,
    focusRing: state === "focus-visible" ? colors.focusRing : null,
    errorColor: state === "error" ? colors.redline : null,
  };
}

export interface SegmentedLook {
  /** Grows past this when large text wraps a label. */
  minHeight: number;
  padding: number;
  borderWidth: number;
  borderRadius: number;
  segmentRadius: number;
  trackColor: string;
  trackLine: string;
  chosenColor: string;
  chosenLine: string;
}

/** A segment label's words: where its lines may break (#676). */
export const labelWords = (label: string) => label.match(/\S+/g) ?? [];

/**
 * Whether a row of `count` segments would split a word (#803). `track` is
 * the control's measured width and `widest` the widest label word measured
 * on one line. Each segment gets an equal share inside the track's padding
 * and the gaps, less its own line and side padding `padX`. When the widest word is
 * wider than that, the segments stack into a list.
 */
export function segmentsStack({
  track,
  widest,
  count,
  look,
  gap = 0,
  padX,
}: {
  track: number;
  widest: number;
  count: number;
  look: Pick<SegmentedLook, "padding" | "borderWidth">;
  /** Between one segment and the next. */
  gap?: number;
  padX: number;
}) {
  if (track <= 0 || widest <= 0 || count < 2) return false;
  const share =
    (track - 2 * (look.padding + look.borderWidth) - gap * (count - 1)) / count;
  return widest > share - 2 * (padX + look.borderWidth);
}

/** A segmented control: one tray with a raised choice (DESIGN.md *Phones*). */
export function segmentedLook(
  colors: HumColors,
  platform: NativePlatform,
): SegmentedLook {
  const { height, radius: corner } = phoneSizes.tabs;
  const padding = 2;
  const borderWidth = 1;
  return {
    minHeight: height[platform],
    padding,
    borderWidth,
    borderRadius: corner,
    segmentRadius: corner - padding - borderWidth,
    trackColor: colors.surfaceElevated,
    trackLine: colors.hairline,
    chosenColor: colors.surface,
    chosenLine: colors.controlLine,
  };
}

/**
 * One of a few choices in its own outline: a filter chip, a view, an equal
 * button. The chosen one gets a 2px blue outline on the blue tint; its
 * padding gives the extra point back, so choosing moves nothing.
 */
export function choiceLook(
  colors: HumColors,
  chosen: boolean,
  pad: { x: number; y: number },
) {
  const borderWidth = chosen ? 2 : 1;
  return {
    borderRadius: phoneSizes.tabs.radius,
    borderWidth,
    borderColor: chosen ? colors.link : colors.controlLine,
    backgroundColor: chosen ? colors.focusBg : colors.surface,
    paddingHorizontal: pad.x - borderWidth,
    paddingVertical: pad.y - borderWidth,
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

/** A visible line with its codes whole and its dots at line ends. */
export function dottedText(text: string): string {
  return dotsAtLineEnd(unbroken(text));
}

/** `hex` at `alpha`. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) =>
    Number.parseInt(hex.slice(i, i + 2), 16),
  );
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** A field Hum filled in: tinted, in a blue outline that reads at 3:1. */
export function filledFieldLook(colors: HumColors) {
  return {
    backgroundColor: colors.focusBg,
    borderColor: withAlpha(colors.focus, 0.7),
  };
}
