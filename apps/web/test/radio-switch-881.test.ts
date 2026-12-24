import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// #881: every shipped radio is the copied Radio part and every switch the
// Switch part (P2, "Keep Hum's"), so no screen draws a native radio or a
// `role="switch"` box of its own and no screen rule hides or draws one.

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

const RADIO_SCREENS = [
  "ai/AiSettingsPage.tsx",
  "ai/RecordingSettings.tsx",
  "asset-types/TypeDialogs.tsx",
  "flags/FlagsUI.tsx",
  "hold-reasons/HoldReasonsPage.tsx",
  "labels/PrintLabels.tsx",
  "locations/AssetDialogs.tsx",
  "locations/MainPhotoDialog.tsx",
  "notifications/PushModeSection.tsx",
  "people/RolePicker.tsx",
  "requests/TriagePage.tsx",
  "work-orders/ChecklistSection.tsx",
  "work-orders/CloseOutSection.tsx",
  "work-orders/HoldPanel.tsx",
  "work-orders/WorkOrderDialogs.tsx",
];

const SWITCH_SCREENS = [
  "ai/AiSettingsPage.tsx",
  "documents/DocumentDialog.tsx",
  "labels/PrintLabels.tsx",
  "requests/RequestLinksPage.tsx",
];

function linesMatching(rule: RegExp): string[] {
  const left: string[] = [];
  for (const { name, text } of files) {
    if (!name.endsWith(".tsx")) continue;
    text.split("\n").forEach((line, i) => {
      if (rule.test(line)) left.push(`${name}:${i + 1}`);
    });
  }
  return left;
}

describe("radios and switches are the copied parts (#881)", () => {
  it("leaves no native radio on a screen", () => {
    assert.deepEqual(linesMatching(/type="radio"/), []);
  });

  it("leaves no hand-made switch on a screen", () => {
    assert.deepEqual(linesMatching(/role="switch"/), []);
  });

  it("imports the parts through the @/ alias on every moved screen", () => {
    for (const name of RADIO_SCREENS)
      assert.match(read(name), /from "@\/radio\.tsx"/, `${name} uses Radio`);
    for (const name of SWITCH_SCREENS)
      assert.match(read(name), /from "@\/switch\.tsx"/, `${name} uses Switch`);
  });

  it("names every radio group", () => {
    for (const { name, text } of files) {
      if (!name.endsWith(".tsx")) continue;
      let from = text.indexOf("<RadioGroup");
      while (from !== -1) {
        const props = text.slice(from + 1, text.indexOf("<", from + 1));
        assert.match(
          props,
          /aria-label(ledby)?=/,
          `${name}: a RadioGroup without a name`,
        );
        from = text.indexOf("<RadioGroup", from + 1);
      }
    }
  });

  it("leaves one group name per radio group: its fieldset is presentation", () => {
    // These fieldsets also group other controls (Set up, the days box, the
    // Retire button, Reset search, a PM's schedule), so they stay groups of
    // their own.
    const keep = new Set([
      "ai/AiSettingsPage.tsx ai-section ai-modes",
      "ai/RecordingSettings.tsx ai-modes ai-retention",
      "locations/AssetDialogs.tsx asset-choices asset-state-choices",
      "locations/AssetDialogs.tsx asset-move-list",
      "pms/PmScreens.tsx pm-card",
    ]);
    const spans = (text: string, open: string, close: string) => {
      const found: [number, number][] = [];
      let at = text.indexOf(open);
      while (at !== -1) {
        found.push([at, text.indexOf(close, at)]);
        at = text.indexOf(open, at + 1);
      }
      return found;
    };
    let checked = 0;
    for (const { name, text } of files) {
      if (!name.endsWith(".tsx")) continue;
      const groups = spans(text, "<RadioGroup", "</RadioGroup>");
      for (const [start, end] of spans(text, "<fieldset", "</fieldset>")) {
        const withGroup = groups.some(
          ([from, to]) =>
            (from > start && from < end) || (start > from && start < to),
        );
        if (!withGroup) continue;
        const tag = text.slice(start, text.indexOf(">", start));
        const className = /className="([^"]+)"/.exec(tag)?.[1] ?? "";
        if (keep.has(`${name} ${className}`)) continue;
        checked += 1;
        assert.match(tag, /role="presentation"/, `${name}: ${className}`);
        assert.doesNotMatch(tag, /aria-/, `${name}: ${className}`);
      }
    }
    assert.ok(checked >= 15, `${checked} fieldsets checked`);
  });

  it("keeps arrow keys with controls in a group, without a lint exception", () => {
    const part = readFileSync(join(src, "ui/radio.tsx"), "utf8");
    assert.doesNotMatch(part, /biome-ignore/);
    assert.doesNotMatch(part, /keepArrowsOffRadios/);
    assert.match(part, /export function keepArrowKeys\(/);
    // Every text box, list or button written inside a RadioGroup takes it.
    let found = 0;
    for (const { name, text } of files) {
      if (!name.endsWith(".tsx")) continue;
      let at = text.indexOf("<RadioGroup");
      while (at !== -1) {
        const end = text.indexOf("</RadioGroup>", at);
        const body = text.slice(at, end);
        for (const m of body.matchAll(/<(button|input|select|textarea)\b/g)) {
          const tag = body.slice(m.index, body.indexOf("<", m.index + 1));
          found += 1;
          assert.match(tag, /onKeyDown=\{keepArrowKeys\}/, `${name}: <${m[1]}`);
        }
        at = text.indexOf("<RadioGroup", end);
      }
    }
    assert.ok(found >= 4, `${found} controls checked`);
    // AI Settings' setup fields sit in its group from their own function.
    const setup =
      read("ai/AiSettingsPage.tsx").split("function SetupFields(")[1] ?? "";
    assert.equal(setup.match(/onKeyDown=\{keepArrowKeys\}/g)?.length, 3);
    assert.match(setup, /onShowKeyDown=\{keepArrowKeys\}/);
  });

  it("gives the company role one RadioGroup that keeps its form name", () => {
    const picker = read("people/RolePicker.tsx");
    assert.match(picker, /<RadioGroup[\s\S]*?name=\{name\}/);
    assert.match(picker, /<Radio\s+value=\{role\}/);
    assert.doesNotMatch(picker, /type: "checkbox" \| "radio"/);
  });

  it("keeps AI Settings' switch input for the confirm dialog's focus", () => {
    const page = read("ai/AiSettingsPage.tsx");
    assert.match(page, /<Switch[\s\S]*?inputRef=\{input\}/);
  });

  it("removes the screen rules that drew or hid the native controls", () => {
    const gone: [string, RegExp][] = [
      ["ai.css", /\.ai-switch(?!-row)\b/],
      ["ai.css", /\.ai-radio\b/],
      ["notifications.css", /\.notif-push-radio\b/],
      ["labels/labels-studio.css", /\.lst-switch input\b/],
      ["labels/labels-studio.css", /\.lst-switch::before/],
      ["labels/labels-studio.css", /\.lst-sr\b/],
      ["work-orders.css", /\.wo-urgency-row input\b/],
      ["work-orders.css", /\.wo-hold-add-icon input\b/],
      ["flags.css", /\.flg-attach-choice input\b/],
      ["assets.css", /\.asset-choice input\b/],
      ["assets.css", /\.asset-move-row input\b/],
      ["asset-types.css", /\.(at-kind-options|at-scale|at-drawings) input\b/],
      ["people.css", /\.add-role input\[type="radio"\]/],
      ["documents.css", /\.doc-keep-row\b/],
    ];
    for (const [name, rule] of gone)
      assert.doesNotMatch(read(name), rule, `${name}: ${rule}`);
  });
});

describe("a selected label size is a filled row and a check (DESIGN.md, Choices in a box)", () => {
  const css = read("labels/labels-studio.css");
  const rule = (selector: string) => {
    const at = css.lastIndexOf(`\n${selector} {`);
    assert.ok(at >= 0, `${selector} not found`);
    return css.slice(at, css.indexOf("}", at));
  };

  // DESIGN.md, Choices in a box (#1363): one outlined box, its chosen row
  // filled, its name heavier and its tick in the link colour.
  it("fills both pickers' chosen row in one outlined box", () => {
    assert.match(rule(".lst-size-box"), /border: 1px solid var\(--border-/);
    const chosen = rule(":is(.lst-size, .lst-size-row):has(:checked)");
    assert.match(chosen, /background: var\(--signal-focus-bg\)/);
    assert.doesNotMatch(chosen, /border|box-shadow/);
    assert.match(rule(":has(:checked) > .lst-size-name"), /font-weight: 600/);
    assert.doesNotMatch(css, /:has\(:checked\) \.lst-measure/);
    assert.match(rule(".lst-size-name svg"), /color: var\(--link-fg\)/);
  });

  it("gives the single label's rows the batch card's check, with room for the measure", () => {
    const page = read("labels/PrintLabels.tsx");
    const checks = page.match(
      /<span className="lst-size-name">\s*\{words\.sizes\[size\]\.name\}\s*\{isSelected \? <Icon id="check" size=\{16\} \/> : null\}/g,
    );
    assert.equal(checks?.length, 2);
    assert.match(rule(".lst-modal"), /width: min\(576px, /);
    assert.match(rule(".lst-size-row"), /flex-wrap: wrap/);
    assert.match(rule(".lst-size,\n.lst-size-row"), /min-height: 44px/);
  });
});
