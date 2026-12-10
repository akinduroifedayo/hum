// Fails when app code hard-codes a hex colour (`#rgb` or `#rrggbb`) instead of
// reading it from @hum/tokens, which keeps light, dark and DESIGN.md in step.
// `pnpm lint` runs it.
//
// Reads code with real parsers, never by guessing at characters:
// - apps/*/src/**/*.css through the CSS Syntax spec tokenizer
//   (@csstools/css-tokenizer). A hash token counts when it is part of a
//   declaration's value, so comments, strings, url() and selectors like
//   `#abc { }` never do.
// - apps/*/src/**/*.{ts,tsx} through the TypeScript compiler. Every `#rgb` or
//   `#rrggbb` in the value of a string, template or JSX text counts, except a
//   URL fragment (`/#abc`). Write ticket numbers as "issue 158", not "#158".
// The bundled PDF viewer (apps/mobile/src/documents/pdf-viewer.html) is not
// app code and, being HTML, is not scanned.
//
//   node scripts/no-hex.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TokenType, tokenize } from "@csstools/css-tokenizer";
import ts from "typescript";

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const HEX = /(?<![\w&#/])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g;
const HEX_VALUE = /^(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

/** Turns an offset into a 1-based line number. */
function lines(text) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
    starts.push(i + 1);
  }
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * Hex colours in a stylesheet's declaration values, as { line, hex }.
 * A hash counts inside a `{}` block after the declaration's `:`, unless a `{`
 * follows before the next `;` or `}` (then the run was a nested selector,
 * like `&:hover #abc { }`).
 */
export function cssHexLiterals(css) {
  const lineOf = lines(css);
  const found = [];
  let depth = 0;
  let inValue = false;
  let pending = [];
  const keep = () => {
    found.push(...pending);
    pending = [];
  };
  for (const token of tokenize({ css })) {
    const [type, raw, start] = token;
    if (type === TokenType.OpenCurly) {
      depth += 1;
      inValue = false;
      pending = [];
    } else if (type === TokenType.CloseCurly) {
      keep();
      depth = Math.max(0, depth - 1);
      inValue = false;
    } else if (type === TokenType.Semicolon) {
      keep();
      inValue = false;
    } else if (type === TokenType.Colon) {
      if (depth > 0) inValue = true;
    } else if (
      type === TokenType.Hash &&
      inValue &&
      HEX_VALUE.test(token[4].value)
    ) {
      pending.push({ line: lineOf(start), hex: raw });
    }
  }
  keep();
  return found;
}

const TEXT_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
  ts.SyntaxKind.JsxText,
]);

/**
 * Hex colours in TypeScript strings, templates and JSX text, as { line, hex }.
 * Parsed, not pattern-matched, so comments and regex literals never count.
 */
export function tsHexLiterals(source, file = "x.tsx") {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const visit = (node) => {
    if (TEXT_KINDS.has(node.kind)) {
      // The value, not the source: "\t#abc" holds a tab before the colour.
      const start = node.getStart(sf);
      const text = node.text ?? source.slice(start, node.getEnd());
      const first = sf.getLineAndCharacterOfPosition(start).line + 1;
      const lineOf = lines(text);
      for (const match of text.matchAll(HEX)) {
        found.push({ line: first + lineOf(match.index) - 1, hex: match[0] });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** Each hard-coded hex, as "file:line #hex". */
export function violations(files) {
  const problems = [];
  for (const { file, source } of files) {
    const found = file.endsWith(".css")
      ? cssHexLiterals(source)
      : tsHexLiterals(source, file);
    for (const { line, hex } of found) {
      problems.push(`${file}:${line} ${hex}`);
    }
  }
  return problems;
}

export const FIX =
  "Take colours from @hum/tokens: `var(--…)` on web, `useHumAppearance()` on the phone. A colour DESIGN.md names but tokens lack goes into packages/tokens/src/tokens.ts first.";

function filesUnder(dir, test) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full, test));
    else if (test(entry.name)) out.push(full);
  }
  return out;
}

function main() {
  const files = [];
  for (const app of fs.readdirSync(path.join(ROOT, "apps"))) {
    const src = path.join(ROOT, "apps", app, "src");
    if (!fs.existsSync(src)) continue;
    for (const full of filesUnder(src, (n) => /\.(tsx?|css)$/.test(n))) {
      const file = path.relative(ROOT, full).split(path.sep).join("/");
      files.push({ file, source: fs.readFileSync(full, "utf8") });
    }
  }
  const problems = violations(files);
  if (problems.length) {
    console.error(
      `App code hard-codes hex colours:\n${problems.map((p) => `  ${p}`).join("\n")}\n${FIX}`,
    );
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
