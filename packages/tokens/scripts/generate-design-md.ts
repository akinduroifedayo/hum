// Rewrites DESIGN.md's front matter colours and its ```css tokens.css and
// ```ts humTheme blocks from src/tokens.ts. `test/design-md.test.ts` fails if
// the blocks drift.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { depthLines } from "../src/css.ts";
import { humTheme } from "../src/theme.ts";
import {
  type ColorTokenName,
  colorTokenNames,
  colorTokens,
  type PrimitiveName,
  primitives,
  resolvedColors,
  type Scheme,
  type TokenValue,
} from "../src/tokens.ts";

const target = fileURLToPath(new URL("../../../DESIGN.md", import.meta.url));

/** Primitive families in DESIGN.md order, each under its comment. */
const families: readonly [comment: string, test: RegExp][] = [
  [
    "Legacy colour references for printed material",
    /^(violet-950|marigold-300|porcelain-50)$/,
  ],
  ["Blue navigation colours under legacy names", /^(violet-|white$)/],
  ["Hum Blue surfaces, actions and labels", /^register-/],
  ["Graphite neutrals (OKLCH hue 268)", /^graphite-/],
  [
    "Brand neutrals: the hold panel and the light focus ring",
    /^(porcelain-100|ink-900)$/,
  ],
  ["Signals: fill, text and tint per theme", /^(clear|amber|redline|focus)-/],
  [
    "The dark focus ring and the ring on the dock; the dark scale picker",
    /^cobalt-/,
  ],
  ["Capacity hatching (pattern fills, not state colour)", /^crimson-/],
  ["Chart data series (chart marks only, never status)", /^iris-/],
];

function cssValue(value: TokenValue): string {
  if (typeof value === "string") return value;
  if ("primitive" in value) return `var(--hum-${value.primitive})`;
  return `var(--${value.token})`;
}

/** Joins declarations into lines of at most `width` characters. */
function wrap(decls: string[], indent: string, width = 120): string[] {
  const lines: string[] = [];
  let line = "";
  for (const d of decls) {
    if (line && indent.length + line.length + 1 + d.length > width) {
      lines.push(indent + line);
      line = d;
    } else {
      line = line ? `${line} ${d}` : d;
    }
  }
  if (line) lines.push(indent + line);
  return lines;
}

/** Semantic and component tokens share a line per prefix (`bg`, `signal-clear`, …). */
function groupKey(name: string): string {
  const signal = /^signal-(\w+)/.exec(name);
  return signal ? `signal-${signal[1]}` : (name.split("-")[0] as string);
}

function tokenLines(entries: [ColorTokenName, TokenValue][]): string[] {
  const groups = new Map<string, string[]>();
  for (const [name, value] of entries) {
    const key = groupKey(name);
    const decl = `--${name}: ${cssValue(value)};`;
    groups.set(key, [...(groups.get(key) ?? []), decl]);
  }
  return [...groups.values()].flatMap((decls) => wrap(decls, "  "));
}

const component = /^(btn|nav|tab|hold|interlock|capacity)-/;

function cssBlock(): string {
  const names = Object.keys(primitives) as PrimitiveName[];
  const lines = [
    "/* tokens.css — Layer 1 (Primitives) -> Layer 2 (Semantic) -> Layer 3 (Component) */",
    ":root {",
  ];
  for (const [comment, test] of families) {
    const members = names.filter(
      (n) => test.test(n) && families.find(([, t]) => t.test(n))?.[1] === test,
    );
    lines.push(`  /* ${comment} */`);
    lines.push(
      ...wrap(
        members.map((n) => `--hum-${n}: ${primitives[n]};`),
        "  ",
      ),
    );
  }
  const unplaced = names.filter((n) => !families.some(([, t]) => t.test(n)));
  if (unplaced.length) throw new Error(`No family for ${unplaced.join(", ")}`);

  const light = colorTokenNames.map(
    (n) => [n, colorTokens.light[n]] as [ColorTokenName, TokenValue],
  );
  lines.push("", "  /* Semantic (Light Daylight) */");
  lines.push(...tokenLines(light.filter(([n]) => !component.test(n))));
  lines.push("", "  /* Component */");
  lines.push(...tokenLines(light.filter(([n]) => component.test(n))));
  lines.push("", "  /* Wash and lift (Pass 2 look) */");
  lines.push(...depthLines("light").map((l) => `  ${l}`));
  lines.push("}", "", '[data-theme="dark"] {');
  lines.push(
    ...tokenLines(
      Object.entries(colorTokens.darkOverrides) as [
        ColorTokenName,
        TokenValue,
      ][],
    ),
  );
  lines.push(...depthLines("dark").map((l) => `  ${l}`));
  lines.push("}");
  return lines.join("\n");
}

/** DESIGN.md lists the first 22 Expo keys, five lines a scheme. */
const themeRows: readonly number[] = [5, 4, 4, 3, 3, 3];

function themeBlock(): string {
  const scheme = (s: Scheme) => {
    const entries = Object.entries(humTheme[s]).slice(0, 22);
    const out: string[] = [];
    let at = 0;
    for (const n of themeRows) {
      const row = entries.slice(at, at + n);
      at += n;
      out.push(`    ${row.map(([k, v]) => `${k}: '${v}',`).join(" ")}`);
    }
    return [`  ${s}: {`, ...out, "  },"].join("\n");
  };
  return [
    "// theme.ts — Expo / React Native 1:1 token map",
    "export const humTheme = {",
    scheme("light"),
    scheme("dark"),
    "} as const;",
  ].join("\n");
}

/** Front matter colour keys, each the token (or primitive) it summarises. */
const frontMatterColours: Readonly<
  Record<string, readonly [Scheme, ColorTokenName] | PrimitiveName>
> = {
  "rail-chrome": ["light", "bg-dock"],
  "alabaster-tray": ["light", "bg-tray"],
  "ceramic-sheet": ["light", "bg-sheet"],
  elevated: ["light", "bg-elevated"],
  "ios-ground": ["light", "bg-ground"],
  "porcelain-hold": ["light", "hold-panel-bg"],
  "ink-primary": ["light", "text-primary"],
  "ink-secondary": ["light", "text-secondary"],
  "ink-muted": ["light", "text-muted"],
  "ink-focus": ["light", "focus-ring"],
  "control-line": ["light", "border-control"],
  "hairline-light": ["light", "border-hairline"],
  "strong-line-light": ["light", "border-strong"],
  "sidebar-label": ["light", "nav-fg"],
  "dark-ground": ["dark", "bg-ground"],
  "dark-sheet": ["dark", "bg-sheet"],
  "dark-elevated": ["dark", "bg-elevated"],
  "ink-dark-primary": ["dark", "text-primary"],
  "ink-dark-secondary": ["dark", "text-secondary"],
  "ink-dark-muted": ["dark", "text-muted"],
  "control-line-dark": ["dark", "border-control"],
  "hairline-dark": ["dark", "border-hairline"],
  "strong-line-dark": ["dark", "border-strong"],
  "action-label": ["light", "btn-primary-fg"],
  "blue-action": ["light", "btn-primary-bg"],
  "blue-action-dark": ["dark", "btn-primary-bg"],
  "hum-blue": ["light", "brand-violet"],
  "hum-blue-dark": ["dark", "brand-violet"],
  "hum-blue-dark-label": ["dark", "tab-current-fg"],
  white: "white",
  "cobalt-signal": ["light", "signal-focus"],
  "cobalt-dark": "cobalt-600",
  "cobalt-dark-ink": ["dark", "signal-focus"],
  "cobalt-tint": ["light", "signal-focus-bg"],
  "cobalt-dark-tint": ["dark", "signal-focus-bg"],
  "interlock-clear": ["light", "signal-clear"],
  "interlock-clear-ink": ["light", "signal-clear-text"],
  "interlock-clear-dark-ink": ["dark", "signal-clear-text"],
  "interlock-clear-tint": ["light", "signal-clear-bg"],
  "interlock-clear-dark-tint": ["dark", "signal-clear-bg"],
  "safety-amber": ["light", "signal-amber"],
  "safety-amber-ink": ["light", "signal-amber-text"],
  "safety-amber-dark-ink": ["dark", "signal-amber-text"],
  "safety-amber-tint": ["light", "signal-amber-bg"],
  "safety-amber-dark-tint": ["dark", "signal-amber-bg"],
  "thermal-redline": ["light", "signal-redline"],
  "thermal-redline-ink": ["light", "signal-redline-text"],
  "thermal-redline-dark-ink": ["dark", "signal-redline-text"],
  "thermal-redline-tint": ["light", "signal-redline-bg"],
  "thermal-redline-dark-tint": ["dark", "signal-redline-bg"],
};

function frontMatterBlock(): string {
  const resolved = {
    light: resolvedColors("light"),
    dark: resolvedColors("dark"),
  };
  const lines = Object.entries(frontMatterColours).map(([key, source]) => {
    const value =
      typeof source === "string"
        ? primitives[source]
        : resolved[source[0]][source[1]];
    return `  ${key}: "${value}"`;
  });
  return ["colors:", ...lines].join("\n");
}

function replaceFence(doc: string, lang: string, marker: string, body: string) {
  const re = new RegExp(`\`\`\`${lang}\\n[^\`]*?${marker}[\\s\\S]*?\`\`\``);
  if (!re.test(doc)) throw new Error(`No \`\`\`${lang} ${marker} block`);
  return doc.replace(re, `\`\`\`${lang}\n${body}\n\`\`\``);
}

let doc = readFileSync(target, "utf8");
if (!/^colors:\n(?: {2}.+\n)+(?=typography:)/m.test(doc)) {
  throw new Error("No front matter colors: block before typography:");
}
doc = doc.replace(
  /^colors:\n(?: {2}.+\n)+(?=typography:)/m,
  `${frontMatterBlock()}\n`,
);
doc = replaceFence(doc, "css", "tokens\\.css", cssBlock());
doc = replaceFence(doc, "ts", "humTheme", themeBlock());
writeFileSync(target, doc);
console.log(`wrote ${target}`);
