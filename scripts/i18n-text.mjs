// Finds words written straight into code that people will read, instead of
// coming from a translation file under packages/i18n/src/messages/ (spec:
// Interface languages rule 4). `pnpm lint` runs it: it fails when a file has
// more such words than i18n-text-baseline.json allows, so new screen text must
// use t(). The baseline only holds text written before the rule; it shrinks as
// that text moves into the catalogs.
//
//   node scripts/i18n-text.mjs           check (what pnpm lint runs)
//   node scripts/i18n-text.mjs --list    print every finding
//   node scripts/i18n-text.mjs --update  rewrite the baseline to today's counts

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "scripts/i18n-text-baseline.json");

// Where people's words come from, and the translator each one imports.
export const SURFACES = [
  { dir: "apps/web/src", surface: "web" },
  { dir: "apps/mobile/src", surface: "mobile" },
  { dir: "apps/server/src", surface: "server" },
  { dir: "packages/session/src", surface: "session" },
  { dir: "packages/labels/src", surface: "server" },
];

// Generated drawings, not words.
const SKIP_FILES = new Set([
  "packages/session/src/asset-type-icons.ts",
  "packages/session/src/asset-type-drawings.ts",
]);

// JSX props that carry words. Any other prop (className, href, kind, ...) is
// code, so its string is left alone.
const TEXT_PROP =
  /^(children|alt|title|placeholder|label|aria-label|aria-description|aria-valuetext|aria-roledescription|accessibilityLabel|accessibilityHint|accessibilityValue)$|(Label|Title|Text|Placeholder|Hint|Message|Description|Heading|Caption|Summary|Subtitle|Body|Help|Empty|Cta|Confirm|Prompt)$/;

// Object keys whose string values are code even when they look like words.
const CODE_KEY =
  /^(className|style|fontFamily|key|id|testID|nativeID|type|kind|tone|variant|size|icon|href|src|path|route|url|method|mime|mimeType|accept|d|viewBox|fill|stroke|transform|role|mode|table|op|field|scope|sql|query|format|encoding|lang|locale|align|textAlign|direction|position|display|justifyContent|alignItems|flexDirection|overflow|cursor|easing|pointerEvents|keyboardType|returnKeyType|textContentType|autoCapitalize|autoComplete|inputMode|enterKeyHint)$/;

// Calls whose string arguments are code: lookups, comparisons, DOM and I/O.
const CODE_CALL =
  /^(t|require|fetch|humFetch|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|setAttribute|getAttribute|removeAttribute|matchMedia|startsWith|endsWith|includes|indexOf|lastIndexOf|split|join|replace|replaceAll|padStart|padEnd|localeCompare|toLocaleString|toLocaleDateString|toLocaleTimeString|DateTimeFormat|NumberFormat|RelativeTimeFormat|PluralRules|Collator|RegExp|URL|URLSearchParams|Date|get|set|has|delete|getItem|setItem|removeItem|assert|equal|deepEqual|strictEqual|match|ok|throws|rejects|query|execute|exec|prepare|run|all|cookie|header|setHeader|emit|on|off|once)$/;

const CODE_TEXT = [
  /^(https?:|mailto:|tel:|data:|\/|\.\.?\/|#)/,
  /var\(|calc\(|rgba?\(|hsla?\(|url\(|\d(px|rem|em|ms|vh|vw|deg|fr)\b|\d%/,
  /^[A-Za-z0-9]+([-_.:/@][A-Za-z0-9]+)+$/,
  /^[a-z][A-Za-z0-9]*$/,
  /^[A-Z0-9_]+$/,
  /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|BEGIN|COMMIT|ROLLBACK|SET|LOCK)\b/,
  /\b(FROM|WHERE|JOIN|RETURNING|VALUES)\b/,
];

// True when `text` reads as words for a person rather than a code, a class
// list, CSS, SQL or a path.
export function isWords(text) {
  const value = text.trim();
  if (!/[A-Za-z]{2,}/.test(value)) return false;
  if (CODE_TEXT.some((pattern) => pattern.test(value))) return false;
  const tokens = value.split(/\s+/);
  if (
    tokens.every((token) => /^[a-z0-9\-_:.]+$/.test(token)) &&
    tokens.some((token) => /[-_:\d.]/.test(token))
  )
    return false;
  return (
    /[A-Za-z]{2,}\s+\S*[A-Za-z]/.test(value) ||
    /^[A-Z][a-z]/.test(value) ||
    /[A-Za-z][.?!:…]$/.test(value)
  );
}

function stringOf(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isTemplateExpression(node))
    return (
      node.head.text +
      node.templateSpans.map((span) => `{}${span.literal.text}`).join("")
    );
  return undefined;
}

function calleeName(call) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return "";
}

function propName(name) {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isPrivateIdentifier(name)
  )
    return name.text;
  return "";
}

// Whether the string at `node` sits where code, not a person, reads it.
function isCodePlace(node) {
  const parent = node.parent;
  if (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    ts.isLiteralTypeNode(parent) ||
    ts.isImportTypeNode(parent) ||
    ts.isTaggedTemplateExpression(parent) ||
    ts.isCaseClause(parent) ||
    ts.isElementAccessExpression(parent) ||
    ts.isComputedPropertyName(parent) ||
    ts.isEnumMember(parent)
  )
    return true;
  if (
    (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node
  )
    return true;
  if (ts.isPropertyAssignment(parent) && CODE_KEY.test(propName(parent.name)))
    return true;
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind;
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken ||
      op === ts.SyntaxKind.InKeyword
    )
      return true;
  }
  if (
    (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
    parent.expression !== node
  ) {
    if (
      ts.isNewExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      /Error$/.test(parent.expression.text)
    )
      return true;
    if (ts.isCallExpression(parent) && CODE_CALL.test(calleeName(parent)))
      return true;
    if (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      ts.isIdentifier(parent.expression.expression) &&
      parent.expression.expression.text === "console"
    )
      return true;
    if (
      ts.isNewExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      CODE_CALL.test(parent.expression.text)
    )
      return true;
  }
  if (ts.isThrowStatement(parent)) return true;
  if (ts.isJsxAttribute(parent)) return !TEXT_PROP.test(parent.name.getText());
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent))
    return !TEXT_PROP.test(parent.parent.name.getText());
  return false;
}

function ignored(source, node) {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  const lines = source.text.split("\n");
  return [line, line - 1].some(
    (at) => at >= 0 && lines[at]?.includes("i18n-ignore"),
  );
}

// Every place in one file where words are written into code.
export function findText(fileName, text) {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const found = [];
  const add = (node, words) => {
    if (ignored(source, node)) return;
    const { line, character } = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    found.push({ line: line + 1, column: character + 1, text: words.trim() });
  };
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      if (/[A-Za-z]{2,}/.test(node.text)) add(node, node.text);
      return;
    }
    const words = stringOf(node);
    if (words !== undefined) {
      if (isWords(words) && !isCodePlace(node)) add(node, words);
      if (!ts.isTemplateExpression(node)) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function sourceFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), {
      withFileTypes: true,
    })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (
        /\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith(".d.ts") &&
        !SKIP_FILES.has(rel)
      )
        files.push(rel);
    }
  };
  for (const { dir } of SURFACES) walk(dir);
  return files.sort();
}

export function surfaceOf(file) {
  return (
    SURFACES.find(({ dir }) => file.startsWith(`${dir}/`))?.surface ?? "web"
  );
}

function scan() {
  const result = new Map();
  for (const file of sourceFiles()) {
    const found = findText(
      file,
      fs.readFileSync(path.join(ROOT, file), "utf8"),
    );
    if (found.length > 0) result.set(file, found);
  }
  return result;
}

function main(argv) {
  const found = scan();
  if (argv.includes("--update")) {
    const counts = Object.fromEntries(
      [...found].map(([file, list]) => [file, list.length]),
    );
    fs.writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
    console.log(
      `i18n-text: baseline holds ${Object.keys(counts).length} files`,
    );
    return 0;
  }
  if (argv.includes("--list")) {
    for (const [file, list] of found)
      for (const item of list)
        console.log(
          `${file}:${item.line}:${item.column}  ${JSON.stringify(item.text)}`,
        );
    return 0;
  }
  const baseline = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
  let failed = false;
  for (const [file, list] of found) {
    const allowed = baseline[file] ?? 0;
    if (list.length <= allowed) continue;
    failed = true;
    const surface = surfaceOf(file);
    console.error(
      `${file}: ${list.length} pieces of text written into code, ${allowed} allowed. Put new words in packages/i18n/src/messages/en/${surface}.ts and show them with t("${surface}.<area>.<what>") from "@hum/i18n/${surface}". A string that is not words for a person (a code, a CSS value, a key) gets "// i18n-ignore: <why>" on the line above.`,
    );
    for (const item of list)
      console.error(
        `  ${file}:${item.line}:${item.column}  ${JSON.stringify(item.text)}`,
      );
  }
  return failed ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  process.exitCode = main(process.argv.slice(2));
}
