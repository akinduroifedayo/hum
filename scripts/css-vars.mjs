// Fails when web CSS reads a custom property that nothing defines (#481).
// An undefined `var(--x)` with no fallback resolves to nothing, so gap,
// padding and margin silently fall back to 0. `pnpm lint` runs it.
//
// Defined: every `--name:` in packages/tokens/tokens.css and in the web's own
// stylesheets, plus properties the web sets from code (`"--name"` in .ts/.tsx).
// A `var(--x, fallback)` is allowed: it says what happens when x is unset.
//
//   node scripts/css-vars.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

/** Each read of a property nobody defines, as "file:line --name". */
export function undefinedReads({ defined, sheets }) {
  const problems = [];
  for (const { file, css } of sheets) {
    for (const { name, line } of readsWithoutFallback(css)) {
      if (!defined.has(name)) problems.push(`${file}:${line} ${name}`);
    }
  }
  return problems;
}

function main() {
  const webSrc = path.join(ROOT, "apps/web/src");
  const sheets = filesUnder(webSrc, (n) => n.endsWith(".css")).map((f) => ({
    file: path.relative(ROOT, f),
    css: fs.readFileSync(f, "utf8"),
  }));
  const defined = declared(
    fs.readFileSync(path.join(ROOT, "packages/tokens/tokens.css"), "utf8"),
  );
  for (const { css } of sheets) for (const n of declared(css)) defined.add(n);
  for (const f of filesUnder(webSrc, (n) => /\.tsx?$/.test(n))) {
    const code = fs.readFileSync(f, "utf8");
    for (const m of code.matchAll(/["'`](--[\w-]+)["'`]/g)) defined.add(m[1]);
  }
  const problems = undefinedReads({ defined, sheets });
  if (problems.length) {
    console.error(
      `Web CSS reads custom properties nothing defines (they render as nothing, often 0):\n${problems.map((p) => `  ${p}`).join("\n")}\nUse a token from packages/tokens, or define the property.`,
    );
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
