import type { HumColors } from "@hum/tokens";

/**
 * The add button (`+` on iOS, the FAB on Android) and the asset screens'
 * `Flag equipment` FAB (#97): `--brand-blue` with a white icon and label
 * (DESIGN.md "Patterns on every screen › iOS / Android"), in both themes.
 */
export function fabFill(colors: HumColors) {
  return { bg: colors.brandBlue, fg: colors.textOnFill };
}
