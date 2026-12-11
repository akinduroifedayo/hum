// Fails when app code hard-codes a hex colour (`#rgb` or `#rrggbb`) instead of
// reading it from @hum/tokens, which keeps light, dark and DESIGN.md in step.
// `pnpm lint` runs it.
//
// Reads code with real parsers, never by guessing at characters:
// - apps/*/src/**/*.css through the CSS Syntax spec tokenizer
//   (@csstools/css-tokenizer), grouped into rules and declarations as the
//   spec's "consume a block's contents" does. A hash token counts when it is
//   part of a declaration's value, so comments, strings, url() and selectors
//   like `#abc { }` never do.
// - apps/*/src/**/*.{ts,tsx} through the TypeScript compiler: the value of
//   each string, template and JSX text (JSX after entity decoding, as
//   TypeScript emits it), then read by the same CSS tokenizer. Every `#rgb`
//   or `#rrggbb` hash token there counts, except inside a CSS comment or
//   url(). Write ticket numbers as "issue 158", not "#158".
// In the copied web parts and their proof page (apps/web/src/ui and
// apps/web/src/ui-proof, #881) a colour function (rgb(), hsl(), oklch(),
// color-mix() and kin) fails too: in a stylesheet's declaration values, and
// anywhere in a code string, so a Tailwind class like `bg-[rgb(0_0_0)]` or
// `shadow-[0_1px_rgba(0,0,0,.1)]` counts.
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

const HEX_VALUE = /^(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

const isHex = (token) =>
  token[0] === TokenType.Hash && HEX_VALUE.test(token[4].value);

const COLOUR_FUNCTIONS =
  "rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark";
const COLOUR_FUNCTION = new RegExp(`^(?:${COLOUR_FUNCTIONS})$`, "i");
// In a class string a function follows `[`, `_`, `,`, `(`, `:` or a space,
// never a letter, digit or hyphen of a longer name.
const COLOUR_CALL = new RegExp(
  `(?<![A-Za-z0-9-])(${COLOUR_FUNCTIONS})\\(`,
  "gi",
);

/** Folders where a colour function is as hard-coded as a hex (#881). */
export const COLOUR_SCOPE = ["apps/web/src/ui/", "apps/web/src/ui-proof/"];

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

const OPENS = new Map([
  [TokenType.OpenParen, TokenType.CloseParen],
  [TokenType.Function, TokenType.CloseParen],
  [TokenType.OpenSquare, TokenType.CloseSquare],
  [TokenType.OpenCurly, TokenType.CloseCurly],
]);
const SKIP = new Set([TokenType.Whitespace, TokenType.Comment]);

/**
 * Hex colours in a stylesheet's declaration values, as { line, hex }.
 * Follows css-syntax-3 "consume a block's contents": a statement that starts
 * with `name:` is a declaration, unless it is not a custom property and a
 * `{}` block sits at its top level (then it was a nested rule's selector,
 * like `a:hover #abc { }`). Anything else is an at-rule or a rule.
 */
export function cssHexLiterals(css) {
  return cssLiterals(css, (token) => (isHex(token) ? token[1] : null)).map(
    ({ line, text }) => ({ line, hex: text }),
  );
}

/** Colour functions in a stylesheet's declaration values, as { line, fn }. */
export function cssColourFunctions(css) {
  return cssLiterals(css, (token) =>
    token[0] === TokenType.Function && COLOUR_FUNCTION.test(token[4].value)
      ? token[1]
      : null,
  ).map(({ line, text }) => ({ line, fn: text }));
}

/** Tokens `pick` names in declaration values, as { line, text }. */
function cssLiterals(css, pick) {
  const lineOf = lines(css);
  const tokens = tokenize({ css });
  const found = [];
  let i = 0;
  const next = (from) => {
    let j = from;
    while (j < tokens.length && SKIP.has(tokens[j][0])) j += 1;
    return j;
  };
  // From an opening token to just past its match.
  const skipBlock = (from) => {
    const stack = [OPENS.get(tokens[from][0])];
    let j = from + 1;
    while (j < tokens.length && stack.length) {
      const type = tokens[j][0];
      if (OPENS.has(type)) stack.push(OPENS.get(type));
      else if (type === stack.at(-1)) stack.pop();
      j += 1;
    }
    return j;
  };
  // Consumes a block's contents up to (not past) `}` or the end.
  const contents = () => {
    while (i < tokens.length) {
      i = next(i);
      if (i >= tokens.length) return;
      const type = tokens[i][0];
      if (type === TokenType.CloseCurly) return;
      if (type === TokenType.Semicolon) {
        i += 1;
        continue;
      }
      const colon = next(i + 1);
      if (
        type === TokenType.Ident &&
        tokens[colon]?.[0] === TokenType.Colon &&
        declaration(i, colon)
      ) {
        continue;
      }
      rule();
    }
  };
  // A declaration from `name` to `;` or `}`; false (consuming nothing) when
  // a top-level `{}` makes a non-custom one a rule.
  const declaration = (start, colon) => {
    const custom = tokens[start][4].value.startsWith("--");
    const hits = [];
    let j = colon + 1;
    while (j < tokens.length) {
      const type = tokens[j][0];
      if (type === TokenType.Semicolon || type === TokenType.CloseCurly) break;
      if (type === TokenType.OpenCurly && !custom) return false;
      if (OPENS.has(type)) {
        const end = skipBlock(j);
        for (let k = j; k < end; k += 1) {
          if (pick(tokens[k]) !== null) hits.push(tokens[k]);
        }
        j = end;
        continue;
      }
      if (pick(tokens[j]) !== null) hits.push(tokens[j]);
      j += 1;
    }
    for (const token of hits) {
      found.push({ line: lineOf(token[2]), text: pick(token) });
    }
    i = j;
    return true;
  };
  // A rule or at-rule: its prelude to `;` or its `{}` block.
  const rule = () => {
    while (i < tokens.length) {
      const type = tokens[i][0];
      if (type === TokenType.Semicolon) {
        i += 1;
        return;
      }
      if (type === TokenType.CloseCurly) return;
      if (type === TokenType.OpenCurly) {
        i += 1;
        contents();
        i += 1;
        return;
      }
      i = OPENS.has(type) ? skipBlock(i) : i + 1;
    }
  };
  while (i < tokens.length) {
    contents();
    i += 1; // a stray `}` at the top level
  }
  return found;
}

/**
 * `#rgb`/`#rrggbb` hash tokens in a code string read as CSS, by offset. A
 * CSS string token inside it (an apostrophe in "don't") is read again, so it
 * hides nothing; comments and url() do.
 */
function stringHexes(text, base = 0) {
  const out = [];
  for (const token of tokenize({ css: text })) {
    const [type, raw, start] = token;
    if (isHex(token)) out.push({ offset: base + start, text: raw });
    else if (type === TokenType.String || type === TokenType.BadString) {
      out.push(...stringHexes(raw.slice(1), base + start + 1));
    }
  }
  return out;
}

/** JSX text as TypeScript emits it, entities decoded. */
function jsxValue(node, sf) {
  const raw = node.getText(sf);
  if (!raw.includes("&")) return node.text;
  const snippet =
    node.kind === ts.SyntaxKind.JsxText ? `<a>${raw}</a>` : `<a b=${raw} />`;
  const out = ts.transpileModule(snippet, {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ESNext },
  }).outputText;
  const emitted = ts.createSourceFile("e.js", out, ts.ScriptTarget.ESNext);
  const strings = [];
  const visit = (n) => {
    if (n.kind === ts.SyntaxKind.StringLiteral) strings.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(emitted);
  return strings.slice(1).join("\n");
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
  return tsLiterals(source, file, stringHexes).map(({ line, text }) => ({
    line,
    hex: text,
  }));
}

/**
 * Colour functions in TypeScript strings, templates and JSX text, as
 * { line, fn }: class strings like `bg-[oklch(0.5_0.1_20)]` included (#881).
 */
export function tsColourFunctions(source, file = "x.tsx") {
  const calls = (text) =>
    [...text.matchAll(COLOUR_CALL)].map((m) => ({
      offset: m.index,
      text: `${m[1]}(`,
    }));
  return tsLiterals(source, file, calls).map(({ line, text }) => ({
    line,
    fn: text,
  }));
}

/** What `find` reports in each string's value, as { line, text }. */
function tsLiterals(source, file, find) {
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
      const start = node.getStart(sf);
      const jsx =
        node.kind === ts.SyntaxKind.JsxText ||
        node.parent?.kind === ts.SyntaxKind.JsxAttribute;
      // The value, not the source: "\t#abc" holds a tab before the colour.
      const text = jsx ? jsxValue(node, sf) : node.text;
      const first = sf.getLineAndCharacterOfPosition(start).line + 1;
      const last = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      const lineOf = lines(text);
      for (const { offset, text: hit } of find(text)) {
        // A "\n" escape adds a line to the value, not the source.
        found.push({
          line: Math.min(first + lineOf(offset) - 1, last),
          text: hit,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/**
 * Each hard-coded hex, as "file:line #hex", and in COLOUR_SCOPE each colour
 * function, as "file:line rgb(".
 */
export function violations(files) {
  const problems = [];
  for (const { file, source } of files) {
    const css = file.endsWith(".css");
    const found = (
      css ? cssHexLiterals(source) : tsHexLiterals(source, file)
    ).map(({ line, hex }) => ({ line, text: hex }));
    if (COLOUR_SCOPE.some((dir) => file.startsWith(dir))) {
      const calls = css
        ? cssColourFunctions(source)
        : tsColourFunctions(source, file);
      for (const { line, fn } of calls) found.push({ line, text: fn });
    }
    found.sort((a, b) => a.line - b.line);
    for (const { line, text } of found)
      problems.push(`${file}:${line} ${text}`);
  }
  return problems;
}

export const FIX =
  "Take colours from @hum/tokens: `var(--…)` on web, `useHumAppearance()` on the phone. A colour DESIGN.md names but tokens lack goes into packages/tokens/src/tokens.ts first. In apps/web/src/ui a colour function (rgb(), oklch(), color-mix()) is a hard-coded colour too: point a theme.css name at a token, and take shadows from the elevation tokens.";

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
      `App code hard-codes colours:\n${problems.map((p) => `  ${p}`).join("\n")}\n${FIX}`,
    );
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
