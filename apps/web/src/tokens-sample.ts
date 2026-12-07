// i18n-ignore-file: development sample (dev preview data, or the design tokens page at /tokens), not product copy
import {
  type ButtonState,
  type ButtonVariant,
  buttonVariants,
  colorTokenNames,
  controlStates,
  type InputState,
  primitives,
  radius,
  spacing,
  type TypeRole,
  webType,
} from "@hum/tokens";

export type Page = "shell" | "tokens" | "health";

export function pageForPath(pathname: string): Page {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/tokens") return "tokens";
  if (path === "/health") return "health";
  return "shell";
}

export const sampleText: Readonly<Record<TypeRole, string>> = {
  "title-page": "WO-1042 Replace drive belt on Line 3",
  "title-section": "Drive Motor M-304",
  "row-title": "Parts kitted",
  body: "Lock out the isolator, then check belt tension at both pulleys.",
  meta: "BIN C-14 · LEAD TIME 2D",
  pill: "Ready",
  telemetry: "00:42:18 · 68.4 °C · AST-0304",
};

export const buttonLabels: Readonly<Record<ButtonVariant, string>> = {
  primary: "Mark met",
  secondary: "Dismiss",
};

export interface Sample {
  primitives: { name: string; cssVar: string; value: string }[];
  colors: { name: string; cssVar: string }[];
  type: { role: TypeRole; text: string }[];
  radii: { name: string; cssVar: string; px: number }[];
  spacing: { name: string; cssVar: string; px: number }[];
  buttons: { variant: ButtonVariant; states: readonly ButtonState[] }[];
  inputs: readonly InputState[];
}

/** Everything the sample page shows, taken from the token source. */
export function buildSample(): Sample {
  return {
    primitives: Object.entries(primitives).map(([name, value]) => ({
      name,
      cssVar: `--hum-${name}`,
      value,
    })),
    colors: colorTokenNames.map((name) => ({ name, cssVar: `--${name}` })),
    type: (Object.keys(webType) as TypeRole[]).map((role) => ({
      role,
      text: sampleText[role],
    })),
    radii: Object.entries(radius).map(([name, px]) => ({
      name,
      cssVar: `--radius-${name}`,
      px,
    })),
    spacing: Object.entries(spacing).map(([name, px]) => ({
      name,
      cssVar: `--space-${name}`,
      px,
    })),
    buttons: buttonVariants.map((variant) => ({
      variant,
      states: controlStates.button,
    })),
    inputs: controlStates.input,
  };
}
