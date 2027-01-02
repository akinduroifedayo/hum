import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// #881 look sweep F-B: a control that turns the browser outline off must draw
// Hum's focus ring instead (DESIGN.md line 242). The tag's Remove × did not.
// Every outline-off rule in the web app is listed below with what draws focus
// in its place, so a new one fails here until someone checks it.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

const OFF = /outline:\s*(?:none|0)\b|\boutline-none\b|\boutline-0\b/g;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

/**
 * Outline-off rules per file, each checked by hand (#881 F-B audit):
 * where the ring is drawn instead, or why the element never takes Tab focus.
 */
const AUDITED: Record<string, number> = {
  // .ask-composer textarea: the whole question box rings while it holds focus.
  "ask/ask.css": 1,
  // .asset-page .meter-name-button: the ring moves to ::after, which covers the
  // whole row in the asset's Meters table.
  "asset-record.css": 1,
  // .audit-search input, twice: the wrapper rings on :focus-within.
  // .audit-phone-title: the ring moves to ::after. .audit-row-select: the whole
  // row rings while its button holds focus.
  "audit.css": 4,
  // Headings focused from code only (tabindex=-1), not controls (#403, #723).
  "close-out.css": 1,
  "delivery-log.css": 1,
  "full-export.css": 1,
  // .fw-open: the whole row rings, as in locations.css.
  "home/first-week.css": 1,
  "import.css": 1,
  "machine-feeds.css": 1,
  "notifications.css": 2,
  "people.css": 1, // the invite results, focused from code the same way
  "pm-compliance.css": 1,
  "primitives.css": 2,
  "restore.css": 1,
  // .loc-tree: the selected row draws the ring on :focus-visible. .loc-open: the
  // whole row rings while its button holds focus.
  "locations.css": 2,
  // The heading and panels that take focus from code, and .pmp-open, whose
  // whole row rings.
  "pm-page.css": 2,
  // .pm-row-open: the whole row rings, as in locations.css.
  "pms.css": 1,
  // .register-tabs button: the ring moves to ::after, inside the strip's edge.
  "register.css": 1,
  // .wkr-head h1: a heading that takes focus on arrival, never a control.
  "reports/work/work-report.css": 1,
  // .req-photo-remove: the ring moves to ::before.
  "requests.css": 1,
  // .crp-row-button: the ring moves to ::after, round the whole row.
  "reports/cost/cost-report.css": 1,
  // Switcher search field: a 2px ring on its own edge so it never clips.
  // .sites-row-button: the whole row rings, as in locations.css.
  "sites.css": 2,
  // Each has ui-focus:ui-focus-ring beside it.
  "ui/button.tsx": 1,
  // Its grip draws the ring: group-focus-visible/end:ui-focus-ring.
  "ui/chart-ends.tsx": 1,
  "ui/chip.tsx": 1,
  "ui/icon-button.tsx": 1,
  "ui/segmented-control.tsx": 1,
  "ui/select.tsx": 1,
  "ui/tabs.tsx": 2,
  "ui/toast.tsx": 3, // the region is a landmark; toast and close ring
  // Inner inputs: the field frame rings on focus-within.
  "ui/input.tsx": 1,
  "ui/textarea.tsx": 1,
  // React Aria keeps these buttons out of the Tab order
  // (excludeFromTabOrder in useComboBox and useNumberField).
  "ui/combobox.tsx": 1,
  "ui/number-field.tsx": 1,
  // Surfaces that hold focus while open (dialog, popover, menu, palette);
  // rows ring with ui-focus-ring-inset or the highlight row (#870), the
  // palette's search hands its ring to the active row, its close button rings.
  "ui/command-palette.tsx": 6,
  "ui/menu-styles.ts": 3,
  "ui/modal.tsx": 2,
  "ui/popover.tsx": 2,
  // The grid hands focus to a tag; the tag and its Remove × each ring.
  "ui/tag-group.tsx": 3,
  // The field rings on focus-within and the typed part is filled; the calendar
  // button, month arrows and days ring; the dialog hands focus to a day.
  "ui/date-field.tsx": 5,
};

describe("every control that turns the outline off draws a focus ring (#881 F-B)", () => {
  it("gives the tag's Remove × Hum's focus ring", () => {
    const text = read("ui/tag-group.tsx");
    const remove = /remove:\s*\[([\s\S]*?)\]\.join/.exec(text);
    assert.ok(remove, "tag-group.tsx has the remove button's styles");
    const styles = remove[1] ?? "";
    assert.match(styles, /outline-none/);
    assert.match(
      styles,
      /data-focus-visible:ui-focus-ring-inset/,
      "the Remove × rings when it holds keyboard focus",
    );
  });

  it("rings the entire combobox field when its input holds focus", () => {
    assert.match(read("ui/input.tsx"), /data-focus-within:ui-focus-ring\b/);
    assert.match(read("ui/combobox.tsx"), /<InputBase\b/);
  });

  it("rings the whole input group around its prefix and field", () => {
    assert.match(
      read("primitives.css"),
      /\.hum-input-group:has\(input:focus\)\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)/,
    );
  });
  it("has checked every outline-off rule in the web app", () => {
    const found: Record<string, number> = {};
    for (const file of filesUnder(src)) {
      const count = readFileSync(file, "utf8").match(OFF)?.length ?? 0;
      if (count) found[relative(src, file)] = count;
    }
    assert.deepEqual(found, AUDITED);
  });
});
