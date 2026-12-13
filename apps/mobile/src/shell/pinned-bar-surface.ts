import type { NativePlatform } from "@hum/tokens";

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
} as const;

export type PinnedBarSurface = "blur" | "opaque";

/**
 * What a pinned bar draws: the blur, or an opaque canvas. Reduced
 * Transparency always solidifies it (DESIGN.md *Reduced Motion &
 * Transparency*). Android drew no blur (a Pixel 7), and page text reads
 * through a bare 88% canvas, so the bar is opaque there.
 */
export function pinnedBarSurface({
  platform,
  reduceTransparency,
}: {
  platform: NativePlatform;
  reduceTransparency: boolean;
}): PinnedBarSurface {
  return reduceTransparency || platform === "android" ? "opaque" : "blur";
}
