import {
  nextColorNames,
  nextDepth,
  nextNarrowTitle,
  nextRailTokens,
  nextReducedFade,
  nextSizes,
  nextTokenValue,
  nextWebType,
} from "./next.ts";
import {
  assetPicture,
  type ColorTokenName,
  colorTokenNames,
  colorTokens,
  controlHeight,
  depth,
  disabledOpacity,
  displayTitleCap,
  enamelLayout,
  fontFamilies,
  iconSize,
  liftShadow,
  motion,
  peopleStyle,
  primitives,
  radius,
  type Scheme,
  settle,
  shadows,
  spacing,
  type TokenValue,
  type TypeRole,
  type WebTypeStyle,
  washGradient,
  webDimensions,
  webRootFontSize,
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

function shadowLines(scheme: "light" | "dark"): string[] {
  const s = shadows[scheme];
  return [
    `--shadow-sheet: ${s.sheet};`,
    `--shadow-float: ${s.float};`,
    `--shadow-modal: ${s.modal};`,
    `--scrim: ${s.scrim};`,
  ];
}

/** The page wash and the lifted card (DESIGN.md "Pass 2 look"). */
export function depthLines(scheme: "light" | "dark"): string[] {
  return [
    `--wash-page: ${washGradient(scheme)};`,
    `--lift-bg: var(--${depth[scheme].lift.surface});`,
    `--lift-shadow: ${liftShadow(scheme, "web")};`,
  ];
}

function darkLines(): string[] {
  const lines = (
    Object.entries(colorTokens.darkOverrides) as [ColorTokenName, TokenValue][]
  ).map(([name, value]) => `--${name}: ${cssValue(value)};`);
  lines.push(...shadowLines("dark"));
  lines.push(...depthLines("dark"));
  lines.push("color-scheme: dark;");
  return lines;
}

const typeRoles = Object.keys(webType) as TypeRole[];

/**
 * A role's font size. Barlow titles follow the browser font size in rem up to
 * `displayTitleCap`; the dense desk scale stays in px.
 */
export function webTypeSize(s: WebTypeStyle): string {
  if (s.family !== "display") return `${s.size}px`;
  return `min(${s.size / webRootFontSize}rem, ${displayTitleCap}px)`;
}

/** `--duration-<name>` and `--duration-<name>-exit`, in ms, from the Settle table. */
const settleDurations: [name: string, ms: number][] = Object.entries(
  settle,
).flatMap(([name, move]): [string, number][] =>
  "exit" in move
    ? [
        [name, move.enter],
        [`${name}-exit`, move.exit],
      ]
    : [[name, move.enter]],
);

function typeLines(role: TypeRole, s: WebTypeStyle): string[] {
  const lines = [
    `--type-${role}-family: var(--font-${s.family});`,
    `--type-${role}-size: ${webTypeSize(s)};`,
    `--type-${role}-weight: ${s.weight};`,
    `--type-${role}-line-height: ${s.lineHeight};`,
    `--type-${role}-tracking: ${s.letterSpacing}em;`,
  ];
  if (s.fontFeature) lines.push(`--type-${role}-features: ${s.fontFeature};`);
  return lines;
}

const NEXT = '[data-look="next"]';
const NOT_LIGHT = ':not([data-theme="light"])';
const DARK = '[data-theme="dark"]';
// A panel opened from the rail with no theme of its own follows the page.
const RAIL_PANEL = ".shell-dock .dock-tip:not([data-theme])";

// Below this the sign-in page lays its rail out as a header, in page colours.
const RAIL_WIDTH = "(min-width: 768px)";

/**
 * Every colour, not only the changed ones, so a light part in a dark page (or
 * the reverse) and a panel inside the rail take the whole set, and a token
 * that points at another resolves where it is used.
 */
function nextColorLines(scheme: Scheme): string[] {
  return [
    ...nextColorNames.map(
      (name) => `--${name}: ${cssValue(nextTokenValue(scheme, name))};`,
    ),
    ...shadowLines(scheme).filter((l) => !l.startsWith("--shadow-sheet:")),
    ...Object.entries(nextDepth).map(([name, value]) => `--${name}: ${value};`),
    `color-scheme: ${scheme};`,
  ];
}

const railLine = ([name, value]: [string, TokenValue]) =>
  `--${name}: ${cssValue(value)};`;

/** The rail is navy in both themes, so dark states only what differs. */
function nextRailLines(scheme: Scheme): string[] {
  const light = Object.entries(nextRailTokens.light).map(railLine);
  if (scheme === "light") return light;
  return Object.entries(nextRailTokens.dark)
    .map(railLine)
    .filter((line) => !light.includes(line));
}

/**
 * The new look, all of it under `[data-look="next"]`. Each dark rule is at
 * least as specific as the light one before it, so the later rule wins.
 */
function nextBlocks(): string[] {
  const title = { ...nextWebType["title-page"], ...nextNarrowTitle };
  return [
    block(`:root${NEXT}`, [
      ...(Object.entries(nextWebType) as [TypeRole, WebTypeStyle][]).flatMap(
        ([role, style]) => typeLines(role, style),
      ),
      ...Object.entries(nextSizes).map(([name, px]) => `--${name}: ${px}px;`),
    ]),
    media(`(max-width: ${nextNarrowTitle.maxWidth}px)`, `:root${NEXT}`, [
      `--type-title-page-size: ${webTypeSize(title)};`,
      `--type-title-page-line-height: ${title.lineHeight};`,
    ]),
    block(
      [
        `:root${NEXT}`,
        `${NEXT} [data-theme="light"]`,
        `${NEXT} ${RAIL_PANEL}`,
      ].join(",\n"),
      nextColorLines("light"),
    ),
    media(
      "(prefers-color-scheme: dark)",
      `:root${NEXT}${NOT_LIGHT},\n  ${NEXT}${NOT_LIGHT} ${RAIL_PANEL}`,
      nextColorLines("dark"),
    ),
    block(
      [
        `${NEXT}${DARK}`,
        `${NEXT} ${DARK}`,
        `${NEXT}${DARK} ${RAIL_PANEL}`,
      ].join(",\n"),
      nextColorLines("dark"),
    ),
    media(RAIL_WIDTH, `${NEXT} .shell-dock`, nextRailLines("light")),
    media(
      `${RAIL_WIDTH} and (prefers-color-scheme: dark)`,
      `${NEXT}${NOT_LIGHT} .shell-dock`,
      nextRailLines("dark"),
    ),
    media(RAIL_WIDTH, `${NEXT}${DARK} .shell-dock`, nextRailLines("dark")),
    media("(prefers-reduced-motion: reduce)", `:root${NEXT}`, [
      `--duration-fade: ${nextReducedFade}ms;`,
    ]),
  ];
}

/**
 * Generates `tokens.css`: primitives, semantic and component colours for Light
 * Daylight on `:root`; OLED dark when the system prefers dark (unless
 * `data-theme="light"` forces light) or when `data-theme="dark"` forces dark;
 * type, radius, spacing, shadow and motion tokens; the Reduce Motion and
 * Reduce Transparency overrides; and last the new look, behind its switch.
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
    root.push(...typeLines(role, webType[role]));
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
  root.push(`--sidebar-width: ${web.sidebar}px;`);
  root.push(`--narrow-bar-height: ${web.narrowBar}px;`);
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
  root.push(`--height-btn-secondary: ${controlHeight.web.buttonSecondary}px;`);
  root.push(`--height-input: ${controlHeight.web.input}px;`);
  root.push(`--opacity-disabled: ${disabledOpacity};`);
  root.push(...shadowLines("light"));
  root.push(...depthLines("light"));
  root.push(`--ease-out: ${motion.easeOut};`);
  root.push(`--ease-in-out: ${motion.easeInOut};`);
  root.push(`--ease-drawer: ${motion.easeDrawer};`);
  for (const [name, ms] of settleDurations) {
    root.push(`--duration-${name}: ${ms}ms;`);
  }
  root.push(`--duration-fade: ${motion.reducedFadeDuration}ms;`);
  root.push(`--asset-picture-fade: ${assetPicture.fadeDuration}ms;`);
  root.push(
    `--asset-picture-compact-size: ${assetPicture.native.header.size}px;`,
  );
  root.push(
    `--asset-picture-compact-icon: ${assetPicture.native.header.icon}px;`,
  );
  root.push(`--press-scale: ${motion.pressScale};`);
  root.push("color-scheme: light;");

  const reduced = [
    "--press-scale: 1;",
    ...settleDurations.map(([name]) => `--duration-${name}: 0ms;`),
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
    ...nextBlocks(),
  ].join("\n\n")}\n`;
}
