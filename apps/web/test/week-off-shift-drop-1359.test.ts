import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// #1359: over an off shift the page told the browser that nothing could be
// dropped there, so the browser never sent the drop and the planner never saw
// the reason and the shifts to choose from. The handlers are run as written.

const file = new URL("../src/planner/PlannerWeekPage.tsx", import.meta.url);
const source = ts.createSourceFile(
  "PlannerWeekPage.tsx",
  readFileSync(file, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);

/** What the page writes for `name` on the grid's shift cell. */
function cellHandler(name: string): string {
  let found = "";
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText() === "td") {
      const props = node.attributes.properties.filter(ts.isJsxAttribute);
      const text = (prop: string) => {
        const value = props.find((p) => p.name.getText() === prop)?.initializer;
        return value && ts.isJsxExpression(value)
          ? (value.expression?.getText() ?? "")
          : "";
      };
      if (text("className").includes("pw-cell")) found = text(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(found, `the shift cell has ${name}`);
  return found;
}

type Handler = ((event: unknown) => void) | undefined;

function run(name: string, scope: Record<string, unknown>): Handler {
  const { outputText } = ts.transpileModule(`(${cellHandler(name)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return new Function(...Object.keys(scope), `return ${outputText}`)(
    ...Object.values(scope),
  ) as Handler;
}

/** Holds a card over a cell, then lets go as a browser does. */
function dropOn(working: boolean, allowMutate = true) {
  const drops: unknown[][] = [];
  const lit: unknown[] = [];
  const cell = { day: "2026-12-26", shiftId: "day", crewId: "a", working };
  const scope = {
    allowMutate,
    cell,
    key: "a:2026-12-26",
    setDropCellKey: (key: unknown) => lit.push(key),
    handleCellDrop: (_event: unknown, ...rest: unknown[]) => drops.push(rest),
  };
  const over = {
    allowed: false,
    dataTransfer: { effectAllowed: "move", dropEffect: "none" },
    preventDefault() {
      over.allowed = true;
    },
  };
  run("onDragOver", scope)?.(over);
  // A browser sends the drop only where the page took the drag and its effect
  // is one the card allows.
  if (over.allowed && over.dataTransfer.dropEffect === "move")
    run("onDrop", scope)?.({});
  return { drops, lit };
}

describe("letting go of a job over a shift (#1359)", () => {
  it("reaches the page on a working shift", () => {
    assert.deepEqual(dropOn(true).drops, [["2026-12-26", "day", "a", true]]);
  });

  it("reaches the page on an off shift, which answers with the reason", () => {
    const { drops, lit } = dropOn(false);
    assert.deepEqual(drops, [["2026-12-26", "day", "a", false]]);
    assert.deepEqual(lit, ["a:2026-12-26"]);
  });

  it("does nothing for someone who can't schedule", () => {
    assert.deepEqual(dropOn(true, false), { drops: [], lit: [] });
    assert.deepEqual(dropOn(false, false), { drops: [], lit: [] });
  });
});
