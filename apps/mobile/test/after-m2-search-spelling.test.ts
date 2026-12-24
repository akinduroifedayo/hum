import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// After-M2 design review, A4: Android underlined tags and names in red as
// misspelled in the Work search. Search fields turn spell check and
// autocorrect off. Text a person writes to keep has them on, so nothing else
// may turn spell check off. autoCorrect={false} is what clears the line on
// Android (ReactTextInputManager.setAutoCorrect sets TYPE_TEXT_FLAG_NO_
// SUGGESTIONS); spellCheck is iOS's own prop.

const src = new URL("../src/", import.meta.url);

/** Each search field: its file and the words that name it, as written. */
const SEARCH = [
  ["labels/ScanScreen.tsx", "words.code"],
];

/** Every text field's props, by name, as written in its JSX. */
function fields(file: string) {
  const tree = ts.createSourceFile(
    file,
    readFileSync(new URL(file, src), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: Record<string, string>[] = [];
  const visit = (n: ts.Node) => {
    if (
      ts.isJsxSelfClosingElement(n) &&
      /^(TextInput|Field|SearchField|StepInput)$/.test(n.tagName.getText())
    ) {
      const props: Record<string, string> = { tag: n.tagName.getText() };
      for (const p of n.attributes.properties)
        if (ts.isJsxAttribute(p))
          props[p.name.getText()] = (
            p.initializer?.getText().replace(/^\{|\}$/g, "") ?? "true"
          ).trim();
      found.push(props);
    }
    ts.forEachChild(n, visit);
  };
  visit(tree);
  return found;
}

const named = (props: Record<string, string>) =>
  props.label ??
  props.accessibilityLabel?.replace(/^spokenText\(\s*(.*?)\s*,?\s*\)$/s, "$1");

describe("spelling in search fields (A4)", () => {
  for (const [file, label] of SEARCH as [string, string][])
    it(`is off: ${file}`, () => {
      const field = fields(file).find((f) => named(f) === label);
      assert.ok(field, `no field named ${label}`);
      assert.deepEqual(
        [field.autoCorrect, field.spellCheck],
        ["false", "false"],
      );
    });

  it("is off in the PMs' and Stock's searches, which are the shared field", () => {
    for (const [file, label] of [
      [
        "pms/PmsScreen.tsx",
        "routes.length > 0 ? routeCopy.search : pmCopy.search",
      ],
      ["pms/PmPartChoice.tsx", "copy.search"],
      [
        "parts/StockScreen.tsx",
        "showCounts ? shelf.search : words.searchPlaceholder",
      ],
    ] as const) {
      const field = fields(file).find((f) => named(f) === label);
      assert.ok(field, `no field named ${label} in ${file}`);
      assert.equal(field.spellCheck, undefined);
    }
  });

  it("is off in the shared search field, unless the words typed are kept", () => {
    const shared = fields("auth/ui.tsx").find((f) => named(f) === "label");
    assert.equal(shared?.autoCorrect, "false");
    assert.equal(shared?.spellCheck, "spellCheck");
    const source = readFileSync(new URL("auth/ui.tsx", src), "utf8");
    assert.match(
      source,
      /export function SearchField\([^)]*spellCheck = false,/,
    );
  });

  // Nothing turns the shared field's own answer back on.
  for (const [file, label] of [
    ["audit/AuditTrailScreen.tsx", "words.search"],
    ["labels/PrintScreen.tsx", "words.findLabel"],
    ["people/PeopleScreen.tsx", "label"],
    ["work-orders/WorkOrderList.tsx", 't("mobile.workQueue.find")'],
  ] as [string, string][])
    it(`is off through the shared search field: ${file}`, () => {
      const [find] = fields(file).filter((f) => named(f) === label);
      assert.ok(find, `no field named ${label}`);
      assert.deepEqual(
        Object.keys(find).filter((p) => /autoCorrect|spellCheck/.test(p)),
        [],
      );
      assert.ok(
        readFileSync(new URL(file, src), "utf8")
          .match(/<SearchField\s[^>]*/g)
          ?.some((tag) => tag.includes(`label={${label}}`)),
      );
    });

  it("is off in a flag's asset search, and not in the flag's own fields", () => {
    const all = fields("flags/FlagsScreen.tsx");
    // A shared search box turns it off by itself, so it takes no prop.
    const drawn = fields("work-orders/step-blocks.tsx").find(
      (f) => named(f) === "label" && "spellCheck" in f,
    );
    assert.equal(drawn?.autoCorrect, "plain || search ? false : undefined");
    assert.equal(drawn?.spellCheck, "search ? false : undefined");
    assert.deepEqual(all.filter((f) => f.tag === "SearchField").map(named), [
      "search",
    ]);
    assert.deepEqual(
      all.filter((f) => "spellCheck" in f || "autoCorrect" in f),
      [],
    );
  });

  it("is off where a screen uses the shared search field", () => {
    for (const [file, label] of [
      ["assets/AndroidMovePicker.tsx", "words.findPlace"],
      ["assets/Lifecycle.tsx", "words.findPlace"],
      ["asset-types/AssetTypesScreen.tsx", "typesScreen.find"],
    ] as const)
      assert.deepEqual(
        fields(file)
          .filter((f) => named(f) === label)
          .map((f) => [f.tag, f.spellCheck, f.autoCorrect]),
        [["SearchField", undefined, undefined]],
        file,
      );
  });

  it("is off in a picker that only finds, not one that keeps what's typed", () => {
    const [field] = fields("auth/Picker.tsx");
    assert.equal(field?.spellCheck, "allowCustom");
  });

  it("is left on in every other field", () => {
    const off = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .sort()
      .flatMap((file) =>
        fields(file)
          .filter((f) => f.spellCheck === "false")
          .map((f) => [file, named(f)]),
      );
    assert.deepEqual(off, SEARCH);
  });
});
