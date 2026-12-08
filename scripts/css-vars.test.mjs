import assert from "node:assert/strict";
import { test } from "node:test";
import { declared, readsWithoutFallback, undefinedReads } from "./css-vars.mjs";

test("a read of a property nothing defines is reported with its line (#481)", () => {
  const sheets = [
    {
      file: "apps/web/src/flags.css",
      css: ".a {\n  gap: var(--space-sm);\n  padding: var(--space-xs) var(--space-sm);\n}",
    },
  ];
  const defined = declared(":root { --space-sm: 8px; --space-unit: 4px; }");
  assert.deepEqual(undefinedReads({ defined, sheets }), [
    "apps/web/src/flags.css:3 --space-xs",
  ]);
});

test("a read with a fallback, or of a property a stylesheet sets, passes", () => {
  const css =
    ".row { --indent: 0; padding-left: var(--indent); color: var(--maybe, red); }";
  const defined = declared(css);
  assert.deepEqual(
    undefinedReads({ defined, sheets: [{ file: "x.css", css }] }),
    [],
  );
});

test("commented-out reads and declarations are ignored", () => {
  const css = "/* --ghost: 1px; gap: var(--gone); */ .a { gap: var(--ghost); }";
  assert.deepEqual(declared(css), new Set());
  assert.deepEqual(
    readsWithoutFallback(css).map((r) => r.name),
    ["--ghost"],
  );
});

test("lines after a multi-line comment keep their real numbers", () => {
  const css = "/* one\n   two */\n.a {\n  gap: var(--gone);\n}";
  assert.deepEqual(readsWithoutFallback(css), [{ name: "--gone", line: 4 }]);
});

test("multi-line reads and nested reads report their own lines", () => {
  const css =
    ".a {\n  gap: var(\n    --missing\n  );\n  color: var(--fallback,\n    var(--also-missing)\n  );\n}";
  assert.deepEqual(readsWithoutFallback(css), [
    { name: "--missing", line: 2 },
    { name: "--also-missing", line: 6 },
  ]);
});
