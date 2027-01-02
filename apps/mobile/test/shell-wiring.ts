import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

/** What `PhoneShell` hands a report and a job, read out of its own source. */
export const shellTree = ts.createSourceFile(
  "PhoneShell.tsx",
  readFileSync(new URL("../src/shell/PhoneShell.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
export type Names = Record<string, unknown>;
export const found = (
  what: string,
  is: (node: ts.Node) => ts.Expression | undefined,
) => {
  const find = (node: ts.Node): ts.Expression | undefined =>
    is(node) ?? ts.forEachChild(node, find);
  const expression = find(shellTree);
  assert.ok(expression, `PhoneShell has no ${what}`);
  const { outputText } = ts.transpileModule(`(${expression.getText()})`, {
    fileName: "attribute.tsx",
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const js = outputText.replace(/^"use strict";/, "").trim();
  return new Function("names", `with (names) { return ${js} }`) as (
    names: Names,
  ) => unknown;
};
export const wiring = (tag: string, attributes: string[]) => {
  const read = attributes.map(
    (name) =>
      [
        name,
        found(`${tag} ${name}`, (node) =>
          ts.isJsxAttribute(node) &&
          node.name.getText() === name &&
          node.parent.parent.tagName.getText() === tag &&
          node.initializer &&
          ts.isJsxExpression(node.initializer)
            ? node.initializer.expression
            : undefined,
        ),
      ] as const,
  );
  return (names: Names) =>
    Object.fromEntries(read.map(([name, value]) => [name, value(names)]));
};
