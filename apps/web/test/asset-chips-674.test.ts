import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #674: the Not scored chip carries its 14px triangle and question
// mark (DESIGN.md › Criticality chip). The #678 nav icons shipped in #720
// and keep their own checks.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("Not scored carries its icon (#674)", () => {
  it("the asset page chip draws the icon at 14, a list column asks for words only", () => {
    const page = read("../src/locations/AssetPage.tsx");
    const chip = page.slice(page.indexOf("export function CritChip("));
    assert.match(
      chip.slice(0, 600),
      /\{chip\.level \|\| wordsOnly \? null : <Icon id="not-scored" size=\{14\} \/>\}/,
    );
    assert.equal(page.match(/<CritChip [^>]*wordsOnly/g)?.length, 1);
  });

  it("the type rail and type nameplate chips draw it too", () => {
    for (const file of [
      "../src/asset-types/TypeRail.tsx",
      "../src/asset-types/AssetTypesPage.tsx",
    ]) {
      const src = read(file);
      assert.match(
        src,
        /className="at-chip is-amber">\s*<Icon id="not-scored" size=\{14\} \/>\s*\{words\.notScored\}/,
        file,
      );
    }
  });

  it("the chip spaces its icon from the word", () => {
    const css = read("../src/asset-types.css");
    assert.match(css, /\.at-chip\.is-amber \{[^}]*gap: 4px;/);
  });

  it("keeps the icon and Not scored on one line in narrow table cells", () => {
    const css = read("../src/asset-types.css");
    assert.match(css, /\.at-chip\.is-amber \{[^}]*white-space: nowrap;/);
    // The criticality column fits the chip with its icon (was 92px).
    const assets = read("../src/assets.css");
    const col = assets.match(
      /\.asset-table \.asset-col-crit \{[^}]*width: (\d+)px;/,
    );
    assert.ok(Number(col?.[1] ?? 0) >= 108, "criticality column fits the chip");
  });
});

// #1353: a criticality level, or that none is set, is a quiet fact wherever the
// chip is drawn. Only the asset page's own note asks for a score in amber.
describe("The criticality chip is quiet everywhere (#1353)", () => {
  const rules = (css: string) =>
    [
      ...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].map(([, selector, body]) => ({
      selector: (selector ?? "").trim().replace(/\s+/g, " "),
      body: body ?? "",
    }));
  const sheets = readdirSync(new URL("../src/", import.meta.url))
    .filter((file) => file.endsWith(".css"))
    .map((file) => ({ file, rules: rules(read(`../src/${file}`)) }));

  it("draws the register and the asset page with the same chip", () => {
    const page = read("../src/locations/AssetPage.tsx");
    const start = (name: string) => {
      const at = page.search(new RegExp(`function ${name}\\(`));
      assert.notEqual(at, -1, name);
      const next = page.slice(at + 1).search(/\n(export )?function /);
      return next < 0 ? page.slice(at) : page.slice(at, at + 1 + next);
    };
    for (const part of ["AssetRowView", "AssetPage", "AssetRail"])
      assert.match(start(part), /<CritChip\b/, part);
    // Nothing else in the file draws the class by hand.
    assert.equal(page.match(/`at-chip /g)?.length, 1);
  });

  it("gives a level and Not scored plain secondary text with no box", () => {
    const quiet = rules(read("../src/asset-types.css")).filter(
      (r) => r.selector === ".at-chip.is-mono, .at-chip.is-amber",
    );
    assert.equal(quiet.length, 1);
    const body = quiet[0]?.body ?? "";
    assert.match(body, /[^-]color: var\(--text-secondary\);/);
    assert.match(body, /border: 0;/);
    assert.match(body, /background: transparent;/);
    assert.match(body, /padding: 0;/);
  });

  it("has one owning colour rule: no sheet turns it amber on any screen", () => {
    const coloured = sheets.flatMap(({ file, rules: list }) =>
      list
        .filter(
          (r) =>
            /\.at-chip(?![\w-])/.test(r.selector) &&
            !/\.at-chip[^,]*\s(svg|\.)/.test(r.selector) &&
            /(^|[\s;])(color|background(-color)?|border(-color)?):/.test(
              r.body,
            ),
        )
        .map((r) => `${file} ${r.selector}`),
    );
    assert.deepEqual(coloured, [
      "asset-types.css .at-chip",
      "asset-types.css .at-chip.is-mono, .at-chip.is-amber",
    ]);
  });

  it("says what Not scored means in the asset's own quiet text", () => {
    const note = rules(read("../src/asset-record.css")).filter(
      (r) => r.selector === ".asset-facts dd.asset-fact-note",
    );
    assert.equal(note.length, 1);
    assert.match(note[0]?.body ?? "", /[^-]color: var\(--text-secondary\);/);
    assert.doesNotMatch(note[0]?.body ?? "", /background|border/);
    const page = read("../src/locations/AssetPage.tsx");
    assert.match(
      page,
      /note=\{\s*unscored \? \([\s\S]*?criticalityCopy\.unscoredTitle[\s\S]*?criticalityCopy\.unscoredBody/,
    );
  });
});
