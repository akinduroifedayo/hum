import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as documents from "../src/documents/work-order-documents.ts";

const { mayAddInstruction } = documents;
const formStaysOffline = (
  ...args: Parameters<typeof mayAddInstruction> extends [
    infer L,
    unknown,
    infer S,
  ]
    ? [L, S]
    : never
) => {
  const stays = (documents as Record<string, unknown>).formStaysOffline;
  assert.equal(typeof stays, "function", "formStaysOffline is exported");
  return (stays as (...a: typeof args) => boolean)(...args);
};

// DESIGN.md Core Primitives › Actions that need a connection (#702): in a form
// someone is filling, the primary stays in place at 45% disabled, a
// `No connection` note says why, what they typed stays, and the primary turns
// back on when the connection returns.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("open phone forms keep their place on signal loss (#702)", () => {
  const editor = { powers: { edit: true } } as unknown as Parameters<
    typeof mayAddInstruction
  >[0];
  const reader = { powers: { edit: false } } as unknown as Parameters<
    typeof mayAddInstruction
  >[0];

  it("hides the Add work instruction entry offline, but an open form stays", () => {
    assert.equal(mayAddInstruction(editor, false, "open"), false);
    assert.equal(formStaysOffline(editor, "open"), true);
    assert.equal(formStaysOffline(editor, "closed"), false);
    assert.equal(formStaysOffline(editor, "cancelled"), false);
    assert.equal(formStaysOffline(reader, "open"), false);
    assert.equal(formStaysOffline(null, "open"), false);
  });

  it("keeps the Add work instruction and New version forms mounted offline", () => {
    const screen = read("../src/documents/WorkOrderDocuments.tsx");
    const add = screen.slice(screen.indexOf('route.kind === "add"'));
    assert.match(add.slice(0, 200), /formStaysOffline\(list, status\)/);
    const replace = screen.slice(screen.indexOf('route.kind === "replace"'));
    assert.match(replace.slice(0, 200), /online: true/);
    // The form itself disables Upload and says why while offline.
    const forms = read("../src/documents/DocumentForms.tsx");
    assert.match(
      forms,
      /!online \? <DocumentProblem text=\{copy\.connection\} offline \/>/,
    );
  });

  for (const sheet of [
    "FieldSheet",
    "NewTypeSheet",
    "CriticalitySheet",
    "RemoveFieldSheet",
  ]) {
    it(`${sheet} disables its primary offline and shows the No connection note`, () => {
      const source = read(`../src/asset-types/${sheet}.tsx`);
      assert.match(source, /online: boolean;/);
      assert.match(source, /disabled(?::[^,]*|=\{)!online/);
      assert.match(source, /<OfflineFormNote \/>/);
      // An old failure does not come back after the drop.
      assert.match(source, /if \(!online\) setFailed\(null\)/);
    });
  }

  it("passes the connection to every open asset-type sheet", () => {
    const type = read("../src/asset-types/TypeScreen.tsx");
    for (const sheet of [
      "FieldSheet",
      "NewTypeSheet",
      "CriticalitySheet",
      "RemoveFieldSheet",
    ]) {
      const at = type.indexOf(`<${sheet}`);
      assert.ok(at > 0, sheet);
      assert.match(type.slice(at, at + 400), /online=\{online\}/, sheet);
    }
    const list = read("../src/asset-types/AssetTypesScreen.tsx");
    const at = list.indexOf("<NewTypeSheet");
    assert.match(list.slice(at, at + 400), /online=\{connected\}/);
    // Losing the connection mid-create keeps the sheet and what was typed.
    const unreachable = list.slice(at, at + 600);
    assert.doesNotMatch(
      unreachable.slice(unreachable.indexOf("onUnreachable")),
      /^onUnreachable=\{\(\) => \{\s*setCreating\(null\)/,
    );
  });

  it("uses the phone's one offline glyph and the existing copy", () => {
    const ui = read("../src/asset-types/ui.tsx");
    assert.match(ui, /export function OfflineFormNote\(/);
    const note = ui.slice(ui.indexOf("export function OfflineFormNote("));
    assert.match(note.slice(0, 300), /icon="no-connection"/);
    assert.match(note.slice(0, 300), /saveError\.noConnection/);
  });
});
