import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #881 P5: Ife took the proposal (close button and the two divider lines)
// for the shared dialog frame. DESIGN.md › Dialogs (web) › P5 layout spells
// out the values; this pins them in the copied Modal and Drawer, and the
// product lead's ruling that a press on the scrim leaves the dialog open.

const read = (name: string) =>
  readFileSync(new URL(`../src/ui/${name}`, import.meta.url), "utf8");
const modal = read("modal.tsx");
const drawer = read("drawer.tsx");

/** The class string a key of the style map holds, e.g. `header:`. */
function style(text: string, key: string): string {
  const match = new RegExp(
    `\\n  ${key}:\\s*(\\[[\\s\\S]*?\\]\\.join|"[^"]*")`,
  ).exec(text);
  assert.ok(match, `no ${key} style`);
  return match[1] ?? "";
}

/** Every class in the quoted strings of a style value. */
const classes = (value: string) =>
  new Set(
    (value.match(/"[^"]*"/g) ?? []).flatMap((quoted) =>
      quoted.slice(1, -1).split(/\s+/),
    ),
  );

function has(value: string, wanted: string) {
  const set = classes(value);
  for (const name of wanted.split(" "))
    assert.ok(set.has(name), `missing ${name} in ${value}`);
}

describe("P5 dialog layout (#881)", () => {
  it("leaves the dialog open on a scrim press", () => {
    for (const [name, text] of [
      ["modal.tsx", modal],
      ["drawer.tsx", drawer],
    ] as const) {
      assert.match(text, /\n {2}isDismissable = false,\n/, name);
      assert.match(text, /isDismissable=\{isDismissable && !isBusy\}/, name);
      assert.doesNotMatch(text, /press on the scrim close/, name);
    }
  });

  it("draws the line under the header and the header spacing", () => {
    has(
      style(modal, "header"),
      "border-b border-hairline px-5 pt-5 pb-4 gap-4",
    );
    has(style(modal, "description"), "mt-1");
  });

  it("puts the × level with the title, 4px up and toward the edge", () => {
    has(style(modal, "close"), "-mt-1 -me-1 shrink-0");
    assert.match(modal, /<CloseButton\s+data-modal-close=""/);
    assert.match(modal, /isDisabled=\{context\?\.isBusy\}/);
  });

  it("scrolls only the body, 20px in, 16px between blocks", () => {
    has(
      style(modal, "body"),
      "px-5 py-5 gap-4 min-h-0 overflow-y-auto overscroll-contain",
    );
  });

  it("draws the line above the footer, never two lines together", () => {
    const footer = style(modal, "footer");
    has(footer, "border-t border-hairline bg-elevated px-5 py-3.5 gap-2");
    has(footer, "[[data-modal-header]+&]:border-t-0");
    has(style(modal, "actions"), "gap-2");
  });

  it("reads the footer note out and marks a busy dialog", () => {
    assert.match(modal, /<p aria-live="polite"/);
    assert.match(modal, /aria-busy=\{isBusy \|\| undefined\}/);
    assert.match(modal, /isKeyboardDismissDisabled=\{isBusy\}/);
    has(style(modal, "frame"), "wrap-anywhere");
  });

  it("keeps the narrow confirmation sheet's footer", () => {
    const sheet = /confirmation: \{([\s\S]*?)\n {4}\},/.exec(modal)?.[1] ?? "";
    has(
      sheet,
      "max-md:pt-3 max-md:px-4 max-md:pb-[calc(var(--space-md)+env(safe-area-inset-bottom))] max-md:empty:hidden",
    );
  });
});
