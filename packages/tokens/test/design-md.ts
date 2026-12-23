// Reads the locked values out of DESIGN.md so tests compare code to the doc,
// not to a second hand-typed copy.
import { readFileSync } from "node:fs";

export const designMd = readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

function fenced(lang: string, marker: string): string {
  const re = new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``, "g");
  for (const m of designMd.matchAll(re)) {
    if (m[1]?.includes(marker)) return m[1];
  }
  throw new Error(`No \`\`\`${lang} block containing ${marker} in DESIGN.md`);
}

export type Declarations = Map<string, string>;

/** Custom property declarations of every rule in `css` that names `selector`, later rules winning. */
export function declarations(css: string, selector: string): Declarations {
  const out: Declarations = new Map();
  let found = false;
  for (const [, selectors, body] of css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const names = (selectors as string).split(",").map((s) => s.trim());
    if (!names.includes(selector)) continue;
    found = true;
    for (const m of (body as string).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      out.set(m[1] as string, (m[2] as string).trim().replace(/\s+/g, " "));
    }
  }
  if (!found) throw new Error(`No ${selector} block`);
  return out;
}

/** `css` without its media blocks: what holds at every width and setting. */
export const withoutMedia = (css: string) =>
  css.replace(/^@media [^{]+\{[\s\S]*?^\}\n?/gm, "");

/** Follows `var(--x)` references through a merged declaration map. */
export function resolveVar(decls: Declarations, name: string): string {
  let value = decls.get(name);
  const seen = new Set([name]);
  while (value !== undefined) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!ref?.[1]) return value;
    if (seen.has(ref[1])) throw new Error(`Cycle at ${ref[1]}`);
    seen.add(ref[1]);
    value = decls.get(ref[1]);
  }
  throw new Error(`Unresolved ${name}`);
}

const cssBlock = fenced("css", "tokens.css");
export const designCss = {
  root: declarations(cssBlock, ":root"),
  dark: declarations(cssBlock, '[data-theme="dark"]'),
};

const themeBlock = fenced("ts", "humTheme");
function themeScheme(scheme: "light" | "dark"): Map<string, string> {
  const m = new RegExp(`${scheme}: \\{([\\s\\S]*?)\\n {2}\\}`).exec(themeBlock);
  if (!m?.[1]) throw new Error(`No ${scheme} in DESIGN.md humTheme`);
  return new Map(
    [...m[1].matchAll(/(\w+): '([^']+)'/g)].map((x) => [
      x[1] as string,
      x[2] as string,
    ]),
  );
}
export const designTheme = {
  light: themeScheme("light"),
  dark: themeScheme("dark"),
};

/** DESIGN.md YAML front matter as a two-level map (section -> key -> raw value / nested map). */
export function frontMatterSection(
  section: string,
): Map<string, string | Map<string, string>> {
  const fm = /^---\n([\s\S]*?)\n---/.exec(designMd)?.[1];
  if (!fm) throw new Error("No front matter in DESIGN.md");
  const lines = fm.split("\n");
  const out = new Map<string, string | Map<string, string>>();
  let inSection = false;
  let current: Map<string, string> | undefined;
  for (const line of lines) {
    if (/^\S/.test(line)) {
      inSection = line === `${section}:`;
      continue;
    }
    if (!inSection) continue;
    const l1 = /^ {2}([\w-]+):\s*(.*)$/.exec(line);
    if (l1?.[1] !== undefined) {
      if (l1[2]) {
        out.set(l1[1], unquote(l1[2]));
        current = undefined;
      } else {
        current = new Map();
        out.set(l1[1], current);
      }
      continue;
    }
    const l2 = /^ {4}([\w-]+):\s*(.*)$/.exec(line);
    if (l2?.[1] !== undefined && current)
      current.set(l2[1], unquote(l2[2] ?? ""));
  }
  return out;
}

function unquote(v: string): string {
  return v.trim().replace(/^"(.*)"$/, "$1");
}

/**
 * The section that holds Hum's look: from the nearest `## ` heading above
 * `### Work order page`, whatever that heading says, down to that line.
 */
export function lookSection(md: string): string {
  const end = md.search(/^### Work order page$/m);
  if (end < 0) throw new Error("DESIGN.md has no `### Work order page`");
  const start = [...md.slice(0, end).matchAll(/^## .+$/gm)].at(-1)?.index;
  if (start === undefined)
    throw new Error(
      "DESIGN.md has no `## ` heading above `### Work order page`",
    );
  return md.slice(start, end);
}
