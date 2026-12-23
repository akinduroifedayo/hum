import {
  assetPicture,
  type ColorTokenName,
  colorTokenNames,
  controlHeight,
  disabledOpacity,
  displayTitleCap,
  enamelLayout,
  fontFamilies,
  iconSize,
  motion,
  peopleStyle,
  primitives,
  radius,
  railTokens,
  type Scheme,
  settle,
  shadows,
  spacing,
  type TokenValue,
  type TypeRole,
  tokenValue,
  type WebTypeStyle,
  webDimensions,
  webFlat,
  webNarrowTitle,
  webRadius,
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

const colorLine = ([name, value]: [string, TokenValue]) =>
  `--${name}: ${cssValue(value)};`;

/** What panels, cards and pages lie on (DESIGN.md "Elevation & Depth"). */
export function depthLines(): string[] {
  return Object.entries(webFlat).map(([name, value]) => `--${name}: ${value};`);
}

/**
 * A scheme's whole set, so a light part in a dark page (or the reverse) and a
 * panel inside the rail take every colour, and a token that points at another
 * resolves where it is used.
 */
function schemeLines(scheme: Scheme): string[] {
  const { float, modal, scrim } = shadows[scheme];
  return [
    ...colorTokenNames.map((name) =>
      colorLine([name, tokenValue(scheme, name)]),
    ),
    `--shadow-float: ${float};`,
    `--shadow-modal: ${modal};`,
    `--scrim: ${scrim};`,
    ...depthLines(),
    `color-scheme: ${scheme};`,
  ];
}

/** The rail is navy in both schemes, so dark states only what differs. */
function railLines(scheme: Scheme): string[] {
  const light = Object.entries(railTokens.light).map(colorLine);
  if (scheme === "light") return light;
  return Object.entries(railTokens.dark)
    .map(colorLine)
    .filter((line) => !light.includes(line));
}

const typeRoles = Object.keys(webType) as TypeRole[];

/**
 * A role's font size. The page title follows the browser font size in rem up to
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

const NOT_LIGHT = ':root:not([data-theme="light"])';
const DARK = ':root[data-theme="dark"]';
const RAIL = ".shell-dock";
// A panel opened from the rail with no theme of its own follows the page.
const RAIL_PANEL = `${RAIL} .dock-tip:not([data-theme])`;
// Below this the sign-in page lays its rail out as a header, in page colours.
const RAIL_WIDTH = "(min-width: 768px)";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** Each dark rule is at least as specific as the light one before it. */
function colorBlocks(): string[] {
  return [
    block(
      [":root", '[data-theme="light"]', RAIL_PANEL].join(",\n"),
      schemeLines("light"),
    ),
    media(
      SYSTEM_DARK,
      `${NOT_LIGHT},\n  ${NOT_LIGHT} ${RAIL_PANEL}`,
      schemeLines("dark"),
    ),
    block(
      ['[data-theme="dark"]', `${DARK} ${RAIL_PANEL}`].join(",\n"),
      schemeLines("dark"),
    ),
    media(RAIL_WIDTH, RAIL, railLines("light")),
    media(
      `${RAIL_WIDTH} and ${SYSTEM_DARK}`,
      `${NOT_LIGHT} ${RAIL}`,
      railLines("dark"),
    ),
    media(RAIL_WIDTH, `${DARK} ${RAIL}`, railLines("dark")),
  ];
}

/**
 * Generates `tokens.css`: primitives, type, radius, spacing and motion on
 * `:root`; then every colour for Light Daylight; OLED dark when the system
 * prefers dark (unless `data-theme="light"` forces light) or when
 * `data-theme="dark"` forces dark; the navy rail in each; and the narrow page
 * title, People layout and Reduce Motion overrides.
 */
export function generateCss(): string {
  const root: string[] = [];
  for (const [name, value] of Object.entries(primitives)) {
    root.push(`--hum-${name}: ${value};`);
  }
  for (const [name, value] of Object.entries(fontFamilies)) {
    root.push(`--font-${name}: ${value};`);
  }
  for (const role of typeRoles) {
    root.push(...typeLines(role, webType[role]));
  }
  for (const [name, value] of Object.entries({ ...radius, ...webRadius })) {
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

  const title = { ...webType["title-page"], ...webNarrowTitle };
  const reduced = [
    "--press-scale: 1;",
    ...settleDurations.map(([name]) => `--duration-${name}: 0ms;`),
    `--duration-fade: ${motion.webReducedFadeDuration}ms;`,
  ];

  return `${[
    "/* Generated by @hum/tokens from src/tokens.ts. Do not edit by hand: run `pnpm --filter @hum/tokens generate`. */",
    block(":root", root),
    ...colorBlocks(),
    media(`(max-width: ${webNarrowTitle.maxWidth}px)`, ":root", [
      `--type-title-page-size: ${webTypeSize(title)};`,
      `--type-title-page-line-height: ${title.lineHeight};`,
    ]),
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
