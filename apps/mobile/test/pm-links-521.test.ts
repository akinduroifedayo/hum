import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";
import { closePmAt, openPmFrom, type PmsOpen } from "../src/shell/pm-trail.ts";

const parse = (file: string) =>
  ts.createSourceFile(
    file,
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

function all<T extends ts.Node>(
  root: ts.Node,
  is: (node: ts.Node) => node is T,
): T[] {
  const found: T[] = [];
  const walk = (node: ts.Node) => {
    if (is(node)) found.push(node);
    node.forEachChild(walk);
  };
  walk(root);
  return found;
}

const inside = (node: ts.Node, is: (parent: ts.Node) => boolean) => {
  for (let up = node.parent; up; up = up.parent) if (is(up)) return true;
  return false;
};

// iPhone: `View version 1` on a work order showed nothing. The order page is
// a native full-screen Modal, and the version page was drawn in the shell,
// behind it.
describe("a work order's PM version page (#521)", () => {
  it("is drawn inside the order page's Modal", () => {
    const calls = all(
      parse("work-orders/WorkOrdersScreen.tsx"),
      ts.isCallExpression,
    ).filter((call) => call.expression.getText() === "pmVersion");
    assert.equal(calls.length, 1);
    for (const call of calls)
      assert.ok(
        inside(
          call,
          (up) =>
            ts.isJsxElement(up) &&
            up.openingElement.tagName.getText() === "RecordWindow",
        ),
      );
  });

  it("is never drawn by the shell itself", () => {
    const pages = all(
      parse("shell/PhoneShell.tsx"),
      ts.isJsxSelfClosingElement,
    ).filter((el) => el.tagName.getText() === "VersionPage");
    assert.equal(pages.length, 1);
    for (const page of pages)
      assert.ok(
        inside(
          page,
          (up) => ts.isJsxAttribute(up) && up.name.getText() === "pmVersion",
        ),
      );
  });
});

describe("Open PM on a work order, and Back (#521)", () => {
  it("returns to an order opened from Home, without its one-time action or scroll", () => {
    const trail = openPmFrom(
      [],
      {
        kind: "page",
        id: "wo",
        fromToday: true,
        action: "hold",
        toPickList: true,
      },
      "pm",
    );
    assert.deepEqual(closePmAt(trail, 0), {
      trail: [],
      order: { kind: "page", id: "wo", fromToday: true },
    });
  });

  it("returns to an order opened from that PM, with the PM still under it", () => {
    const more: PmsOpen[] = [{ pmId: null, order: null }];
    const order = { kind: "page", id: "wo", fromPm: "PM-0007" } as const;
    const trail = openPmFrom(more, order, "pm");
    assert.equal(trail.length, 2);
    const back = closePmAt(trail, 1);
    assert.deepEqual(back, { trail: more, order });
    assert.deepEqual(closePmAt(back.trail, 0), { trail: [], order: null });
  });
});
