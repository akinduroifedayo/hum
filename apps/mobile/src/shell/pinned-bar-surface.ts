import type { NativePlatform } from "@hum/tokens";
import type { Look } from "./next-look.ts";

/**
 * DESIGN.md *Phone pinned action bar*: the canvas at 88% over a 16px
 * background blur (iOS), a 36px fade above, padding 10px 16px plus the home
 * indicator's inset.
 */
export const pinnedBar = {
  fade: 36,
  paddingTop: 10,
  paddingBottom: 10,
  paddingHorizontal: 16,
  canvasOpacity: 0.88,
  // Expo divides by 4.
  blurIntensity: 64,
  /** The new look has no fade, so the last row stops this far above the line. */
  nextGap: 16,
} as const;

/** What a scroll end pads so its last row clears a bar `height` tall. */
export const pinnedBarClearance = (height: number, look: Look): number =>
  height + (look === "next" ? pinnedBar.nextGap : pinnedBar.fade);

export type PinnedBarSurface = "blur" | "opaque";

/**
 * What a pinned bar draws: the blur, or an opaque canvas. Reduced
 * Transparency always solidifies it (DESIGN.md *Reduced Motion &
 * Transparency*). Android drew no blur (a Pixel 7), and page text reads
 * through a bare 88% canvas, so the bar is opaque there. The new look's bar is
 * always opaque.
 */
export function pinnedBarSurface({
  platform,
  reduceTransparency,
  look = "today",
}: {
  platform: NativePlatform;
  reduceTransparency: boolean;
  look?: Look;
}): PinnedBarSurface {
  return reduceTransparency || platform === "android" || look === "next"
    ? "opaque"
    : "blur";
}
