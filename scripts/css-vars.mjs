// Fails when web CSS reads a custom property that nothing defines (#481).
// An undefined `var(--x)` with no fallback resolves to nothing, so gap,
// padding and margin silently fall back to 0. `pnpm lint` runs it.
//
// Defined: every `--name:` in packages/tokens/tokens.css and in the web's own
// stylesheets, plus properties the web sets from code (`"--name"` in .ts/.tsx).
// A `var(--x, fallback)` is allowed: it says what happens when x is unset.
//
// Tailwind classes in the web's .ts/.tsx strings read properties too (#881):
// `bg-(--x)`, `w-(length:--x)` and a `var(--x)` inside an arbitrary value
// like `p-[var(--x)]` or `w-[calc(var(--x)_*_2)]` count as reads. A class
// like `[--x:4px]` sets one, and so does React Aria for the names in
// REACT_ARIA_PROPERTIES (`w-(--trigger-width)`). Names in an `@theme` block
// are Tailwind's, not properties: `@theme inline reference` writes none.
//
//   node scripts/css-vars.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function filesUnder(dir, test) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full, test));
    else if (test(entry.name)) out.push(full);
  }
  return out;
}

// Blanks comments but keeps their line breaks, so reported lines stay true.
const withoutComments = (css) =>
  css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

/** Custom property names a stylesheet declares. */
export function declared(css) {
  return new Set(
    [...withoutComments(css).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
  );
}

/** A stylesheet with its `@theme { … }` blocks blanked, line breaks kept. */
export function withoutTheme(css) {
  const source = withoutComments(css);
  let out = "";
  let from = 0;
  for (const match of source.matchAll(/@theme\b[^{;]*\{/g)) {
    if (match.index < from) continue;
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      if (source[end] === "{") depth += 1;
      else if (source[end] === "}" && --depth === 0) break;
    }
    out += source.slice(from, match.index);
    out += source.slice(match.index, end + 1).replace(/[^\n]/g, " ");
    from = end + 1;
  }
  return out + source.slice(from);
}

const STRING_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
]);

/** Each string and template piece in a .ts/.tsx file, with its first line. */
function codeStrings(code, file) {
  const sf = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out = [];
  const visit = (node) => {
    if (STRING_KINDS.has(node.kind)) {
      const start = node.getStart(sf);
      out.push({
        text: node.getText(sf),
        line: sf.getLineAndCharacterOfPosition(start).line + 1,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

// `bg-(--x)` or `w-(length:--x)`: Tailwind's shorthand for var(--x).
const SHORTHAND = /-\((?:[\w-]+:)?(--[\w-]+)\)/g;
// An arbitrary value or property, `[…]`, without spaces (a class string).
const ARBITRARY = /\[[^\]\s]+\]/g;
const READ = /\bvar\((--[\w-]+)\)/g;

/**
 * Custom properties Tailwind classes in a .ts/.tsx file read with no
 * fallback, with their lines: `x-(--name)` and `var(--name)` in `[…]`.
 */
export function tailwindReads(code, file = "x.tsx") {
  const found = [];
  for (const { text, line } of codeStrings(code, file)) {
    const lineAt = (index) =>
      line + text.slice(0, index).split("\n").length - 1;
    for (const m of text.matchAll(SHORTHAND)) {
      found.push({ name: m[1], line: lineAt(m.index) });
    }
    for (const m of text.matchAll(ARBITRARY)) {
      for (const r of m[0].matchAll(READ)) {
        found.push({ name: r[1], line: lineAt(m.index + r.index) });
      }
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

/** Custom properties a .ts/.tsx file sets: `"--name"` or a `[--name:…]` class. */
export function codeDeclared(code) {
  const names = new Set();
  for (const m of code.matchAll(/["'`](--[\w-]+)["'`]/g)) names.add(m[1]);
  for (const m of code.matchAll(/\[(--[\w-]+):/g)) names.add(m[1]);
  return names;
}

/** Custom properties a stylesheet reads with no fallback, with their lines. */
export function readsWithoutFallback(css) {
  const found = [];
  const source = withoutComments(css);
  let line = 1;
  let offset = 0;
  for (const match of source.matchAll(/\bvar\(\s*(--[\w-]+)\s*\)/gi)) {
    line += source.slice(offset, match.index).split("\n").length - 1;
    found.push({ name: match[1], line });
    offset = match.index;
  }
  return found;
}

/**
 * Each read of a property nobody defines, as "file:line --name": from
 * stylesheets, and from Tailwind classes in code files.
 */
export function undefinedReads({ defined, sheets, code = [] }) {
  const problems = [];
  for (const { file, css } of sheets) {
    for (const { name, line } of readsWithoutFallback(css)) {
      if (!defined.has(name)) problems.push(`${file}:${line} ${name}`);
    }
  }
  for (const { file, source } of code) {
    for (const { name, line } of tailwindReads(source, file)) {
      if (!defined.has(name)) problems.push(`${file}:${line} ${name}`);
    }
  }
  return problems;
}

// Properties React Aria Components sets on its own elements at run time
// (react-aria-components 1.23.0: Popover, Tooltip, Tabs, Modal).
export const REACT_ARIA_PROPERTIES = [
  "--trigger-width",
  "--trigger-anchor-point",
  "--visual-viewport-height",
  "--visual-viewport-width",
  "--page-height",
  "--page-width",
  "--tab-panel-height",
  "--tab-panel-width",
];

function main() {
  const webSrc = path.join(ROOT, "apps/web/src");
  const sheets = filesUnder(webSrc, (n) => n.endsWith(".css")).map((f) => ({
    file: path.relative(ROOT, f),
    css: fs.readFileSync(f, "utf8"),
  }));
  const defined = declared(
    fs.readFileSync(path.join(ROOT, "packages/tokens/tokens.css"), "utf8"),
  );
  for (const { css } of sheets) {
    for (const n of declared(withoutTheme(css))) defined.add(n);
  }
  const code = filesUnder(webSrc, (n) => /\.tsx?$/.test(n)).map((f) => ({
    file: path.relative(ROOT, f),
    source: fs.readFileSync(f, "utf8"),
  }));
  for (const { source } of code) {
    for (const n of codeDeclared(source)) defined.add(n);
  }
  for (const n of REACT_ARIA_PROPERTIES) defined.add(n);
  const problems = undefinedReads({ defined, sheets, code });
  if (problems.length) {
    console.error(
      `Web CSS or Tailwind classes read custom properties nothing defines (they render as nothing, often 0):\n${problems.map((p) => `  ${p}`).join("\n")}\nUse a token from packages/tokens, or define the property.`,
    );
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
