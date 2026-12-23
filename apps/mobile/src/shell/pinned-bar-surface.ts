/**
 * DESIGN.md *Phones*, "Bottom bar": a solid sheet with a 1px line above,
 * padding 10px 16px plus the home indicator's inset.
 */
export const pinnedBar = {
  paddingTop: 10,
  paddingBottom: 10,
  paddingHorizontal: 16,
  /** The bar has no fade, so the last row stops this far above its line. */
  gap: 16,
} as const;

/** What a scroll end pads so its last row clears a bar `height` tall. */
export const pinnedBarClearance = (height: number): number =>
  height + pinnedBar.gap;
