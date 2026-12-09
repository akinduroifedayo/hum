import { type NativePlatform, radius, type Scheme, spacing } from "@hum/tokens";

// Plain rules behind the phone's load, error and offline states (DESIGN.md
// "Empty, Loading, Error and Offline"), kept apart from the views so they
// can be tested without React Native.

/** A static skeleton bar: `--bg-tray`, 12pt high, 6pt corners. */
export const skeletonBar = {
  height: spacing.md,
  radius: radius.status,
} as const;

/** The layout a skeleton stands in for. */
export type SkeletonShape = "document" | "cost" | "lines" | "settings";

const shapes: Record<SkeletonShape, readonly `${number}%`[]> = {
  // A title, two meta lines and the start of the preview.
  document: ["60%", "40%", "30%", "100%"],
  // The total, the share bar and two tile lines.
  cost: ["35%", "100%", "80%", "60%"],
  lines: ["90%", "70%", "80%"],
  // A section heading, then rows.
  settings: ["40%", "100%", "100%", "70%", "100%"],
};

/** The bar widths for one skeleton, top to bottom. */
export function skeletonRows(shape: SkeletonShape): readonly string[] {
  return shapes[shape];
}

/**
 * How a load error shows: an inset plate under the header on iOS, an
 * actionable Snackbar on Android. A section inside a page has no screen edge
 * for a Snackbar, so there it is the plate on both.
 */
export function loadFailedLook(
  platform: NativePlatform,
  snackbarBottom?: number,
): "plate" | "snackbar" {
  return platform === "android" && snackbarBottom !== undefined
    ? "snackbar"
    : "plate";
}

/** The one offline glyph's colour token: signal amber in light, secondary in dark. */
export function offlineGlyph(scheme: Scheme): "amber" | "textSecondary" {
  return scheme === "dark" ? "textSecondary" : "amber";
}
