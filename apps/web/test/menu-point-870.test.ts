import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { KeyboardEvent } from "react";
import {
  arrowDownOpens,
  rowStart,
  trailingEdge,
} from "../src/locations/menu-point.ts";
import type { MenuPoint } from "../src/ui/context-menu.tsx";

// #870: the location row menu, the asset-type field menu and the asset `⋯`
// open on ContextMenu at a point the screen gives it. Under a `⋯` the menu
// ends at the button's trailing edge; a key opening on a tree row opens just
// inside the row's start edge (DESIGN.md › Menus and action pop-ups (web)).

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

const button = {
  left: 300,
  right: 322,
  top: 100,
  bottom: 122,
  width: 22,
  height: 22,
};
const row = {
  left: 0,
  right: 280,
  top: 56,
  bottom: 84,
  width: 280,
  height: 28,
};

describe("#870 where the row menus open", () => {
  it("under a ⋯, ends at the button's trailing edge, below it", () => {
    assert.deepEqual(trailingEdge(button, false), {
      x: 322,
      y: 122,
      align: "end",
    });
    assert.deepEqual(trailingEdge(button, true), {
      x: 300,
      y: 122,
      align: "end",
    });
  });

  it("from a key on a tree row, just inside the row's start edge", () => {
    assert.deepEqual(rowStart(row, false), { x: 24, y: 84 });
    assert.deepEqual(rowStart(row, true), { x: 256, y: 84 });
    // A narrow row keeps the point on the row; a tall one caps at 40px down.
    assert.deepEqual(rowStart({ ...row, right: 30, width: 30 }, false), {
      x: 15,
      y: 84,
    });
    assert.deepEqual(rowStart({ ...row, bottom: 156, height: 100 }, false), {
      x: 24,
      y: 96,
    });
  });

  it("serves right-click and the keys through ContextMenuTrigger", () => {
    for (const path of [
      "locations/LocationTree.tsx",
      "shell/WorkSheet.tsx",
      "asset-types/AssetTypesPage.tsx",
    ]) {
      const source = read(path);
      assert.match(source, /<ContextMenuTrigger\b/, path);
      assert.doesNotMatch(source, /onContextMenu=/, path);
      assert.doesNotMatch(source, /"ContextMenu"|"F10"/, path);
    }
  });

  it("adds no key opening on an asset-type field row", () => {
    assert.match(
      read("asset-types/AssetTypesPage.tsx"),
      /if \(by === "keyboard"\) return false;/,
    );
  });

  it("opens every ⋯ at its trailing edge", () => {
    for (const path of [
      "locations/LocationTree.tsx",
      "shell/WorkSheet.tsx",
      "asset-types/AssetTypesPage.tsx",
    ])
      assert.match(read(path), /underMore\((e\.currentTarget|button)\)/, path);
    // The asset's ⋯ is a Menu trigger, which the part ends at the same edge.
    assert.match(
      read("locations/AssetDialogs.tsx"),
      /<Menu placement="bottom end"/,
    );
  });

  it("opens a ⋯ on ↓ as on Enter and Space, and leaves other keys", () => {
    globalThis.getComputedStyle = (() => ({
      direction: "ltr",
    })) as unknown as typeof getComputedStyle;
    const opened: MenuPoint[] = [];
    let prevented = 0;
    const press = (key: string) =>
      arrowDownOpens((at) => opened.push(at))({
        key,
        currentTarget: { getBoundingClientRect: () => button },
        preventDefault: () => prevented++,
        stopPropagation: () => {},
      } as unknown as KeyboardEvent<Element>);
    press("ArrowUp");
    press("Tab");
    assert.deepEqual(opened, []);
    press("ArrowDown");
    assert.deepEqual(opened, [{ x: 322, y: 122, align: "end" }]);
    assert.equal(prevented, 1);
    for (const path of [
      "shell/WorkSheet.tsx",
      "asset-types/AssetTypesPage.tsx",
    ])
      assert.match(read(path), /onKeyDown=\{arrowDownOpens\(/, path);
  });
});
