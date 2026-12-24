// Moves a screen's native `<select>`s to Hum's Select (#1360), which takes the
// same value, options and `onChange`. Run it on the files of one screen, then
// `biome check --write`, typecheck, and read what it printed.
//
//   node scripts/move-selects.mjs apps/web/src/people/AddAgent.tsx [more files]
//
// It renames the element, drops the drawn chevron around it, points a ref at
// the button Select is, and imports the part. It prints what is left to do by
// hand: a handler that reads more than the value, options a component draws,
// and the CSS rules that reach a `select` by its tag.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const IMPORT = 'import { Select } from "@/select.tsx";\n';
const HAND = /\b(HTMLSelectElement|selectedIndex|selectedOptions)\b/;

const nameOf = (node) =>
  ts.isJsxElement(node)
    ? node.openingElement.tagName.getText()
    : ts.isJsxSelfClosingElement(node)
      ? node.tagName.getText()
      : undefined;
const openOf = (node) => (ts.isJsxElement(node) ? node.openingElement : node);
const attribute = (node, name) =>
  openOf(node).attributes.properties.find((a) => a.name?.getText() === name);
const isBlank = (child) => ts.isJsxText(child) && !child.getText().trim();

/** The first component drawn here, at any depth. A fragment is not one. */
const componentIn = (node) =>
  /(^|\.)(?!Fragment$)[A-Z]\w*$/.test(nameOf(node) ?? "")
    ? node
    : ts.forEachChild(node, componentIn);

/** `{ code, moved, notes }`: a file's text with its selects moved. */
export function moveSelects(code, file = "screen.tsx") {
  const source = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const edits = [];
  const notes = [];
  let moved = 0;
  const cut = (start, end, text = "") => edits.push({ start, end, text });
  const note = (node, text) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    notes.push(`${file}:${line + 1} ${text}`);
  };

  /** Drops class names from a plain `className`, and the attribute if empty. */
  const dropClasses = (node, dropped) => {
    const attr = attribute(node, "className");
    if (!attr?.initializer || !ts.isStringLiteral(attr.initializer)) return;
    const had = attr.initializer.text.split(/\s+/).filter(Boolean);
    const kept = had.filter((name) => !dropped.includes(name));
    if (kept.length === had.length) return;
    if (kept.length)
      cut(attr.getStart(), attr.end, `className="${kept.join(" ")}"`);
    else cut(attr.getFullStart(), attr.end);
  };

  /** The chevron is Select's own: take away the one drawn around it. */
  const dropChevron = (select) => {
    const around = select.parent;
    if (!ts.isJsxElement(around)) return;
    const classes = attribute(around, "className")?.initializer;
    const names =
      classes && ts.isStringLiteral(classes) ? classes.text.split(/\s+/) : [];
    if (nameOf(around) !== "Chevron" && !names.includes("auth-chevron")) return;
    const icon = around.children.find(
      (child) =>
        nameOf(child) === "Icon" &&
        attribute(child, "id")?.initializer?.getText() === '"chevron-down"',
    );
    const others = around.children.filter(
      (child) => child !== select && child !== icon && !isBlank(child),
    );
    const more = names.filter(
      (name) => name !== "auth-input-wrap" && name !== "auth-chevron",
    );
    if (others.length || more.length) {
      if (icon) cut(icon.getFullStart(), icon.end);
      dropClasses(around, ["auth-chevron"]);
      return;
    }
    cut(around.getStart(), select.getStart());
    cut(select.end, around.end);
  };

  const visit = (node) => {
    if (nameOf(node) === "select") {
      moved += 1;
      const { tagName } = openOf(node);
      cut(tagName.getStart(), tagName.end, "Select");
      dropClasses(node, ["has-trailing"]);
      if (ts.isJsxElement(node)) {
        const { tagName: end } = node.closingElement;
        cut(end.getStart(), end.end, "Select");
        const drawn = node.children.map(componentIn).find(Boolean);
        if (drawn) note(drawn, "a component draws options: pass them instead");
      }
      dropChevron(node);
    }
    if (
      ts.isTypeReferenceNode(node) &&
      node.getText() === "HTMLSelectElement" &&
      ts.isCallExpression(node.parent) &&
      /\buseRef$/.test(node.parent.expression.getText())
    )
      cut(node.getStart(), node.end, "HTMLButtonElement");
    else if (ts.isIdentifier(node) && HAND.test(node.text)) {
      const ref = node.parent.parent;
      const isRef =
        ts.isCallExpression(ref) &&
        /\buseRef$/.test(ref.expression.getText()) &&
        ts.isTypeReferenceNode(node.parent);
      if (!isRef) note(node, `reads ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!moved) return { code, moved, notes: [] };

  if (/\b(function|const) Select\b/.test(code))
    notes.push(`${file} has a Select of its own`);
  if (!code.includes('"@/select.tsx"')) {
    const first = source.statements.find(ts.isImportDeclaration);
    cut(first?.getStart() ?? 0, first?.getStart() ?? 0, IMPORT);
  }
  let next = code;
  for (const { start, end, text } of edits.sort(
    (a, b) => b.start - a.start || b.end - a.end,
  ))
    next = next.slice(0, start) + text + next.slice(end);
  return { code: next, moved, notes };
}

/** The selectors that reach a `select` by tag and could meet these classes. */
export function selectRules(css, classes) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) =>
    c.replace(/[^\n]/g, " "),
  );
  const found = [];
  for (const { index, 1: selector } of text.matchAll(/([^{};]+)\{/g)) {
    if (!/(^|[\s>+~(,])select\b/.test(selector) || /^\s*@/.test(selector))
      continue;
    const names = [...selector.matchAll(/\.([\w-]+)/g)].map(([, name]) => name);
    if (names.length && !names.some((name) => classes.has(name))) continue;
    const at = index + selector.search(/\S/);
    const line = text.slice(0, at).split("\n").length;
    found.push(`${line} ${selector.trim().replace(/\s+/g, " ")}`);
  }
  return found;
}

function main(files) {
  const src = fileURLToPath(new URL("../apps/web/src", import.meta.url));
  const classes = new Set();
  let count = 0;
  for (const file of files) {
    const before = fs.readFileSync(file, "utf8");
    const { code, moved, notes } = moveSelects(before, file);
    if (moved) fs.writeFileSync(file, code);
    count += moved;
    for (const note of notes) console.log(note);
    if (moved)
      for (const [word] of before.matchAll(/[\w-]+/g)) classes.add(word);
  }
  if (count)
    for (const name of fs.readdirSync(src, { recursive: true }))
      if (name.endsWith(".css") && !name.startsWith("ui"))
        for (const rule of selectRules(
          fs.readFileSync(path.join(src, name), "utf8"),
          classes,
        ))
          console.log(`apps/web/src/${name}:${rule}`);
  console.log(`${count} moved`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
