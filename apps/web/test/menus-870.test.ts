import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// #870: every web action menu and action pop-up runs on the shared React Aria
// parts (`@/menu.tsx`, `@/popover.tsx`, `@/context-menu.tsx`), which place,
// dismiss and key the panel. None of the listed components places its own
// panel, uses the native `popover` attribute or draws its own `role="menu"`.
// Out-of-scope code in the same files (the Dock tooltip, the site switcher,
// the People picker) is not checked.

const web = fileURLToPath(new URL("..", import.meta.url));
const src = join(web, "src");

/** Each listed surface: its file, and the components that draw it. */
const SURFACES: Record<string, string[]> = {
  "locations/RowMenu.tsx": ["RowMenu"],
  "locations/AssetDialogs.tsx": ["AssetActions"],
  "asset-types/FieldMenu.tsx": ["FieldMenu"],
  "work-orders/WorkOrderDialogs.tsx": ["MoreMenu", "StatusPopover"],
  "cost/CostLedger.tsx": ["CorrectMenu"],
  "comments/Thread.tsx": ["CommentActions"],
  "meters/MeterScreens.tsx": ["Overflow", "MeterHeaderActions", "HistoryRow"],
  "audit/AuditTrailPage.tsx": [
    "ChipMenu",
    "ChipMenuRows",
    "ChipMenuGroup",
    "MenuOption",
  ],
  "delivery-log/DeliveryLogPage.tsx": ["PersonMenu"],
  "conflicts/ReviewQueue.tsx": ["FilterChip"],
  "shell/Dock.tsx": ["AccountMenu"],
  "planner/PlannerWeekPage.tsx": ["WeekOptions"],
  "documents/DocumentDialog.tsx": ["DocumentMoreActions"],
};

/** A top-level function or `const X = (…) =>` component, by name. */
function component(file: ts.SourceFile, name: string): ts.Node | undefined {
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      return statement;
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name)
          return declaration;
  }
  return undefined;
}

/** What a component does that the shared parts own now. */
function ownPlacement(node: ts.Node, file: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (child: ts.Node) => {
    if (
      ts.isPropertyAccessExpression(child) &&
      /^(top|left|right|bottom|inset)$/.test(child.name.text) &&
      ts.isPropertyAccessExpression(child.expression) &&
      child.expression.name.text === "style"
    )
      found.push(`sets style.${child.name.text}`);
    if (
      ts.isJsxAttribute(child) &&
      ts.isIdentifier(child.name) &&
      /^(popover|popoverTarget|popoverTargetAction)$/.test(child.name.text)
    )
      found.push(`uses ${child.name.text}`);
    if (
      ts.isJsxAttribute(child) &&
      ts.isIdentifier(child.name) &&
      child.name.text === "role" &&
      child.initializer &&
      /^["']menu/.test(child.initializer.getText(file))
    )
      found.push(`draws role=${child.initializer.getText(file)}`);
    if (
      ts.isCallExpression(child) &&
      ts.isPropertyAccessExpression(child.expression) &&
      /^(showPopover|hidePopover|togglePopover)$/.test(
        child.expression.name.text,
      )
    )
      found.push(`calls ${child.expression.name.text}`);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

const parse = (path: string) =>
  ts.createSourceFile(
    path,
    readFileSync(join(src, path), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

describe("#870 menus run on the shared React Aria parts", () => {
  for (const [path, names] of Object.entries(SURFACES)) {
    const file = parse(path);
    for (const name of names)
      it(`${name} (${path}) leaves placement and dismissal to the part`, () => {
        const node = component(file, name);
        assert.ok(node, `${name} is in ${path}`);
        assert.deepEqual(ownPlacement(node, file), []);
      });
  }

  it("opens the narrow Change status sheet on ↓, as on Enter and Space", () => {
    const status = component(
      parse("work-orders/WorkOrderDialogs.tsx"),
      "StatusPopover",
    );
    assert.match(
      status?.getText() ?? "",
      /if \(e\.key !== "ArrowDown" \|\| isOpen\) return;/,
    );
  });

  it("lands a key open on the first row, and runs a row after the menu shuts", () => {
    const menu = readFileSync(join(src, "ui/menu.tsx"), "utf8");
    // React Aria counts a key's click on a plain button as virtual, and then
    // focuses the list instead of its first row.
    assert.match(
      menu,
      /if \(autoFocus && openedByKeyboard\(\)\) setInteractionModality\("keyboard"\);/,
    );
    // The trigger is inert while the menu is open: focus goes back to it,
    // and a dialog the row opens returns there, only once the menu has shut.
    assert.match(
      menu,
      /requestAnimationFrame\(\(\) => \{\s*back\.focus\(\{ preventScroll: true \}\);\s*onAction\(\);/,
    );
  });

  it('draws no role="menu" outside the shared parts', () => {
    const files = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx?$/.test(path))
      .filter((path) => !/^ui(-proof)?\//.test(path.replaceAll("\\", "/")));
    const found = files.flatMap((path) =>
      /role=["']menu(item(radio|checkbox)?)?["']/.test(
        readFileSync(join(src, path), "utf8"),
      )
        ? [relative(web, join(src, path))]
        : [],
    );
    assert.deepEqual(found, []);
  });
});
