import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #817 DESIGN.md "The Tabular Figures Rule": numbers that are read or
// compared (pills, counts, table cells) use tabular figures in their own face,
// set once on the shared primitives. Body text keeps proportional figures.

const css = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

/** Each top-level rule's selector list and body. */
function rules(source: string): { selectors: string[]; body: string }[] {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({
    // Split on commas outside parentheses, so `:is(td, th)` stays whole.
    selectors: (sel as string).split(/,(?![^(]*\))/).map((s) => s.trim()),
    body: body as string,
  }));
}

const tabular = (source: string) =>
  rules(source)
    .filter((r) => /font-variant-numeric:\s*tabular-nums/.test(r.body))
    .flatMap((r) => r.selectors);

describe("tabular figures on the shared web primitives (#817)", () => {
  const primitives = tabular(css("primitives.css"));

  it("lines up pill text, segment counts and table cells", () => {
    for (const selector of [".hum-type-pill", ":is(td, th)"])
      assert.ok(primitives.includes(selector), selector);
    // Segment counts: the SegmentedControl part sets them on each segment.
    assert.match(
      readFileSync(
        new URL("../src/ui/segmented-control.tsx", import.meta.url),
        "utf8",
      ),
      /segment: \[[^\]]*tabular-nums/,
    );
  });

  it("never sets tabular figures on body text", () => {
    for (const selector of [
      "body",
      "html",
      ":root",
      "*",
      ".hum-type-body",
      ".hum-type-meta",
    ])
      assert.ok(!primitives.includes(selector), selector);
  });

  it("sets times and counts in Geist, and keeps mono for codes (#1352)", () => {
    // The shift times sit in the shared time field (#1361), which sets its own.
    assert.match(
      readFileSync(
        new URL("../src/ui/time-field.tsx", import.meta.url),
        "utf8",
      ),
      /className=\{cx\("hum-input [^"]*tabular-nums"/,
    );
    const figures: [string, string][] = [
      ["schedule.css", ".sch-range"],
      ["labour/labour-settings.css", ".labour-figures"],
      ["conflicts.css", ".agent-mark-time"],
      ["sites.css", ".panel-rows dd.is-number"],
    ];
    for (const [file, selector] of figures) {
      const own = rules(css(file)).filter((r) =>
        r.selectors.includes(selector),
      );
      assert.ok(tabular(css(file)).includes(selector), selector);
      for (const { body } of own)
        assert.doesNotMatch(body, /--type-(?:mono|code)|font-mono/, selector);
    }
    const crews = rules(css("schedule.css")).filter((r) =>
      r.selectors.includes(".sch-zone"),
    );
    for (const { body } of crews) assert.doesNotMatch(body, /mono/);
  });
});
