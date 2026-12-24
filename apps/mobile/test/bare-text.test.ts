import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import ts from "typescript";

// React Native refuses words that sit straight in a box, a lone space too. A
// formatter can leave one behind (`<View>{" "}`), and no type check sees it.

/** Parts that hold other parts and draw no text around their children. */
const boxes = new Set([
  "View",
  "Animated.View",
  "ScrollView",
  "KeyboardAvoidingView",
  "KeyboardRoom",
  "Modal",
  "Pressable",
  "Press",
  "Panel",
  "FieldGroup",
  "FieldPair",
  "SheetSection",
  "Section",
  "FormSheet",
  "BusyForm",
]);

/** The lines where words sit straight in a box. */
function bareText(source: string): number[] {
  const file = ts.createSourceFile(
    "screen.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const lines: number[] = [];
  const isText = (child: ts.JsxChild) =>
    ts.isJsxText(child)
      ? !child.containsOnlyTriviaWhiteSpaces
      : ts.isJsxExpression(child) &&
        child.expression !== undefined &&
        (ts.isStringLiteralLike(child.expression) ||
          ts.isTemplateExpression(child.expression));
  const read = (node: ts.Node) => {
    if (
      ts.isJsxElement(node) &&
      boxes.has(node.openingElement.tagName.getText())
    )
      for (const child of node.children)
        if (isText(child))
          lines.push(
            file.getLineAndCharacterOfPosition(child.getStart()).line + 1,
          );
    ts.forEachChild(node, read);
  };
  read(file);
  return lines;
}

it("finds a space or a word left in a box, and not one in a text part", () => {
  assert.deepEqual(bareText('<View>{" "}<Field /></View>'), [1]);
  assert.deepEqual(bareText("<Panel>\n  Rates\n</Panel>"), [2]);
  assert.deepEqual(
    bareText('<View>\n  <HumText>a{" "}</HumText>\n</View>'),
    [],
  );
});

it("no screen has words outside a text part", () => {
  const src = new URL("../src/", import.meta.url);
  const found = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".tsx"))
    .flatMap((name) =>
      bareText(readFileSync(new URL(name, src), "utf8")).map(
        (line) => `${name}:${line}`,
      ),
    );
  assert.deepEqual(found, []);
});
