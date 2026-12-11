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

const web = fileURLToPath(new URL("..", import.meta.url));
const src = join(web, "src");

const PART_DIRS = ["src/ui/", "src/ui-proof/"];
const PART_PACKAGES =
  /^(react-aria-components|react-aria|@react-aria\/|react-stately|@react-stately\/|motion|framer-motion|tailwind-merge|tailwindcss|@tailwindcss\/)/;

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

  it("imports no copied part and no proof page module", () => {
    const reached = [...graph.keys()]
      .map(name)
      .filter((file) => PART_DIRS.some((dir) => file.startsWith(dir)));
    assert.deepEqual(reached, []);
  });

  it("imports none of the packages only the parts use", () => {
    const found = [...graph].flatMap(([file, specs]) =>
      specs
        .filter((spec) => PART_PACKAGES.test(spec) || spec.startsWith("@/"))
        .map((spec) => `${name(file)} imports ${spec}`),
    );
    assert.deepEqual(found, []);
  });
});
