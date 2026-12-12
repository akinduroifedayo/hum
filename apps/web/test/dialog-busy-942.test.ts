import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { Dialog } from "react-aria-components";
import { renderToStaticMarkup } from "react-dom/server";

// #942: a busy dialog tells screen readers it is busy, then stops when the
// request ends. React Aria's Dialog keeps only a fixed list of attributes and
// drops `aria-busy`, so a prop on it never reaches the page (found on #938).
// While busy, the bottom sheet's grab bar stays put and the sheet can't be
// dragged away.

const read = (name: string) =>
  readFileSync(new URL(`../src/ui/${name}`, import.meta.url), "utf8");

const render = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(Dialog, { "aria-label": "Put WO-1048 on hold", ...props }),
  );

describe("busy dialogs (#942)", () => {
  it("React Aria's Dialog drops an aria-busy prop", () => {
    assert.doesNotMatch(render({ "aria-busy": true }), /aria-busy/);
  });

  it("puts aria-busy on the rendered dialog while busy, and clears it", async () => {
    const { busyDialog } = await import("../src/ui/dialog-busy.ts");
    const busy = render({ render: busyDialog(true) });
    assert.match(busy, /^<section [^>]*role="dialog"[^>]*aria-busy="true"/);
    const idle = render({ render: busyDialog(false) });
    assert.match(idle, /^<section [^>]*role="dialog"/);
    assert.doesNotMatch(idle, /aria-busy/);
  });

  it("wires ModalDialog (Modal and Drawer) through Dialog's render prop", () => {
    const modal = read("modal.tsx");
    const dialog = /<AriaDialog\b([\s\S]*?)>/.exec(modal)?.[1] ?? "";
    assert.match(dialog, /render=\{busyDialog\(isBusy\)\}/);
    assert.doesNotMatch(dialog, /aria-busy/, "React Aria drops it");
    assert.match(read("drawer.tsx"), /<ModalDialog[\s\S]*?isBusy=\{isBusy\}/);
  });

  it("keeps the grab bar while busy, with the drag off", () => {
    const sheet = read("sheet-drag.tsx");
    // The grabber follows the width alone, so busy never moves the layout.
    assert.match(sheet, /const enabled = useMedia\(when\);/);
    assert.match(sheet, /const active = enabled && !isBusy;/);
    assert.match(sheet, /grab: active \? grab : undefined/);
    assert.match(sheet, /drag=\{active \? "y" : false\}/);
    const modal = read("modal.tsx");
    assert.match(modal, /\{drag\.enabled \? \(\s*<span\s+aria-hidden="true"/);
    // Esc, the × and the scrim stay off while busy.
    assert.match(modal, /isKeyboardDismissDisabled=\{isBusy\}/);
    assert.match(modal, /isDisabled=\{context\?\.isBusy\}/);
  });
});
