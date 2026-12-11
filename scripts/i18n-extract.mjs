// Moves words written into code into the surface's English catalog and
// replaces each with t(key, params), so the screen reads the same words from
// the catalog. It finds text the same way `scripts/i18n-text.mjs` does.
//
//   node scripts/i18n-extract.mjs <file>...
//
// A string inside a scope that declares its own `t`, or one whose words already
// contain a {slot}, is left as it is and reported, to move by hand.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  isWords,
  parse,
  ROOT,
  SURFACES,
  surfaceOf,
  textNodes,
} from "./i18n-text.mjs";

const TSCONFIG = {
  web: "apps/web/tsconfig.json",
  "web-ui": "apps/web/tsconfig.json",
  mobile: "apps/mobile/tsconfig.json",
  server: "apps/server/tsconfig.json",
  session: "packages/session/tsconfig.json",
};

function catalogPath(surface) {
  return path.join(ROOT, `packages/i18n/src/messages/en/${surface}.ts`);
}

function readCatalog(surface) {
  const source = parse(
    "catalog.ts",
    fs.readFileSync(catalogPath(surface), "utf8"),
  );
  const entries = new Map();
  const visit = (node) => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteral(node.name) &&
      ts.isStringLiteral(node.initializer)
    )
      entries.set(node.name.text, node.initializer.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return entries;
}

function writeCatalog(surface, added) {
  if (added.length === 0) return;
  const file = catalogPath(surface);
  const text = fs.readFileSync(file, "utf8");
  const lines = added
    .map(
      ([key, words]) => `  ${JSON.stringify(key)}: ${JSON.stringify(words)},\n`,
    )
    .join("");
  const close = "} as const satisfies Catalog;";
  const at = text.lastIndexOf(close);
  if (at < 0) throw new Error(`${file}: no "${close}"`);
  const head = text.slice(0, at).replace(/\{\s*$/, "{\n");
  fs.writeFileSync(file, `${head}${lines}${text.slice(at)}`);
}

// JSX text as React renders it: lines trimmed and joined by one space, blank
// lines dropped (the rule Babel and TypeScript apply).
function jsxWords(raw) {
  // React's rule (Babel cleanJSXElementLiteralChild): trim each line except
  // the first's start and the last's end, drop blank lines, join with spaces.
  const lines = raw.split(/\r\n|\n|\r/);
  let last = 0;
  lines.forEach((line, i) => {
    if (/[^ \t]/.test(line)) last = i;
  });
  let words = "";
  lines.forEach((line, i) => {
    let part = line.replace(/\t/g, " ");
    if (i !== 0) part = part.replace(/^ +/, "");
    if (i !== lines.length - 1) part = part.replace(/ +$/, "");
    if (part) words += i === last ? part : `${part} `;
  });
  return words;
}

function nameOf(node) {
  if (!node) return undefined;
  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteral(node) ||
    ts.isPrivateIdentifier(node)
  )
    return node.text;
  return undefined;
}

// Where a string sits, as the names of what holds it: holdCopy.resumeConsequence.
function placeOf(node) {
  const names = [];
  for (let at = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    let name;
    if (
      ts.isPropertyAssignment(at) ||
      ts.isMethodDeclaration(at) ||
      ts.isPropertyDeclaration(at)
    )
      name = nameOf(at.name);
    else if (
      ts.isVariableDeclaration(at) ||
      ts.isFunctionDeclaration(at) ||
      ts.isClassDeclaration(at)
    )
      name = nameOf(at.name);
    else if (ts.isJsxAttribute(at)) name = at.name.getText();
    if (name) names.unshift(name.replace(/[^\w-]/g, "_"));
  }
  return names.length > 0 ? names.join(".") : "text";
}

function slotName(expression) {
  let at = expression;
  while (
    ts.isParenthesizedExpression(at) ||
    ts.isNonNullExpression(at) ||
    ts.isAsExpression(at)
  )
    at = at.expression;
  if (ts.isIdentifier(at)) return at.text;
  if (ts.isPropertyAccessExpression(at)) return at.name.text;
  if (ts.isElementAccessExpression(at)) return slotName(at.expression);
  if (ts.isCallExpression(at)) return slotName(at.expression);
  return "value";
}

function declaresT(node) {
  const binds = (name) => {
    if (ts.isIdentifier(name)) return name.text === "t";
    return name.elements.some(
      (element) => !ts.isOmittedExpression(element) && binds(element.name),
    );
  };
  if (ts.isFunctionLike(node) && node.parameters?.some((p) => binds(p.name)))
    return true;
  const statements =
    ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)
      ? node.statements
      : [];
  return statements.some(
    (statement) =>
      (ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some((d) => binds(d.name))) ||
      ((ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
        statement.name?.text === "t"),
  );
}

function shadowsT(node) {
  for (let at = node.parent; at; at = at.parent) {
    if (ts.isSourceFile(at)) return false;
    if (declaresT(at)) return true;
  }
  return false;
}

function hasImportedT(source) {
  return source.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text.startsWith("@hum/i18n/") &&
      s.importClause?.namedBindings &&
      ts.isNamedImports(s.importClause.namedBindings) &&
      s.importClause.namedBindings.elements.some((e) => e.name.text === "t"),
  );
}

function programFor(surface) {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(ROOT, TSCONFIG[surface]),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
      },
    },
  );
  return ts.createProgram({
    rootNames: config.fileNames,
    options: config.options,
  });
}

// t() takes strings and numbers; anything else is passed through String(), as
// a template literal would have done.
function isStringOrNumber(checker, expression) {
  const type = checker.getTypeAtLocation(expression);
  const parts = type.isUnion() ? type.types : [type];
  const ok =
    ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.Any;
  return parts.every((part) => (part.flags & ok) !== 0);
}

// A string passed where its type is a set of exact strings ("Closed" |
// "Cancelled") is a value code switches on, so t() can't stand in for it.
function literalTyped(checker, node) {
  if (ts.isJsxText(node)) return false;
  const type = checker.getContextualType(node);
  if (!type) return false;
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) => (part.flags & ts.TypeFlags.StringLiteral) !== 0);
}

function extractFile(file, program, catalog, added, report) {
  const surface = surfaceOf(file);
  const dir = SURFACES.find((s) => file.startsWith(`${s.dir}/`)).dir;
  const area = file
    .slice(dir.length + 1)
    .replace(/\.tsx?$/, "")
    .replace(/\//g, ".");
  const source =
    program.getSourceFile(path.join(ROOT, file)) ??
    parse(file, fs.readFileSync(path.join(ROOT, file), "utf8"));
  const checker = program.getTypeChecker();
  const text = source.text;
  const findings = new Map();
  for (const found of textNodes(source)) {
    const { node } = found;
    const where = `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
    if (shadowsT(node))
      report.push(`${where}  inside a scope with its own t: move by hand`);
    else if (ts.isJsxText(node) && /&\w+;|&#/.test(node.text))
      report.push(`${where}  JSX entity: move by hand`);
    else if (/\{\w+\}/.test(ts.isJsxText(node) ? node.text : found.text))
      report.push(`${where}  words already hold a {slot}: move by hand`);
    else if (literalTyped(checker, node))
      report.push(
        `${where}  a literal type expects this exact string: move by hand`,
      );
    else findings.set(node, found);
  }
  if (findings.size === 0) return false;

  // An element whose children are only words and string or number values
  // becomes one message with slots, so a translator sees the whole sentence.
  const merges = new Map();
  const containsJsx = (node) =>
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node) ||
    ts.forEachChild(node, containsJsx) === true;
  const findMerges = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const kids = node.children.filter(
        (kid) => !(ts.isJsxText(kid) && kid.containsOnlyTriviaWhiteSpaces),
      );
      const mergeable =
        kids.length > 1 &&
        kids.some((kid) => findings.has(kid)) &&
        kids.every(
          (kid) =>
            (ts.isJsxText(kid) &&
              (findings.has(kid) || !/[A-Za-z]/.test(kid.text))) ||
            (ts.isJsxExpression(kid) &&
              kid.expression !== undefined &&
              !kid.dotDotDotToken &&
              !containsJsx(kid.expression) &&
              (ts.isStringLiteralLike(kid.expression) ||
                isStringOrNumber(checker, kid.expression))),
        );
      if (
        mergeable &&
        !/&\w+;|&#/.test(kids.map((kid) => kid.getText(source)).join(""))
      ) {
        merges.set(node, kids);
        for (const kid of kids) findings.delete(kid);
        findings.set(node, { node, text: "" });
      }
    }
    ts.forEachChild(node, findMerges);
  };
  findMerges(source);

  const keyFor = (node, words) => {
    const base = `${surface}.${area}.${placeOf(node)}`;
    for (let n = 1; ; n++) {
      const key = n === 1 ? base : `${base}.${n}`;
      const existing = catalog.get(key);
      if (existing === undefined) {
        catalog.set(key, words);
        added.push([key, words]);
        return key;
      }
      if (existing === words) return key;
    }
  };

  const emit = (node) => (findings.has(node) ? replace(node) : splice(node));
  const splice = (node) => {
    const start = node.getStart(source);
    let out = "";
    let at = start;
    const inner = [];
    const walk = (child) => {
      if (findings.has(child)) inner.push(child);
      else ts.forEachChild(child, walk);
    };
    ts.forEachChild(node, walk);
    for (const child of inner) {
      const childStart = child.getStart(source);
      out += text.slice(at, childStart) + emit(child);
      at = child.end;
    }
    return out + text.slice(at, node.end);
  };
  const merged = (node) => {
    const used = new Set();
    const params = [];
    let words = "";
    for (const kid of merges.get(node)) {
      if (ts.isJsxText(kid)) {
        words += jsxWords(kid.text);
        continue;
      }
      const expression = kid.expression;
      if (
        ts.isStringLiteralLike(expression) &&
        !isWords(expression.text) &&
        !/\{\w+\}/.test(expression.text)
      ) {
        words += expression.text;
        continue;
      }
      const base =
        slotName(expression) === "count" ? "countText" : slotName(expression);
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base}${n}`;
      used.add(name);
      const value = emit(expression);
      params.push(value === name ? name : `${name}: ${value}`);
      words += `{${name}}`;
    }
    const opening = ts.isJsxElement(node)
      ? node.openingElement
      : node.openingFragment;
    const closing = ts.isJsxElement(node)
      ? node.closingElement
      : node.closingFragment;
    const key = JSON.stringify(keyFor(node, words));
    const call =
      params.length > 0 ? `t(${key}, { ${params.join(", ")} })` : `t(${key})`;
    return `${emit(opening)}{${call}}${text.slice(closing.getStart(source), node.end)}`;
  };
  const replace = (node) => {
    if (merges.has(node)) return merged(node);
    if (ts.isJsxText(node)) {
      const raw = node.getText(source);
      const words = jsxWords(raw);
      const lead = raw.match(/^\s*/)[0];
      const trail = raw.match(/\s*$/)[0];
      return `${lead}{t(${JSON.stringify(keyFor(node, words))})}${trail}`;
    }
    let call;
    if (ts.isTemplateExpression(node)) {
      const used = new Set();
      const params = [];
      let words = node.head.text;
      for (const span of node.templateSpans) {
        const base =
          slotName(span.expression) === "count"
            ? "countText"
            : slotName(span.expression);
        let name = base;
        for (let n = 2; used.has(name); n++) name = `${base}${n}`;
        used.add(name);
        const value = emit(span.expression);
        const passed = isStringOrNumber(checker, span.expression)
          ? value
          : `String(${value})`;
        params.push(passed === name ? name : `${name}: ${passed}`);
        words += `{${name}}${span.literal.text}`;
      }
      call = `t(${JSON.stringify(keyFor(node, words))}, { ${params.join(", ")} })`;
    } else {
      call = `t(${JSON.stringify(keyFor(node, node.text))})`;
    }
    return ts.isJsxAttribute(node.parent) ? `{${call}}` : call;
  };

  let out = text.slice(0, source.getStart(source)) + splice(source);
  if (!hasImportedT(source)) {
    const line = `import { t } from "@hum/i18n/${surface}";\n`;
    const cut = source.statements.some(ts.isImportDeclaration)
      ? locateAfterImports(out)
      : leadingComments(out);
    out = `${out.slice(0, cut)}${line}${out.slice(cut)}`;
  }
  fs.writeFileSync(path.join(ROOT, file), out);
  return true;
}

// The offset just after the last top-level import in `code`.
function locateAfterImports(code) {
  const source = parse("x.tsx", code);
  const imports = source.statements.filter(ts.isImportDeclaration);
  const end = imports[imports.length - 1].end;
  return code.indexOf("\n", end) + 1;
}

function leadingComments(code) {
  const match = code.match(/^(\s*\/\/[^\n]*\n)+/);
  if (!match) return 0;
  // A line ignore that ends the header marks the first statement; stay above it.
  const lines = match[0].split(/(?<=\n)/);
  while (lines.length && /\/\/ i18n-ignore:/.test(lines[lines.length - 1]))
    lines.pop();
  return lines.join("").length;
}

function main(files) {
  const bySurface = new Map();
  for (const file of files) {
    const rel = path
      .relative(ROOT, path.resolve(file))
      .split(path.sep)
      .join("/");
    const surface = surfaceOf(rel);
    bySurface.set(surface, [...(bySurface.get(surface) ?? []), rel]);
  }
  const report = [];
  for (const [surface, list] of bySurface) {
    const program = programFor(surface);
    const catalog = readCatalog(surface);
    const added = [];
    let changed = 0;
    for (const file of list)
      if (extractFile(file, program, catalog, added, report)) changed++;
    writeCatalog(surface, added);
    console.log(`${surface}: ${added.length} messages from ${changed} files`);
  }
  for (const line of report) console.log(line);
}

main(process.argv.slice(2));
