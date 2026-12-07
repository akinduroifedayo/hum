import type { NativePlatform } from "@hum/tokens";

/**
 * DESIGN.md *Phone pinned action bar*: the canvas at 88% over a 16px
 * background blur, a 36px fade above, padding 10px 16px plus the home
 * indicator's inset.
 */
export const pinnedBar = {
  fade: 36,
  paddingTop: 10,
  paddingBottom: 10,
  paddingHorizontal: 16,
  canvasOpacity: 0.88,
  /**
   * expo-blur's intensity. Android blurs at intensity / blurReductionFactor
   * (4), a 16px radius; iOS reads the same number, which the factor exists to
   * match.
   */
  blurIntensity: 64,
} as const;

export type PinnedBarSurface = "blur" | "opaque";

/**
 * What a pinned bar draws: the blur, or an opaque canvas with a hairline.
 * Reduced Transparency always solidifies it (DESIGN.md *Reduced Motion &
 * Transparency*). Android blurs only what a BlurTargetView holds, so a bar
 * with none is opaque there.
 */
export function pinnedBarSurface({
  platform,
  reduceTransparency,
  hasTarget,
}: {
  platform: NativePlatform;
  reduceTransparency: boolean;
  hasTarget: boolean;
}): PinnedBarSurface {
  if (reduceTransparency) return "opaque";
  if (platform === "android" && !hasTarget) return "opaque";
  return "blur";
}
