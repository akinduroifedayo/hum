import type { HumColors } from "@hum/tokens";

/**
 * The add button (`+` on iOS, the FAB on Android) and the asset screens'
 * `Flag equipment` FAB (#97): brand violet with a white icon and label since
 * Pass 2 (DESIGN.md "Pass 2 look › iOS / Android"), in both themes.
 */
export function fabFill(colors: HumColors) {
  return { bg: colors.brandViolet, fg: colors.textOnFill };
}
