import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  displayTitleCap,
  generateCss,
  motion,
  motionFor,
  resolvedColors,
  settle,
  webRootFontSize,
  webType,
} from "../src/index.ts";
import {
  declarations,
  designMd,
  resolveVar,
  withoutMedia,
} from "./design-md.ts";

const file = readFileSync(new URL("../tokens.css", import.meta.url), "utf8");

describe("tokens.css", () => {
  it("is up to date with src/tokens.ts (run `pnpm --filter @hum/tokens generate`)", () => {
    assert.equal(file, generateCss());
  });

  it("switches to the dark set with the system setting, and data-theme can force either", () => {
    const css = generateCss();
    assert.match(css, /@media \(prefers-color-scheme: dark\)/);
    assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
    assert.match(css, /^\[data-theme="dark"\],/m);
    const root = declarations(withoutMedia(css), ":root");
    const dark = new Map([
      ...root,
      ...declarations(css, '[data-theme="dark"]'),
    ]);
    assert.equal(
      resolveVar(root, "--bg-sheet"),
      resolvedColors("light")["bg-sheet"],
    );
    assert.equal(resolveVar(dark, "--bg-sheet"), "#161D2A");
    assert.equal(resolveVar(dark, "--btn-primary-bg"), "#304FD3");
  });

  it("honours Reduce Motion: no press scale or movement, fades stay, shorter", () => {
    const css = generateCss();
    const reduced = declarations(
      css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)")),
      ":root",
    );
    assert.equal(reduced.get("--press-scale"), "1");
    const still = declarations(withoutMedia(css), ":root");
    const moving = [...still.keys()].filter(
      (name) => name.startsWith("--duration-") && name !== "--duration-fade",
    );
    assert.equal(moving.length, 7);
    for (const name of moving) assert.equal(reduced.get(name), "0ms", name);
    assert.equal(reduced.get("--duration-fade"), "150ms");
    assert.equal(still.get("--duration-fade"), "200ms");
  });
});

describe("Display Title Cap on the web (DESIGN.md, #817)", () => {
  const root = declarations(withoutMedia(generateCss()), ":root");
  /** The title's px size at a browser root font size of `rootPx`. */
  function titleAt(rootPx: number): number {
    const value = root.get("--type-title-page-size") ?? "";
    const m = /^min\(([\d.]+)rem, (\d+)px\)$/.exec(value);
    assert.ok(m, `--type-title-page-size is ${value}`);
    return Math.min(Number(m[1]) * rootPx, Number(m[2]));
  }

  it("draws the page title at its base size under the default 16px root", () => {
    assert.equal(titleAt(webRootFontSize), webType["title-page"].size);
  });

  it("grows the title with a larger browser font size only to the cap", () => {
    assert.equal(titleAt(20), 30);
    assert.equal(titleAt(32), displayTitleCap);
    assert.equal(titleAt(48), displayTitleCap);
  });

  it("keeps every role but the page title in px", () => {
    for (const [role, style] of Object.entries(webType))
      if (style.family !== "display")
        assert.match(root.get(`--type-${role}-size`) ?? "", /^[\d.]+px$/, role);
  });
});

describe("Settle motion tokens (DESIGN.md, #818)", () => {
  const root = declarations(withoutMedia(generateCss()), ":root");
  // | `--duration-popover` | `160ms` | `120ms` | ... (exit `—` for press)
  const docRows = [
    ...designMd.matchAll(
      /^\| `--duration-([a-z]+)` \| `(\d+)ms` \| (?:`(\d+)ms`|—) \|/gm,
    ),
  ].map(([, name, enter, exit]) => ({
    name,
    enter: Number(enter),
    exit: exit === undefined ? undefined : Number(exit),
  }));

  it("ships DESIGN.md's four moves, each entrance and exit in ms", () => {
    assert.deepEqual(
      docRows,
      Object.entries(settle).map(([name, move]) => ({
        name,
        enter: move.enter,
        exit: "exit" in move ? move.exit : undefined,
      })),
    );
  });

  it("runs every exit at 75% of its entrance", () => {
    for (const row of docRows.filter((r) => r.exit !== undefined)) {
      assert.equal(row.exit, Math.round(row.enter * 0.75), row.name);
    }
  });

  it("declares each move in tokens.css under its Settle name", () => {
    for (const row of docRows) {
      assert.equal(root.get(`--duration-${row.name}`), `${row.enter}ms`);
      assert.equal(
        root.get(`--duration-${row.name}-exit`),
        row.exit === undefined ? undefined : `${row.exit}ms`,
      );
    }
  });

  it("glides on DESIGN.md's ease-in-out", () => {
    assert.equal(root.get("--ease-in-out"), "cubic-bezier(0.77, 0, 0.175, 1)");
    assert.equal(motion.easeInOut, "cubic-bezier(0.77, 0, 0.175, 1)");
  });
});

describe("motionFor", () => {
  it("uses the detent press and springs normally", () => {
    const m = motionFor(false);
    assert.equal(m.pressScale, 0.97);
    assert.equal(m.settle.press.enter, 120);
    assert.equal(m.settle.drawer.exit, 240);
    assert.equal(m.stackAnimation, "default");
    assert.equal(m.dropInstant, false);
  });

  it("drops scaling and movement under Reduce Motion but keeps 200ms fades and 1:1 drag", () => {
    const m = motionFor(true);
    assert.equal(m.pressScale, 1);
    for (const move of Object.values(m.settle)) {
      for (const ms of Object.values(move)) assert.equal(ms, 0);
    }
    assert.equal(m.fadeDuration, 200);
    assert.equal(m.stackAnimation, "fade");
    assert.equal(m.dragTracks1to1, true);
    assert.equal(m.dropInstant, true);
  });
});
