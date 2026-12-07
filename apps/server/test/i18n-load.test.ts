import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";

// The server builds words in each reader's language (`forReader`), so a word
// looked up while a module loads would stay in the language of whoever loaded
// it. Every t() call in the server and the packages it renders with must run
// inside a function.
const ROOTS = ["apps/server/src", "packages/labels/src"];
const repo = path.resolve(import.meta.dirname, "../../..");

function loadTimeCalls(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t"
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push(`${path.relative(repo, file)}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("no server word is looked up while a module loads", () => {
  const files = ROOTS.flatMap((root) =>
    fs
      .readdirSync(path.join(repo, root), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts"))
      .map((f) => path.join(repo, root, f)),
  );
  assert.deepEqual(files.flatMap(loadTimeCalls), []);
});
