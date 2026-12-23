import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// #881: every shipped tick box is the copied Checkbox part (P2, "Keep Hum's"),
// so no screen draws a native checkbox of its own and no screen rule styles
// one. Switches are the Switch part (test/radio-switch-881.test.ts).

const src = fileURLToPath(new URL("../src", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ["ui", "ui-proof"].includes(entry.name) && dir === src
        ? []
        : walk(path);
    return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

const files = walk(src).map((path) => ({
  name: relative(src, path),
  text: readFileSync(path, "utf8"),
}));
const read = (name: string) =>
  files.find((file) => file.name === name)?.text ?? "";

const MOVED = [
  "work-orders/WorkOrderDialogs.tsx",
  "work-orders/ChecklistSection.tsx",
  "work-orders/CloseOutSection.tsx",
  "schedule/CrewsShiftsPage.tsx",
  "requests/TriagePage.tsx",
  "flags/FlagsUI.tsx",
  "close-out/CloseOutSettingsPage.tsx",
  "labels/LabelChoice.tsx",
  "labels/PrintLabels.tsx",
  "labour/LabourSettingsPage.tsx",
  "locations/NameplatePanel.tsx",
  "labour/TimeSheetExportDialog.tsx",
  "people/RolePicker.tsx",
  "asset-types/TypeDialogs.tsx",
  "documents/AddDocument.tsx",
];

describe("tick boxes are the copied Checkbox part (#881)", () => {
  it("leaves no native tick box on a screen", () => {
    const left: string[] = [];
    for (const { name, text } of files) {
      if (!name.endsWith(".tsx")) continue;
      const lines = text.split("\n");
      lines.forEach((line, i) => {
        if (/type="checkbox"/.test(line)) left.push(`${name}:${i + 1}`);
      });
    }
    assert.deepEqual(left, []);
  });

  it("imports the part through the @/ alias on every moved screen", () => {
    for (const name of MOVED)
      assert.match(
        read(name),
        /from "@\/checkbox\.tsx"/,
        `${name} uses the part`,
      );
  });

  it("gives the roles one CheckboxGroup that keeps its form name", () => {
    const picker = read("people/RolePicker.tsx");
    assert.match(picker, /<CheckboxGroup[\s\S]*?name=\{name\}/);
    assert.match(picker, /<Checkbox\s+value=\{role\}/);
    assert.doesNotMatch(picker, /type=\{type\}/);
  });

  it("keeps the picker rows reachable by the arrow keys", () => {
    const dialog = read("labour/TimeSheetExportDialog.tsx");
    assert.match(dialog, /input\[type=checkbox\]/);
    assert.match(dialog, /<Checkbox[\s\S]*?onKeyDown=\{moveAmongChecks\}/);
  });

  it("keeps the tree and table rows from opening when a box is clicked", () => {
    const choice = read("labels/LabelChoice.tsx");
    assert.match(choice, /export function isChoiceClick/);
    for (const row of [
      "locations/LocationTree.tsx",
      "shell/WorkSheet.tsx",
      "locations/AssetPage.tsx",
    ])
      assert.match(read(row), /isChoiceClick\(event\)/, row);
    const tree = read("locations/LocationTree.tsx");
    assert.match(tree, /<CheckboxGlyph\b/);
    assert.doesNotMatch(tree, /<(?:LabelChoice|Checkbox)\b/);
    assert.match(
      tree,
      /aria-checked=\{label \? labelSelection\?\.has\(label\)/,
    );
    // The box listens itself, or a finger's tap on it goes to the arrow.
    assert.match(
      tree,
      /<span\s[^<]*"lbl-choice"[^<]*onClick=\{\(\) => labelSelection\.toggle\(label\)\}/,
    );
    assert.match(choice, /isIndeterminate=/);
  });

  it("keeps the hidden input in its own row (#1353)", () => {
    // Without a positioned row the browser scrolls the whole page to the
    // hidden input when a box far down a long list takes focus.
    const part = readFileSync(join(src, "ui/checkbox.tsx"), "utf8");
    assert.match(part, /"group\/checkbox relative /);
  });

  it("removes the screen rules that drew or sized the native box", () => {
    const gone: [string, RegExp][] = [
      ["labour/labour-settings.css", /\.tsp-row input\[type="checkbox"\]/],
      ["labels/labels-studio.css", /\.lst-row-pick input\b/],
      ["asset-types.css", /\.at-check input\b/],
      ["nameplate.css", /\.plate-keep input\b/],
      ["labels.css", /\.lbl-choice\s*\{[^}]*accent-color/],
      ["people.css", /\.add-role input\s*\{/],
    ];
    for (const [name, rule] of gone)
      assert.doesNotMatch(read(name), rule, `${name}: ${rule}`);
  });
});
