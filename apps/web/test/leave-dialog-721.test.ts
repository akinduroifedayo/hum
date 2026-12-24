import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #721: the leave-without-saving dialog (#669, #718) on the Dialogs (web)
// standard (#709). DESIGN.md › Core Primitives › Dialogs (web) › Footer and
// Button order: dismiss first, one destructive #D73431 fill. Below 768px a
// confirmation with no input is a content-height bottom sheet.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const priority = read("../src/priority/PrioritySettingsPage.tsx");
const css = read("../src/asset-types.css").replace(/\/\*[\s\S]*?\*\//g, "");

const leaveDialog = (() => {
  const start = priority.indexOf("export function LeaveDialog(");
  assert.ok(start >= 0, "LeaveDialog is exported");
  const end = priority.indexOf("\n}\n", start);
  return priority.slice(start, end);
})();

/** The body of the `@media (max-width: 767px)` block that holds `marker`. */
const narrowBlock = (marker: string) => {
  for (const match of css.matchAll(/@media \(max-width: 767px\) \{/g)) {
    let depth = 1;
    let i = (match.index ?? 0) + match[0].length;
    const from = i;
    while (depth > 0 && i < css.length) {
      if (css[i] === "{") depth++;
      if (css[i] === "}") depth--;
      i++;
    }
    const block = css.slice(from, i - 1);
    if (block.includes(marker)) return block;
  }
  return "";
};
const rule = (block: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    block.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ??
    ""
  );
};

describe("the leave dialog's footer (#721)", () => {
  it("fills Discard with the destructive colour, never the primary", () => {
    assert.match(
      leaveDialog,
      /<button\s+type="submit"\s+className="hum-btn is-destructive"[^>]*>\s*\{words\.leave\}/,
    );
    assert.doesNotMatch(leaveDialog, /hum-btn--primary/);
  });

  it("keeps Keep editing as the secondary dismiss, first in the footer", () => {
    const keep = leaveDialog.indexOf("{words.keepEditing}");
    const discard = leaveDialog.indexOf("{words.leave}");
    assert.ok(keep > 0 && keep < discard, "Keep editing comes before Discard");
    assert.match(
      leaveDialog,
      /className="hum-btn hum-btn--secondary"\s*onClick=\{onStay\}\s*>\s*\{words\.keepEditing\}/,
    );
  });
});

describe("below 768px the leave dialog is a bottom sheet (#721)", () => {
  const block = narrowBlock(".at-confirm-sheet");

  it("opts the leave dialog, which has no input, into the sheet", () => {
    assert.match(leaveDialog, /className="at-confirm-sheet"/);
    assert.match(leaveDialog, /body=\{null\}/);
  });

  it("anchors a content-height sheet to the bottom with a 14px top radius", () => {
    assert.ok(block, "a max-width: 767px block styles .at-confirm-sheet");
    const sheet = rule(block, ".at-dialog.at-confirm-sheet");
    assert.match(rule(block, ".at-dialog"), /min-width:\s*100vw/);
    assert.match(sheet, /height:\s*auto/);
    assert.match(sheet, /margin:\s*auto 0 0/);
    // A modal dialog is fixed with inset 0, so height: auto would stretch to
    // the viewport; freeing the top edge lets it hug its content at the bottom.
    assert.match(sheet, /inset:\s*auto 0 0/);
    assert.match(
      sheet,
      /border-radius:\s*var\(--radius-sheet\) var\(--radius-sheet\) 0 0/,
    );
    assert.match(rule(block, ".at-confirm-sheet form"), /height:\s*auto/);
  });

  it("stacks full-width buttons with Discard on top", () => {
    const foot = rule(block, ".at-confirm-sheet .at-dialog-foot");
    // DOM order is note, Keep editing, Discard; reversed, Discard is on top.
    assert.match(foot, /flex-direction:\s*column-reverse/);
    assert.match(foot, /align-items:\s*stretch/);
    assert.match(
      rule(block, ".at-confirm-sheet .at-dialog-foot .hum-btn"),
      /width:\s*100%/,
    );
    assert.match(
      rule(block, ".at-confirm-sheet .at-dialog-note:empty"),
      /display:\s*none/,
    );
  });

  it("keeps a footer note above the buttons in the reversed column (#745)", () => {
    // column-reverse draws the highest `order` first, so the note (first in
    // the DOM, before Keep editing and Discard) needs a higher order than the
    // buttons (0) to sit on top: note, Discard, Keep editing. The DOM order,
    // and so Tab order, stays note, Keep editing, Discard.
    const foot = rule(block, ".at-confirm-sheet .at-dialog-foot");
    assert.match(foot, /flex-direction:\s*column-reverse/);
    const note = rule(block, ".at-confirm-sheet .at-dialog-note");
    const order = Number(note.match(/order:\s*(-?\d+)/)?.[1] ?? 0);
    assert.ok(order > 0, "the note's order is above the buttons' 0");
    const buttons = rule(block, ".at-confirm-sheet .at-dialog-foot .hum-btn");
    assert.doesNotMatch(buttons, /order:/, "buttons keep order 0");
  });

  it("comes after the full-screen rule for dialogs with fields, so it wins", () => {
    assert.match(rule(block, ".at-dialog"), /height:\s*100dvh/);
    const fullScreen = block.indexOf("\n  .at-dialog {");
    const sheet = block.indexOf(".at-dialog.at-confirm-sheet");
    assert.ok(fullScreen >= 0 && sheet > fullScreen);
  });
});
