import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseColor, primitives, resolvedColors } from "../src/index.ts";
import { declarations, withoutMedia } from "./design-md.ts";

const generated = readFileSync(
  new URL("../tokens.css", import.meta.url),
  "utf8",
);
const css = {
  light: declarations(withoutMedia(generated), ":root"),
  dark: declarations(generated, '[data-theme="dark"]'),
};

const hex = (rgb: readonly number[]) =>
  `#${rgb.map((c) => c.toString(16).padStart(2, "0").toUpperCase()).join("")}`;

describe("web panels are flat", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`${scheme}: no resting shadow`, () => {
      assert.equal(css[scheme].get("--shadow-sheet"), "none");
    });
});

describe("web rail and footer", () => {
  it("the light footer and dock sit on the ground with the page's focus ring", () => {
    const light = resolvedColors("light");
    assert.equal(light["bg-dock"], "#F4F6FA");
    assert.equal(light["nav-fg"], light["text-secondary"]);
    assert.equal(light["focus-ring-on-dock"], light["focus-ring"]);
  });

  it("dark dock is the rail's navy with a glow 10% hairline and focus", () => {
    const dark = resolvedColors("dark");
    assert.equal(dark["bg-dock"], "#0B0F18");
    assert.equal(dark["focus-ring-on-dock"], primitives["register-glow"]);
    const { rgb, alpha } = parseColor(dark["nav-hairline"]);
    assert.equal(hex(rgb), primitives["register-glow"]);
    assert.equal(alpha, 0.1);
  });
});
