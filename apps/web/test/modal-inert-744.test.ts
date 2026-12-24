import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, it } from "node:test";

// DESIGN.md Dialogs (web), Focus: "the page behind is inert." #744 ruling A
// (PR comments 7564568448, 7564578176): the browser's own modal <dialog>
// provides this. With showModal(), Tab and Shift+Tab cycle the dialog and the
// browser UI (BODY), never the page behind, and a click on the page behind
// reaches nothing. So the shared dialog hook must open with showModal() and
// add nothing of its own on top: no keystroke handling, no focus guards.
//
// This suite has no DOM. The behaviour itself (keys and clicks) is proven
// in real Chromium by the round-4 browser check for Turn off… and the PDF
// viewer; these tests pin the code that the behaviour rests on.

const src = new URL("../src/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, src), "utf8");

function sources(dir = src): string[] {
  return readdirSync(dir).flatMap((name) => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) return sources(new URL(`${name}/`, dir));
    return /\.tsx?$/.test(name) ? [url.pathname] : [];
  });
}

const hook = read("modal-dialog.ts");
const useModalDialog = hook.slice(
  hook.indexOf("export function useModalDialog"),
);

describe("the page behind an open dialog is inert (#744 ruling A)", () => {
  it("useModalDialog opens the dialog with the browser's own modal, showModal()", () => {
    assert.match(useModalDialog, /dialog\.showModal\(\)/);
    assert.doesNotMatch(useModalDialog, /\.show\(\)/);
  });

  it("adds nothing on top of the browser: no key handling, no focus guards", () => {
    for (const forbidden of [
      /addEventListener\(\s*["']key/,
      /preventDefault/,
      /tabIndex|tabindex/,
      /data-focus-edge/,
      /keepFocusInside|focusEdge|wrapAt/,
      /\.(prepend|append|appendChild|insertBefore)\(/,
      /MutationObserver/,
    ])
      assert.doesNotMatch(hook, forbidden, `modal-dialog.ts: ${forbidden}`);
  });

  it("no dialog in the web app is opened non-modal (show() or the open attribute)", () => {
    for (const file of sources()) {
      const text = readFileSync(file, "utf8");
      assert.doesNotMatch(
        text,
        /\b(dialog|sheet|ref\.current|current)\??\.show\(\)/,
        `${file} opens a dialog with show()`,
      );
      // Formatted JSX puts one attribute per line and closes the tag on a
      // line of its own, so the opening tag runs to the first "\n<spaces>>".
      for (const at of text.matchAll(/<dialog\b/g)) {
        const rest = text.slice(at.index);
        const tag = rest.slice(0, rest.search(/\n\s*>/));
        assert.doesNotMatch(tag, /^\s*open(=|\s*$)/m, `${file}: <dialog open>`);
      }
    }
  });

  it("the Turn off… confirm is the shared Modal, which opens through useModalDialog", () => {
    const page = read("mail-service/MailServicePage.tsx");
    assert.match(
      page,
      /<Modal\s[\s\S]*?className="mail-dialog at-confirm-sheet"/,
    );
    const modal = read("asset-types/TypeDialogs.tsx");
    const fn = modal.slice(modal.indexOf("export function Modal"));
    assert.match(
      fn,
      /const openFirst = useModalDialog\(ref\);[\s\S]*?return \(\s*<dialog\s+ref=\{ref\}/,
    );
  });

  it("the document viewer (PDF and image) opens through useModalDialog", () => {
    const viewer = read("documents/DocumentDialog.tsx");
    assert.match(viewer, /useModalDialog\(ref\);/);
    assert.match(
      viewer,
      /<dialog\s+ref=\{ref\}\s+className="doc-dialog doc-page"/,
    );
  });
});
