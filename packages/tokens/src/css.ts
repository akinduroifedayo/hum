import {
  type ColorTokenName,
  colorTokenNames,
  colorTokens,
  controlHeight,
  disabledOpacity,
  enamelLayout,
  fontFamilies,
  iconSize,
  motion,
  peopleStyle,
  primitives,
  radius,
  shadows,
  spacing,
  type TokenValue,
  type TypeRole,
  webDimensions,
  webType,
} from "./tokens.ts";

function cssValue(value: TokenValue): string {
  if (typeof value === "string") return value;
  if ("primitive" in value) return `var(--hum-${value.primitive})`;
  return `var(--${value.token})`;
}

function block(selector: string, lines: string[], indent = ""): string {
  return `${indent}${selector} {\n${lines.map((l) => `${indent}  ${l}`).join("\n")}\n${indent}}`;
}

function media(query: string, selector: string, lines: string[]): string {
  return `@media ${query} {\n${block(selector, lines, "  ")}\n}`;
}

/**
 * Shadow and scrim lines for a scheme. The Quiet Flow names are aliases,
 * declared again in each block so a nested `data-theme` resolves them there.
 */
function shadowLines(scheme: "light" | "dark"): string[] {
  const s = shadows[scheme];
  return [
    `--shadow-plate: ${s.plate};`,
    `--shadow-raised: ${s.raised};`,
    `--shadow-drag: ${s.drag};`,
    `--scrim: ${s.scrim};`,
    "--shadow-sheet: var(--shadow-plate);",
    "--shadow-float: var(--shadow-raised);",
    "--shadow-modal: var(--shadow-raised);",
  ];
}

function darkLines(): string[] {
  const lines = (
    Object.entries(colorTokens.darkOverrides) as [ColorTokenName, TokenValue][]
  ).map(([name, value]) => `--${name}: ${cssValue(value)};`);
  lines.push(...shadowLines("dark"));
  lines.push("color-scheme: dark;");
  return lines;
}

const typeRoles = Object.keys(webType) as TypeRole[];

/**
 * Generates `tokens.css`: primitives, semantic and component colours for Light
 * Daylight on `:root`; Neutral Night dark when the system prefers dark (unless
 * `data-theme="light"` forces light) or when `data-theme="dark"` forces dark;
 * type, radius, spacing, shadow and motion tokens; and the Reduce Motion and
 * Reduce Transparency overrides.
 */
export function generateCss(): string {
  const root: string[] = [];
  for (const [name, value] of Object.entries(primitives)) {
    root.push(`--hum-${name}: ${value};`);
  }
  for (const name of colorTokenNames) {
    root.push(`--${name}: ${cssValue(colorTokens.light[name])};`);
  }
  for (const [name, value] of Object.entries(fontFamilies)) {
    root.push(`--font-${name}: ${value};`);
  }
  for (const role of typeRoles) {
    const s = webType[role];
    root.push(`--type-${role}-family: var(--font-${s.family});`);
    root.push(`--type-${role}-size: ${s.size}px;`);
    root.push(`--type-${role}-weight: ${s.weight};`);
    root.push(`--type-${role}-line-height: ${s.lineHeight};`);
    root.push(`--type-${role}-tracking: ${s.letterSpacing}em;`);
    if (s.fontFeature) root.push(`--type-${role}-features: ${s.fontFeature};`);
  }
  for (const [name, value] of Object.entries(radius)) {
    root.push(`--radius-${name}: ${value}px;`);
  }
  for (const [name, value] of Object.entries(spacing)) {
    root.push(`--space-${name}: ${value}px;`);
  }
  for (const [name, value] of Object.entries(webDimensions)) {
    root.push(`--${name}: ${value}px;`);
  }
  const web = enamelLayout.web;
  root.push(`--top-bar-height: ${web.topBar}px;`);
  root.push(`--nav-plate-height: ${web.navPlate}px;`);
  root.push(`--nav-item-height: ${web.navItem}px;`);
  root.push(`--status-bar-height: ${web.statusBar}px;`);
  root.push(`--web-row-height: ${web.row}px;`);
  root.push(`--list-plate-width: ${web.listPlate}px;`);
  root.push(`--planner-slot-width: ${web.plannerSlot.width}px;`);
  root.push(`--planner-slot-height: ${web.plannerSlot.height}px;`);
  root.push(`--page-gutter: ${web.pageGutter}px;`);
  root.push(`--plate-gap: ${web.plateGap}px;`);
  root.push(`--opacity-access-ended: ${peopleStyle.endedOpacity};`);
  root.push(`--opacity-people-submitting: ${peopleStyle.submittingOpacity};`);
  root.push(`--people-empty-top: ${peopleStyle.emptyTop};`);
  root.push(`--icon-compact-size: ${iconSize.compact}px;`);
  root.push("--people-gutter: var(--space-3xl);");
  root.push("--people-pair-columns: repeat(2, minmax(0, 1fr));");
  root.push("--people-site-picker-max: calc(50% - var(--space-sm));");
  root.push(
    "--people-role-columns: var(--site-code-tile) minmax(0, var(--site-role-name-max)) minmax(0, 1fr);",
  );
  root.push("--people-role-chips-column: auto;");
  root.push("--people-empty-padding-start: calc(var(--space-3xl) * 3);");
  root.push("--people-empty-padding-end: var(--space-3xl);");
  root.push(`--height-btn-primary: ${controlHeight.web.buttonPrimary}px;`);
  root.push(`--height-btn-ai: ${controlHeight.web.buttonAiConfirm}px;`);
  root.push(`--height-btn-secondary: ${controlHeight.web.buttonSecondary}px;`);
  root.push(`--height-input: ${controlHeight.web.input}px;`);
  root.push(`--opacity-disabled: ${disabledOpacity};`);
  root.push(...shadowLines("light"));
  root.push(`--ease-out: ${motion.easeOut};`);
  root.push(`--ease-in-out: ${motion.easeInOut};`);
  root.push(`--ease-drawer: ${motion.easeDrawer};`);
  root.push(`--duration-press: ${motion.pressDuration}ms;`);
  root.push(`--duration-popover: ${motion.popoverDuration}ms;`);
  root.push(`--duration-segment: ${motion.segmentDuration}ms;`);
  root.push(`--duration-drawer-edge: ${motion.drawerEdgeDuration}ms;`);
  root.push(`--duration-drawer-float: ${motion.drawerFloatDuration}ms;`);
  root.push(`--duration-fade: ${motion.reducedFadeDuration}ms;`);
  root.push(`--press-scale: ${motion.pressScale};`);
  root.push("color-scheme: light;");

  const reduced = [
    "--press-scale: 1;",
    "--duration-press: 0ms;",
    "--duration-popover: 0ms;",
    "--duration-segment: 0ms;",
    "--duration-drawer-edge: 0ms;",
    "--duration-drawer-float: 0ms;",
  ];

  return `${[
    "/* Generated by @hum/tokens from src/tokens.ts. Do not edit by hand: run `pnpm --filter @hum/tokens generate`. */",
    block(":root", root),
    media(
      "(prefers-color-scheme: dark)",
      ':root:not([data-theme="light"])',
      darkLines(),
    ),
    block('[data-theme="dark"]', darkLines()),
    media(`(max-width: ${peopleStyle.web.narrowMax}px)`, ":root", [
      "--people-gutter: var(--space-lg);",
    ]),
    media(`(max-width: ${peopleStyle.web.stackedMax}px)`, ":root", [
      "--people-pair-columns: minmax(0, 1fr);",
      "--people-site-picker-max: none;",
      "--people-role-columns: var(--site-code-tile) minmax(0, 1fr);",
      "--people-role-chips-column: 2;",
      "--people-empty-padding-start: var(--space-lg);",
      "--people-empty-padding-end: var(--space-lg);",
    ]),
    media("(prefers-reduced-motion: reduce)", ":root", reduced),
  ].join("\n\n")}\n`;
}
