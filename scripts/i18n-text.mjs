// Finds words written straight into code that people will read, instead of
// coming from a translation file under packages/i18n/src/messages/ (spec:
// Interface languages rule 4). `pnpm lint` runs it: it fails when a file has
// more such words than i18n-text-baseline.json allows, so new screen text must
// use t(). The baseline only holds text written before the rule; it shrinks as
// that text moves into the catalogs.
//
//   node scripts/i18n-text.mjs           check (what pnpm lint runs)
//   node scripts/i18n-text.mjs --list    print every finding
//   node scripts/i18n-text.mjs --update  lower the baseline to today's counts (never raises one)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const BASELINE = path.join(ROOT, "scripts/i18n-text-baseline.json");

// Where people's words come from, and the translator each one imports.
export const SURFACES = [
  // The copied parts and their proof page keep their own catalog (#881).
  { dir: "apps/web/src/ui", surface: "web-ui" },
  { dir: "apps/web/src/ui-proof", surface: "web-ui" },
  { dir: "apps/web/src", surface: "web" },
  { dir: "apps/mobile/src", surface: "mobile" },
  { dir: "apps/server/src", surface: "server" },
  { dir: "packages/session/src", surface: "session" },
  { dir: "packages/labels/src", surface: "server" },
];

const SKIP_FILES = new Set([
  // Invented record data for the development role preview.
  "apps/web/src/asset-types/preview-api.ts",
  "apps/web/src/locations/preview-api.ts",
  "apps/web/src/locations/preview-assets-api.ts",
  // Generated icon outlines.
  "packages/session/src/asset-type-icons.ts",
]);

// JSX props that carry words. Any other prop (className, href, kind, ...) is
// code, so its string is left alone.
const TEXT_PROP =
  /^(children|text|alt|title|placeholder|label|aria-label|aria-description|aria-valuetext|aria-roledescription|accessibilityLabel|accessibilityHint|accessibilityValue|hint|tooltip|caption|description|heading|subtitle|message|summary|help|prompt|body|detail)$|(Label|Title|Text|Placeholder|Hint|Message|Description|Heading|Caption|Summary|Subtitle|Body|Help|Empty|Cta|Confirm|Prompt|Detail)$/;

// Object keys whose string values are code even when they look like words.
const CODE_KEY =
  /^(className|style|fontFamily|key|id|testID|nativeID|type|kind|tone|variant|size|icon|href|src|path|route|url|method|mime|mimeType|accept|d|viewBox|fill|stroke|transform|role|mode|table|op|field|scope|sql|query|specRule|specNote|why|roles|allowed|ownOnly|format|encoding|lang|locale|align|textAlign|direction|position|display|justifyContent|alignItems|flexDirection|overflow|cursor|easing|pointerEvents|day|month|year|weekday|hour|minute|second|era|timeZone|timeZoneName|hourCycle|dateStyle|timeStyle|numberingSystem|currency|currencyDisplay|unitDisplay|notation|keyboardType|returnKeyType|textContentType|autoCapitalize|autoComplete|inputMode|enterKeyHint)$/;

// Calls whose string arguments are code: lookups, comparisons, DOM and I/O.
const CODE_CALL =
  /^(t|require|fetch|humFetch|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|setAttribute|getAttribute|removeAttribute|matchMedia|startsWith|endsWith|includes|indexOf|lastIndexOf|split|replace|replaceAll|padStart|padEnd|localeCompare|toLocaleString|toLocaleDateString|toLocaleTimeString|DateTimeFormat|NumberFormat|ListFormat|DisplayNames|Segmenter|RelativeTimeFormat|PluralRules|Collator|RegExp|URL|URLSearchParams|Date|get|set|has|delete|getItem|setItem|removeItem|assert|equal|deepEqual|strictEqual|match|ok|throws|rejects|query|execute|exec|prepare|run|all|cookie|header|setHeader|emit|on|off|once)$/;

const CODE_TEXT = [
  /^(https?:|mailto:|tel:|data:|\/|\.\.?\/|#)/,
  /var\(|calc\(|rgba?\(|hsla?\(|url\(|\d(px|rem|em|ms|vh|vw|deg|fr)\b/,
  /^\s*-?\d+(\.\d+)?%(\s+-?\d+(\.\d+)?%)*\s*$/,
  /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|BEGIN|COMMIT|ROLLBACK|SET|LOCK)\b/,
  /\b(FROM|WHERE|JOIN|RETURNING|VALUES|UNION)\b/,
  /::[a-z]|\$\d|\bFOR UPDATE\b|\bCASE WHEN\b|\bIS (NOT )?NULL\b|\bILIKE\b|\bAT TIME ZONE\b|\bORDER BY\b|\bLIMIT\b|\bTHEN\b|->>|<@|\bIN \(|\b(coalesce|current_setting|set_config|to_jsonb|jsonb_\w+|hum_\w+)\(/,
  /^\s*\(?[a-z]\.[a-z_]+(\s*(,|=|<|>|AS\b)|$)/,
  /^\('[a-z_]+'(, '[a-z_]+')*\)$/,
  /\b[a-z]\.[a-z_]+ (=|<|>|IN|IS)\s/,
  /[?&][\w-]+=/,
  /^bytes=/,
  /\b(document|window)\.\w|\bfunction\s*\(|\b(var|let|const)\s+\w+\s*=/,
  /^[\w.+-]+\/[\w.+*-]+(,|$)/,
  /:not\(|\[[\w-]+(=|\])/,
];

// Single tokens that read as code (a key, an identifier, a constant) where
// nothing says the string is shown.
const CODE_TOKEN = [
  /^[A-Za-z0-9]+([-_.:/@][A-Za-z0-9]+)+$/,
  /^[a-z][A-Za-z0-9]*$/,
  /^[A-Z0-9_]+$/,
];

// Where text is shown, only a link, a path or a code-shaped token
// (`in_progress`, `scanTitle`) is not words.
const SHOWN_CODE = [
  /^(https?:|mailto:|tel:|data:|\/|\.\.?\/)/,
  /^[a-z0-9]+([-_.:/@][a-z0-9]+)+$/,
  /^[a-z]+[A-Z][A-Za-z0-9]*$/,
];

// Modules that hold only words a person reads: web `*-copy.ts`, phone
// `copy.ts`, and the audit trail's column labels.
const COPY_FILE = /(^|\/|-)copy\.tsx?$/;

// True when `text` reads as words for a person rather than a code, a class
// list, CSS, SQL or a path. In a place that shows text (a text prop, a JSX
// child, a label or title field, a copy module) any letters count except a
// lower-case code like `in_progress`.
export function isWords(text, shown = false) {
  const value = text.trim();
  const shape = value.replace(/\{\}/g, "x1");
  if (shown)
    return (
      /\p{L}/u.test(value) && !SHOWN_CODE.some((pattern) => pattern.test(shape))
    );
  if (!/\p{L}{2,}/u.test(value)) return false;
  if (CODE_TEXT.some((pattern) => pattern.test(shape))) return false;
  // A capitalised word with lower-case parts (`Close-out`, `Sign-in`) is words.
  if (
    !/^[A-Z][a-z]+(-[a-z]+)+$/.test(shape) &&
    CODE_TOKEN.some((pattern) => pattern.test(shape))
  )
    return false;
  const tokens = shape.split(/\s+/);
  const words = tokens.filter((token) => token !== "x1");
  if (
    words.every((token) => /^[a-z0-9\-_:.]+$/.test(token)) &&
    words.some((token) => /[-_:\d.]/.test(token))
  )
    return false;
  if (tokens.length > 1) return true;
  return /^[A-Z][a-z]/.test(value) || /[^\w\-.:/@$]/.test(value);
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
  if (ts.isComputedPropertyName(name)) {
    const expression = innermost(name.expression);
    return ts.isStringLiteralLike(expression) ? expression.text : "";
  }
  if (ts.isPrivateIdentifier(name)) return name.text.slice(1);
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return "";
}

// Whether `call` is a lookup, DOM or I/O call taking `argument` as code, such as
// the options of new Intl.ListFormat(...).
function isCodeCall(call, argument) {
  if (!(ts.isCallExpression(call) || ts.isNewExpression(call))) return false;
  if (call.expression === argument) return false;
  if (ts.isCallExpression(call)) return CODE_CALL.test(calleeName(call));
  const callee = call.expression;
  const name = ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : "";
  return CODE_CALL.test(name);
}

// Type-only wrappers (`as const`, `satisfies`, `!`, parentheses) that leave a
// string where it was.
function isWrapper(node) {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

function outermost(node) {
  let at = node;
  while (isWrapper(at.parent)) at = at.parent;
  return at;
}

function innermost(node) {
  let at = node;
  while (isWrapper(at)) at = at.expression;
  return at;
}

// Whether the string at `node` sits where code, not a person, reads it.
function isCodePlace(literal) {
  const node = outermost(literal);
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
  // The value of a code key, or a list under one (`allowed: ["Manager"]`).
  const holder = ts.isArrayLiteralExpression(parent) ? parent.parent : parent;
  if (
    ts.isPropertyAssignment(holder) &&
    CODE_KEY.test(propName(holder.name)) &&
    !COPY_FILE.test(node.getSourceFile().fileName)
  )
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
    if (isCodeCall(parent, node)) return true;
    if (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      ts.isIdentifier(parent.expression.expression) &&
      parent.expression.expression.text === "console"
    )
      return true;
  }
  if (ts.isThrowStatement(parent)) return true;
  // The options of a code call (`new Intl.ListFormat("en", { type })`) are
  // code, except a field named like text. In a copy module only a
  // constructor's options are.
  if (
    ts.isPropertyAssignment(parent) &&
    ts.isObjectLiteralExpression(parent.parent) &&
    isCodeCall(parent.parent.parent, parent.parent) &&
    !TEXT_PROP.test(propName(parent.name)) &&
    (!COPY_FILE.test(node.getSourceFile().fileName) ||
      ts.isNewExpression(parent.parent.parent))
  )
    return true;
  const inputText = inputValueShown(shownRoot(literal));
  if (inputText !== undefined) return !inputText;
  if (ts.isJsxAttribute(parent)) return !isTextAttribute(parent);
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent))
    return !isTextAttribute(parent.parent);
  return false;
}

function literalIn(initializer) {
  return ts.isJsxExpression(initializer) && initializer.expression
    ? innermost(initializer.expression)
    : initializer;
}

const inputValues = new WeakMap();

// Keep type and value together through a spread branch. Across unrelated
// expressions the scanner conservatively keeps every possible pair.
function inputVariants(properties, variants, candidates) {
  for (const prop of properties) {
    if (ts.isJsxSpreadAttribute(prop) || ts.isSpreadAssignment(prop)) {
      variants = spreadVariants(prop.expression, variants, candidates);
      continue;
    }
    if (!prop.name) continue;
    const name = propName(prop.name);
    if (name === "type") {
      variants = variants.map((variant) => ({ ...variant, type: prop }));
    } else if (name === "value") {
      candidates.add(prop);
      variants = variants.map((variant) => ({ ...variant, value: prop }));
    } else if (!name && ts.isComputedPropertyName(prop.name)) {
      candidates.add(prop);
      variants = variants.flatMap((variant) => [
        variant,
        { ...variant, type: prop },
        { ...variant, value: prop },
      ]);
    }
    variants = uniqueVariants(variants);
  }
  return variants;
}

function uniqueVariants(variants) {
  const byType = new Map();
  return variants.filter(({ type, value }) => {
    if (!byType.has(type)) byType.set(type, new Set());
    const seen = byType.get(type);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function spreadVariants(expression, variants, candidates) {
  const spread = innermost(expression);
  if (ts.isObjectLiteralExpression(spread))
    return inputVariants(spread.properties, variants, candidates);
  if (ts.isConditionalExpression(spread))
    return uniqueVariants([
      ...spreadVariants(spread.whenTrue, variants, candidates),
      ...spreadVariants(spread.whenFalse, variants, candidates),
    ]);
  if (ts.isBinaryExpression(spread)) {
    const left = innermost(spread.left);
    const isObject =
      ts.isObjectLiteralExpression(left) || ts.isArrayLiteralExpression(left);
    switch (spread.operatorToken.kind) {
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        if (isObject) return spreadVariants(left, variants, candidates);
        return uniqueVariants([
          ...spreadVariants(spread.left, variants, candidates),
          ...spreadVariants(spread.right, variants, candidates),
        ]);
      case ts.SyntaxKind.AmpersandAmpersandToken:
        if (isObject) return spreadVariants(spread.right, variants, candidates);
        return uniqueVariants([
          ...variants,
          ...spreadVariants(spread.right, variants, candidates),
        ]);
    }
  }
  if (
    ts.isLiteralExpression(spread) ||
    ts.isArrayLiteralExpression(spread) ||
    ts.isVoidExpression(spread) ||
    [
      ts.SyntaxKind.TrueKeyword,
      ts.SyntaxKind.FalseKeyword,
      ts.SyntaxKind.NullKeyword,
    ].includes(spread.kind) ||
    (ts.isIdentifier(spread) && spread.text === "undefined")
  )
    return variants;

  // Opaque spreads may override the type or leave every prop as it was.
  return uniqueVariants([
    ...variants,
    ...variants.map((variant) => ({ ...variant, type: null })),
  ]);
}

function mayBeButton(type) {
  if (type === undefined) return false;
  if (type === null) return true;
  const initializer = type.initializer;
  if (!initializer) return !ts.isJsxAttribute(type);
  return buttonType(
    innermost(literalIn(initializer)),
    ts.isJsxAttribute(type) && ts.isStringLiteral(initializer),
  );
}

function buttonType(value, attribute = false) {
  if (ts.isConditionalExpression(value))
    return (
      buttonType(innermost(value.whenTrue)) ||
      buttonType(innermost(value.whenFalse))
    );
  if (!ts.isStringLiteral(value) && !ts.isNoSubstitutionTemplateLiteral(value))
    return !(
      ts.isLiteralExpression(value) ||
      ts.isVoidExpression(value) ||
      [
        ts.SyntaxKind.TrueKeyword,
        ts.SyntaxKind.FalseKeyword,
        ts.SyntaxKind.NullKeyword,
      ].includes(value.kind) ||
      (ts.isIdentifier(value) && value.text === "undefined")
    );
  const text = attribute
    ? value.text.replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (entity, digits) => {
        const hex = digits[0].toLowerCase() === "x";
        const code = Number.parseInt(
          hex ? digits.slice(1) : digits,
          hex ? 16 : 10,
        );
        return code < 128 ? String.fromCharCode(code) : entity;
      })
    : value.text;
  return ["submit", "button", "reset"].includes(text.toLowerCase());
}

function isTextAttribute(attribute) {
  return TEXT_PROP.test(propName(attribute.name));
}

function inputValueShown(node) {
  const initializer = ts.isJsxExpression(node.parent) ? node.parent : node;
  const parent = initializer.parent;
  if (
    (!ts.isJsxAttribute(parent) && !ts.isPropertyAssignment(parent)) ||
    (ts.isJsxAttribute(parent) && propName(parent.name) !== "value") ||
    parent.initializer !== initializer
  )
    return undefined;
  let attributes = parent.parent;
  while (attributes && !ts.isJsxAttributes(attributes))
    attributes = attributes.parent;
  if (attributes?.parent.tagName?.getText() !== "input") return undefined;
  if (!inputValues.has(attributes)) {
    const candidates = new Set();
    const variants = inputVariants(attributes.properties, [{}], candidates);
    const shown = new Set(
      variants
        .filter(({ type }) => mayBeButton(type))
        .map(({ value }) => value),
    );
    inputValues.set(attributes, { candidates, shown });
  }
  const { candidates, shown } = inputValues.get(attributes);
  return candidates.has(parent) ? shown.has(parent) : undefined;
}

// A conditional or fallback passes the shown place through to its values.
function shownRoot(node) {
  let at = node;
  while (
    isWrapper(at.parent) ||
    ts.isArrayLiteralExpression(at.parent) ||
    ts.isSpreadElement(at.parent) ||
    ts.isTemplateSpan(at.parent) ||
    ts.isTemplateExpression(at.parent) ||
    (ts.isBinaryExpression(at.parent) &&
      at.parent.operatorToken.kind === ts.SyntaxKind.PlusToken) ||
    (ts.isConditionalExpression(at.parent) && at.parent.condition !== at) ||
    (ts.isBinaryExpression(at.parent) &&
      [
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.AmpersandAmpersandToken,
      ].includes(at.parent.operatorToken.kind))
  )
    at = at.parent;
  return at;
}

// Whether the literal lands where a person reads it.
function isShownPlace(source, node) {
  const at = shownRoot(node);
  const inputText = inputValueShown(at);
  if (inputText !== undefined) return inputText;
  if (COPY_FILE.test(source.fileName)) return true;
  const parent = at.parent;
  if (ts.isJsxAttribute(parent)) return isTextAttribute(parent);
  if (ts.isJsxExpression(parent)) {
    if (ts.isJsxAttribute(parent.parent)) return isTextAttribute(parent.parent);
    return ts.isJsxElement(parent.parent) || ts.isJsxFragment(parent.parent);
  }
  if (
    (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.initializer === at
  )
    return TEXT_PROP.test(propName(parent.name));
  if (ts.isCallExpression(parent) && calleeName(parent) === "join")
    return /\p{L}/u.test(stringOf(node) ?? "");
  return false;
}

function ignoreCommentLines(source) {
  const lines = new Set();
  if (!source.text.includes("i18n-ignore:")) return lines;
  const visit = (node) => {
    if (ts.isJsxText(node)) return;
    const children = node.getChildren(source);
    if (children.length) {
      for (const child of children) visit(child);
      return;
    }
    // Read token trivia, so markers inside strings, templates and JSX text
    // cannot turn into suppression comments.
    const start = node.getFullStart();
    const trivia = source.text.slice(start, node.getStart(source));
    for (const match of trivia.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g)) {
      const lineComment = match[0].startsWith("//");
      if (
        !lineComment &&
        (!ts.isJsxExpression(node.parent) || node.parent.expression)
      )
        continue;
      const body = match[0].slice(2, lineComment ? undefined : -2);
      if (/^\s*i18n-ignore:\s*\S/.test(body)) {
        lines.add(
          source.getLineAndCharacterOfPosition(start + match.index).line,
        );
      }
    }
  };
  visit(source);
  return lines;
}

// An ignore comment covers its own line, the next line and a statement or
// property starting there.
function ignored(source, node, marked) {
  if (!marked.size) return false;
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  if (marked.has(line) || marked.has(line - 1)) return true;
  for (let at = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    const start = at.getStart(source);
    const where = source.getLineAndCharacterOfPosition(start);
    if (
      marked.has(where.line - 1) &&
      source.text.slice(start - where.character, start).trim() === ""
    )
      return true;
  }
  return false;
}

export function parse(fileName, text) {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
}

// Every node in one parsed file that writes words into code, outermost first.
export function textNodes(source) {
  const found = [];
  const marked = ignoreCommentLines(source);
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      if (/\p{L}/u.test(node.text) && !ignored(source, node, marked))
        found.push({ node, text: node.text });
      return;
    }
    const words = stringOf(node);
    if (words !== undefined) {
      if (
        isWords(words, isShownPlace(source, node)) &&
        !isCodePlace(node) &&
        !ignored(source, node, marked)
      )
        found.push({ node, text: words });
      if (!ts.isTemplateExpression(node)) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// Every place in one file where words are written into code.
export function findText(fileName, text) {
  const source = parse(fileName, text);
  return textNodes(source).map(({ node, text: words }) => {
    const { line, character } = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    return { line: line + 1, column: character + 1, text: words.trim() };
  });
}

export function sourceFiles() {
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
  // A surface inside another (apps/web/src/ui in apps/web/src) is walked once.
  for (const { dir } of SURFACES)
    if (!SURFACES.some((s) => dir.startsWith(`${s.dir}/`))) walk(dir);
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

// The new baseline from today's findings, which may only lower a count. With
// no baseline yet (`before` undefined) it starts from today's counts.
export function lowerBaseline(before, found) {
  const counts = Object.fromEntries(
    [...found].map(([file, list]) => [file, list.length]),
  );
  const raised =
    before === undefined
      ? []
      : Object.entries(counts)
          .filter(([file, count]) => count > (before[file] ?? 0))
          .map(
            ([file, count]) =>
              `${file}: ${count} found, ${before[file] ?? 0} allowed. --update only lowers counts: move the text into a catalog first.`,
          );
  return { counts, raised };
}

function main(argv) {
  const found = scan();
  if (argv.includes("--update")) {
    const before = fs.existsSync(BASELINE)
      ? JSON.parse(fs.readFileSync(BASELINE, "utf8"))
      : undefined;
    const { counts, raised } = lowerBaseline(before, found);
    for (const line of raised) console.error(line);
    if (raised.length > 0) return 1;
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
