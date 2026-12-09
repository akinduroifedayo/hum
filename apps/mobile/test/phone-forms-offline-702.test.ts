import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #702: DESIGN.md Core Primitives › Actions that need a connection (L487):
// in a form someone is filling, the primary stays in place at 45% disabled,
// a `No connection` note says why, what they typed stays, and the primary
// turns back on when the connection returns.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/** The text of the first `<Name … />` element in `code` after `from`. */
function element(code: string, name: string, from = 0): string {
  const at = code.indexOf(`<${name}\n`, from);
  assert.notEqual(at, -1, `<${name}> is rendered`);
  return code.slice(at, code.indexOf("/>", at) + 2);
}

/** The source between two markers, both required. */
function between(code: string, start: string, end: string): string {
  const at = code.indexOf(start);
  assert.notEqual(at, -1, `found ${start}`);
  const stop = code.indexOf(end, at + start.length);
  assert.notEqual(stop, -1, `found ${end} after ${start}`);
  return code.slice(at, stop);
}

const sheets = [
  "FieldSheet",
  "RemoveFieldSheet",
  "CriticalitySheet",
  "NewTypeSheet",
] as const;

describe("asset type sheets stay in place offline (#702)", () => {
  for (const sheet of sheets) {
    const code = read(`asset-types/${sheet}.tsx`);

    it(`${sheet} takes the screen's connection`, () => {
      assert.match(code, /\bonline: boolean;/);
    });

    it(`${sheet} disables its primary while offline`, () => {
      if (sheet === "RemoveFieldSheet") {
        const confirm = element(code, "WideButton");
        assert.match(confirm, /label=\{removeField\.confirm\}/);
        assert.match(confirm, /disabled=\{!online\}/);
      } else {
        const confirm = between(code, "confirm={{", "}}");
        assert.match(confirm, /disabled:\s*!online \|\|/);
      }
    });

    it(`${sheet} says why with the No connection note`, () => {
      assert.match(
        code,
        /!online \? \(\s*<Note\s+tone="neutral"\s+icon="no-connection"\s+body=\{saveError\.noConnection\}\s*\/>/,
      );
    });
  }

  it("the type page passes its connection to every open sheet", () => {
    const code = read("asset-types/TypeScreen.tsx");
    for (const sheet of sheets)
      assert.match(element(code, sheet), /\bonline=\{online\}/, sheet);
  });

  it("New type keeps the typed name offline instead of closing", () => {
    const list = read("asset-types/AssetTypesScreen.tsx");
    assert.match(element(list, "NewTypeSheet"), /\bonline=\{connected\}/);
    const code = read("asset-types/NewTypeSheet.tsx");
    assert.doesNotMatch(
      code,
      /!props\.connected\) return props\.onUnreachable/,
    );
    assert.doesNotMatch(code, /\bconnected: boolean/);
  });
});

describe("Add work instruction stays open offline (#702)", () => {
  const code = read("documents/WorkOrderDocuments.tsx");

  it("the open form keeps the file limit it opened with", () => {
    assert.match(code, /\| \{ kind: "add"; maxBytes: number \}/);
    assert.match(
      code,
      /\| \{ kind: "replace"; id: string; maxBytes: number \}/,
    );
  });

  it("the add route no longer unmounts the form when the signal drops", () => {
    const add = between(code, 'if (route.kind === "add")', "const problem");
    assert.doesNotMatch(add, /mayAddInstruction\(/);
    assert.doesNotMatch(add, /list\??\.maxFileBytes/);
    assert.match(add, /maxBytes=\{route\.maxBytes\}/);
    assert.match(add, /online=\{online\}/);
  });

  it("the replace route no longer unmounts the form when the signal drops", () => {
    const replace = between(code, 'if (route.kind === "replace")', "/>");
    assert.doesNotMatch(replace, /rowActions\(/);
    assert.match(replace, /return \(\s*<UploadDocumentForm/);
    assert.match(replace, /documentId: route\.id/);
    assert.match(replace, /maxBytes=\{route\.maxBytes\}/);
  });

  it("starting new work stays hidden offline on the list", () => {
    assert.match(code, /canAdd=\{mayAddInstruction\(list, online, status\)\}/);
  });

  it("the form keeps its primary disabled with the note offline", () => {
    const forms = read("documents/DocumentForms.tsx");
    assert.match(
      forms,
      /\{!online \? <DocumentProblem text=\{copy\.connection\} offline \/> : null\}/,
    );
    assert.match(
      forms,
      /hasTitle && !sending && !picking && !tooLarge && online/,
    );
  });
});
