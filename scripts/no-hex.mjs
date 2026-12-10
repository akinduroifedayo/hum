// Fails when app code hard-codes a hex colour (`#rgb` or `#rrggbb`) instead of
// reading it from @hum/tokens, which keeps light, dark and DESIGN.md in step.
// `pnpm lint` runs it.
//
// Scans the strings, templates and JSX text of apps/*/src/**/*.{ts,tsx}, and
// apps/*/src/**/*.css outside comments, so a hex quoted in a comment (or an
// issue number like #175) never counts, nor does a URL fragment (`/#abc`).
// In code strings a three-digit, all-decimal `#158` is read as a ticket
// number, unless its digits repeat (`#000`), it is the whole string, or it
// follows a colon; six digits, or any letter, always count. The bundled
// PDF viewer (apps/mobile/src/documents/pdf-viewer.html) is not app code and,
// being HTML, is not scanned.
//
//   node scripts/no-hex.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const HEX = /(?<![\w&#/])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g;

/**
 * "(#158)" in a string is Hum's ticket number, not a colour. It's a colour
 * when its digits repeat ("#000"), when it is the whole string ("#123"), or
 * when it follows a colon ("color: #123").
 */
function issueNumber(text, index, hex) {
  return (
    /^#(\d)(?!\1\1)\d{2}$/.test(hex) &&
    text.trim() !== hex &&
    !/:\s*$/.test(text.slice(0, index))
  );
}

function matches(text, lineOf, { issues = false } = {}) {
  const found = [];
  for (const match of text.matchAll(HEX)) {
    if (issues && issueNumber(text, match.index, match[0])) continue;
    found.push({ line: lineOf(match.index), hex: match[0] });
  }
  return found;
}

// The stylesheet with each comment's characters (newlines kept) turned to
// spaces, and the inside of each unquoted url() too. Steps over quoted strings and unquoted `url(...)` as the CSS
// tokenizer does, so the "/*" in `content: "/*"` or `url(/a/*/b.svg)` isn't
// a comment.
function blankCssComments(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const char = css[i];
    if (char === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      const end = close === -1 ? css.length : close + 2;
      out += css.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else if (
      (char === "u" || char === "U") &&
      !/[\w-]/.test(css[i - 1] ?? "") &&
      /^url\(\s*[^\s"')]/i.test(css.slice(i, i + 64))
    ) {
      // An unquoted url() is an address, not a colour: blank its inside too.
      const open = css.indexOf("(", i) + 1;
      let end = open;
      while (end < css.length && css[end] !== ")") {
        end += css[end] === "\\" ? 2 : 1;
      }
      end = Math.min(end, css.length);
      out += css.slice(i, open) + css.slice(open, end).replace(/[^\n]/g, " ");
      i = end;
    } else if (char === '"' || char === "'") {
      let end = i + 1;
      while (end < css.length && css[end] !== char && css[end] !== "\n") {
        end += css[end] === "\\" ? 2 : 1;
      }
      end = Math.min(end + 1, css.length);
      out += css.slice(i, end);
      i = end;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}

/** Hex colours in a stylesheet outside comments, as { line, hex }. */
export function cssHexLiterals(css) {
  return blankCssComments(css)
    .split("\n")
    .flatMap((text, index) => matches(text, () => index + 1));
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
      found.push(
        ...matches(
          text,
          (offset) => first + (text.slice(0, offset).match(/\n/g)?.length ?? 0),
          { issues: true },
        ),
      );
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
