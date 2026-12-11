import assert from "node:assert/strict";
import { test } from "node:test";
import { cssHexLiterals, FIX, tsHexLiterals, violations } from "./no-hex.mjs";

test("a hard-coded hex in web CSS is reported with its line (#709's #c4251a)", () => {
  const css =
    ".hum-btn.is-destructive.is-hover {\n  --btn-bg: #c4251a;\n}\n.a { color: #FFF; }";
  assert.deepEqual(
    violations([{ file: "apps/web/src/primitives.css", source: css }]),
    [
      "apps/web/src/primitives.css:2 #c4251a",
      "apps/web/src/primitives.css:4 #FFF",
    ],
  );
});

test("the fix names @hum/tokens on web and on the phone", () => {
  assert.match(FIX, /@hum\/tokens/);
  assert.match(FIX, /var\(--…\)/);
  assert.match(FIX, /useHumAppearance\(\)/);
});

test("hex in TypeScript strings, templates and JSX text is reported", () => {
  const source = [
    'const a = { color: "#D92D20" };',
    "const b = `border: 1px solid #abc`;",
    "const c = <Text>#123456</Text>;",
  ].join("\n");
  assert.deepEqual(tsHexLiterals(source, "x.tsx"), [
    { line: 1, hex: "#D92D20" },
    { line: 2, hex: "#abc" },
    { line: 3, hex: "#123456" },
  ]);
});

test("comments, regex literals and issue numbers in comments never count", () => {
  const source = [
    "/** The #414 relay line (#c4251a in DESIGN.md). */",
    "// hover #C4251A",
    "const re = /['#fff]/;",
    "const url = 'https://x.test/a#top';",
  ].join("\n");
  assert.deepEqual(tsHexLiterals(source, "x.ts"), []);
  assert.deepEqual(
    cssHexLiterals("/* hover\n   #C4251A */\n.a { color: var(--x); }"),
    [],
  );
});

test("longer runs and 4- or 8-digit hex are not #rgb or #rrggbb", () => {
  const source = [
    'const a = "#abcd";',
    'const b = "#abcdef12";',
    'const c = "#fff-row";',
    "const d = <p>&#123;</p>;",
  ].join("\n");
  assert.deepEqual(tsHexLiterals(source, "x.tsx"), []);
});

test("every #rgb or #rrggbb in a code string counts, ticket-like or not", () => {
  const source = [
    'const why = "the Start/Complete row with WO rule 8 (#158)";',
    'const ink = "#000";',
    'const grey = "#333333";',
    'const style = { color: "#123" };',
    'const css = "border-color: #456";',
    'const bg = { backgroundImage: "linear-gradient(#123, #456)" };',
  ].join("\n");
  assert.deepEqual(tsHexLiterals(source, "x.ts"), [
    { line: 1, hex: "#158" },
    { line: 2, hex: "#000" },
    { line: 3, hex: "#333333" },
    { line: 4, hex: "#123" },
    { line: 5, hex: "#456" },
    { line: 6, hex: "#123" },
    { line: 6, hex: "#456" },
  ]);
});

test("a comment marker inside a CSS string doesn't hide a colour", () => {
  const css = [
    'a::before { content: "/*"; color: #abc; }',
    "b::after { content: '*/'; }",
    "/* #def */ i { color: #fed; }",
  ].join("\n");
  assert.deepEqual(cssHexLiterals(css), [
    { line: 1, hex: "#abc" },
    { line: 3, hex: "#fed" },
  ]);
});

test("a hex-like URL fragment counts; a url() reference doesn't", () => {
  assert.deepEqual(
    tsHexLiterals('const a = "https://example.test/#abc";', "a.ts"),
    [{ line: 1, hex: "#abc" }],
  );
  assert.deepEqual(
    tsHexLiterals('const a = <svg fill="url(#abc)" />;', "a.tsx"),
    [],
  );
});

// Round 4 (#794): each was a guess layered on the parsers.
test("a CSS comment in a code string doesn't hide the colour after it", () => {
  assert.deepEqual(
    tsHexLiterals(
      'const s = { backgroundImage: "linear-gradient(/* warm */#abc, white)" };',
      "a.ts",
    ),
    [{ line: 1, hex: "#abc" }],
  );
});

test("JSX attribute text and JSX text are read after entity decoding", () => {
  assert.deepEqual(
    tsHexLiterals(
      ['const a = <svg fill="#ab&#99;" />;', "const b = <p>&#35;fed</p>;"].join(
        "\n",
      ),
      "a.tsx",
    ),
    [
      { line: 1, hex: "#abc" },
      { line: 2, hex: "#fed" },
    ],
  );
});

test("a {} block in a custom property's value doesn't hide its colour", () => {
  assert.deepEqual(
    cssHexLiterals(
      ".a{--empty: ; --ink: #abc var(--empty, {}); color: var(--ink);}",
    ).map((f) => f.hex),
    ["#abc"],
  );
  assert.deepEqual(
    cssHexLiterals(".a{color: #abc var(--x, {})}").map((f) => f.hex),
    ["#abc"],
  );
});

test("an apostrophe in UI copy doesn't hide a colour", () => {
  assert.deepEqual(tsHexLiterals('const a = "don\'t use #abc";', "a.ts"), [
    { line: 1, hex: "#abc" },
  ]);
});

test("a \\n escape doesn't move a one-line string's line", () => {
  assert.deepEqual(tsHexLiterals('const a = "x\\n#abc";', "a.ts"), [
    { line: 1, hex: "#abc" },
  ]);
});

test("a comment marker inside an unquoted url() doesn't hide a colour", () => {
  assert.deepEqual(
    cssHexLiterals(".a{background-image:url(/images/*/logo.svg);color:#abc}"),
    [{ line: 1, hex: "#abc" }],
  );
  assert.deepEqual(
    cssHexLiterals('.a{mask:url( "x/*" );color:#abc} /* #def */'),
    [{ line: 1, hex: "#abc" }],
  );
  assert.deepEqual(cssHexLiterals(".a{fill:url(#def)}"), []);
});

test("a string's escapes are read as their characters", () => {
  assert.deepEqual(tsHexLiterals('const css = "color:\\t#abc";', "a.ts"), [
    { line: 1, hex: "#abc" },
  ]);
  assert.deepEqual(
    tsHexLiterals("const t = `a\n$" + "{x}\tb:\\t#fed`;", "a.ts"),
    [{ line: 2, hex: "#fed" }],
  );
});

// Every probe the #794 verifiers used in rounds 1-3, read as the CSS spec
// tokenizes it: comments, strings and url() come from the tokenizer.
const CSS_PROBES = [
  [
    'a::before { content: "/*"; color: #abc; } b::after { content: "*/"; }',
    ["#abc"],
  ],
  [".a{background-image:url(/images/*/logo.svg);color:#abc}", ["#abc"]],
  [".a{background-image:u\\72l(/images/*/logo.svg);color:#abc}", ["#abc"]],
  [
    ".a{background-image:url(" +
      " ".repeat(64) +
      "/images/*/logo.svg);color:#abc}",
    ["#abc"],
  ],
  [".a{background-image:linear-gradient(#123, #456)}", ["#123", "#456"]],
  [".a{fill:url(#def)}", []],
  ['.a{fill:url("#abc")}', []],
  ["/* #fff */ .a{color:var(--x)}", []],
  ["#abc { color: var(--x) }", []],
  ["#abc, .b #def:hover { color: var(--x) }", []],
  [".a { &:hover #abc { color: var(--x) } }", []],
  [".a { --btn-bg: #c4251a; }", ["#c4251a"]],
  ['.a::after { content: "#abc"; }', []],
];

test("each round 1-3 CSS probe reads as the spec tokenizes it", () => {
  for (const [css, want] of CSS_PROBES) {
    assert.deepEqual(
      cssHexLiterals(css).map((f) => f.hex),
      want,
      css,
    );
  }
});

test("main's primitives.css:184 and :188 are caught", async () => {
  const fs = await import("node:fs");
  const css = fs.readFileSync(
    new URL("./fixtures/primitives-main.css", import.meta.url),
    "utf8",
  );
  assert.deepEqual(
    violations([{ file: "apps/web/src/primitives.css", source: css }]),
    [
      "apps/web/src/primitives.css:184 #c4251a",
      "apps/web/src/primitives.css:188 #c4251a",
    ],
  );
});

// #881: the copied web parts take every colour from a token, so a colour
// function is as hard-coded as a hex there.
test("a colour function in a parts stylesheet is reported with its line", () => {
  const css = [
    "@theme inline reference {",
    "  --color-ink: oklch(0.2 0 0);",
    "  --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.05);",
    "}",
    "@utility bg-x {",
    "  &:hover { background: color-mix(in srgb, var(--a) 50%, white); }",
    "}",
    ".a { color: var(--text-primary); }",
  ].join("\n");
  assert.deepEqual(
    violations([{ file: "apps/web/src/ui/theme.css", source: css }]),
    [
      "apps/web/src/ui/theme.css:2 oklch(",
      "apps/web/src/ui/theme.css:3 rgba(",
      "apps/web/src/ui/theme.css:6 color-mix(",
    ],
  );
});

test("a colour function in a parts class string is reported", () => {
  const source = [
    'const a = cx("bg-[rgb(0_0_0)] text-text-primary");',
    'const b = "shadow-[0_1px_rgba(0,0,0,.1)]";',
    "const c = <i className={`fill-[hsl(0_0%_0%)]`} />;",
    'const d = "bg-[color-mix(in_srgb,var(--a),transparent)]";',
    'const e = <i style={{ color: "oklch(0.5 0.1 20)" }} />;',
  ].join("\n");
  assert.deepEqual(
    violations([{ file: "apps/web/src/ui/button.tsx", source }]),
    [
      "apps/web/src/ui/button.tsx:1 rgb(",
      "apps/web/src/ui/button.tsx:2 rgba(",
      "apps/web/src/ui/button.tsx:3 hsl(",
      "apps/web/src/ui/button.tsx:4 color-mix(",
      "apps/web/src/ui/button.tsx:5 oklch(",
    ],
  );
});

test("colour functions count only in the parts and proof folders", () => {
  const source = 'const a = "bg-[rgb(0_0_0)]";';
  assert.deepEqual(
    violations([{ file: "apps/web/src/ui-proof/gallery.tsx", source }]),
    ["apps/web/src/ui-proof/gallery.tsx:1 rgb("],
  );
  assert.deepEqual(
    violations([{ file: "apps/web/src/people/AddPerson.tsx", source }]),
    [],
  );
});

test("comments, longer names and var() reads are not colour functions", () => {
  const source = [
    "// a soft rgba(0,0,0,.1) shadow in BoardUI",
    'const a = "bg-background-primary-default text-text-primary";',
    'const b = "shadow-[var(--shadow-float)] my-rgb(1)";',
    'const c = t("web-ui.colour.label");',
  ].join("\n");
  assert.deepEqual(violations([{ file: "apps/web/src/ui/a.tsx", source }]), []);
  assert.deepEqual(
    violations([
      {
        file: "apps/web/src/ui/theme.css",
        source: "/* rgb(0 0 0) */ .a { color: var(--ink); }",
      },
    ]),
    [],
  );
});
