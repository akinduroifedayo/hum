import type { HumColors } from "@hum/tokens";

/**
 * The asset screens' `Flag equipment` FAB (#97): brand violet with a white
 * icon and label since Pass 2 (DESIGN.md "Equipment Flags"), in both themes.
 */
export function flagFabFill(colors: HumColors) {
  return { bg: colors.brandViolet, fg: colors.textOnFill };
}
