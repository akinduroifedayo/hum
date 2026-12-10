// Fails when app code hard-codes a hex colour (`#rgb` or `#rrggbb`) instead of
// reading it from @hum/tokens, which keeps light, dark and DESIGN.md in step.
// `pnpm lint` runs it.
//
// Scans the strings, templates and JSX text of apps/*/src/**/*.{ts,tsx}, and
// apps/*/src/**/*.css outside comments, so a hex quoted in a comment (or an
// issue number like #175) never counts. In code strings a three-digit,
// all-decimal `#158` is read as a ticket number unless its digits repeat
// (`#000` is a colour); six digits, or any letter, always count. The bundled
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

const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g;

/** "#158" in a string is Hum's ticket number, not a colour; "#000" is a colour. */
const issueNumber = (hex) => /^#(\d)(?!\1\1)\d{2}$/.test(hex);

function matches(text, lineOf, { issues = false } = {}) {
  const found = [];
  for (const match of text.matchAll(HEX)) {
    if (issues && issueNumber(match[0])) continue;
    found.push({ line: lineOf(match.index), hex: match[0] });
  }
  return found;
}

/** Hex colours in a stylesheet outside comments, as { line, hex }. */
export function cssHexLiterals(css) {
  const blanked = css.replace(/\/\*[\s\S]*?\*\//g, (c) =>
    c.replace(/[^\n]/g, " "),
  );
  return blanked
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
      const start = node.getStart(sf);
      const text = source.slice(start, node.getEnd());
      found.push(
        ...matches(
          text,
          (offset) => sf.getLineAndCharacterOfPosition(start + offset).line + 1,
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
