import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { modules } from "../src/shell-model.ts";

// #678: nav icons come from brand/icons at 1.75 stroke (DESIGN.md
// Core Primitives › Navigation icons; BRAND.md §5).

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const iconSource = source("../src/shell/Icon.tsx");
const dockSource = source("../src/shell/Dock.tsx");

type Shape = { kind: string; attrs: Record<string, string> };
const shapesOf = (markup: string): Shape[] =>
  [...markup.matchAll(/<(path|rect|circle)\s([^>]*?)\s*\/>/g)].map(
    ([, kind = "", text = ""]) => ({
      kind,
      attrs: Object.fromEntries(
        [...text.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]),
      ),
    }),
  );

function drawn(id: string): Shape[] {
  const start = Math.max(
    iconSource.indexOf(`\n  "${id}": (`),
    iconSource.indexOf(`\n  ${id}: (`),
  );
  assert.notEqual(start, -1, `Icon.tsx draws "${id}"`);
  const end = iconSource.indexOf("\n  ),", start);
  return shapesOf(iconSource.slice(start, end));
}

describe("web nav icons (#678)", () => {
  const brand = {
    home: "today",
    "work-orders": "work-order",
    pms: "pm-schedule",
    assets: "asset",
    parts: "part",
    reports: "reports",
  } as const;

  for (const [module, file] of Object.entries(brand))
    it(`${module} uses brand/icons/${file}.svg`, () => {
      assert.equal(modules.find((m) => m.id === module)?.icon, file);
    });

  // Today (guest), Inbox, Manage and the bell point at their brand files too.
  for (const [where, file] of [
    ['key: "today"', "today"],
    ['key: "conflicts"', "inbox"],
    ['key: "manage"', "manage"],
  ] as const)
    it(`${where} uses brand/icons/${file}.svg`, () => {
      const at = dockSource.indexOf(where);
      assert.notEqual(at, -1);
      assert.match(
        dockSource.slice(at, at + 220),
        new RegExp(`icon: "${file}"`),
      );
    });

  it("the dock's bells draw brand/icons/notifications.svg", () => {
    assert.equal(dockSource.match(/id="notifications"/g)?.length, 3);
  });

  for (const file of [
    "work-order",
    "pm-schedule",
    "asset",
    "part",
    "reports",
    "today",
    "inbox",
    "manage",
    "notifications",
    "early",
    "late",
    "no-forecast",
  ])
    it(`Icon.tsx draws "${file}" exactly as brand/icons/${file}.svg`, () => {
      const svg = source(`../../../brand/icons/${file}.svg`);
      assert.deepEqual(drawn(file), shapesOf(svg));
    });

  it("the nav stroke is 1.75", () => {
    assert.match(iconSource, /export const NAV_STROKE = 1\.75;/);
  });

  it("every nav icon in the dock draws at the nav stroke", () => {
    const icons = [...dockSource.matchAll(/<Icon [^>]*\/>/g)].map(([m]) => m);
    assert.ok(icons.length >= 7);
    // The account menu's first week, notification settings and sign-out rows
    // are not navigation.
    const nav = icons.filter(
      (m) =>
        m !== '<Icon id="checklist" size={16} />' &&
        m !== '<Icon id="notifications" size={16} />' &&
        m !== '<Icon id="sign-out" size={16} />',
    );
    assert.equal(nav.length, icons.length - 3);
    for (const m of nav) assert.match(m, /stroke=\{NAV_STROKE\}/, m);
  });
});
