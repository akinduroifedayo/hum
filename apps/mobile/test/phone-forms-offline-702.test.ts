import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { WorkOrderDocumentsView } from "@hum/session";
import * as documents from "../src/documents/work-order-documents.ts";

const { listToRead, mayAddInstruction } = documents;
const formOpening = (
  list: ReturnType<typeof listToRead>,
  may: boolean,
): { maxBytes: number } | null => {
  const opening = (documents as Record<string, unknown>).formOpening;
  assert.equal(typeof opening, "function", "formOpening is exported");
  return (opening as typeof formOpening)(list, may);
};

// DESIGN.md Core Primitives › Actions that need a connection (#702): in a form
// someone is filling, the primary stays in place at 45% disabled, a
// `No connection` note says why, what they typed stays, and the primary turns
// back on when the connection returns.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("open phone forms keep their place on signal loss (#702)", () => {
  const view: WorkOrderDocumentsView = { instructions: [], groups: [] };
  const powers = (edit: boolean) => ({
    open: true,
    edit,
    note: false,
    approve: false,
    use_version: false,
    keep_on_phones: false,
  });
  const answer = { ...view, powers: powers(true), max_file_bytes: 100 };
  const online = listToRead({
    online: true,
    failed: false,
    answer,
    saved: null,
  });

  it("opens Add work instruction online only, with the size limit Hum gave", () => {
    assert.equal(mayAddInstruction(online, false, "open"), false);
    assert.deepEqual(
      formOpening(online, mayAddInstruction(online, true, "open")),
      { maxBytes: 100 },
    );
    assert.equal(
      formOpening(online, mayAddInstruction(online, true, "closed")),
      null,
    );
    const reader = listToRead({
      online: true,
      failed: false,
      answer: { ...answer, powers: powers(false) },
      saved: null,
    });
    assert.equal(
      formOpening(reader, mayAddInstruction(reader, true, "open")),
      null,
    );
  });

  it("can't rebuild the form from the offline list, so the open route keeps what it opened with", () => {
    // What the screen really reads after the signal drops: no powers, no limit.
    for (const offline of [
      listToRead({ online: false, failed: false, answer, saved: view }),
      listToRead({ online: false, failed: false, answer, saved: null }),
      listToRead({ online: true, failed: true, answer, saved: null }),
    ]) {
      assert.ok(offline);
      assert.equal(offline.powers, null);
      assert.equal(formOpening(offline, true), null);
    }
  });

  it("keeps the Add work instruction and New version forms mounted offline", () => {
    const screen = read("../src/documents/WorkOrderDocuments.tsx");
    assert.match(screen, /\| \{ kind: "add"; maxBytes: number \}/);
    assert.match(
      screen,
      /\| \{ kind: "replace"; id: string; maxBytes: number \}/,
    );
    for (const kind of ["add", "replace"]) {
      const branch = screen.slice(
        screen.indexOf(`if (route.kind === "${kind}")`),
      );
      const form = branch.slice(0, branch.indexOf("/>"));
      // Nothing between the route and the form reads the (offline) list.
      assert.match(
        form,
        /^if \(route\.kind === "\w+"\)\s*return \(\s*<UploadDocumentForm/,
      );
      assert.match(form, /maxBytes=\{route\.maxBytes\}/);
    }
    assert.ok(
      screen.indexOf('if (route.kind === "replace")') <
        screen.indexOf("if (!row || !list)"),
      "New version opens before the row lookup, which fails offline",
    );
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

  // Ported from #716, the duplicate #702 PR.
  it("hides Add work instruction on the list while offline", () => {
    const screen = read("../src/documents/WorkOrderDocuments.tsx");
    assert.match(
      screen,
      /canAdd=\{mayAddInstruction\(list, online, status\)\}/,
    );
  });

  it("keeps Upload disabled on the open form while offline", () => {
    const forms = read("../src/documents/DocumentForms.tsx");
    assert.match(
      forms,
      /hasTitle && !sending && !picking && !tooLarge && online/,
    );
    assert.match(forms, /disabled=\{!canUpload\}/);
  });
});
