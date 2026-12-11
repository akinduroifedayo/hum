import assert from "node:assert/strict";
import { test } from "node:test";
import {
  codeDeclared,
  declared,
  readsWithoutFallback,
  tailwindReads,
  undefinedReads,
  withoutTheme,
} from "./css-vars.mjs";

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

// #881: the copied web parts read tokens through Tailwind classes.
test("Tailwind var forms in class strings are reads, with their lines", () => {
  const code = [
    'const a = cx("bg-(--bg-sheet) w-(length:--gutter-x)");',
    "const b = `p-[var(--space-md)]",
    "  w-[calc(var(--space-lg)_*_2)]`;",
    'const c = <i className="shadow-[var(--shadow-float)]" />;',
  ].join("\n");
  assert.deepEqual(tailwindReads(code, "apps/web/src/ui/a.tsx"), [
    { name: "--bg-sheet", line: 1 },
    { name: "--gutter-x", line: 1 },
    { name: "--space-md", line: 2 },
    { name: "--space-lg", line: 3 },
    { name: "--shadow-float", line: 4 },
  ]);
});

test("an undefined name in a class string fails; a fallback or comment passes", () => {
  const defined = declared(":root { --bg-sheet: white; }");
  const source = [
    "// bg-(--in-a-comment)",
    'const a = "bg-(--bg-sheet) text-(--text-nowhere)";',
    'const b = "p-[var(--gone,4px)] m-[var(--also-gone)]";',
    'const c = { color: "var(--plain-style)" };',
  ].join("\n");
  assert.deepEqual(
    undefinedReads({
      defined,
      sheets: [],
      code: [{ file: "apps/web/src/ui/a.tsx", source }],
    }),
    [
      "apps/web/src/ui/a.tsx:2 --text-nowhere",
      "apps/web/src/ui/a.tsx:3 --also-gone",
    ],
  );
});

test("a [--name:value] class or a quoted name sets a property", () => {
  assert.deepEqual(
    codeDeclared('const a = "[--thumb-x:4px] bg-(--thumb-x)"; f("--set");'),
    new Set(["--set", "--thumb-x"]),
  );
});

test("names in an @theme block are Tailwind's, not defined properties", () => {
  const css = [
    "@layer theme, utilities;",
    "@theme inline reference {",
    "  --color-ink: var(--text-primary);",
    "  @keyframes spin { to { rotate: 1turn; } }",
    "}",
    ":root { --ui-raised: var(--bg-sheet); }",
  ].join("\n");
  assert.deepEqual(declared(withoutTheme(css)), new Set(["--ui-raised"]));
  assert.equal(withoutTheme(css).split("\n").length, 6);
  assert.deepEqual(
    readsWithoutFallback(css).map((r) => r.line),
    [3, 6],
  );
});
