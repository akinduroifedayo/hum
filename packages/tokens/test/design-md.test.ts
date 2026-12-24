import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  colorTokenNames,
  fontFamilies,
  humTheme,
  primitives,
  radius,
  railKeyToCssToken,
  resolvedColors,
  spacing,
  themeKeyToCssToken,
  webRadius,
  webType,
} from "../src/index.ts";
import {
  declarations,
  designCss,
  designTheme,
  frontMatterSection,
  resolveVar,
  withoutMedia,
} from "./design-md.ts";

const generated = readFileSync(
  new URL("../tokens.css", import.meta.url),
  "utf8",
);
const ours = {
  root: declarations(withoutMedia(generated), ":root"),
  dark: declarations(generated, '[data-theme="dark"]'),
};

describe("tokens match DESIGN.md three-layer CSS", () => {
  it("declares every DESIGN.md :root property with the same raw value", () => {
    assert.ok(designCss.root.size > 50, "parsed DESIGN.md :root");
    for (const [name, value] of designCss.root) {
      assert.equal(ours.root.get(name), value, name);
    }
  });

  it("declares every DESIGN.md dark override with the same raw value", () => {
    assert.ok(designCss.dark.size > 20, "parsed DESIGN.md dark block");
    for (const [name, value] of designCss.dark) {
      assert.equal(ours.dark.get(name), value, name);
    }
  });

  it("has no colour token or primitive that DESIGN.md lacks", () => {
    for (const name of colorTokenNames) {
      assert.ok(designCss.root.has(`--${name}`), `--${name}`);
    }
    for (const name of Object.keys(primitives)) {
      assert.ok(designCss.root.has(`--hum-${name}`), `--hum-${name}`);
    }
  });

  it("resolves to DESIGN.md's final colours in light and dark", () => {
    const darkDecls = new Map([...designCss.root, ...designCss.dark]);
    for (const [scheme, decls] of [
      ["light", designCss.root],
      ["dark", darkDecls],
    ] as const) {
      const resolved = resolvedColors(scheme);
      for (const name of colorTokenNames) {
        assert.equal(
          resolved[name],
          resolveVar(decls, `--${name}`),
          `${scheme} --${name}`,
        );
      }
    }
  });

  it("uses the same dark set for the system setting and data-theme", () => {
    const system = declarations(generated, ':root:not([data-theme="light"])');
    assert.deepEqual([...system], [...ours.dark]);
    assert.match(
      generated,
      /@media \(prefers-color-scheme: dark\) \{\n {2}:root:not\(\[data-theme="light"\]\),/,
    );
  });
});

describe("Expo theme matches DESIGN.md theme.ts", () => {
  for (const scheme of ["light", "dark"] as const) {
    it(`${scheme}: every DESIGN.md key has the same value`, () => {
      const doc = designTheme[scheme];
      assert.equal(doc.size, 22);
      for (const [key, value] of doc) {
        assert.equal(
          humTheme[scheme][key as keyof typeof humTheme.light],
          value,
          key,
        );
      }
    });
  }

  it("keeps DESIGN.md's key order and only adds keys after it", () => {
    const docKeys = [...designTheme.light.keys()];
    assert.deepEqual(
      Object.keys(themeKeyToCssToken).slice(0, docKeys.length),
      docKeys,
    );
    assert.deepEqual(Object.keys(humTheme.light), [
      ...Object.keys(themeKeyToCssToken),
      ...Object.keys(railKeyToCssToken),
    ]);
  });
});

describe("type, shape and spacing match DESIGN.md front matter", () => {
  it("typography", () => {
    const fm = frontMatterSection("typography");
    assert.equal(fm.size, Object.keys(webType).length);
    for (const [role, style] of Object.entries(webType)) {
      const doc = fm.get(role);
      assert.ok(doc instanceof Map, role);
      assert.equal(
        doc.get("fontFamily"),
        fontFamilies[style.family],
        `${role} family`,
      );
      assert.equal(doc.get("fontSize"), `${style.size}px`, `${role} size`);
      assert.equal(
        Number(doc.get("fontWeight")),
        style.weight,
        `${role} weight`,
      );
      assert.equal(
        Number(doc.get("lineHeight")),
        style.lineHeight,
        `${role} line height`,
      );
      assert.equal(
        doc.get("letterSpacing"),
        `${style.letterSpacing}em`,
        `${role} tracking`,
      );
      assert.equal(
        doc.get("fontFeature"),
        style.fontFeature,
        `${role} features`,
      );
    }
  });

  it("radius", () => {
    const fm = frontMatterSection("rounded");
    assert.deepEqual(
      Object.fromEntries(fm),
      Object.fromEntries([
        ...Object.entries(radius).map(([k, v]) => [k, `${v}px`]),
        ...Object.entries(webRadius).map(([k, v]) => [`web-${k}`, `${v}px`]),
      ]),
    );
  });

  it("spacing", () => {
    const fm = frontMatterSection("spacing");
    assert.deepEqual(
      Object.fromEntries(fm),
      Object.fromEntries(
        Object.entries(spacing).map(([k, v]) => [k, `${v}px`]),
      ),
    );
  });
});
