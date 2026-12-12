import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// #942 follow-up: a pending Button names itself once. While busy it keeps its
// resting content in place, unseen, to hold the width, and lays the spinner
// and busy label over it. Safari read the name twice ("Save Hum record Save
// Hum record"): WebKit counts text under a `display: contents` element in the
// name even when that element is `visibility: hidden`, and even with
// `aria-hidden="true"` on it. So the unseen copy can't sit in a `contents`
// wrapper; each of its parts is hidden on its own.

// Node strips types from .ts but can't load .tsx, so the test compiles the
// copied parts the way Vite does: React's JSX through Hum's runtime.
const jsxRuntime = new URL("../src/jsx/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`${specifier.slice("@hum/web-jsx/".length)}.ts`, jsxRuntime)
          .href,
        context,
      );
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { Button } = await import("../src/ui/button.tsx");

const render = (props: Record<string, unknown>, children: ReactNode) =>
  renderToStaticMarkup(createElement(Button, props, children));

const VOID = new Set([
  "area",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "wbr",
]);

/**
 * The name a screen reader computes from the content of the rendered markup:
 * the text left once every `aria-hidden="true"` subtree is dropped, with the
 * spaces squeezed. Each element break counts as a space, as it does between
 * the button's flex items. Enough for a button with no `aria-label`.
 */
function nameFromContent(html: string): string {
  let text = "";
  let hidden = 0;
  const stack: boolean[] = [];
  for (const [, close, tag = "", attrs = "", self, run] of html.matchAll(
    /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g,
  )) {
    if (run !== undefined) {
      if (hidden === 0) text += run;
      continue;
    }
    text += " ";
    if (close) {
      if (stack.pop()) hidden -= 1;
    } else if (!self && !VOID.has(tag.toLowerCase())) {
      const isHidden = /\saria-hidden="true"/.test(attrs);
      stack.push(isHidden);
      if (isHidden) hidden += 1;
    }
  }
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ")
    .trim();
}

const classLists = (html: string) =>
  [...html.matchAll(/\sclass="([^"]*)"/g)].map((match) =>
    (match[1] ?? "").split(/\s+/),
  );

describe("a pending button names itself once (#942)", () => {
  it("names a resting button by its label", () => {
    assert.equal(
      nameFromContent(render({ leadingIcon: "plus" }, "Save Hum record")),
      "Save Hum record",
    );
  });

  it("names a pending button by its label, once", () => {
    const html = render(
      { isPending: true, leadingIcon: "plus", trailingIcon: "chevron-down" },
      "Save Hum record",
    );
    assert.equal(nameFromContent(html), "Save Hum record");
  });

  it("names a pending button by its busy label when it has one", () => {
    const html = render(
      { isPending: true, pendingLabel: "Saving…" },
      "Save Hum record",
    );
    assert.equal(nameFromContent(html), "Saving…");
  });

  it("holds the resting copy without a display: contents wrapper", () => {
    // WebKit reads text under `display: contents` into the name even when
    // it is invisible and aria-hidden, so no element may carry `contents`.
    const html = render({ isPending: true }, "Save Hum record");
    for (const list of classLists(html))
      assert.ok(!list.includes("contents"), `class="${list.join(" ")}"`);
  });

  it("marks a pending button disabled to assistive tech", () => {
    const html = render({ isPending: true }, "Save Hum record");
    assert.match(html, /^<button [^>]*aria-disabled="true"/);
    assert.doesNotMatch(render({}, "Save Hum record"), /aria-disabled/);
  });
});
