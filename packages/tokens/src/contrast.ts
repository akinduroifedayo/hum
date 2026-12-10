/** WCAG 2.x contrast for `#RRGGBB` and `rgba(r, g, b, a)` colours. */

export type Rgb = readonly [number, number, number];

interface Rgba {
  readonly rgb: Rgb;
  readonly alpha: number;
}

export function parseColor(color: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex?.[1]) {
    const h = hex[1];
    return {
      rgb: [0, 2, 4].map((i) =>
        Number.parseInt(h.slice(i, i + 2), 16),
      ) as unknown as Rgb,
      alpha: 1,
    };
  }
  const rgba =
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(
      color.trim(),
    );
  if (rgba) {
    return {
      rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])],
      alpha: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  throw new Error(`Unsupported colour: ${color}`);
}

function over(top: Rgba, base: Rgb): Rgb {
  return top.rgb.map(
    (c, i) => c * top.alpha + (base[i] ?? 0) * (1 - top.alpha),
  ) as unknown as Rgb;
}

/** Composites `color` (which may be translucent) over an opaque `backdrop`. */
export function flatten(color: string, backdrop: string): Rgb {
  const base = parseColor(backdrop);
  if (base.alpha !== 1) throw new Error(`Backdrop must be opaque: ${backdrop}`);
  return over(parseColor(color), base.rgb);
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * Contrast ratio of `foreground` on `background`. A translucent background is
 * composited over `backdrop` first (e.g. a signal tint over the OLED surface).
 */
export function contrastRatio(
  foreground: string,
  background: string,
  backdrop?: string,
): number {
  const parsedBg = parseColor(background);
  let bg: Rgb = parsedBg.rgb;
  if (parsedBg.alpha !== 1) {
    if (backdrop === undefined) {
      throw new Error(`Translucent background ${background} needs a backdrop`);
    }
    bg = flatten(background, backdrop);
  }
  const fg = relativeLuminance(over(parseColor(foreground), bg));
  const b = relativeLuminance(bg);
  return (Math.max(fg, b) + 0.05) / (Math.min(fg, b) + 0.05);
}

/**
 * Minimum ratios: AAA and AA for normal text, AA-UI for non-text UI (WCAG
 * 1.4.11). `skeleton` is the floor for decorative loading bars against the
 * ground or sheet they sit on (design ruling on #661): seen, never read.
 */
export const contrastThreshold = {
  AAA: 7,
  AA: 4.5,
  "AA-UI": 3,
  skeleton: 1.1,
} as const;
export type ContrastLevel = keyof typeof contrastThreshold;
