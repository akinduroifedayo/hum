import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { generateCss, motionFor, resolvedColors } from "../src/index.ts";
import { declarations, resolveVar } from "./design-md.ts";

const file = readFileSync(new URL("../tokens.css", import.meta.url), "utf8");

describe("tokens.css", () => {
  it("is up to date with src/tokens.ts (run `pnpm --filter @hum/tokens generate`)", () => {
    assert.equal(file, generateCss());
  });

  it("switches to the dark set with the system setting, and data-theme can force either", () => {
    const css = generateCss();
    assert.match(css, /@media \(prefers-color-scheme: dark\)/);
    assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
    assert.match(css, /\[data-theme="dark"\] \{/);
    const root = declarations(css, ":root");
    const dark = new Map([
      ...root,
      ...declarations(css, '[data-theme="dark"]'),
    ]);
    assert.equal(
      resolveVar(root, "--bg-sheet"),
      resolvedColors("light")["bg-sheet"],
    );
    assert.equal(resolveVar(dark, "--bg-sheet"), "#1D1828");
    assert.equal(resolveVar(dark, "--btn-primary-bg"), "#F7F3EC");
  });

  it("honours Reduce Motion: no press scale or movement, fades stay", () => {
    const css = generateCss();
    const reduced = declarations(
      css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)")),
      ":root",
    );
    assert.equal(reduced.get("--press-scale"), "1");
    for (const d of [
      "press",
      "popover",
      "segment",
      "drawer-edge",
      "drawer-float",
    ]) {
      assert.equal(reduced.get(`--duration-${d}`), "0ms", d);
    }
    assert.equal(reduced.has("--duration-fade"), false);
    assert.equal(declarations(css, ":root").get("--duration-fade"), "200ms");
  });
});

describe("motionFor", () => {
  it("uses the detent press and springs normally", () => {
    const m = motionFor(false);
    assert.equal(m.pressScale, 0.97);
    assert.equal(m.pressDuration, 120);
    assert.equal(m.stackAnimation, "default");
    assert.equal(m.dropInstant, false);
  });

  it("drops scaling and movement under Reduce Motion but keeps 200ms fades and 1:1 drag", () => {
    const m = motionFor(true);
    assert.equal(m.pressScale, 1);
    assert.equal(m.pressDuration, 0);
    assert.equal(m.popoverDuration, 0);
    assert.equal(m.segmentDuration, 0);
    assert.equal(m.fadeDuration, 200);
    assert.equal(m.stackAnimation, "fade");
    assert.equal(m.dragTracks1to1, true);
    assert.equal(m.dropInstant, true);
  });
});
