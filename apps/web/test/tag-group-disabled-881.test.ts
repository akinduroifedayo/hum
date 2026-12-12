import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return next(
        new URL("../src/jsx/jsx-runtime.ts", import.meta.url).href,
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

const { Tag, TagGroup } = await import("../src/ui/tag-group.tsx");
const crews = [
  { id: "a", name: "Crew A" },
  { id: "b", name: "Crew B" },
  { id: "c", name: "Crew C" },
];

function render(disabledKeys: string[], disableLast = false) {
  return renderToStaticMarkup(
    createElement(TagGroup<(typeof crews)[number]>, {
      "aria-label": "Crews",
      selectionMode: "multiple",
      disabledKeys,
      items: crews,
      children: ({ id, name }) =>
        createElement(Tag, {
          id,
          isDisabled: disableLast && id === "c",
          children: name,
        }),
    }),
  );
}

function grid(html: string) {
  const openingTag = /<div\b[^>]* role="grid"[^>]*>/.exec(html)?.[0];
  assert.ok(openingTag, "the tags retain their grid role");
  return openingTag;
}

it("keeps fully disabled tags readable and removes the grid and rows from the tab order", () => {
  const html = render(["a", "b"], true);
  assert.match(grid(html), / aria-label="Crews"/);
  assert.doesNotMatch(grid(html), / aria-hidden="true"/);
  const rows = [...html.matchAll(/<div\b[^>]* role="row"[^>]*>/g)];
  assert.equal(rows.length, 3);
  for (const [row] of rows) {
    assert.match(row, / aria-disabled="true"/);
    assert.match(row, / tabindex="-1"/);
  }
  for (const { name } of crews) assert.ok(html.includes(name));
  assert.match(
    grid(html),
    / tabindex="-1"/,
    "the disabled grid is skipped by Tab",
  );
});

it("leaves mixed and enabled groups in the tab order", () => {
  for (const disabledKeys of [["a"], []]) {
    const html = render(disabledKeys);
    assert.match(
      html,
      /<div\b(?=[^>]* role="row")(?=[^>]* tabindex="0")[^>]*>/,
    );
  }
});

it("preserves the empty group's tab stop", () => {
  const html = renderToStaticMarkup(
    createElement(TagGroup, { "aria-label": "Crews", children: null }),
  );
  assert.match(
    html,
    /<div\b(?=[^>]* role="group")(?=[^>]* tabindex="0")[^>]*>/,
  );
});
