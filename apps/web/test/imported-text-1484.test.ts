import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Compiles the viewer as Vite does, through Hum's JSX runtime, which gives
// text with arrows, dots or line breaks a reworded copy for screen readers.
const jsxRuntime = new URL("../src/jsx/", import.meta.url);
registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith("@hum/web-jsx/")
        ? new URL(`${specifier.slice(13)}.ts`, jsxRuntime).href
        : specifier,
      context,
    ),
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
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
const { Verbatim } = await import("../src/documents/ApprovalFile.tsx");

it("draws imported safety text once, as text, with every line break and no reworded copy", () => {
  const cell = "\ufeff 1. Stop → <b>lock</b> · &amp;\r\n\t2. Try –\r3. Tag \r";
  assert.equal(
    renderToStaticMarkup(createElement(Verbatim, { text: cell })),
    "\ufeff 1. Stop → &lt;b&gt;lock&lt;/b&gt; · &amp;amp;\r\n\t2. Try –\r<br/>3. Tag \r",
  );
});
