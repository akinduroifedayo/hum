import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// #881: the copied BoardUI parts (src/ui) and their proof page (src/ui-proof)
// stay off every shipped screen until a screen is rebuilt on them, and so do
// the packages only they use. This walks every module the app can load from
// src/main.tsx, lazy imports and CSS @imports included.
//
// The #881 part PRs move screens onto the copied parts one part at a time
// (Badge, SegmentedControl and Checkbox so far), and #870 moves the web
// menus and action pop-ups onto Menu, Popover and ContextMenu, and #871
// builds the command menu on CommandPalette. Permission search and request
// photos adopt CloseButton. Work orders adopt ComboBox. The forms take Select,
// DateField and TimeField (#1360). The Work report takes Drawer and ChartEnds
// (#1707). Those parts ship, with the modules they
// import, and react-aria-components with them. Every other
// part, the proof page and the motion package stay out until their own
// screens.

const web = fileURLToPath(new URL("..", import.meta.url));
const src = join(web, "src");

const PART_DIRS = ["src/ui/", "src/ui-proof/"];
/** The parts shipped screens use, and what those parts import. */
const SHIPPED_PARTS = [
  "src/ui/badge.tsx",
  "src/ui/button-group.tsx",
  "src/ui/button.tsx",
  "src/ui/chart-end-tip.ts",
  "src/ui/chart-ends.tsx",
  "src/ui/chart.tsx",
  "src/ui/checkbox-glyph.tsx",
  "src/ui/checkbox.tsx",
  "src/ui/close-button.tsx",
  "src/ui/combobox.tsx",
  "src/ui/command-palette.tsx",
  "src/ui/context-menu.tsx",
  "src/ui/counter.tsx",
  "src/ui/cx.ts",
  "src/ui/date-field.tsx",
  "src/ui/date-value.ts",
  "src/ui/dialog-busy.ts",
  "src/ui/direction.tsx",
  "src/ui/drawer.tsx",
  "src/ui/empty.tsx",
  "src/ui/form-check.tsx",
  "src/ui/glyph.tsx",
  "src/ui/hint-text.tsx",
  "src/ui/icon-button.tsx",
  "src/ui/input-group.tsx",
  "src/ui/input.tsx",
  "src/ui/item.tsx",
  "src/ui/kbd.tsx",
  "src/ui/keep-typing.ts",
  "src/ui/label.tsx",
  "src/ui/menu-styles.ts",
  "src/ui/menu.tsx",
  "src/ui/modal.tsx",
  "src/ui/popover.tsx",
  "src/ui/radio.tsx",
  "src/ui/segmented-control.tsx",
  "src/ui/select-options.ts",
  "src/ui/select.tsx",
  "src/ui/sheet-drag-slot.tsx",
  "src/ui/spinner.tsx",
  "src/ui/switch.tsx",
  "src/ui/table.tsx",
  "src/ui/tabs.tsx",
  "src/ui/theme.css",
  "src/ui/time-field.tsx",
  "src/ui/tooltip.tsx",
  "src/ui/use-dismiss-on-outside-press.ts",
];
/** Screens reach the parts through `@/badge.tsx` and the like, not directly. */
const SCREEN_PARTS = new Set([
  "@/badge.tsx",
  "@/button-group.tsx",
  "@/chart-ends.tsx",
  "@/chart.tsx",
  "@/checkbox-glyph.tsx",
  "@/checkbox.tsx",
  "@/close-button.tsx",
  "@/combobox.tsx",
  "@/command-palette.tsx",
  "@/context-menu.tsx",
  "@/date-field.tsx",
  "@/drawer.tsx",
  "@/empty.tsx",
  "@/input-group.tsx",
  "@/item.tsx",
  "@/kbd.tsx",
  "@/menu.tsx",
  "@/popover.tsx",
  "@/radio.tsx",
  "@/segmented-control.tsx",
  "@/select.tsx",
  "@/switch.tsx",
  "@/table.tsx",
  "@/tabs.tsx",
  "@/time-field.tsx",
]);
const PART_PACKAGES =
  /^(react-aria-components|react-aria|@react-aria\/|react-stately|@react-stately\/|@internationalized\/|motion|framer-motion|tailwind-merge|tailwindcss|@tailwindcss\/)/;

function specifiers(file: string, text: string): string[] {
  if (file.endsWith(".css"))
    return [...text.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)].map(
      ([, spec = ""]) => spec,
    );
  return ts
    .preProcessFile(text, true, true)
    .importedFiles.map(({ fileName }) => fileName);
}

function resolve(from: string, spec: string): string | undefined {
  if (spec.startsWith("@/")) return join(src, "ui", spec.slice(2));
  if (!spec.startsWith(".")) return undefined;
  const path = join(dirname(from), spec.split("?")[0] ?? spec);
  for (const candidate of [path, `${path}.ts`, `${path}.tsx`])
    if (existsSync(candidate) && /\.(tsx?|css)$/.test(candidate))
      return candidate;
  return undefined;
}

/** Every local module reachable from the entry, and what each imports. */
function shippedGraph(entry: string) {
  const seen = new Map<string, string[]>();
  const queue = [entry];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    const specs = specifiers(file, readFileSync(file, "utf8"));
    seen.set(file, specs);
    for (const spec of specs) {
      const next = resolve(file, spec);
      if (next) queue.push(next);
    }
  }
  return seen;
}

describe("shipped web modules leave the #881 parts alone", () => {
  const graph = shippedGraph(join(src, "main.tsx"));
  const name = (file: string) => relative(web, file);

  it("walks the whole app, lazy screens included", () => {
    assert.ok(graph.size > 200, `walked ${graph.size} modules`);
    assert.ok(
      [...graph.keys()].some((file) => name(file).endsWith("approval-pdf.ts")),
      "reaches the lazily loaded PDF viewer",
    );
  });

  it("imports the adopted parts alone, and no proof page module", () => {
    const reached = [...graph.keys()]
      .map(name)
      .filter((file) => PART_DIRS.some((dir) => file.startsWith(dir)))
      .sort();
    assert.deepEqual(reached, SHIPPED_PARTS);
  });

  it("reaches the parts' packages only through the adopted parts", () => {
    const found = [...graph]
      .filter(([file]) => !name(file).startsWith("src/ui/"))
      .flatMap(([file, specs]) =>
        specs
          .filter(
            (spec) =>
              (PART_PACKAGES.test(spec) || spec.startsWith("@/")) &&
              !SCREEN_PARTS.has(spec),
          )
          .map((spec) => `${name(file)} imports ${spec}`),
      );
    assert.deepEqual(found, []);
  });

  it("styles the shipped parts from their own utilities alone", () => {
    const css = readFileSync(join(src, "parts.css"), "utf8");
    const [, list = ""] = /@source "\.\/ui\/\{([^}]+)\}/.exec(css) ?? [];
    const scanned = list
      .split(",")
      .map((part) => `src/ui/${part}`)
      .sort();
    const shipped = SHIPPED_PARTS.filter((file) => /\.tsx?$/.test(file))
      .map((file) => file.replace(/\.tsx?$/, ""))
      .sort();
    assert.deepEqual(scanned, shipped);
  });

  it("ships no motion package", () => {
    const found = [...graph].flatMap(([file, specs]) =>
      specs
        .filter((spec) => /^(motion|framer-motion)(\/|$)/.test(spec))
        .map((spec) => `${name(file)} imports ${spec}`),
    );
    assert.deepEqual(found, []);
  });
});
