import { t } from "@hum/i18n/web";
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
  "title-page": t("web.tokens-sample.sampleText.title-page"),
  "title-section": t("web.tokens-sample.sampleText.title-section"),
  "row-title": t("web.tokens-sample.sampleText.row-title"),
  body: t("web.tokens-sample.sampleText.body"),
  meta: t("web.tokens-sample.sampleText.meta"),
  pill: t("web.tokens-sample.sampleText.pill"),
  telemetry: t("web.tokens-sample.sampleText.telemetry"),
};

export const buttonLabels: Readonly<Record<ButtonVariant, string>> = {
  primary: t("web.tokens-sample.buttonLabels.primary"),
  secondary: t("web.tokens-sample.buttonLabels.secondary"),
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
